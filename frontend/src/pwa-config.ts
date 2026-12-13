// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-051. PWA settings (FR-OFF-06, D-55), plain data shared by vite.config.ts
// and the tests. The service worker caches the app shell only — built JS, CSS, fonts, icons and index.html — and never
// an API answer: user data lives in the local database (HAAL-052, ADR-0009) and leaves the device on sign-out. Every
// app address opens from the cache without network, except the server's own paths.
import type { ManifestOptions } from "vite-plugin-pwa";

export const THEME_COLOR = "#0F766E";
export const BACKGROUND_COLOR = "#FFFFFF";

export const MANIFEST: Partial<ManifestOptions> = {
  id: "/",
  name: "Haalendar",
  short_name: "Haalendar",
  description: "Calendar, To-Do and Kanban — on your own server, also offline.",
  lang: "en",
  // +++===+++ 2026-12-13 — Hasan Alizada — HAAL-255 (D-157). "/" opens the start page of the setting (it was "/calendar").
  start_url: "/",
  scope: "/",
  display: "standalone",
  theme_color: THEME_COLOR,
  background_color: BACKGROUND_COLOR,
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
  ],
  // +++===+++ 2026-12-06 12:45 +04 — Hasan Alizada — HAAL-241 (D-153). The icon's menu (a long press on Android, a
  // right click on a computer; an iPhone has none) starts the two most frequent actions, then the other two modules;
  // the calendar is where the app opens anyway. In English: one manifest serves every language of the installation.
  shortcuts: [
    { name: "New event", url: "/calendar?new=event", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    { name: "New note", url: "/todo?new=note", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    { name: "To-Do", url: "/todo", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    { name: "Kanban", url: "/kanban", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
  ],
  // "Share to Haalendar" from other apps (Android): what is shared becomes a new note (src/routes/_app/share.tsx).
  share_target: {
    action: "/share",
    method: "GET",
    params: { title: "title", text: "text", url: "url" },
  },
};

/** Files precached as the app shell (source maps excluded). */
// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-218. wav: the reminder sound plays offline too (D-139).
export const PRECACHE_GLOBS = ["**/*.{js,css,html,svg,png,ico,woff2,webmanifest,wav}"];

// +++===+++ 2026-12-04 — Hasan Alizada — HAAL-223 (D-143). The service worker knows the version of its build: a
// script imported by it (beside push-sw.js), written by the build, that answers "GET_VERSION" on the port of the message.
// The app asks a waiting worker, so that a worker of its own version takes over quietly instead of offering "Reload".
export const SW_VERSION_FILE = "sw-version.js";
export const GET_VERSION = "GET_VERSION";

export function swVersionScript(version: string): string {
  return [
    `// The version of this build of Haalendar, for the app to ask a waiting service worker (HAAL-223).`,
    `self.HAALENDAR_VERSION = ${JSON.stringify(version)};`,
    `self.addEventListener("message", (event) => {`,
    `  if (event.data && event.data.type === ${JSON.stringify(GET_VERSION)} && event.ports[0]) {`,
    `    event.ports[0].postMessage(self.HAALENDAR_VERSION);`,
    `  }`,
    `});`,
    ``,
  ].join("\n");
}

/** Paths the service worker leaves to the network: the API, metrics and health endpoints. */
export const NETWORK_ONLY_PATHS: RegExp[] = [/^\/api\//, /^\/metrics/, /^\/health/];
