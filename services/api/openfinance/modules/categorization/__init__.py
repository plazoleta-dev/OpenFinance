"""Módulo oficial de categorización (ADR-0028, OF-1904).

Decide la categoría, el tipo, las etiquetas, la nota y el comercio de las filas de un extracto
antes de enseñarlas (reglas aprendidas y reglas con condiciones, ADR-0020), y sugiere la categoría
de un gasto sin categoría (OF-1821). Solo lee: lo que cambia una regla lo guarda el Core cuando la
persona confirma la importación, con su registro de cambios.
"""

from openfinance.modules.categorization.rules import RuleCategorizer
from openfinance.modules.categorization.suggestion import MerchantSuggester
from openfinance.modules.sdk import ExtensionPoint, Module, ModuleManifest, Permission

MANIFEST = ModuleManifest(
    id="categorization",
    name="Categorización",
    version="1.0.0",
    description=(
        "Pone categoría a lo que importas con las reglas que has creado o aprendido, y sugiere "
        "la categoría de un gasto a partir de los otros del mismo comercio."
    ),
    permissions=frozenset(
        {
            Permission.CATEGORIES_READ.value,
            Permission.TRANSACTIONS_READ.value,
            Permission.MERCHANTS_READ.value,
        }
    ),
    extension_points=frozenset(
        {ExtensionPoint.CATEGORIZER.value, ExtensionPoint.CATEGORY_SUGGESTER.value}
    ),
    web_routes=("reglas", "condiciones", "comercios"),
)

MODULE = Module(MANIFEST, categorizer=RuleCategorizer(), category_suggester=MerchantSuggester())
