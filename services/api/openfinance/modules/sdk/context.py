"""Lo que un módulo puede hacer, y solo eso (ADR-0028, OF-1902).

Un módulo nunca recibe un ``UnitOfWork``: recibe un ``ModuleContext`` para una petición o un
evento, con la persona (``Actor``) y las fachadas de los permisos que declaró en su manifiesto.
Cada fachada llama a los mismos casos de uso que la web con ese ``Actor``, así que se aplican la
visibilidad de las cuentas personales (ADR-0013), los roles (ADR-0026) y el registro de cambios
(ADR-0017). Usar un permiso que no declaró es un error de programación del módulo
(``UndeclaredPermissionError``); escribir con el rol ``viewer``, un ``ForbiddenError`` como en
la API.
"""

from __future__ import annotations

import builtins
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from openfinance.application import automation as automation_app
from openfinance.application import categories as categories_app
from openfinance.application import changes as change_log
from openfinance.application import ledger, merchants, savings
from openfinance.application.conversion import report_transactions
from openfinance.application.errors import ForbiddenError, NotFoundError
from openfinance.application.insights import shared_scope
from openfinance.application.ports import TransactionQuery, UnitOfWork
from openfinance.domain.automation import AutomationRule
from openfinance.domain.categories import Category, CategoryId, CategoryRule
from openfinance.domain.changes import Change, Operation
from openfinance.domain.insights import Month
from openfinance.domain.ledger import Account, Transaction, TransactionKind
from openfinance.domain.merchants import Merchant
from openfinance.domain.modules import ModuleManifest, Permission
from openfinance.domain.savings import Budget, BudgetMode
from openfinance.domain.shared import Currency, Money
from openfinance.domain.shared.appearance import IconName, PaletteKey
from openfinance.domain.shared.ids import TransactionId
from openfinance.domain.workspaces import Actor

Clock = Callable[[], datetime]


@dataclass(frozen=True, slots=True)
class SharedHistory:
    currency: Currency
    transactions: list[Transaction]


class UndeclaredPermissionError(RuntimeError):
    """El módulo ha usado un permiso que no está en su manifiesto."""


class _Facade:
    def __init__(self, context: ModuleContext) -> None:
        self._ctx = context

    @property
    def _uow(self) -> UnitOfWork:
        return self._ctx._uow

    @property
    def _actor(self) -> Actor:
        return self._ctx.actor

    def _need(self, permission: Permission, *, writes: bool = False) -> None:
        self._ctx.require(permission)
        if writes and not self._actor.role.can_write:
            raise ForbiddenError("Tu rol solo permite consultar")


class Categories(_Facade):
    def list(self) -> list[Category]:
        self._need(Permission.CATEGORIES_READ)
        return categories_app.list_categories(self._uow, self._actor)

    def create(self, name: str, icon: IconName, color: PaletteKey) -> Category:
        self._need(Permission.CATEGORIES_WRITE, writes=True)
        return categories_app.create_category(self._uow, self._actor, name, icon, color)

    def _own_account(self, account: Account) -> None:
        if account.household_id != self._actor.household_id:
            raise NotFoundError("Cuenta no encontrada")

    def learned_rules(self, account: Account) -> builtins.list[CategoryRule]:
        """Las reglas «comercio → categoría» que aplican a esa cuenta: las del hogar y, en una
        personal, las de su titular."""
        self._need(Permission.CATEGORIES_READ)
        self._own_account(account)
        return categories_app.rules_for_account(self._uow, account)

    def automation_rules(self, account: Account) -> builtins.list[AutomationRule]:
        """Las reglas con condiciones que aplican a esa cuenta (ADR-0020)."""
        self._need(Permission.CATEGORIES_READ)
        self._own_account(account)
        return automation_app.rules_for_account(self._uow, self._actor.household_id, account)


