"""OF-1905: los presupuestos como módulo oficial, y lo que pasa en el Core sin él."""

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import replace
from datetime import UTC, datetime

import pytest

from openfinance.application import extensions
from openfinance.application.extensions import NO_EXTENSIONS
from openfinance.application.tools.catalog import BudgetArguments, _budgets
from openfinance.domain.insights import Month
from openfinance.domain.modules import ModuleError
from openfinance.domain.workspaces import Actor, Role
from openfinance.infrastructure.db.repositories import SqlUnitOfWork
from openfinance.infrastructure.time import local_today
from openfinance.modules import budgeting
from openfinance.modules.sdk import (
    Module,
    ModuleContext,
    ModuleHost,
    UndeclaredPermissionError,
    check_module,
)

TODAY = local_today()
NOW = datetime(2026, 10, 20, 12, tzinfo=UTC)


def over_budget(client, seed) -> str:
    """Un presupuesto de 10 € en Ocio con 40 € gastados hoy en la conjunta."""
    ocio = next(c for c in client.get("/api/v1/categories").json() if c["slug"] == "ocio")
    assert client.put(f"/api/v1/budgets/{ocio['id']}", json={"amount": "10.00"}).status_code < 300
    r = client.post(
        "/api/v1/transactions",
        json={
            "booked_on": TODAY.isoformat(),
            "description": "Teatro",
            "amount": "40.00",
            "kind": "expense",
            "account_id": str(seed.joint.id),
            "category_id": ocio["id"],
        },
    )
    assert r.status_code == 201, r.text
    return ocio["id"]


def budget_alerts(client) -> list[dict]:
    return [a for a in client.get("/api/v1/alerts").json() if a["kind"] == "budget_over"]


@pytest.fixture
def run_as(session_factory, seed):
    """Pide presupuestos y avisos al módulo, como el Core, con esos permisos."""

    def run(permissions: frozenset[str] = budgeting.MANIFEST.permissions) -> None:
        manifest = replace(budgeting.MANIFEST, permissions=permissions)
        host = ModuleHost([replace(budgeting.MODULE, manifest=manifest)])
        with session_factory() as s:
            uow = SqlUnitOfWork(s)
            household = uow.households.households_of(seed.raul.id)[0]
            actor = Actor(seed.raul.id, household, Role.OWNER)
            host.budget_source(uow, household).budgets(uow, actor, Month.of(TODAY), TODAY)  # type: ignore[union-attr]
            for source in host.alert_sources(uow, household):
                source.alerts(uow, actor, TODAY)

    return run


@pytest.fixture
def context(session_factory, seed):
    @contextmanager
    def open_context() -> Iterator[ModuleContext]:
        with session_factory() as s:
            uow = SqlUnitOfWork(s)
            household = uow.households.households_of(seed.raul.id)[0]
            actor = Actor(seed.raul.id, household, Role.OWNER)
            yield ModuleContext(budgeting.MANIFEST, uow, actor, lambda: NOW)

    return open_context


class TestWithTheModule:
    def test_budgets_and_their_alert(self, as_raul, seed) -> None:
        ocio = over_budget(as_raul, seed)
        [listed] = as_raul.get("/api/v1/budgets").json()["items"]
        assert listed["category_id"] == ocio
        [alert] = budget_alerts(as_raul)
        assert alert["key"] == f"budget_over:{ocio}:{Month.of(TODAY)}"

    def test_the_core_asks_the_module(self, app) -> None:
        host = extensions.host()
        assert isinstance(host, ModuleHost)
        assert "budgeting" in [m.manifest.id for m in host.modules]


class TestWithoutTheModule:
    """Sin nadie detrás de ``BudgetSource`` ni de los avisos, el Core no se inventa nada."""

    def test_no_budgets_in_the_list(self, as_raul, seed) -> None:
        over_budget(as_raul, seed)
        extensions.use_host(NO_EXTENSIONS)
        assert as_raul.get("/api/v1/budgets").json()["items"] == []

    def test_no_budget_alert(self, as_raul, seed) -> None:
        over_budget(as_raul, seed)
        extensions.use_host(NO_EXTENSIONS)
        assert budget_alerts(as_raul) == []

    def test_no_envelopes_and_no_budgets_for_the_assistant(
        self, as_raul, seed, session_factory
    ) -> None:
        ocio = over_budget(as_raul, seed)
        assert (
            as_raul.put(
                f"/api/v1/budgets/{ocio}",
                json={"amount": "10.00", "mode": "envelope", "started": str(Month.of(TODAY))},
            ).status_code
            == 200
        )
        extensions.use_host(NO_EXTENSIONS)
        with session_factory() as s:
            uow = SqlUnitOfWork(s)
            actor = Actor(seed.raul.id, uow.households.households_of(seed.raul.id)[0], Role.OWNER)
            assert extensions.budgets_for(uow, actor, Month.of(TODAY), TODAY) == []

            class Ctx:
                pass

            ctx = Ctx()
            ctx.uow, ctx.actor, ctx.today = uow, actor, TODAY  # type: ignore[attr-defined]
            assert _budgets(ctx, BudgetArguments()).budgets == []  # type: ignore[arg-type]

    def test_the_budgets_are_still_there(self, as_raul, seed) -> None:
        """Sin el módulo no se ven, pero no se borran: vuelven con él."""
        ocio = over_budget(as_raul, seed)
        previous = extensions.use_host(NO_EXTENSIONS)
        assert as_raul.get("/api/v1/budgets").json()["items"] == []
        extensions.use_host(previous)
        assert [b["category_id"] for b in as_raul.get("/api/v1/budgets").json()["items"]] == [ocio]


class TestPermissions:
    def test_it_works_with_exactly_what_it_declares(self, run_as) -> None:
        run_as()

    @pytest.mark.parametrize("permission", sorted(budgeting.MANIFEST.permissions))
    def test_each_declared_permission_is_needed(self, run_as, permission) -> None:
        with pytest.raises(UndeclaredPermissionError, match=permission):
            run_as(budgeting.MANIFEST.permissions - {permission})

    def test_it_asks_for_nothing_that_writes(self) -> None:
        assert not {p for p in budgeting.MANIFEST.permissions if p.endswith((".write", ".record"))}

    def test_alerts_need_their_permission_at_start(self) -> None:
        without = replace(
            budgeting.MANIFEST,
            permissions=budgeting.MANIFEST.permissions - {"alerts.publish"},
        )
        with pytest.raises(ModuleError, match=r"alerts\.publish"):
            check_module(replace(budgeting.MODULE, manifest=without))

    def test_alerts_need_their_permission_when_asked(self, as_raul, seed) -> None:
        """Aunque se saltara el arranque, el Core no pide avisos a quien no puede darlos."""
        without = replace(
            budgeting.MANIFEST,
            permissions=budgeting.MANIFEST.permissions - {"alerts.publish"},
        )
        sneaky = Module(without, alert_source=budgeting.MODULE.alert_source)
        extensions.use_host(ModuleHost([sneaky]))
        with pytest.raises(UndeclaredPermissionError, match=r"alerts\.publish"):
            as_raul.get("/api/v1/alerts")


class TestPrivacy:
    def test_the_history_is_only_the_joint_account_and_the_pots(
        self, context, seed, as_elena
    ) -> None:
        with context() as ctx:
            shared = ctx.transactions.shared_history(Month(2025, 1), Month.of(TODAY))
        accounts = {t.account_id for t in shared.transactions}
        assert seed.joint.id in accounts
        assert not accounts & {seed.raul_personal.id, seed.elena_personal.id, seed.other_joint.id}
