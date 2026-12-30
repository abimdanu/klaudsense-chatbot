"""Add visitor_name column to conversations.

Revision ID: 0013_conversation_visitor_name
Revises: 0012_whatsapp_waha
Create Date: 2026-12-30 17:03:00+07:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013_conversation_visitor_name"
down_revision: str | Sequence[str] | None = "0012_whatsapp_waha"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "conversations",
        sa.Column("visitor_name", sa.String(length=120), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("conversations", "visitor_name")
