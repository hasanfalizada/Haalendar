// +++===+++ 2026-12-06 15:30 +04 — Hasan Alizada — HAAL-240 (FR-CAL-37, D-154). "Subscription link…" in a calendar's
// menu: a read-only address of the calendar for the phone's own calendar, its widgets and the watch. Turned on here,
// shown again at any time, replaced (the old address stops at once) or turned off. "Subscribe" opens the webcal:
// address, which an iPhone, a Mac and Outlook take as a subscription; for Google Calendar (Android) the address is
// copied and added there "From URL". Needs a connection.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { createCalendarFeed, deleteCalendarFeed, getCalendarFeed } from "@/api/generated/sdk.gen";
import type { CalendarFeed } from "@/api/generated/types.gen";
import { ApiError } from "@/api/problem";
import { runWrite } from "@/api/write";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { log } from "@/lib/log";

interface FeedDialogProps {
  calendar: Record<string, unknown>;
  onClose: () => void;
}

const feedKey = (id: string) => ["calendar-feed", id] as const;

export function FeedDialog({ calendar, onClose }: FeedDialogProps) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const id = String(calendar.id);
  const name = String(calendar.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const feed = useQuery({
    queryKey: feedKey(id),
    queryFn: async () => {
      const { data, error: problem } = await getCalendarFeed({ path: { id } });
      if (problem !== undefined) throw new ApiError(problem);
      return data;
    },
    retry: false,
  });

  async function change(action: "on" | "new" | "off") {
    setBusy(true);
    setError(null);
    setCopied(false);
    const success = t(action === "off" ? "feed.turnedOff" : action === "new" ? "feed.replaced" : "feed.turnedOn");
    const result =
      action === "off"
        ? await runWrite({
            name: "calendar_feed_off",
            run: () => deleteCalendarFeed({ path: { id } }),
            retry: false,
            failure: "inline",
            success,
          })
        : await runWrite<CalendarFeed>({
            name: "calendar_feed_on",
            run: () => createCalendarFeed({ path: { id } }),
            retry: false,
            failure: "inline",
            success,
          });
    setBusy(false);
    if (result.ok) client.setQueryData<CalendarFeed>(feedKey(id), result.data ?? { active: false });
    else setError(result.reason);
  }

  const shown = feed.data;
  const url = shown?.url;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent title={t("feed.title", { name })} closeLabel={t("common.close")}>
        <p className="text-[13px]">{t("feed.intro")}</p>
        {feed.isPending ? (
          <p className="text-[13px] text-muted">{t("feed.loading")}</p>
        ) : feed.isError ? (
          <p role="alert" className="text-[13px] text-danger">
            {t("feed.unavailable")}
          </p>
        ) : shown?.active ? (
          <div className="flex flex-col gap-3">
            {url ? (
              <>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    aria-label={t("feed.address")}
                    value={url}
                    className="font-mono text-xs"
                    onFocus={(e) => {
                      e.target.select();
                    }}
                  />
                  <Button
                    aria-label={copied ? t("feed.copied") : t("feed.copy")}
                    onClick={() => {
                      navigator.clipboard.writeText(url).then(
                        () => {
                          setCopied(true);
                        },
                        () => {
                          log.warn("clipboard_unavailable");
                        },
                      );
                    }}
                  >
                    {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                  </Button>
                </div>
                {shown.webcal_url ? (
                  <Button asChild variant="primary" className="self-start">
                    <a href={shown.webcal_url}>{t("feed.subscribe")}</a>
                  </Button>
                ) : null}
                <ul className="list-disc ps-5 text-[13px] text-muted">
                  <li>{t("feed.howApple")}</li>
                  <li>{t("feed.howGoogle")}</li>
                  <li>{t("feed.howRefresh")}</li>
                </ul>
              </>
            ) : (
              <p className="text-[13px] text-muted">{t("feed.hidden")}</p>
            )}
            <p className="text-[13px]">{t("feed.secret")}</p>
          </div>
        ) : (
          <p className="text-[13px] text-muted">{t("feed.none")}</p>
        )}
        {error ? (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          {shown?.active ? (
            <>
              <Button
                variant="danger"
                disabled={busy}
                onClick={() => {
                  void change("off");
                }}
              >
                {t("feed.turnOff")}
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  void change("new");
                }}
              >
                {t("feed.newLink")}
              </Button>
            </>
          ) : shown ? (
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => {
                void change("on");
              }}
            >
              {t("feed.turnOn")}
            </Button>
          ) : null}
          <Button disabled={busy} onClick={onClose}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
