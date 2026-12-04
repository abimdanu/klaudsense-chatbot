"""Add workspaces table, workspace scoping, FKs, and table hygiene constraints.

Revision ID: 0002_workspaces_and_schema_hygiene
Revises: 0001_baseline_mvp
Create Date: 2026-12-04 17:05:00+07:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002_workspaces_hygiene"
down_revision: str | Sequence[str] | None = "0001_baseline_mvp"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. Create workspaces table and seed default workspace
    op.create_table(
        "workspaces",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("slug", sa.String(length=128), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name="workspaces_pkey"),
        sa.UniqueConstraint("slug", name="workspaces_slug_uq"),
    )
    op.execute(
        sa.text(
            "INSERT INTO workspaces (id, name, slug) "
            "VALUES ('ws_default', 'Default Workspace', 'default')"
        )
    )

    # 2. Add workspace_id to root tables, backfill ws_default, set NOT NULL, FK & index
    for table_name in ("agents", "knowledge_sources", "skills", "conversations"):
        op.add_column(
            table_name,
            sa.Column("workspace_id", sa.String(length=64), nullable=True),
        )
        op.execute(
            sa.text(
                f"UPDATE {table_name} SET workspace_id = 'ws_default' "
                "WHERE workspace_id IS NULL"
            )
        )
        op.alter_column(table_name, "workspace_id", nullable=False)
        op.create_foreign_key(
            f"fk_{table_name}_workspace_id",
            table_name,
            "workspaces",
            ["workspace_id"],
            ["id"],
            ondelete="RESTRICT",
        )
        op.create_index(
            f"ix_{table_name}_workspace_id",
            table_name,
            ["workspace_id"],
            unique=False,
        )

    # 3. Hardening for agents
    op.add_column(
        "agents",
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_foreign_key(
        "fk_agents_default_model_id",
        "agents",
        "model_configs",
        ["default_model_id"],
        ["id"],
        onupdate="CASCADE",
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_agents_fallback_model_id",
        "agents",
        "model_configs",
        ["fallback_model_id"],
        ["id"],
        onupdate="CASCADE",
        ondelete="SET NULL",
    )
    op.execute(
        sa.text(
            "UPDATE agents SET temperature_value = NULL "
            "WHERE temperature_preset <> 'custom'"
        )
    )
    op.create_check_constraint(
        "ck_agents_temperature_custom_consistency",
        "agents",
        "(temperature_preset = 'custom' AND temperature_value IS NOT NULL) "
        "OR (temperature_preset <> 'custom' AND temperature_value IS NULL)",
    )
    op.create_check_constraint(
        "ck_agents_temperature_value_range",
        "agents",
        "temperature_value IS NULL OR (temperature_value >= 0 AND temperature_value <= 2)",
    )
    op.create_check_constraint(
        "ck_agents_distinct_models",
        "agents",
        "fallback_model_id IS DISTINCT FROM default_model_id",
    )
    op.create_index(
        "agents_ws_lower_name_uq",
        "agents",
        ["workspace_id", sa.text("lower(name)")],
        unique=True,
        postgresql_where=sa.text("archived_at IS NULL"),
    )

    # 4. Hardening for knowledge_sources
    op.add_column(
        "knowledge_sources",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.add_column(
        "knowledge_sources",
        sa.Column("content_hash", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "knowledge_sources",
        sa.Column("error_message", sa.Text(), nullable=True),
    )
    op.add_column(
        "knowledge_sources",
        sa.Column("embedding_model", sa.String(length=128), nullable=True),
    )
    op.create_check_constraint(
        "ck_knowledge_sources_status",
        "knowledge_sources",
        "status IN ('processing', 'ready', 'failed')",
    )
    op.create_check_constraint(
        "ck_knowledge_sources_source_type",
        "knowledge_sources",
        "source_type IN ('pdf', 'text')",
    )

    # 5. Hardening for knowledge_chunks
    op.add_column(
        "knowledge_chunks",
        sa.Column("token_count", sa.Integer(), nullable=True),
    )
    op.create_unique_constraint(
        "uq_knowledge_chunks_source_chunk",
        "knowledge_chunks",
        ["source_id", "chunk_index"],
    )

    # 6. Hardening for skills
    op.create_index(
        "skills_ws_lower_name_uq",
        "skills",
        ["workspace_id", sa.text("lower(name)")],
        unique=True,
    )

    # 7. Hardening for agent_knowledge and agent_skills
    op.add_column(
        "agent_knowledge",
        sa.Column(
            "is_enabled",
            sa.Boolean(),
            server_default=sa.text("true"),
            nullable=False,
        ),
    )
    op.add_column(
        "agent_skills",
        sa.Column(
            "position",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
    )

    # 8. Hardening for conversations
    op.create_foreign_key(
        "fk_conversations_agent_id",
        "conversations",
        "agents",
        ["agent_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.add_column(
        "conversations",
        sa.Column(
            "status",
            sa.String(length=32),
            server_default=sa.text("'open'"),
            nullable=False,
        ),
    )
    op.create_check_constraint(
        "ck_conversations_status",
        "conversations",
        "status IN ('open', 'closed')",
    )
    op.add_column(
        "conversations",
        sa.Column(
            "last_message_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
    )
    op.execute(
        sa.text(
            "UPDATE conversations c "
            "SET last_message_at = COALESCE("
            "(SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id), "
            "c.created_at"
            ")"
        )
    )
    op.drop_index("ix_conversations_session_id", table_name="conversations")
    op.create_unique_constraint(
        "uq_conversations_agent_session",
        "conversations",
        ["agent_id", "session_id"],
    )
    op.execute(
        sa.text(
            "CREATE INDEX ix_conversations_agent_last_message_at "
            "ON conversations (agent_id, last_message_at DESC)"
        )
    )

    # 9. Hardening for messages
    op.execute(
        sa.text(
            "UPDATE messages SET sources_used = '[]'::jsonb "
            "WHERE sources_used IS NULL"
        )
    )
    op.alter_column(
        "messages",
        "sources_used",
        existing_type=postgresql.JSONB(astext_type=sa.Text()),
        nullable=False,
        server_default=sa.text("'[]'::jsonb"),
    )
    op.create_check_constraint(
        "ck_messages_role",
        "messages",
        "role IN ('user', 'assistant', 'system', 'tool')",
    )
    op.create_check_constraint(
        "ck_messages_latency_ms",
        "messages",
        "latency_ms IS NULL OR latency_ms >= 0",
    )
    op.create_check_constraint(
        "ck_messages_sources_used_array",
        "messages",
        "jsonb_typeof(sources_used) = 'array'",
    )
    op.create_index(
        "ix_messages_conversation_created_id",
        "messages",
        ["conversation_id", "created_at", "id"],
        unique=False,
    )


def downgrade() -> None:
    # 9. Revert messages
    op.drop_index("ix_messages_conversation_created_id", table_name="messages")
    op.drop_constraint("ck_messages_sources_used_array", "messages", type_="check")
    op.drop_constraint("ck_messages_latency_ms", "messages", type_="check")
    op.drop_constraint("ck_messages_role", "messages", type_="check")
    op.alter_column(
        "messages",
        "sources_used",
        existing_type=postgresql.JSONB(astext_type=sa.Text()),
        nullable=True,
        server_default=None,
    )

    # 8. Revert conversations
    op.drop_index("ix_conversations_agent_last_message_at", table_name="conversations")
    op.drop_constraint("uq_conversations_agent_session", "conversations", type_="unique")
    op.create_index(
        "ix_conversations_session_id",
        "conversations",
        ["session_id"],
        unique=True,
    )
    op.drop_column("conversations", "last_message_at")
    op.drop_constraint("ck_conversations_status", "conversations", type_="check")
    op.drop_column("conversations", "status")
    op.drop_constraint("fk_conversations_agent_id", "conversations", type_="foreignkey")

    # 7. Revert agent_skills and agent_knowledge
    op.drop_column("agent_skills", "position")
    op.drop_column("agent_knowledge", "is_enabled")

    # 6. Revert skills
    op.drop_index("skills_ws_lower_name_uq", table_name="skills")

    # 5. Revert knowledge_chunks
    op.drop_constraint(
        "uq_knowledge_chunks_source_chunk",
        "knowledge_chunks",
        type_="unique",
    )
    op.drop_column("knowledge_chunks", "token_count")

    # 4. Revert knowledge_sources
    op.drop_constraint(
        "ck_knowledge_sources_source_type",
        "knowledge_sources",
        type_="check",
    )
    op.drop_constraint(
        "ck_knowledge_sources_status",
        "knowledge_sources",
        type_="check",
    )
    op.drop_column("knowledge_sources", "embedding_model")
    op.drop_column("knowledge_sources", "error_message")
    op.drop_column("knowledge_sources", "content_hash")
    op.drop_column("knowledge_sources", "updated_at")

    # 3. Revert agents
    op.drop_index("agents_ws_lower_name_uq", table_name="agents")
    op.drop_constraint("ck_agents_distinct_models", "agents", type_="check")
    op.drop_constraint("ck_agents_temperature_value_range", "agents", type_="check")
    op.drop_constraint(
        "ck_agents_temperature_custom_consistency",
        "agents",
        type_="check",
    )
    op.drop_constraint("fk_agents_fallback_model_id", "agents", type_="foreignkey")
    op.drop_constraint("fk_agents_default_model_id", "agents", type_="foreignkey")
    op.drop_column("agents", "archived_at")

    # 2. Revert workspace_id across root tables
    for table_name in ("conversations", "skills", "knowledge_sources", "agents"):
        op.drop_index(f"ix_{table_name}_workspace_id", table_name=table_name)
        op.drop_constraint(
            f"fk_{table_name}_workspace_id",
            table_name,
            type_="foreignkey",
        )
        op.drop_column(table_name, "workspace_id")

    # 1. Drop workspaces
    op.drop_table("workspaces")
