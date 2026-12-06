"""OF-1701: tokens personales de la API (ADR-0027)."""

import re
from datetime import timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from openfinance.api.deps import SESSION_ONLY
from openfinance.infrastructure.db.models import ApiTokenRow
from openfinance.infrastructure.time import utc_now
from tests.db.conftest import PASSWORD
from tests.db.test_members_api import NEW_PASSWORD, join

EXPENSE = {"booked_on": "2026-11-01", "description": "Cena", "amount": "10.00", "kind": "expense"}
PLAIN = {"direction", "pattern", "currency", "on", "month", "key", "format", "scope", "merchant"}


def create(client, name="Hoja de cálculo", scope="read", days=90):
    r = client.post(
        "/api/v1/me/tokens", json={"name": name, "scope": scope, "expires_in_days": days}
    )
    assert r.status_code == 201, r.text
    return r.json()


def bearer(app, value) -> TestClient:
    """Un cliente sin cookies ni cabecera CSRF: como un script."""
    return TestClient(app, headers={"Authorization": f"Bearer {value}"})


def urls(app):
    """Cada ruta de la API con sus métodos y una URL de ejemplo."""
    for path, operations in app.openapi()["paths"].items():
        url = path
        for name in re.findall(r"{(\w+)}", path):
            url = url.replace("{" + name + "}", "x" if name in PLAIN else str(uuid4()))
        for method in operations:
            yield method.upper(), path, url


# --- crear, ver y revocar --------------------------------------------------------------------


def test_the_value_is_shown_once_and_only_its_hash_is_stored(as_raul, session_factory):
    created = create(as_raul)
    value = created["value"]
    assert value.startswith("of_") and len(value) >= 40
    listed = as_raul.get("/api/v1/me/tokens").json()
    assert [t["name"] for t in listed] == ["Hoja de cálculo"]
    assert value not in str(listed)
    with session_factory() as s:
        stored = s.scalar(select(ApiTokenRow.token_hash))
    assert stored != value and value not in stored and len(stored) == 64


def test_a_token_acts_as_its_person_without_csrf_header(app, as_raul, seed):
    client = bearer(app, create(as_raul, scope="write")["value"])
    me = client.get("/api/v1/me")
    assert me.status_code == 200 and me.json()["user"]["display_name"] == "Raúl"
    r = client.post("/api/v1/transactions", json={**EXPENSE, "account_id": str(seed.joint.id)})
    assert r.status_code == 201, r.text


def test_the_change_log_names_the_token(app, as_raul, seed):
    client = bearer(app, create(as_raul, name="Mi script", scope="write")["value"])
    client.post("/api/v1/transactions", json={**EXPENSE, "account_id": str(seed.joint.id)})
    as_raul.post("/api/v1/transactions", json={**EXPENSE, "account_id": str(seed.joint.id)})
    ops = as_raul.get("/api/v1/changes").json()
    assert [o["via"] for o in ops] == [None, "Mi script"]


def test_last_use_is_recorded(app, as_raul):
    created = create(as_raul)
    assert created["token"]["last_used_at"] is None
    bearer(app, created["value"]).get("/api/v1/accounts")
    assert as_raul.get("/api/v1/me/tokens").json()[0]["last_used_at"] is not None


def test_revoking_takes_effect_on_the_next_request(app, as_raul):
    created = create(as_raul)
    client = bearer(app, created["value"])
    assert client.get("/api/v1/accounts").status_code == 200
    assert as_raul.delete(f"/api/v1/me/tokens/{created['token']['id']}").status_code == 204
    r = client.get("/api/v1/accounts")
    assert r.status_code == 401
    assert r.headers["www-authenticate"] == "Bearer"
    assert as_raul.get("/api/v1/me/tokens").json() == []


def test_an_expired_token_is_401_and_listed_as_expired(app, as_raul, session_factory):
    created = create(as_raul, days=30)
    with session_factory() as s:
        s.execute(update(ApiTokenRow).values(expires_at=utc_now() - timedelta(seconds=1)))
        s.commit()
    assert bearer(app, created["value"]).get("/api/v1/accounts").status_code == 401
    assert as_raul.get("/api/v1/me/tokens").json()[0]["expired"] is True


