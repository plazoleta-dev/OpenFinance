"""Registro de las llamadas a las herramientas del Tool Gateway (ADR-0004, ADR-0027, OF-1702)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from uuid import UUID

from openfinance.domain.shared.ids import UserId, WorkspaceId

TOOL_CALL_RETENTION = timedelta(days=90)
"""Las llamadas se guardan 90 días; las más antiguas se borran al registrar una nueva."""
MAX_LOGGED_ARGUMENTS = 2000
"""Caracteres de los argumentos que se guardan; el resto se corta."""


class Channel(StrEnum):
    """Por dónde llega la llamada."""

    MCP = "mcp"
    ASSISTANT = "assistant"


class Outcome(StrEnum):
    OK = "ok"
    INVALID = "invalid"
    """Herramienta desconocida o argumentos no válidos."""
    DENIED = "denied"
    """Fuera del alcance de quien llama."""
    NOT_FOUND = "not_found"
    ERROR = "error"


@dataclass(frozen=True, slots=True)
class ToolCall:
    """Quién llamó a qué herramienta, con qué argumentos y cuántas filas devolvió.

    El **resultado** no se guarda: puede llevar datos personales (ADR-0027).
    """

    id: UUID
    household_id: WorkspaceId
    user_id: UserId
    channel: Channel
    tool: str
    arguments: str
    """JSON canónico de los argumentos, cortado a ``MAX_LOGGED_ARGUMENTS``."""
    outcome: Outcome
    rows: int
    duration_ms: int
    created_at: datetime
