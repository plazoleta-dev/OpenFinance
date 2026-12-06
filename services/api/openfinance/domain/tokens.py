"""Tokens personales para usar la API desde fuera de la web (ADR-0027, OF-1701)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from uuid import UUID

from openfinance.domain.shared.ids import UserId, WorkspaceId

TOKEN_PREFIX = "of_"  # noqa: S105 (es un prefijo público, no un secreto)
"""Prefijo de todo token: permite que los escáneres de secretos lo reconozcan."""
MAX_ACTIVE_TOKENS = 10
"""Tokens vigentes (ni revocados ni caducados) por persona."""
TOKEN_LIFETIMES_DAYS = (30, 90, 365)
"""No hay tokens sin caducidad."""
DEFAULT_LIFETIME_DAYS = 90
MAX_NAME_LENGTH = 60
LAST_USE_RESOLUTION = timedelta(hours=1)
"""El último uso se apunta como mucho una vez por hora: no se escribe en cada petición."""


class TokenError(ValueError):
    pass


class TokenScope(StrEnum):
    """Qué puede hacer un token, siempre dentro de lo que permite el rol de su persona."""

    READ = "read"
    """Solo lectura (y ejecutar informes)."""
    WRITE = "write"
    """Lo que permita el rol, salvo las rutas que exigen sesión."""


def validate_name(name: str) -> str:
    clean = " ".join(name.split())
    if not clean:
        raise TokenError("El token necesita un nombre")
    if len(clean) > MAX_NAME_LENGTH:
        raise TokenError(f"El nombre del token admite como mucho {MAX_NAME_LENGTH} caracteres")
    return clean


def lifetime(days: int) -> timedelta:
    if days not in TOKEN_LIFETIMES_DAYS:
        allowed = ", ".join(str(d) for d in TOKEN_LIFETIMES_DAYS)
        raise TokenError(f"La caducidad tiene que ser de {allowed} días")
    return timedelta(days=days)


@dataclass(frozen=True, slots=True)
class ApiToken:
    """Un token de una persona. El valor no se guarda: solo su hash."""

    id: UUID
    user_id: UserId
    household_id: WorkspaceId
    name: str
    scope: TokenScope
    token_hash: str
    created_at: datetime
    expires_at: datetime
    last_used_at: datetime | None = None
    revoked_at: datetime | None = None

    def is_active(self, now: datetime) -> bool:
        return self.revoked_at is None and now < self.expires_at

    def needs_last_use(self, now: datetime) -> bool:
        return self.last_used_at is None or now - self.last_used_at >= LAST_USE_RESOLUTION
