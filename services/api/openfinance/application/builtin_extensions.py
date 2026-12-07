"""Lo que el Core hace hoy en cada punto de extensión (ADR-0028, OF-1903).

Es el host por defecto mientras la categorización y los presupuestos no son módulos (OF-1904,
OF-1905): con él nada cambia para un hogar.
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date

from openfinance.application import automation, categories, savings, suggestions
from openfinance.application.extensions import RowToCategorize, StaticHost
from openfinance.application.ports import UnitOfWork
from openfinance.domain.automation import Decision, decide
from openfinance.domain.categories import best_rule
from openfinance.domain.insights import Month
from openfinance.domain.ledger import Account, TransactionKind
from openfinance.domain.shared.ids import TransactionId
from openfinance.domain.workspaces import Actor


class _BuiltInCategorizer:
    """Reglas aprendidas («comercio → categoría») y reglas con condiciones (ADR-0020)."""

    def decide(
        self, uow: UnitOfWork, actor: Actor, account: Account, rows: Sequence[RowToCategorize]
    ) -> list[Decision]:
        learned_rules = categories.rules_for_account(uow, account)
        explicit = automation.rules_for_account(uow, actor.household_id, account)
        hidden = {c.id for c in uow.categories.for_household(actor.household_id) if c.hidden}
        decisions = []
        for row in rows:
            learned = None
            if row.view.kind is TransactionKind.EXPENSE:
                rule = best_rule(learned_rules, row.view.merchant)
                if rule is not None and rule.category_id not in hidden:
                    learned = rule.category_id
            decisions.append(decide(explicit, row.view, row.fixed, learned))
        return decisions


class _BuiltInSuggester:
    def suggest(
        self, uow: UnitOfWork, actor: Actor, transaction_id: TransactionId
    ) -> suggestions.CategorySuggestion | None:
        return suggestions.suggest_category(uow, actor, transaction_id)


class _BuiltInBudgets:
    def budgets(
        self, uow: UnitOfWork, actor: Actor, month: Month, today: date
    ) -> list[savings.BudgetView]:
        return savings.list_budgets(uow, actor, month, today)


BUILT_IN = StaticHost(_BuiltInCategorizer(), _BuiltInSuggester(), _BuiltInBudgets())
"""Lo que hace el Core hoy, hasta que cada cosa pase a su módulo."""
