// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-100. Note changes (FR-TODO-01/03, D-87) through the local store and
// outbox (offline too), each with a notification and one undo step: create (undone by a soft delete, redone by a
// restore), update of any fields — pin, colour, archive / unarchive or the editor's fields — (undone by sending the
// previous values back with the new ones as the base, so a change made meanwhile elsewhere becomes a conflict), delete
// (soft, with the attachments; undone by a restore — the trash restores it too). Archiving sends this device's time;
// the server keeps its own, and undo / redo send the time anew. Undo kinds are registered at start-up (App.tsx).
// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-101. Checklist items (D-88): the editor's Save writes the note and its
// item changes as one write with one undo step; a checkbox on a card checks or unchecks one item with its own step.
// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-105. The note's reminders (D-89) go with Save as well.
// +++===+++ 2026-11-17 22:40 +04 — Hasan Alizada — HAAL-102. And the user's personal labels put on and taken off the
// note (D-109; their undo kinds are the board labels' ones, labelWrites).
import { runWrite } from "@/api/write";
import i18n from "@/i18n";
import type { ReminderChanges } from "@/components/calendar/reminderWrites";
import type { LabelChanges } from "@/components/kanban/labelWrites";
import type { ChecklistChanges } from "@/lib/checklist";
import { type UndoStep, batchStep, newStep, registerUndo } from "@/lib/undo";
import { text } from "@/lib/notes";
import { describeError, log } from "@/lib/log";
import { mutate } from "@/sync";

type Row = Record<string, unknown>;

interface NoteRef {
  user: string;
  id: string;
}

interface NoteEdit extends NoteRef {
  before: Row;
  after: Row;
}

// +++===+++ 2026-11-18 15:40 +04 — Hasan Alizada — HAAL-103. "move": a new position in the manual order (D-110).
export type NoteChange = "edit" | "pin" | "unpin" | "color" | "archive" | "unarchive" | "move";

const target = (id: string) => ({ entity_type: "item" as const, entity_id: id });

// The archive time is sent anew each time ("now"), never an old one.
const fresh = (values: Row): Row =>
  values.archived_at ? { ...values, archived_at: new Date().toISOString() } : values;

registerUndo<NoteRef>("note.create", {
  undo: ({ user, id }) => ({ run: () => mutate(user, { ...target(id), op: "delete" }) }),
  redo: ({ user, id }) => ({ run: () => mutate(user, { ...target(id), op: "restore" }) }),
});

registerUndo<NoteEdit>("note.update", {
  undo: ({ user, id, before, after }) => ({
    run: () => mutate(user, { ...target(id), op: "update", base: after, data: fresh(before) }),
  }),
  redo: ({ user, id, before, after }) => ({
    run: () => mutate(user, { ...target(id), op: "update", base: before, data: fresh(after) }),
  }),
});

registerUndo<NoteRef>("note.delete", {
  undo: ({ user, id }) => ({ run: () => mutate(user, { ...target(id), op: "restore" }) }),
  redo: ({ user, id }) => ({ run: () => mutate(user, { ...target(id), op: "delete" }) }),
});

const itemTarget = (id: string) => ({ entity_type: "checklist_item" as const, entity_id: id });

registerUndo<NoteRef>("checklist.create", {
  undo: ({ user, id }) => ({ run: () => mutate(user, { ...itemTarget(id), op: "delete" }) }),
  redo: ({ user, id }) => ({ run: () => mutate(user, { ...itemTarget(id), op: "restore" }) }),
});

registerUndo<NoteEdit>("checklist.update", {
  undo: ({ user, id, before, after }) => ({
    run: () => mutate(user, { ...itemTarget(id), op: "update", base: after, data: before }),
  }),
  redo: ({ user, id, before, after }) => ({
    run: () => mutate(user, { ...itemTarget(id), op: "update", base: before, data: after }),
  }),
});

registerUndo<NoteRef>("checklist.delete", {
  undo: ({ user, id }) => ({ run: () => mutate(user, { ...itemTarget(id), op: "restore" }) }),
  redo: ({ user, id }) => ({ run: () => mutate(user, { ...itemTarget(id), op: "delete" }) }),
});

/** The title a notification names: the note's title, else the start of its text. */
export function noteName(row: Row): string {
  const title = text(row.title).trim();
  if (title) return title;
  const body = text(row.body).replace(/\s+/g, " ").trim();
  if (!body) return i18n.t("todo.untitled");
  return body.length > 40 ? `${body.slice(0, 40).trimEnd()}…` : body;
}

/** An update of the note; `data` holds the new values of the changed fields only. */
export async function updateNote(user: string, row: Row, change: NoteChange, data: Row): Promise<boolean> {
  const id = String(row.id);
  const base = Object.fromEntries(Object.keys(data).map((name) => [name, row[name] ?? null]));
  const values = { title: noteName({ ...row, ...data }) };
  const result = await runWrite({
    name: `note_${change}`,
    run: () =>
      mutate(user, {
        ...target(id),
        op: "update",
        ...(typeof row.version === "number" ? { base_version: row.version } : {}),
        base,
        data,
      }),
    success: i18n.t(`todo.done.${change}`, values),
    undo: () =>
      newStep("note.update", { key: "undo.labels.noteChanged", values }, { user, id, before: base, after: data }),
  });
  return result.ok;
}

export async function deleteNote(
  user: string,
  row: Row,
  message: "todo.done.deleted" | "todo.done.emptyDeleted" = "todo.done.deleted",
): Promise<boolean> {
  const id = String(row.id);
  const values = { title: noteName(row) };
  const result = await runWrite({
    name: "note_delete",
    run: () =>
      mutate(user, {
        ...target(id),
        op: "delete",
        ...(typeof row.version === "number" ? { base_version: row.version } : {}),
      }),
    success: i18n.t(message, values),
    undo: () => newStep("note.delete", { key: "undo.labels.noteDeleted", values }, { user, id }),
  });
  return result.ok;
}

