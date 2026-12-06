// +++===+++ 2026-10-14 — Hasan Alizada — HAAL-017. Root route: not-found page.
// +++===+++ 2026-10-15 — Hasan Alizada — HAAL-163. Setup gate: while no administrator exists every route leads to /setup;
// afterwards /setup leads to the calendar. If the server is unreachable the gate does nothing (offline-first).
// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-170. Standalone links are 44 px touch targets (link-styles).
import { createRootRouteWithContext, Link, Outlet, redirect } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { meQueryKey } from "@/api/session";
import { setupStatusQuery } from "@/api/setup";
import { describeError, log } from "@/lib/log";
import { cachedProfile } from "@/lib/profileCache";
import { STANDALONE_LINK } from "@/components/ui/link-styles";

export interface RouterContext {
  queryClient: QueryClient;
}

function NotFound() {
  const { t } = useTranslation();
  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div className="flex flex-col items-center gap-3">
        <h1 className="text-lg font-semibold">{t("pages.notFound.title")}</h1>
        <Link to="/calendar" className={STANDALONE_LINK}>
          {t("pages.notFound.back")}
        </Link>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<RouterContext>()({
  beforeLoad: async ({ context, location }) => {
    // +++===+++ 2026-12-04 21:00 +04 — Hasan Alizada — HAAL-230. The device first: a device that keeps a signed-in
    // profile has seen this installation set up, so the start does not wait for the answer (a network that does not
    // answer left a white screen); it is read in the background for the pages that use it.
    const known = context.queryClient.getQueryData(setupStatusQuery.queryKey);
    // Not after signing out (the session is known to be over): the gate works as before.
    const signedOut = context.queryClient.getQueryData(meQueryKey) === null;
    if (known === undefined && !signedOut && location.pathname !== "/setup" && (await cachedProfile())) {
      void context.queryClient.query(setupStatusQuery).catch(() => undefined);
      return;
    }
    const status = await context.queryClient.query(setupStatusQuery).catch((error: unknown) => {
      log.warn("setup_status_unavailable", { error: describeError(error) });
      return null;
    });
    if (!status) return;
    const onSetup = location.pathname === "/setup";
    if (status.setup_required && !onSetup) {
      throw redirect({ to: "/setup", replace: true });
    }
    if (!status.setup_required && onSetup) {
      throw redirect({ to: "/calendar", replace: true });
    }
  },
  component: Outlet,
  notFoundComponent: NotFound,
});
