// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-087. Week view (FR-CAL-25, C-01, wireframe D4, D-75): 7 day columns from
// the user's week start; on top a row of all-day events (a chip on every day an event covers); below a 24-hour grid
// (48 px an hour) with the timed events by time, overlapping ones side by side (layoutDay), events over midnight cut
// at the day's edge as in the day list. Today's column is marked and carries the current-time line, moved every
// minute. On opening a week the grid scrolls to an hour before now when today is in it, otherwise to 08:00. An event
// opens the same details card as in the day list (popover next to it; on phones the page's sheet). The same narrow
// grid on phones (titles cut). Each day is a list for screen readers ("Tuesday, October 27, 2026"); an event's name is
// "Details of <title>", its time is its description.
// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-089. The week's entries come from entriesOnDays (one pass for all days).
// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-090. Drag and drop (D-78): a timed event onto any day's time column (new
// start in 15-minute steps), an all-day event along the all-day row; a part that continues from an earlier day and
// events the user may not change stay put.
// +++===+++ 2026-10-30 — Hasan Alizada — HAAL-124. The "Notes & cards" panel (`aside`) sits beside the grid inside its
// drag context, so a note or card is dropped onto a time column or the all-day row (`onSchedule`, D-99).
// +++===+++ 2026-11-24 11:00 +04 — Hasan Alizada — HAAL-121. The due dates of notes and cards (layers, D-122) in the all-day row after the all-day
// events, their time before the title: never on the hours, a due date has no length.
// +++===+++ 2026-11-25 11:40 +04 — Hasan Alizada — HAAL-195. The all-day row folds as in Outlook (D-124): a day shows 3
// all-day events and due dates and "+N more" (all 4 when there are 4, never "+1 more"), so the hours stay in sight; the
// arrow at "all day", or a "+N more", opens the whole row for every day, and closes it again (remembered on the device);
// an open row scrolls past 40 % of the view. The same grid shows one day: the day view's hours (`days` of one date, no
// row of day names — the page's header names the day).
// +++===+++ 2026-11-26 12:40 +04 — Hasan Alizada — HAAL-143 (WCAG 2.5.8, D-127). The all-day chips are 4 px apart, so a 24 px
// circle around each touches no other target. The timed events keep their size on the hours: the length of an event
// is what the grid shows (the "essential" exception); the day list offers the same events as large rows.
// +++===+++ 2026-12-30 — Hasan Alizada — HAAL-281 (D-168). One day with nothing on the hours says so: its hours are a shade darker
// under a short line that stays while they scroll and takes no click or drop. `nearest`: the buttons to the nearest
// days with something planned, over the hours.
import { ChevronDown, ChevronUp } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useSettings } from "@/api/settings";
import { type DayEntry, clockText, dayLabel, entriesOnDays } from "@/lib/dayView";
import type { DueEntry } from "@/lib/dueLayers";
import { itemColorClasses } from "@/lib/palette";
import { useEntryTime } from "@/lib/entryTime";
import { useEventMarks } from "@/lib/eventRow";
import type { OpenDetails } from "@/lib/openDetails";
import { cn } from "@/lib/utils";
import type { DropTarget } from "@/lib/eventDrag";
import { DAY_MINUTES, hourHeight, layoutDay, minMinutesAt } from "@/lib/weekView";

import { DropArea } from "./DropArea";
import { type DetailsAnchor, type DragData, EventButton } from "./EventButton";
import { DueChip } from "./DueChip";
import { CalendarDnd } from "./EventDrag";
import { EventIcons } from "./EventRow";

type Row = Record<string, unknown>;

/** All-day entries a day shows while the row is folded. */
export const ALL_DAY_SHOWN = 3;
const ALL_DAY_KEY = "haalendar.calendar.allDay";

function storedAllDayOpen(): boolean {
  try {
    return window.localStorage.getItem(ALL_DAY_KEY) === "open";
  } catch {
    return false;
  }
}

function storeAllDayOpen(open: boolean): void {
  try {
    window.localStorage.setItem(ALL_DAY_KEY, open ? "open" : "closed");
  } catch {
    // Blocked storage: the row's state lasts for this page only.
  }
}

/** Minutes after midnight now in `timeZone`, moved every minute. */
function useMinuteOfDay(timeZone: string): number {
  const read = () => {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date())
      .reduce<Record<string, string>>((acc, part) => ({ ...acc, [part.type]: part.value }), {});
    return Number(parts.hour) * 60 + Number(parts.minute);
  };
  const [minute, setMinute] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => {
      setMinute(read());
    }, 60_000);
    return () => {
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read depends on timeZone only
  }, [timeZone]);
  return minute;
}

