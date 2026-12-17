// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-100. The note editor (FR-TODO-01, D-87): a dialog on larger screens, full
// screen on phones; title, Markdown text, colour, priority and — once the note exists — its attachments. Save (or
// Ctrl+Enter) writes through the local store (offline too); a note needs a title or some text. Like the event editor
// it keeps a draft while typing and asks before unsaved changes are lost. A new note goes on top of all notes.
// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-101. The checklist (D-88): Add checklist / Remove checklist, the items
// below the text (ChecklistEditor); Save writes the note and its item changes as one undo step. "New list" opens the
// editor with a checklist ready.
// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-105. The note's reminders (NoteReminders, D-89), saved with the note.
// +++===+++ 2026-11-07 — Hasan Alizada — HAAL-145 (UAT finding F7). Sharing (FR-ACC-10, D-30): the owner shares the note
// ("Share…", the shared dialog of calendars and boards); a note shared with the user says by whom and with which right,
// can be left, and with "can view" its content is read-only (the user's own reminders stay theirs to set).
// +++===+++ 2026-11-17 22:40 +04 — Hasan Alizada — HAAL-102. The user's personal labels (D-109): chosen like a card's
// labels and written with Save, on any note the user reads — a view share too, since nobody else sees them.
// +++===+++ 2026-11-25 17:09 +04 — Hasan Alizada — HAAL-122 (D-125). "Convert to…" next to Share for the owner, once
// the note is on the server and its changes are saved (the conversion takes the note as the server has it).
// +++===+++ 2026-11-23 22:10 +04 — Hasan Alizada — HAAL-104. The due date (D-121), as a card's: a date and an optional
// time (none without the date; clearing the date clears it), "Overdue" / "Due soon" beside them, read only on a view
// share.
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeftRight, ListChecks, ListX, LogOut, Users } from "lucide-react";
import { type SubmitEvent, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useServerReachable } from "@/components/shell/useConnectionState";

import type { Color, Priority } from "@/api/generated/types.gen";
import { useSettings } from "@/api/settings";
import { sharesQuery } from "@/api/sharing";
import { Attachments } from "@/components/attachments/Attachments";
import { ConvertDialog } from "@/components/convert/ConvertDialogLazy";
import { ItemActivity } from "@/components/history/ItemActivity";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { ShareDialog } from "@/components/sharing/ShareDialog";
import { useShareActions } from "@/components/sharing/useShareActions";
import { Button } from "@/components/ui/button";
import { ColorPicker } from "@/components/ui/color-picker";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { DraftNotice } from "@/components/ui/draft-notice";
import { Field, Input } from "@/components/ui/input";
import { PrioritySelect } from "@/components/ui/priority";
import { UnsavedChangesDialog } from "@/components/ui/unsaved-changes-dialog";
import {
  type ChecklistEntry,
  checklistChanges,
  checklistOf,
  comparableEntries,
  entriesOf,
  uncheckedIndex,
} from "@/lib/checklist";
import { dueState } from "@/lib/cards";
import { useDisplayTimeZone } from "@/lib/datetime";
import { remindersOf, specsFromText, specsText } from "@/lib/reminders";
import { NOTE_LABELS_MAX, type NoteAccess, personalLabels, text } from "@/lib/notes";
import { DEFAULT_COLOR } from "@/lib/palette";
import { topPosition } from "@/lib/position";
import { useDraft } from "@/lib/useDraft";
import { useNow } from "@/lib/useNow";
import { saveHint, useUnsavedGuard } from "@/lib/useUnsavedGuard";
import { uuidv7 } from "@/lib/uuid";
import { localKeys, localRows } from "@/sync";

import { reminderChanges } from "@/components/calendar/reminderWrites";
import { CardLabels } from "@/components/kanban/CardLabels";
import { DueBadge } from "@/components/kanban/CardTile";
import { labelChanges } from "@/components/kanban/labelWrites";
import { ItemLinks } from "@/components/links/ItemLinks";

