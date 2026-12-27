"""Add private match_conversations and match_messages tables.

Revision ID: 0007_add_match_chat_tables
Revises: 0006_add_handover_schedule_and_notif_metadata
Create Date: 2026-12-27 17:45:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0007_add_match_chat_tables"
down_revision: Union[str, None] = "0006_add_handover_schedule_and_notif_metadata"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "match_conversations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("match_id", sa.Integer(), nullable=False),
        sa.Column("owner_id", sa.Integer(), nullable=False),
        sa.Column("finder_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["match_id"], ["matches.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["owner_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["finder_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("match_id", name="uq_match_conversation_match_id"),
    )
    op.create_index(
        "ix_match_conversations_id", "match_conversations", ["id"], unique=False
    )
    op.create_index(
        "ix_match_conversations_match_id",
        "match_conversations",
        ["match_id"],
        unique=False,
    )
    op.create_index(
        "ix_match_conversations_owner_id",
        "match_conversations",
        ["owner_id"],
        unique=False,
    )
    op.create_index(
        "ix_match_conversations_finder_id",
        "match_conversations",
        ["finder_id"],
        unique=False,
    )

    op.create_table(
        "match_messages",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("conversation_id", sa.Integer(), nullable=False),
        sa.Column("match_id", sa.Integer(), nullable=False),
        sa.Column("sender_id", sa.Integer(), nullable=False),
        sa.Column("sender_role", sa.String(length=20), nullable=False),
        sa.Column(
            "message_type", sa.String(length=30), nullable=False, server_default="text"
        ),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("shared_latitude", sa.Float(), nullable=True),
        sa.Column("shared_longitude", sa.Float(), nullable=True),
        sa.Column("shared_location_label", sa.String(length=255), nullable=True),
        sa.Column("location_source", sa.String(length=30), nullable=True),
        sa.Column(
            "location_consent_granted",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column("recovery_point_id", sa.Integer(), nullable=True),
        sa.Column(
            "is_read", sa.Boolean(), nullable=False, server_default=sa.false()
        ),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["conversation_id"], ["match_conversations.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["match_id"], ["matches.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["sender_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["recovery_point_id"], ["recovery_points.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_match_messages_id", "match_messages", ["id"], unique=False)
    op.create_index(
        "ix_match_messages_conversation_id",
        "match_messages",
        ["conversation_id"],
        unique=False,
    )
    op.create_index(
        "ix_match_messages_match_id", "match_messages", ["match_id"], unique=False
    )
    op.create_index(
        "ix_match_messages_sender_id", "match_messages", ["sender_id"], unique=False
    )
    op.create_index(
        "ix_match_messages_is_read", "match_messages", ["is_read"], unique=False
    )
    op.create_index(
        "ix_match_messages_created_at", "match_messages", ["created_at"], unique=False
    )


def downgrade() -> None:
    op.drop_index("ix_match_messages_created_at", table_name="match_messages")
    op.drop_index("ix_match_messages_is_read", table_name="match_messages")
    op.drop_index("ix_match_messages_sender_id", table_name="match_messages")
    op.drop_index("ix_match_messages_match_id", table_name="match_messages")
    op.drop_index("ix_match_messages_conversation_id", table_name="match_messages")
    op.drop_index("ix_match_messages_id", table_name="match_messages")
    op.drop_table("match_messages")

    op.drop_index("ix_match_conversations_finder_id", table_name="match_conversations")
    op.drop_index("ix_match_conversations_owner_id", table_name="match_conversations")
    op.drop_index("ix_match_conversations_match_id", table_name="match_conversations")
    op.drop_index("ix_match_conversations_id", table_name="match_conversations")
    op.drop_table("match_conversations")
