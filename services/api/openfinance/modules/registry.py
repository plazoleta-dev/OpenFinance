"""Registro de los módulos oficiales (ADR-0028, OF-1901).

Es el único sitio que importa los módulos. ``openfinance.main`` llama a ``load`` al arrancar: si
un manifiesto no es válido o no encaja con este Core, la aplicación no arranca y el mensaje dice
qué módulo falla y por qué.
"""

from __future__ import annotations

from openfinance.domain.modules import ModuleManifest, validate_manifests

OFFICIAL: tuple[ModuleManifest, ...] = ()
"""Los manifiestos de los módulos oficiales, en el orden en que se cargan."""


def load(core_version: str) -> tuple[ModuleManifest, ...]:
    return validate_manifests(OFFICIAL, core_version)
