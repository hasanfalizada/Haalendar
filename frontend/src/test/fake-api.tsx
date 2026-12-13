// +++===+++ 2026-10-15 — Hasan Alizada — HAAL-164. Fake backend for page tests: routes like "POST /admin/users/*/deactivate"
// map to handlers; every request is recorded (method, path, JSON body, headers) for assertions.
import { createMemoryHistory } from "@tanstack/react-router";
import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { onTestFinished, vi } from "vitest";

import "@/i18n";
import { App } from "@/App";
import type { Me, Settings } from "@/api/generated/types.gen";
import { Notifications } from "@/components/ui/notifications";
import { createAppRouter, createQueryClient } from "@/router";
import { SyncEngine } from "@/sync/engine";
import { ThemeProvider } from "@/theme/ThemeProvider";

export interface Call {
  method: string;
  path: string;
  body: unknown;
  headers: Headers;
}

export type Handler = (call: Call) => Response | Promise<Response>;

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": status >= 400 ? "application/problem+json" : "application/json" },
  });

export const problem = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  json({ type: "about:blank", title: code, status, code, ...extra }, status);

export const noContent = () => new Response(null, { status: 204 });

export function me(overrides: Partial<Me> = {}): Me {
  return {
    id: "0199f000-0000-7000-8000-000000000001",
    email: "admin@example.org",
    display_name: "Ada Admin",
    role: "admin",
    time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone, // = device zone: no mismatch notice by default
    locale: "en",
    totp_enabled: false,
    must_change_password: false,
    csrf_token: "csrf-1",
    version: 1,
    ...overrides,
  };
}

const DEFAULTS: Record<string, Handler> = {
  "GET /setup/status": () =>
    json({ setup_required: false, setup_token_required: false, registration_mode: "invite", demo_mode: false }),
  // +++===+++ 2026-11-09 — Hasan Alizada — HAAL-154. Not the public demo by default.
  "GET /demo/status": () => json({ demo_mode: false, next_reset_at: null, accounts: [] }),
  "GET /health/live": () => json({ status: "ok", version: "0.1.0" }),
  "GET /health/ready": () => json({ status: "ok", version: "0.1.0" }),
  "GET /shares": () => json({ data: [] }),
  "GET /me/sessions": () => json({ data: [] }),
  "GET /exports": () => json({ data: [] }),
  // +++===+++ 2026-10-19 — Hasan Alizada — HAAL-045. The signed-in user's settings (defaults).
  "GET /me/settings": () => json(settings()),
  // +++===+++ 2026-10-19 — Hasan Alizada — HAAL-048. No notifications by default.
  "GET /notifications": () => json({ data: [], unread_count: 0, next_cursor: null }),
  // +++===+++ 2026-10-21 — Hasan Alizada — HAAL-052. Nothing to sync by default.
  "GET /sync/pull": () => json({ changes: [], cursor: "c0", has_more: false }),
  // +++===+++ 2026-10-22 — Hasan Alizada — HAAL-054. Every pushed change applies (version 1 more than its base).
  "POST /sync/push": (call) =>
    json({
      results: (call.body as { mutations: { mutation_id: string; base_version?: number }[] }).mutations.map((m) => ({
        mutation_id: m.mutation_id,
        status: "applied",
        version: (m.base_version ?? 0) + 1,
      })),
    }),
  "GET /admin/settings": () =>
    json({
      registration_mode: "invite",
      require_admin_2fa: false,
      demo_mode: false,
      smtp_configured: false,
      version: 1,
    }),
};

function matcher(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]+");
  return new RegExp(`^${escaped}$`);
}

/** User settings as the API returns them (HAAL-045 defaults unless overridden). */
export function settings(overrides: Partial<Settings> = {}): Settings {
  return {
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
    version: 1,
    ...overrides,
  };
}

// +++===+++ 2026-11-08 — Hasan Alizada — HAAL-151. The route for a test of what waits in the outbox: no sync run starts,
// so nothing is sent. A change being sent is never merged into or cancelled, and a push starts 400 ms after a write: on
// a slow machine (found on the CI runner) a test's next write came later than that, so a push that only never answered
// did not keep the outbox as the test expected.
export const noPush: Handler = () => new Promise<Response>(() => undefined);

export function stubApi(routes: Record<string, Handler>): Call[] {
  const calls: Call[] = [];
  if (routes["POST /sync/push"] === noPush) {
    const hold = vi.spyOn(SyncEngine.prototype, "request").mockImplementation(() => undefined);
    onTestFinished(() => {
      hold.mockRestore();
    });
  }
  // +++===+++ 2026-11-30 17:30 +04 — Hasan Alizada — HAAL-203. The app asks GET /auth/session on start; unless a test
  // stubs it, it answers from the test's "GET /me": its profile as `me`, or `me` null where /me answers 401.
  const session: Record<string, Handler> = {};
  const meHandler = routes["GET /me"];
  if (meHandler && !routes["GET /auth/session"]) {
    session["GET /auth/session"] = async (call) => {
      const answer = await meHandler(call);
      if (answer.status === 401) return json({ me: null });
      if (!answer.ok) return answer;
      return json({ me: (await answer.json()) as unknown });
    };
  }
  const table = Object.entries({ ...DEFAULTS, ...session, ...routes }).map(
    ([key, handler]) => [matcher(key), handler] as const,
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      const path = url.pathname.replace(/^\/api\/v1/, "");
      const isJson = (request.headers.get("Content-Type") ?? "").includes("json");
      const text = request.method === "GET" || !isJson ? "" : await request.clone().text();
      const call: Call = {
        method: request.method,
        path: path + url.search,
        body: text ? (JSON.parse(text) as unknown) : undefined, // binary bodies (uploads) are not decoded
        headers: request.headers,
      };
      calls.push(call);
      const found = table.find(([regex]) => regex.test(`${request.method} ${path}`));
      return found ? found[1](call) : problem(404, "not_found");
    }),
  );
  return calls;
}

export function renderApp(initialPath: string) {
  const queryClient = createQueryClient();
  const router = createAppRouter(queryClient, createMemoryHistory({ initialEntries: [initialPath] }));
  render(<App queryClient={queryClient} router={router} />);
  return { router, queryClient };
}

// +++===+++ 2026-12-01 10:30 +04 — Hasan Alizada — HAAL-215. Tests whose dates are fixed in the code fix "today" too: the calendar
// treats today differently (D-132 leaves it out of the address, the heading says "Today", T and the mini month go to
// it), so such a test failed on the day its fixed date was today. Only Date is faked; timers stay real.
export const FIXED_NOW = "2026-10-15T10:00:00Z";

/** Fixes "today" at 2026-10-15 for the running test; real time comes back when it finishes. */
export function fixToday(): void {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FIXED_NOW));
  onTestFinished(() => {
    vi.useRealTimers();
  });
}

/** A single component with the query client, translations and the notification region (no router). */
export function renderWithProviders(ui: ReactNode) {
  const queryClient = createQueryClient();
  render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>
      <Notifications />
    </ThemeProvider>,
  );
  return { queryClient };
}
