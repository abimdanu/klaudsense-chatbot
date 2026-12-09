"""Add embeddable widget config columns on agents and widget_leads table.

Revision ID: 0010_widget_and_leads
Revises: 0009_knowledge_source_content
Create Date: 2026-12-09 13:10:00+07:00
"""

from collections.abc import Sequence
import secrets

import sqlalchemy as sa
from alembic import op

revision: str = "0010_widget_and_leads"
down_revision: str | Sequence[str] | None = "0009_knowledge_source_content"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "agents",
        sa.Column(
            "widget_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "agents",
        sa.Column("widget_key", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "agents",
        sa.Column("widget_title", sa.String(length=100), nullable=True),
    )
    op.add_column(
        "agents",
        sa.Column("widget_subtitle", sa.String(length=160), nullable=True),
    )
    op.add_column(
        "agents",
        sa.Column(
            "widget_accent_color",
            sa.String(length=20),
            nullable=False,
            server_default="#216CFD",
        ),
    )
    op.add_column(
        "agents",
        sa.Column("widget_welcome_message", sa.Text(), nullable=True),
    )
    op.add_column(
        "agents",
        sa.Column("widget_allowed_domains", sa.Text(), nullable=True),
    )

    conn = op.get_bind()
    agent_ids = [
        row[0]
        for row in conn.execute(
            sa.text("SELECT id FROM agents WHERE widget_key IS NULL")
        ).fetchall()
    ]
    for agent_id in agent_ids:
        conn.execute(
            sa.text("UPDATE agents SET widget_key = :key WHERE id = :id"),
            {"key": f"pk_live_{secrets.token_hex(12)}", "id": agent_id},
        )

    op.create_index("ix_agents_widget_key", "agents", ["widget_key"], unique=True)

    op.create_table(
        "widget_leads",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column(
            "agent_id",
            sa.String(length=64),
            sa.ForeignKey("agents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("session_id", sa.String(length=128), nullable=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("contact_info", sa.String(length=160), nullable=False),
        sa.Column("company", sa.String(length=160), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index("ix_widget_leads_agent_id", "widget_leads", ["agent_id"], unique=False)
    op.create_index("ix_widget_leads_session_id", "widget_leads", ["session_id"], unique=False)
    op.create_index(
        "ix_widget_leads_agent_created",
        "widget_leads",
        ["agent_id", sa.text("created_at DESC")],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_widget_leads_agent_created", table_name="widget_leads")
    op.drop_index("ix_widget_leads_session_id", table_name="widget_leads")
    op.drop_index("ix_widget_leads_agent_id", table_name="widget_leads")
    op.drop_table("widget_leads")

    op.drop_index("ix_agents_widget_key", table_name="agents")
    op.drop_column("agents", "widget_allowed_domains")
    op.drop_column("agents", "widget_welcome_message")
    op.drop_column("agents", "widget_accent_color")
    op.drop_column("agents", "widget_subtitle")
    op.drop_column("agents", "widget_title")
    op.drop_column("agents", "widget_key")
    op.drop_column("agents", "widget_enabled")
