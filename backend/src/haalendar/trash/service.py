"""Unified trash (FR-X-04, maintainer decision D-38): list newest deletions first, restore whole delete batches.

+++===+++ 2026-10-16 — Hasan Alizada — HAAL-033.
- Sources: every soft-deletable type registers a TrashSource (model, title, who may restore, children restored with
  its batch, how to find a container that is itself in the trash). Today: calendars; events, notes, boards, columns
  and cards register with their modules.
- One entry per delete batch: a row deleted together with its container is shown inside the container's entry
  (`contents`), not on its own. Rows deleted one by one are separate entries.
- Who may restore: own content and content in containers shared with edit permission; deleted containers only by
  their owner. Everything runs under row-level security.
- Restoring an entry brings back its whole batch (restore_batch); the audit log records it. An item whose container
  is still in the trash is refused with parent_in_trash so the user can restore the container first or together.
- Nothing is ever purged.
+++===+++ 2026-10-17 — Hasan Alizada — HAAL-040. Attachments are a source (owner of the container or an edit share may
restore them). Restoring also checks the source's may_restore condition in SQL, so a visible row that the user may
not restore is refused as forbidden instead of silently not changing.
+++===+++ 2026-10-23 — Hasan Alizada — HAAL-065. Events are a source (items of kind "event"; `scope` keeps the other
kinds out of the list and of restoring): restored with their attachments by the owner of the calendar or an edit share,
refused with parent_in_trash while their calendar is in the trash. An attachment deleted together with its event, and
an event deleted together with its calendar, are shown inside that entry; a calendar restores its events and their
attachments with it (the batch it was deleted in).
"""

from __future__ import annotations

import base64
import json
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, and_, exists, func, or_, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from haalendar.accounts.models import UserAccount
from haalendar.attachments.models import Attachment
from haalendar.errors import ProblemCode, ProblemError
from haalendar.logging import get_logger
from haalendar.planning.models import (
    Board,
    BoardColumn,
    Calendar,
    Card,
    CardAssignee,
    ChecklistItem,
    Comment,
    Item,
    ItemLabel,
    Label,
)
from haalendar.softdelete import restore_batch
from haalendar.trash.schemas import (
    FailureCode,
    ParentOut,
    RestoreEntryIn,
    RestoreFailureOut,
    RestoreOut,
    TrashEntryOut,
    TrashPageOut,
    TrashType,
)

log = get_logger(__name__)


@dataclass(frozen=True, slots=True)
class TrashSource:
    kind: TrashType
    model: type[Any]
    title: Callable[[Any], str]
    # SQL condition: rows of this source the user may restore (evaluated under row-level security as well).
    may_restore: Callable[[uuid.UUID], ColumnElement[bool]]
    # Code for a visible row the user may not restore (None = allowed).
    refuse: Callable[[Any, uuid.UUID], FailureCode | None]
    # Types restored and counted together with the batch: (type label, model).
    children: tuple[tuple[str, type[Any]], ...] = ()
    # SQL condition hiding rows that belong to a container deleted in the same batch (shown inside its entry).
    root_only: Callable[[], ColumnElement[bool] | None] = field(default=lambda: None)
    # Container of an item that is itself in the trash, or None.
    parent_in_trash: Callable[[AsyncSession, Any], Awaitable[ParentOut | None]] | None = None
    # SQL condition: the rows of the model that belong to this source (a table shared by several kinds).
    scope: Callable[[], ColumnElement[bool] | None] = field(default=lambda: None)
    # +++===+++ 2026-12-03 — Hasan Alizada — HAAL-222 (D-142). The column of the title, for a search in the trash.
    title_column: Callable[[], Any] = field(default=lambda: Item.title)


def _edit_access(model: Any) -> ColumnElement[bool]:
    return or_(
        func.haalendar_owns_container(model.container_kind, model.container_id),
        func.haalendar_share_permission(model.container_kind, model.container_id) == "edit",
    )


async def _calendar_in_trash(db: AsyncSession, item: Any) -> ParentOut | None:
    if item.container_kind != "calendar":
        return None
    calendar = await db.get(Calendar, item.container_id)
    if calendar is None or calendar.deleted_at is None:
        return None
    return ParentOut(type="calendar", id=calendar.id, title=calendar.name)


async def _board_in_trash(db: AsyncSession, row: Any) -> ParentOut | None:
    board = await db.get(Board, row.board_id)
    if board is None or board.deleted_at is None:
        return None
    return ParentOut(type="board", id=board.id, title=board.name)


async def _column_or_board_in_trash(db: AsyncSession, item: Any) -> ParentOut | None:
    board = await db.get(Board, item.container_id)
    if board is not None and board.deleted_at is not None:
        return ParentOut(type="board", id=board.id, title=board.name)
    card = await db.get(Card, item.id)
    column = await db.get(BoardColumn, card.column_id) if card is not None else None
    if column is not None and column.deleted_at is not None:
        return ParentOut(type="column", id=column.id, title=column.name)
    return None


