"""Add verification_admin_reviews audit table for locked session manual reviews.

Revision ID: 0003_add_verification_admin_reviews
Revises: 0002_add_item_location_fields
Create Date: 2026-12-27 15:45:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0003_add_verification_admin_reviews"
down_revision: Union[str, None] = "0002_add_item_location_fields"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "verification_admin_reviews",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("verification_id", sa.Integer(), nullable=False),
        sa.Column("match_id", sa.Integer(), nullable=False),
        sa.Column("admin_id", sa.Integer(), nullable=False),
        sa.Column("decision", sa.String(length=30), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("previous_match_status", sa.String(length=30), nullable=False),
        sa.Column("new_match_status", sa.String(length=30), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["admin_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["match_id"], ["matches.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["verification_id"], ["verifications.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_verification_admin_reviews_id",
        "verification_admin_reviews",
        ["id"],
        unique=False,
    )
    op.create_index(
        "ix_verification_admin_reviews_verification_id",
        "verification_admin_reviews",
        ["verification_id"],
        unique=False,
    )
    op.create_index(
        "ix_verification_admin_reviews_match_id",
        "verification_admin_reviews",
        ["match_id"],
        unique=False,
    )
    op.create_index(
        "ix_verification_admin_reviews_admin_id",
        "verification_admin_reviews",
        ["admin_id"],
        unique=False,
    )
    op.create_index(
        "ix_verification_admin_reviews_decision",
        "verification_admin_reviews",
        ["decision"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_verification_admin_reviews_decision",
        table_name="verification_admin_reviews",
    )
    op.drop_index(
        "ix_verification_admin_reviews_admin_id",
        table_name="verification_admin_reviews",
    )
    op.drop_index(
        "ix_verification_admin_reviews_match_id",
        table_name="verification_admin_reviews",
    )
    op.drop_index(
        "ix_verification_admin_reviews_verification_id",
        table_name="verification_admin_reviews",
    )
    op.drop_index(
        "ix_verification_admin_reviews_id",
        table_name="verification_admin_reviews",
    )
    op.drop_table("verification_admin_reviews")
