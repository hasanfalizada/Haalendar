// +++===+++ 2026-12-04 21:30 +04 — Hasan Alizada — HAAL-230. View switches without a connection (FR-OFF-01; the
// maintainer's choice: on the device first, then on the server, the last choice wins). A switch of the day's list or
// hours, the time scale, the notes' grid or list, or a hidden calendar or layer is kept here (the `meta` table of the
// user's local database, so signing out deletes it with the rest) until the server has it; the settings shown are the
// server's with these laid over them. A later choice of the same switch replaces an earlier one.
import type { Settings } from "@/api/generated/types.gen";
import type { Layer } from "@/lib/dueLayers";

import { localDb } from "./db";

export type SettingChoice = "note_layout" | "day_layout" | "time_scale";
export type HiddenList = "hidden_calendars" | "hidden_layers";

export type PendingSetting = { field: SettingChoice; value: string } | { field: HiddenList; id: string; hide: boolean };

const KEY = "settings_pending";

function sameSwitch(a: PendingSetting, b: PendingSetting): boolean {
  if (a.field !== b.field) return false;
  return "id" in a && "id" in b ? a.id === b.id : true;
}

export async function pendingSettings(user: string): Promise<PendingSetting[]> {
  const row = await (await localDb(user)).meta.get(KEY);
  return Array.isArray(row?.value) ? (row.value as PendingSetting[]) : [];
}

async function store(user: string, list: PendingSetting[]): Promise<void> {
  const db = await localDb(user);
  if (list.length === 0) await db.meta.delete(KEY);
  else await db.meta.put({ key: KEY, value: list });
}

// +++===+++ 2026-12-06 — Hasan Alizada — HAAL-249 (was P33). The kept list is read and written in one step: a choice made
// while the sync engine forgot an earlier one it had just sent (right after a reload) was overwritten by the older list
// and lost (CI run 47686434001). The changes of a tab run one after another (the sync engine and the switches of a tab
// share it; another tab's change between a read and a write stays possible, as two tabs switching at once).
let changing: Promise<unknown> = Promise.resolve();

function change(user: string, edit: (list: PendingSetting[]) => PendingSetting[] | null): Promise<void> {
  const turn = changing.then(async () => {
    const next = edit(await pendingSettings(user));
    if (next) await store(user, next);
  });
  changing = turn.catch(() => undefined);
  return turn;
}

/** Keeps a switch until the server has it; it replaces an earlier choice of the same switch. */
export function keepSetting(user: string, kept: PendingSetting): Promise<void> {
  return change(user, (list) => [...list.filter((other) => !sameSwitch(other, kept)), kept]);
}

/** Forgets the given switches (sent, or refused by the server); a choice made meanwhile stays. */
export function forgetSettings(user: string, done: readonly PendingSetting[]): Promise<void> {
  const sent = new Set(done.map((item) => JSON.stringify(item)));
  return change(user, (list) => {
    const left = list.filter((kept) => !sent.has(JSON.stringify(kept)));
    return left.length !== list.length ? left : null;
  });
}

function withHidden(list: readonly string[], id: string, hide: boolean): string[] {
  const ids = new Set(list);
  if (hide) ids.add(id);
  else ids.delete(id);
  return [...ids].sort();
}

/** The fields the kept switches change, applied to `settings` (for the request, or for what is shown). */
export function pendingPatch(settings: Settings, pending: readonly PendingSetting[]): Partial<Settings> {
  const patch: Partial<Settings> = {};
  for (const change of pending) {
    if ("id" in change) {
      const current = (patch[change.field] ?? settings[change.field]) as readonly string[];
      const next = withHidden(current, change.id, change.hide);
      if (change.field === "hidden_layers") patch.hidden_layers = next as Layer[];
      else patch.hidden_calendars = next;
    } else {
      (patch as Record<string, unknown>)[change.field] = change.value;
    }
  }
  return patch;
}

export function withPending(settings: Settings, pending: readonly PendingSetting[]): Settings {
  return pending.length === 0 ? settings : { ...settings, ...pendingPatch(settings, pending) };
}

/** The settings of the synced row on this device, in the shape of the API (the server could not be reached). */
export async function deviceSettings(user: string, defaults: Settings): Promise<Settings | null> {
  const row = await (await localDb(user)).settings.get(user);
  if (!row) return null;
  const known = Object.fromEntries(
    Object.keys(defaults)
      .filter((key) => key in row)
      .map((key) => [key, row[key]]),
  );
  const weekAb =
    "week_ab_enabled" in row
      ? {
          week_ab: {
            enabled: Boolean(row.week_ab_enabled),
            anchor: (row.week_ab_anchor as string | null | undefined) ?? null,
            labels: (row.week_ab_labels as string[] | undefined) ?? defaults.week_ab.labels,
          },
        }
      : {};
  return { ...defaults, ...known, ...weekAb } as Settings;
}
