"""Lo único de OpenFinance que importa un módulo, además del dominio (ADR-0028, OF-1901)."""

from openfinance.domain.modules import (
    CONTRACT_VERSION,
    EventName,
    ExtensionPoint,
    Lifecycle,
    ModuleManifest,
    Permission,
)

__all__ = [
    "CONTRACT_VERSION",
    "EventName",
    "ExtensionPoint",
    "Lifecycle",
    "ModuleManifest",
    "Permission",
]
