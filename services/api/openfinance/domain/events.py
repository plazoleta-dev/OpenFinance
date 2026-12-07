"""Eventos del Core para los módulos (ADR-0028, OF-1903).

El Core anota cada evento en la bandeja de salida (*outbox*) en la misma transacción que el
cambio, con una fila por módulo que lo recibe. Se reparten después del ``commit``, al menos una
vez y con el identificador del evento, así que quien lo recibe tiene que tolerar recibirlo dos
veces. Si falla, se reintenta hasta ``MAX_ATTEMPTS`` veces y luego se queda en la bandeja con su
error: el cambio que lo publicó nunca se deshace.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from uuid import UUID

from openfinance.domain.modules import EventName
from openfinance.domain.shared.ids import UserId, WorkspaceId

MAX_ATTEMPTS = 5
"""Intentos antes de dejar un evento parado, a la vista de quien administra."""
DELIVERED_RETENTION = timedelta(days=30)
"""Los entregados se borran pasado este tiempo; los parados se quedan hasta reintentarlos."""
MAX_ERROR = 500

Payload = dict[str, str | int | list[str]]
"""Solo identificadores y recuentos: nunca conceptos del banco ni importes."""


@dataclass(frozen=True, slots=True)
class DomainEvent:
    id: UUID
    """De esta entrega (evento y módulo)."""
    event_id: UUID
    """Del evento: el mismo para todos los módulos que lo reciben."""
    consumer: str
    """Id del módulo que lo recibe."""
    name: EventName
    household_id: WorkspaceId
    actor_id: UserId | None
    """Quién hizo el cambio; ``None`` si no lo hizo una persona (p. ej. una tarea)."""
    payload: Payload
    created_at: datetime
    attempts: int = 0
    last_error: str | None = None
    delivered_at: datetime | None = None

    @property
    def stuck(self) -> bool:
        return self.delivered_at is None and self.attempts >= MAX_ATTEMPTS

    def delivered(self, now: datetime) -> DomainEvent:
        return replace(self, delivered_at=now, last_error=None)

    def failed(self, error: str) -> DomainEvent:
        return replace(self, attempts=self.attempts + 1, last_error=error[:MAX_ERROR])

    def retried(self) -> DomainEvent:
        return replace(self, attempts=0, last_error=None)
