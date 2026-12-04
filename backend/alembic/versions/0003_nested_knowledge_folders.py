"""Add nested knowledge_folders and agent_knowledge_folders overrides.

Revision ID: 0003_nested_knowledge_folders
Revises: 0002_workspaces_hygiene
Create Date: 2026-12-04 17:25:00+07:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_nested_knowledge_folders"
down_revision: str | Sequence[str] | None = "0002_workspaces_hygiene"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "knowledge_folders",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("workspace_id", sa.Text(), nullable=False),
        sa.Column("parent_id", sa.Text(), nullable=True),
        sa.Column("name", sa.Text(), nullable=False),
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
        sa.PrimaryKeyConstraint("id", name="knowledge_folders_pkey"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name="fk_knowledge_folders_workspace_id",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["parent_id"],
            ["knowledge_folders.id"],
            name="fk_knowledge_folders_parent_id",
            ondelete="RESTRICT",
        ),
        sa.CheckConstraint(
            "parent_id IS DISTINCT FROM id",
            name="ck_knowledge_folders_parent_not_self",
        ),
    )
    op.create_index(
        "ix_knowledge_folders_parent_id",
        "knowledge_folders",
        ["parent_id"],
        unique=False,
    )
    op.execute(
        sa.text(
            "CREATE UNIQUE INDEX knowledge_folders_sibling_name_uq "
            "ON knowledge_folders (workspace_id, parent_id, lower(name)) "
            "NULLS NOT DISTINCT"
        )
    )

    op.add_column(
        "knowledge_sources",
        sa.Column("folder_id", sa.Text(), nullable=True),
    )
    op.create_foreign_key(
        "fk_knowledge_sources_folder_id",
        "knowledge_sources",
        "knowledge_folders",
        ["folder_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        "ix_knowledge_sources_workspace_folder",
        "knowledge_sources",
        ["workspace_id", "folder_id"],
        unique=False,
    )

    op.create_table(
        "agent_knowledge_folders",
        sa.Column("agent_id", sa.Text(), nullable=False),
        sa.Column("folder_id", sa.Text(), nullable=False),
        sa.Column("is_enabled", sa.Boolean(), nullable=False),
        sa.PrimaryKeyConstraint("agent_id", "folder_id", name="agent_knowledge_folders_pkey"),
        sa.ForeignKeyConstraint(
            ["agent_id"],
            ["agents.id"],
            name="fk_agent_knowledge_folders_agent_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["folder_id"],
            ["knowledge_folders.id"],
            name="fk_agent_knowledge_folders_folder_id",
            ondelete="CASCADE",
        ),
    )
    op.create_index(
        "ix_agent_knowledge_folders_folder_id",
        "agent_knowledge_folders",
        ["folder_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_agent_knowledge_folders_folder_id",
        table_name="agent_knowledge_folders",
    )
    op.drop_table("agent_knowledge_folders")

    op.drop_index(
        "ix_knowledge_sources_workspace_folder",
        table_name="knowledge_sources",
    )
    op.drop_constraint(
        "fk_knowledge_sources_folder_id",
        "knowledge_sources",
        type_="foreignkey",
    )
    op.drop_column("knowledge_sources", "folder_id")

    op.drop_index("knowledge_folders_sibling_name_uq", table_name="knowledge_folders")
    op.drop_index("ix_knowledge_folders_parent_id", table_name="knowledge_folders")
    op.drop_table("knowledge_folders")
