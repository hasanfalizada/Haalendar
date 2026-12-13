// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-100. A note in the grid (FR-TODO-01/03, D-87): its colour, title, the start
// of its text (plain), priority (not the default) and number of attachments; the card opens the editor. The actions
// below it act at once with a notification and undo: pin / unpin, colour (written when the palette closes — one write
// however many colours were tried), archive / unarchive and delete (soft; the trash restores it too).
// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-101. A checklist (D-88): up to 8 unchecked items with working checkboxes
// (each a write with undo), "+ N more items" and "+ N checked items".
// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-105. A bell with the next reminder still ahead (D-89).
// +++===+++ 2026-11-07 — Hasan Alizada — HAAL-145 (UAT finding F6). Multi-select (FR-X-07): a checkbox, Ctrl/Cmd+click,
// Shift+click and a long press on the card (`select`); a selected card is ringed.
// +++===+++ 2026-11-07 — Hasan Alizada — HAAL-145 (UAT finding F7). A note shared with the user says so ("Shared · can
// edit / can view"); pin, archive and delete are its owner's, the colour needs an edit share.
// +++===+++ 2026-11-17 22:40 +04 — Hasan Alizada — HAAL-102. The user's labels on the note as chips (D-109).
// +++===+++ 2026-11-18 15:40 +04 — Hasan Alizada — HAAL-103. Manual order (FR-TODO-05, D-110): when the note may be moved
// (`move`), a handle drags it — the mouse after 5 px, a finger after a short hold (a long press on the card still
// selects) — the card is a drop target of its section, and Alt+arrows on the card move it one place (↑ / ← earlier,
// ↓ / → later). In the list layout the card is a full-width row with a shorter preview.
// +++===+++ 2026-11-23 22:10 +04 — Hasan Alizada — HAAL-104. The due date (D-121) as on a board's card: the date (and
// time), a badge when overdue or due soon (`dueState`), never the colour alone.
import { useDraggable, useDroppable } from "@dnd-kit/core";
import {
  Archive,
  ArchiveRestore,
  Bell,
  CalendarClock,
  GripVertical,
  Paperclip,
  Palette,
  Pin,
  PinOff,
  Trash2,
  Users,
} from "lucide-react";
import { type MouseEvent, type PointerEvent, useState } from "react";
import { useTranslation } from "react-i18next";

import type { Color, Priority } from "@/api/generated/types.gen";
import { useSettings } from "@/api/settings";
import { DueBadge } from "@/components/kanban/CardTile";
import { Button } from "@/components/ui/button";
import { ColorPicker } from "@/components/ui/color-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PriorityBadge } from "@/components/ui/priority";
import { type DueState, dueText } from "@/lib/cards";
import { CARD_ITEMS, type ChecklistGroups } from "@/lib/checklist";
import { toPlainText } from "@/lib/markdown-text";
import { type NoteAccess, type NoteLayout, type NoteSection, text } from "@/lib/notes";
import { DEFAULT_COLOR, itemColorClasses, swatchClasses } from "@/lib/palette";
import { cn } from "@/lib/utils";

import { deleteNote, noteName, toggleItem, updateNote } from "./noteWrites";

type Row = Record<string, unknown>;

export const PREVIEW_CHARS = 280;

const STEPS: Partial<Record<string, -1 | 1>> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };

/** What a dragged note carries and what a note as a drop target says (TodoPage). */
export interface NoteDragData {
  row: Row;
  section: NoteSection;
}

interface NoteCardProps {
  user: string;
  row: Row;
  attachments: number;
  /** The note's checklist, when it has one. */
  checklist: ChecklistGroups | null;
  /** The next reminder still ahead, as text ("Tomorrow, 09:00"), or null. */
  nextReminder: string | null;
  /** Overdue, due soon or neither (dueState). */
  dueState?: DueState;
  onOpen: () => void;
  /** The user's right on the note (owner when absent). */
  access?: NoteAccess;
  /** The user's labels on the note, by name. */
  labels?: readonly Row[];
  /** Grid (the default) or list. */
  layout?: NoteLayout;
  /** The note may be moved in its section: Alt+arrow on the card, the handle and the drop target. */
  move?: { section: NoteSection; onStep: (by: -1 | 1) => void };
  /** Multi-select of the page: whether the card is selected, its toggle and the open button's click handlers. */
  select?: {
    selected: boolean;
    toggle: (range: boolean) => void;
    rowProps: {
      onClick: (event: MouseEvent) => void;
      onPointerDown: (event: PointerEvent) => void;
      onPointerUp: () => void;
      onPointerLeave: () => void;
    };
  };
}

