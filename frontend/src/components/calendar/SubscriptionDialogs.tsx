// +++===+++ 2026-12-19 — Hasan Alizada — HAAL-269 (FR-CAL-38, D-163). Calendars subscribed by their ICS link.
// - SubscribeDialog ("Subscribe by link…" beside "+ New calendar", shown while subscribing is on here): the link
//   (https:// or webcal://), an optional name (else the source's own) and how often it is read again. The server reads
//   the link at once and makes the calendar with its events; a link it cannot read says why, in the dialog.
// - SubscriptionDialog ("Subscription…" in a subscribed calendar's menu): its host (the link itself is a secret and
//   never comes back), when it was last read and the reason of a failed read, the interval (saved when chosen),
//   Refresh now (at most once a minute) and Replace link (read at once, as on subscribing).
// Both need a connection; the new events arrive through sync, which is woken after each read.
import { useQueryClient } from "@tanstack/react-query";
import { type SubmitEvent, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  createCalendarSubscription,
  refreshCalendarSubscription,
  updateCalendarSubscription,
} from "@/api/generated/sdk.gen";
import type {
  CalendarSubscription,
  CalendarSubscriptionList,
  CalendarSubscriptionResult,
  Problem,
} from "@/api/generated/types.gen";
import { runWrite } from "@/api/write";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/input";
import { syncNow } from "@/sync";

import { subscriptionsKey, useSubscriptions } from "./useSubscriptions";

const LINK_ERRORS = [
  "scheme",
  "credentials",
  "url",
  "address",
  "unreachable",
  "timeout",
  "too_large",
  "redirects",
  "not_found",
  "denied",
  "http",
  "not_calendar",
  "unreadable",
] as const;
type LinkError = (typeof LINK_ERRORS)[number];

function linkError(code: string | null | undefined): LinkError {
  return LINK_ERRORS.find((known) => known === code) ?? "http";
}

function useLinkReason() {
  const { t } = useTranslation();
  return (problem: Problem) => {
    const code = problem.errors?.find((e) => e.pointer === "/url")?.code;
    return code ? t(`subscriptions.error.${linkError(code)}`) : undefined;
  };
}

function useIntervalLabel() {
  const { t } = useTranslation();
  return (minutes: number) =>
    minutes % 60 === 0
      ? t("subscriptions.everyHours", { count: minutes / 60 })
      : t("subscriptions.everyMinutes", { count: minutes });
}

interface SubscribeDialogProps {
  intervals: number[];
  onClose: () => void;
}

