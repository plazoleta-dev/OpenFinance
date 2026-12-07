"""OF-1903: puntos de extensión con respuesta neutra, y eventos que llegan después del cambio."""

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from uuid import uuid4

import pytest

from openfinance.application import events, extensions
from openfinance.application.builtin_extensions import BUILT_IN
from openfinance.application.extensions import NO_EXTENSIONS, ExtensionHost, StaticHost
from openfinance.domain.events import MAX_ATTEMPTS, DomainEvent
from openfinance.domain.modules import EventName
from openfinance.domain.shared.ids import UserId
from openfinance.domain.workspaces import Actor, Role
from openfinance.infrastructure.db.repositories import SqlUnitOfWork
from openfinance.modules import registry

from .test_changes_api import category, patch, tx_id
from .test_imports_api import commit, upload

NOW = datetime(2026, 10, 20, 12, tzinfo=UTC)


@dataclass
class Recorder:
    """Un módulo de prueba que apunta lo que recibe; puede fallar a propósito."""

    fail: bool = False
    seen: list[tuple[DomainEvent, Actor | None]] = field(default_factory=list)

    def handle(self, uow, actor: Actor | None, event: DomainEvent) -> None:
        self.seen.append((event, actor))
        if self.fail:
            raise RuntimeError("se ha caído")


@pytest.fixture
def use_host():
    """Pone un host durante el test y deja el de antes al terminar."""
    previous = extensions.host()
    yield extensions.use_host
    extensions.use_host(previous)


def listening(**modules: tuple[set[EventName], Recorder]) -> ExtensionHost:
    """Los módulos oficiales, más módulos de prueba que reciben esos eventos."""
    handlers = {name: (frozenset(ev), rec) for name, (ev, rec) in modules.items()}
    return registry.host(replace(BUILT_IN, handlers=handlers))


def outbox(session_factory) -> list[DomainEvent]:
    with session_factory() as s:
        return SqlUnitOfWork(s).events.pending(1000) + SqlUnitOfWork(s).events.stuck()


def open_uow(session_factory):
    @contextmanager
    def opener() -> Iterator[SqlUnitOfWork]:
        with session_factory() as s:
            yield SqlUnitOfWork(s)

    return opener


class TestNeutralAnswers:
    def test_without_a_categorizer_an_import_leaves_the_rows_as_they_are(
        self, as_raul, seed, use_host
    ) -> None:
        patch(as_raul, tx_id(as_raul, "Mercadona"), category_id=category(as_raul, "super"))
        use_host(NO_EXTENSIONS)
        p = upload(as_raul, seed.joint.id).json()
        assert p["categorized_count"] == 4  # solo las filas cuyo tipo ya es su categoría
        assert not any(r["rule_applied"] for r in p["rows"])
        mercadona = next(r for r in p["rows"] if r["description"] == "Mercadona")
        assert mercadona["category_id"] is None

    def test_with_the_categorization_module_the_rule_applies(self, as_raul, seed) -> None:
        patch(as_raul, tx_id(as_raul, "Mercadona"), category_id=category(as_raul, "super"))
        p = upload(as_raul, seed.joint.id).json()
        mercadona = next(r for r in p["rows"] if r["description"] == "Mercadona")
        assert mercadona["rule_applied"] is True

    def test_without_a_budget_source_there_are_no_budgets(self, as_raul, seed, use_host) -> None:
        super_ = category(as_raul, "super")
        assert as_raul.put(f"/api/v1/budgets/{super_}", json={"amount": "300"}).status_code == 200
        assert len(as_raul.get("/api/v1/budgets").json()["items"]) == 1
        use_host(NO_EXTENSIONS)
        listed = as_raul.get("/api/v1/budgets").json()
        assert (listed["items"], listed["total_amount"]) == ([], None)

    def test_without_a_suggester_there_is_no_suggestion_but_a_404_stays_a_404(
        self, as_raul, seed, use_host
    ) -> None:
        use_host(NO_EXTENSIONS)
        glovo = tx_id(as_raul, "Glovo")
        assert as_raul.get(f"/api/v1/transactions/{glovo}/category-suggestion").json() is None
        theirs = "00000000-0000-0000-0000-000000000001"
        r = as_raul.get(f"/api/v1/transactions/{theirs}/category-suggestion")
        assert r.status_code == 404