export function NoteCard({
  user,
  row,
  attachments,
  checklist,
  nextReminder,
  dueState = null,
  onOpen,
  access = "owner",
  labels = [],
  layout = "grid",
  move,
  select,
}: NoteCardProps) {
  const owner = access === "owner";
  const { t, i18n } = useTranslation();
  const { time_format: timeFormat } = useSettings();
  const due = dueText(row, i18n.language, timeFormat);
  const id = String(row.id);
  const drag = move ? ({ row, section: move.section } satisfies NoteDragData) : undefined;
  const {
    setNodeRef: dragRef,
    listeners,
    isDragging,
  } = useDraggable({ id: `note-${id}`, data: drag, disabled: !move });
  const { setNodeRef: dropRef, isOver } = useDroppable({ id: `over-${id}`, data: drag, disabled: !move });
  const name = noteName(row);
  const title = text(row.title).trim();
  const plain = toPlainText(text(row.body));
  const preview = plain.length > PREVIEW_CHARS ? `${plain.slice(0, PREVIEW_CHARS).trimEnd()}…` : plain;
  const pinned = row.pinned === true;
  const archived = Boolean(row.archived_at);
  const stored = (text(row.color) || DEFAULT_COLOR) as Color;
  const [color, setColor] = useState<Color | null>(null);

  return (
    <article
      ref={dropRef}
      aria-label={name}
      className={cn(
        "flex flex-col rounded-md border border-line",
        itemColorClasses(stored),
        select?.selected && "ring-2 ring-primary",
        isOver && !isDragging && "outline-2 outline-offset-2 outline-primary outline-dashed",
        isDragging && "opacity-50",
      )}
    >
      <button
        type="button"
        {...select?.rowProps}
        data-note={id}
        onKeyDown={(event) => {
          const by = event.altKey && !event.ctrlKey && !event.metaKey ? STEPS[event.key] : undefined;
          if (by === undefined || !move) return;
          // Alt+← / Alt+→ are also the browser's Back / Forward.
          event.preventDefault();
          move.onStep(by);
        }}
        aria-label={t("todo.card.open", { title: name })}
        aria-description={move ? t("todo.card.moveHint") : undefined}
        aria-keyshortcuts={move ? "Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight" : undefined}
        className={cn(
          "flex flex-col gap-1.5 rounded-t-md p-3 text-left wrap-anywhere focus-visible:outline-2 focus-visible:outline-primary",
          // A card of a title only stays big enough to hit; a checklist below fills it anyway.
          !checklist && "min-h-16",
        )}
        onClick={select ? select.rowProps.onClick : onOpen}
      >
        {labels.length > 0 ? (
          <span className="flex flex-wrap gap-1">
            <span className="sr-only">{t("todo.labels.on")} </span>
            {labels.map((label) => (
              <span
                key={String(label.id)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-sm px-1.5 text-[11px] font-medium",
                  `ev-${String(label.color)} ev-tint`,
                )}
              >
                <span className={cn("size-2 rounded-full", swatchClasses(label.color as Color))} aria-hidden />
                {String(label.name)}
              </span>
            ))}
          </span>
        ) : null}
        {title ? <h3 className="text-[15px] font-semibold">{title}</h3> : null}
        {preview ? (
          <p
            className={cn(
              "text-[13px] whitespace-pre-line text-fg/90",
              layout === "list" ? "line-clamp-3" : "line-clamp-8",
            )}
          >
            {preview}
          </p>
        ) : null}
        {attachments > 0 || text(row.priority) !== "medium" || nextReminder || due || !owner ? (
          <span className="flex flex-wrap items-center gap-1.5">
            {owner ? null : (
              <span className="inline-flex items-center gap-1 rounded-sm bg-bg/60 px-1.5 py-0.5 text-xs">
                <Users className="size-3" aria-hidden />
                {t(access === "edit" ? "todo.card.sharedEdit" : "todo.card.sharedView")}
              </span>
            )}
            {due && dueState ? (
              <span
                aria-label={t(dueState === "overdue" ? "kanban.cards.dueOverdue" : "kanban.cards.dueSoonAt", {
                  when: due,
                })}
              >
                <DueBadge state={dueState}>
                  <span aria-hidden>· {due}</span>
                </DueBadge>
              </span>
            ) : due ? (
              <span
                className="inline-flex items-center gap-1 rounded-sm bg-bg/60 px-1.5 py-0.5 text-xs"
                aria-label={t("kanban.cards.due", { when: due })}
              >
                <CalendarClock className="size-3" aria-hidden />
                {due}
              </span>
            ) : null}
            {nextReminder ? (
              <span className="inline-flex items-center gap-1 rounded-sm bg-bg/60 px-1.5 py-0.5 text-xs">
                <Bell className="size-3" aria-hidden />
                <span className="sr-only">{t("todo.card.reminder")} </span>
                {nextReminder}
              </span>
            ) : null}
            <PriorityBadge priority={text(row.priority) as Priority} hideDefault />
            {attachments > 0 ? (
              <span className="inline-flex items-center gap-1 text-xs text-muted">
                <Paperclip className="size-3" aria-hidden />
                {t("todo.card.attachments", { count: attachments })}
              </span>
            ) : null}
          </span>
        ) : null}
      </button>
      {checklist && checklist.unchecked.length + checklist.checked.length > 0 ? (
        // +++===+++ 2026-12-13 11:30 +04 — Hasan Alizada — HAAL-253 (maintainer decision, 2026-12-13: as in Google Keep).
        // Only the checkbox checks an item; a click anywhere else on the list (an item's text, "+ N more") opens the
        // note like the card above it — the same select handlers too (Ctrl/Shift+click, a long press). The open button
        // stays the card's one keyboard stop; the list is its pointer extension (a click handler, no role).
        <div
          className="flex cursor-pointer flex-col gap-0.5 px-3 pb-2 text-[13px]"
          {...select?.rowProps}
          onClick={(event) => {
            if (select) {
              select.rowProps.onClick(event);
              return;
            }
            const control = event.target instanceof Element ? event.target.closest("label, input") : null;
            if (!control) onOpen();
          }}
        >
          <ul aria-label={t("todo.checklist.title")} className="flex flex-col">
            {checklist.unchecked.slice(0, CARD_ITEMS).map((item) => (
              <li key={String(item.id)} className="flex min-h-11 items-center gap-1 pointer-fine:md:min-h-7">
                <label className="-ml-3 grid size-11 shrink-0 cursor-default place-items-center pointer-fine:md:-ml-1.5 pointer-fine:md:size-7">
                  <input
                    type="checkbox"
                    className="size-4"
                    aria-label={t("todo.checklist.check", { item: text(item.text) })}
                    checked={false}
                    onChange={() => void toggleItem(user, item, row)}
                  />
                </label>
                <span className="wrap-anywhere">{text(item.text)}</span>
              </li>
            ))}
          </ul>
          {checklist.unchecked.length > CARD_ITEMS ? (
            <span className="text-xs text-muted">
              {t("todo.checklist.more", { count: checklist.unchecked.length - CARD_ITEMS })}
            </span>
          ) : null}
          {checklist.checked.length > 0 ? (
            <span className="text-xs text-muted">
              {t("todo.checklist.moreChecked", { count: checklist.checked.length })}
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="mt-auto flex items-center gap-0.5 px-1 pb-1">
        {move ? (
          // Pointer only: from the keyboard the note moves with Alt+arrows on the card.
          <button
            ref={dragRef}
            type="button"
            tabIndex={-1}
            aria-label={t("todo.card.drag", { title: name })}
            title={t("todo.card.dragShort")}
            className="grid size-11 shrink-0 cursor-grab touch-none place-items-center text-muted select-none pointer-fine:md:size-8"
            {...listeners}
          >
            <GripVertical className="size-4" aria-hidden />
          </button>
        ) : null}
        {select ? (
          <label className="grid size-11 place-items-center pointer-fine:md:size-8">
            <input
              type="checkbox"
              className="size-4"
              aria-label={t("todo.card.select", { title: name })}
              checked={select.selected}
              onChange={(event) => {
                select.toggle((event.nativeEvent as unknown as globalThis.MouseEvent).shiftKey);
              }}
            />
          </label>
        ) : null}
        {archived || !owner ? null : (
          <Button
            variant="ghost"
            size="icon"
            aria-pressed={pinned}
            aria-label={t(pinned ? "todo.card.unpin" : "todo.card.pin", { title: name })}
            title={t(pinned ? "todo.card.unpinShort" : "todo.card.pinShort")}
            onClick={() => void updateNote(user, row, pinned ? "unpin" : "pin", { pinned: !pinned })}
          >
            {pinned ? <PinOff aria-hidden /> : <Pin aria-hidden />}
          </Button>
        )}
        {access === "view" ? null : (
          <Popover
            onOpenChange={(open) => {
              if (open || color === null) return;
              setColor(null);
              if (color !== stored) void updateNote(user, row, "color", { color });
            }}
          >
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("todo.card.color", { title: name })}
                title={t("todo.card.colorShort")}
              >
                <Palette aria-hidden />
              </Button>
            </PopoverTrigger>
            <PopoverContent sideOffset={4} className="w-[min(18rem,calc(100vw-2rem))] p-3">
              <ColorPicker
                name={`note-color-${String(row.id)}`}
                legend={t("todo.editor.color")}
                value={color ?? stored}
                onChange={setColor}
              />
            </PopoverContent>
          </Popover>
        )}
        {owner ? (
          <>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t(archived ? "todo.card.unarchive" : "todo.card.archive", { title: name })}
              title={t(archived ? "todo.card.unarchiveShort" : "todo.card.archiveShort")}
              onClick={() =>
                void updateNote(user, row, archived ? "unarchive" : "archive", {
                  archived_at: archived ? null : new Date().toISOString(),
                })
              }
            >
              {archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="ml-auto"
              aria-label={t("todo.card.delete", { title: name })}
              title={t("todo.card.deleteShort")}
              onClick={() => void deleteNote(user, row)}
            >
              <Trash2 aria-hidden />
            </Button>
          </>
        ) : null}
      </div>
    </article>
  );
}
