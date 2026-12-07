"""Registro de los módulos oficiales (ADR-0028, OF-1901, OF-1904).

Es el único sitio que importa los módulos. ``openfinance.main`` llama a ``load`` al arrancar: si
un manifiesto no es válido, no encaja con este Core o no coincide con lo que el módulo implementa,
la aplicación no arranca y el mensaje dice qué módulo falla y por qué. ``install`` además los pone
como el ``ExtensionHost`` del Core.
"""

from __future__ import annotations

from openfinance.domain.modules import ModuleManifest, validate_manifests
from openfinance.modules import budgeting, categorization, sdk
from openfinance.modules.sdk import ExtensionHost, Module, ModuleHost, check_module

OFFICIAL: tuple[Module, ...] = (categorization.MODULE, budgeting.MODULE)
"""Los módulos oficiales, en el orden en que se cargan."""


def load(core_version: str) -> tuple[ModuleManifest, ...]:
    for module in OFFICIAL:
        check_module(module)
    return validate_manifests((m.manifest for m in OFFICIAL), core_version)


def install(core_version: str) -> tuple[ModuleManifest, ...]:
    """Comprueba los módulos oficiales y los pone en los puntos de extensión del Core."""
    manifests = load(core_version)
    sdk.install(OFFICIAL)
    return manifests


def host(fallback: ExtensionHost) -> ModuleHost:
    """Los módulos oficiales con otro host detrás (para probar con módulos de mentira)."""
    return ModuleHost(OFFICIAL, fallback)