import { ChecklistEditor } from "./ChecklistEditor";
import { NoteReminders } from "./NoteReminders";
import { foldChecked, saveNote, toggleItem } from "./noteWrites";

type Row = Record<string, unknown>;

export const NOTE_TITLE_MAX = 200;

interface NoteForm {
  [field: string]: string;
  title: string;
  body: string;
  color: string;
  priority: string;
  /** "true" when the note has a checklist. */
  is_checklist: string;
  /** The checklist as JSON (ChecklistEntry[]: unchecked in order, then checked). */
  checklist: string;
  /** The user's reminders of the note as canonical text (specsText). */
  reminders: string;
  /** The ids of the user's labels on the note as JSON (sorted). */
  labels: string;
  /** "YYYY-MM-DD" or "". */
  due_date: string;
  /** "HH:MM" or "" (only with a date). */
  due_time: string;
}

// A stable empty list while the items load.
const NO_ROWS: Row[] = [];

interface NoteEditorProps {
  user: string;
  /** The note to edit, or null for a new one. */
  note: Row | null;
  /** Positions of all notes (a new note goes before them). */
  positions: readonly string[];
  /** A new note starts with a checklist ("New list"). */
  asList?: boolean;
  /** The user's right on the note (owner for a new one). */
  access?: NoteAccess;
  /** HAAL-123: a new note's title (from the command palette). */
  title?: string;
  /** HAAL-241: a new note's body (what was shared to the app). */
  body?: string;
  onClose: () => void;
}

