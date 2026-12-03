// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-088. Month view (FR-CAL-26, C-02, wireframe D5, D-76): the weeks the month
// touches (4 to 6) from the user's week start, filling the height. A day shows its events in the day list's order
// ("09:00 Standup", all-day ones by title; an event covering several days on each of them) as many as fit the cell —
// measured, again when the size changes — and "+N more"; days of the neighbouring months are dimmed, today is marked,
// the selected date ringed. An event opens its details card; the day number, the empty space of a cell and "+N more"
// open that day in the day view. On phones (cells about 50 px wide) a cell is one button: up to three colour bars
// and "+N", a tap opens the day.
// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-089. The month's entries come from entriesOnDays (one pass for all days).
// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-090. Drag and drop (D-78): an event onto another day keeps its times (an
// event over several days moves by the days between the cell it was taken from and the one it lands on). Not on
// phones, where a cell is one button.
// +++===+++ 2026-11-24 11:00 +04 — Hasan Alizada — HAAL-121. The due dates of notes and cards (layers, D-122) after a day's events, counted in what fits
// and in "+N more"; on phones a grey bar each.
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useSettings } from "@/api/settings";
import { type DayEntry, dayLabel, entriesOnDays } from "@/lib/dayView";
import type { DueEntry } from "@/lib/dueLayers";
import type { DropTarget } from "@/lib/eventDrag";
import { useEntryTime } from "@/lib/entryTime";
import { useEventMarks } from "@/lib/eventRow";
import { weekdayOrder } from "@/lib/monthGrid";
import { fitInCell } from "@/lib/monthView";
import { itemColorClasses, swatchClasses } from "@/lib/palette";
import { cn } from "@/lib/utils";

import { DropArea } from "./DropArea";
import { type DetailsAnchor, type DragData, EventButton } from "./EventButton";
import { DueChip } from "./DueChip";
import { CalendarDnd } from "./EventDrag";
import { EventIcons } from "./EventRow";

type Row = Record<string, unknown>;

/** Height of one event line in a cell (chip 20 px + gap 4 px) and of the day number above them (24 px + gap 4 px). */
// +++===+++ 2026-11-26 12:40 +04 — Hasan Alizada — HAAL-143 (WCAG 2.5.8, D-127). The chips stay 20 px high but 4 px apart, so
// a 24 px circle around each touches no other target (the spacing exception of the criterion); "+N more" likewise.
const LINE_PX = 24;
const NUMBER_PX = 28;
/** Lines assumed until the cells are measured (and where nothing can be measured, as in tests). */
const DEFAULT_LINES = 3;
const PHONE_BARS = 3;

