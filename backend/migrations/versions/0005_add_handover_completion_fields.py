"""Add explicit handover completion confirmation fields for owner and finder.

Revision ID: 0005_add_handover_completion_fields
Revises: 0004_add_match_handover_selection
Create Date: 2026-12-27 16:40:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0005_add_handover_completion_fields"
down_revision: Union[str, None] = "0004_add_match_handover_selection"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("matches", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "owner_handover_confirmed",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
        batch_op.add_column(
            sa.Column(
                "finder_handover_confirmed",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
        batch_op.add_column(
            sa.Column(
                "owner_handover_confirmed_at",
                sa.DateTime(timezone=True),
                nullable=True,
            )
        )
        batch_op.add_column(
            sa.Column(
                "finder_handover_confirmed_at",
                sa.DateTime(timezone=True),
                nullable=True,
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("matches", schema=None) as batch_op:
        batch_op.drop_column("finder_handover_confirmed_at")
        batch_op.drop_column("owner_handover_confirmed_at")
        batch_op.drop_column("finder_handover_confirmed")
        batch_op.drop_column("owner_handover_confirmed")
