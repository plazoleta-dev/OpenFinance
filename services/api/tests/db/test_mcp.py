"""OF-1703: servidor MCP de solo lectura en /mcp (ADR-0027).

Se prueba con el cliente MCP oficial (dependencia solo de desarrollo) y con peticiones HTTP
directas para los casos que un cliente bien hecho nunca enviaría.
"""

from datetime import timedelta
from typing import Any

import anyio
import httpx2
import pytest
from fastapi.testclient import TestClient
from mcp.client.session import ClientSession
from mcp.client.streamable_http import streamable_http_client
from mcp.shared.exceptions import MCPError
from sqlalchemy import select

from openfinance.api.mcp import get_mcp_limiter
from openfinance.application.tools import READ_TOOLS
from openfinance.infrastructure.config import get_settings
from openfinance.infrastructure.db.models import ToolCallRow
from openfinance.infrastructure.throttle import RateLimiter
from tests.db.test_tokens_api import create

INIT = {
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {"protocolVersion": "2025-11-25", "capabilities": {}, "clientInfo": {"name": "t"}},
}


@pytest.fixture
def mcp_app(app):
    settings = get_settings().model_copy(update={"mcp_enabled": True, "cors_origins": []})
    app.dependency_overrides[get_settings] = lambda: settings
    limiter = RateLimiter(60, timedelta(minutes=1))
    app.dependency_overrides[get_mcp_limiter] = lambda: limiter
    return app


def raw(app, token: str | None = None, **headers: str) -> TestClient:
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return TestClient(app, headers=headers)


def rpc(client: TestClient, method: str, params: dict[str, Any] | None = None, id_: int = 2):
    body = {"jsonrpc": "2.0", "id": id_, "method": method, "params": params or {}}
    return client.post("/mcp", json=body)


# --- con el cliente MCP oficial --------------------------------------------------------------


def with_client(app, token: str, scenario):
    async def main():
        transport = httpx2.ASGITransport(app=app)
        async with (
            httpx2.AsyncClient(
                transport=transport,
                base_url="http://testserver",
                headers={"Authorization": f"Bearer {token}"},
            ) as http,
            streamable_http_client("http://testserver/mcp", http_client=http) as (read, write, *_),
            ClientSession(read, write) as session,
        ):
            await session.initialize()
            return await scenario(session)

    return anyio.run(main)


def test_an_mcp_client_lists_and_calls_the_read_tools(mcp_app, as_raul):
    token = create(as_raul, scope="read")["value"]

    async def scenario(session):
        listed = await session.list_tools()
        accounts = await session.call_tool("accounts.list", {})
        bad = await session.call_tool("transactions.search", {"limit": 999})
        return listed, accounts, bad

    listed, accounts, bad = with_client(mcp_app, token, scenario)
    assert {t.name for t in listed.tools} == set(READ_TOOLS.names())
    assert all(t.annotations and t.annotations.read_only_hint for t in listed.tools)
    assert accounts.is_error is False
    names = {a["name"] for a in accounts.structured_content["accounts"]}
    assert names == {"Cuenta conjunta", "Bankinter Raúl"}
    assert bad.is_error is True and "limit" in bad.content[0].text


def test_an_unknown_tool_is_a_protocol_error(mcp_app, as_raul):
    token = create(as_raul)["value"]

    async def scenario(session):
        with pytest.raises(MCPError):
            await session.call_tool("transactions.delete", {})

    with_client(mcp_app, token, scenario)


# --- autenticación ---------------------------------------------------------------------------


def test_off_by_default(app, as_raul):
    token = create(as_raul)["value"]
    assert raw(app, token).post("/mcp", json=INIT).status_code == 404
    assert raw(app, token).get("/mcp").status_code == 404


def test_without_a_token_it_is_401(mcp_app, as_raul):
    r = raw(mcp_app).post("/mcp", json=INIT)
    assert r.status_code == 401 and r.headers["www-authenticate"] == "Bearer"
    # la cookie de sesión no sirve: el servidor MCP solo admite tokens
    assert as_raul.post("/mcp", json=INIT).status_code == 401


def test_a_write_token_is_refused(mcp_app, as_raul):
    token = create(as_raul, scope="write")["value"]
    r = raw(mcp_app, token).post("/mcp", json=INIT)
    assert r.status_code == 403 and "lectura" in r.json()["detail"]


def test_a_revoked_token_stops_at_once(mcp_app, as_raul):
    created = create(as_raul)
    client = raw(mcp_app, created["value"])
    assert client.post("/mcp", json=INIT).status_code == 200
    as_raul.delete(f"/api/v1/me/tokens/{created['token']['id']}")
    assert client.post("/mcp", json=INIT).status_code == 401


# --- protocolo -------------------------------------------------------------------------------


