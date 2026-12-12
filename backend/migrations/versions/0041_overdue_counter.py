"""The overdue counter as a setting, off by default (FR-CAL-17, maintainer decision D-137).

+++===+++ 2026-12-03 — Hasan Alizada — HAAL-210. Forward-only.
- `user_settings.overdue_counter`: whether the calendar shows "N overdue events" under the mini month; off for every
  account, existing ones too (maintainer, option A): as in Outlook, past events stay without a warning; who deletes what
  is done turns it on. One choice for every device of the user, synced with the settings row.

Revision ID: 0041
Revises: 0040
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0041"
down_revision: str | None = "0040"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "user_settings",
        sa.Column("overdue_counter", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade() -> None:
    raise NotImplementedError("Migrations are forward-only (SRS 4.5); restore from backup to roll back.")
