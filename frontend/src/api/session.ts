// +++===+++ 2026-10-15 — Hasan Alizada — HAAL-164. Current session: GET /me is the single source of "who is signed in".
// null = not signed in (401); a thrown error = server unreachable (callers stay offline-tolerant). The CSRF token of
// the session is taken from /me and kept in memory only (ADR-0005).
// +++===+++ 2026-10-16 — Hasan Alizada — HAAL-034. Signing out also deletes the user's local drafts (D-39).
// +++===+++ 2026-10-16 — Hasan Alizada — HAAL-035. …and the undo history of this tab.
// +++===+++ 2026-10-19 — Hasan Alizada — HAAL-048. …and the notifications kept on this device.
// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-051. Starting without the server (FR-OFF-01, D-55): when the server cannot
// be reached (no answer, or 502/503/504 from the proxy) the last profile on this device stands in, without a CSRF
// token; it counts as stale at once and is checked again every 30 s and on reconnect, so the live session (and its
// token) replaces it as soon as the server answers. Signing out forgets the stored profile.
import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { setCsrfToken } from "./client";
import { getSession, logout } from "./generated/sdk.gen";
import { ApiError } from "./problem";
import type { Me } from "./generated/types.gen";
import { followProfile } from "@/i18n";
import { wipeDrafts } from "@/lib/drafts";
import { cachedProfile, forgetProfile, rememberProfile } from "@/lib/profileCache";
import { wipeLocalNotifications } from "@/lib/localNotifications";
import { describeError, log } from "@/lib/log";
import { startPath } from "@/lib/startPage";

export const meQueryKey = ["session", "me"] as const;

const UNREACHABLE = new Set([502, 503, 504]);

/** The stored profile when the server cannot be reached; without one the failure stands. */
async function offlineProfile(reason: string): Promise<Me> {
  const stored = await cachedProfile();
  if (!stored) throw new Error(`GET /me: ${reason}`);
  log.info("profile_from_device", { reason });
  return stored; // stored without csrf_token
}

/** A profile from this device (no live session token yet). */
export function isDeviceProfile(me: Me | null | undefined): boolean {
  return Boolean(me && !me.csrf_token);
}

// +++===+++ 2026-11-30 17:30 +04 — Hasan Alizada — HAAL-203. Asks GET /auth/session, not GET /me: it answers 200
// with `me` null for a visitor who is not signed in, so the browser logs no 401 on the sign-in page. A 401 is still
// read as "not signed in" (a server that has not been updated yet).
export const meQuery = queryOptions({
  queryKey: meQueryKey,
  queryFn: async (): Promise<Me | null> => {
    let answer: Awaited<ReturnType<typeof getSession>>;
    try {
      answer = await getSession();
    } catch (error) {
      log.warn("me_unreachable", { error: describeError(error) });
      return offlineProfile("server unreachable");
    }
    const { data, error, response } = answer;
    if (!response) return offlineProfile("server unreachable");
    if (UNREACHABLE.has(response.status)) return offlineProfile(`status ${String(response.status)}`);
    if (response.status === 401) {
      setCsrfToken(null);
      return null;
    }
    if (error !== undefined) throw new ApiError(error);
    const me = data?.me ?? null;
    if (me === null) {
      setCsrfToken(null);
      return null;
    }
    setCsrfToken(me.csrf_token ?? null);
    void rememberProfile(me);
    followProfile(me.locale); // HAAL-232: the interface speaks the profile's language
    return me;
  },
  staleTime: (query) => (isDeviceProfile(query.state.data) ? 0 : 5 * 60_000),
  refetchInterval: (query) => (isDeviceProfile(query.state.data) ? 30_000 : false),
  retry: false,
  // +++===+++ 2026-12-05 01:00 +04 — Hasan Alizada — HAAL-231. Runs without a connection too: the profile on this
  // device answers, and TanStack Query pauses ("online" mode) a query started while the browser is offline.
  networkMode: "always",
});

