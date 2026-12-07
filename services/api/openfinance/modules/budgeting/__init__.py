"""Módulo oficial de presupuestos (ADR-0022, ADR-0028, OF-1905).

Calcula cada mes lo que lleva cada presupuesto (límites y sobres, con lo que arrastran) y avisa
cuando uno se supera. Solo lee: los presupuestos se crean, cambian y borran con los casos de uso
del Core, que los guardan con su registro de cambios.
"""

from openfinance.modules.budgeting.alerts import OverBudgetAlerts
from openfinance.modules.budgeting.monthly import MonthlyBudgets
from openfinance.modules.sdk import ExtensionPoint, Module, ModuleManifest, Permission

MANIFEST = ModuleManifest(
    id="budgeting",
    name="Presupuestos",
    version="1.0.0",
    description=(
        "Calcula lo que lleva gastado cada presupuesto del mes, con lo que arrastra un sobre, y "
        "avisa cuando uno se pasa."
    ),
    permissions=frozenset(
        {
            Permission.CATEGORIES_READ.value,
            Permission.TRANSACTIONS_READ.value,
            Permission.BUDGETS_READ.value,
            Permission.ALERTS_PUBLISH.value,
        }
    ),
    extension_points=frozenset(
        {ExtensionPoint.BUDGET_SOURCE.value, ExtensionPoint.ALERT_SOURCE.value}
    ),
    tools=("budgets.status",),
    web_routes=("presupuestos",),
)

_MONTHLY = MonthlyBudgets()
MODULE = Module(MANIFEST, budget_source=_MONTHLY, alert_source=OverBudgetAlerts(_MONTHLY))
