"""Ajustes de cada persona: contraseña, sesiones, tarjetas de recarga (OF-704) y tokens de la
API (OF-1701)."""

from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, status

from openfinance.api.deps import ActorDep, HasherDep, SettingsDep, ThrottleDep, UowDep
from openfinance.api.v1.schemas import (
    NewTokenOut,
    PasswordChangeIn,
    PatternIn,
    PatternOut,
    RevokedOut,
    TokenIn,
    TokenOut,
)
from openfinance.application import identity, tokens
from openfinance.application import member_patterns as mp
from openfinance.application.errors import WrongPasswordError
from openfinance.domain.imports import PatternDirection
from openfinance.domain.tokens import ApiToken, TokenScope
from openfinance.infrastructure.time import utc_now

router = APIRouter(tags=["settings"])


@router.post("/me/password", response_model=RevokedOut)
def change_password(
    body: PasswordChangeIn,
    request: Request,
    actor: ActorDep,
    uow: UowDep,
    hasher: HasherDep,
    settings: SettingsDep,
    throttle: ThrottleDep,
) -> RevokedOut:
    """Cambia tu contraseña (pide la actual) y cierra tus sesiones en otros navegadores."""
    now = utc_now()
    ip = request.client.host if request.client else "unknown"
    key = f"password:{actor.user_id}"
    if not throttle.try_acquire(key, ip, now):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Demasiados intentos. Espera unos minutos."
        )
    try:
        revoked = identity.change_own_password(
            uow,
            hasher,
            actor,
            body.current_password,
            body.new_password,
            request.cookies.get(settings.session_cookie_name, ""),
            now,
        )
    except WrongPasswordError:
        raise  # el intento sigue contado
    except Exception:
        throttle.release(key, ip, now)  # no fue un fallo de credenciales
        raise
    throttle.release_success(key, ip, now)
    return RevokedOut(revoked=revoked)


@router.post("/me/sessions/revoke-others", response_model=RevokedOut)
def revoke_other_sessions(
    request: Request, actor: ActorDep, uow: UowDep, settings: SettingsDep
) -> RevokedOut:
    """Cierra tus sesiones en otros navegadores y dispositivos y revoca tus tokens de la API;
    esta sesión sigue abierta."""
    token = request.cookies.get(settings.session_cookie_name, "")
    return RevokedOut(revoked=identity.revoke_other_sessions(uow, actor, token, utc_now()))


@router.get("/me/patterns", response_model=list[PatternOut])
def own_patterns(actor: ActorDep, uow: UowDep) -> list[PatternOut]:
    """Tus patrones: p. ej. «*1234», el final de la tarjeta con la que recargas la conjunta."""
    return [
        PatternOut(pattern=p.pattern, direction=p.direction) for p in mp.own_patterns(uow, actor)
    ]


@router.post("/me/patterns", response_model=PatternOut, status_code=status.HTTP_201_CREATED)
def add_pattern(body: PatternIn, actor: ActorDep, uow: UowDep) -> PatternOut:
    p = mp.add_own_pattern(uow, actor, body.pattern, body.direction, utc_now())
    return PatternOut(pattern=p.pattern, direction=p.direction)


@router.delete("/me/patterns/{direction}/{pattern}", status_code=status.HTTP_204_NO_CONTENT)
def remove_pattern(direction: PatternDirection, pattern: str, actor: ActorDep, uow: UowDep) -> None:
    mp.remove_own_pattern(uow, actor, pattern, direction)


# --- tokens de la API (ADR-0027, OF-1701) ----------------------------------------------------


def _token_out(token: ApiToken, now: datetime) -> TokenOut:
    return TokenOut(
        id=token.id,
        name=token.name,
        scope=token.scope.value,
        created_at=token.created_at,
        expires_at=token.expires_at,
        last_used_at=token.last_used_at,
        expired=not token.is_active(now),
    )


@router.get("/me/tokens", response_model=list[TokenOut])
def own_tokens(actor: ActorDep, uow: UowDep) -> list[TokenOut]:
    """Tus tokens sin revocar, incluidos los caducados. Solo con sesión."""
    now = utc_now()
    return [_token_out(t, now) for t in tokens.own_tokens(uow, actor)]


@router.post("/me/tokens", response_model=NewTokenOut, status_code=status.HTTP_201_CREATED)
def create_token(body: TokenIn, actor: ActorDep, uow: UowDep) -> NewTokenOut:
    """Crea un token. Su valor se devuelve **solo ahora**; después solo se guarda su hash."""
    now = utc_now()
    created = tokens.create_token(
        uow, actor, body.name, TokenScope(body.scope), body.expires_in_days, now
    )
    return NewTokenOut(token=_token_out(created.token, now), value=created.value)


@router.delete("/me/tokens/{token_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_token(token_id: UUID, actor: ActorDep, uow: UowDep) -> None:
    """Revoca un token tuyo. Deja de valer en la siguiente petición."""
    tokens.revoke_token(uow, actor, token_id, utc_now())
