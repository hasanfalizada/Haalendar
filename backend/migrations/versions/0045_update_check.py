"""Each installation checks for a new release (maintainer decision D-144).

+++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227. Forward-only.
- `release_check`: one row (id = 1) with the latest release the worker found, its page, whether it fixes security
  issues, when it was checked and the last error; `notified_version` is the version the administrators were told of
  (one notification per version). Instance-wide service data, no row-level security (as `push_key`); never deleted.
- `user_settings.update_dismissed`: the version whose notice this administrator closed (it shows again for the next).
- notification kind `update`: one per new release for each active administrator.

Revision ID: 0045
Revises: 0044
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from haalendar.security.no_delete import forbid_delete_triggers

revision: str = "0045"
down_revision: str | None = "0044"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TZ = sa.DateTime(timezone=True)
# The kinds of migration 0013 (frozen there) and `update`.
NOTIFICATION_KINDS = (
    "reminder",
    "share_received",
    "share_revoked",
    "sync_error",
    "assigned",
    "comment",
    "export_ready",
    "update",
)


def upgrade() -> None:
    op.create_table(
        "release_check",
        sa.Column("id", sa.SmallInteger(), primary_key=True),
        sa.Column("latest_version", sa.String(32)),
        sa.Column("release_url", sa.String(500)),
        sa.Column("security", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("checked_at", TZ),
        sa.Column("error", sa.String(200)),
        sa.Column("notified_version", sa.String(32)),
        sa.CheckConstraint("id = 1", name="ck_release_check_single_row"),
    )
    op.add_column("user_settings", sa.Column("update_dismissed", sa.String(32)))
    for statement in forbid_delete_triggers("release_check"):
        op.execute(statement)
    # The naming convention puts ck_notification_ before the name, as when migration 0013 made it.
    op.drop_constraint("ck_notification_kind_valid", "notification", type_="check")
    op.create_check_constraint(
        "ck_notification_kind_valid",
        "notification",
        f"kind in ({', '.join(repr(kind) for kind in NOTIFICATION_KINDS)})",
    )


def downgrade() -> None:
    raise NotImplementedError("Migrations are forward-only (SRS 4.5); restore from backup to roll back.")
