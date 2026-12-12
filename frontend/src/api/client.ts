// +++===+++ 2026-10-14 — Hasan Alizada — HAAL-017. Configures the generated API client (ADR-0007): same-origin /api/v1,
// session cookie sent automatically. CSRF header and error mapping are added with authentication (HAAL-160).
// +++===+++ 2026-10-15 — Hasan Alizada — HAAL-019. Every request carries an X-Request-ID; failed responses are logged
// with it so a browser-side error can be matched to the server's JSON log line (end-to-end correlation).
// +++===+++ 2026-10-15 — Hasan Alizada — HAAL-163. CSRF layer 2 (ADR-0005): the per-session token returned by sign-in /
// setup is kept in memory only and sent as X-CSRF-Token on every state-changing request.
import { log } from "@/lib/log";

import { client } from "./generated/client.gen";

export const API_BASE_URL = "/api/v1";
export const REQUEST_ID_HEADER = "X-Request-ID";
export const CSRF_HEADER = "X-CSRF-Token";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
let csrfToken: string | null = null;

/** Remember (or forget, with null) the CSRF token of the current session. Memory only — never persisted. */
export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

/** 32 hex characters — accepted by the backend pattern [A-Za-z0-9._-]{1,64}. */
export function newRequestId(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

// +++===+++ 2026-12-04 21:00 +04 — Hasan Alizada — HAAL-230. A time limit on reads (the maintainer's option A): on a
// network that is up but does not answer, a read waited for the system's own limit (on a phone up to minutes), and
// whatever waited for it stood still. A read that has no answer (its headers) within the limit fails like a lost
// connection, so the callers' offline paths take over: the profile on this device, the local store. Writes are not
// limited: they may be slow, and the outbox already waits for them.
export const READ_TIME_LIMIT_MS = 10_000;

/** fetch with the time limit on reads; the caller's own signal still cancels the request. */
export async function fetchWithTimeLimit(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const request = new Request(input, init);
  if (!SAFE_METHODS.has(request.method)) return globalThis.fetch(request);
  const controller = new AbortController();
  const callerSignal = request.signal;
  if (callerSignal.aborted) controller.abort(callerSignal.reason);
  else
    callerSignal.addEventListener("abort", () => {
      controller.abort(callerSignal.reason);
    });
  const timer = setTimeout(() => {
    controller.abort(new DOMException(`no answer within ${String(READ_TIME_LIMIT_MS)} ms`, "TimeoutError"));
  }, READ_TIME_LIMIT_MS);
  try {
    return await globalThis.fetch(new Request(request, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

// Absolute URL built from the current origin: identical in the browser, and valid for fetch in test environments.
client.setConfig({
  baseUrl: new URL(API_BASE_URL, window.location.origin).toString(),
  credentials: "same-origin",
  fetch: fetchWithTimeLimit,
});

client.interceptors.request.use((request) => {
  if (!request.headers.has(REQUEST_ID_HEADER)) request.headers.set(REQUEST_ID_HEADER, newRequestId());
  if (csrfToken && !SAFE_METHODS.has(request.method) && !request.headers.has(CSRF_HEADER)) {
    request.headers.set(CSRF_HEADER, csrfToken);
  }
  return request;
});

client.interceptors.response.use((response, request) => {
  if (!response.ok) {
    log.warn("api_request_failed", {
      status: response.status,
      method: request.method,
      path: new URL(request.url).pathname,
      request_id: request.headers.get(REQUEST_ID_HEADER),
    });
  }
  return response;
});

export { client };