SOURCES: dict[str, TrashSource] = {
    "calendar": TrashSource(
        kind="calendar",
        model=Calendar,
        title=lambda row: row.name,
        title_column=lambda: Calendar.name,
        may_restore=lambda user_id: Calendar.owner_id == user_id,
        refuse=lambda row, user_id: None if row.owner_id == user_id else "forbidden",
        children=(("event", Item), ("attachment", Attachment)),
    ),
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-110. Boards (D-90): restored by their owner with everything deleted
    # with them (cards, their attachments and checklist items; columns join with HAAL-111).
    "board": TrashSource(
        kind="board",
        model=Board,
        title=lambda row: row.name,
        title_column=lambda: Board.name,
        may_restore=lambda user_id: Board.owner_id == user_id,
        refuse=lambda row, user_id: None if row.owner_id == user_id else "forbidden",
        # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-111. And its columns.
        children=(
            ("column", BoardColumn),
            ("card", Item),
            ("attachment", Attachment),
            ("checklist_item", ChecklistItem),
            # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-112. Its labels and the labels on its cards.
            ("label", Label),
            ("item_label", ItemLabel),
            # +++===+++ 2026-10-30 — Hasan Alizada — HAAL-119. And the cards' assignees.
            ("card_assignee", CardAssignee),
            # +++===+++ 2026-11-24 17:41 +04 — Hasan Alizada — HAAL-114. And their comments (columns and cards too).
            ("comment", Comment),
        ),
    ),
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-111. A column deleted on its own (D-91): restored by the board's owner
    # or an edit share; one deleted with its board is shown inside the board's entry; while its board is in the trash it
    # is refused with parent_in_trash.
    "column": TrashSource(
        kind="column",
        model=BoardColumn,
        title=lambda row: row.name,
        title_column=lambda: BoardColumn.name,
        may_restore=lambda user_id: _edit_access(BoardColumn),
        refuse=lambda row, user_id: None,
        root_only=lambda: (
            ~exists().where(
                Board.id == BoardColumn.board_id, Board.delete_batch_id == BoardColumn.delete_batch_id
            )
        ),
        parent_in_trash=_board_in_trash,
        # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-112. Its cards come back with it.
        children=(
            ("card", Item),
            ("attachment", Attachment),
            ("checklist_item", ChecklistItem),
            ("item_label", ItemLabel),
            ("card_assignee", CardAssignee),
            ("comment", Comment),
        ),
    ),
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-112. Cards (D-92): restored with their attachments, checklist items and
    # labels by the board's owner or an edit share; one deleted with its column or board is shown inside that entry;
    # while its column or board is in the trash it is refused with parent_in_trash.
    "card": TrashSource(
        kind="card",
        model=Item,
        title=lambda row: row.title or "",
        may_restore=lambda user_id: _edit_access(Item),
        refuse=lambda row, user_id: None,
        children=(
            ("attachment", Attachment),
            ("checklist_item", ChecklistItem),
            ("item_label", ItemLabel),
            ("card_assignee", CardAssignee),
            ("comment", Comment),
        ),
        root_only=lambda: (
            ~exists().where(Board.id == Item.container_id, Board.delete_batch_id == Item.delete_batch_id)
            & ~exists().where(
                Card.id == Item.id,
                BoardColumn.id == Card.column_id,
                BoardColumn.delete_batch_id == Item.delete_batch_id,
            )
        ),
        parent_in_trash=_column_or_board_in_trash,
        scope=lambda: Item.kind == "card",
    ),
    "event": TrashSource(
        kind="event",
        model=Item,
        title=lambda row: row.title or "",
        may_restore=lambda user_id: _edit_access(Item),
        refuse=lambda row, user_id: None,
        children=(("attachment", Attachment),),
        root_only=lambda: (
            ~exists().where(
                Calendar.id == Item.container_id, Calendar.delete_batch_id == Item.delete_batch_id
            )
        ),
        parent_in_trash=_calendar_in_trash,
        scope=lambda: Item.kind == "event",
    ),
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-100. Notes with their attachments (D-87); a note has no parent.
    "note": TrashSource(
        kind="note",
        model=Item,
        title=lambda row: row.title or "",
        # +++===+++ 2026-11-07 — Hasan Alizada — HAAL-145 (UAT finding F7). Like a board: only its owner restores a note
        # (whether a shared note exists is the owner's, planning.service.NOTE_OWNER_FIELDS).
        may_restore=lambda user_id: Item.owner_id == user_id,
        refuse=lambda row, user_id: None if row.owner_id == user_id else "forbidden",
        # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-101. And its checklist items.
        # +++===+++ 2026-11-16 21:24 +04 — Hasan Alizada — HAAL-102 (D-109). And its owner's labels on it.
        children=(("attachment", Attachment), ("checklist_item", ChecklistItem), ("item_label", ItemLabel)),
        scope=lambda: Item.kind == "note",
    ),
    "attachment": TrashSource(
        kind="attachment",
        model=Attachment,
        title=lambda row: row.file_name,
        title_column=lambda: Attachment.file_name,
        may_restore=lambda user_id: _edit_access(Attachment),
        refuse=lambda row, user_id: None,
        root_only=lambda: (
            ~exists().where(Item.id == Attachment.item_id, Item.delete_batch_id == Attachment.delete_batch_id)
        ),
    ),
}


