"""Calendars subscribed by their ICS link (maintainer decisions D-163).

+++===+++ 2026-12-19 — Hasan Alizada — HAAL-269. Forward-only.
- `calendar.is_subscription`: the calendar's events come from an ICS link and are read-only for everyone; such a
  calendar is never the default one.
- `event.ics_group` / `event.ics_hash`: the source group of an event of a subscribed calendar and its fingerprint as
  last read (a refresh touches only what changed). Kept off the wire like `ics_uid`.
- `calendar_subscription`: the link of one subscribed calendar (encrypted; its host shown), the refresh interval and
  the state of the last refresh. Row-level security as for the user's own rows; rows are never deleted; not audited
  (it holds a secret; the structured logs record each refresh with ids and host only). The worker finds the links due
  through `haalendar_subscriptions_due(at, max_rows)`, a SECURITY DEFINER function returning ids only, and reads each
  as its owner.

Revision ID: 0049
Revises: 0048
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from haalendar.record_times import record_time_triggers
from haalendar.security.no_delete import forbid_delete_triggers
from haalendar.security.rls import SUBSCRIPTIONS_DUE_FUNCTION_0049, self_policies

revision: str = "0049"
down_revision: str | None = "0048"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TZ = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.add_column(
        "calendar",
        sa.Column("is_subscription", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.create_check_constraint("default_not_subscription", "calendar", "NOT (is_default AND is_subscription)")
    op.add_column("event", sa.Column("ics_group", sa.String(64)))
    op.add_column("event", sa.Column("ics_hash", sa.String(64)))
    op.create_index(
        "ix_event_ics_group",
        "event",
        ["container_id", "ics_group"],
        postgresql_where=sa.text("ics_group IS NOT NULL"),
    )
    op.create_table(
        "calendar_subscription",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("user_account.id"), nullable=False),
        sa.Column("calendar_id", sa.Uuid(), sa.ForeignKey("calendar.id"), nullable=False, unique=True),
        sa.Column("url_enc", sa.Text(), nullable=False),
        sa.Column("url_host", sa.String(255), nullable=False),
        sa.Column("interval_minutes", sa.SmallInteger(), nullable=False, server_default="60"),
        sa.Column("next_at", TZ, nullable=False, server_default=sa.func.now()),
        sa.Column("last_attempt_at", TZ),
        sa.Column("last_success_at", TZ),
        sa.Column("last_error", sa.String(40)),
        sa.Column("failures", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("etag", sa.String(500)),
        sa.Column("last_modified", sa.String(100)),
        sa.Column("created_at", TZ, nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", TZ, nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("interval_minutes BETWEEN 1 AND 1440", name="interval_valid"),
    )
    op.create_index("ix_calendar_subscription_owner_id", "calendar_subscription", ["owner_id"])
    op.create_index("ix_calendar_subscription_next_at", "calendar_subscription", ["next_at"])
    for statement in (
        *self_policies("calendar_subscription"),
        *forbid_delete_triggers("calendar_subscription"),
        *record_time_triggers("calendar_subscription", created_at=True, updated_at=True),
        SUBSCRIPTIONS_DUE_FUNCTION_0049,
    ):
        op.execute(statement)


def downgrade() -> None:
    raise NotImplementedError("Migrations are forward-only (SRS 4.5); restore from backup to roll back.")
