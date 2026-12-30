// +++===+++ 2026-12-30 — Hasan Alizada — HAAL-281 (D-168). The way out of an empty day or week, as in Outlook: at the sides of the
// calendar the nearest day before and after it that has something planned; on phones one beside the other at the
// bottom, above the floating "New event". A side with nothing planned has no button. The parent is `relative`.
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import type { BusyDays } from "@/lib/busyDays";
import { cn } from "@/lib/utils";

interface NearestDaysProps extends BusyDays {
  /** The day on the screen: another year is named. */
  date: string;
  onDay: (date: string) => void;
}

export function NearestDays({ previous, next, date, onDay }: NearestDaysProps) {
  const { t, i18n } = useTranslation();
  if (previous === null && next === null) return null;
  const button = (day: string, side: "previous" | "next") => (
    <Button
      onClick={() => {
        onDay(day);
      }}
      className={cn(
        "pointer-events-auto h-auto min-w-0 gap-1.5 px-2 py-1.5 shadow-sm pointer-fine:md:h-auto max-md:flex-1 max-md:basis-0",
        side === "next" && "md:ml-auto",
      )}
    >
      {side === "previous" ? <ChevronLeft aria-hidden /> : null}
      <span className={cn("flex min-w-0 flex-col", side === "previous" ? "text-left" : "text-right")}>
        <span className="text-[11px] font-normal whitespace-normal text-muted">{t(`calendar.free.${side}`)}</span>{" "}
        <span>
          {new Intl.DateTimeFormat(i18n.language, {
            weekday: "short",
            day: "numeric",
            month: "short",
            ...(day.slice(0, 4) === date.slice(0, 4) ? {} : { year: "numeric" }),
            timeZone: "UTC",
          }).format(Date.parse(`${day}T00:00:00Z`))}
        </span>
      </span>
      {side === "next" ? <ChevronRight aria-hidden /> : null}
    </Button>
  );
  return (
    <nav
      aria-label={t("calendar.free.label")}
      className="pointer-events-none absolute inset-x-3 bottom-[max(5.5rem,calc(env(safe-area-inset-bottom)+4.5rem))] z-20 flex items-center gap-2 md:inset-y-0"
    >
      {previous === null ? null : button(previous, "previous")}
      {next === null ? null : button(next, "next")}
    </nav>
  );
}
