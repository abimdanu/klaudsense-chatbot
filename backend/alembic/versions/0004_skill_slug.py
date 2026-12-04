"""Add unique creation-only slug column to skills.

Revision ID: 0004_skill_slug
Revises: 0003_nested_knowledge_folders
Create Date: 2026-12-05 04:56:00+07:00
"""

from collections.abc import Sequence
import re

import sqlalchemy as sa
from alembic import op

revision: str = "0004_skill_slug"
down_revision: str | Sequence[str] | None = "0003_nested_knowledge_folders"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _to_slug(raw: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", raw.strip().lower()).strip("-")[:128]


def upgrade() -> None:
    op.add_column(
        "skills",
        sa.Column("slug", sa.String(length=128), nullable=True),
    )

    conn = op.get_bind()
    rows = conn.execute(
        sa.text(
            "SELECT id, workspace_id, name FROM skills "
            "ORDER BY created_at ASC, id ASC"
        )
    ).all()

    used: set[tuple[str, str]] = set()
    for skill_id, workspace_id, name in rows:
        candidate = _to_slug(name) or _to_slug(skill_id)
        if not candidate or (workspace_id, candidate) in used:
            candidate = _to_slug(skill_id) or skill_id.lower()[:128]
        used.add((workspace_id, candidate))
        conn.execute(
            sa.text("UPDATE skills SET slug = :slug WHERE id = :id"),
            {"slug": candidate, "id": skill_id},
        )

    op.alter_column(
        "skills",
        "slug",
        existing_type=sa.String(length=128),
        nullable=False,
    )
    op.create_index(
        "skills_ws_lower_slug_uq",
        "skills",
        ["workspace_id", sa.text("lower(slug)")],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("skills_ws_lower_slug_uq", table_name="skills")
    op.drop_column("skills", "slug")