def test_nobody_revokes_someone_elses_token(as_raul, as_elena):
    token_id = create(as_raul)["token"]["id"]
    assert as_elena.delete(f"/api/v1/me/tokens/{token_id}").status_code == 404
    assert as_elena.get("/api/v1/me/tokens").json() == []
    assert len(as_raul.get("/api/v1/me/tokens").json()) == 1


def test_at_most_ten_active_tokens(as_raul):
    for i in range(10):
        create(as_raul, name=f"t{i}")
    r = as_raul.post("/api/v1/me/tokens", json={"name": "otro"})
    assert r.status_code == 422
    as_raul.delete(f"/api/v1/me/tokens/{as_raul.get('/api/v1/me/tokens').json()[0]['id']}")
    create(as_raul, name="ahora sí")


@pytest.mark.parametrize(
    "body",
    [
        {"name": "   "},
        {"name": "x" * 61},
        {"name": "sin caducidad", "expires_in_days": 0},
        {"name": "para siempre", "expires_in_days": 3650},
        {"name": "admin", "scope": "admin"},
    ],
)
def test_invalid_tokens_are_rejected(as_raul, body):
    assert as_raul.post("/api/v1/me/tokens", json=body).status_code == 422
    assert as_raul.get("/api/v1/me/tokens").json() == []


# --- lo que un token no puede hacer ----------------------------------------------------------


def test_a_token_never_sees_another_persons_personal_account_or_household(app, as_raul, seed):
    client = bearer(app, create(as_raul)["value"])
    ids = {a["id"] for a in client.get("/api/v1/accounts").json()}
    assert str(seed.joint.id) in ids and str(seed.raul_personal.id) in ids
    assert str(seed.elena_personal.id) not in ids
    assert str(seed.other_joint.id) not in ids
    text = client.get("/api/v1/transactions").text
    assert "Peluquería" not in text and "Mercadona vecinos" not in text


def test_a_read_token_writes_on_no_write_route(app, as_raul):
    """Se recorren todas las rutas que escriben: ninguna se puede olvidar."""
    client = bearer(app, create(as_raul, scope="read")["value"])
    checked = 0
    for method, path, url in urls(app):
        if method in {"GET", "HEAD", "OPTIONS"} or path.startswith("/api/v1/auth/"):
            continue
        if (method, path) == ("POST", "/api/v1/reports/run"):
            continue
        r = client.request(method, url, json={})
        assert r.status_code == 403, (method, path, r.status_code)
        checked += 1
    assert checked > 40


def test_a_read_token_runs_reports(app, as_raul):
    client = bearer(app, create(as_raul, scope="read")["value"])
    r = client.post(
        "/api/v1/reports/run",
        json={"from_month": "2026-10", "to_month": "2026-10", "measure": "spent",
              "group_by": "category"},
    )  # fmt: skip
    assert r.status_code == 200, r.text


def test_session_only_routes_refuse_a_write_token(app, as_raul):
    """Cada ruta que exige sesión rechaza un token ``write`` con cualquier método."""
    client = bearer(app, create(as_raul, scope="write")["value"])
    checked = 0
    for method, path, url in urls(app):
        if not any(
            method in methods and (path == prefix or path.startswith(prefix + "/"))
            for methods, prefix in SESSION_ONLY
        ):
            continue
        r = client.request(method, url, json={})
        assert r.status_code == 403, (method, path, r.status_code)
        checked += 1
    assert checked >= 20
    # y entre ellas, crear más tokens: un token no se multiplica a sí mismo
    assert client.post("/api/v1/me/tokens", json={"name": "otro"}).status_code == 403


def test_a_viewers_write_token_cannot_write(app, as_raul, seed):
    viewer = join(app, as_raul, "viewer", "viewer@example.org")
    client = bearer(app, create(viewer, scope="write")["value"])
    assert client.get("/api/v1/accounts").status_code == 200
    r = client.post("/api/v1/transactions", json={**EXPENSE, "account_id": str(seed.joint.id)})
    assert r.status_code == 403


def _member_id(owner, name="Nuevo"):
    members = owner.get("/api/v1/household/members").json()
    return next(m["id"] for m in members if m["display_name"] == name)