class TestPublishing:
    def test_nothing_is_written_when_no_module_listens(
        self, as_raul, seed, session_factory
    ) -> None:
        patch(as_raul, tx_id(as_raul, "Glovo"), category_id=category(as_raul, "super"))
        assert outbox(session_factory) == []

    def test_a_categorization_reaches_the_module_after_the_change(
        self, as_raul, seed, use_host, session_factory
    ) -> None:
        rec = Recorder()
        use_host(listening(example=({EventName.TRANSACTIONS_CATEGORIZED}, rec)))
        glovo, super_ = tx_id(as_raul, "Glovo"), category(as_raul, "super")
        assert patch(as_raul, glovo, category_id=super_, learn=False).status_code == 200
        [(event, actor)] = rec.seen
        assert event.name is EventName.TRANSACTIONS_CATEGORIZED
        assert event.payload == {"transaction_ids": [glovo], "category_id": super_}
        assert actor is not None and actor.user_id == seed.raul.id
        assert outbox(session_factory) == []  # entregado

    def test_an_import_and_its_undo_reach_the_module(self, as_raul, seed, use_host) -> None:
        rec = Recorder()
        use_host(
            listening(example=({EventName.TRANSACTIONS_IMPORTED, EventName.IMPORT_UNDONE}, rec))
        )
        preview = upload(as_raul, seed.joint.id).json()
        assert commit(as_raul, preview["id"]).status_code == 200
        assert as_raul.post(f"/api/v1/imports/{preview['id']}/undo").status_code == 200
        names = [e.name for e, _ in rec.seen]
        assert names == [EventName.TRANSACTIONS_IMPORTED, EventName.IMPORT_UNDONE]
        imported = rec.seen[0][0].payload
        assert imported == {
            "import_id": preview["id"],
            "account_id": str(seed.joint.id),
            "count": 10,
        }

    def test_only_the_events_a_module_receives(self, as_raul, seed, use_host) -> None:
        rec = Recorder()
        use_host(listening(example=({EventName.IMPORT_UNDONE}, rec)))
        patch(as_raul, tx_id(as_raul, "Glovo"), category_id=category(as_raul, "super"))
        assert rec.seen == []

    def test_bulk_categorization_is_one_event(self, as_raul, seed, use_host) -> None:
        rec = Recorder()
        use_host(listening(example=({EventName.TRANSACTIONS_CATEGORIZED}, rec)))
        ids = [tx_id(as_raul, "Glovo"), tx_id(as_raul, "Mercadona")]
        r = as_raul.post(
            "/api/v1/transactions/categorize",
            json={"ids": ids, "category_id": category(as_raul, "ocio")},
        )
        assert r.status_code == 200
        assert [sorted(e.payload["transaction_ids"]) for e, _ in rec.seen] == [sorted(ids)]  # type: ignore[arg-type]


