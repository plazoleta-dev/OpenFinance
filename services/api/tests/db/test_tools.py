"""OF-1702: Tool Gateway con herramientas de lectura (ADR-0004, ADR-0027)."""

from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import select

from openfinance.application.errors import ForbiddenError, InvalidRequestError, NotFoundError
from openfinance.application.tools import READ_TOOLS, UNTRUSTED_KEY, Registry, call_tool
from openfinance.application.tools.gateway import Arguments, Result, Tool
from openfinance.domain.tokens import TokenScope
from openfinance.domain.tools import Channel, Outcome, ToolCall
from openfinance.domain.workspaces import Actor, Role
from openfinance.infrastructure.db.models import ToolCallRow
from openfinance.infrastructure.db.repositories import SqlUnitOfWork

TODAY = date(2026, 10, 15)
NOW = datetime(2026, 10, 15, 10, tzinfo=UTC)
EXPECTED = {
    "accounts.list",
    "transactions.search",
    "insights.month",
    "insights.trends",
    "insights.category",
    "budgets.status",
    "goals.list",
    "schedule.upcoming",
    "forecast.balance",
    "networth.get",
    "cashflow.get",
    "reports.run",
    "alerts.list",
    "sharing.balances",
}
TEXT_FROM_OUTSIDE = {"description", "merchant", "note", "title", "detail", "label", "tags"}


def actor_of(uow: SqlUnitOfWork, user, role: Role = Role.OWNER) -> Actor:
    return Actor(user.id, uow.households.households_of(user.id)[0], role)


def run(session_factory, user, name: str, scope=TokenScope.READ, role=Role.OWNER, **arguments):
    with session_factory() as s:
        uow = SqlUnitOfWork(s)
        result = call_tool(
            READ_TOOLS,
            uow,
            actor_of(uow, user, role),
            Channel.MCP,
            name,
            arguments,
            scope=scope,
            today=TODAY,
            now=NOW,
        )
        return result.data


def logged(session_factory) -> list[ToolCallRow]:
    with session_factory() as s:
        return list(s.scalars(select(ToolCallRow).order_by(ToolCallRow.created_at)))


# --- catálogo --------------------------------------------------------------------------------


def test_the_catalogue_is_the_one_in_the_adr_and_only_reads():
    specs = READ_TOOLS.specs(TokenScope.READ)
    assert {s.name for s in specs} == EXPECTED
    assert all(s.read_only for s in specs)
    assert all(s.input_schema.get("additionalProperties") is False for s in specs)


def _fields(schema: dict[str, Any]):
    """Cada propiedad de un esquema JSON y de sus ``$defs``."""
    for model in [schema, *schema.get("$defs", {}).values()]:
        yield from model.get("properties", {}).items()


def test_text_from_outside_is_marked_untrusted_in_every_result():
    marked = 0
    for spec in READ_TOOLS.specs():
        for name, prop in _fields(spec.output_schema):
            if name not in TEXT_FROM_OUTSIDE:
                continue
            target = prop.get("items", prop)
            assert target.get(UNTRUSTED_KEY) is True, (spec.name, name)
            marked += 1
    assert marked >= 8


def test_amounts_are_strings_never_numbers():
    for spec in READ_TOOLS.specs():
        amount = spec.output_schema.get("$defs", {}).get("Amount")
        if amount:
            assert amount["properties"]["amount"]["type"] == "string"


# --- cada herramienta ------------------------------------------------------------------------


@pytest.mark.parametrize("name", sorted(EXPECTED))
def test_every_tool_runs_with_its_defaults_and_is_logged(session_factory, seed, name):
    data = run(session_factory, seed.raul, name)
    assert isinstance(data, dict)
    [call] = logged(session_factory)
    assert (call.tool, call.outcome, call.channel) == (name, "ok", "mcp")


def test_search_returns_amounts_as_text_and_names(session_factory, seed):
    data = run(session_factory, seed.raul, "transactions.search", month="2026-10", text="Mercadona")
    [t] = data["transactions"]
    assert t["amount"] == {"amount": "-87.34", "currency": "EUR"}
    assert t["category"] != "Sin categoría"
    assert t["account"] == "Cuenta conjunta"
    assert data["count"] == 1


def test_search_filters_by_dates_and_unsigned_amounts(session_factory, seed):
    data = run(
        session_factory,
        seed.raul,
        "transactions.search",
        date_from="2026-10-02",
        date_to="2026-10-07",
        min_amount="25.40",
        max_amount="300",
    )
    found = {t["description"] for t in data["transactions"]}
    assert found == {"To pocket Ahorro", "Mercadona", "Glovo 50% dto"}


def test_search_pages_with_a_cursor(session_factory, seed):
    first = run(session_factory, seed.raul, "transactions.search", limit=2)
    assert len(first["transactions"]) == 2 and first["next_cursor"]
    second = run(
        session_factory, seed.raul, "transactions.search", limit=2, cursor=first["next_cursor"]
    )
    ids = {t["id"] for t in first["transactions"]} & {t["id"] for t in second["transactions"]}
    assert not ids


# --- privacidad ------------------------------------------------------------------------------


