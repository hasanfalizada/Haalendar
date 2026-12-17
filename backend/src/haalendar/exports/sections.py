"""Export sections: what each module contributes to the archive (maintainer decision D-48).

+++===+++ 2026-10-18 — Hasan Alizada — HAAL-043. "Mine" = the containers the user owns and everything in them, whoever
created it; nothing from other people's containers (their owners export those, ADR-0005). Soft-deleted records are
included with deleted_at. A module adds a Section to SECTIONS; today the calendar module contributes calendars, their
iCalendar files and the attachments of items in them. The To-Do and Kanban sections come with their modules.
+++===+++ 2026-10-29 — Hasan Alizada — HAAL-100. To-Do: the user's notes (archived and deleted ones included) and
their attachments.
+++===+++ 2026-10-29 — Hasan Alizada — HAAL-101. And the notes' checklist items (deleted ones included).
+++===+++ 2026-10-29 — Hasan Alizada — HAAL-110. Kanban: the user's boards (archived and deleted ones included); their
columns and cards join with HAAL-111/112.
+++===+++ 2026-10-29 — Hasan Alizada — HAAL-111. Each board carries its columns (deleted ones included), left to right.
+++===+++ 2026-10-29 — Hasan Alizada — HAAL-112. Each column its cards; the boards' labels, the cards' checklist items and
their attachments (folder kanban/) in their sections.
+++===+++ 2026-10-30 — Hasan Alizada — HAAL-120. Links (D-98) with at least one end among the items exported (an event
in the user's calendars, the user's note, a card on the user's boards), deleted ones included — after the modules.
+++===+++ 2026-11-07 — Hasan Alizada — HAAL-145 (UAT finding F2). The events of the user's calendars (deleted ones
included, each with its recurrence exceptions) and the user's own reminders on the exported items: until now both lists
were empty and the events only reached the .ics files, without the trash, color, priority and reminders (FR-X-14).
"""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from haalendar.attachments.models import Attachment
from haalendar.exports.archive import ArchiveWriter, safe_name
from haalendar.exports.schemas import Module
from haalendar.planning.events import state_of as event_state
from haalendar.planning.ics import calendar_ics
from haalendar.planning.ics_service import calendar_events
from haalendar.planning.models import (
    Board,
    BoardColumn,
    Calendar,
    Card,
    CardAssignee,
    ChecklistItem,
    Comment,
    Event,
    Item,
    ItemLabel,
    Label,
    Link,
    Note,
    RecurrenceException,
    Reminder,
)
from haalendar.planning.reminders import state_of as reminder_state
from haalendar.storage import Storage


@dataclass(frozen=True, slots=True)
class ExportContext:
    db: AsyncSession
    storage: Storage
    owner_id: uuid.UUID
    include_images: bool
    exported_at: datetime
    archive: ArchiveWriter


Section = Callable[[ExportContext], Awaitable[None]]


def _meta(row: Any) -> dict[str, Any]:
    return {
        "created_at": row.created_at,
        "updated_at": row.updated_at,
        "created_by": row.created_by,
        "updated_by": row.updated_by,
        "deleted_at": row.deleted_at,
        "delete_batch_id": row.delete_batch_id,
        "version": row.version,
    }


async def _attachments(
    ctx: ExportContext, container_kind: str, container_ids: list[uuid.UUID], folder: str
) -> None:
    if not container_ids:
        return
    rows = await ctx.db.scalars(
        select(Attachment)
        .join(Item, Item.id == Attachment.item_id)
        .where(Attachment.container_kind == container_kind, Attachment.container_id.in_(container_ids))
        .order_by(Attachment.created_at, Attachment.id)
    )
    for row in rows:
        path = None
        if ctx.include_images:
            data = await asyncio.to_thread(ctx.storage.get, row.storage_key)
            if data is not None:
                path = f"{folder}/attachments/{str(row.id)[:8]}-{safe_name(row.file_name)}"
                ctx.archive.add_file(path, data)
        ctx.archive.add_row(
            "attachments",
            {
                "id": row.id,
                "item_id": row.item_id,
                "file_name": row.file_name,
                "media_type": row.media_type,
                "size_bytes": row.size_bytes,
                "width": row.width,
                "height": row.height,
                "content_hash": f"b3:{row.content_hash}",
                "url": f"/api/v1/attachments/{row.id}",
                "thumbnail_url": f"/api/v1/attachments/{row.id}/thumbnail",
                "archive_path": path,
                **_meta(row),
            },
        )