interface WeekGridProps {
  days: readonly string[];
  rows: readonly Row[];
  /** The due dates of notes and cards on the given days (layers). */
  duesOn: (days: readonly string[]) => Map<string, DueEntry[]>;
  viewerTz: string;
  today: string;
  /** The open card. */
  open: OpenDetails | null;
  onOpen: (entry: DayEntry, place: string) => void;
  onClose: (entry: DayEntry, place: string) => void;
  /** Details next to the event (popover); false on phones, where the page shows them in a sheet. */
  inPopover: boolean;
  details: (entry: DayEntry) => ReactNode;
  /** The calendar's area the card stays inside. */
  boundary: Element | null;
  /** May this event be dragged (its calendar is writable)? */
  canDrag: (entry: DayEntry) => boolean;
  onDrop: (data: DragData, target: DropTarget) => void;
  /** Beside the grid, in its drag context (the Notes & cards panel). */
  aside?: ReactNode;
  onSchedule?: (source: Row, target: DropTarget) => void;
  /** The events are read: an empty day may say so. */
  loaded: boolean;
  /** An empty day or week: the way to the nearest days with something planned. */
  nearest?: ReactNode;
}

export function WeekGrid({
  days,
  rows,
  duesOn,
  viewerTz,
  today,
  open,
  onOpen,
  onClose,
  inPopover,
  details,
  boundary,
  canDrag,
  onDrop,
  aside,
  onSchedule,
  loaded,
  nearest,
}: WeekGridProps) {
  const { t, i18n } = useTranslation();
  const eventMarks = useEventMarks();
  // +++===+++ 2026-11-18 16:37 +04 — Hasan Alizada — HAAL-185. The all-day row in the order the user chose (D-111); the
  // timed events are laid out by their hours.
  // +++===+++ 2026-12-03 — Hasan Alizada — HAAL-211. The hours at the scale the user chose (D-138); fit follows the
  // height the hours have.
  const { time_format: timeFormat, day_order: by, time_scale: scale } = useSettings();
  const now = useMinuteOfDay(viewerTz);
  const scroller = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState<number | null>(null);
  useEffect(() => {
    const box = scroller.current;
    if (scale !== "fit" || !box) return;
    const measure = () => {
      setVisible(box.clientHeight || null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => {
      observer.disconnect();
    };
  }, [scale]);
  const hourPx = hourHeight(scale, visible);
  const minutePx = hourPx / 60;
  const minMinutes = minMinutesAt(hourPx);
  // A low hour shows every second label, so they do not run into each other.
  const labelEvery = hourPx < 16 ? 2 : 1;
  const week = useMemo(() => {
    const byDay = entriesOnDays(rows, days, viewerTz, by);
    const duesByDay = duesOn(days);
    return days.map((day) => {
      const entries = byDay.get(day) ?? [];
      return {
        day,
        allDay: entries.filter((entry) => entry.allDay),
        dues: duesByDay.get(day) ?? [],
        timed: layoutDay(entries, minMinutes),
      };
    });
  }, [days, rows, viewerTz, by, duesOn, minMinutes]);
  const hasToday = days.includes(today);
  const [allDayOpen, setAllDayOpen] = useState(storedAllDayOpen);
  const toggleAllDay = (open: boolean) => {
    storeAllDayOpen(open);
    setAllDayOpen(open);
  };
  // A day folds only what is more than one entry past the limit: "+1 more" would take the room of the one it hides.
  const folds = week.some(({ allDay, dues }) => allDay.length + dues.length > ALL_DAY_SHOWN + 1);

  // A new week (or a new scale) opens an hour before now (this week) or at 08:00; re-renders keep the scroll.
  const firstDay = days[0];
  useEffect(() => {
    const top = hasToday ? Math.max(0, now - 60) * minutePx : 8 * hourPx;
    if (scroller.current) scroller.current.scrollTop = top;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the week or the scale changes
  }, [firstDay, scale]);

  const { range: time } = useEntryTime();
  const anchor: DetailsAnchor = { open, onOpen, onClose, inPopover, details, boundary };

  const single = days.length === 1;
  const [shownDay] = week;
  const freeHours = single && loaded && shownDay?.timed.length === 0;
  const freeDay = freeHours && shownDay.allDay.length + shownDay.dues.length === 0;
  const columns = single
    ? "grid grid-cols-[2.75rem_minmax(0,1fr)] md:grid-cols-[3.5rem_minmax(0,1fr)]"
    : "grid grid-cols-[2.75rem_repeat(7,minmax(0,1fr))] md:grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]";
  return (
    <CalendarDnd minutePx={minutePx} onDrop={onDrop} {...(onSchedule ? { onSchedule } : {})}>
      <div className="flex h-full min-h-0">
        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col text-xs">
          <div className={cn(columns, "border-b border-line", single && "hidden")} aria-hidden>
            <span />
            {days.map((day) => {
              const date = new Date(Date.parse(`${day}T00:00:00Z`));
              return (
                <div
                  key={day}
                  className={cn("border-l border-line px-0.5 py-1 text-center", day === today && "text-primary")}
                >
                  <span className="block truncate text-muted">
                    {new Intl.DateTimeFormat(i18n.language, { weekday: "short", timeZone: "UTC" }).format(date)}
                  </span>
                  <span className="block text-base font-semibold tabular-nums">{date.getUTCDate()}</span>
                </div>
              );
            })}
          </div>
          {/* +++===+++ 2026-12-03 — Hasan Alizada — HAAL-212. `relative`: the row is the box of the hidden "All day" of
              its events (sr-only, placed absolutely); without it they took the calendar's main area and gave it a
              third scroll bar once the open row held many events. */}
          <div
            data-testid="all-day-row"
            className={cn(
              columns,
              "relative shrink-0 border-b border-line",
              allDayOpen && folds && "max-h-[40%] overflow-y-auto",
            )}
          >
            {folds ? (
              <button
                type="button"
                aria-expanded={allDayOpen}
                aria-label={t(allDayOpen ? "calendar.week.showFewer" : "calendar.week.showAll")}
                title={t(allDayOpen ? "calendar.week.showFewer" : "calendar.week.showAll")}
                onClick={() => {
                  toggleAllDay(!allDayOpen);
                }}
                className="flex items-start justify-end gap-0.5 self-start pt-1 pr-1 text-right pointer-coarse:min-h-11 text-[10.5px] text-muted outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-primary"
              >
                {t("calendar.week.allDay")}
                {allDayOpen ? (
                  <ChevronUp className="size-3 shrink-0" aria-hidden />
                ) : (
                  <ChevronDown className="size-3 shrink-0" aria-hidden />
                )}
              </button>
            ) : (
              <span className="self-center pr-1 text-right text-[10.5px] text-muted">{t("calendar.week.allDay")}</span>
            )}
            {week.map(({ day, allDay, dues }) => {
              const total = allDay.length + dues.length;
              const shown = allDayOpen || total <= ALL_DAY_SHOWN + 1 ? total : ALL_DAY_SHOWN;
              return (
                <DropArea
                  as="ul"
                  id={`allday:${day}`}
                  data={{ kind: "allday", day }}
                  data-week-grid
                  key={day}
                  aria-label={t("calendar.week.allDayOf", { date: dayLabel(day, i18n.language) })}
                  className="flex min-h-8 min-w-0 flex-col gap-1 border-l border-line p-0.5"
                >
                  {allDay.slice(0, shown).map((entry) => {
                    const id = `week-${day}-${entry.key}`;
                    const marks = eventMarks(entry);
                    return (
                      <li key={entry.key} className="min-w-0">
                        <EventButton
                          entry={entry}
                          anchor={anchor}
                          describedBy={id}
                          place={day}
                          drag={{ accepts: "allday", disabled: !canDrag(entry) }}
                          className={cn(
                            "flex w-full items-center gap-0.5 rounded-sm py-0.5 pr-1 pl-2 text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-primary",
                            itemColorClasses(entry.color),
                          )}
                        >
                          <span className="min-w-0 truncate">{entry.title || t("calendar.day.noTitle")}</span>
                          <EventIcons entry={entry} marks={marks} size="grid" />
                          <span id={id} className="sr-only">
                            {[time(entry), ...marks.flags].join(", ")}
                          </span>
                        </EventButton>
                      </li>
                    );
                  })}
                  {dues.slice(0, Math.max(0, shown - allDay.length)).map((due) => (
                    <li key={due.key} className="min-w-0">
                      <DueChip entry={due} variant="chip" />
                    </li>
                  ))}
                  {shown < total ? (
                    <li className="min-w-0">
                      <button
                        type="button"
                        aria-label={t("calendar.week.moreOn", {
                          count: total - shown,
                          date: dayLabel(day, i18n.language),
                        })}
                        onClick={() => {
                          toggleAllDay(true);
                        }}
                        className="w-full truncate rounded-sm px-1 py-0.5 text-left font-medium text-muted outline-none hover:bg-surface hover:text-fg focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        {t("calendar.week.more", { count: total - shown })}
                      </button>
                    </li>
                  ) : null}
                </DropArea>
              );
            })}
          </div>
          <div className="relative min-h-0 flex-1">
            <div ref={scroller} className="relative h-full overflow-y-auto">
              <div className={columns} style={{ height: 24 * hourPx }} data-hour-px={hourPx}>
                <div className="relative" aria-hidden>
                  {Array.from({ length: 23 }, (_, i) => i + 1)
                    .filter((hour) => hour % labelEvery === 0)
                    .map((hour) => (
                      <span
                        key={hour}
                        className="absolute right-1 -translate-y-1/2 text-[10.5px] text-muted tabular-nums"
                        style={{ top: hour * hourPx }}
                      >
                        {clockText(`${String(hour).padStart(2, "0")}:00`, i18n.language, timeFormat)}
                      </span>
                    ))}
                </div>
                {week.map(({ day, timed }) => (
                  <DropArea
                    as="ol"
                    id={`time:${day}`}
                    data={{ kind: "time", day }}
                    data-week-grid
                    key={day}
                    aria-label={dayLabel(day, i18n.language)}
                    className={cn(
                      "relative border-l border-line",
                      day === today && "bg-primary-tint/30",
                      freeHours && "bg-surface-2",
                    )}
                    style={{
                      backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${String(hourPx - 1)}px, var(--color-line) ${String(hourPx - 1)}px, var(--color-line) ${String(hourPx)}px)`,
                    }}
                  >
                    {timed.map((block) => {
                      const id = `week-${day}-${block.entry.key}`;
                      const marks = eventMarks(block.entry);
                      const height = Math.max(block.end - block.start, minMinutes) * minutePx;
                      return (
                        <li
                          key={block.entry.key}
                          className="absolute px-px"
                          style={{
                            top: block.start * minutePx,
                            height: Math.min(height, (DAY_MINUTES - block.start) * minutePx),
                            left: `${String((block.column / block.columns) * 100)}%`,
                            width: `${String(100 / block.columns)}%`,
                          }}
                        >
                          <EventButton
                            entry={block.entry}
                            anchor={anchor}
                            describedBy={id}
                            place={day}
                            drag={{ accepts: "time", disabled: block.entry.continues || !canDrag(block.entry) }}
                            className={cn(
                              "flex size-full flex-col overflow-hidden rounded-sm py-0.5 pr-1 pl-2 text-left leading-tight outline-none focus-visible:ring-2 focus-visible:ring-primary",
                              itemColorClasses(block.entry.color),
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-0.5">
                              <span className="truncate font-medium">
                                {block.entry.title || t("calendar.day.noTitle")}
                              </span>
                              <EventIcons entry={block.entry} marks={marks} size="grid" />
                            </span>
                            <span id={id} className={cn("truncate text-muted", height < 36 && "sr-only")}>
                              {time(block.entry)}
                              {marks.flags.length > 0 ? (
                                <span className="sr-only">, {marks.flags.join(", ")}</span>
                              ) : null}
                            </span>
                          </EventButton>
                        </li>
                      );
                    })}
                    {day === today ? (
                      <li
                        aria-hidden
                        data-testid="now-line"
                        className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-danger"
                        style={{ top: now * minutePx }}
                      >
                        <span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-danger" />
                      </li>
                    ) : null}
                  </DropArea>
                ))}
              </div>
            </div>
            {freeHours ? (
              <p className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center px-3 text-center">
                <span className="rounded-full border border-line bg-bg px-3 py-1 text-[13px] text-muted shadow-sm">
                  {t(freeDay ? "calendar.day.emptyTitle" : "calendar.free.hours")}
                </span>
              </p>
            ) : null}
            {/* Beside the hours' labels, not over them. */}
            <div className="pointer-events-none absolute inset-y-0 right-0 left-11 md:left-14">{nearest}</div>
          </div>
        </div>
        {aside}
      </div>
    </CalendarDnd>
  );
}
