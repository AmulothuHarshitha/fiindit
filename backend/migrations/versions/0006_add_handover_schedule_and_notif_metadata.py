"""Add handover schedule fields, recovery point landmark, and notification metadata.

Revision ID: 0006_add_handover_schedule_and_notif_metadata
Revises: 0005_add_handover_completion_fields
Create Date: 2026-12-27 17:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0006_add_handover_schedule_and_notif_metadata"
down_revision: Union[str, None] = "0005_add_handover_completion_fields"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("recovery_points", schema=None) as batch_op:
        batch_op.add_column(sa.Column("landmark", sa.String(length=255), nullable=True))

    with op.batch_alter_table("matches", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "scheduled_handover_at", sa.DateTime(timezone=True), nullable=True
            )
        )
        batch_op.add_column(
            sa.Column("schedule_proposed_by_user_id", sa.Integer(), nullable=True)
        )
        batch_op.add_column(
            sa.Column(
                "owner_schedule_agreed",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
        batch_op.add_column(
            sa.Column(
                "finder_schedule_agreed",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )
        batch_op.create_foreign_key(
            "fk_matches_schedule_proposed_by_user_id",
            "users",
            ["schedule_proposed_by_user_id"],
            ["id"],
            ondelete="SET NULL",
        )

    with op.batch_alter_table("notifications", schema=None) as batch_op:
        batch_op.add_column(sa.Column("event_key", sa.String(length=120), nullable=True))
        batch_op.add_column(sa.Column("extra_data", sa.JSON(), nullable=True))
        batch_op.create_index(
            "ix_notifications_event_key", ["event_key"], unique=False
        )


def downgrade() -> None:
    with op.batch_alter_table("notifications", schema=None) as batch_op:
        batch_op.drop_index("ix_notifications_event_key")
        batch_op.drop_column("extra_data")
        batch_op.drop_column("event_key")

    with op.batch_alter_table("matches", schema=None) as batch_op:
        batch_op.drop_constraint(
            "fk_matches_schedule_proposed_by_user_id", type_="foreignkey"
        )
        batch_op.drop_column("finder_schedule_agreed")
        batch_op.drop_column("owner_schedule_agreed")
        batch_op.drop_column("schedule_proposed_by_user_id")
        batch_op.drop_column("scheduled_handover_at")

    with op.batch_alter_table("recovery_points", schema=None) as batch_op:
        batch_op.drop_column("landmark")
