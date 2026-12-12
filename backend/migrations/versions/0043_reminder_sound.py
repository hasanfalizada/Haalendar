"""A sound when a reminder comes while the app is open (maintainer decision D-139).

+++===+++ 2026-12-03 — Hasan Alizada — HAAL-218. Forward-only.
- `user_settings.reminder_sound`: whether the app plays its short sound (Kenney "Interface Sounds", glass_004, CC0)
  when a reminder comes while it is open; on by default, for existing accounts too. One choice for every device of
  the user, synced with the settings row.

Revision ID: 0043
Revises: 0042
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0043"
down_revision: str | None = "0042"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "user_settings",
        sa.Column("reminder_sound", sa.Boolean(), nullable=False, server_default=sa.true()),
    )


def downgrade() -> None:
    raise NotImplementedError("Migrations are forward-only (SRS 4.5); restore from backup to roll back.")
