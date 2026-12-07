"""Puntos de extensión del Core (ADR-0028, OF-1903).

Son lo que el Core pregunta en el momento a un módulo: cómo categorizar las filas de un
extracto antes de enseñarlas, qué categoría sugerir, qué presupuestos hay en un mes, qué avisos
añade y qué datos crear en un hogar nuevo. El Core habla con un ``ExtensionHost``, que dice
quién responde a cada cosa en cada hogar y quién recibe cada evento. Si nadie responde, el Core
sigue con una respuesta neutra: una importación deja las filas sin categoría, no hay
presupuestos ni avisos de presupuesto.

Al arrancar, ``openfinance.main`` y ``openfinance.cli`` ponen el host de los módulos oficiales
(``openfinance.modules``); hasta entonces nadie responde.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Protocol

from openfinance.application import suggestions
from openfinance.application.ports import UnitOfWork
from openfinance.domain.alerts import Alert
from openfinance.domain.automation import Decision, RowToCategorize
from openfinance.domain.categories import CategorySuggestion
from openfinance.domain.events import DomainEvent
from openfinance.domain.insights import Month
from openfinance.domain.ledger import Account
from openfinance.domain.modules import EventName
from openfinance.domain.savings import BudgetView
from openfinance.domain.shared.ids import TransactionId, WorkspaceId
from openfinance.domain.workspaces import Actor

# --------------------------------------------------------------------------- protocolos


class Categorizer(Protocol):
    def decide(
        self, uow: UnitOfWork, actor: Actor, account: Account, rows: Sequence[RowToCategorize]
    ) -> list[Decision]:
        """Una decisión por fila, en el mismo orden: categoría, tipo, etiquetas, nota y
        comercio que proponen las reglas. Una decisión vacía no cambia nada."""
        ...


class CategorySuggester(Protocol):
    def suggest(
        self, uow: UnitOfWork, actor: Actor, transaction_id: TransactionId
    ) -> CategorySuggestion | None: ...


class BudgetSource(Protocol):
    def budgets(
        self, uow: UnitOfWork, actor: Actor, month: Month, today: date
    ) -> list[BudgetView]: ...


class AlertSource(Protocol):
    def alerts(self, uow: UnitOfWork, actor: Actor, today: date) -> list[Alert]:
        """Los avisos de hoy para esa persona; el Core los ordena y guarda los descartes."""
        ...


class HouseholdSeeder(Protocol):
    def seed(self, uow: UnitOfWork, actor: Actor) -> None:
        """Datos de partida de un hogar recién creado; quien llama hace ``commit``."""
        ...


class EventHandler(Protocol):
    def handle(self, uow: UnitOfWork, actor: Actor | None, event: DomainEvent) -> None:
        """Recibe un evento ya ocurrido. Puede llegar dos veces: tiene que tolerarlo."""
        ...


class ExtensionHost(Protocol):
    def categorizer(self, uow: UnitOfWork, household_id: WorkspaceId) -> Categorizer | None: ...
    def category_suggester(
        self, uow: UnitOfWork, household_id: WorkspaceId
    ) -> CategorySuggester | None: ...
    def budget_source(self, uow: UnitOfWork, household_id: WorkspaceId) -> BudgetSource | None: ...
    def alert_sources(self, uow: UnitOfWork, household_id: WorkspaceId) -> list[AlertSource]: ...
    def seeders(self, uow: UnitOfWork, household_id: WorkspaceId) -> list[HouseholdSeeder]: ...
    def consumers(self, uow: UnitOfWork, name: EventName, household_id: WorkspaceId) -> list[str]:
        """Los módulos que reciben ese evento en ese hogar."""
        ...

    def handler(self, consumer: str) -> EventHandler | None: ...
    def hidden_tools(self, uow: UnitOfWork, household_id: WorkspaceId) -> frozenset[str]:
        """Las herramientas de los módulos desactivados en ese hogar (OF-1906)."""
        ...

    def listens(self) -> bool:
        """Si algún módulo recibe eventos: si no, no hace falta repartir nada."""
        ...


# --------------------------------------------------------------------------- un host fijo


@dataclass(frozen=True)
class StaticHost:
    """Responde siempre lo mismo, en cualquier hogar."""

    categorizer_: Categorizer | None = None
    suggester_: CategorySuggester | None = None
    budgets_: BudgetSource | None = None
    alert_sources_: tuple[AlertSource, ...] = ()
    seeders_: tuple[HouseholdSeeder, ...] = ()
    handlers: dict[str, tuple[frozenset[EventName], EventHandler]] = field(default_factory=dict)
    """Por módulo: los eventos que recibe y quién los atiende."""

    def categorizer(self, uow: UnitOfWork, household_id: WorkspaceId) -> Categorizer | None:
        return self.categorizer_

    def category_suggester(
        self, uow: UnitOfWork, household_id: WorkspaceId
    ) -> CategorySuggester | None:
        return self.suggester_

    def budget_source(self, uow: UnitOfWork, household_id: WorkspaceId) -> BudgetSource | None:
        return self.budgets_

    def alert_sources(self, uow: UnitOfWork, household_id: WorkspaceId) -> list[AlertSource]:
        return list(self.alert_sources_)

    def seeders(self, uow: UnitOfWork, household_id: WorkspaceId) -> list[HouseholdSeeder]:
        return list(self.seeders_)

    def consumers(self, uow: UnitOfWork, name: EventName, household_id: WorkspaceId) -> list[str]:
        return sorted(c for c, (names, _) in self.handlers.items() if name in names)

    def handler(self, consumer: str) -> EventHandler | None:
        found = self.handlers.get(consumer)
        return found[1] if found else None

    def hidden_tools(self, uow: UnitOfWork, household_id: WorkspaceId) -> frozenset[str]:
        return frozenset()

    def listens(self) -> bool:
        return bool(self.handlers)


NO_EXTENSIONS = StaticHost()
"""Nadie responde: el Core da sus respuestas neutras."""

_host: ExtensionHost | None = None


def host() -> ExtensionHost:
    """El host en uso; si nadie lo ha fijado, ``NO_EXTENSIONS``."""
    return NO_EXTENSIONS if _host is None else _host


def use_host(new: ExtensionHost) -> ExtensionHost:
    """Cambia el host (al arrancar, o en un test) y devuelve el anterior."""
    global _host
    previous, _host = host(), new
    return previous


# --------------------------------------------------------------------------- lo que usa el Core


def decide_rows(
    uow: UnitOfWork, actor: Actor, account: Account, rows: Sequence[RowToCategorize]
) -> list[Decision]:
    categorizer = host().categorizer(uow, actor.household_id)
    if categorizer is None:
        return [Decision() for _ in rows]
    return categorizer.decide(uow, actor, account, rows)


def suggest_category(
    uow: UnitOfWork, actor: Actor, transaction_id: TransactionId
) -> CategorySuggestion | None:
    suggester = host().category_suggester(uow, actor.household_id)
    if suggester is None:
        suggestions.visible_transaction(uow, actor, transaction_id)  # un 404 sigue siendo un 404
        return None
    return suggester.suggest(uow, actor, transaction_id)


def budgets_for(uow: UnitOfWork, actor: Actor, month: Month, today: date) -> list[BudgetView]:
    source = host().budget_source(uow, actor.household_id)
    return [] if source is None else source.budgets(uow, actor, month, today)


def seed_household(uow: UnitOfWork, actor: Actor) -> None:
    for seeder in host().seeders(uow, actor.household_id):
        seeder.seed(uow, actor)


def module_alerts(uow: UnitOfWork, actor: Actor, today: date) -> list[Alert]:
    return [
        a
        for source in host().alert_sources(uow, actor.household_id)
        for a in source.alerts(uow, actor, today)
    ]


def hidden_tools(uow: UnitOfWork, household_id: WorkspaceId) -> frozenset[str]:
    return host().hidden_tools(uow, household_id)