def _encode(deleted_at: datetime, row_id: uuid.UUID) -> str:
    raw = json.dumps({"t": deleted_at.isoformat(), "id": str(row_id)}).encode()
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _decode(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        data = json.loads(base64.urlsafe_b64decode(cursor + "=" * (-len(cursor) % 4)))
        return datetime.fromisoformat(data["t"]), uuid.UUID(data["id"])
    except ValueError, KeyError, TypeError:
        raise ProblemError(400, ProblemCode.BAD_REQUEST, "Invalid cursor") from None


async def _contents(db: AsyncSession, source: TrashSource, batch_id: uuid.UUID) -> dict[str, int]:
    counts: dict[str, int] = {}
    for label, model in source.children:
        count = await db.scalar(
            select(func.count()).select_from(model).where(model.delete_batch_id == batch_id)
        )
        if count:
            counts[label] = int(count)
    return counts


def _like_pattern(word: str) -> str:
    escaped = word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _title_matches(column: Any, q: str | None) -> ColumnElement[bool] | None:
    """Every word of `q` is in the title, in any order, case aside; None: no words."""
    words = (q or "").split()
    if not words:
        return None
    return and_(*(column.ilike(_like_pattern(word), escape="\\") for word in words))


async def list_trash(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    module: str | None,
    cursor: str | None,
    limit: int,
    q: str | None = None,
) -> TrashPageOut:
    after = _decode(cursor) if cursor else None
    candidates: list[tuple[datetime, uuid.UUID, TrashSource, Any, str | None]] = []
    more = False
    for source in SOURCES.values():
        if module is not None and module != source.kind:
            continue
        model = source.model
        statement = (
            select(model, UserAccount.display_name)
            .outerjoin(UserAccount, UserAccount.id == model.updated_by)
            .where(model.deleted_at.is_not(None), source.may_restore(user_id))
            .order_by(model.deleted_at.desc(), model.id.desc())
            .limit(limit + 1)
        )
        for condition in (source.root_only(), source.scope(), _title_matches(source.title_column(), q)):
            if condition is not None:
                statement = statement.where(condition)
        if after is not None:
            statement = statement.where(tuple_(model.deleted_at, model.id) < tuple_(*after))
        rows = (await db.execute(statement)).all()
        more = more or len(rows) > limit
        candidates.extend((row.deleted_at, row.id, source, row, name) for row, name in rows)
    candidates.sort(key=lambda c: (c[0], c[1]), reverse=True)
    page, more = candidates[:limit], more or len(candidates) > limit
    entries = [
        TrashEntryOut(
            type=source.kind,
            id=row.id,
            title=source.title(row),
            deleted_at=row.deleted_at,
            deleted_by=row.updated_by,
            deleted_by_name=name,
            delete_batch_id=row.delete_batch_id,
            created_at=row.created_at,
            updated_at=row.updated_at,
            contents=await _contents(db, source, row.delete_batch_id),
        )
        for _, _, source, row, name in page
    ]
    next_cursor = _encode(page[-1][0], page[-1][1]) if more and page else None
    return TrashPageOut(data=entries, next_cursor=next_cursor)


async def restore(db: AsyncSession, user_id: uuid.UUID, entries: list[RestoreEntryIn]) -> RestoreOut:
    restored = rows = 0
    failed: list[RestoreFailureOut] = []
    seen: set[tuple[str, uuid.UUID]] = set()
    for entry in entries:
        if (entry.type, entry.id) in seen:
            continue
        seen.add((entry.type, entry.id))
        source = SOURCES.get(entry.type)
        if source is None:
            failed.append(RestoreFailureOut(type=entry.type, id=entry.id, code="unsupported"))
            continue
        model = source.model
        statement = select(model).where(model.id == entry.id, model.deleted_at.is_not(None))
        scope = source.scope()
        if scope is not None:
            statement = statement.where(scope)
        row = await db.scalar(statement.execution_options(populate_existing=True))
        if row is None:
            failed.append(RestoreFailureOut(type=entry.type, id=entry.id, code="not_found"))
            continue
        refusal = source.refuse(row, user_id)
        if refusal is None:
            permitted = await db.scalar(
                select(model.id).where(model.id == row.id, source.may_restore(user_id))
            )
            refusal = None if permitted is not None else "forbidden"
        if refusal is not None:
            failed.append(RestoreFailureOut(type=entry.type, id=entry.id, code=refusal))
            continue
        parent = await source.parent_in_trash(db, row) if source.parent_in_trash else None
        if parent is not None:
            failed.append(
                RestoreFailureOut(type=entry.type, id=entry.id, code="parent_in_trash", parent=parent)
            )
            continue
        batch = row.delete_batch_id
        rows += await restore_batch(db, [model, *(m for _, m in source.children)], batch, user_id)
        restored += 1
    log.info("trash_restore", user_id=str(user_id), restored=restored, rows=rows, failed=len(failed))
    return RestoreOut(restored=restored, rows=rows, failed=failed)
