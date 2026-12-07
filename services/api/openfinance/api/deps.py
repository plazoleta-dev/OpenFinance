from collections.abc import Iterator
from datetime import timedelta
from functools import lru_cache
from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session, sessionmaker

from openfinance.application.assistant import LanguageModel
from openfinance.application.errors import ModuleDisabledError
from openfinance.application.identity import resolve_session
from openfinance.application.tokens import resolve_token
from openfinance.domain.modules import ModuleManifest
from openfinance.domain.tokens import TokenScope
from openfinance.domain.workspaces import Actor
from openfinance.infrastructure.attachments import FileAttachmentStore
from openfinance.infrastructure.config import Settings, get_settings
from openfinance.infrastructure.db.repositories import SqlUnitOfWork
from openfinance.infrastructure.db.session import get_session_factory
from openfinance.infrastructure.enablebanking import EnableBankingAggregator
from openfinance.infrastructure.importers import StatementParserRegistry
from openfinance.infrastructure.llm import language_model
from openfinance.infrastructure.security import Argon2PasswordHasher
from openfinance.infrastructure.throttle import LoginThrottle
from openfinance.infrastructure.time import utc_now
from openfinance.infrastructure.updates import GithubLatestRelease


def get_uow(
    factory: Annotated[sessionmaker[Session], Depends(get_session_factory)],
) -> Iterator[SqlUnitOfWork]:
    with factory() as session:
        yield SqlUnitOfWork(session)


@lru_cache
def get_hasher() -> Argon2PasswordHasher:
    return Argon2PasswordHasher()


@lru_cache
def get_login_throttle() -> LoginThrottle:
    settings = get_settings()
    return LoginThrottle(
        settings.login_max_failures_per_email,
        settings.login_max_failures_per_ip,
        timedelta(minutes=settings.login_window_minutes),
    )


SettingsDep = Annotated[Settings, Depends(get_settings)]
ThrottleDep = Annotated[LoginThrottle, Depends(get_login_throttle)]
UowDep = Annotated[SqlUnitOfWork, Depends(get_uow)]
HasherDep = Annotated[Argon2PasswordHasher, Depends(get_hasher)]


_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
_VIEWER_MAY_WRITE = frozenset(
    {
        ("POST", "/api/v1/me/password"),
        ("POST", "/api/v1/me/sessions/revoke-others"),
        ("POST", "/api/v1/alerts/dismiss"),
        ("POST", "/api/v1/notifications/subscriptions"),
        ("POST", "/api/v1/notifications/subscriptions/remove"),
        ("PUT", "/api/v1/notifications/preferences"),
        ("POST", "/api/v1/reports/run"),
    }
)
"""Lo que un ``viewer`` puede pedir sin ser lectura: lo suyo (contraseña, sesiones, avisos y
notificaciones) y ejecutar informes. Todo lo demás que escribe datos del hogar, no (ADR-0026).
También gestiona sus tokens (``/me/tokens``, ver ``_viewer_may_write``): un token suyo nunca
puede más que su rol."""

_VIEWER_MAY_WRITE_UNDER = ("/api/v1/me/tokens", "/api/v1/assistant")
"""Una persona que solo lee también pregunta al asistente y retira lo que pidió; aprobar o
rechazar propuestas, no (``_VIEWER_MAY_NOT_DECIDE``; la capa de aplicación también lo impide)."""

_VIEWER_MAY_NOT_DECIDE = ("/approve", "/reject")


def _viewer_may_write(method: str, path: str) -> bool:
    if path.endswith(_VIEWER_MAY_NOT_DECIDE):
        return False
    return (method, path) in _VIEWER_MAY_WRITE or any(
        path == prefix or path.startswith(prefix + "/") for prefix in _VIEWER_MAY_WRITE_UNDER
    )


BEARER = "Bearer "

_ANY = frozenset({"GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"})
_WRITES = _ANY - _SAFE_METHODS
SESSION_ONLY: tuple[tuple[frozenset[str], str], ...] = (
    (_ANY, "/api/v1/me/tokens"),
    (_ANY, "/api/v1/me/password"),
    (_ANY, "/api/v1/me/sessions"),
    (_ANY, "/api/v1/household/invitations"),
    (_WRITES, "/api/v1/household/members"),
    (_ANY, "/api/v1/bank"),
    (_ANY, "/api/v1/export"),
    (_WRITES, "/api/v1/alerts/dismiss"),
    (_ANY, "/api/v1/notifications"),
    (_ANY, "/api/v1/assistant"),
)
"""Rutas que exigen sesión: un token no las usa con ningún alcance (ADR-0027). Tokens,
contraseña y sesiones, personas e invitaciones, banco (el consentimiento pide a la persona
delante), exportación (una copia de todo no depende de un secreto de larga duración) y el
estado de la interfaz de cada persona (avisos descartados y notificaciones). Cada entrada es
un prefijo: cubre la ruta y todo lo que cuelga de ella."""

