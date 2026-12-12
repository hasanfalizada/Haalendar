"""The scale of the hour grid in the day and week views (maintainer decision D-138).

+++===+++ 2026-12-03 — Hasan Alizada — HAAL-211. Forward-only.
- `user_settings.time_scale`: the minutes one row of the hour grid stands for, as in Outlook — `60`, `30` (default:
  the grid as it was), `15` — or `fit`: the whole day in the height of the window. One choice for every device of the
  user, synced with the settings row.

Revision ID: 0042
Revises: 0041
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0042"
down_revision: str | None = "0041"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "user_settings",
        sa.Column("time_scale", sa.String(3), nullable=False, server_default="30"),
    )
    op.create_check_constraint("time_scale_known", "user_settings", "time_scale IN ('60', '30', '15', 'fit')")


def downgrade() -> None:
    raise NotImplementedError("Migrations are forward-only (SRS 4.5); restore from backup to roll back.")
