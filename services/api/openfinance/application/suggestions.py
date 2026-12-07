"""El movimiento sobre el que se pide una sugerencia de categoría (OF-1821).

La sugerencia la da el módulo de categorización (OF-1904); el Core solo comprueba que la persona
ve el movimiento, para que un movimiento ajeno siga siendo un 404 aunque nadie sugiera nada.
"""

from __future__ import annotations

from openfinance.application.errors import NotFoundError
from openfinance.application.ledger import visible_accounts
from openfinance.application.ports import UnitOfWork
from openfinance.domain.categories import CategorySuggestion
from openfinance.domain.ledger import Transaction
from openfinance.domain.shared.ids import TransactionId
from openfinance.domain.workspaces import Actor

__all__ = ["CategorySuggestion", "visible_transaction"]


def visible_transaction(
    uow: UnitOfWork, actor: Actor, transaction_id: TransactionId
) -> Transaction:
    """El movimiento, si la persona lo ve; si no, ``NotFoundError`` (ADR-0013)."""
    visible = {a.id for a in visible_accounts(uow, actor)}
    t = uow.transactions.get(actor.household_id, transaction_id)
    if t is None or t.voided or t.account_id not in visible:
        raise NotFoundError("Movimiento no encontrado")
    return t
