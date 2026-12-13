"""The page the app opens at its start (maintainer decision D-157).

+++===+++ 2026-12-13 — Hasan Alizada — HAAL-255. Forward-only.
- `user_settings.start_page`: what "/" and the installed app open — `calendar` (default: the app as it was), `todo`,
  `kanban`, or `last`: the module last opened on that device. One choice for every device of the user, synced with
  the settings row.

Revision ID: 0047
Revises: 0046
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0047"
down_revision: str | None = "0046"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "user_settings",
        sa.Column("start_page", sa.String(8), nullable=False, server_default="calendar"),
    )
    op.create_check_constraint(
        "start_page_known", "user_settings", "start_page IN ('calendar', 'todo', 'kanban', 'last')"
    )


def downgrade() -> None:
    raise NotImplementedError("Migrations are forward-only (SRS 4.5); restore from backup to roll back.")