_READ_TOKEN_MAY_POST = frozenset({("POST", "/api/v1/reports/run")})
"""Lo único que un token ``read`` puede pedir sin ser lectura: ejecutar un informe no escribe."""


def _under(path: str, prefix: str) -> bool:
    return path == prefix or path.startswith(prefix + "/")


def session_only(method: str, path: str) -> bool:
    return any(method in methods and _under(path, prefix) for methods, prefix in SESSION_ONLY)


def bearer_token(request: Request) -> str | None:
    """El token de ``Authorization: Bearer``, o ``None`` si la petición no trae uno."""
    header = request.headers.get("authorization", "")
    if header[: len(BEARER)].lower() != BEARER.lower():
        return None
    return header[len(BEARER) :].strip()


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _token_actor(
    request: Request, token: str, uow: SqlUnitOfWork, settings: Settings, throttle: LoginThrottle
) -> Actor:
    now = utc_now()
    ip = _client_ip(request)
    key = f"token:{ip}"
    if not throttle.try_acquire(key, ip, now):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Demasiados intentos. Espera unos minutos.",
            headers={"Retry-After": str(settings.login_window_minutes * 60)},
        )
    resolved = resolve_token(uow, token, now)
    if resolved is None:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            "Token no válido, caducado o revocado",
            headers={"WWW-Authenticate": "Bearer"},
        )
    # Un token válido devuelve su intento, pero no borra los fallos anteriores de esa IP.
    throttle.release(key, ip, now)
    method, path = request.method, request.url.path
    if session_only(method, path):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Esto solo se puede hacer con sesión")
    if (
        resolved.scope is TokenScope.READ
        and method not in _SAFE_METHODS
        and (method, path) not in _READ_TOKEN_MAY_POST
    ):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Este token solo permite leer")
    return resolved.actor


def get_actor(request: Request, uow: UowDep, settings: SettingsDep, throttle: ThrottleDep) -> Actor:
    token = bearer_token(request)
    if token is not None:
        actor = _token_actor(request, token, uow, settings, throttle)
    else:
        cookie = request.cookies.get(settings.session_cookie_name, "")
        session_actor = resolve_session(uow, cookie, utc_now())
        if session_actor is None:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Inicia sesión")
        actor = session_actor
    if (
        not actor.role.can_write
        and request.method not in _SAFE_METHODS
        and not _viewer_may_write(request.method, request.url.path)
    ):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Tu rol en el hogar solo permite leer")
    return actor


ActorDep = Annotated[Actor, Depends(get_actor)]


@lru_cache
def get_release_source() -> GithubLatestRelease | None:
    """La consulta de versión nueva, o ``None`` si está apagada (por defecto, OF-907)."""
    settings = get_settings()
    return GithubLatestRelease(settings.update_repo) if settings.update_check else None


@lru_cache
def get_attachment_store() -> FileAttachmentStore:
    return FileAttachmentStore(get_settings().attachments_dir)


@lru_cache
def get_parsers() -> StatementParserRegistry:
    return StatementParserRegistry()


AttachmentStoreDep = Annotated[FileAttachmentStore, Depends(get_attachment_store)]
ReleaseSourceDep = Annotated[GithubLatestRelease | None, Depends(get_release_source)]
ParsersDep = Annotated[StatementParserRegistry, Depends(get_parsers)]


@lru_cache
def get_language_model() -> LanguageModel | None:
    """El modelo del asistente, o ``None`` si está apagado (ADR-0027, OF-1704)."""
    return language_model(get_settings())


LanguageModelDep = Annotated[LanguageModel | None, Depends(get_language_model)]


@lru_cache
def get_bank_aggregator() -> EnableBankingAggregator:
    return EnableBankingAggregator(get_settings())


BankAggregatorDep = Annotated[EnableBankingAggregator, Depends(get_bank_aggregator)]


def get_modules(request: Request) -> tuple[ModuleManifest, ...]:
    """Los módulos que ``openfinance.main`` cargó y validó al arrancar (OF-1901)."""
    modules: tuple[ModuleManifest, ...] = getattr(request.app.state, "modules", ())
    return modules


ModulesDep = Annotated[tuple[ModuleManifest, ...], Depends(get_modules)]


def requires_module(module_id: str) -> Any:
    """Dependencia de las rutas de un módulo: si está desactivado en el hogar de quien llama,
    404 con ``module_disabled`` (OF-1906). Sus datos siguen ahí."""

    def check(actor: ActorDep, uow: UowDep) -> None:
        if module_id in uow.modules.disabled(actor.household_id):
            raise ModuleDisabledError(module_id)

    return Depends(check)
