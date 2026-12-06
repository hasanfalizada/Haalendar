// +++===+++ 2026-12-06 17:00 +04 — Hasan Alizada — HAAL-243 (D-155). The History panel, as in Photoshop: the steps of
// this tab, the newest at the top — the undone ones (greyed) above "You are here", the done ones below — each with its
// page and how long ago. A click undoes or redoes every step up to it. Opened from the account menu, with Alt+H, and
// by Ctrl/Cmd+Z when the latest step is older than 10 minutes or of another page: then the panel asks about that step.
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import i18n from "@/i18n";
import {
  labelText,
  redoTo,
  subscribeUndo,
  subscribeUndoHistoryOpen,
  undo,
  undoHistory,
  undoTo,
  UNDO_LIMIT,
  type UndoStep,
} from "@/lib/undo";
import { cn } from "@/lib/utils";

const AREAS: Record<string, string> = {
  calendar: "nav.calendar",
  todo: "nav.todo",
  kanban: "nav.kanban",
  trash: "nav.trash",
  settings: "nav.settings",
  admin: "nav.users",
};

/** "5 minutes ago", "1 hour ago"; a step kept from before HAAL-243 has no time. */
function ago(at: number | undefined, now: number): string {
  if (at === undefined) return i18n.t("undo.history.earlier");
  const minutes = Math.round((at - now) / 60_000);
  const format = new Intl.RelativeTimeFormat(i18n.language, { numeric: "auto" });
  if (Math.abs(minutes) < 1) return format.format(0, "minute");
  if (Math.abs(minutes) < 60) return format.format(minutes, "minute");
  if (Math.abs(minutes) < 60 * 24) return format.format(Math.round(minutes / 60), "hour");
  return format.format(Math.round(minutes / (60 * 24)), "day");
}

export function UndoHistoryDialog() {
  const { t } = useTranslation();
  const history = useSyncExternalStore(subscribeUndo, undoHistory);
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(
    () =>
      subscribeUndoHistoryOpen((stepId) => {
        setAsked(stepId);
        setNow(Date.now());
        setOpen(true);
      }),
    [],
  );

  const area = (step: UndoStep) => {
    const key = step.area === undefined ? undefined : AREAS[step.area];
    return key ? t(key as "nav.calendar") : "";
  };
  const meta = (step: UndoStep) => [area(step), ago(step.at, now)].filter(Boolean).join(" · ");
  const askedStep = asked ? history.done.find((step) => step.id === asked) : undefined;
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };

  const row = (step: UndoStep, undone: boolean) => (
    <li key={step.id}>
      <button
        type="button"
        disabled={busy}
        aria-label={t(undone ? "undo.history.redoTo" : "undo.history.undoTo", { label: labelText(step.label) })}
        onClick={() => {
          setAsked(null);
          void run(() => (undone ? redoTo(step.id) : undoTo(step.id)));
        }}
        className={cn(
          "flex w-full flex-col items-start rounded-sm px-2 py-1.5 text-left hover:bg-surface disabled:opacity-60",
          undone && "text-muted",
          step.id === asked && "bg-surface ring-1 ring-line",
        )}
      >
        <span className={cn("text-[13px] first-letter:uppercase", undone && "line-through")}>
          {labelText(step.label)}
        </span>
        <span className="text-xs text-muted">{meta(step)}</span>
      </button>
    </li>
  );

  const empty = history.done.length === 0 && history.undone.length === 0;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setAsked(null);
        setOpen(next);
      }}
    >
      <DialogContent title={t("undo.history.title")} closeLabel={t("common.close")}>
        {askedStep ? (
          <div role="alert" className="flex flex-col gap-2 rounded-sm border border-line p-3 text-[13px]">
            <p>{t("undo.history.ask", { label: labelText(askedStep.label), when: meta(askedStep) })}</p>
            <Button
              variant="primary"
              className="self-start"
              disabled={busy}
              onClick={() => {
                void run(() => undo(askedStep.id)).then(() => {
                  setAsked(null);
                  setOpen(false);
                });
              }}
            >
              {t("undo.history.undoIt")}
            </Button>
          </div>
        ) : null}
        {empty ? (
          <p className="text-[13px] text-muted">{t("undo.history.empty")}</p>
        ) : (
          <>
            <p className="text-[13px] text-muted">{t("undo.history.intro")}</p>
            <ol aria-label={t("undo.history.title")} className="flex max-h-[50vh] flex-col overflow-auto">
              {[...history.undone].map((step) => row(step, true))}
              <li aria-current="step" className="my-1 flex items-center gap-2 text-xs font-medium text-primary">
                <span className="h-px flex-1 bg-primary" aria-hidden />
                {t("undo.history.here")}
                <span className="h-px flex-1 bg-primary" aria-hidden />
              </li>
              {[...history.done].reverse().map((step) => row(step, false))}
            </ol>
          </>
        )}
        <p className="text-xs text-muted">{t("undo.history.kept", { count: UNDO_LIMIT })}</p>
        <DialogFooter>
          <Button
            onClick={() => {
              setAsked(null);
              setOpen(false);
            }}
          >
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
