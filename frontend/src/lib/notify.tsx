// +++===+++ 2026-10-16 — Hasan Alizada — HAAL-034. Result notifications (FR-X-05, design system "Result feedback"): one
// toast per write. Success hides after 4 s and has room for an action (Undo arrives with HAAL-035); a failure stays
// until dismissed and carries the reason, a Retry button and, for server errors, a short request reference. "Queued"
// and "synced" are emitted by the offline outbox (HAAL-052/053). UI code reports writes through runWrite
// (api/write.ts); these functions are its single outlet and the outbox's. The toast region is a polite live region;
// a failure is wrapped in role="alert" so screen readers announce it at once.
// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-051. `update`: a message that stays until acted on (new app version).
// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-091. `reminder`: a reminder that fired while the app is open (D-79), longer
// on screen with "Open".
import { toast } from "sonner";

import i18n from "@/i18n";

export const SUCCESS_MS = 4_000;
export const REMINDER_MS = 10_000;

export interface NotifyAction {
  label: string;
  run: () => void;
}

export interface FailureOptions {
  /** Repeat the failed write; shown as "Retry". */
  retry?: () => void;
  /** Another way out, e.g. "Sign in" when the session has expired. */
  action?: NotifyAction;
  /** Request id of a server-side failure, shown shortened so the log line can be found. */
  reference?: string | null;
}

function button(action: NotifyAction | undefined) {
  return action ? { label: action.label, onClick: action.run } : undefined;
}

export const notify = {
  success(text: string, options: { action?: NotifyAction; hint?: string } = {}): string | number {
    return toast.success(text, { duration: SUCCESS_MS, action: button(options.action), description: options.hint });
  },

  /** A reminder that fired while the app is open. */
  reminder(text: string, action: NotifyAction): string | number {
    return toast.info(text, { duration: REMINDER_MS, action: button(action), closeButton: true });
  },

  /** A neutral message, e.g. "Nothing to undo". */
  info(text: string): string | number {
    return toast.info(text, { duration: SUCCESS_MS });
  },

  failure(text: string, options: FailureOptions = {}): string | number {
    const action = options.retry ? { label: i18n.t("common.retry"), run: options.retry } : options.action;
    return toast.error(<span role="alert">{text}</span>, {
      duration: Number.POSITIVE_INFINITY,
      closeButton: true,
      description: options.reference ? i18n.t("notify.reference", { id: options.reference.slice(0, 8) }) : undefined,
      action: button(action),
      // A Retry and a second way out (sign in) can both apply.
      cancel: options.retry && options.action ? button(options.action) : undefined,
    });
  },

  /** A change was stored on this device and waits for the connection (offline outbox, HAAL-052). */
  // +++===+++ 2026-11-12 15:44 +04 — Hasan Alizada — HAAL-174 (UAT finding F22). With `text` the message names what was
  // done ("Calendar created: Work"), the line under it says it is kept on this device, and Undo is offered as online.
  queued(count = 1, options: { text?: string; action?: NotifyAction; hint?: string } = {}): string | number {
    const kept = i18n.t("notify.queued", { count });
    if (!options.text) return toast.info(kept, { duration: SUCCESS_MS });
    return toast.info(options.text, {
      duration: SUCCESS_MS,
      action: button(options.action),
      description: options.hint ? `${kept} ${options.hint}` : kept,
    });
  },

  /** Queued changes reached the server (HAAL-053). */
  synced(count: number): string | number {
    return toast.success(i18n.t("notify.synced", { count }), { duration: SUCCESS_MS });
  },

  /** Stays until acted on or closed, e.g. "A new version is available — Reload". */
  update(text: string, action: NotifyAction): string | number {
    return toast.info(text, { duration: Number.POSITIVE_INFINITY, closeButton: true, action: button(action) });
  },

  /** Takes one message away, e.g. an Undo that no longer applies. */
  dismiss(id: string | number): void {
    toast.dismiss(id);
  },

  dismissAll(): void {
    toast.dismiss();
  },
};
