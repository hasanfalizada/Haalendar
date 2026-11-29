"""A browser subscription revoked because the instance's push key was replaced (HAAL-198, D-131).

+++===+++ 2026-11-28 — Hasan Alizada — HAAL-198. Forward-only. When `migrate` finds a push key that no key of the
installation opens (HAALENDAR_SECRET_KEY changed without HAALENDAR_SECRET_KEY_PREVIOUS), it makes a new key pair and
revokes the browsers subscribed with the old one, reason `key_changed`: their subscriptions cannot receive pushes signed
with the new key, and each browser subscribes again when its user turns notifications on.

Revision ID: 0040
Revises: 0039
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0040"
down_revision: str | None = "0039"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint("ck_push_subscription_revoke_reason_valid", "push_subscription", type_="check")
    op.create_check_constraint(
        "ck_push_subscription_revoke_reason_valid",
        "push_subscription",
        "revoke_reason IS NULL OR revoke_reason in ('user', 'sign_out', 'gone', 'claimed', 'key_changed')",
    )


def downgrade() -> None:
    raise NotImplementedError("Migrations are forward-only (SRS 4.5); restore from backup to roll back.")
