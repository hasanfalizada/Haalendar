// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-101. Checklists of notes (FR-TODO-02, D-88): the items of a note from the
// local database (unchecked first, the checked ones at the bottom, each group by position), the editor's list as a
// form value and what saving it writes — new items, changed text / check / order, removed (or emptied) items.
// Positions stay where the order allows and only moved or new items get a new key between their neighbours.
import { comparePositions, keyBetween } from "./position";

type Row = Record<string, unknown>;

export const MAX_ITEMS = 200;
export const TEXT_MAX = 500;
/** Unchecked items shown on a card. */
export const CARD_ITEMS = 8;

export interface ChecklistEntry {
  id: string;
  text: string;
  checked: boolean;
}

export interface ChecklistGroups {
  unchecked: Row[];
  checked: Row[];
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

function byPosition(a: Row, b: Row): number {
  return comparePositions(str(a.position), str(b.position)) || comparePositions(str(a.id), str(b.id));
}

export function checklistOf(rows: readonly Row[], noteId: string): ChecklistGroups {
  const live = rows.filter((row) => row.item_id === noteId && !row.deleted_at).sort(byPosition);
  return { unchecked: live.filter((row) => row.checked !== true), checked: live.filter((row) => row.checked === true) };
}

/** Where an item goes back among the unchecked ones when it is unchecked: before the first with a later position. */
export function uncheckedIndex(
  entries: readonly ChecklistEntry[],
  position: string | null,
  positionOf: (id: string) => string | null,
): number {
  const unchecked = entries.filter((entry) => !entry.checked);
  if (position === null) return unchecked.length;
  const index = unchecked.findIndex((entry) => {
    const other = positionOf(entry.id);
    return other !== null && comparePositions(other, position) > 0;
  });
  return index === -1 ? unchecked.length : index;
}

/** The editor's list (unchecked, then checked) of a note's items. */
export function entriesOf(groups: ChecklistGroups): ChecklistEntry[] {
  return [...groups.unchecked, ...groups.checked].map((row) => ({
    id: str(row.id),
    text: str(row.text),
    checked: row.checked === true,
  }));
}

// +++===+++ 2026-12-13 11:30 +04 — Hasan Alizada — HAAL-254. A tick in an open note is written at once, and the
// stored list comes back with the checked items by position, while the editor put the new one last: compared in this
// order, the editor's list and the stored one are the same when only ticks were written.
/** The editor's list for comparing: unchecked as shown, checked by stored position (new ones last, as shown). */
export function comparableEntries(
  entries: readonly ChecklistEntry[],
  positionOf: (id: string) => string | null,
): ChecklistEntry[] {
  const unchecked = entries.filter((entry) => !entry.checked);
  const checked = entries
    .map((entry, index) => ({ entry, index, position: positionOf(entry.id) }))
    .filter(({ entry }) => entry.checked)
    .sort((a, b) => {
      if (a.position === null || b.position === null) {
        return a.position === b.position ? a.index - b.index : a.position === null ? 1 : -1;
      }
      return comparePositions(a.position, b.position) || comparePositions(a.entry.id, b.entry.id);
    })
    .map(({ entry }) => entry);
  return [...unchecked, ...checked];
}

/** Keys in the given order: an existing key is kept while it still fits between its neighbours. */
export function reposition(order: readonly (string | null)[]): string[] {
  const keys: string[] = [];
  let previous = "";
  order.forEach((own, index) => {
    const upper =
      order
        .slice(index + 1)
        .filter((key): key is string => key !== null && comparePositions(key, previous) > 0)
        .sort(comparePositions)[0] ?? null;
    const fits =
      own !== null && comparePositions(own, previous) > 0 && (upper === null || comparePositions(own, upper) < 0);
    const key = fits ? own : keyBetween(previous, upper);
    keys.push(key);
    previous = key;
  });
  return keys;
}

export interface ChecklistChanges {
  create: { id: string; data: Row }[];
  update: { id: string; base: Row; data: Row }[];
  remove: string[];
}

/** What saving the editor's list writes for a note whose stored items are `stored`. */
export function checklistChanges(noteId: string, stored: readonly Row[], entries: readonly ChecklistEntry[]) {
  const before = new Map(stored.map((row) => [str(row.id), row]));
  const kept = entries.map((entry) => ({ ...entry, text: entry.text.trim() })).filter((entry) => entry.text !== "");
  // The order the user sees is kept by the unchecked items' positions; a checked item keeps its own, so unchecking it
  // later puts it back where it was.
  const unchecked = kept.filter((entry) => !entry.checked);
  const checked = kept.filter((entry) => entry.checked);
  const storedKey = (entry: ChecklistEntry) => {
    const row = before.get(entry.id);
    return row ? str(row.position) : null;
  };
  const uncheckedKeys = reposition(unchecked.map(storedKey));
  let last = uncheckedKeys[uncheckedKeys.length - 1] ?? "";
  const checkedKeys = checked.map((entry) => {
    const own = storedKey(entry);
    if (own !== null) return own;
    last = keyBetween(last, null);
    return last;
  });
  const ordered = [...unchecked, ...checked];
  const keys = [...uncheckedKeys, ...checkedKeys];
  const changes: ChecklistChanges = { create: [], update: [], remove: [] };
  ordered.forEach((entry, index) => {
    const position = keys[index] ?? "U";
    const row = before.get(entry.id);
    if (!row) {
      changes.create.push({
        id: entry.id,
        data: { item_id: noteId, text: entry.text, checked: entry.checked, position },
      });
      return;
    }
    const now: Row = { text: entry.text, checked: entry.checked, position };
    const changed = Object.keys(now).filter((name) => now[name] !== (row[name] ?? (name === "checked" ? false : "")));
    if (changed.length > 0) {
      changes.update.push({
        id: entry.id,
        base: Object.fromEntries(changed.map((name) => [name, row[name] ?? null])),
        data: Object.fromEntries(changed.map((name) => [name, now[name]])),
      });
    }
  });
  const left = new Set(ordered.map((entry) => entry.id));
  changes.remove = [...before.keys()].filter((id) => !left.has(id));
  return changes;
}

// +++===+++ 2026-12-05 14:00 +04 — Hasan Alizada — HAAL-236. Pasting several lines into a checklist item makes one item
// per line (maintainer decision, 2026-12-05: as in Trello and Google Keep). Blank lines are skipped; a list marker at
// the start of a line ("- ", "* ", "• ", "1. ", "[ ] ") goes, and "[x]" makes the item checked.
const MARKER = /^\s*(?:[-*+•]\s+)?(?:\d{1,3}[.)]\s+)?(?:\[([ xX])\]\s*)?/;

