"""OF-1906: activar y desactivar un módulo en un hogar."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest

from openfinance.application import events
from openfinance.domain.events import MAX_ATTEMPTS, DomainEvent
from openfinance.domain.modules import EventName
from openfinance.infrastructure.db.repositories import SqlUnitOfWork
from openfinance.infrastructure.time import local_today

from . import test_assistant, test_mcp
from .test_assistant import Scripted, ask, call, category, proposal_from, say
from .test_changes_api import patch, tx_id
from .test_mcp import raw, rpc
from .test_tokens_api import create

TODAY = local_today()

mcp_app = pytest.fixture(test_mcp.mcp_app.__wrapped__)
use_model = pytest.fixture(test_assistant.use_model.__wrapped__)


def toggle(client, module_id: str, enabled: bool):
    return client.put(f"/api/v1/modules/{module_id}", json={"enabled": enabled})


def enabled(client) -> dict[str, bool]:
    return {m["id"]: m["enabled"] for m in client.get("/api/v1/modules").json()}


def a_budget(client) -> str:
    ocio = category(client, "ocio")
    assert client.put(f"/api/v1/budgets/{ocio}", json={"amount": "120"}).status_code == 200
    return ocio


class TestOwnersOnly:
    def test_enabled_by_default(self, as_raul) -> None:
        assert enabled(as_raul) == {"categorization": True, "budgeting": True}

    def test_only_an_owner(self, as_raul, as_elena, seed) -> None:
        r = as_raul.put(f"/api/v1/household/members/{seed.elena.id}/role", json={"role": "editor"})
        assert r.status_code == 204
        r = toggle(as_elena, "budgeting", False)
        assert r.status_code == 403
        assert enabled(as_raul)["budgeting"] is True

    def test_an_unknown_module(self, as_raul) -> None:
        assert toggle(as_raul, "nope", False).status_code == 404

    def test_another_household_is_unaffected(self, as_raul, as_ana) -> None:
        assert toggle(as_raul, "budgeting", False).status_code == 200
        assert enabled(as_raul)["budgeting"] is False
        assert enabled(as_ana)["budgeting"] is True
        assert as_ana.get("/api/v1/budgets").status_code == 200


class TestDisabled:
    def test_its_routes_answer_404_module_disabled(self, as_raul, seed) -> None:
        a_budget(as_raul)
        assert toggle(as_raul, "budgeting", False).json()["module"]["enabled"] is False
        r = as_raul.get("/api/v1/budgets")
        assert r.status_code == 404
        assert r.json()["code"] == "module_disabled"
        assert toggle(as_raul, "categorization", False).status_code == 200
        glovo = tx_id(as_raul, "Glovo")
        for path in (
            "/api/v1/rules",
            "/api/v1/automation-rules",
            "/api/v1/merchants",
            f"/api/v1/transactions/{glovo}/category-suggestion",
        ):
            r = as_raul.get(path)
            assert (r.status_code, r.json().get("code")) == (404, "module_disabled"), path

    def test_the_core_keeps_working(self, as_raul, seed) -> None:
        """Sin presupuestos, Resumen y «Hoy podéis gastar» siguen respondiendo."""
        a_budget(as_raul)
        toggle(as_raul, "budgeting", False)
        assert as_raul.get("/api/v1/allowance").status_code == 200
        assert as_raul.get("/api/v1/alerts").status_code == 200
        assert as_raul.get("/api/v1/goals").status_code == 200

    def test_an_import_is_left_uncategorized(self, as_raul, seed) -> None:
        from .test_imports_api import upload

        glovo, super_ = tx_id(as_raul, "Glovo"), category(as_raul, "super")
        patch(as_raul, glovo, category_id=super_, learn=True)
        toggle(as_raul, "categorization", False)
        rows = upload(as_raul, seed.joint.id).json()["rows"]
        assert not any(r["rule_applied"] for r in rows)

    def test_disabling_and_enabling_loses_nothing(self, as_raul, seed) -> None:
        ocio = a_budget(as_raul)
        rules_before = as_raul.get("/api/v1/automation-rules").json()
        toggle(as_raul, "budgeting", False)
        toggle(as_raul, "categorization", False)
        toggle(as_raul, "budgeting", True)
        toggle(as_raul, "categorization", True)
        [budget] = as_raul.get("/api/v1/budgets").json()["items"]
        assert budget["category_id"] == ocio
        assert as_raul.get("/api/v1/automation-rules").json() == rules_before

    def test_it_goes_to_the_change_log_and_can_be_undone(self, as_raul) -> None:
        r = toggle(as_raul, "budgeting", False).json()
        assert r["operation_id"]
        [last] = as_raul.get("/api/v1/changes").json()[:1]
        assert last["summary"] == "Desactivado el módulo «Presupuestos»"
        undone = as_raul.post(f"/api/v1/changes/{r['operation_id']}/undo")
        assert undone.status_code == 200 and undone.json()["applied"] == 1
        assert enabled(as_raul)["budgeting"] is True

    def test_setting_it_as_it_was_records_nothing(self, as_raul) -> None:
        assert toggle(as_raul, "budgeting", True).json()["operation_id"] is None


class TestTools:
    def test_its_tools_leave_mcp(self, mcp_app, as_raul) -> None:
        token = create(as_raul)["value"]
        toggle(as_raul, "budgeting", False)
        client = raw(mcp_app, token)
        tools = rpc(client, "tools/list").json()["result"]["tools"]
        assert "budgets.status" not in {t["name"] for t in tools}
        result = rpc(client, "tools/call", {"name": "budgets.status", "arguments": {}}).json()
        assert result["result"]["isError"] is True

    def test_and_the_assistant(self, as_raul, use_model) -> None:
        toggle(as_raul, "budgeting", False)
        model = use_model(Scripted(say("Hola.")))
        assert ask(as_raul).status_code == 201
        offered = model.seen[0][2]
        assert "budgets_status" not in offered and "insights_month" in offered

    def test_the_assistant_cannot_propose_a_budget(self, as_raul, use_model) -> None:
        toggle(as_raul, "budgeting", False)
        use_model(
            Scripted(
                call(
                    "proposals_create",
                    kind="budget",
                    arguments={"category_id": category(as_raul, "ocio"), "amount": "120"},
                ),
                say("Vale."),
            )
        )
        run = ask(as_raul, "Propón un presupuesto").json()
        assert run["proposals"] == []

    def test_a_pending_budget_proposal_waits_until_it_is_enabled(self, as_raul, use_model) -> None:
        proposal = proposal_from(
            as_raul, use_model, "budget", category_id=category(as_raul, "ocio"), amount="120"
        )
        toggle(as_raul, "budgeting", False)
        r = as_raul.post(
            f"/api/v1/assistant/proposals/{proposal['id']}/approve",
            json={"fingerprint": proposal["fingerprint"]},
        )
        assert r.status_code == 404 and r.json()["code"] == "module_disabled"


@pytest.fixture
def stuck_event(seed, session_factory) -> DomainEvent:
    """Una entrega al módulo «example» que agotó sus intentos, en el hogar de Raúl."""
    with session_factory() as s:
        uow = SqlUnitOfWork(s)
        household = uow.households.households_of(seed.raul.id)[0]
        event = DomainEvent(
            id=uuid4(),
            event_id=uuid4(),
            consumer="example",
            name=EventName.IMPORT_UNDONE,
            household_id=household,
            actor_id=None,
            payload={"secret": "no se enseña"},
            created_at=datetime(2026, 10, 1, tzinfo=UTC),
            attempts=MAX_ATTEMPTS,
            last_error="RuntimeError: se ha caído",
        )
        uow.events.add(event)
        uow.commit()
    return event


class TestStuckEvents:
    def test_an_owner_sees_them_without_their_content(self, as_raul, stuck_event) -> None:
        [item] = as_raul.get("/api/v1/modules/stuck-events").json()
        assert item["id"] == str(stuck_event.id)
        assert (item["module"], item["event"], item["attempts"]) == (
            "example",
            "import.undone",
            MAX_ATTEMPTS,
        )
        assert "secret" not in str(item)

    def test_and_can_retry_them(self, as_raul, stuck_event, session_factory) -> None:
        r = as_raul.post(f"/api/v1/modules/stuck-events/{stuck_event.id}/retry")
        assert r.status_code == 204
        assert as_raul.get("/api/v1/modules/stuck-events").json() == []
        with session_factory() as s:
            assert [e.id for e in events.stuck(SqlUnitOfWork(s))] == []

    def test_not_someone_who_does_not_administer(self, as_raul, as_elena, seed, stuck_event):
        as_raul.put(f"/api/v1/household/members/{seed.elena.id}/role", json={"role": "editor"})
        assert as_elena.get("/api/v1/modules/stuck-events").status_code == 403
        r = as_elena.post(f"/api/v1/modules/stuck-events/{stuck_event.id}/retry")
        assert r.status_code == 403

    def test_not_from_another_household(self, as_ana, stuck_event) -> None:
        assert as_ana.get("/api/v1/modules/stuck-events").json() == []
        r = as_ana.post(f"/api/v1/modules/stuck-events/{stuck_event.id}/retry")
        assert r.status_code == 404
