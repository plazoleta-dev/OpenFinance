"""OF-1901: el registro de módulos al arrancar y ``GET /api/v1/modules``."""

from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from openfinance.domain.modules import ModuleError, ModuleManifest
from openfinance.main import create_app
from openfinance.modules import registry
from openfinance.modules.sdk import Module
from tests.db.conftest import CSRF, login


class Nothing:
    """Implementa lo que haga falta sin hacer nada."""

    def suggest(self, ctx, transaction_id):
        return None

    def handle(self, ctx, event) -> None:
        return None


MANIFEST = ModuleManifest(
    id="example",
    name="Ejemplo",
    version="1.2.3",
    description="Un módulo de prueba",
    permissions=frozenset({"transactions.read", "categories.read"}),
    extension_points=frozenset({"category_suggester"}),
    events=frozenset({"transactions.imported"}),
)
EXAMPLE = Module(MANIFEST, category_suggester=Nothing(), events=Nothing())


def manifest(**changes) -> Module:
    return replace(EXAMPLE, manifest=replace(MANIFEST, **changes))


def test_lists_the_official_modules(as_raul) -> None:
    r = as_raul.get("/api/v1/modules")
    assert r.status_code == 200
    assert r.json() == [
        {
            "id": "categorization",
            "name": "Categorización",
            "version": "1.0.0",
            "description": r.json()[0]["description"],
            "permissions": ["categories.read", "merchants.read", "transactions.read"],
            "extension_points": ["categorizer", "category_suggester"],
            "events": [],
            "tools": [],
            "web_routes": ["reglas", "condiciones", "comercios"],
            "enabled": True,
        },
        {
            "id": "budgeting",
            "name": "Presupuestos",
            "version": "1.0.0",
            "description": r.json()[1]["description"],
            "permissions": [
                "alerts.publish",
                "budgets.read",
                "categories.read",
                "transactions.read",
            ],
            "extension_points": ["alert_source", "budget_source"],
            "events": [],
            "tools": ["budgets.status"],
            "web_routes": ["presupuestos"],
            "enabled": True,
        },
    ]


def test_lists_each_module_with_what_it_asks_for(app, seed, monkeypatch) -> None:
    monkeypatch.setattr(registry, "OFFICIAL", (EXAMPLE,))
    with_example = create_app()
    with_example.dependency_overrides = app.dependency_overrides
    client = TestClient(with_example, headers=CSRF)
    assert login(client, "elena@example.org").status_code == 200
    assert client.get("/api/v1/modules").json() == [
        {
            "id": "example",
            "name": "Ejemplo",
            "version": "1.2.3",
            "description": "Un módulo de prueba",
            "permissions": ["categories.read", "transactions.read"],
            "extension_points": ["category_suggester"],
            "events": ["transactions.imported"],
            "tools": [],
            "web_routes": [],
            "enabled": True,
        }
    ]


def test_needs_a_session(client) -> None:
    assert client.get("/api/v1/modules").status_code == 401


def test_an_invalid_module_stops_the_start(monkeypatch) -> None:
    monkeypatch.setattr(registry, "OFFICIAL", (EXAMPLE, manifest(name="Otro")))
    with pytest.raises(ModuleError, match="mismo id"):
        create_app()


def test_an_incompatible_module_stops_the_start(monkeypatch) -> None:
    monkeypatch.setattr(registry, "OFFICIAL", (manifest(core=">=99"),))
    with pytest.raises(ModuleError, match="pide un Core «>=99»"):
        create_app()


def test_a_module_that_does_not_implement_what_it_declares_stops_the_start(monkeypatch) -> None:
    monkeypatch.setattr(registry, "OFFICIAL", (replace(EXAMPLE, category_suggester=None),))
    with pytest.raises(ModuleError, match="declara sin implementar: category_suggester"):
        create_app()


def test_a_module_that_implements_more_than_it_declares_stops_the_start(monkeypatch) -> None:
    monkeypatch.setattr(registry, "OFFICIAL", (replace(EXAMPLE, categorizer=Nothing()),))
    with pytest.raises(ModuleError, match="implementa sin declarar: categorizer"):
        create_app()


def test_events_need_someone_to_handle_them(monkeypatch) -> None:
    monkeypatch.setattr(registry, "OFFICIAL", (replace(EXAMPLE, events=None),))
    with pytest.raises(ModuleError, match="quien los atienda"):
        create_app()
