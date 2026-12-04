// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-094. Changes of the user's calendars (FR-CAL-32, D-82) from the calendar
// sidebar: create, rename and colour, make default, archive / unarchive and delete go through the local store and
// outbox (offline too) with a notification and an undo step; hiding is the user setting `hidden_calendars` (since
// HAAL-230 in api/settingChoice, kept on this device without a connection).
// Archiving sends this device's time — the server keeps its own; undoing an unarchive sends the time again.
import { runWrite } from "@/api/write";
import i18n from "@/i18n";
import { registerUndo, newStep } from "@/lib/undo";
import { uuidv7 } from "@/lib/uuid";
import { mutate } from "@/sync";
import { localDb } from "@/sync/db";

type Row = Record<string, unknown>;

interface CalendarRef {
  user: string;
  id: string;
}

interface CalendarEdit extends CalendarRef {
  before: Row;
  after: Row;
}

const target = (id: string) => ({ entity_type: "calendar" as const, entity_id: id });

registerUndo<CalendarRef>("calendar.create", {
  undo: ({ user, id }) => ({ run: () => mutate(user, { ...target(id), op: "delete" }) }),
  redo: ({ user, id }) => ({ run: () => mutate(user, { ...target(id), op: "restore" }) }),
});

registerUndo<CalendarRef>("calendar.delete", {
  undo: ({ user, id }) => ({ run: () => mutate(user, { ...target(id), op: "restore" }) }),
  redo: ({ user, id }) => ({ run: () => mutate(user, { ...target(id), op: "delete" }) }),
});

// The archive time is sent anew each time ("now"), never an old one.
const fresh = (values: Row): Row =>
  values.archived_at ? { ...values, archived_at: new Date().toISOString() } : values;

registerUndo<CalendarEdit>("calendar.update", {
  undo: ({ user, id, before, after }) => ({
    run: () => mutate(user, { ...target(id), op: "update", base: after, data: fresh(before) }),
  }),
  redo: ({ user, id, before, after }) => ({
    run: () => mutate(user, { ...target(id), op: "update", base: before, data: fresh(after) }),
  }),
});

// The default moves from one calendar to another (only "true" is ever sent): undo makes `from` the default again.
interface DefaultMove {
  user: string;
  from: string;
  to: string;
}

async function makeDefault(user: string, id: string, previous: string | null) {
  // The server takes the default from the previous calendar itself; this device shows it at once (before the change,
  // whose local write refreshes what is shown).
  if (previous) await (await localDb(user)).calendars.update(previous, { is_default: false });
  return mutate(user, { ...target(id), op: "update", base: { is_default: false }, data: { is_default: true } });
}

registerUndo<DefaultMove>("calendar.default", {
  undo: ({ user, from, to }) => ({ run: () => makeDefault(user, from, to) }),
  redo: ({ user, from, to }) => ({ run: () => makeDefault(user, to, from) }),
});

const nameOf = (row: Row) => String(row.name);

export async function createCalendar(user: string, name: string, color: string): Promise<boolean> {
  const id = uuidv7();
  const values = { name };
  const result = await runWrite({
    name: "calendar_create",
    run: () => mutate(user, { ...target(id), op: "create", data: { name, color } }),
    success: i18n.t("calendars.created", values),
    undo: () => newStep("calendar.create", { key: "undo.labels.calendarCreated", values }, { user, id }),
  });
  return result.ok;
}

export type CalendarChange = "edit" | "archive" | "unarchive";

/** Makes `row` the default calendar instead of `previous` (its id). */
export async function setDefaultCalendar(user: string, row: Row, previous: string | null): Promise<boolean> {
  const id = String(row.id);
  const values = { name: nameOf(row) };
  const result = await runWrite({
    name: "calendar_default",
    run: () => makeDefault(user, id, previous),
    success: i18n.t("calendars.done.default", values),
    undo: () =>
      previous
        ? newStep("calendar.default", { key: "undo.labels.calendarDefault", values }, { user, from: previous, to: id })
        : null,
  });
  return result.ok;
}

/** An update of the calendar's own fields; `data` holds the new values. */
export async function updateCalendar(user: string, row: Row, change: CalendarChange, data: Row): Promise<boolean> {
  const id = String(row.id);
  const base = Object.fromEntries(Object.keys(data).map((name) => [name, row[name] ?? null]));
  const values = { name: nameOf(row) };
  const label = { key: "undo.labels.calendarChanged", values };
  const result = await runWrite({
    name: `calendar_${change}`,
    run: () =>
      mutate(user, {
        ...target(id),
        op: "update",
        ...(typeof row.version === "number" ? { base_version: row.version } : {}),
        base,
        data,
      }),
    success: i18n.t(`calendars.done.${change}`, values),
    undo: () => newStep("calendar.update", label, { user, id, before: base, after: data }),
  });
  return result.ok;
}

export async function deleteCalendar(user: string, row: Row): Promise<boolean> {
  const id = String(row.id);
  const values = { name: nameOf(row) };
  const result = await runWrite({
    name: "calendar_delete",
    run: () =>
      mutate(user, {
        ...target(id),
        op: "delete",
        ...(typeof row.version === "number" ? { base_version: row.version } : {}),
      }),
    success: i18n.t("calendars.done.delete", values),
    undo: () => newStep("calendar.delete", { key: "undo.labels.calendarDeleted", values }, { user, id }),
  });
  return result.ok;
}

// +++===+++ 2026-12-04 21:30 +04 — Hasan Alizada — HAAL-230. Showing or hiding a calendar or a layer (HAAL-174 F16,
// HAAL-121) moved to api/settingChoice with the other view switches: kept on this device without a connection.
export { setHidden, setLayerHidden } from "@/api/settingChoice";