export interface PastedLine {
  text: string;
  checked: boolean;
}

/** The lines of pasted text as checklist items, or null when it is one line (an ordinary paste). */
export function pastedLines(text: string): PastedLine[] | null {
  const lines = text
    .split(/\r\n|[\n\r\u2028\u2029]/)
    .map((line) => {
      const marker = MARKER.exec(line);
      return {
        text: line
          .slice(marker?.[0].length ?? 0)
          .trim()
          .slice(0, TEXT_MAX),
        checked: marker?.[1] === "x" || marker?.[1] === "X",
      };
    })
    .filter((line) => line.text !== "");
  return lines.length > 1 ? lines : null;
}

// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-275 (D-165, maintainer decision, 2026-12-29: as in Google Keep). Hiding
// the checkboxes loses nothing: the items become task lines of the text ("- [ ] Milk", "- [x] Bread"), before what the
// text already holds, and showing the checkboxes turns such lines back into items with their ticks.
const TASK_LINE = /^[-*] \[([ xX])\] (.*)$/;
const FENCE = /^\s*(?:```|~~~)/;

/** The text of a note whose checklist is hidden: its items as task lines, then `body`. */
export function listAsText(entries: readonly ChecklistEntry[], body: string): string {
  const lines = entries
    .map((entry) => ({ ...entry, text: entry.text.trim() }))
    .filter((entry) => entry.text !== "")
    .map((entry) => `- [${entry.checked ? "x" : " "}] ${entry.text}`);
  if (lines.length === 0) return body;
  return body.trim() === "" ? lines.join("\n") : `${lines.join("\n")}\n\n${body}`;
}

/** The task lines of `body` as items (outside code blocks, up to MAX_ITEMS) and the text that stays. */
export function textAsList(body: string): { items: PastedLine[]; body: string } {
  const items: PastedLine[] = [];
  const rest: string[] = [];
  let code = false;
  for (const line of body.split("\n")) {
    if (FENCE.test(line)) code = !code;
    const task = code ? null : TASK_LINE.exec(line.trimEnd());
    const text = task?.[2]?.trim() ?? "";
    if (text !== "" && text.length <= TEXT_MAX && items.length < MAX_ITEMS) {
      items.push({ text, checked: task?.[1] !== " " });
    } else rest.push(line);
  }
  if (items.length === 0) return { items, body };
  // The blank line that parted the items from the text goes with them.
  if (rest[0] === "") rest.shift();
  return {
    items: [...items.filter((item) => !item.checked), ...items.filter((item) => item.checked)],
    body: rest.join("\n"),
  };
}