// +++===+++ 2026-12-04 21:00 +04 — Hasan Alizada — HAAL-230. The device first (FR-OFF-01, the maintainer's option A): a
// network that is up but does not answer (a weak signal, Wi-Fi without internet) left the app on a white screen while
// the start waited for GET /auth/session. Now the app opens at once from what this device knows (the session already
// read in this tab, else the profile stored at the last sign-in) and the session is checked in the background; a
// session that has ended on the server leads to the sign-in page as soon as the server answers (AppShell). Only a
// device without a stored profile waits for the server, and no longer than the time limit of reads (api/client).
/** The session to start a page of the app with, without waiting for the server when this device knows the user. */
export async function sessionAtStart(queryClient: QueryClient): Promise<Me | null | undefined> {
  const known = queryClient.getQueryState<Me | null>(meQueryKey);
  if (known?.data !== undefined) {
    void queryClient.query(meQuery).catch(() => undefined); // asks the server only when the session read is stale
    return known.data;
  }
  const stored = await cachedProfile();
  if (stored) {
    log.info("profile_from_device", { reason: "start" });
    // Stored as stale (updatedAt 0): the check below and every later look at the session ask the server again.
    queryClient.setQueryData(meQueryKey, stored, { updatedAt: 0 });
    followProfile(stored.locale);
    void queryClient.query(meQuery).catch(() => undefined);
    return stored;
  }
  return queryClient.query(meQuery);
}

/** Store a freshly created session (login, setup, invitation) without another round trip. */
export function rememberSession(queryClient: QueryClient, me: Me, csrfToken: string): void {
  setCsrfToken(csrfToken);
  queryClient.setQueryData(meQueryKey, { ...me, csrf_token: csrfToken });
  void rememberProfile(me);
  followProfile(me.locale);
}

/** Sign out: revoke the server session, forget the CSRF token and wipe all cached data on this device (ADR-0005). */
// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-052. The local database with the outbox goes too (the caller has synced
// and confirmed first: useSignOut).
export async function signOut(queryClient: QueryClient): Promise<void> {
  const user = queryClient.getQueryData<Me | null>(meQueryKey)?.id;
  // +++===+++ 2026-12-04 08:00 +04 — Hasan Alizada — HAAL-226. Push, the local database and undo are loaded when signing
  // out, not with this module: the sign-in page uses it too and stays light on a slow network.
  const [{ disablePush }, { wipeLocalStore }, { bindUndoUser }] = await Promise.all([
    import("@/lib/push"),
    import("@/sync"),
    import("@/lib/undo"),
  ]);
  // +++===+++ 2026-10-28 — Hasan Alizada — HAAL-091. This browser stops receiving the user's reminders (while the
  // session still works); quietly, signing out goes on whatever happens.
  if (user) await disablePush(user, "sign_out").catch(() => undefined);
  try {
    await logout();
  } catch (error) {
    log.warn("logout_unreachable", { error: describeError(error) });
  }
  setCsrfToken(null);
  if (user) {
    await wipeDrafts(user);
    await wipeLocalNotifications(user);
    await wipeLocalStore(user);
  }
  await forgetProfile();
  bindUndoUser(null);
  // +++===+++ 2026-11-10 — Hasan Alizada — HAAL-154. Everything read from the server is dropped here, as before. The page
  // still on screen for a moment keeps its queries, emptied: with clear() it found them gone, made them again and asked
  // the server once more, after the session had ended (four 401 in the console when signing out of Settings).
  for (const query of queryClient.getQueryCache().getAll()) query.reset();
  queryClient.removeQueries({ type: "inactive" });
  queryClient.getMutationCache().clear();
  queryClient.setQueryData(meQueryKey, null);
  log.info("signed_out");
}

/** Only same-origin paths are accepted as post-login targets (no open redirect); none opens the start page. */
// +++===+++ 2026-12-13 — Hasan Alizada — HAAL-255 (D-157): the start page instead of always the calendar.
export function safeRedirect(target: unknown): string {
  return typeof target === "string" && target.startsWith("/") && !target.startsWith("//") ? target : startPath();
}