// +++===+++ 2026-12-18 — Hasan Alizada — HAAL-268 (D-162). The editor saves itself: each write is quiet (no
// notification) and hands its undo step to `collect`; the editor records them as one step when it closes.
export interface QuietSave {
  collect: (step: UndoStep) => void;
}

const NO_CHANGES: ChecklistChanges = { create: [], update: [], remove: [] };
const NO_LABELS: LabelChanges = { add: [], remove: [] };
const labelTarget = (id: string) => ({ entity_type: "item_label" as const, entity_id: id });

/**
 * The editor's Save: a new note (`row` null) or the changed fields of one, with its checklist, reminder and label
 * changes — one write, one notification, one undo step.
 */
export async function saveNote(
  user: string,
  id: string,
  row: Row | null,
  data: Row,
  items: ChecklistChanges = NO_CHANGES,
  reminders?: ReminderChanges,
  labels: LabelChanges = NO_LABELS,
  quiet?: QuietSave,
): Promise<boolean> {
  const fields = Object.keys(data).length > 0;
  const count =
    items.create.length +
    items.update.length +
    items.remove.length +
    (reminders?.count ?? 0) +
    labels.add.length +
    labels.remove.length;
  if (row && !fields && count === 0) return true;
  const values = { title: noteName({ ...(row ?? {}), ...data }) };
  const base = row ? Object.fromEntries(Object.keys(data).map((name) => [name, row[name] ?? null])) : {};
  const label = { key: row ? "undo.labels.noteChanged" : "undo.labels.noteCreated", values };
  const result = await runWrite({
    name: row ? "note_edit" : "note_create",
    run: async () => {
      let written: { data: unknown } = { data: true };
      if (!row) written = await mutate(user, { ...target(id), op: "create", data: { kind: "note", ...data } });
      else if (fields) {
        const version = typeof row.version === "number" ? { base_version: row.version } : {};
        written = await mutate(user, { ...target(id), op: "update", ...version, base, data });
      }
      for (const entry of items.create) await mutate(user, { ...itemTarget(entry.id), op: "create", data: entry.data });
      for (const entry of items.update) {
        await mutate(user, { ...itemTarget(entry.id), op: "update", base: entry.base, data: entry.data });
      }
      for (const removed of items.remove) await mutate(user, { ...itemTarget(removed), op: "delete" });
      await reminders?.run();
      for (const added of labels.add) {
        await mutate(user, { ...labelTarget(added.id), op: "create", data: { item_id: id, label_id: added.label_id } });
      }
      for (const removed of labels.remove) await mutate(user, { ...labelTarget(removed), op: "delete" });
      return written;
    },
    // A repeat would make a second note.
    retry: Boolean(row),
    success: quiet ? () => null : i18n.t(row ? "todo.done.edit" : "todo.done.created", values),
    undo: () => {
      if (quiet) {
        quiet.collect(undoSteps());
        return null;
      }
      return undoSteps();
    },
  });
  return result.ok;

  function undoSteps(): UndoStep {
    const steps: UndoStep[] = [
      ...(row
        ? fields
          ? [newStep("note.update", label, { user, id, before: base, after: data })]
          : []
        : [newStep("note.create", label, { user, id })]),
      ...items.create.map((entry) => newStep("checklist.create", label, { user, id: entry.id })),
      ...items.update.map((entry) =>
        newStep("checklist.update", label, { user, id: entry.id, before: entry.base, after: entry.data }),
      ),
      ...items.remove.map((removed) => newStep("checklist.delete", label, { user, id: removed })),
      ...(reminders?.steps ?? []),
      ...labels.add.map((added) => newStep("itemLabel.create", label, { user, id: added.id })),
      ...labels.remove.map((removed) => newStep("itemLabel.delete", label, { user, id: removed })),
    ];
    return steps.length === 1 && steps[0] ? steps[0] : batchStep(label, steps);
  }
}

// +++===+++ 2026-12-17 — Hasan Alizada — HAAL-267 (D-161). Folding the "Checked (N)" group of a stored note is written at once and quietly: no
// notification, no undo step, no record in the note's history (the server leaves the field out of the audit log), and
// the last write wins (the server takes no base for it), offline too through the outbox.
export async function foldChecked(user: string, row: Row, folded: boolean): Promise<void> {
  try {
    await mutate(user, {
      ...target(String(row.id)),
      op: "update",
      base: { checked_folded: row.checked_folded === true },
      data: { checked_folded: folded },
    });
  } catch (error) {
    log.warn("note_fold_failed", { error: describeError(error) });
  }
}

/** A checkbox on a card: one item checked or unchecked. */
export async function toggleItem(user: string, item: Row, note: Row): Promise<boolean> {
  const id = String(item.id);
  const checked = item.checked !== true;
  const values = { item: text(item.text), title: noteName(note) };
  const label = { key: "undo.labels.checklistToggled", values };
  const result = await runWrite({
    name: checked ? "checklist_check" : "checklist_uncheck",
    run: () =>
      mutate(user, {
        ...itemTarget(id),
        op: "update",
        ...(typeof item.version === "number" ? { base_version: item.version } : {}),
        base: { checked: !checked },
        data: { checked },
      }),
    success: i18n.t(checked ? "todo.done.checked" : "todo.done.unchecked", values),
    undo: () => newStep("checklist.update", label, { user, id, before: { checked: !checked }, after: { checked } }),
  });
  return result.ok;
}