class Transactions(_Facade):
    def search(self, query: TransactionQuery) -> list[Transaction]:
        """Movimientos de las cuentas que ve la persona, con los filtros de la web."""
        self._need(Permission.TRANSACTIONS_READ)
        return ledger.list_transactions(self._uow, self._actor, query)

    def get(self, transaction_id: TransactionId) -> Transaction:
        self._need(Permission.TRANSACTIONS_READ)
        t = self._uow.transactions.get(self._actor.household_id, transaction_id)
        visible = {a.id for a in ledger.visible_accounts(self._uow, self._actor)}
        if t is None or t.voided or t.account_id not in visible:
            raise NotFoundError("Movimiento no encontrado")
        return t

    def is_split(self, transaction_id: TransactionId) -> bool:
        """Si el movimiento está dividido: entonces la categoría va en cada parte."""
        self._need(Permission.TRANSACTIONS_READ)
        found = self._uow.splits.for_transactions(self._actor.household_id, [transaction_id])
        return transaction_id in found

    def category_counts(
        self, merchants: Sequence[str], kind: TransactionKind, exclude: TransactionId
    ) -> list[tuple[CategoryId, int, datetime]]:
        """(categoría, cuántos, el más reciente) entre los movimientos con categoría de esas
        variantes de comercio y ese tipo, solo de las cuentas que ve la persona."""
        self._need(Permission.TRANSACTIONS_READ)
        accounts = [a.id for a in ledger.visible_accounts(self._uow, self._actor)]
        return self._uow.transactions.category_counts(
            self._actor.household_id, accounts, list(merchants), kind, exclude
        )

    def shared_history(self, first: Month, last: Month) -> SharedHistory:
        """Los movimientos de la conjunta y las huchas de esos meses, en la moneda del hogar,
        como en los gráficos: nunca los de una cuenta personal (ADR-0013)."""
        self._need(Permission.TRANSACTIONS_READ)
        scope = shared_scope(self._uow, self._actor)
        transactions = report_transactions(
            self._uow, self._actor.household_id, scope.accounts, first.start, last.end
        )
        return SharedHistory(scope.currency, transactions)

    def categorize(
        self, transaction_id: TransactionId, category_id: CategoryId | None, *, learn: bool = False
    ) -> UUID | None:
        """Pone o quita la categoría como «Categoría» en el detalle; devuelve la operación
        para deshacerla. ``learn`` guarda además la regla, como «Aplicar siempre»."""
        self._need(Permission.TRANSACTIONS_CATEGORIZE, writes=True)
        result = categories_app.categorize_transaction(
            self._uow, self._actor, transaction_id, category_id, self._ctx.now(), learn=learn
        )
        return result.operation_id


class Merchants(_Facade):
    def list(self) -> list[merchants.MerchantView]:
        self._need(Permission.MERCHANTS_READ)
        return merchants.list_merchants(self._uow, self._actor)

    def named(self, key: str) -> Merchant | None:
        """El comercio con nombre propio que agrupa esa variante, si lo hay."""
        self._need(Permission.MERCHANTS_READ)
        return self._uow.merchants.for_keys(self._actor.household_id, [key]).get(key)

    def rename(self, key: str, name: str) -> UUID | None:
        self._need(Permission.MERCHANTS_WRITE, writes=True)
        _, operation_id = merchants.rename_merchant(
            self._uow, self._actor, key, name, self._ctx.now()
        )
        return operation_id


class Budgets(_Facade):
    def definitions(self) -> list[Budget]:
        """Los presupuestos del hogar: categoría, importe base, modo y mes de inicio."""
        self._need(Permission.BUDGETS_READ)
        return self._uow.budgets.for_household(self._actor.household_id)

    def allocations(self) -> dict[tuple[CategoryId, Month], Money]:
        """Los importes propios de un mes (OF-1203), por categoría y mes."""
        self._need(Permission.BUDGETS_READ)
        return self._uow.budgets.overrides(self._actor.household_id)

    def set(
        self, category_id: CategoryId, amount: str, mode: BudgetMode = BudgetMode.LIMIT
    ) -> Budget:
        self._need(Permission.BUDGETS_WRITE, writes=True)
        return savings.set_budget(
            self._uow, self._actor, category_id, amount, mode, self._ctx.now().date()
        )

    def delete(self, category_id: CategoryId) -> None:
        self._need(Permission.BUDGETS_WRITE, writes=True)
        savings.delete_budget(self._uow, self._actor, category_id)


class Changes(_Facade):
    def record(self, action: str, summary: str, changes: Sequence[Change]) -> Operation | None:
        """Anota una operación que se puede deshacer, a nombre de la persona (ADR-0017)."""
        self._need(Permission.CHANGES_RECORD, writes=True)
        operation = change_log.record(
            self._uow, self._actor, action, summary, changes, self._ctx.now()
        )
        self._uow.commit()
        return operation


class ModuleContext:
    """El módulo, la persona por la que actúa y las fachadas de sus permisos."""

    def __init__(
        self, manifest: ModuleManifest, uow: UnitOfWork, actor: Actor, clock: Clock
    ) -> None:
        self.manifest = manifest
        self.actor = actor
        self._uow = uow
        self._clock = clock
        self.categories = Categories(self)
        self.transactions = Transactions(self)
        self.merchants = Merchants(self)
        self.budgets = Budgets(self)
        self.changes = Changes(self)

    def now(self) -> datetime:
        return self._clock()

    def has(self, permission: Permission) -> bool:
        return permission.value in self.manifest.permissions

    def require(self, permission: Permission) -> None:
        if not self.has(permission):
            raise UndeclaredPermissionError(
                f"El módulo «{self.manifest.id}» no declaró el permiso «{permission.value}»"
            )
