// +++===+++ 2026-10-25 — Hasan Alizada — HAAL-068. "N overdue events" under the mini month (FR-CAL-17, F-32, D-68):
// counted from the local rows (offline, follows every change), hidden at zero, announced politely when the number
// changes. "Today" is re-read every minute and when the tab comes back, so the count moves on at midnight by itself.
// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-210. Shown only when the user turned it on in the settings
// (`overdue_counter`, off by default, D-137): as in Outlook, past events stay without a warning.
import { AlertCircle } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useSettings } from "@/api/settings";
import { overdueCount } from "@/lib/overdue";
import { useToday } from "@/lib/useToday";

export function OverdueCounter(props: { rows: readonly Record<string, unknown>[]; viewerTz: string }) {
  const { overdue_counter: shown } = useSettings();
  return shown ? <OverdueCount {...props} /> : null;
}

/** The counter itself, whatever the setting says. */
export function OverdueCount({ rows, viewerTz }: { rows: readonly Record<string, unknown>[]; viewerTz: string }) {
  const { t } = useTranslation();
  const today = useToday(viewerTz);
  const count = overdueCount(rows, today, viewerTz);
  return (
    <p aria-live="polite" className="mt-3 min-h-5 text-[13px]">
      {count > 0 ? (
        <span className="inline-flex items-center gap-1.5 font-medium text-danger">
          <AlertCircle className="size-4 shrink-0" aria-hidden />
          {t("calendar.overdue", { count })}
        </span>
      ) : null}
    </p>
  );
}
