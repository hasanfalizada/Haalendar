// +++===+++ 2026-10-14 — Hasan Alizada — HAAL-017. Entry point: apply the theme before the first paint, configure the
// API client, mount providers.
// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-051. Install prompt is captured from the start; the service worker is
// registered in production builds (lib/pwa.ts).
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./styles.css";
import { languageReady } from "@/i18n";
import { log } from "@/lib/log";
import { prefetchOnDemandCode } from "@/lib/prefetch";
import { listenForInstall, registerServiceWorker } from "@/lib/pwa";
import { applyColorTheme, readColorTheme } from "@/theme/colorTheme";
import { applyTheme, readPreference, resolveTheme } from "@/theme/theme";

import { App } from "./App";
import { startAddress, startPath } from "./lib/startPage";
import { createAppRouter, createQueryClient } from "./router";

applyTheme(resolveTheme(readPreference()));
applyColorTheme(readColorTheme()); // HAAL-220: the colour theme too, before the first paint (D-140)
listenForInstall();
registerServiceWorker();

// +++===+++ 2026-12-13 — Hasan Alizada — HAAL-255 (D-157). The start page: "/" and the first page of a run of the installed app at
// "/calendar" (an icon added before) go where the setting says, before the router reads the address.
const start = startAddress(window.location.pathname, window.location.search);
if (start) window.history.replaceState(window.history.state, "", start);

const queryClient = createQueryClient();
const router = createAppRouter(queryClient);

// +++===+++ 2026-11-26 18:05 +04 — Hasan Alizada — HAAL-143 (NFR 4.3, D-128). The code of the page being opened ("/" opens
// the calendar) starts loading now, while the session is checked: the router would ask for it only after /me answered.
for (const match of router.matchRoutes(window.location.pathname === "/" ? startPath() : window.location.pathname, {})) {
  const route = router.routesById[match.routeId];
  void router.loadRouteChunk(route)?.catch(() => undefined);
}

const container = document.getElementById("root");
if (!container) throw new Error("#root element missing in index.html");

// +++===+++ 2026-12-05 12:00 +04 — Hasan Alizada — HAAL-232. The first paint waits for the start language (at once for
// English; another language loads its texts first), so the screen does not flash in English.
void languageReady.then(() => {
  createRoot(container).render(
    <StrictMode>
      <App queryClient={queryClient} router={router} />
    </StrictMode>,
  );
});
log.info("app_mounted", { mode: import.meta.env.MODE });
prefetchOnDemandCode();