async def calendar_section(ctx: ExportContext) -> None:
    calendars = list(
        await ctx.db.scalars(
            select(Calendar)
            .where(Calendar.owner_id == ctx.owner_id)
            .order_by(Calendar.created_at, Calendar.id)
        )
    )
    for calendar in calendars:
        ctx.archive.add_row(
            "calendars",
            {
                "id": calendar.id,
                "owner_id": calendar.owner_id,
                "name": calendar.name,
                "color": calendar.color,
                "is_default": calendar.is_default,
                "archived_at": calendar.archived_at,
                "hidden": False,
                "permission": "owner",
                **_meta(calendar),
            },
        )
        if calendar.deleted_at is None:
            # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-095. The calendar's live events (D-83; empty until now).
            ics = calendar_ics(calendar.name, await calendar_events(ctx.db, calendar.id), ctx.exported_at)
            ctx.archive.add_file(
                f"calendar/{safe_name(calendar.name, f' ({str(calendar.id)[:8]}).ics')}", ics
            )
    await _events(ctx, [c.id for c in calendars])
    await _attachments(ctx, "calendar", [c.id for c in calendars], "calendar")


async def _events(ctx: ExportContext, calendar_ids: list[uuid.UUID]) -> None:
    """The events of these calendars with their recurrence exceptions, as the API shapes them (Event)."""
    if not calendar_ids:
        return
    exceptions: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for exception in await ctx.db.scalars(
        select(RecurrenceException)
        .where(RecurrenceException.container_kind == "calendar")
        .where(RecurrenceException.container_id.in_(calendar_ids))
        .order_by(RecurrenceException.event_id, RecurrenceException.occurrence_date, RecurrenceException.id)
    ):
        exceptions.setdefault(exception.event_id, []).append(
            {
                "id": exception.id,
                "occurrence_date": exception.occurrence_date,
                "kind": exception.kind,
                "override_event_id": exception.override_event_id,
                "created_at": exception.created_at,
                "updated_at": exception.updated_at,
                "created_by": exception.created_by,
                "deleted_at": exception.deleted_at,
                "delete_batch_id": exception.delete_batch_id,
                "version": exception.version,
            }
        )
    for item, event in (
        await ctx.db.execute(
            select(Item, Event)
            .join(Event, Event.id == Item.id)
            .where(
                # +++===+++ 2026-11-25 13:10 +04 — Hasan Alizada — HAAL-122. Events only: a converted item keeps the
                # details of its earlier kind (D-125).
                Item.kind == "event",
                Event.container_kind == "calendar",
                Event.container_id.in_(calendar_ids),
            )
            .order_by(Event.start_date, Event.start_time.nulls_first(), Item.id)
        )
    ).all():
        ctx.archive.add_row(
            "events",
            {
                "id": item.id,
                "owner_id": item.owner_id,
                "calendar_id": event.container_id,
                "title": item.title,
                "body": item.body,
                "color": item.color,
                "priority": item.priority,
                **event_state(event),
                "ics_uid": event.ics_uid,
                "recurrence_exceptions": exceptions.get(item.id, []),
                **_meta(item),
            },
        )


async def _checklist_items(ctx: ExportContext, item_ids: list[uuid.UUID]) -> None:
    """The checklist items of these notes or cards (deleted ones included)."""
    if not item_ids:
        return
    checklist = await ctx.db.scalars(
        select(ChecklistItem)
        .where(ChecklistItem.item_id.in_(item_ids))
        .order_by(ChecklistItem.item_id, ChecklistItem.position.collate("C"), ChecklistItem.id)
    )
    for entry in checklist:
        ctx.archive.add_row(
            "checklist_items",
            {
                "id": entry.id,
                "item_id": entry.item_id,
                "text": entry.text,
                "checked": entry.checked,
                "checked_at": entry.checked_at,
                "position": entry.position,
                **_meta(entry),
            },
        )


# +++===+++ 2026-11-24 17:41 +04 — Hasan Alizada — HAAL-114. The comments on these cards (D-123; deleted ones included, as the
# checklist items), oldest first.
async def _comments(ctx: ExportContext, item_ids: list[uuid.UUID]) -> None:
    if not item_ids:
        return
    for entry in await ctx.db.scalars(
        select(Comment)
        .where(Comment.item_id.in_(item_ids))
        .order_by(Comment.item_id, Comment.created_at, Comment.id)
    ):
        ctx.archive.add_row(
            "comments",
            {
                "id": entry.id,
                "item_id": entry.item_id,
                "author_id": entry.author_id,
                "body": entry.body,
                "edited_at": entry.edited_at,
                **_meta(entry),
            },
        )


