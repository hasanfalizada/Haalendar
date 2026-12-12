// +++===+++ 2026-12-04 23:30 +04 — Hasan Alizada — HAAL-231. The trash without a connection (FR-OFF-01; the
// maintainer's choice: from this device). Deleted rows stay in the local database with `deleted_at` (a pull sends them
// as they are), so the list is built here the way the server builds it (trash/service.py): newest first, one entry per
// delete batch — a row deleted together with its container (an event with its calendar, a column or card with its
// board, a card with its column, an attachment with its item) is counted inside the container's entry — filtered by
// module and by the words of the title. Restoring goes through the outbox (sync op "restore", which brings back the
// whole batch on the server); attachments cannot be restored that way and wait for the connection. Who deleted a row is
// known here only for the user's own deletions.
import type { TrashEntry } from "@/api/generated/types.gen";

import { localDb, type Row } from "./db";

export type TrashType = TrashEntry["type"];

interface Deleted {
  type: TrashType;
  row: Row;
  /** The container rows whose deletion in the same batch puts this row inside their entry. */
  parents: (Row | undefined)[];
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const batchOf = (row: Row): string => str(row.delete_batch_id) || `device:${str(row.id)}`;
const sameBatch = (row: Row, parent: Row | undefined): boolean =>
  Boolean(parent?.deleted_at) && Boolean(row.delete_batch_id) && parent?.delete_batch_id === row.delete_batch_id;

function titleOf(type: TrashType, row: Row): string {
  if (type === "calendar" || type === "board" || type === "column") return str(row.name);
  if (type === "attachment") return str(row.file_name);
  return str(row.title);
}

/** The rows in the trash of this device, newest deletion first, as the entries of the trash page. */
export async function deviceTrash(
  user: string,
  me: { id: string; display_name?: string | null },
  module: TrashType | "",
  q: string,
): Promise<TrashEntry[]> {
  const db = await localDb(user);
  const deleted = <T extends Row>(rows: T[]) => rows.filter((row) => Boolean(row.deleted_at));
  const [calendars, boards, columns, items, attachments] = await Promise.all([
    db.calendars.toArray(),
    db.boards.toArray(),
    db.boardColumns.toArray(),
    db.items.toArray(),
    db.attachments.toArray(),
  ]);
  const byId = (rows: Row[]) => new Map(rows.map((row) => [str(row.id), row]));
  const calendarById = byId(calendars);
  const boardById = byId(boards);
  const columnById = byId(columns);
  const itemById = byId(items);

  const all: Deleted[] = [
    ...deleted(calendars).map((row) => ({ type: "calendar" as const, row, parents: [] })),
    ...deleted(boards).map((row) => ({ type: "board" as const, row, parents: [] })),
    ...deleted(columns).map((row) => ({
      type: "column" as const,
      row,
      parents: [boardById.get(str(row.board_id))],
    })),
    ...deleted(items)
      .filter((row) => ["event", "note", "card"].includes(str(row.kind)))
      .map((row) => {
        const type = str(row.kind) as "event" | "note" | "card";
        const parents =
          type === "event"
            ? [calendarById.get(str(row.container_id))]
            : type === "card"
              ? [boardById.get(str(row.container_id)), columnById.get(str(row.column_id))]
              : [];
        return { type, row, parents };
      }),
    ...deleted(attachments).map((row) => ({
      type: "attachment" as const,
      row,
      parents: [itemById.get(str(row.item_id))],
    })),
  ];

  // Rows inside another entry of their batch are counted there (by their type), not listed.
  const entryOf = new Map(all.map((entry) => [entry.row, entry]));
  const holder = (entry: Deleted): Deleted | undefined => {
    const parent = entry.parents.find((candidate) => sameBatch(entry.row, candidate));
    return parent ? entryOf.get(parent) : undefined;
  };
  const rootOf = (entry: Deleted): Deleted => {
    let current = entry;
    for (let next = holder(current); next && next !== current; next = holder(current)) current = next;
    return current;
  };
  const roots = all.filter((entry) => !holder(entry));
  const inside = new Map<Deleted, Record<string, number>>();
  for (const entry of all) {
    const root = rootOf(entry);
    if (root === entry) continue;
    const counts = inside.get(root) ?? {};
    counts[entry.type] = (counts[entry.type] ?? 0) + 1;
    inside.set(root, counts);
  }

  const words = q.trim().toLowerCase();
  const containerName = (entry: Deleted): string | null => {
    const parent = entry.parents.find(Boolean);
    return parent ? str(parent.name) || str(parent.title) || null : null;
  };
  return roots
    .filter((entry) => !module || entry.type === module)
    .filter((entry) => !words || titleOf(entry.type, entry.row).toLowerCase().includes(words))
    .map((entry): TrashEntry => {
      const { row } = entry;
      const deletedBy = str(row.updated_by) || null;
      return {
        type: entry.type,
        id: str(row.id),
        title: titleOf(entry.type, row),
        container_name: containerName(entry),
        deleted_at: str(row.deleted_at),
        deleted_by: deletedBy,
        deleted_by_name: deletedBy === me.id ? (me.display_name ?? null) : null,
        delete_batch_id: batchOf(row),
        // A row made on this device before it reached the server may lack them.
        created_at: str(row.created_at) || str(row.deleted_at),
        updated_at: str(row.updated_at) || str(row.deleted_at),
        contents: inside.get(entry) ?? {},
      };
    })
    .sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
}

/** The container of an entry that is itself in the trash of this device (to offer restoring it too), or null. */
export async function deviceParentInTrash(
  user: string,
  entry: { type: string; id: string },
): Promise<{ type: string; id: string; title: string } | null> {
  if (entry.type !== "event" && entry.type !== "card") return null;
  const db = await localDb(user);
  const item = await db.items.get(entry.id);
  if (!item) return null;
  if (entry.type === "event") {
    const calendar = await db.calendars.get(str(item.container_id));
    return calendar?.deleted_at ? { type: "calendar", id: str(calendar.id), title: str(calendar.name) } : null;
  }
  const board = await db.boards.get(str(item.container_id));
  if (board?.deleted_at) return { type: "board", id: str(board.id), title: str(board.name) };
  const column = await db.boardColumns.get(str(item.column_id));
  return column?.deleted_at ? { type: "column", id: str(column.id), title: str(column.name) } : null;
}

/** The sync entity of a trash entry; attachments are restored on the server only. */
export function restoreTarget(type: string): "item" | "calendar" | "board" | "board_column" | null {
  if (type === "event" || type === "note" || type === "card") return "item";
  if (type === "calendar" || type === "board") return type;
  if (type === "column") return "board_column";
  return null;
}