export function SubscribeDialog({ intervals, onClose }: SubscribeDialogProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const reasons = useLinkReason();
  const label = useIntervalLabel();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [interval, setEvery] = useState(intervals.includes(60) ? 60 : (intervals[0] ?? 60));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    const result = await runWrite<CalendarSubscriptionResult>({
      name: "calendar_subscribe",
      run: () =>
        createCalendarSubscription({
          body: { url: url.trim(), name: name.trim() || null, interval_minutes: interval },
        }),
      retry: false,
      failure: "inline",
      reasons,
      success: (data) => t("subscriptions.subscribed", { count: data.report?.added ?? 0 }),
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    void client.invalidateQueries({ queryKey: subscriptionsKey });
    syncNow();
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent title={t("subscriptions.subscribeTitle")} closeLabel={t("common.close")}>
        <form className="flex flex-col gap-3" onSubmit={(e) => void submit(e)}>
          <p className="text-[13px]">{t("subscriptions.intro")}</p>
          <Field id="subscription-url" label={t("subscriptions.link")}>
            {(aria) => (
              <Input
                {...aria}
                type="url"
                required
                autoFocus
                inputMode="url"
                placeholder="https://… / webcal://…"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                }}
              />
            )}
          </Field>
          <Field id="subscription-name" label={t("subscriptions.name")}>
            {(aria) => (
              <Input
                {...aria}
                maxLength={100}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                }}
              />
            )}
          </Field>
          <Field id="subscription-interval" label={t("subscriptions.interval")}>
            {(aria) => (
              <Select
                {...aria}
                value={String(interval)}
                onChange={(e) => {
                  setEvery(Number(e.target.value));
                }}
              >
                {intervals.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {label(minutes)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <ul className="list-disc ps-5 text-[13px] text-muted">
            <li>{t("subscriptions.readOnly")}</li>
            <li>{t("subscriptions.secret")}</li>
          </ul>
          {error ? (
            <p role="alert" className="text-[13px] text-danger">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" disabled={busy} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !url.trim()}>
              {busy ? t("subscriptions.reading") : t("subscriptions.subscribe")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface SubscriptionDialogProps {
  calendar: Record<string, unknown>;
  onClose: () => void;
}

export function SubscriptionDialog({ calendar, onClose }: SubscriptionDialogProps) {
  const { t, i18n } = useTranslation();
  const client = useQueryClient();
  const reasons = useLinkReason();
  const label = useIntervalLabel();
  const list = useSubscriptions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [url, setUrl] = useState("");
  const id = String(calendar.id);
  const name = String(calendar.name);
  const subscription = list.data?.subscriptions.find((s) => s.calendar_id === id);
  const when = (value: string | null | undefined) =>
    value ? new Date(value).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" }) : "—";

  function keep(updated: CalendarSubscription) {
    client.setQueryData<CalendarSubscriptionList>(subscriptionsKey, (old) =>
      old ? { ...old, subscriptions: old.subscriptions.map((s) => (s.id === updated.id ? updated : s)) } : old,
    );
  }

  async function act(action: "refresh" | "interval" | "link", value?: number) {
    if (!subscription) return;
    setBusy(true);
    setError(null);
    const path = { id: subscription.id };
    const result = await runWrite<CalendarSubscriptionResult>({
      name: `calendar_subscription_${action}`,
      run: () =>
        action === "refresh"
          ? refreshCalendarSubscription({ path })
          : updateCalendarSubscription({
              path,
              body: action === "interval" ? { interval_minutes: value } : { url: url.trim() },
            }),
      retry: false,
      failure: "inline",
      reasons: (problem) => (problem.status === 429 ? t("subscriptions.tooSoon") : (reasons(problem) ?? undefined)),
      success: (data) =>
        action === "interval"
          ? t("subscriptions.intervalSaved")
          : data.report
            ? data.report.unchanged
              ? t("subscriptions.unchanged")
              : t("subscriptions.refreshed", {
                  added: data.report.added,
                  changed: data.report.changed,
                  removed: data.report.removed,
                })
            : null,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    keep(result.data.subscription);
    if (action !== "interval") syncNow();
    if (action === "link") {
      setReplacing(false);
      setUrl("");
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent title={t("subscriptions.title", { name })} closeLabel={t("common.close")}>
        {list.isPending ? (
          <p className="text-[13px] text-muted">{t("feed.loading")}</p>
        ) : !subscription ? (
          <p role="alert" className="text-[13px] text-danger">
            {t("feed.unavailable")}
          </p>
        ) : (
          <div className="flex flex-col gap-3 text-[13px]">
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-muted">{t("subscriptions.source")}</dt>
              <dd className="font-mono text-xs break-all">{subscription.host}</dd>
              <dt className="text-muted">{t("subscriptions.lastRead")}</dt>
              <dd>{when(subscription.last_success_at)}</dd>
              <dt className="text-muted">{t("subscriptions.nextRead")}</dt>
              <dd>{list.data?.enabled ? when(subscription.next_at) : t("subscriptions.off")}</dd>
            </dl>
            {subscription.last_error ? (
              <p role="status" className="text-danger">
                {t("subscriptions.lastFailed", {
                  when: when(subscription.last_attempt_at),
                  reason: t(`subscriptions.error.${linkError(subscription.last_error)}`),
                })}
              </p>
            ) : null}
            <Field id="subscription-interval-edit" label={t("subscriptions.interval")}>
              {(aria) => (
                <Select
                  {...aria}
                  value={String(subscription.interval_minutes)}
                  disabled={busy}
                  onChange={(e) => {
                    void act("interval", Number(e.target.value));
                  }}
                >
                  {[...new Set([...(list.data?.intervals ?? []), subscription.interval_minutes])]
                    .sort((a, b) => a - b)
                    .map((minutes) => (
                      <option key={minutes} value={minutes}>
                        {label(minutes)}
                      </option>
                    ))}
                </Select>
              )}
            </Field>
            {replacing ? (
              <form
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (url.trim()) void act("link");
                }}
              >
                <Field id="subscription-new-url" label={t("subscriptions.newLink")}>
                  {(aria) => (
                    <Input
                      {...aria}
                      type="url"
                      required
                      autoFocus
                      value={url}
                      onChange={(e) => {
                        setUrl(e.target.value);
                      }}
                    />
                  )}
                </Field>
                <div className="flex gap-2">
                  <Button type="submit" variant="primary" disabled={busy || !url.trim()}>
                    {t("subscriptions.saveLink")}
                  </Button>
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setReplacing(false);
                    }}
                  >
                    {t("common.cancel")}
                  </Button>
                </div>
              </form>
            ) : null}
            <p className="text-muted">{t("subscriptions.readOnly")}</p>
          </div>
        )}
        {error ? (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          {subscription && list.data?.enabled ? (
            <>
              {replacing ? null : (
                <Button
                  disabled={busy}
                  onClick={() => {
                    setReplacing(true);
                  }}
                >
                  {t("subscriptions.replaceLink")}
                </Button>
              )}
              <Button
                variant="primary"
                disabled={busy || Boolean(calendar.archived_at)}
                onClick={() => {
                  void act("refresh");
                }}
              >
                {t("subscriptions.refreshNow")}
              </Button>
            </>
          ) : null}
          <Button disabled={busy} onClick={onClose}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
