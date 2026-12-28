"""Add match-scoped participant-proposed handover location columns to matches.

Revision ID: 0008_add_participant_handover_proposals
Revises: 0007_add_match_chat_tables
Create Date: 2026-12-28 17:15:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0008_add_participant_handover_proposals"
down_revision: Union[str, None] = "0007_add_match_chat_tables"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("matches", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("custom_handover_name", sa.String(length=150), nullable=True)
        )
        batch_op.add_column(
            sa.Column("custom_handover_address", sa.String(length=255), nullable=True)
        )
        batch_op.add_column(
            sa.Column("custom_handover_landmark", sa.String(length=255), nullable=True)
        )
        batch_op.add_column(
            sa.Column("custom_handover_latitude", sa.Float(), nullable=True)
        )
        batch_op.add_column(
            sa.Column("custom_handover_longitude", sa.Float(), nullable=True)
        )
        batch_op.add_column(
            sa.Column("custom_handover_status", sa.String(length=30), nullable=True)
        )
        batch_op.add_column(
            sa.Column(
                "custom_handover_rejected_by_user_id", sa.Integer(), nullable=True
            )
        )
        batch_op.add_column(
            sa.Column(
                "custom_handover_rejection_reason",
                sa.String(length=500),
                nullable=True,
            )
        )
        batch_op.create_foreign_key(
            "fk_matches_custom_handover_rejected_by_user_id",
            "users",
            ["custom_handover_rejected_by_user_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    with op.batch_alter_table("matches", schema=None) as batch_op:
        batch_op.drop_constraint(
            "fk_matches_custom_handover_rejected_by_user_id", type_="foreignkey"
        )
        batch_op.drop_column("custom_handover_rejection_reason")
        batch_op.drop_column("custom_handover_rejected_by_user_id")
        batch_op.drop_column("custom_handover_status")
        batch_op.drop_column("custom_handover_longitude")
        batch_op.drop_column("custom_handover_latitude")
        batch_op.drop_column("custom_handover_landmark")
        batch_op.drop_column("custom_handover_address")
        batch_op.drop_column("custom_handover_name")