export function NoteEditor({
  user,
  note,
  positions,
  asList = false,
  access = "owner",
  title: newTitle = "",
  body: newBody = "",
  onClose,
}: NoteEditorProps) {
  const { t } = useTranslation();
  const reachable = useServerReachable();
  const settings = useSettings();
  const timeZone = useDisplayTimeZone();
  const now = useNow();
  const navigate = useNavigate();
  const [converting, setConverting] = useState(false);
  const [newId] = useState(uuidv7);
  const [firstItem] = useState(uuidv7);
  const id = note ? String(note.id) : newId;
  const { data: itemRows = NO_ROWS } = useQuery({
    queryKey: [...localKeys.table("checklist_item"), user],
    queryFn: () => localRows(user, "checklist_item"),
    enabled: Boolean(user) && note !== null,
  });
  const { data: reminderRows = NO_ROWS } = useQuery({
    queryKey: [...localKeys.table("reminder"), user],
    queryFn: () => localRows(user, "reminder"),
    enabled: Boolean(user) && note !== null,
  });
  // +++===+++ 2026-10-31 — Hasan Alizada — HAAL-141. Whether the server has the note (version > 0), from the local rows,
  // which follow the sync: a note made on this device and not sent yet has no attachments there (asking got 404).
  const { data: noteRows = NO_ROWS } = useQuery({
    queryKey: [...localKeys.table("item"), user],
    queryFn: () => localRows(user, "item"),
    enabled: Boolean(user) && note !== null,
  });
  const { data: labelRows = NO_ROWS } = useQuery({
    queryKey: [...localKeys.table("label"), user],
    queryFn: () => localRows(user, "label"),
    enabled: Boolean(user),
  });
  const { data: itemLabelRows = NO_ROWS } = useQuery({
    queryKey: [...localKeys.table("item_label"), user],
    queryFn: () => localRows(user, "item_label"),
    enabled: Boolean(user),
  });
  const labels = useMemo(() => personalLabels(labelRows, user), [labelRows, user]);
  const ownLabels = useMemo(() => new Set(labels.map((label) => String(label.id))), [labels]);
  const onNote = useMemo(
    () =>
      itemLabelRows
        .filter((row) => row.item_id === id && !row.deleted_at && ownLabels.has(String(row.label_id)))
        .map((row) => String(row.label_id))
        .sort(),
    [itemLabelRows, id, ownLabels],
  );
  const storedNote = note ? noteRows.find((row) => row.id === id) : undefined;
  const storedVersion = storedNote?.version;
  const onServer = typeof storedVersion === "number" && storedVersion > 0;
  const existingReminders = useMemo(() => remindersOf(reminderRows, id), [reminderRows, id]);
  const stored = useMemo(() => {
    const groups = checklistOf(itemRows, id);
    return [...groups.unchecked, ...groups.checked];
  }, [itemRows, id]);
  const baseline = useMemo<NoteForm>(
    () => ({
      title: note ? text(note.title) : newTitle,
      body: note ? text(note.body) : newBody,
      color: text(note?.color) || settings.default_color || DEFAULT_COLOR,
      priority: text(note?.priority) || "medium",
      is_checklist: String(note ? note.is_checklist === true : asList),
      checklist: JSON.stringify(
        note
          ? entriesOf({
              unchecked: stored.filter((row) => row.checked !== true),
              checked: stored.filter((row) => row.checked === true),
            })
          : asList
            ? [{ id: firstItem, text: "", checked: false }]
            : [],
      ),
      reminders: specsText(existingReminders.map((reminder) => reminder.spec)),
      labels: JSON.stringify(onNote),
      due_date: text(note?.due_date),
      due_time: text(note?.due_time),
    }),
    [note, newTitle, newBody, settings.default_color, asList, stored, firstItem, existingReminders, onNote],
  );
  const positionOf = (itemId: string) => {
    const row = stored.find((candidate) => candidate.id === itemId);
    return row ? text(row.position) : null;
  };
  // HAAL-254: forms are compared with the checked items in their stored order (comparableEntries).
  const comparable = (values: NoteForm) =>
    JSON.stringify({
      ...values,
      checklist: JSON.stringify(comparableEntries(JSON.parse(values.checklist) as ChecklistEntry[], positionOf)),
    });
  const [form, setForm] = useState<NoteForm>(baseline);
  // The items arrive from the local database after opening: an untouched form follows them.
  const [seen, setSeen] = useState(baseline);
  if (seen !== baseline) {
    if (comparable(form) === comparable(seen)) setForm(baseline);
    else {
      // +++===+++ 2026-12-13 11:30 +04 — Hasan Alizada — HAAL-254. A form with other changes still follows the ticks
      // written meanwhile (its own undone from the notification, another device's): an item ticked or unticked in the
      // store and not by the user here takes the stored state.
      const ticks = storedTicks(form, seen, baseline, positionOf);
      if (ticks) setForm({ ...form, checklist: ticks });
    }
    setSeen(baseline);
  }
  const entries = JSON.parse(form.checklist) as ChecklistEntry[];
  const hasList = form.is_checklist === "true";
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const dirty = comparable(form) !== comparable(baseline);
  const readOnly = access === "view";
  const [sharing, setSharing] = useState(false);
  const shareActions = useShareActions();
  const received = useQuery({
    ...sharesQuery({ direction: "received", containerKind: "note", containerId: id }),
    enabled: note !== null && access !== "owner",
  });
  const share = received.data?.[0];
  const empty =
    form.title.trim() === "" &&
    form.body.trim() === "" &&
    !(hasList && entries.some((entry) => entry.text.trim() !== ""));
  // HAAL-254: a form that differs only in the order of written ticks keeps no draft.
  const draft = useDraft({ scope: note ? `note:${id}` : "note:new", values: form, baseline: dirty ? baseline : form });
  const guard = useUnsavedGuard({
    dirty,
    hasDraft: true,
    inDialog: true,
    scope: formRef,
    onLeave: () => draft.flush(),
    onDiscard: async () => {
      await draft.discard();
    },
    onSave: () => {
      if (!busy) formRef.current?.requestSubmit();
    },
  });

  const dueNow = dueState({ due_date: form.due_date, due_time: form.due_time }, timeZone, now);

  const set = (patch: Partial<NoteForm>) => {
    setForm((current) => ({ ...current, ...patch }) as NoteForm);
  };

  function close() {
    guard.requestClose(onClose);
  }

  // +++===+++ 2026-12-13 11:30 +04 — Hasan Alizada — HAAL-254 (maintainer decision, 2026-12-13: only the ticks, only
  // in To-Do). A tick of a stored item is written at once, as on the card (its notification and undo); the form keeps
  // it too, so a later Save writes nothing more for it. A new note's or a new item's tick waits for Save.
  function checkNow(itemId: string, checked: boolean) {
    if (!note || readOnly) return;
    const row = stored.find((candidate) => candidate.id === itemId);
    if (!row || (row.checked === true) === checked) return;
    void toggleItem(user, row, note);
  }

  // +++===+++ 2026-12-17 — Hasan Alizada — HAAL-267 (D-161). The folded "Checked (N)" group: a stored note keeps it at once (quietly, also for a
  // tick-only open), a new one takes it along when it is created; a note only viewed folds for this window.
  const [foldedHere, setFoldedHere] = useState<boolean | null>(null);
  const folded = foldedHere ?? (storedNote ?? note)?.checked_folded === true;
  function fold(next: boolean) {
    setFoldedHere(next);
    const row = storedNote ?? note;
    if (row && !readOnly) void foldChecked(user, row, next);
  }

  async function save(): Promise<boolean> {
    const fields = { title: form.title.trim(), body: form.body, color: form.color, priority: form.priority };
    const items = checklistChanges(id, stored, hasList ? entries : []);
    const label = {
      key: note ? "undo.labels.noteChanged" : "undo.labels.noteCreated",
      values: { title: fields.title },
    };
    const reminders = reminderChanges(user, id, existingReminders, specsFromText(form.reminders), label);
    const labelWrites = labelChanges(id, itemLabelRows, JSON.parse(form.labels) as string[], ownLabels);
    const due = { due_date: form.due_date || null, due_time: (form.due_date && form.due_time) || null };
    if (!note) {
      const data = {
        ...fields,
        ...due,
        is_checklist: hasList,
        checked_folded: hasList && folded,
        pinned: false,
        position: topPosition(positions),
      };
      return saveNote(user, id, null, data, items, reminders, labelWrites);
    }
    const changed: Record<string, unknown> = Object.fromEntries([
      ...Object.entries(fields).filter(([name, value]) => text(note[name]) !== value),
      ...Object.entries(due).filter(([name, value]) => (text(note[name]) || null) !== value),
    ]);
    if ((note.is_checklist === true) !== hasList) changed.is_checklist = hasList;
    return saveNote(user, id, note, changed, items, reminders, labelWrites);
  }

  async function onSubmit(submitted: SubmitEvent<HTMLFormElement>) {
    submitted.preventDefault();
    if (busy || empty) return;
    setBusy(true);
    await draft.flush();
    const ok = await save();
    setBusy(false);
    if (ok) {
      await draft.commit();
      onClose();
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        title={t(note ? "todo.editor.editTitle" : "todo.editor.newTitle")}
        closeLabel={t("common.close")}
        className="max-md:top-0 max-md:max-h-dvh max-md:rounded-none md:max-w-2xl"
      >
        <DraftNotice
          draft={draft.pending}
          onRestore={() => {
            const restored = draft.restore();
            // A draft kept before a field was added lacks it: the field keeps the note's value.
            if (restored) setForm({ ...baseline, ...restored });
          }}
          onDiscard={() => void draft.discard()}
        />
        <form ref={formRef} onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-4">
          {access === "owner" ? null : (
            <p role="status" className="flex items-center gap-1.5 text-[13px] text-muted">
              <Users className="size-4 shrink-0" aria-hidden />
              {share
                ? t(access === "edit" ? "todo.editor.sharedEdit" : "todo.editor.sharedView", { name: share.owner_name })
                : t(access === "edit" ? "todo.card.sharedEdit" : "todo.card.sharedView")}
            </p>
          )}
          <fieldset disabled={readOnly} className="contents">
            <Field id="note-title" label={t("todo.editor.title")}>
              {(aria) => (
                <Input
                  {...aria}
                  value={form.title}
                  maxLength={NOTE_TITLE_MAX}
                  autoFocus
                  onChange={(e) => {
                    set({ title: e.target.value });
                  }}
                />
              )}
            </Field>
            {/* +++===+++ 2026-12-13 11:30 +04 — Hasan Alizada — HAAL-253 (maintainer decision, 2026-12-13: as in Google
            Keep). The checklist comes before the text. */}
            {hasList ? (
              <ChecklistEditor
                entries={entries}
                positionOf={positionOf}
                onChange={(next) => {
                  set({ checklist: JSON.stringify(next) });
                }}
                onCheck={checkNow}
                folded={folded}
                onFold={fold}
              />
            ) : null}
            {/* +++===+++ 2026-12-16 — Hasan Alizada — HAAL-260 (maintainer decision, 2026-12-16). Add / Remove checklist
            always stands before the text: right under the items, or where they would be. */}
            <Button
              className="w-fit"
              onClick={() => {
                set(
                  hasList
                    ? { is_checklist: "false", checklist: "[]" }
                    : { is_checklist: "true", checklist: JSON.stringify([{ id: uuidv7(), text: "", checked: false }]) },
                );
              }}
            >
              {hasList ? <ListX aria-hidden /> : <ListChecks aria-hidden />}
              {t(hasList ? "todo.checklist.removeList" : "todo.checklist.addList")}
            </Button>
            <MarkdownEditor
              id="note-body"
              label={t("todo.editor.body")}
              value={form.body}
              rows={hasList ? 3 : 8}
              onChange={(body) => {
                set({ body });
              }}
            />
          </fieldset>
          <NoteReminders
            value={specsFromText(form.reminders)}
            onChange={(next) => {
              set({ reminders: specsText(next) });
            }}
          />
          <CardLabels
            user={user}
            boardId={null}
            scope="notes"
            max={NOTE_LABELS_MAX}
            labels={labels}
            itemLabels={itemLabelRows}
            chosen={JSON.parse(form.labels) as string[]}
            onChange={(next) => {
              set({ labels: JSON.stringify([...next].sort()) });
            }}
            canWrite
          />
          <fieldset disabled={readOnly} className="contents">
            <div className="flex flex-wrap items-end gap-2">
              <Field id="note-due-date" label={t("kanban.cards.dueDate")}>
                {(aria) => (
                  <Input
                    {...aria}
                    type="date"
                    value={form.due_date}
                    onChange={(e) => {
                      set({ due_date: e.target.value, ...(e.target.value ? {} : { due_time: "" }) });
                    }}
                  />
                )}
              </Field>
              <Field id="note-due-time" label={t("kanban.cards.dueTime")}>
                {(aria) => (
                  <Input
                    {...aria}
                    type="time"
                    value={form.due_time}
                    disabled={!form.due_date}
                    onChange={(e) => {
                      set({ due_time: e.target.value });
                    }}
                  />
                )}
              </Field>
              {form.due_date && !readOnly ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    set({ due_date: "", due_time: "" });
                  }}
                >
                  {t("kanban.cards.clearDue")}
                </Button>
              ) : null}
              {dueNow ? (
                <span className="self-center text-xs" role="status">
                  <DueBadge state={dueNow} />
                </span>
              ) : null}
            </div>
            <ColorPicker
              name="note-color"
              legend={t("todo.editor.color")}
              value={form.color as Color}
              onChange={(color) => {
                set({ color });
              }}
            />
            {/* The priority picker brings its own legend. */}
            <PrioritySelect
              name="note-priority"
              value={form.priority as Priority}
              onChange={(priority) => {
                set({ priority });
              }}
            />
          </fieldset>
          {note && onServer ? (
            <Attachments itemId={id} editable={!readOnly} pasteTarget={formRef} />
          ) : note ? (
            <p className="text-xs text-muted">{t("todo.editor.attachmentsSyncing")}</p>
          ) : (
            <p className="text-xs text-muted">{t("todo.editor.attachmentsLater")}</p>
          )}
          {/* +++===+++ 2026-10-30 — Hasan Alizada — HAAL-120. The note's links (D-98), once it exists. */}
          {note ? (
            <ItemLinks
              user={user}
              item={note}
              canWrite={!readOnly}
              onLeave={() => {
                void draft.flush();
                onClose();
              }}
            />
          ) : null}
          {/* +++===+++ 2026-11-25 09:48 +04 — Hasan Alizada — HAAL-114 (D-123). The note's history, closed until asked for. */}
          {storedNote ? <ItemActivity user={user} item={storedNote} collapsed /> : null}
          {empty ? <p className="text-xs text-muted">{t("todo.editor.empty")}</p> : null}
          <DialogFooter>
            {note && access === "owner" ? (
              <Button
                className="sm:mr-auto"
                // Sharing needs the note on the server (a note made here may still be waiting to sync).
                disabled={!onServer}
                title={onServer ? undefined : t("todo.editor.shareSyncing")}
                onClick={() => {
                  setSharing(true);
                }}
              >
                <Users aria-hidden />
                {t("todo.editor.share")}
              </Button>
            ) : null}
            {note && storedNote && access === "owner" ? (
              <Button
                disabled={!reachable || !onServer || dirty}
                title={!onServer ? t("todo.editor.shareSyncing") : dirty ? t("convert.saveFirst") : undefined}
                onClick={() => {
                  setConverting(true);
                }}
              >
                <ArrowLeftRight aria-hidden />
                {t(reachable ? "convert.open" : "convert.needsConnection")}
              </Button>
            ) : null}
            {note && access !== "owner" ? (
              <Button
                className="sm:mr-auto"
                disabled={!share}
                onClick={() => {
                  if (!share) return;
                  void shareActions.revoke(share, "grantee").then((result) => {
                    if (result.ok) onClose();
                  });
                }}
              >
                <LogOut aria-hidden />
                {t("todo.editor.leave")}
              </Button>
            ) : null}
            <Button onClick={close}>{t("common.cancel")}</Button>
            <Button type="submit" variant="primary" disabled={busy || empty} {...saveHint}>
              {t("todo.editor.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
      <UnsavedChangesDialog prompt={guard.prompt} />
      {converting && storedNote ? (
        <ConvertDialog
          user={user}
          row={storedNote}
          onClose={() => {
            setConverting(false);
          }}
          onDone={(target) => {
            setConverting(false);
            void draft.discard();
            onClose();
            void navigate(target);
          }}
        />
      ) : null}
      {sharing && note ? (
        <ShareDialog
          open
          onClose={() => {
            setSharing(false);
          }}
          containerKind="note"
          containerId={id}
          containerName={text(note.title) || t("todo.untitled")}
        />
      ) : null}
    </Dialog>
  );
}