async def todo_section(ctx: ExportContext) -> None:
    rows = (
        await ctx.db.execute(
            select(Item, Note)
            .join(Note, Note.id == Item.id)
            .where(Item.kind == "note", Item.owner_id == ctx.owner_id)
            .order_by(Note.pinned.desc(), Note.position.collate("C"), Item.id)
        )
    ).all()
    # +++===+++ 2026-11-16 21:24 +04 — Hasan Alizada — HAAL-102 (D-109). Each note carries the ids of the user's labels
    # on it; the user's personal labels (board_id null) go to the labels section.
    note_labels: dict[uuid.UUID, list[uuid.UUID]] = {}
    for row in await ctx.db.scalars(
        select(ItemLabel)
        .where(ItemLabel.container_kind == "user", ItemLabel.container_id == ctx.owner_id)
        .where(ItemLabel.deleted_at.is_(None))
        .order_by(ItemLabel.created_at, ItemLabel.id)
    ):
        note_labels.setdefault(row.item_id, []).append(row.label_id)
    for item, note in rows:
        ctx.archive.add_row(
            "notes",
            {
                "id": item.id,
                "owner_id": item.owner_id,
                "title": item.title,
                "body": item.body,
                "color": item.color,
                "priority": item.priority,
                "pinned": note.pinned,
                "archived_at": note.archived_at,
                "position": note.position,
                "due_date": note.due_date,
                "due_time": note.due_time.strftime("%H:%M") if note.due_time else None,
                "is_checklist": note.is_checklist,
                "checked_folded": note.checked_folded,
                "label_ids": note_labels.get(item.id, []),
                "permission": "owner",
                **_meta(item),
            },
        )
    for label in await ctx.db.scalars(
        select(Label)
        .where(Label.board_id.is_(None), Label.container_id == ctx.owner_id)
        .order_by(Label.name, Label.id)
    ):
        ctx.archive.add_row(
            "labels",
            {"id": label.id, "board_id": None, "name": label.name, "color": label.color, **_meta(label)},
        )
    ids = [item.id for item, _ in rows]
    await _checklist_items(ctx, ids)
    await _attachments(ctx, "note", ids, "todo")


async def kanban_section(ctx: ExportContext) -> None:
    boards = list(
        await ctx.db.scalars(
            select(Board)
            .where(Board.owner_id == ctx.owner_id)
            .order_by(Board.position.collate("C"), Board.id)
        )
    )
    board_ids = [board.id for board in boards]
    if not board_ids:
        return
    # +++===+++ 2026-10-29 — Hasan Alizada — HAAL-112. Each column carries its cards (top to bottom, with the ids of
    # their labels); the boards' labels, the cards' checklist items and attachments go to their own sections.
    item_labels: dict[uuid.UUID, list[uuid.UUID]] = {}
    for row in await ctx.db.scalars(
        select(ItemLabel)
        .where(ItemLabel.container_kind == "board", ItemLabel.container_id.in_(board_ids))
        .where(ItemLabel.deleted_at.is_(None))
        .order_by(ItemLabel.created_at, ItemLabel.id)
    ):
        item_labels.setdefault(row.item_id, []).append(row.label_id)
    # +++===+++ 2026-10-30 — Hasan Alizada — HAAL-119. And the ids of their assignees.
    assigned: dict[uuid.UUID, list[uuid.UUID]] = {}
    for assignee in await ctx.db.scalars(
        select(CardAssignee)
        .where(CardAssignee.container_kind == "board", CardAssignee.container_id.in_(board_ids))
        .where(CardAssignee.deleted_at.is_(None))
        .order_by(CardAssignee.created_at, CardAssignee.id)
    ):
        assigned.setdefault(assignee.item_id, []).append(assignee.user_id)
    cards: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for item, card in (
        await ctx.db.execute(
            select(Item, Card)
            .join(Card, Card.id == Item.id)
            .where(Item.kind == "card", Card.board_id.in_(board_ids))  # HAAL-122: cards only (D-125)
            .order_by(Card.column_id, Card.position.collate("C"), Item.id)
        )
    ).all():
        cards.setdefault(card.column_id, []).append(
            {
                "id": item.id,
                "owner_id": item.owner_id,
                "column_id": card.column_id,
                "title": item.title,
                "body": item.body,
                "color": item.color,
                "priority": item.priority,
                "position": card.position,
                "due_date": card.due_date,
                "due_time": card.due_time.strftime("%H:%M") if card.due_time else None,
                "label_ids": item_labels.get(item.id, []),
                "assignee_ids": assigned.get(item.id, []),
                **_meta(item),
            }
        )
    columns: dict[uuid.UUID, list[dict[str, Any]]] = {board_id: [] for board_id in board_ids}
    for column in await ctx.db.scalars(
        select(BoardColumn)
        .where(BoardColumn.board_id.in_(board_ids))
        .order_by(BoardColumn.board_id, BoardColumn.position.collate("C"), BoardColumn.id)
    ):
        columns[column.board_id].append(
            {
                "id": column.id,
                "board_id": column.board_id,
                "name": column.name,
                "position": column.position,
                "wip_limit": column.wip_limit,
                "archived_at": column.archived_at,
                "cards": cards.get(column.id, []),
                **_meta(column),
            }
        )
    for board in boards:
        ctx.archive.add_row(
            "boards",
            {
                "id": board.id,
                "owner_id": board.owner_id,
                "name": board.name,
                "position": board.position,
                "archived_at": board.archived_at,
                "permission": "owner",
                "columns": columns[board.id],
                **_meta(board),
            },
        )
    for label in await ctx.db.scalars(
        select(Label).where(Label.board_id.in_(board_ids)).order_by(Label.board_id, Label.name, Label.id)
    ):
        ctx.archive.add_row(
            "labels",
            {
                "id": label.id,
                "board_id": label.board_id,
                "name": label.name,
                "color": label.color,
                **_meta(label),
            },
        )
    card_ids = [entry["id"] for entries in cards.values() for entry in entries]
    await _checklist_items(ctx, card_ids)
    await _comments(ctx, card_ids)
    await _attachments(ctx, "board", board_ids, "kanban")


