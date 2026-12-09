"""Extend model_configs into full models registry and seed Amazon Ergo 1.0.

Revision ID: 0007_models_registry_crud
Revises: 0006_url_knowledge_sources
Create Date: 2026-12-08 13:05:00+07:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.config import settings

revision: str = "0007_models_registry_crud"
down_revision: str | Sequence[str] | None = "0006_url_knowledge_sources"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _derive_model_id_and_vendor(row_id: str, provider: str) -> tuple[str, str]:
    clean = row_id
    for prefix in ("bedrock/", "google/", "gemini/", "openai/"):
        if clean.startswith(prefix):
            clean = clean.removeprefix(prefix)
            break

    lower = clean.lower()
    if provider == "google" or "gemini" in lower:
        return clean, "Google"
    if provider == "openai" or lower.startswith(("gpt-", "o1-", "o3-", "o4-")):
        return clean, "OpenAI"
    if "anthropic" in lower or "claude" in lower:
        return clean, "Anthropic"
    if "qwen" in lower:
        return clean, "Qwen"
    if "deepseek" in lower:
        return clean, "DeepSeek"
    if "meta" in lower or "llama" in lower:
        return clean, "Meta"
    return clean, "Amazon"


def upgrade() -> None:
    op.add_column(
        "model_configs",
        sa.Column("model_id", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "model_configs",
        sa.Column(
            "vendor",
            sa.String(length=64),
            nullable=False,
            server_default="Amazon",
        ),
    )
    op.add_column(
        "model_configs",
        sa.Column(
            "supports_vision",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "model_configs",
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.add_column(
        "model_configs",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )

    conn = op.get_bind()
    existing_rows = conn.execute(
        sa.text("SELECT id, provider FROM model_configs")
    ).all()
    for row_id, provider in existing_rows:
        clean_id, vendor = _derive_model_id_and_vendor(row_id, provider)
        vision = clean_id == "global.amazon.nova-2-lite-v1:0"
        conn.execute(
            sa.text(
                "UPDATE model_configs "
                "SET model_id = :model_id, vendor = :vendor, supports_vision = :vision "
                "WHERE id = :id"
            ),
            {"model_id": clean_id, "vendor": vendor, "vision": vision, "id": row_id},
        )

    op.alter_column(
        "model_configs",
        "model_id",
        existing_type=sa.String(length=255),
        nullable=False,
    )
    op.create_unique_constraint(
        "uq_model_configs_model_id",
        "model_configs",
        ["model_id"],
    )

    bedrock_status = "connected" if settings.has_bedrock_credentials else "unconfigured"
    seed_models = [
        (
            "bedrock/global.amazon.ergo-1.0",
            "global.amazon.ergo-1.0",
            "bedrock",
            "Amazon",
            "Amazon Ergo 1.0",
            False,
            True,
            bedrock_status,
        ),
        (
            "bedrock/global.amazon.nova-2-lite-v1:0",
            "global.amazon.nova-2-lite-v1:0",
            "bedrock",
            "Amazon",
            "Amazon Nova 2 Lite",
            True,
            True,
            bedrock_status,
        ),
    ]
    for (
        rec_id,
        rec_model_id,
        rec_provider,
        rec_vendor,
        rec_name,
        rec_vision,
        rec_active,
        rec_status,
    ) in seed_models:
        conn.execute(
            sa.text(
                "INSERT INTO model_configs "
                "(id, model_id, provider, vendor, display_name, supports_vision, is_active, status) "
                "VALUES (:id, :model_id, :provider, :vendor, :display_name, :supports_vision, :is_active, :status) "
                "ON CONFLICT (id) DO UPDATE SET "
                "model_id = EXCLUDED.model_id, "
                "vendor = EXCLUDED.vendor, "
                "display_name = EXCLUDED.display_name, "
                "supports_vision = EXCLUDED.supports_vision, "
                "status = EXCLUDED.status"
            ),
            {
                "id": rec_id,
                "model_id": rec_model_id,
                "provider": rec_provider,
                "vendor": rec_vendor,
                "display_name": rec_name,
                "supports_vision": rec_vision,
                "is_active": rec_active,
                "status": rec_status,
            },
        )


def downgrade() -> None:
    op.drop_constraint("uq_model_configs_model_id", "model_configs", type_="unique")
    op.drop_column("model_configs", "updated_at")
    op.drop_column("model_configs", "created_at")
    op.drop_column("model_configs", "supports_vision")
    op.drop_column("model_configs", "vendor")
    op.drop_column("model_configs", "model_id")
