// +++===+++ 2026-10-19 — Hasan Alizada — HAAL-045. User settings (FR-ACC-09, D-50) on the generated client. Read once
// per session and kept in the query cache (cleared on sign-out); until they are known — and on the sign-in pages —
// the defaults apply (week starts Monday, 24-hour time, brown, 30-day agenda, Week A/B off).
import { queryOptions, useQuery } from "@tanstack/react-query";

import { getSettings } from "./generated/sdk.gen";
import type { Settings } from "./generated/types.gen";
import { ApiError } from "./problem";
import { meQuery, meQueryKey } from "./session";
import type { Me } from "./generated/types.gen";
import { log } from "@/lib/log";

const UNREACHABLE = new Set([502, 503, 504]);

export const settingsQueryKey = ["session", "settings"] as const;

export const DEFAULT_SETTINGS: Settings = {
  week_start: 1,
  time_format: "24h",
  theme: "system",
  default_color: "brown",
  agenda_days: 30,
  week_ab: { enabled: false, anchor: null, labels: ["A", "B"] },
  hidden_calendars: [], // +++===+++ 2026-10-29 — Hasan Alizada — HAAL-094 (D-82).
  note_layout: "grid", // +++===+++ 2026-11-18 14:33 +04 — Hasan Alizada — HAAL-103 (D-110).
  day_order: "time", // +++===+++ 2026-11-18 16:37 +04 — Hasan Alizada — HAAL-185 (D-111).
  hidden_layers: [], // +++===+++ 2026-11-23 22:58 +04 — Hasan Alizada — HAAL-121 (D-122).
  day_layout: "list", // +++===+++ 2026-11-25 11:40 +04 — Hasan Alizada — HAAL-195 (D-124).
  overdue_counter: false, // +++===+++ 2026-12-03 — Hasan Alizada — HAAL-210 (D-137).
  time_scale: "30", // +++===+++ 2026-12-03 — Hasan Alizada — HAAL-211 (D-138).
  reminder_sound: true, // +++===+++ 2026-12-03 — Hasan Alizada — HAAL-218 (D-139).
  color_theme: "teal", // +++===+++ 2026-12-03 — Hasan Alizada — HAAL-220 (D-140).
  start_page: "calendar", // +++===+++ 2026-12-13 — Hasan Alizada — HAAL-255 (D-157).
  version: 0,
};

// +++===+++ 2026-12-04 21:30 +04 — Hasan Alizada — HAAL-230. Without the server the settings come from the synced row
// on this device (a start without a connection showed the defaults: another week start, hidden calendars shown); the
// view switches made without a connection are laid over either (sync/pendingSettings).
export const settingsQuery = queryOptions({
  queryKey: settingsQueryKey,
  queryFn: async ({ client }): Promise<Settings> => {
    const user = client.getQueryData<Me | null>(meQueryKey)?.id;
    // Both at once: the switches kept on this device cost no extra wait. The local database is loaded here, not with
    // this module: the sign-in page uses it too and stays light (HAAL-226).
    const [device, answer] = await Promise.all([import("@/sync/pendingSettings"), getSettings().catch(() => null)]);
    const { deviceSettings, pendingSettings, withPending } = device;
    const kept = user ? await pendingSettings(user).catch(() => []) : [];
    const pending = kept;
    if (!answer?.response || UNREACHABLE.has(answer.response.status)) {
      const stored = user ? await deviceSettings(user, DEFAULT_SETTINGS).catch(() => null) : null;
      if (!stored) throw new Error("GET /me/settings: server unreachable");
      log.info("settings_from_device");
      return withPending(stored, pending);
    }
    const { data, error } = answer;
    if (error !== undefined) throw new ApiError(error);
    // +++===+++ 2026-10-22 — Hasan Alizada — HAAL-061. Laid over the defaults: a field missing from the answer (an older
    // server, a partial answer) gets its default instead of undefined, which crashed the mini month.
    return withPending({ ...DEFAULT_SETTINGS, ...data }, pending);
  },
  // +++===+++ 2026-12-05 01:00 +04 — Hasan Alizada — HAAL-231. Runs without a connection too: it has its own answer
  // from this device, and TanStack Query pauses ("online" mode) a query started while the browser is offline.
  networkMode: "always",
  staleTime: 5 * 60_000,
});

/** The signed-in user's settings, or the defaults while they are unknown. */
export function useSettings(): Settings {
  const { data: me } = useQuery(meQuery);
  const { data } = useQuery({ ...settingsQuery, enabled: Boolean(me) });
  return data ?? DEFAULT_SETTINGS;
}
