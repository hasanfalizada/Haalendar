"""A read-only subscription link per calendar and user (maintainer decision D-154).

+++===+++ 2026-12-06 14:40 +04 — Hasan Alizada — HAAL-240. Forward-only.
- `calendar_feed`: the link of one user to one calendar. `token_hash` (SHA-256) finds it; `token_enc` keeps the token
  encrypted with HAALENDAR_SECRET_KEY, so its owner can copy the link again at any time. At most one active link per
  user and calendar; turning it off or replacing it sets `revoked_at` (soft: rows are never deleted).
- Row-level security as for the user's own rows (owner_id); the public feed finds its link through
  `haalendar_calendar_feed(hash)`, a SECURITY DEFINER function that answers only for that exact hash, before any user
  is known (as a session cookie is found).

Revision ID: 0046
Revises: 0045
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from haalendar.record_times import record_time_triggers
from haalendar.security.no_delete import forbid_delete_triggers
from haalendar.security.rls import CALENDAR_FEED_FUNCTION_0046, self_policies

revision: str = "0046"
down_revision: str | None = "0045"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TZ = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "calendar_feed",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("user_account.id"), nullable=False),
        sa.Column("calendar_id", sa.Uuid(), sa.ForeignKey("calendar.id"), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("token_enc", sa.String(200)),
        sa.Column("created_at", TZ, nullable=False, server_default=sa.func.now()),
        sa.Column("revoked_at", TZ),
    )
    op.create_index("ix_calendar_feed_owner_id", "calendar_feed", ["owner_id"])
    op.create_index(
        "uq_calendar_feed_active",
        "calendar_feed",
        ["owner_id", "calendar_id"],
        unique=True,
        postgresql_where=sa.text("revoked_at IS NULL"),
    )
    for statement in (
        *self_policies("calendar_feed"),
        *forbid_delete_triggers("calendar_feed"),
        *record_time_triggers("calendar_feed", created_at=True, updated_at=False),
        CALENDAR_FEED_FUNCTION_0046,
    ):
        op.execute(statement)


def downgrade() -> None:
    raise NotImplementedError("Migrations are forward-only (SRS 4.5); restore from backup to roll back.")
