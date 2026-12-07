"""OF-1904: la categorización como módulo oficial, solo con los permisos que declara."""

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import replace
from datetime import UTC, datetime

import pytest

from openfinance.application import extensions
from openfinance.domain.automation import Fixed, RowToCategorize, RowView
from openfinance.domain.ledger import TransactionKind
from openfinance.domain.modules import Permission
from openfinance.domain.shared import Money
from openfinance.domain.workspaces import Actor, Role
from openfinance.infrastructure.db.repositories import SqlUnitOfWork
from openfinance.modules import categorization
from openfinance.modules.sdk import (
    ModuleContext,
    ModuleHost,
    NotFoundError,
    UndeclaredPermissionError,
)

from .test_changes_api import category, patch, tx_id

NOW = datetime(2026, 10, 20, 12, tzinfo=UTC)


def row(description: str, merchant: str) -> RowToCategorize:
    view = RowView(
        description=description,
        merchant=merchant,
        amount=Money.of("-12.50", "EUR"),
        kind=TransactionKind.EXPENSE,
        account_id="",
    )
    return RowToCategorize(view, Fixed())


@pytest.fixture
def context(session_factory, seed):
    """Un contexto del módulo de categorización para esa persona, con esos permisos."""

    @contextmanager
    def open_context(
        permissions: frozenset[str] | None = None, user=None
    ) -> Iterator[ModuleContext]:
        person = user or seed.raul
        manifest = categorization.MANIFEST
        if permissions is not None:
            manifest = replace(manifest, permissions=permissions)
        with session_factory() as s:
            uow = SqlUnitOfWork(s)
            household = uow.households.households_of(person.id)[0]
            yield ModuleContext(manifest, uow, Actor(person.id, household, Role.OWNER), lambda: NOW)

    return open_context


def learn_glovo(as_raul) -> str:
    """Raúl pone «Supermercado» a Glovo con «Aplicar siempre»."""
    glovo, super_ = tx_id(as_raul, "Glovo"), category(as_raul, "super")
    assert patch(as_raul, glovo, category_id=super_, learn=True).status_code == 200
    return super_


def run_everything(ctx: ModuleContext, seed) -> None:
    """Todo lo que hace el módulo: decidir filas y sugerir una categoría."""
    categorization.MODULE.categorizer.decide(ctx, seed.joint, [row("Glovo 50% dto", "GLOVO DTO")])  # type: ignore[union-attr]
    mercadona = next(
        t.id for t in ctx.transactions.search(_query()) if "Mercadona" in t.description
    )
    categorization.MODULE.category_suggester.suggest(ctx, mercadona)  # type: ignore[union-attr]


def _query():
    from openfinance.modules.sdk import TransactionQuery

    return TransactionQuery()


class TestPermissions:
    def test_it_works_with_exactly_what_it_declares(self, context, seed) -> None:
        with context() as ctx:
            run_everything(ctx, seed)

    @pytest.mark.parametrize("permission", sorted(categorization.MANIFEST.permissions))
    def test_each_declared_permission_is_needed(self, context, seed, permission) -> None:
        with context() as full:
            glovo = next(
                t.id for t in full.transactions.search(_query()) if "Glovo" in t.description
            )
        module = categorization.MODULE
        calls = [
            lambda ctx: module.categorizer.decide(  # type: ignore[union-attr]
                ctx, seed.joint, [row("Glovo 50% dto", "GLOVO DTO")]
            ),
            lambda ctx: module.category_suggester.suggest(ctx, glovo),  # type: ignore[union-attr]
        ]
        refused = []
        with context(categorization.MANIFEST.permissions - {permission}) as ctx:
            for call in calls:
                try:
                    call(ctx)
                except UndeclaredPermissionError as error:
                    refused.append(str(error))
        assert refused and all(permission in r for r in refused)

    def test_it_asks_for_nothing_that_writes(self) -> None:
        writes = {
            Permission.CATEGORIES_WRITE,
            Permission.TRANSACTIONS_CATEGORIZE,
            Permission.MERCHANTS_WRITE,
            Permission.BUDGETS_READ,
            Permission.BUDGETS_WRITE,
            Permission.ALERTS_PUBLISH,
            Permission.CHANGES_RECORD,
        }
        assert not categorization.MANIFEST.permissions & {p.value for p in writes}


class TestCategorizer:
    def test_a_learned_rule_categorizes_the_row(self, as_raul, context, seed) -> None:
        super_ = learn_glovo(as_raul)
        with context() as ctx:
            [decision] = categorization.MODULE.categorizer.decide(  # type: ignore[union-attr]
                ctx, seed.joint, [row("Glovo 50% dto", "GLOVO DTO")]
            )
        assert str(decision.category_id) == super_

    def test_a_hidden_category_is_not_proposed(self, as_raul, context, seed) -> None:
        super_ = learn_glovo(as_raul)
        assert (
            as_raul.patch(f"/api/v1/categories/{super_}", json={"hidden": True}).status_code == 200
        )
        with context() as ctx:
            [decision] = categorization.MODULE.categorizer.decide(  # type: ignore[union-attr]
                ctx, seed.joint, [row("Glovo 50% dto", "GLOVO DTO")]
            )
        assert decision.category_id is None

    def test_rules_of_another_household_account_are_not_reachable(self, context, seed) -> None:
        with context() as ctx, pytest.raises(NotFoundError):
            ctx.categories.learned_rules(seed.other_joint)
        with context() as ctx, pytest.raises(NotFoundError):
            ctx.categories.automation_rules(seed.other_joint)


class TestSuggester:
    def test_a_transaction_of_the_partners_personal_account_is_not_found(
        self, context, seed
    ) -> None:
        with context(user=seed.elena) as ctx:
            hers = next(
                t.id
                for t in ctx.transactions.search(_query())
                if t.account_id == seed.elena_personal.id
            )
        with context() as ctx, pytest.raises(NotFoundError):
            categorization.MODULE.category_suggester.suggest(ctx, hers)  # type: ignore[union-attr]

    def test_counts_only_what_the_person_sees(self, context, seed) -> None:
        with context() as ctx:
            seen = {t.account_id for t in ctx.transactions.search(_query())}
            counts = ctx.transactions.category_counts(
                ["PELUQUERIA"], TransactionKind.EXPENSE, next(iter(_ids(ctx)))
            )
        assert seed.elena_personal.id not in seen
        assert counts == []


def _ids(ctx: ModuleContext):
    return [t.id for t in ctx.transactions.search(_query())]


class TestInTheCore:
    def test_the_core_asks_the_module(self, app) -> None:
        host = extensions.host()
        assert isinstance(host, ModuleHost)
        assert [m.manifest.id for m in host.modules] == ["categorization"]