SECTIONS: dict[Module, list[Section]] = {
    "calendar": [calendar_section],
    "todo": [todo_section],
    "kanban": [kanban_section],
}


def _exported_items(ctx: ExportContext, modules: list[str]) -> Any:
    """The ids of the items the exported modules hold (None when no module holds items)."""
    owned = []
    if "calendar" in modules:
        owned.append(
            select(Item.id)
            .join(Calendar, (Item.container_kind == "calendar") & (Calendar.id == Item.container_id))
            .where(Calendar.owner_id == ctx.owner_id)
        )
    if "todo" in modules:
        owned.append(select(Item.id).where(Item.kind == "note", Item.owner_id == ctx.owner_id))
    if "kanban" in modules:
        owned.append(
            select(Item.id)
            .join(Board, (Item.container_kind == "board") & (Board.id == Item.container_id))
            .where(Board.owner_id == ctx.owner_id)
        )
    if not owned:
        return None
    return owned[0].union(*owned[1:]).subquery()


async def links_section(ctx: ExportContext, modules: list[str]) -> None:
    """The links touching the items of the exported modules."""
    ids = _exported_items(ctx, modules)
    if ids is None:
        return
    rows = await ctx.db.scalars(
        select(Link)
        .where(or_(Link.from_item_id.in_(select(ids.c.id)), Link.to_item_id.in_(select(ids.c.id))))
        .order_by(Link.created_at, Link.id)
    )
    for link in rows:
        ctx.archive.add_row(
            "links",
            {
                "id": link.id,
                "from_item_id": link.from_item_id,
                "to_item_id": link.to_item_id,
                "origin": link.origin,
                **_meta(link),
            },
        )


async def reminders_section(ctx: ExportContext, modules: list[str]) -> None:
    """The user's own reminders on the items of the exported modules (deleted ones included). A reminder is personal
    (D-79): other people's reminders on the user's items are theirs."""
    ids = _exported_items(ctx, modules)
    if ids is None:
        return
    for reminder in await ctx.db.scalars(
        select(Reminder)
        .where(Reminder.owner_id == ctx.owner_id, Reminder.item_id.in_(select(ids.c.id)))
        .order_by(Reminder.item_id, Reminder.created_at, Reminder.id)
    ):
        ctx.archive.add_row(
            "reminders",
            {
                "id": reminder.id,
                "item_id": reminder.item_id,
                **reminder_state(reminder),
                # As the API writes it (LocalTime, HH:MM).
                "all_day_time": reminder.all_day_time.strftime("%H:%M") if reminder.all_day_time else None,
                "created_at": reminder.created_at,
                "updated_at": reminder.updated_at,
                "deleted_at": reminder.deleted_at,
                "delete_batch_id": reminder.delete_batch_id,
                "version": reminder.version,
            },
        )
