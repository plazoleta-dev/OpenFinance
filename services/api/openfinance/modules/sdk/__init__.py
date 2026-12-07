"""Lo único de OpenFinance que importa un módulo, además del dominio (ADR-0028, OF-1901)."""

from openfinance.application.errors import ForbiddenError, NotFoundError
from openfinance.application.extensions import ExtensionHost
from openfinance.application.ports import TransactionQuery
from openfinance.domain.modules import (
    CONTRACT_VERSION,
    EventName,
    ExtensionPoint,
    Lifecycle,
    ModuleManifest,
    Permission,
)
from openfinance.modules.sdk.context import ModuleContext, SharedHistory, UndeclaredPermissionError
from openfinance.modules.sdk.extensions import (
    AlertSource,
    BudgetSource,
    Categorizer,
    CategorySuggester,
    EventHandler,
    HouseholdSeeder,
    Module,
    ModuleHost,
    check_module,
    install,
)

__all__ = [
    "CONTRACT_VERSION",
    "AlertSource",
    "BudgetSource",
    "Categorizer",
    "CategorySuggester",
    "EventHandler",
    "EventName",
    "ExtensionHost",
    "ExtensionPoint",
    "ForbiddenError",
    "HouseholdSeeder",
    "Lifecycle",
    "Module",
    "ModuleContext",
    "ModuleHost",
    "ModuleManifest",
    "NotFoundError",
    "Permission",
    "SharedHistory",
    "TransactionQuery",
    "UndeclaredPermissionError",
    "check_module",
    "install",
]
