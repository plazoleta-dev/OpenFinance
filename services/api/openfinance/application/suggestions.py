"""Sugerencia de categoría para un gasto sin categoría (OF-1821).

Es determinista: la categoría que más se repite entre los otros gastos del mismo comercio (con
todas las variantes que agrupa, si tiene nombre propio), con cuántos la respaldan. Solo cuenta
lo que ve quien pregunta: los movimientos de la cuenta personal de la pareja no respaldan nada,
ni dejan ver que existen (ADR-0013). Sin ningún movimiento que la respalde no hay sugerencia.
"""

from __future__ import annotations

from dataclasses import dataclass

from openfinance.application.errors import NotFoundError
from openfinance.application.ledger import visible_accounts
from openfinance.application.ports import UnitOfWork
from openfinance.domain.categories import CategoryId, merchant_label
from openfinance.domain.ledger import Transaction, TransactionKind
from openfinance.domain.shared.ids import TransactionId
from openfinance.domain.workspaces import Actor


@dataclass(frozen=True, slots=True)
class CategorySuggestion:
    category_id: CategoryId
    count: int
    """Cuántos otros movimientos del comercio, de los que ves, están en esa categoría."""
    merchant: str
    """Nombre legible del comercio."""


def visible_transaction(
    uow: UnitOfWork, actor: Actor, transaction_id: TransactionId
) -> Transaction:
    """El movimiento, si la persona lo ve; si no, ``NotFoundError`` (ADR-0013)."""
    visible = {a.id for a in visible_accounts(uow, actor)}
    t = uow.transactions.get(actor.household_id, transaction_id)
    if t is None or t.voided or t.account_id not in visible:
        raise NotFoundError("Movimiento no encontrado")
    return t


def suggest_category(
    uow: UnitOfWork, actor: Actor, transaction_id: TransactionId
) -> CategorySuggestion | None:
    accounts = [a.id for a in visible_accounts(uow, actor)]
    t = visible_transaction(uow, actor, transaction_id)
    if t.kind is not TransactionKind.EXPENSE or t.category_id is not None or not t.merchant:
        return None
    if t.id in uow.splits.for_transactions(actor.household_id, [t.id]):
        return None  # dividido: la categoría va en cada parte
    merchant = uow.merchants.for_keys(actor.household_id, [t.merchant]).get(t.merchant)
    keys = sorted(merchant.keys) if merchant else [t.merchant]
    counts = uow.transactions.category_counts(
        actor.household_id, accounts, keys, TransactionKind.EXPENSE, t.id
    )
    shown = {c.id: c for c in uow.categories.for_household(actor.household_id) if not c.hidden}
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
