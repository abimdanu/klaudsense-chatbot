"""Add full content column to knowledge_sources.

Revision ID: 0009_knowledge_source_content
Revises: 0008_model_supports_temperature
Create Date: 2026-12-09 12:30:00+07:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009_knowledge_source_content"
down_revision: str | Sequence[str] | None = "0008_model_supports_temperature"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "knowledge_sources",
        sa.Column("content", sa.Text(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("knowledge_sources", "content")
