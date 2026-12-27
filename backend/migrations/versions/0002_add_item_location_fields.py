"""Add location_category and location_description to items table.

Revision ID: 0002_add_item_location_fields
Revises: 0001_initial_schema
Create Date: 2026-12-19 12:35:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0002_add_item_location_fields"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("items", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("location_category", sa.String(length=50), nullable=True)
        )
        batch_op.add_column(
            sa.Column("location_description", sa.Text(), nullable=True)
        )
        batch_op.create_index(
            "ix_items_location_category", ["location_category"], unique=False
        )


def downgrade() -> None:
    with op.batch_alter_table("items", schema=None) as batch_op:
        batch_op.drop_index("ix_items_location_category")
        batch_op.drop_column("location_description")
        batch_op.drop_column("location_category")