def test_a_tool_never_shows_another_persons_personal_account(session_factory, seed):
    accounts = run(session_factory, seed.raul, "accounts.list")["accounts"]
    names = {a["name"] for a in accounts}
    assert "Bankinter Raúl" in names and "Bankinter Elena" not in names
    assert [a["mine"] for a in accounts if a["name"] == "Bankinter Raúl"] == [True]
    text = str(run(session_factory, seed.raul, "transactions.search", limit=200))
    assert "Peluquería" not in text
    with pytest.raises(NotFoundError):
        run(
            session_factory,
            seed.raul,
            "transactions.search",
            account_id=str(seed.elena_personal.id),
        )


def test_a_tool_never_shows_another_household(session_factory, seed):
    text = str(run(session_factory, seed.raul, "transactions.search", limit=200))
    assert "vecinos" not in text
    ana = run(session_factory, seed.ana, "accounts.list")["accounts"]
    assert [a["name"] for a in ana] == ["Su conjunta"]
    assert "Mercadona vecinos" in str(run(session_factory, seed.ana, "transactions.search"))


def test_a_category_of_another_household_is_not_found(session_factory, seed):
    with session_factory() as s:
        uow = SqlUnitOfWork(s)
        theirs = uow.categories.for_household(uow.households.households_of(seed.ana.id)[0])[0]
    with pytest.raises(NotFoundError):
        run(session_factory, seed.raul, "insights.category", category_id=str(theirs.id))
    assert logged(session_factory)[-1].outcome == "not_found"


def test_the_mine_view_is_each_persons(session_factory, seed):
    raul = run(session_factory, seed.raul, "insights.month", month="2026-10", view="mine")
    elena = run(session_factory, seed.elena, "insights.month", month="2026-10", view="mine")
    assert raul["contributed"]["amount"] == "1600.00"
    assert elena["spent"]["amount"] == "42.00"
    assert raul["spent"]["amount"] != elena["spent"]["amount"]


def test_a_viewer_reads_like_anyone(session_factory, seed):
    data = run(session_factory, seed.raul, "accounts.list", role=Role.VIEWER)
    assert len(data["accounts"]) == 2


# --- errores y alcance -----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("name", "arguments"),
    [
        ("no.existe", {}),
        ("transactions.search", {"limit": 201}),
        ("transactions.search", {"inventado": 1}),
        ("transactions.search", {"month": "2026-13"}),
        ("transactions.search", {"min_amount": "-5"}),
        ("transactions.search", {"min_amount": "50", "max_amount": "10"}),
        ("transactions.search", {"cursor": "basura"}),
        ("schedule.upcoming", {"days": 0}),
    ],
)
def test_invalid_calls_are_rejected_and_logged(session_factory, seed, name, arguments):
    with pytest.raises(InvalidRequestError):
        run(session_factory, seed.raul, name, **arguments)
    [call] = logged(session_factory)
    assert call.outcome == "invalid"


def test_errors_do_not_echo_what_was_sent(session_factory, seed):
    with pytest.raises(InvalidRequestError) as exc:
        run(session_factory, seed.raul, "transactions.search", text="secreto-xyz", limit="mucho")
    assert "secreto" not in str(exc.value) and "mucho" not in str(exc.value)
    assert "limit" in str(exc.value)


class _Noop(Arguments):
    pass


class _Done(Result):
    done: bool


def test_a_write_tool_is_denied_with_read_scope_and_hidden_from_its_catalogue(
    session_factory, seed
):
    registry = Registry()
    registry.add(
        Tool("x.write", "Escribe", _Noop, _Done, lambda c, a: _Done(done=True),
             lambda r: 1, scope=TokenScope.WRITE)
    )  # fmt: skip
    assert registry.specs(TokenScope.READ) == []
    assert [s.name for s in registry.specs(TokenScope.WRITE)] == ["x.write"]
    with session_factory() as s:
        uow = SqlUnitOfWork(s)
        with pytest.raises(ForbiddenError):
            call_tool(registry, uow, actor_of(uow, seed.raul), Channel.ASSISTANT, "x.write", {},
                      scope=TokenScope.READ, today=TODAY, now=NOW)  # fmt: skip
    [call] = logged(session_factory)
    assert (call.outcome, call.channel) == ("denied", "assistant")


# --- registro --------------------------------------------------------------------------------


def test_the_log_keeps_arguments_and_rows_but_not_the_result(session_factory, seed):
    run(session_factory, seed.raul, "transactions.search", month="2026-10", limit=3)
    [call] = logged(session_factory)
    assert call.arguments == '{"limit": 3, "month": "2026-10"}'
    assert call.rows == 3
    assert "Mercadona" not in call.arguments and "87.34" not in call.arguments
    assert str(call.user_id) == str(seed.raul.id)


def test_calls_older_than_90_days_are_purged(session_factory, seed):
    with session_factory() as s:
        uow = SqlUnitOfWork(s)
        actor = actor_of(uow, seed.raul)
        for age in (91, 89):
            uow.tool_calls.add(
                ToolCall(uuid4(), actor.household_id, actor.user_id, Channel.MCP, "accounts.list",
                         "{}", Outcome.OK, 1, 1, NOW - timedelta(days=age))
            )  # fmt: skip
        uow.commit()
    run(session_factory, seed.raul, "accounts.list")
    ages = sorted((NOW - c.created_at.replace(tzinfo=UTC)).days for c in logged(session_factory))
    assert ages == [0, 89]
