// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-089. The inside of an event row (taken out of the day list for the agenda):
// the time ("All day", "09:00–09:30", "Until 02:00", "From 22:00"), the title with the repeat, description and
// attachment icons (HAAL-083, D-72), the place, and the flags for screen readers under `flagsId`.
// +++===+++ 2026-11-18 21:44 +04 — Hasan Alizada — HAAL-186. With a mouse from 768 px (D-53) the place follows the
// title on the same line, so a row is one line high; on touch it stays under the title.
// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-209. The icons (EventIcons) with a bell for a reminder, also in the grids
// of the day and week hours, the all-day row and the month, smaller there.
import { Bell, FileText, MapPin, Paperclip, Repeat } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { DayEntry } from "@/lib/dayView";
import { useEntryTime } from "@/lib/entryTime";
import type { EventMarks } from "@/lib/eventRow";
import { cn } from "@/lib/utils";

interface EventIconsProps {
  entry: DayEntry;
  marks: EventMarks;
  /** `grid`: smaller, for the hours, the all-day row and the month. */
  size?: "row" | "grid";
}

/** Repeats, has a reminder, has a description, has attachments: what the event has, after its title. */
export function EventIcons({ entry, marks, size = "row" }: EventIconsProps) {
  const { t } = useTranslation();
  const icon = cn("text-muted", size === "row" ? "size-3.5" : "size-3");
  const shown = [
    entry.recurring ? { key: "repeats", title: t("calendar.day.repeats"), Icon: Repeat } : null,
    marks.reminder ? { key: "reminder", title: t("calendar.day.hasReminder"), Icon: Bell } : null,
    entry.hasDescription ? { key: "description", title: t("calendar.day.hasDescription"), Icon: FileText } : null,
    marks.attachments > 0
      ? { key: "attachments", title: t("calendar.details.attachments", { count: marks.attachments }), Icon: Paperclip }
      : null,
  ].filter((mark) => mark !== null);
  return shown.map(({ key, title, Icon }) => (
    <span key={key} title={title} data-mark={key} className="shrink-0">
      <Icon className={icon} aria-hidden />
    </span>
  ));
}

interface EventRowBodyProps {
  entry: DayEntry;
  marks: EventMarks;
  flagsId: string;
}

export function EventRowBody({ entry, marks, flagsId }: EventRowBodyProps) {
  const { t } = useTranslation();
  const { range } = useEntryTime();
  const { flags } = marks;
  return (
    <>
      <span className="w-28 shrink-0 text-muted tabular-nums">{range(entry)}</span>
      <span className="flex min-w-0 flex-1 flex-col pointer-fine:md:flex-row pointer-fine:md:flex-wrap pointer-fine:md:items-baseline pointer-fine:md:gap-x-3">
        <span className="flex items-center gap-1.5 font-medium wrap-anywhere">
          {entry.title || t("calendar.day.noTitle")}
          <EventIcons entry={entry} marks={marks} />
        </span>
        {entry.location ? (
          <span className="flex items-center gap-1 text-xs text-muted wrap-anywhere">
            <MapPin className="size-3 shrink-0" aria-hidden />
            {entry.location}
          </span>
        ) : null}
      </span>
      {flags.length > 0 ? (
        <span id={flagsId} className="sr-only">
          {flags.join(", ")}
        </span>
      ) : null}
    </>
  );
}
