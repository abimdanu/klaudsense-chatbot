"""Baseline MVP schema representing existing 9 tables.

Revision ID: 0001_baseline_mvp
Revises:
Create Date: 2026-12-04 17:02:00+07:00
"""

from collections.abc import Sequence


revision: str = "0001_baseline_mvp"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