def test_the_role_is_read_on_every_request(app, as_raul, seed):
    editor = join(app, as_raul, "editor", "editor@example.org")
    client = bearer(app, create(editor, scope="write")["value"])
    body = {**EXPENSE, "account_id": str(seed.joint.id)}
    assert client.post("/api/v1/transactions", json=body).status_code == 201
    as_raul.put(f"/api/v1/household/members/{_member_id(as_raul)}/role", json={"role": "viewer"})
    assert client.post("/api/v1/transactions", json=body).status_code == 403
    assert client.get("/api/v1/accounts").status_code == 200


def test_leaving_the_household_ends_the_token(app, as_raul):
    editor = join(app, as_raul, "editor", "editor@example.org")
    client = bearer(app, create(editor)["value"])
    assert client.get("/api/v1/accounts").status_code == 200
    assert as_raul.delete(f"/api/v1/household/members/{_member_id(as_raul)}").status_code == 204
    assert client.get("/api/v1/accounts").status_code == 401


def test_cookie_and_token_at_once_is_400(app, as_raul):
    value = create(as_raul)["value"]
    r = as_raul.get("/api/v1/accounts", headers={"Authorization": f"Bearer {value}"})
    assert r.status_code == 400


def test_the_auth_routes_still_need_the_csrf_header(app, seed):
    client = TestClient(app, headers={"Authorization": "Bearer of_loquesea"})
    r = client.post("/api/v1/auth/login", json={"email": "raul@example.org", "password": PASSWORD})
    assert r.status_code == 403


def test_a_cookie_without_csrf_header_is_still_refused(app, as_raul, seed):
    r = as_raul.post(
        "/api/v1/transactions",
        json={**EXPENSE, "account_id": str(seed.joint.id)},
        headers={"X-Requested-With": ""},
    )
    assert r.status_code == 403


def test_made_up_tokens_are_401_and_then_throttled(app, seed):
    statuses = [bearer(app, f"of_{i}").get("/api/v1/accounts").status_code for i in range(7)]
    assert statuses[:5] == [401] * 5
    assert statuses[-1] == 429


def test_a_token_from_another_scheme_is_not_a_session(app, seed):
    assert bearer(app, "").get("/api/v1/accounts").status_code == 401
    assert bearer(app, "abc").get("/api/v1/accounts").status_code == 401


# --- revocaciones en bloque ------------------------------------------------------------------


def test_changing_the_password_revokes_every_token(app, as_raul):
    client = bearer(app, create(as_raul)["value"])
    r = as_raul.post(
        "/api/v1/me/password",
        json={"current_password": PASSWORD, "new_password": NEW_PASSWORD},
    )
    assert r.status_code == 200, r.text
    assert client.get("/api/v1/accounts").status_code == 401
    assert as_raul.get("/api/v1/me/tokens").json() == []


def test_closing_other_sessions_revokes_every_token(app, as_raul, as_elena):
    mine = bearer(app, create(as_raul)["value"])
    hers = bearer(app, create(as_elena)["value"])
    assert as_raul.post("/api/v1/me/sessions/revoke-others").status_code == 200
    assert mine.get("/api/v1/accounts").status_code == 401
    assert hers.get("/api/v1/accounts").status_code == 200


def test_restoring_a_backup_revokes_every_token(app, as_raul, as_elena, session_factory):
    from openfinance.application.identity import revoke_all_sessions, set_password
    from openfinance.infrastructure.db.repositories import SqlUnitOfWork
    from tests.db.conftest import FakeHasher

    mine = bearer(app, create(as_raul)["value"])
    hers = bearer(app, create(as_elena)["value"])
    with session_factory() as s:
        set_password(SqlUnitOfWork(s), FakeHasher(), "elena@example.org", NEW_PASSWORD, utc_now())
    assert hers.get("/api/v1/accounts").status_code == 401
    assert mine.get("/api/v1/accounts").status_code == 200
    with session_factory() as s:
        revoke_all_sessions(SqlUnitOfWork(s), utc_now())
    assert mine.get("/api/v1/accounts").status_code == 401
