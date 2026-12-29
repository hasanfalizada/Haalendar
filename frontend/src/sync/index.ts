// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-052. The offline store for the UI (FR-OFF-01/02, ADR-0009, D-57):
// - startSync / stopSync: one engine per signed-in user (the shell starts it once the profile is known);
// - mutate: the only way content (calendars, items) is changed — written to the local database and the outbox in one
//   transaction and synced in the background; shaped like a call of the generated client so it runs through runWrite
//   ("Saved" online, "Saved on this device…" offline, "N changes synced" when offline changes arrive);
// - localKeys / localRows: TanStack Query reads the local tables; every local or synced change invalidates them;
// - useSyncStatus: what the status indicator and the offline banner show;
// - prepareSignOut: sends what it can, then says how many changes would be lost.
import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { trashKeys } from "@/api/trash";
import { log } from "@/lib/log";

import { ENTITY_TABLE, type EntityType, type OutboxEntry, type Row, deleteLocalDb, localDb } from "./db";
import { SyncEngine, type SyncStatus } from "./engine";
import { announce } from "./hold";
import { type NewMutation, enqueue } from "./outbox";

export type { NewMutation } from "./outbox";
export type { SyncStatus } from "./engine";

import { localKeys } from "./keys";

export { localKeys };

let engine: SyncEngine | null = null;

// +++===+++ 2026-12-04 21:30 +04 — Hasan Alizada — HAAL-230. What the engine sends before the outbox: the view switches
// kept on this device (api/settingChoice registers it from the shell; that module imports this one).
type BeforePush = (user: string) => Promise<"ok" | "network" | "auth">;
let beforePush: BeforePush | null = null;

export function setBeforePush(work: BeforePush | null): void {
  beforePush = work;
}

export function startSync(user: string, queryClient: QueryClient): void {
  if (engine?.user === user) {
    // The same user again (e.g. signed in after the session expired): a paused engine resumes.
    engine.request(0);
    engine.openLive();
    return;
  }
  engine?.stop();
  engine = new SyncEngine(
    user,
    () => {
      void queryClient.invalidateQueries({ queryKey: localKeys.all });
      // +++===+++ 2026-10-30 — Hasan Alizada — HAAL-140. The trash is read from the server: a delete pushed after the
      // trash was opened shows up there too (found by the end-to-end tests).
      void queryClient.invalidateQueries({ queryKey: trashKeys.all });
      void refreshSettings(user, queryClient);
    },
    // +++===+++ 2026-10-22 — Hasan Alizada — HAAL-055. A notification arrived live (or the stream dropped).
    () => {
      void queryClient.invalidateQueries({ queryKey: ["session", "notifications"] });
    },
    // +++===+++ 2026-10-31 — Hasan Alizada — HAAL-142. Started on the profile from this device (no CSRF token, D-55):
    // the live session is fetched before anything is sent (["session", "me"] is meQueryKey of api/session, which
    // imports this module).
    async () => {
      type Session = { csrf_token?: string | null } | null | undefined;
      const current = queryClient.getQueryData<Session>(["session", "me"]);
      // No profile here (yet) or a live session with its token: nothing to wait for.
      if (!current || current.csrf_token) return "ready";
      await queryClient.refetchQueries({ queryKey: ["session", "me"], exact: true });
      const fresh = queryClient.getQueryData<Session>(["session", "me"]);
      return fresh === null ? "signedOut" : fresh?.csrf_token ? "ready" : "unreachable";
    },
    () => (beforePush ? beforePush(user) : Promise.resolve("ok")),
  );
  engine.subscribe(notifyStatus);
  engine.start();
  notifyStatus();
}

// +++===+++ 2026-11-12 15:33 +04 — Hasan Alizada — HAAL-174 (UAT finding F12). Preferences changed on another device
// arrive here as the synced settings row, but the screens read the settings answer (["session", "settings"] is
// settingsQueryKey of api/settings, which imports this module through api/session): a row newer than that answer asks
// for it again, so the theme, week start and the rest follow without a reload. This device's own save puts the same
// version into the answer first, so it asks nothing. An open Preferences form with unsaved edits keeps them.
const SETTINGS_KEY = ["session", "settings"] as const;

async function refreshSettings(user: string, queryClient: QueryClient): Promise<void> {
  const shown = queryClient.getQueryData<{ version?: number }>(SETTINGS_KEY);
  if (!shown) return;
  const row = await (await localDb(user)).settings.get(user);
  if (typeof row?.version === "number" && row.version > (shown.version ?? 0)) {
    await queryClient.invalidateQueries({ queryKey: SETTINGS_KEY, exact: true });
  }
}

export function stopSync(): void {
  engine?.stop();
  engine = null;
  notifyStatus();
}

/** The result of a local write: `queued` when it was written without a connection. */
export interface LocalWrite {
  entry: OutboxEntry;
  queued: boolean;
}

export function isQueuedWrite(value: unknown): boolean {
  return typeof value === "object" && value !== null && "entry" in value && (value as LocalWrite).queued;
}

/** Something changed in the local database without a mutation (a conflict resolved): views and counts refresh. */
export function localChanged(user: string): void {
  if (engine?.user === user) engine.localChange();
}

/** Sync now (the "Sync now" button); a paused engine tries again. */
export function syncNow(): void {
  engine?.request(0);
}

/** A content change of the user, for runWrite({ run: () => mutate(user, change), … }). */
export async function mutate(user: string, change: NewMutation): Promise<{ data: LocalWrite }> {
  const offline = !navigator.onLine || engine?.status.state === "offline";
  const db = await localDb(user);
  const entry = await enqueue(db, change, offline);
  log.info("local_change_queued", { entity_type: change.entity_type, op: change.op, offline });
  announce(() => {
    if (engine?.user === user) engine.localChange();
  });
  return { data: { entry, queued: offline } };
}

/** All rows of one local table (callers filter; the UI of each module builds its own views on top). */
export async function localRows(user: string, entity: EntityType): Promise<Row[]> {
  const db = await localDb(user);
  return db[ENTITY_TABLE[entity]].toArray();
}

const IDLE: SyncStatus = { state: "idle", pending: 0, conflicts: 0, lastSyncAt: null, live: false };
const statusListeners = new Set<() => void>();

function notifyStatus(): void {
  for (const listener of statusListeners) listener();
}

function subscribeStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function syncStatus(): SyncStatus {
  return engine?.status ?? IDLE;
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(subscribeStatus, syncStatus);
}

/** Before sign-out: sync for up to `timeoutMs`; returns how many changes are still only on this device. */
export async function prepareSignOut(user: string, timeoutMs = 5_000): Promise<number> {
  if (engine?.user === user) return engine.flush(timeoutMs);
  const db = await localDb(user);
  return db.outbox.count();
}

/** Sign-out: the engine stops and the user's local database leaves the device. */
export async function wipeLocalStore(user: string): Promise<void> {
  if (engine?.user === user) stopSync();
  await deleteLocalDb(user);
}
