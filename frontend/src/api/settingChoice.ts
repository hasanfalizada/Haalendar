// +++===+++ 2026-11-25 11:40 +04 — Hasan Alizada — HAAL-195. A layout setting switched in a page's header (the To-Do
// page's grid or list, D-110; the day view's list or hours, D-124), one choice for every device. The page follows at
// once (the cached settings and the synced settings row change before the request); a refused save puts the previous
// value back. Saves run one after another, so quick clicks end on the last choice. Moved here from the To-Do page's
// noteLayout (HAAL-103).
// +++===+++ 2026-12-04 21:30 +04 — Hasan Alizada — HAAL-230. No longer needs a connection (the maintainer's choice: on
// the device first, then on the server, the last choice wins). Every switch, also a hidden calendar or layer (moved
// here from calendarWrites), is kept on this device (sync/pendingSettings) until the server has it: without an answer
// the choice stays, nothing is reported, and the sync engine sends what is kept before it pulls (sendKeptSettings), so
// the server's older value never comes back over it. Only a refusal by the server puts the previous value back.
import type { QueryClient } from "@tanstack/react-query";

import { getSettings, updateSettings } from "@/api/generated/sdk.gen";
import type { Settings, SettingsPatch } from "@/api/generated/types.gen";
import { settingsQueryKey } from "@/api/settings";
import { runWrite } from "@/api/write";
import type { Layer } from "@/lib/dueLayers";
import { describeError, log } from "@/lib/log";
import { localKeys } from "@/sync";
import { localDb } from "@/sync/db";
import {
  type HiddenList,
  type PendingSetting,
  type SettingChoice,
  forgetSettings,
  keepSetting,
  pendingPatch,
  pendingSettings,
  withPending,
} from "@/sync/pendingSettings";

export type { SettingChoice } from "@/sync/pendingSettings";

const SWITCHED_FIELDS = ["note_layout", "day_layout", "time_scale", "hidden_calendars", "hidden_layers"] as const;

/** Shows the settings with what is kept on this device laid over `base` (the cached answer, the synced row). */
async function show(client: QueryClient, user: string, base?: Settings): Promise<void> {
  const pending = await pendingSettings(user);
  client.setQueryData<Settings>(settingsQueryKey, (old) => {
    const from = base ?? old;
    return from ? withPending(from, pending) : from;
  });
  const db = await localDb(user);
  const row = await db.settings.get(user);
  if (row) {
    const fields = base ? { ...pick(base), ...pendingPatch(base, pending) } : pendingPatch(row as Settings, pending);
    if (Object.keys(fields).length > 0) await db.settings.update(user, fields);
  }
  await client.invalidateQueries({ queryKey: localKeys.table("settings") });
}

function pick(settings: Settings): Partial<Settings> {
  return Object.fromEntries(SWITCHED_FIELDS.map((field) => [field, settings[field]]));
}

/** One request with everything kept: the current settings read anew (another device may have changed them). */
async function sendKept(user: string) {
  const pending = await pendingSettings(user);
  const send = async () => {
    const read = await getSettings();
    if (read.error !== undefined || pending.length === 0) return read;
    return updateSettings({
      headers: { "If-Match": `"${String(read.data.version)}"` },
      body: pendingPatch(read.data, pending) as SettingsPatch,
    });
  };
  const first = await send();
  // Changed meanwhile on another device: once more on the current version.
  const answer = first.response?.status === 412 ? await send() : first;
  return { answer, pending };
}

let saving: Promise<unknown> = Promise.resolve();

/** One save at a time, in the order of the clicks and of the sync engine's turns. */
function inTurn<R>(work: () => Promise<R>): Promise<R> {
  const turn = saving.then(work, work);
  saving = turn.catch(() => undefined);
  return turn;
}