class TestFailures:
    def test_a_failing_module_does_not_undo_the_change(
        self, as_raul, seed, use_host, session_factory
    ) -> None:
        broken = Recorder(fail=True)
        use_host(listening(broken=({EventName.TRANSACTIONS_CATEGORIZED}, broken)))
        glovo, super_ = tx_id(as_raul, "Glovo"), category(as_raul, "super")
        assert patch(as_raul, glovo, category_id=super_, learn=False).status_code == 200
        listed = {t["id"]: t for t in as_raul.get("/api/v1/transactions").json()}
        assert listed[glovo]["category_id"] == super_
        [pending] = outbox(session_factory)
        assert (pending.attempts, pending.last_error) == (1, "RuntimeError: se ha caído")

    def test_one_failing_module_does_not_hold_back_another(
        self, as_raul, seed, use_host, session_factory
    ) -> None:
        good, broken = Recorder(), Recorder(fail=True)
        names = {EventName.TRANSACTIONS_CATEGORIZED}
        use_host(listening(good=(names, good), broken=(names, broken)))
        patch(as_raul, tx_id(as_raul, "Glovo"), category_id=category(as_raul, "super"))
        assert len(good.seen) == 1
        assert [e.consumer for e in outbox(session_factory)] == ["broken"]
        # Las siguientes escrituras reintentan al que falla, nunca repiten al que ya lo recibió.
        patch(as_raul, tx_id(as_raul, "Glovo"), note="otra escritura")
        assert len(good.seen) == 1
        assert len(broken.seen) == 2

    def test_after_its_attempts_it_stays_stuck_and_can_be_retried(
        self, as_raul, seed, use_host, session_factory
    ) -> None:
        broken = Recorder(fail=True)
        use_host(listening(broken=({EventName.TRANSACTIONS_CATEGORIZED}, broken)))
        patch(as_raul, tx_id(as_raul, "Glovo"), category_id=category(as_raul, "super"))
        for _ in range(MAX_ATTEMPTS + 2):
            events.dispatch(open_uow(session_factory), NOW)
        assert len(broken.seen) == MAX_ATTEMPTS
        with session_factory() as s:
            [stuck] = events.stuck(SqlUnitOfWork(s))
            assert stuck.stuck
        broken.fail = False
        with session_factory() as s:
            events.retry(SqlUnitOfWork(s), stuck.id)
        assert events.dispatch(open_uow(session_factory), NOW).delivered == 1
        assert outbox(session_factory) == []

    def test_dispatching_twice_delivers_once(
        self, as_raul, seed, use_host, session_factory
    ) -> None:
        rec = Recorder()
        use_host(listening(example=({EventName.TRANSACTIONS_CATEGORIZED}, rec)))
        patch(as_raul, tx_id(as_raul, "Glovo"), category_id=category(as_raul, "super"))
        events.dispatch(open_uow(session_factory), NOW)
        events.dispatch(open_uow(session_factory), NOW)
        assert len(rec.seen) == 1

    def test_someone_no_longer_in_the_household_is_delivered_without_actor(
        self, seed, use_host, session_factory
    ) -> None:
        rec = Recorder()
        use_host(listening(example=({EventName.TRANSACTIONS_CATEGORIZED}, rec)))
        with session_factory() as s:
            uow = SqlUnitOfWork(s)
            household = uow.households.households_of(seed.raul.id)[0]
            gone = Actor(UserId(uuid4()), household, Role.EDITOR)
            events.publish(uow, household, gone, EventName.TRANSACTIONS_CATEGORIZED, {}, NOW)
            uow.commit()
        events.dispatch(open_uow(session_factory), NOW)
        [(_, actor)] = rec.seen
        assert actor is None


class TestNewHousehold:
    def test_seeders_run_and_the_event_is_published(self, session_factory, use_host) -> None:
        from openfinance.application.households import (
            BootstrapRequest,
            NewMember,
            bootstrap_household,
        )
        from tests.db.conftest import PASSWORD, FakeHasher

        seeded: list[Actor] = []
        rec = Recorder()

        class Seeder:
            def seed(self, uow, actor: Actor) -> None:
                seeded.append(actor)

        use_host(
            StaticHost(
                seeders_=(Seeder(),),
                handlers={"example": (frozenset({EventName.HOUSEHOLD_CREATED}), rec)},
            )
        )
        with session_factory() as s:
            household = bootstrap_household(
                SqlUnitOfWork(s),
                FakeHasher(),
                BootstrapRequest("Casa nueva", [NewMember("Lu", "lu@example.org", PASSWORD)], []),
            )
        [founder] = seeded
        assert founder.household_id == household.id
        assert [e.name for e in outbox(session_factory)] == [EventName.HOUSEHOLD_CREATED]
