"""módulos desactivados en cada hogar (OF-1906)

Revision ID: 0037_household_modules
Revises: 0036_domain_events
Create Date: 2026-12-07
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0037_household_modules"
down_revision: str | None = "0036_domain_events"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_BEFORE = (
    "entity IN ('transaction', 'rule', 'import', 'merchant', 'tag', 'split', 'link', "
    "'account', 'attachment', 'reconciliation', 'rate', 'automation', 'csv_profile', 'schedule', "
    "'template', 'goal_contribution', 'budget')"
)
_AFTER = (
    "entity IN ('transaction', 'rule', 'import', 'merchant', 'tag', 'split', 'link', "
    "'account', 'attachment', 'reconciliation', 'rate', 'automation', 'csv_profile', 'schedule', "
    "'template', 'goal_contribution', 'budget', 'module')"
)


def upgrade() -> None:
    # Sin fila, el módulo está activado: actualizar no cambia nada en ningún hogar.
    op.create_table(
        "household_modules",
        sa.Column("household_id", sa.Uuid(), nullable=False),
        sa.Column("module_id", sa.String(length=32), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(
            ["household_id"],
            ["households.id"],
            name=op.f("fk_household_modules_household_id_households"),
        ),
        sa.PrimaryKeyConstraint("household_id", "module_id", name=op.f("pk_household_modules")),
    )
    # Activar o desactivar un módulo va al registro de cambios y se puede deshacer.
    with op.batch_alter_table("change_entries") as batch_op:
        batch_op.drop_constraint(op.f("ck_change_entries_entity_valid"), type_="check")
        batch_op.create_check_constraint(op.f("ck_change_entries_entity_valid"), _AFTER)


def downgrade() -> None:
    op.execute("DELETE FROM change_entries WHERE entity = 'module'")
    with op.batch_alter_table("change_entries") as batch_op:
        batch_op.drop_constraint(op.f("ck_change_entries_entity_valid"), type_="check")
        batch_op.create_check_constraint(op.f("ck_change_entries_entity_valid"), _BEFORE)
    op.drop_table("household_modules")
