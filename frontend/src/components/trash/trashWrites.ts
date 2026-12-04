// +++===+++ 2026-12-04 23:30 +04 — Hasan Alizada — HAAL-231. Restoring from the trash without a connection (FR-OFF-01):
// through the outbox, like every content change. The entry's row and the rows deleted in the same batch come back on
// this device at once (the server's restore brings back the whole batch as well, so the extra changes cost nothing
// there); an event or card whose calendar, board or column is itself in the trash waits for the same question as
// online. Attachments are restored on the server only: they wait for the connection.
import { runWrite } from "@/api/write";
import { mutate } from "@/sync";
import { localDb, type Row } from "@/sync/db";
import { deviceParentInTrash, restoreTarget } from "@/sync/localTrash";

export interface DeviceRestore {
  restored: number;
  /** Entries that need a connection (attachments). */
  needConnection: number;
  /** Entries whose container is in the trash too: the question to ask, as online. */
  blocked: { parent: { type: string; id: string; title: string }; entries: { type: string; id: string }[] } | null;
}

const TABLES = [
  ["calendars", "calendar"],
  ["boards", "board"],
  ["boardColumns", "board_column"],
  ["items", "item"],
] as const;

async function batchRows(user: string, type: string, id: string): Promise<{ entity: string; id: string }[]> {
  const entity = restoreTarget(type);
  if (!entity) return [];
  const db = await localDb(user);
  const table = TABLES.find(([, kind]) => kind === entity)?.[0] ?? "items";
  const row: Row | undefined = await db[table].get(id);
  const batch = row?.delete_batch_id;
  const rows = [{ entity, id }];
  if (typeof batch !== "string" || !batch) return rows;
  for (const [name, kind] of TABLES) {
    for (const other of await db[name].toArray()) {
      if (other.delete_batch_id === batch && other.deleted_at && other.id !== id) {
        rows.push({ entity: kind, id: String(other.id) });
      }
    }
  }
  return rows;
}

/** Restores the entries on this device; `confirmed` skips the question about a container in the trash. */
export async function restoreOnDevice(
  user: string,
  targets: { type: string; id: string }[],
  messages: { restored: (count: number) => string; needConnection: (count: number) => string },
  confirmed = false,
): Promise<DeviceRestore> {
  const outcome: DeviceRestore = { restored: 0, needConnection: 0, blocked: null };
  const chosen: { type: string; id: string }[] = [];
  for (const target of targets) {
    if (!restoreTarget(target.type)) {
      outcome.needConnection += 1;
      continue;
    }
    const parent = confirmed ? null : await deviceParentInTrash(user, target);
    if (parent) {
      outcome.blocked ??= { parent, entries: [] };
      outcome.blocked.entries.push(target);
      continue;
    }
    chosen.push(target);
  }
  if (chosen.length > 0 || outcome.needConnection > 0) {
    const result = await runWrite({
      name: "trash_restore_device",
      run: async () => {
        let last: Awaited<ReturnType<typeof mutate>> | null = null;
        for (const target of chosen) {
          for (const row of await batchRows(user, target.type, target.id)) {
            last = await mutate(user, {
              entity_type: row.entity as "item",
              entity_id: row.id,
              op: "restore",
            });
          }
        }
        return last ?? { data: null };
      },
      success: () => {
        if (outcome.needConnection === 0) return messages.restored(chosen.length);
        const parts = chosen.length > 0 ? [messages.restored(chosen.length)] : [];
        return { failure: [...parts, messages.needConnection(outcome.needConnection)].join(" ") };
      },
    });
    if (result.ok) outcome.restored = chosen.length;
  }
  return outcome;
}
