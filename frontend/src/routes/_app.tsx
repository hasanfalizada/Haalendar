// +++===+++ 2026-10-15 — Hasan Alizada — HAAL-163. Pathless layout: every module page lives inside the application shell;
// full-screen pages (setup, later sign-in) sit next to it at the root.
// +++===+++ 2026-12-04 08:00 +04 — Hasan Alizada — HAAL-226. The shell is its own chunk again (it was kept in the entry so
// that it cost no extra request): the sign-in page does not need it, and main.tsx starts loading it together with the
// page being opened, so a module page waits for no extra round trip.
// +++===+++ 2026-10-15 — Hasan Alizada — HAAL-164. Session gate: not signed in → /login (returning here afterwards);
// a pending one-time password → /change-password. If the server is unreachable the gate lets the shell open
// (offline-first); `me` is then null in the route context.
import { createFileRoute, redirect } from "@tanstack/react-router";

import { sessionAtStart } from "@/api/session";
import { AppShell } from "@/components/shell/AppShell";
import { describeError, log } from "@/lib/log";

export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context, location }) => {
    const me = await sessionAtStart(context.queryClient).catch((error: unknown) => {
      log.warn("session_check_unavailable", { error: describeError(error) });
      return undefined;
    });
    if (me === null) throw redirect({ to: "/login", search: { redirect: location.href }, replace: true });
    if (me?.must_change_password) throw redirect({ to: "/change-password", replace: true });
    return { me: me ?? null };
  },
  component: AppShell,
});
