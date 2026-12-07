"""Contrato de los módulos oficiales (ADR-0006, ADR-0028, OF-1901).

Un módulo se describe con un ``ModuleManifest``: quién es, qué versión del contrato cumple, con
qué versiones del Core funciona, qué permisos pide, qué puntos de extensión implementa, qué
eventos recibe y qué añade (herramientas, rutas de la API y pantallas). Aquí solo hay datos y su
validación, sin E/S: el registro de ``openfinance.modules`` los comprueba al arrancar y, si algo
no encaja, la aplicación no arranca.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from enum import StrEnum

CONTRACT_VERSION = "1"
"""Versión del contrato que entiende este Core. Cambia solo si el contrato se rompe."""


class Permission(StrEnum):
    """Lo que un módulo puede pedir, por lo que permite hacer y no por tablas (ADR-0028)."""

    CATEGORIES_READ = "categories.read"
    CATEGORIES_WRITE = "categories.write"
    TRANSACTIONS_READ = "transactions.read"
    TRANSACTIONS_CATEGORIZE = "transactions.categorize"
    MERCHANTS_READ = "merchants.read"
    MERCHANTS_WRITE = "merchants.write"
    BUDGETS_READ = "budgets.read"
    BUDGETS_WRITE = "budgets.write"
    ALERTS_PUBLISH = "alerts.publish"
    CHANGES_RECORD = "changes.record"


class ExtensionPoint(StrEnum):
    """Lo que el Core pregunta a un módulo y necesita en el momento (OF-1903)."""

    CATEGORIZER = "categorizer"
    CATEGORY_SUGGESTER = "category_suggester"
    BUDGET_SOURCE = "budget_source"
    ALERT_SOURCE = "alert_source"
    HOUSEHOLD_SEEDER = "household_seeder"


SHARED_POINTS = frozenset(
    {ExtensionPoint.ALERT_SOURCE.value, ExtensionPoint.HOUSEHOLD_SEEDER.value}
)
"""Los puntos que varios módulos pueden implementar a la vez: el Core suma sus respuestas."""


class EventName(StrEnum):
    """Lo que ya ha pasado en el Core y un módulo puede recibir (OF-1903)."""

    TRANSACTIONS_IMPORTED = "transactions.imported"
    TRANSACTIONS_CATEGORIZED = "transactions.categorized"
    IMPORT_UNDONE = "import.undone"
    HOUSEHOLD_CREATED = "household.created"


class ModuleError(ValueError):
    """Un manifiesto no válido o incompatible con este Core: la aplicación no arranca."""


Hook = Callable[..., None]
"""Gancho del ciclo de vida; recibe el contexto del módulo (OF-1902, OF-1906)."""


@dataclass(frozen=True, slots=True)
class Lifecycle:
    install: Hook | None = None
    """Al instalarse por primera vez en un hogar."""
    enable: Hook | None = None
    disable: Hook | None = None


@dataclass(frozen=True, slots=True)
class ModuleManifest:
    id: str
    """Identificador estable y nombre de su paquete: ``openfinance.modules.<id>``."""
    name: str
    """Nombre para las personas, p. ej. «Categorización»."""
    version: str
    """Versión del módulo, semver: ``1.0.0``."""
    description: str
    contract: str = CONTRACT_VERSION
    core: str = ">=0.1"
    """Versiones del Core con las que funciona: condiciones separadas por comas con
    ``>=``, ``>``, ``<=``, ``<`` o ``==``, p. ej. ``>=1.0,<2``."""
    permissions: frozenset[str] = frozenset()
    extension_points: frozenset[str] = frozenset()
    events: frozenset[str] = frozenset()
    """Eventos que recibe."""
    tools: tuple[str, ...] = ()
    """Herramientas que añade al Tool Gateway (ADR-0027)."""
    router: str | None = None
    """Sus rutas de la API, como ``paquete.modulo:router``."""
    web_routes: tuple[str, ...] = ()
    """Rutas de la web que son suyas (``presupuestos``…), para esconderlas si se desactiva."""
    migrations: str | None = None
    """Paquete con sus migraciones, si tiene tablas propias."""
    lifecycle: Lifecycle = field(default_factory=Lifecycle)


_ID = re.compile(r"^[a-z][a-z0-9_]{1,31}$")
_SEMVER = re.compile(r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$")
_CONDITION = re.compile(r"^(>=|<=|==|>|<)\s*(\d+(?:\.\d+){0,2})$")
_TOOL = re.compile(r"^[a-z][a-z_]*(\.[a-z][a-z_]*)+$")
_ROUTER = re.compile(r"^[a-z_][a-z0-9_.]*:[a-z_][a-z0-9_]*$")


def _release(version: str) -> tuple[int, int, int]:
    """«1.2» → (1, 2, 0); «0.1.0.dev0» → (0, 1, 0): una versión en desarrollo cuenta como su
    versión final, para que la rama principal acepte los módulos de esa versión."""
    numbers = re.match(r"^(\d+(?:\.\d+){0,2})", version.strip())
    if numbers is None:
        raise ModuleError(f"Versión del Core no válida: «{version}»")
    parts = [int(p) for p in numbers.group(1).split(".")] + [0, 0]
    return (parts[0], parts[1], parts[2])


def core_accepts(spec: str, core_version: str) -> bool:
    """Si la versión del Core cumple todas las condiciones de ``spec``."""
    current = _release(core_version)
    for raw in spec.split(","):
        match = _CONDITION.match(raw.strip())
        if match is None:
            raise ModuleError(f"Condición de versión del Core no válida: «{raw.strip()}»")
        op, wanted = match.group(1), _release(match.group(2))
        ok = {
            ">=": current >= wanted,
            ">": current > wanted,
            "<=": current <= wanted,
            "<": current < wanted,
            "==": current == wanted,
        }[op]
        if not ok:
            return False
    return True


def _unknown(values: Iterable[str], catalogue: type[StrEnum]) -> list[str]:
    known = {v.value for v in catalogue}
    return sorted(v for v in values if v not in known)


def _check(manifest: ModuleManifest, core_version: str) -> None:
    where = f"Módulo «{manifest.id}»"
    if not _ID.match(manifest.id):
        raise ModuleError(f"{where}: el id debe ser minúsculas, dígitos o «_» (2 a 32)")
    if not manifest.name.strip():
        raise ModuleError(f"{where}: falta el nombre")
    if not _SEMVER.match(manifest.version):
        raise ModuleError(f"{where}: la versión «{manifest.version}» no es semver (1.0.0)")
    if manifest.contract != CONTRACT_VERSION:
        raise ModuleError(
            f"{where}: cumple el contrato {manifest.contract} y este Core entiende el "
            f"{CONTRACT_VERSION}"
        )
    if not core_accepts(manifest.core, core_version):
        raise ModuleError(f"{where}: pide un Core «{manifest.core}» y este es el {core_version}")
    for label, values, catalogue in (
        ("permiso", manifest.permissions, Permission),
        ("punto de extensión", manifest.extension_points, ExtensionPoint),
        ("evento", manifest.events, EventName),
    ):
        unknown = _unknown(values, catalogue)
        if unknown:
            raise ModuleError(f"{where}: {label} desconocido: {', '.join(unknown)}")
    bad_tools = [t for t in manifest.tools if not _TOOL.match(t)]
    if bad_tools:
        raise ModuleError(f"{where}: herramienta con nombre no válido: {', '.join(bad_tools)}")
    if manifest.router is not None and not _ROUTER.match(manifest.router):
        raise ModuleError(f"{where}: el router debe ser «paquete.modulo:nombre»")
    if manifest.router is not None and not manifest.router.startswith(
        f"openfinance.modules.{manifest.id}."
    ):
        raise ModuleError(f"{where}: su router debe estar en su propio paquete")


def validate_manifests(
    manifests: Iterable[ModuleManifest], core_version: str
) -> tuple[ModuleManifest, ...]:
    """Comprueba cada manifiesto y que dos módulos no reclamen lo mismo; si algo falla,
    ``ModuleError`` con un mensaje que dice qué módulo y qué arreglar."""
    checked = tuple(manifests)
    claims: dict[tuple[str, str], str] = {}
    for manifest in checked:
        _check(manifest, core_version)
        owned = [
            ("id", manifest.id),
            *(
                ("punto de extensión", p)
                for p in manifest.extension_points
                if p not in SHARED_POINTS
            ),
            *(("herramienta", t) for t in manifest.tools),
            *(("pantalla", r) for r in manifest.web_routes),
        ]
        for kind, value in owned:
            other = claims.get((kind, value))
            if other is not None:
                raise ModuleError(
                    f"Los módulos «{other}» y «{manifest.id}» reclaman el mismo {kind}: «{value}»"
                )
            claims[(kind, value)] = manifest.id
    return checked
