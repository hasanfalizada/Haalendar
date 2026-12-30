// +++===+++ 2026-12-30 — Hasan Alizada — HAAL-281 (D-168). The nearest days with something planned around an empty day or week.
import { describe, expect, it } from "vitest";

import { addDays } from "./datetime";
import { nearestBusyDays } from "./busyDays";
import { entriesOn } from "./dayView";

const TZ = "Asia/Baku";
const DAY = "2026-10-28";
const event = (over: Record<string, unknown>) => ({
  id: "e",
  kind: "event",
  title: "E",
  tzid: TZ,
  all_day: true,
  start_date: DAY,
  end_date: over.start_date ?? DAY,
  start_time: null,
  end_time: null,
  rrule: null,
  deleted_at: null,
  ...over,
});
const nearest = (rows: Record<string, unknown>[], dues: string[] = [], first = DAY, last = first, tz = TZ) =>
  nearestBusyDays(rows, dues, first, last, tz);

describe("nearestBusyDays", () => {
  it("finds nothing without events and leaves out deleted ones", () => {
    expect(nearest([])).toEqual({ previous: null, next: null });
    expect(nearest([event({ start_date: "2026-10-30", deleted_at: "2026-10-01T00:00:00Z" })])).toEqual({
      previous: null,
      next: null,
    });
  });

  it("takes the closest one-off events at any distance, an event of several days by its near end", () => {
    const rows = [
      event({ start_date: "2001-01-01" }),
      event({ start_date: "2026-10-20", end_date: "2026-10-24" }),
      event({ start_date: "2050-05-05", end_date: "2050-05-09" }),
    ];
    expect(nearest(rows)).toEqual({ previous: "2026-10-24", next: "2050-05-05" });
  });

  it("counts due dates and looks outside the whole week", () => {
    const week = ["2026-10-26", "2026-11-01"] as const;
    expect(nearest([event({ start_date: "2026-11-09" })], ["2026-11-02", "2026-10-25"], ...week)).toEqual({
      previous: "2026-10-25",
      next: "2026-11-02",
    });
  });

  it("expands series around the day, without excluded dates and past the end of the series", () => {
    const weekly = event({
      start_date: "2026-10-06",
      rrule: "FREQ=WEEKLY;UNTIL=20261110",
      exceptions: ["2026-10-27", "2026-11-03"],
    });
    expect(nearest([weekly])).toEqual({ previous: "2026-10-20", next: "2026-11-10" });
    expect(nearest([weekly], [], "2027-06-01")).toEqual({ previous: "2026-11-10", next: null });
    expect(nearest([weekly], [], "2026-01-01")).toEqual({ previous: null, next: "2026-10-06" });
  });

  it("finds a series rarer than a year, and a one-off closer than it", () => {
    const leap = event({ start_date: "2024-02-29", rrule: "FREQ=YEARLY" });
    expect(nearest([leap])).toEqual({ previous: "2024-02-29", next: "2028-02-29" });
    expect(nearest([leap, event({ start_date: "2027-12-01" })]).next).toBe("2027-12-01");
  });

  it("places timed events on the viewer's days", () => {
    // 23:30 in Berlin is the next day in Baku.
    const late = { all_day: false, start_time: "23:30", end_time: "23:45", tzid: "Europe/Berlin" };
    expect(nearest([event({ ...late, start_date: "2026-10-29" })]).next).toBe("2026-10-30");
    expect(nearest([event({ ...late, start_date: "2026-10-05", rrule: "FREQ=WEEKLY" })])).toEqual({
      previous: "2026-10-27",
      next: "2026-11-03",
    });
  });

  it("agrees with the days the views show", () => {
    const rows = [
      event({ id: "a", start_date: "2026-01-31", rrule: "FREQ=MONTHLY;BYMONTHDAY=31" }),
      event({
        id: "b",
        start_date: "2026-03-03",
        rrule: "FREQ=WEEKLY;INTERVAL=5",
        all_day: false,
        start_time: "02:00",
        end_time: "03:00",
        tzid: "Asia/Tokyo",
      }),
      event({ id: "c", start_date: "2026-06-10", end_date: "2026-06-14" }),
    ];
    const busy = (day: string) => entriesOn(rows, day, TZ).length > 0;
    const walk = (from: string, step: number) => {
      for (let day = addDays(from, step), i = 0; i < 200; day = addDays(day, step), i += 1) if (busy(day)) return day;
      return null;
    };
    for (let day = "2026-04-01"; day < "2026-09-01"; day = addDays(day, 1)) {
      if (!busy(day))
        expect({ day, ...nearest(rows, [], day) }).toEqual({ day, previous: walk(day, -1), next: walk(day, 1) });
    }
  });
});