/** Applies `change` at once, keeps it on this device and saves it; false only when the server refused it. */
async function switchSetting(
  client: QueryClient,
  user: string,
  change: PendingSetting,
  name: string,
  putBack: () => Promise<void>,
): Promise<boolean> {
  await keepSetting(user, change);
  await show(client, user);
  let sent: PendingSetting[] = [];
  const result = await inTurn(() =>
    runWrite<Settings>({
      name,
      run: async () => {
        const { answer, pending } = await sendKept(user);
        sent = pending;
        return answer;
      },
      success: () => null,
      keptWhenUnreachable: true,
      onSuccess: async (saved) => {
        await forgetSettings(user, sent);
        await show(client, user, saved);
      },
    }),
  );
  if (result.ok || result.reason === null) return true; // saved, or kept on this device until the server answers
  await forgetSettings(user, [change]);
  await putBack();
  return false;
}

/** Shows the page with `value` for `field` and saves the choice; false when the server refused it. */
export function setSettingChoice<K extends SettingChoice>(
  client: QueryClient,
  user: string,
  field: K,
  value: Settings[K],
  previous: Settings[K],
): Promise<boolean> {
  return switchSetting(client, user, { field, value }, field, async () => {
    client.setQueryData<Settings>(settingsQueryKey, (old) => (old ? { ...old, [field]: previous } : old));
    const db = await localDb(user);
    if (await db.settings.get(user)) await db.settings.update(user, { [field]: previous });
    await client.invalidateQueries({ queryKey: localKeys.table("settings") });
  });
}

/** Shows or hides a calendar or a layer of due dates in the views; false when the server refused it. */
function setInHidden(client: QueryClient, user: string, id: string, hide: boolean, field: HiddenList, name: string) {
  return switchSetting(client, user, { field, id, hide }, name, async () => {
    const flip = (list: readonly unknown[]) => {
      const ids = new Set(list.map(String));
      if (hide) ids.delete(id);
      else ids.add(id);
      return [...ids].sort();
    };
    client.setQueryData<Settings>(settingsQueryKey, (old) => (old ? { ...old, [field]: flip(old[field]) } : old));
    const db = await localDb(user);
    const row = await db.settings.get(user);
    if (row && Array.isArray(row[field])) await db.settings.update(user, { [field]: flip(row[field] as unknown[]) });
    await client.invalidateQueries({ queryKey: localKeys.table("settings") });
  });
}

/** Shows or hides a calendar in the views (user setting). */
export function setHidden(client: QueryClient, user: string, calendarId: string, hide: boolean): Promise<boolean> {
  return setInHidden(client, user, calendarId, hide, "hidden_calendars", hide ? "calendar_hide" : "calendar_show");
}

/** Shows or hides a layer of due dates in the views (user setting). */
export function setLayerHidden(client: QueryClient, user: string, layer: Layer, hide: boolean): Promise<boolean> {
  return setInHidden(client, user, layer, hide, "hidden_layers", hide ? "layer_hide" : "layer_show");
}

/**
 * For the sync engine, before it pulls: sends the switches kept on this device. A refusal forgets them (the server's
 * settings stand, as for a refused switch online); "network" and "auth" stop the sync turn like a failed push.
 */
export function sendKeptSettings(client: QueryClient, user: string): Promise<"ok" | "network" | "auth"> {
  return inTurn(async () => {
    if ((await pendingSettings(user)).length === 0) return "ok";
    let outcome: Awaited<ReturnType<typeof sendKept>>;
    try {
      outcome = await sendKept(user);
    } catch (error) {
      log.warn("settings_kept_unreachable", { error: describeError(error) });
      return "network";
    }
    const { answer, pending } = outcome;
    const status = answer.response?.status ?? null;
    if (status === null || (status >= 502 && status <= 504)) return "network";
    if (status === 401) return "auth";
    await forgetSettings(user, pending);
    if (answer.error !== undefined) {
      log.warn("settings_kept_refused", { status });
      // The server's settings stand: shown again, also in the synced row on this device.
      const fresh = await getSettings().catch(() => null);
      if (fresh?.data) await show(client, user, fresh.data);
      else await client.invalidateQueries({ queryKey: settingsQueryKey, exact: true });
      return "ok";
    }
    log.info("settings_kept_sent", { count: pending.length });
    await show(client, user, answer.data);
    return "ok";
  });
}
