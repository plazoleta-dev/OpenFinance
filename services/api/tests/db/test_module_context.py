# ruff: noqa: DTZ001  (la hora local del banco no lleva zona)
"""OF-1902: un módulo solo hace lo que declaró, y nunca ve más que la persona por la que actúa."""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import datetime
from uuid import uuid4

import pytest

from openfinance.domain.insights import Month
from openfinance.domain.modules import ModuleManifest, Permission
from openfinance.domain.shared.ids import TransactionId
from openfinance.domain.workspaces import Actor, Role
from openfinance.infrastructure.db.repositories import SqlUnitOfWork
from openfinance.modules.sdk import (
    ForbiddenError,
    ModuleContext,
    NotFoundError,
    TransactionQuery,
    UndeclaredPermissionError,
)

NOW = datetime(2026, 10, 20, 12)
EVERYTHING = frozenset(p.value for p in Permission)


def manifest(permissions: frozenset[str]) -> ModuleManifest:
    return ModuleManifest(
        id="example", name="Ejemplo", version="1.0.0", description="", permissions=permissions
    )


@pytest.fixture
def context(session_factory, seed):
    """Abre un contexto del módulo con esos permisos, para esa persona y ese rol."""

    @contextmanager
    def open_context(
        permissions: frozenset[str] = EVERYTHING, user=None, role: Role = Role.OWNER
    ) -> Iterator[ModuleContext]:
        person = user or seed.raul
        with session_factory() as s:
            uow = SqlUnitOfWork(s)
            household = uow.households.households_of(person.id)[0]
            yield ModuleContext(
                manifest(permissions), uow, Actor(person.id, household, role), lambda: NOW
            )

    return open_context


def first_category(ctx: ModuleContext):
    return next(c for c in ctx.categories.list() if c.slug == "super")


def some_transaction(ctx: ModuleContext) -> TransactionId:
    return ctx.transactions.search(TransactionQuery())[0].id


# Cada operación de las fachadas con el permiso que necesita.
OPERATIONS: list[tuple[str, Permission, Callable[[ModuleContext], object]]] = [
    ("categories.list", Permission.CATEGORIES_READ, lambda c: c.categories.list()),
    (
        "categories.create",
        Permission.CATEGORIES_WRITE,
        lambda c: c.categories.create("Mascotas", "pets", "teal"),
    ),
    (
        "transactions.search",
        Permission.TRANSACTIONS_READ,
        lambda c: c.transactions.search(TransactionQuery()),
    ),
    (
        "transactions.get",
        Permission.TRANSACTIONS_READ,
        lambda c: c.transactions.get(TransactionId(uuid4())),
    ),
    (
        "transactions.categorize",
        Permission.TRANSACTIONS_CATEGORIZE,
        lambda c: c.transactions.categorize(TransactionId(uuid4()), None),
    ),
    ("merchants.list", Permission.MERCHANTS_READ, lambda c: c.merchants.list()),
    ("merchants.rename", Permission.MERCHANTS_WRITE, lambda c: c.merchants.rename("GLOVO", "X")),
    ("budgets.definitions", Permission.BUDGETS_READ, lambda c: c.budgets.definitions()),
    ("budgets.allocations", Permission.BUDGETS_READ, lambda c: c.budgets.allocations()),
    (
        "transactions.shared_history",
        Permission.TRANSACTIONS_READ,
        lambda c: c.transactions.shared_history(Month(2026, 9), Month(2026, 10)),
    ),
    ("budgets.delete", Permission.BUDGETS_WRITE, lambda c: c.budgets.delete(uuid4())),  # type: ignore[arg-type]
    ("changes.record", Permission.CHANGES_RECORD, lambda c: c.changes.record("x", "x", [])),
]


class TestDeclaredPermissions:
    @pytest.mark.parametrize(
        ("name", "permission", "call"), OPERATIONS, ids=lambda v: v if isinstance(v, str) else ""
    )
    def test_an_undeclared_permission_is_an_error(self, context, name, permission, call) -> None:
        with (
            context(EVERYTHING - {permission.value}) as ctx,
            pytest.raises(UndeclaredPermissionError, match=permission.value),
        ):
            call(ctx)

    def test_the_message_names_the_module(self, context) -> None:
        with context(frozenset()) as ctx, pytest.raises(UndeclaredPermissionError) as caught:
            ctx.categories.list()
        assert "«example»" in str(caught.value)

    def test_reading_with_its_permission_works(self, context) -> None:
        with context(frozenset({"categories.read"})) as ctx:
            assert first_category(ctx).name == "Supermercado"

    def test_has_tells_what_it_declared(self, context) -> None:
        with context(frozenset({"budgets.read"})) as ctx:
            assert ctx.has(Permission.BUDGETS_READ)
            assert not ctx.has(Permission.BUDGETS_WRITE)