/** How many event lines fit into a cell of the grid in `ref` with `weeks` rows. */
function useLinesPerCell(weeks: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState(DEFAULT_LINES);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = () => {
      const height = element.clientHeight / weeks;
      if (height > 0) setLines(Math.max(1, Math.floor((height - NUMBER_PX) / LINE_PX)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [weeks]);
  return { ref, lines };
}

interface MonthGridProps {
  weeks: readonly string[][];
  /** The month shown ("YYYY-MM"). */
  month: string;
  /** The selected date. */
  date: string;
  today: string;
  rows: readonly Row[];
  /** The due dates of notes and cards on the given days (layers). */
  duesOn: (days: readonly string[]) => Map<string, DueEntry[]>;
  viewerTz: string;
  anchor: DetailsAnchor;
  /** Phones: a cell is one button with colour bars. */
  compact: boolean;
  /** Opens the day view of a date. */
  onDay: (date: string) => void;
  /** May this event be dragged (its calendar is writable)? */
  canDrag: (entry: DayEntry) => boolean;
  onDrop: (data: DragData, target: DropTarget) => void;
}

export function MonthGrid({
  weeks,
  month,
  date,
  today,
  rows,
  duesOn,
  viewerTz,
  anchor,
  compact,
  onDay,
  canDrag,
  onDrop,
}: MonthGridProps) {
  const { t, i18n } = useTranslation();
  const eventMarks = useEventMarks();
  const time = useEntryTime();
  const { ref, lines } = useLinesPerCell(weeks.length);
  // +++===+++ 2026-11-18 16:37 +04 — Hasan Alizada — HAAL-185. In the order the user chose (D-111).
  const { day_order: by } = useSettings();
  const byDay = useMemo(() => entriesOnDays(rows, weeks.flat(), viewerTz, by), [weeks, rows, viewerTz, by]);
  const duesByDay = useMemo(() => duesOn(weeks.flat()), [duesOn, weeks]);
  const firstWeek = weeks[0] ?? [];

  return (
    <CalendarDnd onDrop={onDrop}>
      <div className="flex h-full min-h-0 flex-col text-xs">
        <div className="grid grid-cols-7 border-b border-line" aria-hidden>
          {weekdayOrder(new Date(Date.parse(`${firstWeek[0] ?? month}T00:00:00Z`)).getUTCDay()).map((weekday) => (
            <span key={weekday} className="truncate px-1 py-1 text-center text-muted">
              {new Intl.DateTimeFormat(i18n.language, { weekday: "short", timeZone: "UTC" }).format(
                Date.UTC(2023, 0, 1 + weekday), // 1 January 2023 was a Sunday
              )}
            </span>
          ))}
        </div>
        <div
          ref={ref}
          className="relative grid min-h-0 flex-1 grid-cols-7 overflow-y-auto"
          style={{ gridTemplateRows: `repeat(${String(weeks.length)}, minmax(5.5rem, 1fr))` }}
        >
          {weeks.flat().map((day) => {
            const entries = byDay.get(day) ?? [];
            const dues = duesByDay.get(day) ?? [];
            const outside = day.slice(0, 7) !== month;
            const label = dayLabel(day, i18n.language);
            const number = (
              <span
                className={cn(
                  "grid size-6 place-items-center rounded-full tabular-nums",
                  day === today && "bg-primary font-semibold text-primary-ink",
                )}
              >
                {Number(day.slice(8, 10))}
              </span>
            );
            const cellClass = cn(
              "flex min-h-0 min-w-0 flex-col gap-1 border-r border-b border-line p-0.5 [&:nth-child(7n)]:border-r-0",
              outside && "bg-surface/60 text-muted",
              day === date && "outline-2 -outline-offset-2 outline-primary",
            );
            if (compact) {
              return (
                <button
                  key={day}
                  type="button"
                  aria-label={t("calendar.month.openDayCount", { date: label, count: entries.length + dues.length })}
                  onClick={() => {
                    onDay(day);
                  }}
                  className={cn(cellClass, "items-center text-left")}
                >
                  {number}
                  {entries.slice(0, PHONE_BARS).map((entry) => (
                    <span
                      key={entry.key}
                      aria-hidden
                      className={cn("h-1.5 w-full rounded-full", swatchClasses(entry.color))}
                    />
                  ))}
                  {dues.slice(0, Math.max(0, PHONE_BARS - entries.length)).map((due) => (
                    <span key={due.key} aria-hidden className="h-1.5 w-full rounded-full bg-muted/50" />
                  ))}
                  {entries.length + dues.length > PHONE_BARS ? (
                    // +++===+++ 2026-11-26 14:10 +04 — Hasan Alizada — HAAL-143 (WCAG 2.5.3, D-127). "+N" is drawn by CSS:
                    // the cell's name already gives the count ("…, 5 events"), and a visible "+2" written as text would
                    // be a label missing from that name.
                    <span
                      aria-hidden
                      data-more={`+${String(entries.length + dues.length - PHONE_BARS)}`}
                      className="text-[10.5px] text-muted before:content-[attr(data-more)]"
                    />
                  ) : null}
                </button>
              );
            }
            const { shown, more } = fitInCell(entries.length + dues.length, lines);
            return (
              <DropArea
                id={`day:${day}`}
                data={{ kind: "day", day }}
                key={day}
                className={cellClass}
                onClick={(event) => {
                  // The empty space of a cell opens the day; its buttons handle their own clicks.
                  if (!(event.target instanceof Element) || !event.target.closest("button")) onDay(day);
                }}
              >
                <button
                  type="button"
                  aria-label={t("calendar.month.openDay", { date: label })}
                  onClick={() => {
                    onDay(day);
                  }}
                  className="w-fit rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  {number}
                </button>
                <ul aria-label={label} className="flex min-w-0 flex-col gap-1">
                  {entries.slice(0, shown).map((entry) => {
                    const id = `month-${day}-${entry.key}`;
                    const start = time.start(entry);
                    const marks = eventMarks(entry);
                    return (
                      <li key={entry.key} className="min-w-0">
                        <EventButton
                          entry={entry}
                          anchor={anchor}
                          describedBy={id}
                          place={day}
                          drag={{ accepts: "day", disabled: !canDrag(entry) }}
                          className={cn(
                            // HAAL-143: the normal text colour, not the dimmed one of a day of the next or previous month (4.1:1 on the tint).
                            "flex h-5 w-full items-center gap-1 rounded-sm pr-1 pl-2 text-left text-fg outline-none focus-visible:ring-2 focus-visible:ring-primary",
                            itemColorClasses(entry.color),
                          )}
                        >
                          {start ? (
                            <span aria-hidden className="shrink-0 text-muted tabular-nums">
                              {start}
                            </span>
                          ) : null}
                          <span className="truncate font-medium">{entry.title || t("calendar.day.noTitle")}</span>
                          <EventIcons entry={entry} marks={marks} size="grid" />
                          <span id={id} className="sr-only">
                            {[time.range(entry), ...marks.flags].join(", ")}
                          </span>
                        </EventButton>
                      </li>
                    );
                  })}
                  {dues.slice(0, Math.max(0, shown - entries.length)).map((due) => (
                    <li key={due.key} className="min-w-0">
                      <DueChip entry={due} variant="chip" />
                    </li>
                  ))}
                </ul>
                {more > 0 ? (
                  <button
                    type="button"
                    aria-label={t("calendar.month.moreOn", { count: more, date: label })}
                    onClick={() => {
                      onDay(day);
                    }}
                    className="h-5 w-fit rounded-sm px-1 text-left font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {t("calendar.month.more", { count: more })}
                  </button>
                ) : null}
              </DropArea>
            );
          })}
        </div>
      </div>
    </CalendarDnd>
  );
}
