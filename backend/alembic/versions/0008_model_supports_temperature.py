"""Add supports_temperature flag to model_configs.

Revision ID: 0008_model_supports_temperature
Revises: 0007_models_registry_crud
Create Date: 2026-12-08 14:00:00+07:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008_model_supports_temperature"
down_revision: str | Sequence[str] | None = "0007_models_registry_crud"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "model_configs",
        sa.Column(
            "supports_temperature",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )
    op.execute(
        "UPDATE model_configs SET supports_temperature = FALSE "
        "WHERE lower(model_id) LIKE '%ergo%'"
    )


def downgrade() -> None:
    op.drop_column("model_configs", "supports_temperature")
