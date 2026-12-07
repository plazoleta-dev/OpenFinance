"""Lo que el Core responde en los puntos de extensión que aún no son de un módulo (ADR-0028).

La categorización ya es un módulo (OF-1904); los presupuestos lo serán con OF-1905. Es también
lo que responde el host mientras ``openfinance.main`` no ha puesto el de los módulos.
"""

from __future__ import annotations

from datetime import date

from openfinance.application import savings
from openfinance.application.extensions import StaticHost
from openfinance.application.ports import UnitOfWork
from openfinance.domain.insights import Month
from openfinance.domain.workspaces import Actor


class _BuiltInBudgets:
    def budgets(
        self, uow: UnitOfWork, actor: Actor, month: Month, today: date
    ) -> list[savings.BudgetView]:
        return savings.list_budgets(uow, actor, month, today)


BUILT_IN = StaticHost(budgets_=_BuiltInBudgets())
"""Lo que hace el Core hoy en lo que aún no es de ningún módulo."""
