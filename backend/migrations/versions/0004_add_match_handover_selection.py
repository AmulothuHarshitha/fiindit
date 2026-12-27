"""Add selected recovery point and mutual handover agreement fields to matches.

Revision ID: 0004_add_match_handover_selection
Revises: 0003_add_verification_admin_reviews
Create Date: 2026-12-27 16:25:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0004_add_match_handover_selection"
down_revision: Union[str, None] = "0003_add_verification_admin_reviews"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("matches", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("selected_recovery_point_id", sa.Integer(), nullable=True)
        )
        batch_op.add_column(
            sa.Column("recovery_proposed_by_user_id", sa.Integer(), nullable=True)
        )
        batch_op.add_column(
            sa.Column(
                "owner_recovery_agreed",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
        batch_op.add_column(
            sa.Column(
                "finder_recovery_agreed",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
        batch_op.create_index(
            "ix_matches_selected_recovery_point_id",
            ["selected_recovery_point_id"],
            unique=False,
        )
        batch_op.create_foreign_key(
            "fk_matches_selected_recovery_point_id",
            "recovery_points",
            ["selected_recovery_point_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_foreign_key(
            "fk_matches_recovery_proposed_by_user_id",
            "users",
            ["recovery_proposed_by_user_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    with op.batch_alter_table("matches", schema=None) as batch_op:
        batch_op.drop_constraint(
            "fk_matches_recovery_proposed_by_user_id", type_="foreignkey"
        )
        batch_op.drop_constraint(
            "fk_matches_selected_recovery_point_id", type_="foreignkey"
        )
        batch_op.drop_index("ix_matches_selected_recovery_point_id")
        batch_op.drop_column("finder_recovery_agreed")
        batch_op.drop_column("owner_recovery_agreed")
        batch_op.drop_column("recovery_proposed_by_user_id")
        batch_op.drop_column("selected_recovery_point_id")
