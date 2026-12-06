"""Tokens personales para la API (ADR-0027, OF-1701).

Un token actúa como su persona, con su rol y su visibilidad **en cada petición**: no guarda
permisos propios más allá de su alcance (``read`` o ``write``), que solo puede restar.
"""

from __future__ import annotations

import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID, uuid4

from openfinance.application.errors import InvalidRequestError, NotFoundError
from openfinance.application.ports import UnitOfWork
from openfinance.domain.tokens import (
    MAX_ACTIVE_TOKENS,
    TOKEN_PREFIX,
    ApiToken,
    TokenError,
    TokenScope,
    lifetime,
    validate_name,
)
from openfinance.domain.workspaces import Actor


@dataclass(frozen=True, slots=True)
class NewToken:
    token: ApiToken
    value: str
    """El valor completo. Se muestra una sola vez: solo se guarda su hash."""


@dataclass(frozen=True, slots=True)
class TokenActor:
    actor: Actor
    scope: TokenScope


def hash_token(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def looks_like_token(value: str) -> bool:
    return value.startswith(TOKEN_PREFIX)


def create_token(
    uow: UnitOfWork, actor: Actor, name: str, scope: TokenScope, days: int, now: datetime
) -> NewToken:
    try:
        clean = validate_name(name)
        ttl = lifetime(days)
    except TokenError as exc:
        raise InvalidRequestError(str(exc)) from exc
    active = [t for t in uow.tokens.for_user(actor.user_id) if t.is_active(now)]
    if len(active) >= MAX_ACTIVE_TOKENS:
        raise InvalidRequestError(
            f"Ya tienes {MAX_ACTIVE_TOKENS} tokens vigentes; revoca alguno antes de crear otro"
        )
    value = TOKEN_PREFIX + secrets.token_urlsafe(32)
    token = ApiToken(
        id=uuid4(),
        user_id=actor.user_id,
        household_id=actor.household_id,
        name=clean,
        scope=scope,
        token_hash=hash_token(value),
        created_at=now,
        expires_at=now + ttl,
    )
    uow.tokens.add(token)
    uow.commit()
    return NewToken(token, value)


def own_tokens(uow: UnitOfWork, actor: Actor) -> list[ApiToken]:
    """Los tokens no revocados de quien pregunta, incluidos los caducados."""
    return uow.tokens.for_user(actor.user_id)


def revoke_token(uow: UnitOfWork, actor: Actor, token_id: UUID, now: datetime) -> None:
    """Revoca un token propio. El de otra persona da 404, como si no existiera."""
    if not uow.tokens.revoke(actor.user_id, token_id, now):
        raise NotFoundError("Token no encontrado")
    uow.commit()


def resolve_token(uow: UnitOfWork, value: str, now: datetime) -> TokenActor | None:
    """La persona y el alcance de un token vigente, o ``None``.

    El rol se lee en cada petición: si la persona pasa a ``viewer`` o deja el hogar, su token
    pierde ese poder en ese mismo momento.
    """
    if not looks_like_token(value):
        return None
    token = uow.tokens.by_hash(hash_token(value))
    if token is None or not token.is_active(now):
        return None
    role = uow.households.role_of(token.household_id, token.user_id)
    if role is None:
        return None
    if token.needs_last_use(now):
        uow.tokens.touch(token.id, now)
        uow.commit()
    return TokenActor(Actor(token.user_id, token.household_id, role, via=token.name), token.scope)
