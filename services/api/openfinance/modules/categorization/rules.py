"""Las reglas al importar: las que has escrito y, si nada la fija, la aprendida (ADR-0020)."""

from __future__ import annotations

from collections.abc import Sequence

from openfinance.domain.automation import Decision, RowToCategorize, decide
from openfinance.domain.categories import CategoryId, best_rule
from openfinance.domain.ledger import Account, TransactionKind
from openfinance.modules.sdk import ModuleContext


class RuleCategorizer:
    def decide(
        self, ctx: ModuleContext, account: Account, rows: Sequence[RowToCategorize]
    ) -> list[Decision]:
        learned_rules = ctx.categories.learned_rules(account)
        explicit = ctx.categories.automation_rules(account)
        hidden = {c.id for c in ctx.categories.list() if c.hidden}
        decisions = []
        for row in rows:
            learned: CategoryId | None = None
            if row.view.kind is TransactionKind.EXPENSE:
                rule = best_rule(learned_rules, row.view.merchant)
                if rule is not None and rule.category_id not in hidden:
                    learned = rule.category_id
            decisions.append(decide(explicit, row.view, row.fixed, learned))
        return decisions
