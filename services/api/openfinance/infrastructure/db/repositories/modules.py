"""Qué módulos están activados en cada hogar (ADR-0028, OF-1906)."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from openfinance.domain.shared.ids import WorkspaceId
from openfinance.infrastructure.db.models import HouseholdModuleRow
from openfinance.infrastructure.db.repositories._common import _flush


class SqlHouseholdModuleRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def disabled(self, household_id: WorkspaceId) -> frozenset[str]:
        rows = self._s.scalars(
            select(HouseholdModuleRow.module_id).where(
                HouseholdModuleRow.household_id == household_id,
                HouseholdModuleRow.enabled.is_(False),
            )
        )
        return frozenset(rows)

    def set_enabled(self, household_id: WorkspaceId, module_id: str, enabled: bool) -> None:
        row = self._s.get(HouseholdModuleRow, (household_id, module_id))
        if row is None:
            self._s.add(
                HouseholdModuleRow(household_id=household_id, module_id=module_id, enabled=enabled)
            )
        else:
            row.enabled = enabled
        _flush(self._s)