class TestPrivacy:
    def test_never_sees_the_partners_personal_transactions(self, context, seed) -> None:
        with context() as ctx:
            seen = ctx.transactions.search(TransactionQuery())
        assert {t.account_id for t in seen} <= {seed.joint.id, seed.raul_personal.id}
        assert not any("Peluquer" in t.description for t in seen)
        with context(user=seed.elena) as ctx:
            assert any(
                "Peluquer" in t.description for t in ctx.transactions.search(TransactionQuery())
            )

    def test_a_transaction_it_cannot_see_is_not_found(self, context, seed) -> None:
        with context(user=seed.elena) as ctx:
            hers = next(
                t.id
                for t in ctx.transactions.search(TransactionQuery())
                if t.account_id == seed.elena_personal.id
            )
        with context() as ctx:
            with pytest.raises(NotFoundError):
                ctx.transactions.get(hers)
            with pytest.raises(NotFoundError):
                ctx.transactions.categorize(hers, first_category(ctx).id)

    def test_never_sees_another_household(self, context, seed) -> None:
        with context(user=seed.ana) as ctx:
            theirs = ctx.transactions.search(TransactionQuery())[0].id
            assert {t.account_id for t in ctx.transactions.search(TransactionQuery())} == {
                seed.other_joint.id
            }
        with context() as ctx:
            with pytest.raises(NotFoundError):
                ctx.transactions.get(theirs)
            assert "Mercadona Vecinos" not in {m.name for m in ctx.merchants.list()}

    def test_merchants_only_from_what_the_person_sees(self, context, seed) -> None:
        with context() as ctx:
            assert "Peluqueria" not in {m.name for m in ctx.merchants.list()}
        with context(user=seed.elena) as ctx:
            assert "Peluqueria" in {m.name for m in ctx.merchants.list()}


class TestRoles:
    @pytest.mark.parametrize(
        "call",
        [
            lambda c: c.categories.create("Mascotas", "pets", "teal"),
            lambda c: c.transactions.categorize(some_transaction(c), first_category(c).id),
            lambda c: c.merchants.rename("GLOVO", "Glovo"),
            lambda c: c.budgets.set(first_category(c).id, "100"),
            lambda c: c.budgets.delete(first_category(c).id),
            lambda c: c.changes.record("x", "x", []),
        ],
        ids=["categories", "categorize", "merchants", "budget", "delete-budget", "changes"],
    )
    def test_a_viewer_cannot_write_through_a_module(self, context, seed, call) -> None:
        with context(user=seed.elena, role=Role.VIEWER) as ctx, pytest.raises(ForbiddenError):
            call(ctx)

    def test_a_viewer_can_still_read(self, context, seed) -> None:
        with context(user=seed.elena, role=Role.VIEWER) as ctx:
            assert ctx.transactions.search(TransactionQuery())
            assert ctx.budgets.definitions() == []


class TestWrites:
    def test_categorizing_goes_to_the_change_log_and_can_be_undone(
        self, context, seed, as_raul
    ) -> None:
        with context() as ctx:
            glovo = next(
                t for t in ctx.transactions.search(TransactionQuery()) if "Glovo" in t.description
            )
            operation = ctx.transactions.categorize(glovo.id, first_category(ctx).id)
        assert operation is not None
        assert as_raul.post(f"/api/v1/changes/{operation}/undo").json()["applied"] >= 1
        with context() as ctx:
            assert ctx.transactions.get(glovo.id).category_id is None

    def test_a_budget_set_through_the_module_shows_in_the_list(self, context) -> None:
        with context() as ctx:
            super_ = first_category(ctx)
            ctx.budgets.set(super_.id, "300")
            listed = ctx.budgets.definitions()
        assert [(b.category_id, str(b.amount.amount)) for b in listed] == [(super_.id, "300.00")]