def test_initialize_negotiates_the_version(mcp_app, as_raul):
    client = raw(mcp_app, create(as_raul)["value"])
    result = client.post("/mcp", json=INIT).json()["result"]
    assert result["protocolVersion"] == "2025-11-25"
    assert result["capabilities"] == {"tools": {"listChanged": False}}
    assert "untrusted" in result["instructions"]
    old = {**INIT, "params": {**INIT["params"], "protocolVersion": "2025-03-26"}}
    assert client.post("/mcp", json=old).json()["result"]["protocolVersion"] == "2025-03-26"
    future = {**INIT, "params": {**INIT["params"], "protocolVersion": "2099-01-01"}}
    assert client.post("/mcp", json=future).json()["result"]["protocolVersion"] == "2025-11-25"


def test_only_post_carries_messages(mcp_app, as_raul):
    client = raw(mcp_app, create(as_raul)["value"])
    assert client.get("/mcp").status_code == 405
    assert client.delete("/mcp").status_code == 405


def test_notifications_are_accepted_without_a_reply(mcp_app, as_raul):
    client = raw(mcp_app, create(as_raul)["value"])
    r = client.post("/mcp", json={"jsonrpc": "2.0", "method": "notifications/initialized"})
    assert r.status_code == 202 and r.content == b""


@pytest.mark.parametrize(
    ("body", "code"),
    [
        (b"{no es json", -32700),
        (b"[" * 100_000, -32700),  # anidado sin fin: RecursionError, no un 500 (OF-1705)
        (b'[{"jsonrpc": "2.0", "id": 1, "method": "ping"}]', -32600),
        (b'{"jsonrpc": "1.0", "id": 1, "method": "ping"}', -32600),
    ],
)
def test_malformed_messages(mcp_app, as_raul, body, code):
    r = raw(mcp_app, create(as_raul)["value"], **{"Content-Type": "application/json"}).post(
        "/mcp", content=body
    )
    assert r.status_code == 400 and r.json()["error"]["code"] == code


def test_unknown_methods_and_tools(mcp_app, as_raul):
    client = raw(mcp_app, create(as_raul)["value"])
    assert rpc(client, "resources/list").json()["error"]["code"] == -32601
    unknown = rpc(client, "tools/call", {"name": "x.write", "arguments": {}}).json()
    assert unknown["error"]["code"] == -32602
    assert rpc(client, "ping").json()["result"] == {}


def test_an_unsupported_protocol_header_is_400(mcp_app, as_raul):
    client = raw(mcp_app, create(as_raul)["value"], **{"MCP-Protocol-Version": "2024-01-01"})
    assert rpc(client, "ping").status_code == 400


def test_a_browser_from_another_origin_is_refused(mcp_app, as_raul):
    token = create(as_raul)["value"]
    assert rpc(raw(mcp_app, token, Origin="https://malicioso.example"), "ping").status_code == 403
    assert rpc(raw(mcp_app, token), "ping").status_code == 200


def test_sixty_calls_per_minute_per_token(mcp_app, as_raul):
    limiter = RateLimiter(3, timedelta(minutes=1))
    mcp_app.dependency_overrides[get_mcp_limiter] = lambda: limiter
    mine, other = create(as_raul, name="a")["value"], create(as_raul, name="b")["value"]
    statuses = [rpc(raw(mcp_app, mine), "ping").status_code for _ in range(4)]
    assert statuses == [200, 200, 200, 429]
    assert rpc(raw(mcp_app, other), "ping").status_code == 200


# --- lo que ve ---------------------------------------------------------------------------------


def test_tools_list_publishes_only_read_tools(mcp_app, as_raul):
    tools = rpc(raw(mcp_app, create(as_raul)["value"]), "tools/list").json()["result"]["tools"]
    assert {t["name"] for t in tools} == set(READ_TOOLS.names())
    assert all(t["annotations"]["readOnlyHint"] is True for t in tools)
    assert all(t["inputSchema"]["type"] == "object" for t in tools)


def test_a_call_sees_what_its_person_sees_and_is_logged(mcp_app, as_raul, session_factory):
    client = raw(mcp_app, create(as_raul)["value"])
    r = rpc(client, "tools/call", {"name": "transactions.search", "arguments": {"limit": 200}})
    result = r.json()["result"]
    assert result["isError"] is False
    text = str(result["structuredContent"])
    assert "Mercadona" in text
    assert "Peluquería" not in text and "vecinos" not in text
    with session_factory() as s:
        [call] = s.scalars(select(ToolCallRow)).all()
    assert (call.channel, call.tool, call.outcome) == ("mcp", "transactions.search", "ok")


def test_tool_errors_come_back_as_results(mcp_app, as_raul, seed):
    client = raw(mcp_app, create(as_raul)["value"])
    r = rpc(
        client,
        "tools/call",
        {"name": "transactions.search", "arguments": {"account_id": str(seed.elena_personal.id)}},
    )
    result = r.json()["result"]
    assert result["isError"] is True
    assert "no encontrada" in result["content"][0]["text"].lower()
