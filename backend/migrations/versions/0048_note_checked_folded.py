"""The folded group of checked items of a checklist note (maintainer decision D-161).

+++===+++ 2026-12-17 — Hasan Alizada — HAAL-267. Forward-only.
- `note.checked_folded`: the "Checked (N)" group of the note's checklist is folded (default: open, as before). One
  state for the note, written at once by whoever may edit it; the last write wins.
- The audit trigger of `note` is made again with the column left out: folding is a view of the note, not an edit, so
  it writes no audit record (a change of other fields is recorded as before).

Revision ID: 0048
Revises: 0047
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from haalendar.audit.sql import audit_trigger

revision: str = "0048"
down_revision: str | None = "0047"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "note",
        sa.Column("checked_folded", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.execute("DROP TRIGGER haalendar_audit ON note")
    op.execute(audit_trigger("note", "ref", ("checked_folded",)))


def downgrade() -> None:
    raise NotImplementedError("Migrations are forward-only (SRS 4.5); restore from backup to roll back.")
