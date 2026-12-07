"""Lo que lleva cada presupuesto en un mes (OF-401, OF-1203, ADR-0022).

Como los gráficos, todo se calcula solo con la conjunta y las huchas (ADR-0013). Un sobre mira
hacia atrás hasta su mes de inicio (con el límite de ``MAX_ENVELOPE_MONTHS``) para saber qué
arrastra; las cuotas fijas ya están comprometidas y solo cuentan para el aviso de «cerca».
"""

from __future__ import annotations

from datetime import date

from openfinance.domain.categories import CategoryId
from openfinance.domain.insights import Month, by_month, spending_by_category
from openfinance.domain.savings import (
    BUDGET_HISTORY_MONTHS,
    MAX_ENVELOPE_MONTHS,
    BudgetMode,
    BudgetView,
    allocation,
    budget_status,
    carried_into,
    detect_recurring,
    envelope_status,
    is_fixed,
    pending_charges,
)
from openfinance.domain.shared import Money
from openfinance.modules.sdk import ModuleContext


class MonthlyBudgets:
    def budgets(self, ctx: ModuleContext, month: Month, today: date) -> list[BudgetView]:
        budgets = ctx.budgets.definitions()
        recent_from = month.shift(-BUDGET_HISTORY_MONTHS)
        from_month = recent_from
        for b in budgets:
            if b.mode is BudgetMode.ENVELOPE and b.started is not None:
                from_month = min(from_month, max(b.started, month.shift(-MAX_ENVELOPE_MONTHS)))
        shared = ctx.transactions.shared_history(from_month, month)
        cur, history = shared.currency, shared.transactions
        txns = [t for t in history if Month.of(t.booked_at) == month]
        spent = spending_by_category(txns, cur)
        per_month: dict[CategoryId | None, dict[Month, Money]] = {}
        for m, group in by_month(history).items():
            for category_id, money in spending_by_category(group, cur).items():
                per_month.setdefault(category_id, {})[m] = money
        recurring = detect_recurring(
            [t for t in history if t.booked_at >= recent_from.start], cur, today
        )
        merchants = {r.merchant for r in recurring}
        fixed: dict[CategoryId | None, Money] = {}
        for t in txns:
            if is_fixed(t, merchants):
                fixed[t.category_id] = fixed.get(t.category_id, Money.zero(cur)) - t.amount
        if month == Month.of(today):
            for p in pending_charges(recurring, txns, today):
                if not p.late:
                    fixed[p.category_id] = fixed.get(p.category_id, Money.zero(cur)) + p.amount
        order = {c.id: c.position for c in ctx.categories.list()}
        all_overrides = ctx.budgets.allocations()
        views = []
        for b in budgets:
            s = spent.get(b.category_id, Money.zero(cur))
            f = fixed.get(b.category_id, Money.zero(cur))
            own = {m: amount for (c, m), amount in all_overrides.items() if c == b.category_id}
            allocated = allocation(b, own, month)
            carried = carried_into(b, own, per_month.get(b.category_id, {}), month)
            if b.mode is BudgetMode.ENVELOPE:
                percent, status = envelope_status(s, allocated + carried, f)
            else:
                percent, status = budget_status(s, allocated, f)
            views.append(BudgetView(b, s, percent, status, f, allocated, carried, month in own))
        views.sort(key=lambda v: order.get(v.budget.category_id, 1_000))
        return views