/** The checklist with the ticks written to the store meanwhile and not changed in the form, or null for none. */
function storedTicks(
  form: NoteForm,
  seen: NoteForm,
  baseline: NoteForm,
  positionOf: (id: string) => string | null,
): string | null {
  const before = new Map((JSON.parse(seen.checklist) as ChecklistEntry[]).map((entry) => [entry.id, entry.checked]));
  const after = new Map((JSON.parse(baseline.checklist) as ChecklistEntry[]).map((entry) => [entry.id, entry.checked]));
  let list = JSON.parse(form.checklist) as ChecklistEntry[];
  let changed = false;
  for (const entry of [...list]) {
    const was = before.get(entry.id);
    const now = after.get(entry.id);
    if (was === undefined || now === undefined || was === now || entry.checked !== was) continue;
    changed = true;
    const others = list.filter((candidate) => candidate.id !== entry.id);
    if (now) list = [...others, { ...entry, checked: true }];
    else {
      const rest = others.filter((candidate) => !candidate.checked);
      const index = uncheckedIndex(rest, positionOf(entry.id), positionOf);
      list = [
        ...rest.slice(0, index),
        { ...entry, checked: false },
        ...rest.slice(index),
        ...others.filter((candidate) => candidate.checked),
      ];
    }
  }
  return changed ? JSON.stringify(list) : null;
}
