"""Sugerencia de categoría para un gasto sin categoría (OF-1821).

Es determinista: la categoría que más se repite entre los otros gastos del mismo comercio (con
todas las variantes que agrupa, si tiene nombre propio), con cuántos la respaldan. Solo cuenta
lo que ve quien pregunta: los movimientos de la cuenta personal de la pareja no respaldan nada,
ni dejan ver que existen (ADR-0013). Sin ningún movimiento que la respalde no hay sugerencia.
"""

from __future__ import annotations

from openfinance.domain.categories import CategorySuggestion, merchant_label
from openfinance.domain.ledger import TransactionKind
from openfinance.domain.shared.ids import TransactionId
from openfinance.modules.sdk import ModuleContext


class MerchantSuggester:
    def suggest(
        self, ctx: ModuleContext, transaction_id: TransactionId
    ) -> CategorySuggestion | None:
        t = ctx.transactions.get(transaction_id)
        if t.kind is not TransactionKind.EXPENSE or t.category_id is not None or not t.merchant:
            return None
        if ctx.transactions.is_split(t.id):
            return None  # dividido: la categoría va en cada parte
        merchant = ctx.merchants.named(t.merchant)
        keys = sorted(merchant.keys) if merchant else [t.merchant]
        counts = ctx.transactions.category_counts(keys, TransactionKind.EXPENSE, t.id)
        shown = {c.id: c for c in ctx.categories.list() if not c.hidden}
        candidates = [(c, n, last) for c, n, last in counts if c in shown and n > 0]
        if not candidates:
            return None

        # Más movimientos; a igualdad, la usada más recientemente; después, por nombre.
        candidates.sort(key=lambda item: shown[item[0]].key)
        candidates.sort(key=lambda item: (item[1], item[2]), reverse=True)
        category, n, _ = candidates[0]
        return CategorySuggestion(
            category, n, merchant.name if merchant else merchant_label(t.merchant)
        )
