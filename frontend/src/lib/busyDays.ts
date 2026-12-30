// +++===+++ 2026-12-30 — Hasan Alizada — HAAL-281 (D-168). The nearest days with something planned before and after an empty day or
// week: events placed as the views place them (the viewer's days, excluded dates left out) and the due dates of the
// layers shown. The caller passes only what the calendar shows, so a hidden calendar never leads to an empty day.
// One-off events and due dates are found at any distance; repeating events are looked for up to about ten years away,
// the nearest month first, so a daily or weekly series costs one short window.
import { occurrences } from "@/atoms/calendar/recurrence";
import { eventDays } from "@/atoms/time/eventDays";
import { addDays } from "@/lib/datetime";
import { exceptionsOf } from "@/lib/dayView";

type Row = Record<string, unknown>;

const FIRST_WINDOW = 31;
const WINDOW = 360;
const WINDOWS = 11;

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** The viewer's days one occurrence of `row` covers; null when the row is not a complete event. */
function daysOf(row: Row, occurrence: string, viewerTz: string): { first: string; last: string } | null {
  const [tzid, startTime, endTime] = [text(row.tzid), text(row.start_time), text(row.end_time)];
  const allDay = row.all_day !== false;
  if (!tzid || (!allDay && (startTime === null || endTime === null))) return null;
  const end = text(row.rrule) ? occurrence : (text(row.end_date) ?? occurrence);
  const days = eventDays(
    { all_day: allDay, start_date: occurrence, end_date: end, start_time: startTime, end_time: endTime, tzid },
    viewerTz,
  );
  return { first: days.first_day, last: days.last_day };
}

export interface BusyDays {
  previous: string | null;
  next: string | null;
}

/**
 * The last day before `first` and the first day after `last` that have an event of `rows` or are in `dueDays`;
 * `first` to `last` are the days on the screen.
 */
export function nearestBusyDays(
  rows: readonly Row[],
  dueDays: Iterable<string>,
  first: string,
  last: string,
  viewerTz: string,
): BusyDays {
  const found: BusyDays = { previous: null, next: null };
  const take = (from: string, to: string) => {
    if (from < first) {
      const day = to < first ? to : addDays(first, -1);
      if (found.previous === null || day > found.previous) found.previous = day;
    }
    if (to > last) {
      const day = from > last ? from : addDays(last, 1);
      if (found.next === null || day < found.next) found.next = day;
    }
  };
  for (const day of dueDays) take(day, day);

  const series: { row: Row; start: string; rrule: string }[] = [];
  for (const row of rows) {
    const start = text(row.start_date);
    if (row.kind !== "event" || row.deleted_at || !start) continue;
    const rrule = text(row.rrule);
    if (rrule) {
      series.push({ row, start, rrule });
      continue;
    }
    const days = daysOf(row, start, viewerTz);
    if (days) take(days.first, days.last);
  }

  /** Takes the series' days whose stored date is from `from` to `to` (the viewer's day may be one off). */
  const expand = (from: string, to: string) => {
    for (const { row, start, rrule } of series) {
      if (start > to) continue;
      let dates: string[];
      try {
        dates = occurrences({ start_date: start, rrule, exceptions: exceptionsOf(row), from, to });
      } catch {
        continue; // a rule this version cannot expand: the views leave it out too
      }
      for (const date of dates) {
        const days = daysOf(row, date, viewerTz);
        if (days) take(days.first, days.last);
      }
    }
  };
  if (series.length === 0) return found;
  const earliest = series.reduce((least, { start }) => (start < least ? start : least), first);
  // A day found closer than the window's far side cannot be beaten by a later window; one day of margin for the zones.
  let edge = addDays(last, -1);
  for (let i = 0; i < WINDOWS && (found.next === null || found.next >= addDays(edge, -1)); i += 1) {
    const to = addDays(edge, i === 0 ? FIRST_WINDOW : WINDOW);
    expand(edge, to);
    edge = to;
  }
  edge = addDays(first, 1);
  for (
    let i = 0;
    i < WINDOWS && edge >= earliest && (found.previous === null || found.previous <= addDays(edge, 1));
    i += 1
  ) {
    const from = addDays(edge, i === 0 ? -FIRST_WINDOW : -WINDOW);
    expand(from, edge);
    edge = from;
  }
  return found;
}
