"""Add whatsapp_channels and whatsapp_processed_messages tables.

Revision ID: 0012_whatsapp_waha
Revises: 0011_auth_and_workspaces
Create Date: 2026-12-24 08:25:00+07:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012_whatsapp_waha"
down_revision: str | Sequence[str] | None = "0011_auth_and_workspaces"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "whatsapp_channels",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column(
            "workspace_id",
            sa.String(length=64),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "session_name",
            sa.String(length=64),
            nullable=False,
            server_default=sa.text("'default'"),
        ),
        sa.Column(
            "agent_id",
            sa.String(length=64),
            sa.ForeignKey("agents.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "is_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column(
            "status",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'STOPPED'"),
        ),
        sa.Column("phone_number", sa.String(length=64), nullable=True),
        sa.Column("push_name", sa.String(length=255), nullable=True),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "status IN ('STOPPED', 'STARTING', 'SCAN_QR_CODE', 'WORKING', 'FAILED')",
            name="ck_whatsapp_channels_status",
        ),
        sa.UniqueConstraint(
            "workspace_id",
            "session_name",
            name="uq_whatsapp_channels_ws_session",
        ),
    )
    op.create_index(
        "ix_whatsapp_channels_workspace_id",
        "whatsapp_channels",
        ["workspace_id"],
        unique=False,
    )

    op.create_table(
        "whatsapp_processed_messages",
        sa.Column("external_message_id", sa.String(length=255), primary_key=True),
        sa.Column("session_name", sa.String(length=64), nullable=False),
        sa.Column("chat_id", sa.String(length=128), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )


def downgrade() -> None:
    op.drop_table("whatsapp_processed_messages")
    op.drop_index("ix_whatsapp_channels_workspace_id", table_name="whatsapp_channels")
    op.drop_table("whatsapp_channels")
