"""quitar a alguien del hogar no borra su pertenencia (OF-1601)

El registro de cambios, los movimientos y lo demás que anotó la persona referencian su fila de
`memberships`; borrarla rompía esas claves ajenas. Ahora se marca `removed_at`.

Revision ID: 0032_soft_remove_members
Revises: 0031_events
Create Date: 2026-12-06
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0032_soft_remove_members"
down_revision: str | None = "0031_events"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("memberships") as batch:
        batch.add_column(sa.Column("removed_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    # Bajar devolvería al hogar a quien se quitó: no se hace en silencio.
    removed = op.get_bind().scalar(
        sa.text("SELECT count(*) FROM memberships WHERE removed_at IS NOT NULL")
    )
    if removed:
        raise RuntimeError(
            f"Hay {removed} personas quitadas de un hogar; bajar las devolvería a él"
        )
    with op.batch_alter_table("memberships") as batch:
        batch.drop_column("removed_at")
