"""Bandeja de salida de eventos para los módulos (ADR-0028, OF-1903)."""

from __future__ import annotations

import json
from datetime import datetime
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from openfinance.domain.events import MAX_ATTEMPTS, DomainEvent
from openfinance.domain.modules import EventName
from openfinance.domain.shared.ids import UserId, WorkspaceId
from openfinance.infrastructure.db.models import DomainEventRow
from openfinance.infrastructure.db.repositories._common import _as_utc, _flush


def _domain(row: DomainEventRow) -> DomainEvent:
    return DomainEvent(
        id=row.id,
        event_id=row.event_id,
        consumer=row.consumer,
        name=EventName(row.name),
        household_id=WorkspaceId(row.household_id),
        actor_id=UserId(row.actor_id) if row.actor_id else None,
        payload=json.loads(row.payload),
        created_at=_as_utc(row.created_at),
        attempts=row.attempts,
        last_error=row.last_error,
        delivered_at=_as_utc(row.delivered_at) if row.delivered_at else None,
    )


class SqlDomainEventRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def add(self, event: DomainEvent) -> None:
        self._s.add(
            DomainEventRow(
                id=event.id,
                event_id=event.event_id,
                consumer=event.consumer,
                name=event.name.value,
                household_id=event.household_id,
                actor_id=event.actor_id,
                payload=json.dumps(event.payload, sort_keys=True),
                created_at=event.created_at,
                attempts=event.attempts,
                last_error=event.last_error,
                delivered_at=event.delivered_at,
            )
        )
        _flush(self._s)

    def get(self, event_id: UUID) -> DomainEvent | None:
        row = self._s.get(DomainEventRow, event_id)
        return _domain(row) if row else None

    def save(self, event: DomainEvent) -> None:
        row = self._s.get(DomainEventRow, event.id)
        if row is None:
            return
        row.attempts = event.attempts
        row.last_error = event.last_error
        row.delivered_at = event.delivered_at
        _flush(self._s)

    def pending(self, limit: int) -> list[DomainEvent]:
        rows = self._s.scalars(
            select(DomainEventRow)
            .where(DomainEventRow.delivered_at.is_(None), DomainEventRow.attempts < MAX_ATTEMPTS)
            .order_by(DomainEventRow.created_at, DomainEventRow.id)
            .limit(limit)
        )
        return [_domain(r) for r in rows]

    def stuck(self, household_id: WorkspaceId | None = None) -> list[DomainEvent]:
        query = select(DomainEventRow).where(
            DomainEventRow.delivered_at.is_(None), DomainEventRow.attempts >= MAX_ATTEMPTS
        )
        if household_id is not None:
            query = query.where(DomainEventRow.household_id == household_id)
        rows = self._s.scalars(query.order_by(DomainEventRow.created_at, DomainEventRow.id))
        return [_domain(r) for r in rows]

    def purge_delivered_before(self, cutoff: datetime) -> int:
        result = self._s.execute(
            delete(DomainEventRow).where(
                DomainEventRow.delivered_at.is_not(None), DomainEventRow.delivered_at < cutoff
            )
        )
        return int(getattr(result, "rowcount", 0) or 0)
