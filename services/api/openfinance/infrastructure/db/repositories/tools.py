"""Repositorio del registro de llamadas a herramientas (ADR-0027, OF-1702)."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from openfinance.domain.shared.ids import UserId, WorkspaceId
from openfinance.domain.tools import Channel, Outcome, ToolCall
from openfinance.infrastructure.db.models import ToolCallRow
from openfinance.infrastructure.db.repositories._common import _as_utc, _flush


def _domain(row: ToolCallRow) -> ToolCall:
    return ToolCall(
        id=row.id,
        household_id=WorkspaceId(row.household_id),
        user_id=UserId(row.user_id),
        channel=Channel(row.channel),
        tool=row.tool,
        arguments=row.arguments,
        outcome=Outcome(row.outcome),
        rows=row.rows,
        duration_ms=row.duration_ms,
        created_at=_as_utc(row.created_at),
    )


class SqlToolCallRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def add(self, call: ToolCall) -> None:
        self._s.add(
            ToolCallRow(
                id=call.id,
                household_id=call.household_id,
                user_id=call.user_id,
                channel=call.channel.value,
                tool=call.tool,
                arguments=call.arguments,
                outcome=call.outcome.value,
                rows=call.rows,
                duration_ms=call.duration_ms,
                created_at=call.created_at,
            )
        )
        _flush(self._s)

    def for_user(self, household_id: WorkspaceId, user_id: UserId, limit: int) -> list[ToolCall]:
        rows = self._s.scalars(
            select(ToolCallRow)
            .where(ToolCallRow.household_id == household_id, ToolCallRow.user_id == user_id)
            .order_by(ToolCallRow.created_at.desc(), ToolCallRow.id)
            .limit(limit)
        )
        return [_domain(r) for r in rows]

    def purge_before(self, cutoff: datetime) -> int:
        result = self._s.execute(delete(ToolCallRow).where(ToolCallRow.created_at < cutoff))
        return int(getattr(result, "rowcount", 0) or 0)
