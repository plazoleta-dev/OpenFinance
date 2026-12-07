"""OF-1901: el manifiesto de un módulo y su validación al arrancar."""

from dataclasses import replace
from typing import Any

import pytest

from openfinance.domain.modules import (
    CONTRACT_VERSION,
    ModuleError,
    ModuleManifest,
    core_accepts,
    validate_manifests,
)

CORE = "1.2.0"


def manifest(**changes: Any) -> ModuleManifest:
    base = ModuleManifest(
        id="categorization",
        name="Categorización",
        version="1.0.0",
        description="Reglas y sugerencias",
        core=">=1.0,<2",
        permissions=frozenset({"transactions.read", "transactions.categorize"}),
        extension_points=frozenset({"categorizer"}),
        events=frozenset({"transactions.imported"}),
        tools=("rules.list",),
        router="openfinance.modules.categorization.api:router",
        web_routes=("reglas",),
    )
    return replace(base, **changes)


def error(*manifests: ModuleManifest, core: str = CORE) -> str:
    with pytest.raises(ModuleError) as caught:
        validate_manifests(manifests, core)
    return str(caught.value)


class TestValid:
    def test_a_valid_manifest_passes_and_keeps_the_order(self) -> None:
        a, b = (
            manifest(),
            manifest(
                id="budgeting",
                extension_points=frozenset({"budget_source"}),
                tools=("budgets.status",),
                router=None,
                web_routes=("presupuestos",),
            ),
        )
        assert validate_manifests([a, b], CORE) == (a, b)

    def test_no_modules_is_fine(self) -> None:
        assert validate_manifests([], CORE) == ()

    def test_the_default_contract_is_this_cores(self) -> None:
        assert manifest().contract == CONTRACT_VERSION


class TestInvalid:
    @pytest.mark.parametrize("bad_id", ["", "x", "Categorias", "1abc", "con-guion", "a" * 33])
    def test_bad_id(self, bad_id: str) -> None:
        assert "el id" in error(manifest(id=bad_id))

    def test_missing_name(self) -> None:
        assert "falta el nombre" in error(manifest(name="  "))

    @pytest.mark.parametrize("version", ["1", "1.0", "v1.0.0", "01.0.0", "1.0.0-beta"])
    def test_version_not_semver(self, version: str) -> None:
        assert "semver" in error(manifest(version=version))

    def test_other_contract_version(self) -> None:
        message = error(manifest(contract="2"))
        assert "contrato 2" in message
        assert f"entiende el {CONTRACT_VERSION}" in message

    def test_incompatible_core(self) -> None:
        assert "pide un Core «>=2.0»" in error(manifest(core=">=2.0"))

    def test_unreadable_core_range(self) -> None:
        assert "no válida" in error(manifest(core="~=1.0"))

    def test_unknown_permission(self) -> None:
        message = error(manifest(permissions=frozenset({"transactions.read", "accounts.delete"})))
        assert "permiso desconocido: accounts.delete" in message

    def test_unknown_extension_point(self) -> None:
        assert "punto de extensión desconocido: payments" in error(
            manifest(extension_points=frozenset({"payments"}))
        )

    def test_unknown_event(self) -> None:
        assert "evento desconocido: month.closed" in error(
            manifest(events=frozenset({"month.closed"}))
        )

    def test_bad_tool_name(self) -> None:
        assert "herramienta" in error(manifest(tools=("Rules List",)))

    def test_router_outside_its_package(self) -> None:
        assert "su propio paquete" in error(
            manifest(router="openfinance.modules.budgeting.api:router")
        )

    def test_unreadable_router(self) -> None:
        assert "paquete.modulo:nombre" in error(manifest(router="openfinance.modules.x.api"))


class TestClaims:
    def test_two_modules_with_the_same_id(self) -> None:
        assert "mismo id" in error(manifest(), manifest(tools=(), web_routes=()))

    def test_two_modules_claiming_the_same_extension_point(self) -> None:
        other = manifest(id="other", tools=(), router=None, web_routes=())
        message = error(manifest(), other)
        assert "«categorization» y «other»" in message
        assert "punto de extensión: «categorizer»" in message

    def test_two_modules_with_the_same_tool(self) -> None:
        other = manifest(id="other", extension_points=frozenset(), router=None, web_routes=())
        assert "herramienta: «rules.list»" in error(manifest(), other)

    def test_two_modules_with_the_same_screen(self) -> None:
        other = manifest(id="other", extension_points=frozenset(), tools=(), router=None)
        assert "pantalla: «reglas»" in error(manifest(), other)


class TestCoreRange:
    @pytest.mark.parametrize(
        ("spec", "core", "accepted"),
        [
            (">=1.0,<2", "1.0.0", True),
            (">=1.0,<2", "1.9.9", True),
            (">=1.0,<2", "2.0.0", False),
            (">=1.0,<2", "0.9.0", False),
            (">0.1", "0.1.0", False),
            ("<=1.2", "1.2.0", True),
            ("==1.2", "1.2.0", True),
            ("==1.2", "1.2.1", False),
            # Una versión en desarrollo cuenta como su versión final.
            (">=0.1", "0.1.0.dev0", True),
        ],
    )
    def test_conditions(self, spec: str, core: str, accepted: bool) -> None:
        assert core_accepts(spec, core) is accepted
