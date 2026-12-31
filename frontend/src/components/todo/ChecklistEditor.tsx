// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-101. The checklist in the note editor (FR-TODO-02, D-88): per item a drag
// handle, a checkbox, a text field and Remove. Enter adds the next item (and goes there), Backspace in an empty item
// removes it (and goes to the one before), Alt+↑ / Alt+↓ move an item; a handle drags it with the mouse or, after a
// short hold, a finger. Checked items wait at the bottom in a collapsible "Checked (N)" group, crossed out; unchecking
// puts an item back in its old place. At most 200 items. Nothing is written here — the note editor saves itself
// (HAAL-268, D-162).
// +++===+++ 2026-11-12 00:03 +04 — Hasan Alizada — HAAL-174 (UAT finding F18). Alt+↑ / Alt+↓ were there but hard to find: the
// fields name the keys (aria-keyshortcuts), a move is told to screen readers, and the "?" overlay lists it.
// +++===+++ 2026-12-31 19:46 +04 — Hasan Alizada — HAAL-284 (D-169). A long item wraps and its field grows (`WrapField`).
import {
  DndContext,
  type DragEndEvent,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { ChevronDown, ChevronRight, GripVertical, Plus, X } from "lucide-react";
import { type ClipboardEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { WrapField } from "@/components/ui/wrap-input";
import { type ChecklistEntry, MAX_ITEMS, pastedLines, TEXT_MAX, uncheckedIndex } from "@/lib/checklist";
import { notify } from "@/lib/notify";
import { useShortcut } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { uuidv7 } from "@/lib/uuid";

interface ChecklistEditorProps {
  entries: ChecklistEntry[];
  onChange: (entries: ChecklistEntry[]) => void;
  /** The stored position of an item (null for a new one): where an unchecked item goes back. */
  positionOf: (id: string) => string | null;
  /** HAAL-254: told of every checkbox change after onChange (the note editor writes a saved item's tick at once). */
  onCheck?: (id: string, checked: boolean) => void;
  /** HAAL-267 (D-161): the "Checked (N)" group is folded (the note keeps it); a click tells `onFold`. */
  folded?: boolean;
  onFold?: (folded: boolean) => void;
}

interface RowProps {
  entry: ChecklistEntry;
  index: number;
  draggable: boolean;
  /** Alt+↑ / Alt+↓ move this item (unchecked, with others around it). */
  movable: boolean;
  onText: (text: string) => void;
  onCheck: (checked: boolean) => void;
  onRemove: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  inputRef: (element: HTMLTextAreaElement | null) => void;
}

function ItemRow({
  entry,
  index,
  draggable,
  movable,
  onText,
  onCheck,
  onRemove,
  onKeyDown,
  onPaste,
  inputRef,
}: RowProps) {
  const { t } = useTranslation();
  const name = entry.text.trim() || t("todo.checklist.emptyItem", { number: index + 1 });
  const { setNodeRef: dragRef, listeners, isDragging } = useDraggable({ id: entry.id, disabled: !draggable });
  const { setNodeRef: dropRef, isOver } = useDroppable({ id: entry.id, disabled: !draggable });
  return (
    <li
      ref={dropRef}
      className={cn(
        // HAAL-284: the handle, the checkbox and Remove stand at the first line of a long item.
        "flex items-start gap-1 rounded-sm",
        isOver && !isDragging && "bg-primary-tint",
        isDragging && "opacity-50",
      )}
    >
      {draggable ? (
        // Pointer only: from the keyboard an item moves with Alt+↑ / Alt+↓ in its field.
        <button
          ref={dragRef}
          type="button"
          aria-label={t("todo.checklist.drag", { item: name })}
          className="grid size-11 shrink-0 cursor-grab touch-none place-items-center text-muted pointer-fine:md:h-10 pointer-fine:md:w-8"
          tabIndex={-1}
          {...listeners}
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
      ) : (
        <span className="size-11 shrink-0 pointer-fine:md:size-8" aria-hidden />
      )}
      <span className="grid h-11 shrink-0 place-items-center pointer-fine:md:h-10">
        <input
          type="checkbox"
          checked={entry.checked}
          aria-label={t("todo.checklist.check", { item: name })}
          className="size-4 shrink-0"
          onChange={(e) => {
            onCheck(e.target.checked);
          }}
        />
      </span>
      <WrapField
        ref={inputRef}
        value={entry.text}
        maxLength={TEXT_MAX}
        aria-label={t("todo.checklist.item", { number: index + 1 })}
        aria-keyshortcuts={movable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
        wrapperClassName="flex-1"
        className={cn(
          "min-h-11 rounded-sm bg-transparent px-2 py-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-primary pointer-coarse:py-2.5 pointer-coarse:text-base pointer-fine:md:min-h-10 pointer-fine:md:py-2.5",
          entry.checked && "text-muted line-through",
        )}
        onText={onText}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      />
      <Button variant="ghost" size="icon" aria-label={t("todo.checklist.remove", { item: name })} onClick={onRemove}>
        <X aria-hidden />
      </Button>
    </li>
  );
}

export function ChecklistEditor({ entries, onChange, positionOf, onCheck, folded, onFold }: ChecklistEditorProps) {
  const { t } = useTranslation();
  const [ownFold, setOwnFold] = useState(false);
  // +++===+++ 2026-12-17 — Hasan Alizada — HAAL-267. Folded as the note keeps it when the editor tells, else for this window only.
  const showChecked = !(folded ?? ownFold);
  const setShowChecked = (show: boolean) => {
    if (onFold) onFold(!show);
    else setOwnFold(!show);
  };
  const [announcement, setAnnouncement] = useState("");
  useShortcut({
    id: "todo:checklist-move",
    keys: ["Alt+Up", "Alt+Down"],
    group: "editing",
    label: "todo.checklist.moveKeys",
  });
  // +++===+++ 2026-11-30 15:42 +04 — Hasan Alizada — HAAL-202. The field's own keys are listed in "?" too (handled in `keys` below).
  useShortcut({ id: "todo:checklist-new", keys: ["Enter"], group: "editing", label: "shortcuts.checklistNew" });
  useShortcut({
    id: "todo:checklist-remove-empty",
    keys: ["Backspace"],
    group: "editing",
    label: "shortcuts.checklistRemoveEmpty",
  });
  const inputs = useRef(new Map<string, HTMLTextAreaElement>());
  const unchecked = entries.filter((entry) => !entry.checked);
  const checked = entries.filter((entry) => entry.checked);
  const full = entries.length >= MAX_ITEMS;
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
  );

  // The field to focus once React has rendered the changed list (and where its caret goes, if not at the end).
  const pendingFocus = useRef<{ id: string; caret: number | null } | null>(null);
  useEffect(() => {
    if (pendingFocus.current === null) return;
    const { id, caret } = pendingFocus.current;
    const input = inputs.current.get(id);
    input?.focus();
    // +++===+++ 2026-12-31 19:46 +04 — Hasan Alizada — HAAL-284. A textarea focused for the first time has its caret before the text.
    if (input) {
      const place = caret ?? input.value.length;
      input.setSelectionRange(place, place);
    }
    pendingFocus.current = null;
  });
  const focus = (id: string | undefined, caret: number | null = null) => {
    if (id) pendingFocus.current = { id, caret };
  };
  /** The unchecked list in a new order, the checked ones after it. */
  const withUnchecked = (list: ChecklistEntry[]) => [...list, ...checked];
  const update = (id: string, patch: Partial<ChecklistEntry>) => {
    onChange(entries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)));
  };
  const add = (after?: string) => {
    if (full) return;
    const next = { id: uuidv7(), text: "", checked: false };
    const index = after ? unchecked.findIndex((entry) => entry.id === after) + 1 : unchecked.length;
    onChange(withUnchecked([...unchecked.slice(0, index), next, ...unchecked.slice(index)]));
    focus(next.id);
  };
  const remove = (id: string) => {
    onChange(entries.filter((entry) => entry.id !== id));
  };
  const move = (id: string, by: number) => {
    const from = unchecked.findIndex((entry) => entry.id === id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= unchecked.length) return;
    const list = [...unchecked];
    const [moving] = list.splice(from, 1);
    if (moving) list.splice(to, 0, moving);
    onChange(withUnchecked(list));
    focus(id, inputs.current.get(id)?.selectionStart ?? null);
    if (moving) {
      const item = moving.text.trim() || t("todo.checklist.emptyItem", { number: to + 1 });
      setAnnouncement(t("todo.checklist.moved", { item, position: to + 1, total: list.length }));
    }
  };
  const check = (id: string, value: boolean) => {
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry) return;
    const others = entries.filter((candidate) => candidate.id !== id);
    if (value) {
      onChange([...others, { ...entry, checked: true }]);
      return;
    }
    const rest = others.filter((candidate) => !candidate.checked);
    const index = uncheckedIndex(rest, positionOf(id), positionOf);
    onChange([
      ...rest.slice(0, index),
      { ...entry, checked: false },
      ...rest.slice(index),
      ...others.filter((candidate) => candidate.checked),
    ]);
  };
  const keys = (entry: ChecklistEntry, list: ChecklistEntry[]) => (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const index = list.findIndex((candidate) => candidate.id === entry.id);
    if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      if (!entry.checked) add(entry.id);
    } else if (event.key === "Backspace" && entry.text === "") {
      event.preventDefault();
      remove(entry.id);
      focus(list[index - 1]?.id ?? list[index + 1]?.id);
    } else if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown") && !entry.checked) {
      event.preventDefault();
      move(entry.id, event.key === "ArrowUp" ? -1 : 1);
    }
  };
  // +++===+++ 2026-12-05 14:00 +04 — Hasan Alizada — HAAL-236. Several pasted lines make one item each (Trello, Google
  // Keep): the first line goes into this item at the caret, the others become new items right after it, and the text
  // after the caret moves to the end of the last one, as in a text editor. Beyond the 200 items nothing is added, and
  // the toast says how many lines did not fit. One line pastes as before.
  const paste = (entry: ChecklistEntry) => (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (entry.checked) return;
    const lines = pastedLines(event.clipboardData.getData("text/plain"));
    const [first, ...rest] = lines ?? [];
    if (!first) return;
    event.preventDefault();
    const input = event.currentTarget;
    const start = input.selectionStart;
    const before = entry.text.slice(0, start);
    const after = entry.text.slice(input.selectionEnd);
    const fitting = rest.slice(0, Math.max(0, MAX_ITEMS - entries.length));
    const added = fitting.map((line, index) => ({
      id: uuidv7(),
      text: index === fitting.length - 1 ? (line.text + after).slice(0, TEXT_MAX) : line.text,
      checked: line.checked,
    }));
    const head = (before + first.text).slice(0, TEXT_MAX);
    const current = { ...entry, text: added.length > 0 ? head : (head + after).slice(0, TEXT_MAX) };
    const index = unchecked.findIndex((candidate) => candidate.id === entry.id);
    const list = [
      ...unchecked.slice(0, index),
      current,
      ...added.filter((item) => !item.checked),
      ...unchecked.slice(index + 1),
    ];
    onChange([...list, ...checked, ...added.filter((item) => item.checked)]);
    const last = added.filter((item) => !item.checked).at(-1);
    if (last) focus(last.id, last.text.length - after.length);
    else focus(entry.id, head.length);
    const dropped = rest.length - fitting.length;
    if (dropped > 0) notify.failure(t("todo.checklist.pasteFull", { count: dropped, max: MAX_ITEMS }));
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = unchecked.findIndex((entry) => entry.id === active.id);
    const to = unchecked.findIndex((entry) => entry.id === over.id);
    if (from >= 0 && to >= 0) move(String(active.id), to - from);
  };
  const row = (entry: ChecklistEntry, index: number, list: ChecklistEntry[]) => (
    <ItemRow
      key={entry.id}
      entry={entry}
      index={index}
      draggable={!entry.checked && unchecked.length > 1}
      movable={!entry.checked && unchecked.length > 1}
      onText={(value) => {
        update(entry.id, { text: value });
      }}
      onCheck={(value) => {
        check(entry.id, value);
        onCheck?.(entry.id, value);
      }}
      onRemove={() => {
        remove(entry.id);
      }}
      onKeyDown={keys(entry, list)}
      onPaste={paste(entry)}
      inputRef={(element) => {
        if (element) inputs.current.set(entry.id, element);
        else inputs.current.delete(entry.id);
      }}
    />
  );

  return (
    <section aria-label={t("todo.checklist.title")} className="flex flex-col gap-1">
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <ul className="flex flex-col">{unchecked.map((entry, index) => row(entry, index, unchecked))}</ul>
      </DndContext>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <Button
        variant="ghost"
        className="w-fit"
        disabled={full}
        onClick={() => {
          add();
        }}
      >
        <Plus aria-hidden />
        {t("todo.checklist.add")}
      </Button>
      {full ? <p className="text-xs text-muted">{t("todo.checklist.full", { max: MAX_ITEMS })}</p> : null}
      {checked.length > 0 ? (
        <div className="flex flex-col gap-1 border-t border-line pt-1">
          <Button
            variant="ghost"
            className="w-fit text-muted"
            aria-expanded={showChecked}
            onClick={() => {
              setShowChecked(!showChecked);
            }}
          >
            {showChecked ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
            {t("todo.checklist.checked", { count: checked.length })}
          </Button>
          {showChecked ? (
            <ul className="flex flex-col">
              {checked.map((entry, index) => row(entry, unchecked.length + index, checked))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
