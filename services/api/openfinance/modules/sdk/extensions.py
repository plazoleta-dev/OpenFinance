"""Cómo se enchufa un módulo en los puntos de extensión del Core (ADR-0028, OF-1904).

Un módulo no ve el ``UnitOfWork``: implementa estos protocolos, que reciben un ``ModuleContext``
con la persona y las fachadas de sus permisos, y se publica como un ``Module``. ``ModuleHost``
es lo que el Core usa como ``ExtensionHost``: para cada punto, el módulo que lo implementa y,
si no hay ninguno, la respuesta neutra del Core.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Protocol

from openfinance.application import extensions as core
from openfinance.application.extensions import ExtensionHost
from openfinance.application.ports import UnitOfWork
from openfinance.domain.alerts import Alert
from openfinance.domain.automation import Decision, RowToCategorize
from openfinance.domain.categories import CategorySuggestion
from openfinance.domain.events import DomainEvent
from openfinance.domain.insights import Month
from openfinance.domain.ledger import Account
from openfinance.domain.modules import (
    EventName,
    ExtensionPoint,
    ModuleError,
    ModuleManifest,
    Permission,
)
from openfinance.domain.savings import BudgetView
from openfinance.domain.shared.ids import TransactionId, WorkspaceId
from openfinance.domain.workspaces import Actor
from openfinance.modules.sdk.context import Clock, ModuleContext


class Categorizer(Protocol):
    def decide(
        self, ctx: ModuleContext, account: Account, rows: Sequence[RowToCategorize]
    ) -> list[Decision]:
        """Una decisión por fila, en el mismo orden; una decisión vacía no cambia nada."""
        ...


class CategorySuggester(Protocol):
    def suggest(
        self, ctx: ModuleContext, transaction_id: TransactionId
    ) -> CategorySuggestion | None:
        """``NotFoundError`` si la persona no ve el movimiento; ``None`` si no hay sugerencia."""
        ...


class BudgetSource(Protocol):
    def budgets(self, ctx: ModuleContext, month: Month, today: date) -> list[BudgetView]:
        """Los presupuestos de ese mes con lo gastado, en el orden de las categorías."""
        ...


class AlertSource(Protocol):
    def alerts(self, ctx: ModuleContext, today: date) -> list[Alert]:
        """Los avisos de hoy para la persona. Necesita el permiso ``alerts.publish``."""
        ...


class HouseholdSeeder(Protocol):
    def seed(self, ctx: ModuleContext) -> None:
        """Datos de partida de un hogar recién creado, por cuenta de quien lo funda."""
        ...


class EventHandler(Protocol):
    def handle(self, ctx: ModuleContext | None, event: DomainEvent) -> None:
        """Un evento ya ocurrido; ``ctx`` es ``None`` si quien lo causó ya no está en el hogar.
        Puede llegar dos veces: tiene que tolerarlo."""
        ...


@dataclass(frozen=True)
class Module:
    """Un módulo: su manifiesto y lo que implementa de lo que declara."""

    manifest: ModuleManifest
    categorizer: Categorizer | None = None
    category_suggester: CategorySuggester | None = None
    budget_source: BudgetSource | None = None
    alert_source: AlertSource | None = None
    household_seeder: HouseholdSeeder | None = None
    events: EventHandler | None = None

    def implemented(self) -> frozenset[str]:
        points = {
            ExtensionPoint.CATEGORIZER: self.categorizer,
            ExtensionPoint.CATEGORY_SUGGESTER: self.category_suggester,
            ExtensionPoint.BUDGET_SOURCE: self.budget_source,
            ExtensionPoint.ALERT_SOURCE: self.alert_source,
            ExtensionPoint.HOUSEHOLD_SEEDER: self.household_seeder,
        }
        return frozenset(p.value for p, impl in points.items() if impl is not None)


def check_module(module: Module) -> None:
    """Lo que declara el manifiesto es lo que implementa, ni más ni menos."""
    where = f"Módulo «{module.manifest.id}»"
    declared, implemented = module.manifest.extension_points, module.implemented()
    if declared != implemented:
        missing = sorted(declared - implemented)
        extra = sorted(implemented - declared)
        detail = "; ".join(
            part
            for part in (
                f"declara sin implementar: {', '.join(missing)}" if missing else "",
                f"implementa sin declarar: {', '.join(extra)}" if extra else "",
            )
            if part
        )
        raise ModuleError(f"{where}: {detail}")
    if bool(module.manifest.events) != (module.events is not None):
        raise ModuleError(f"{where}: si recibe eventos, necesita quien los atienda, y al revés")
    if (
        module.alert_source is not None
        and Permission.ALERTS_PUBLISH.value not in module.manifest.permissions
    ):
        raise ModuleError(f"{where}: para dar avisos necesita el permiso «alerts.publish»")


def _now() -> datetime:
    return datetime.now(UTC)


class _Categorizer:
    def __init__(self, module: Module, impl: Categorizer, clock: Clock) -> None:
        self._module, self._impl, self._clock = module, impl, clock

    def decide(
        self, uow: UnitOfWork, actor: Actor, account: Account, rows: Sequence[RowToCategorize]
    ) -> list[Decision]:
        ctx = ModuleContext(self._module.manifest, uow, actor, self._clock)
        return self._impl.decide(ctx, account, rows)


class _Suggester:
    def __init__(self, module: Module, impl: CategorySuggester, clock: Clock) -> None:
        self._module, self._impl, self._clock = module, impl, clock

    def suggest(
        self, uow: UnitOfWork, actor: Actor, transaction_id: TransactionId
    ) -> CategorySuggestion | None:
        ctx = ModuleContext(self._module.manifest, uow, actor, self._clock)
        return self._impl.suggest(ctx, transaction_id)


class _Budgets:
    def __init__(self, module: Module, impl: BudgetSource, clock: Clock) -> None:
        self._module, self._impl, self._clock = module, impl, clock

    def budgets(self, uow: UnitOfWork, actor: Actor, month: Month, today: date) -> list[BudgetView]:
        ctx = ModuleContext(self._module.manifest, uow, actor, self._clock)
        return self._impl.budgets(ctx, month, today)


class _Alerts:
    def __init__(self, module: Module, impl: AlertSource, clock: Clock) -> None:
        self._module, self._impl, self._clock = module, impl, clock

    def alerts(self, uow: UnitOfWork, actor: Actor, today: date) -> list[Alert]:
        ctx = ModuleContext(self._module.manifest, uow, actor, self._clock)
        ctx.require(Permission.ALERTS_PUBLISH)
        return self._impl.alerts(ctx, today)


class _Seeder:
    def __init__(self, module: Module, impl: HouseholdSeeder, clock: Clock) -> None:
        self._module, self._impl, self._clock = module, impl, clock

    def seed(self, uow: UnitOfWork, actor: Actor) -> None:
        self._impl.seed(ModuleContext(self._module.manifest, uow, actor, self._clock))


class _Handler:
    def __init__(self, module: Module, impl: EventHandler, clock: Clock) -> None:
        self._module, self._impl, self._clock = module, impl, clock

    def handle(self, uow: UnitOfWork, actor: Actor | None, event: DomainEvent) -> None:
        ctx = (
            None if actor is None else ModuleContext(self._module.manifest, uow, actor, self._clock)
        )
        self._impl.handle(ctx, event)


class ModuleHost:
    """El ``ExtensionHost`` de los módulos; lo que ninguno implementa lo responde ``fallback``."""

    def __init__(
        self,
        modules: Sequence[Module],
        fallback: ExtensionHost = core.NO_EXTENSIONS,
        clock: Callable[[], datetime] = _now,
    ) -> None:
        self._modules = tuple(modules)
        self._fallback = fallback
        self._clock = clock

    @property
    def modules(self) -> tuple[Module, ...]:
        return self._modules

    def _on(self, uow: UnitOfWork, household_id: WorkspaceId) -> list[Module]:
        """Los módulos activados en ese hogar (OF-1906)."""
        disabled = uow.modules.disabled(household_id)
        return [m for m in self._modules if m.manifest.id not in disabled]

    def categorizer(self, uow: UnitOfWork, household_id: WorkspaceId) -> core.Categorizer | None:
        for m in self._on(uow, household_id):
            if m.categorizer is not None:
                return _Categorizer(m, m.categorizer, self._clock)
        return self._fallback.categorizer(uow, household_id)

    def category_suggester(
        self, uow: UnitOfWork, household_id: WorkspaceId
    ) -> core.CategorySuggester | None:
        for m in self._on(uow, household_id):
            if m.category_suggester is not None:
                return _Suggester(m, m.category_suggester, self._clock)
        return self._fallback.category_suggester(uow, household_id)

    def budget_source(self, uow: UnitOfWork, household_id: WorkspaceId) -> core.BudgetSource | None:
        for m in self._on(uow, household_id):
            if m.budget_source is not None:
                return _Budgets(m, m.budget_source, self._clock)
        return self._fallback.budget_source(uow, household_id)

    def alert_sources(self, uow: UnitOfWork, household_id: WorkspaceId) -> list[core.AlertSource]:
        own: list[core.AlertSource] = [
            _Alerts(m, m.alert_source, self._clock)
            for m in self._on(uow, household_id)
            if m.alert_source is not None
        ]
        return own + self._fallback.alert_sources(uow, household_id)

    def seeders(self, uow: UnitOfWork, household_id: WorkspaceId) -> list[core.HouseholdSeeder]:
        own: list[core.HouseholdSeeder] = [
            _Seeder(m, m.household_seeder, self._clock)
            for m in self._on(uow, household_id)
            if m.household_seeder is not None
        ]
        return own + self._fallback.seeders(uow, household_id)

    def consumers(self, uow: UnitOfWork, name: EventName, household_id: WorkspaceId) -> list[str]:
        on = self._on(uow, household_id)
        own = [m.manifest.id for m in on if name.value in m.manifest.events]
        return sorted(own + self._fallback.consumers(uow, name, household_id))

    def handler(self, consumer: str) -> core.EventHandler | None:
        for m in self._modules:
            if m.manifest.id == consumer and m.events is not None:
                return _Handler(m, m.events, self._clock)
        return self._fallback.handler(consumer)

    def hidden_tools(self, uow: UnitOfWork, household_id: WorkspaceId) -> frozenset[str]:
        disabled = uow.modules.disabled(household_id)
        own = {t for m in self._modules if m.manifest.id in disabled for t in m.manifest.tools}
        return frozenset(own) | self._fallback.hidden_tools(uow, household_id)

    def listens(self) -> bool:
        return any(m.events is not None for m in self._modules) or self._fallback.listens()


def install(modules: Sequence[Module]) -> ModuleHost:
    """Pone estos módulos como el ``ExtensionHost`` del Core y lo devuelve."""
    host = ModuleHost(modules)
    core.use_host(host)
    return host
