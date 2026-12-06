"""Conversaciones con el asistente (ADR-0027, OF-1704).

Cada conversación es un ``AgentRun`` de una persona: solo ella la ve. Guarda sus mensajes, las
llamadas a herramientas con sus resultados (de ahí salen las cifras de las respuestas), las
propuestas que creó y lo que gastó en tokens. Se borra a los 90 días o cuando la persona quiera.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from typing import Any
from uuid import UUID

from openfinance.domain.shared.ids import UserId, WorkspaceId

RUN_RETENTION = timedelta(days=90)
MAX_TOOL_CALLS_PER_RUN = 10
MAX_RUNS_PER_DAY = 50
MAX_QUESTION = 2000
MAX_TITLE = 120


class RunStatus(StrEnum):
    OK = "ok"
    LIMIT = "limit"
    """Llegó al máximo de herramientas o de tokens: no admite más preguntas."""
    ERROR = "error"
    """El modelo no respondió; se puede volver a preguntar."""


class Role(StrEnum):
    USER = "user"
    ASSISTANT = "assistant"
    TOOL = "tool"


@dataclass(frozen=True, slots=True)
class ToolRequest:
    """Una llamada que pide el modelo."""

    id: str
    name: str
    arguments: dict[str, Any]


@dataclass(frozen=True, slots=True)
class ToolAnswer:
    """El resultado de una llamada, tal como se le devolvió al modelo."""

    call_id: str
    name: str
    content: str
    is_error: bool


@dataclass(frozen=True, slots=True)
class Message:
    """Un turno de la conversación. Según ``role`` lleva texto, llamadas o resultados.

    ``raw`` son los bloques tal como los devolvió el proveedor (p. ej. el razonamiento de
    Claude), que hay que reenviarle sin tocar en el siguiente paso.
    """

    role: Role
    text: str = ""
    calls: tuple[ToolRequest, ...] = ()
    results: tuple[ToolAnswer, ...] = ()
    raw: tuple[dict[str, Any], ...] = ()


@dataclass(frozen=True, slots=True)
class AgentRun:
    id: UUID
    household_id: WorkspaceId
    user_id: UserId
    title: str
    created_at: datetime
    updated_at: datetime
    status: RunStatus = RunStatus.OK
    tool_calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    messages: tuple[Message, ...] = ()

    @property
    def tokens(self) -> int:
        return self.input_tokens + self.output_tokens


def title_of(question: str) -> str:
    text = " ".join(question.split())
    return text if len(text) <= MAX_TITLE else text[: MAX_TITLE - 1] + "…"
