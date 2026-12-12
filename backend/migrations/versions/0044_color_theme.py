"""The colour theme of the app (maintainer decision D-140).

+++===+++ 2026-12-03 — Hasan Alizada — HAAL-220. Forward-only.
- `user_settings.color_theme`: the main colour of the app, as the themes of Outlook but colours only — teal (default:
  the app as it was), blue, violet, pink, orange, red or graphite; light and dark stay as they are. One choice for
  every device of the user, synced with the settings row.

Revision ID: 0044
Revises: 0043
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0044"
down_revision: str | None = "0043"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

THEMES = ("teal", "blue", "violet", "pink", "orange", "red", "graphite")


def upgrade() -> None:
    op.add_column(
        "user_settings",
        sa.Column("color_theme", sa.String(8), nullable=False, server_default="teal"),
    )
    op.create_check_constraint(
        "color_theme_known", "user_settings", "color_theme IN (" + ", ".join(f"'{t}'" for t in THEMES) + ")"
    )


def downgrade() -> None:
    raise NotImplementedError("Migrations are forward-only (SRS 4.5); restore from backup to roll back.")
