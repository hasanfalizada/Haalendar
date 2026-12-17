"""Notes (FR-TODO-01, FR-TODO-03, domain model 5.7, maintainer decision D-87).

+++===+++ 2026-10-29 — Hasan Alizada — HAAL-100. A note is an item of kind `note` with a `note` row: pinned, archived
(any time archives — the server takes its own time —, null unarchives; archive ≠ delete and an archived note stays
editable), position (fractional index the client computes, lexicographic order). A note is its own container: only
its owner creates it, it cannot move. Title may be empty (a note of body only). Written through sync like events.
+++===+++ 2026-11-23 17:40 +04 — Hasan Alizada — HAAL-104. A due date with an optional time, as a card's (D-121):
wall-clock in the owner's zone, a date alone the whole day, a time only with a date (haalendar.planning.due). Like the
title and the body it is the note's content: an edit share changes it too.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from haalendar.errors import ProblemCode, ProblemError
from haalendar.logging import get_logger
from haalendar.planning import due
from haalendar.planning.models import Item, Note

log = get_logger(__name__)

# +++===+++ 2026-10-29 — Hasan Alizada — HAAL-101. is_checklist: the note has a checklist (D-88).
NOTE_FIELDS = ("pinned", "archived_at", "position", "is_checklist", "due_date", "due_time", "checked_folded")
# +++===+++ 2026-12-17 — Hasan Alizada — HAAL-267 (D-161). A view of the note, not its content: the last write wins, never a conflict.
LAST_WINS = ("checked_folded",)
POSITION = re.compile(r"[0-9A-Za-z]{1,64}")


def _problem(field: str, message: str) -> ProblemError:
    return ProblemError(
        422,
        ProblemCode.VALIDATION_FAILED,
        "Invalid note",
        errors=[{"pointer": f"/{field}", "detail": message}],
    )


def checked_position(value: Any) -> str:
    if not isinstance(value, str) or POSITION.fullmatch(value) is None:
        raise _problem("position", "Use 1 to 64 letters or digits")
    return value


def state_of(note: Note) -> dict[str, Any]:
    """The note fields as they merge: archived as a flag (each side keeps its own time)."""
    return {
        "pinned": note.pinned,
        "archived_at": note.archived_at is not None,
        "position": note.position,
        "is_checklist": note.is_checklist,
        "checked_folded": note.checked_folded,
        **due.state_of(note),
    }


def as_flag(values: dict[str, Any]) -> dict[str, Any]:
    """Incoming archive times (base or new) as the flag they merge as; a due time as "HH:MM"."""
    values = due.normalize(values)
    if "archived_at" not in values:
        return values
    return {**values, "archived_at": values["archived_at"] is not None and values["archived_at"] is not False}


def apply(note: Note, values: dict[str, Any]) -> None:
    for name, value in values.items():
        if name == "archived_at":
            note.archived_at = datetime.now(UTC) if value else None
        elif name == "position":
            note.position = checked_position(value)
        elif name == "pinned":
            note.pinned = bool(value)
        elif name == "is_checklist":
            note.is_checklist = bool(value)
        elif name == "checked_folded":
            note.checked_folded = bool(value)
    due.apply(note, {name: value for name, value in values.items() if name in due.DUE_FIELDS}, _problem)


async def create_note(
    db: AsyncSession,
    user_id: uuid.UUID,
    item_id: uuid.UUID,
    item_values: dict[str, Any],
    note_values: dict[str, Any],
) -> int:
    """Creates the note item (its own container, owned by the user) and its note row; returns the version."""
    if await db.get(Item, item_id) is not None:
        raise ProblemError(409, ProblemCode.DUPLICATE, "An item with this id exists")
    if "position" not in note_values:
        raise _problem("position", "Required")
    position = checked_position(note_values["position"])
    item = Item(
        id=item_id,
        kind="note",
        owner_id=user_id,
        container_kind="note",
        container_id=item_id,
        title=(item_values.get("title") or "").strip(),
        body=item_values.get("body"),
        color=item_values.get("color") or "brown",
        priority=item_values.get("priority") or "medium",
        created_by=user_id,
        updated_by=user_id,
    )
    db.add(item)
    await db.flush()
    note = Note(
        id=item_id,
        container_kind="note",
        container_id=item_id,
        pinned=bool(note_values.get("pinned")),
        is_checklist=bool(note_values.get("is_checklist")),
        checked_folded=bool(note_values.get("checked_folded")),
        archived_at=datetime.now(UTC) if note_values.get("archived_at") else None,
        position=position,
        due_date=None,
        due_time=None,
    )
    due.apply(
        note,
        due.normalize({name: note_values[name] for name in due.DUE_FIELDS if name in note_values}),
        _problem,
    )
    db.add(note)
    await db.flush()
    log.info("note_created", item_id=str(item_id), user_id=str(user_id))
    return item.version
