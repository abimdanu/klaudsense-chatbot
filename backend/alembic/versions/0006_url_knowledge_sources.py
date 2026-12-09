"""Add website URL knowledge ingestion columns and extend source_type check.

Revision ID: 0006_url_knowledge_sources
Revises: 0005_bedrock_nova2_lite
Create Date: 2026-12-07 16:35:00+07:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006_url_knowledge_sources"
down_revision: str | Sequence[str] | None = "0005_bedrock_nova2_lite"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "knowledge_sources",
        sa.Column("source_url", sa.String(length=2048), nullable=True),
    )
    op.add_column(
        "knowledge_sources",
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.drop_constraint(
        "ck_knowledge_sources_source_type",
        "knowledge_sources",
        type_="check",
    )
    op.create_check_constraint(
        "ck_knowledge_sources_source_type",
        "knowledge_sources",
        "source_type IN ('pdf', 'text', 'url')",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_knowledge_sources_source_type",
        "knowledge_sources",
        type_="check",
    )
    op.create_check_constraint(
        "ck_knowledge_sources_source_type",
        "knowledge_sources",
        "source_type IN ('pdf', 'text')",
    )
    op.drop_column("knowledge_sources", "last_synced_at")
    op.drop_column("knowledge_sources", "source_url")
