"""El aviso de presupuesto superado (OF-1301)."""

from __future__ import annotations

from datetime import date

from openfinance.domain.alerts import Alert, AlertKind, Severity
from openfinance.domain.insights import Month
from openfinance.domain.savings import BudgetStatus
from openfinance.modules.budgeting.monthly import MonthlyBudgets
from openfinance.modules.sdk import ModuleContext


class OverBudgetAlerts:
    def __init__(self, monthly: MonthlyBudgets) -> None:
        self._monthly = monthly

    def alerts(self, ctx: ModuleContext, today: date) -> list[Alert]:
        month = Month.of(today)
        names = {c.id: c.name for c in ctx.categories.list()}
        found: list[Alert] = []
        for view in self._monthly.budgets(ctx, month, today):
            if view.status is not BudgetStatus.OVER:
                continue
            name = names.get(view.budget.category_id, "Categoría")
            found.append(
                Alert(
                    AlertKind.BUDGET_OVER,
                    f"budget_over:{view.budget.category_id}:{month}",
                    Severity.WARNING,
                    f"Presupuesto de {name} superado",
                    f"Gastado {view.spent.amount:.2f} de {view.limit.amount:.2f} "
                    f"{view.limit.currency.code} este mes.",
                    today,
                    view.spent - view.limit,
                )
            )
        return found
