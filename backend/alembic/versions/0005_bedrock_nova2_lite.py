"""Register Amazon Nova 2 Lite Bedrock model and migrate legacy Bedrock agent defaults.

Revision ID: 0005_bedrock_nova2_lite
Revises: 0004_skill_slug
Create Date: 2026-12-05 06:35:00+07:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.config import settings

revision: str = "0005_bedrock_nova2_lite"
down_revision: str | Sequence[str] | None = "0004_skill_slug"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NOVA_2_LITE_ID = "bedrock/global.amazon.nova-2-lite-v1:0"


def upgrade() -> None:
    conn = op.get_bind()
    bedrock_status = "connected" if settings.has_bedrock_credentials else "unconfigured"

    conn.execute(
        sa.text(
            "INSERT INTO model_configs (id, provider, display_name, is_active, status) "
            "VALUES (:id, 'bedrock', 'Amazon Nova 2 Lite', TRUE, :status) "
            "ON CONFLICT (id) DO UPDATE SET "
            "provider = EXCLUDED.provider, "
            "display_name = EXCLUDED.display_name, "
            "is_active = EXCLUDED.is_active, "
            "status = EXCLUDED.status"
        ),
        {"id": NOVA_2_LITE_ID, "status": bedrock_status},
    )

    conn.execute(
        sa.text(
            "UPDATE agents "
            "SET default_model_id = :nova_id "
            "WHERE default_model_id IN ('bedrock/anthropic.claude-haiku-4-5', 'bedrock/amazon.nova-pro-v1:0')"
        ),
        {"nova_id": NOVA_2_LITE_ID},
    )

    conn.execute(
        sa.text(
            "UPDATE agents "
            "SET fallback_model_id = NULL "
            "WHERE fallback_model_id IN ('bedrock/anthropic.claude-haiku-4-5', 'bedrock/amazon.nova-pro-v1:0') "
            "   OR fallback_model_id = default_model_id "
            "   OR fallback_model_id IN (SELECT id FROM model_configs WHERE is_active = FALSE)"
        )
    )

    conn.execute(
        sa.text(
            "UPDATE model_configs "
            "SET is_active = FALSE "
            "WHERE id IN ('bedrock/anthropic.claude-haiku-4-5', 'bedrock/amazon.nova-pro-v1:0')"
        )
    )


def downgrade() -> None:
    conn = op.get_bind()

    conn.execute(
        sa.text(
            "UPDATE model_configs "
            "SET is_active = TRUE "
            "WHERE id IN ('bedrock/anthropic.claude-haiku-4-5', 'bedrock/amazon.nova-pro-v1:0')"
        )
    )

    fallback_row = conn.execute(
        sa.text(
            "SELECT id FROM model_configs "
            "WHERE id <> :nova_id AND is_active = TRUE "
            "ORDER BY CASE WHEN id = 'bedrock/amazon.nova-pro-v1:0' THEN 0 ELSE 1 END, id ASC "
            "LIMIT 1"
        ),
        {"nova_id": NOVA_2_LITE_ID},
    ).scalar()

    if fallback_row:
        conn.execute(
            sa.text(
                "UPDATE agents SET default_model_id = :target_id WHERE default_model_id = :nova_id"
            ),
            {"target_id": fallback_row, "nova_id": NOVA_2_LITE_ID},
        )

    conn.execute(
        sa.text(
            "UPDATE agents SET fallback_model_id = NULL WHERE fallback_model_id = :nova_id"
        ),
        {"nova_id": NOVA_2_LITE_ID},
    )

    conn.execute(
        sa.text("DELETE FROM model_configs WHERE id = :nova_id"),
        {"nova_id": NOVA_2_LITE_ID},
    )
