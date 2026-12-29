// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-276 (D-166, maintainer decision, 2026-12-29). What the History of a note, a
// card or an event can bring back: a checklist item, a label, a person, a link, an image or a comment taken off it that
// is still missing — not one that came back since, by itself or as another row that says the same (a label put on
// again, an item typed anew or kept as a line of the text). Items removed together form a group, brought back at once.
import { textAsList } from "./checklist";

type Row = Record<string, unknown>;

export const RESTORABLE = ["checklist_item", "item_label", "card_assignee", "link", "attachment", "comment"] as const;
export type RestorableType = (typeof RESTORABLE)[number];

/** Removals at most this far apart were one action: each change is stored by itself, a moment after the other. */
const TOGETHER_MS = 10_000;

export interface OnDevice {
  rows: Readonly<Record<RestorableType, readonly Row[]>>;
  /** Labels and items that exist (not deleted), and the board's members (null: the item is on no board). */
  labels: ReadonlySet<string>;
  items: ReadonlySet<string>;
  members: ReadonlySet<string> | null;
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

export function isRestorable(type: string): type is RestorableType {
  return (RESTORABLE as readonly string[]).includes(type);
}

/** The rows of `type` taken off `item` and still missing on it. */
export function missingRows(type: RestorableType, item: Row, device: OnDevice): Row[] {
  const id = text(item.id);
  const other = (row: Row) => (row.from_item_id === id ? text(row.to_item_id) : text(row.from_item_id));
  const own = device.rows[type].filter((row) =>
    type === "link" ? row.from_item_id === id || row.to_item_id === id : row.item_id === id,
  );
  // What a row stands for: a live one that says the same means nothing is missing.
  const says = (row: Row): string => {
    if (type === "checklist_item") return text(row.text).trim();
    if (type === "item_label") return text(row.label_id);
    if (type === "card_assignee") return text(row.user_id);
    if (type === "link") return other(row);
    return text(row.id);
  };
  const present = new Set(own.filter((row) => !row.deleted_at).map(says));
  if (type === "checklist_item") for (const line of textAsList(text(item.body)).items) present.add(line.text);
  return own.filter((row) => {
    if (!row.deleted_at || present.has(says(row))) return false;
    if (type === "item_label") return device.labels.has(says(row));
    if (type === "card_assignee") return device.members?.has(says(row)) ?? false;
    if (type === "link") return device.items.has(says(row));
    return true;
  });
}

/** The missing checklist items removed together with `id` (itself included), each text once. */
export function removedTogether(id: string, missing: readonly Row[]): Row[] {
  const sorted = [...missing].sort((a, b) => text(a.deleted_at).localeCompare(text(b.deleted_at)));
  let group: Row[] = [];
  let last = Number.NaN;
  for (const row of sorted) {
    const at = Date.parse(text(row.deleted_at));
    if (!(at - last <= TOGETHER_MS)) {
      if (group.some((candidate) => candidate.id === id)) break;
      group = [];
    }
    group.push(row);
    last = at;
  }
  if (!group.some((candidate) => candidate.id === id)) return [];
  const texts = new Set<string>();
  return group.filter((row) => {
    const name = text(row.text).trim();
    if (texts.has(name)) return false;
    texts.add(name);
    return true;
  });
}
