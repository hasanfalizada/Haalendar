/// <reference types="vitest/config" />
// +++===+++ 2026-10-14 — Hasan Alizada — HAAL-017. Vite config: TanStack file-based routing (code-split), React, Tailwind v4.
// /api is proxied to the backend (default) or to the Prism mock: VITE_API_TARGET=http://localhost:4010 pnpm dev
// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-051. PWA (D-55): manifest + generated service worker caching the app shell
// (src/pwa-config.ts); updates wait for the user (prompt); off in development. `vite preview` proxies /api as well,
// so a production build can be tried locally, also offline.
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";

import { APP_PRELOAD_FILE, appPreloadScript, preloadPlan } from "./src/app-preload";
import { appVersion } from "./src/app-version";
import { MANIFEST, NETWORK_ONLY_PATHS, PRECACHE_GLOBS, SW_VERSION_FILE, swVersionScript } from "./src/pwa-config";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const apiTarget = (env.VITE_API_TARGET as string | undefined) ?? "http://localhost:8080";
  // Prism serves the contract without the /api/v1 prefix; the backend serves it with the prefix.
  const isMock = apiTarget.includes(":4010");
  // +++===+++ 2026-10-19 — Hasan Alizada — HAAL-044. The app version shown in About comes from package.json.
  // +++===+++ 2026-11-11 — Hasan Alizada — HAAL-156. …unless the build names its version (HAALENDAR_VERSION, set in the
  // Dockerfile from the release tag): src/app-version.ts.
  const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8")) as { version: string };
  const version = appVersion(process.env.HAALENDAR_VERSION, pkg.version);

  return {
    // +++===+++ 2026-10-15 — Hasan Alizada — HAAL-164. Route code splitting is off under Vitest: tests then do not
    // depend on lazy chunk loading (slow on WSL /mnt file systems); production builds keep per-route chunks.
    plugins: [
      tanstackRouter({ target: "react", autoCodeSplitting: mode !== "test" }),
      react(),
      tailwindcss(),
      // +++===+++ 2026-12-04 — Hasan Alizada — HAAL-223 (D-143). The version of the build for the service worker.
      {
        name: "haalendar-sw-version",
        apply: "build",
        generateBundle() {
          this.emitFile({ type: "asset", fileName: SW_VERSION_FILE, source: swVersionScript(version) });
        },
      },
      // +++===+++ 2026-12-04 08:00 +04 — Hasan Alizada — HAAL-226. app-preload.js: on a page of the app the chunks of the
      // shell and of the page load beside the entry; the sign-in pages skip them (src/app-preload.ts).
      {
        name: "haalendar-app-preload",
        apply: "build",
        generateBundle(_options, bundle) {
          this.emitFile({ type: "asset", fileName: APP_PRELOAD_FILE, source: appPreloadScript(preloadPlan(bundle)) });
        },
        transformIndexHtml: {
          order: "post",
          handler: () => [
            { tag: "script", attrs: { type: "module", src: `/${APP_PRELOAD_FILE}` }, injectTo: "head-prepend" },
          ],
        },
      },
      VitePWA({
        registerType: "prompt",
        injectRegister: false, // registered by src/lib/pwa.ts (workbox-window), only in production
        manifest: MANIFEST,
        includeAssets: ["favicon.ico", "apple-touch-icon.png"],
        workbox: {
          // +++===+++ 2026-10-28 — Hasan Alizada — HAAL-091. Web Push handlers (public/push-sw.js).
          importScripts: ["push-sw.js", SW_VERSION_FILE],
          globPatterns: PRECACHE_GLOBS,
          navigateFallback: "/index.html",
          navigateFallbackDenylist: NETWORK_ONLY_PATHS,
          cleanupOutdatedCaches: true,
          runtimeCaching: [],
        },
        devOptions: { enabled: false },
      }),
    ],
    define: { __APP_VERSION__: JSON.stringify(version) },
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    server: {
      port: 5173,
      proxy: {
        "/api/v1": {
          target: apiTarget,
          changeOrigin: true,
          rewrite: isMock ? (path) => path.replace(/^\/api\/v1/, "") : undefined,
        },
      },
    },
    preview: {
      port: 4173,
      proxy: { "/api/v1": { target: apiTarget, changeOrigin: true } },
    },
    build: { sourcemap: true, target: "es2023" },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      // +++===+++ 2026-10-18 — Hasan Alizada — HAAL-042. CSS stays off in tests except styles.css, which the palette
      // contrast test reads as text (`?raw`) to check the colour tokens.
      css: { include: [/src\/styles\.css/] },
      // +++===+++ 2026-10-15 — Hasan Alizada — HAAL-165. At most 4 parallel workers: on WSL /mnt drives starting one
      // fork per core made late workers miss Vitest's fixed 60 s start timeout.
      maxWorkers: 4,
      // +++===+++ 2026-11-08 — Hasan Alizada — HAAL-151. The whole test on a slow CI runner (setup.ts: asyncUtilTimeout).
      testTimeout: 30_000,
      // +++===+++ 2026-10-30 — Hasan Alizada — HAAL-140. Coverage of the web app's own code (test strategy); the
      // generated API client, the tests and type-only files do not count.
      coverage: {
        provider: "v8",
        include: ["src/**/*.{ts,tsx}"],
        exclude: [
          "src/api/generated/**",
          "src/test/**",
          "src/**/*.test.{ts,tsx}",
          "src/**/*.d.ts",
          "src/routeTree.gen.ts",
        ],
        reporter: ["text-summary", "html"],
        reportsDirectory: "coverage",
        // Floors just under the level measured when the gate came (lines 91.4 %, statements 89.0 %, functions 86.8 %,
        // branches 81.5 %); raised as tests grow, never lowered without the maintainer.
        thresholds: { lines: 90, statements: 88, functions: 85, branches: 80 },
      },
    },
  };
});
