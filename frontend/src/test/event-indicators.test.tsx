// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-083, D-72. Day-list rows show a description icon when the description
// has visible text (Markdown stripped) and a paperclip when the event has active attachments (local database); screen
// readers get both, with the repeat flag, as the row's accessible description while its name stays "Details of …".
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { entriesOn } from "@/lib/dayView";
import { localDb } from "@/sync/db";

import { json, me, renderApp, settings, stubApi } from "./fake-api";
import { stubMatchMedia } from "./setup";

const USER = me().id;
const CAL = "0199f000-0000-7000-8000-0000000000c1";
const DAY = "2026-10-22";
let next = 0;

function event(fields: Record<string, unknown>): Record<string, unknown> {
  next += 1;
  return {
    id: `0199f000-0000-7000-8000-${String(next).padStart(12, "0")}`,
    kind: "event",
    container_kind: "calendar",
    container_id: CAL,
    title: "Event",
    color: "brown",
    all_day: true,
    start_date: DAY,
    end_date: DAY,
    start_time: null,
    end_time: null,
    tzid: me().time_zone,
    rrule: null,
    location: null,
    body: null,
    deleted_at: null,
    created_at: "2026-10-01T10:00:00Z",
    ...fields,
  };
}

function attachment(itemId: string, id: string, deleted = false): Record<string, unknown> {
  return {
    id,
    item_id: itemId,
    container_kind: "calendar",
    container_id: CAL,
    file_name: `${id}.pdf`,
    media_type: "application/pdf",
    size_bytes: 1024,
    deleted_at: deleted ? "2026-10-21T10:00:00Z" : null,
  };
}

describe("hasDescription", () => {
  it.each([
    [null, false],
    ["", false],
    ["   \n  ", false],
    ["**  **", false],
    // HAAL-143: markup alone, without parsing the Markdown.
    ["---\n> ", false],
    ["_Ünïcode_", true],
    ["Bring the slides", true],
    ["- [ ] call Bob", true],
  ])("body %j → %s", (body, expected) => {
    const [entry] = entriesOn([event({ body })], DAY, me().time_zone);
    expect(entry?.hasDescription).toBe(expected);
  });
});

describe("indicator icons in the day list", () => {
  it("shows the description and attachment icons and describes them for screen readers", async () => {
    const plain = event({ title: "Plain", body: "   " });
    const noted = event({ title: "Noted", body: "Agenda: *budget*" });
    const files = event({ title: "Files" });
    const both = event({ title: "Both", body: "See the plan", rrule: "FREQ=WEEKLY" });
    const db = await localDb(USER);
    await db.items.bulkPut([plain, noted, files, both]);
    await db.attachments.bulkPut([
      attachment(String(files.id), "a1"),
      attachment(String(both.id), "a2"),
      attachment(String(both.id), "a3"),
      attachment(String(plain.id), "a4", true), // deleted: no paperclip
    ]);
    stubApi({ "GET /me": () => json(me()) });
    renderApp(`/calendar?date=${DAY}`);

    const row = async (title: string) => screen.findByRole("button", { name: `Details of ${title}` });

    const plainRow = await row("Plain");
    expect(within(plainRow).queryByTitle("Has a description")).not.toBeInTheDocument();
    expect(within(plainRow).queryByTitle(/attachment/)).not.toBeInTheDocument();
    expect(plainRow).not.toHaveAttribute("aria-describedby");

    const notedRow = await row("Noted");
    expect(within(notedRow).getByTitle("Has a description")).toBeInTheDocument();
    expect(notedRow).toHaveAccessibleDescription("has a description");

    const filesRow = await row("Files");
    await waitFor(() => {
      expect(within(filesRow).getByTitle("1 attachment")).toBeInTheDocument();
    });
    expect(filesRow).toHaveAccessibleDescription("1 attachment");

    const bothRow = await row("Both");
    await waitFor(() => {
      expect(bothRow).toHaveAccessibleDescription("repeats, has a description, 2 attachments");
    });
    expect(within(bothRow).getByTitle("2 attachments")).toBeInTheDocument();
  });
});

// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-209. A bell for an event with an active reminder, and the icons in every
// view (maintainer decision, 2026-12-03): the day list, the day on the hours, the week (its hours and its all-day row),
// the month and the agenda; in the grids the time and the flags are the event's accessible description.
describe("a bell for a reminder, and the icons in every view", { timeout: 20_000 }, () => {
  afterEach(() => {
    stubMatchMedia(false);
  });

  /** A computer's screen: the month shows its events, not only their number. */
  function screenWidth(width: number): void {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => {
        const min = /min-width:\s*(\d+)px/.exec(query);
        return {
          matches: min ? width >= Number(min[1]) : false,
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(),
        };
      }),
    );
  }

  async function open(path: string, layout: "list" | "hours" = "list") {
    window.localStorage.clear();
    screenWidth(1280);
    const reminded = event({ title: "Reminded", all_day: false, start_time: "10:00", end_time: "11:00" });
    const allDayReminded = event({ title: "Whole day", rrule: "FREQ=WEEKLY" });
    const quiet = event({ title: "Quiet", all_day: false, start_time: "14:00", end_time: "15:00" });
    const db = await localDb(USER);
    await db.calendars.put({ id: CAL, name: "Work", owner_id: USER, deleted_at: null });
    await db.items.bulkPut([reminded, allDayReminded, quiet]);
    await db.reminders.bulkPut([
      { id: "r1", item_id: reminded.id, offset_minutes: 15, deleted_at: null },
      { id: "r2", item_id: allDayReminded.id, all_day_time: "09:00:00", all_day_days_before: 0, deleted_at: null },
      // Deleted: no bell.
      { id: "r3", item_id: quiet.id, offset_minutes: 5, deleted_at: "2026-10-20T10:00:00Z" },
    ]);
    await db.attachments.put(attachment(String(reminded.id), "a1"));
    stubApi({
      "GET /me": () => json(me()),
      "GET /me/settings": () => json(settings({ day_layout: layout })),
    });
    renderApp(path);
    await screen.findByRole("heading", { level: 1, name: /^Calendar:/ });
  }

  // The first one: a weekly event shows on several days of the agenda.
  const details = async (title: string) =>
    (await screen.findAllByRole("button", { name: `Details of ${title}` }))[0] as HTMLElement;

  async function expectMarks() {
    const reminded = await details("Reminded");
    await waitFor(() => {
      expect(within(reminded).getByTitle("Has a reminder")).toBeInTheDocument();
    });
    expect(within(reminded).getByTitle("1 attachment")).toBeInTheDocument();
    expect(reminded).toHaveAccessibleDescription(/has a reminder, 1 attachment$/);
    const whole = await details("Whole day");
    expect(within(whole).getByTitle("Has a reminder")).toBeInTheDocument();
    expect(within(whole).getByTitle("Repeats")).toBeInTheDocument();
    expect(whole).toHaveAccessibleDescription(/repeats, has a reminder$/);
    // The month shows two of the day's three events, "+1 more" for Quiet.
    for (const quiet of screen.queryAllByRole("button", { name: "Details of Quiet" })) {
      expect(within(quiet).queryByTitle("Has a reminder")).not.toBeInTheDocument();
      expect(quiet).not.toHaveAccessibleDescription(/reminder/);
    }
  }

  it("in the day list", async () => {
    await open(`/calendar?date=${DAY}&view=day`);
    await expectMarks();
  });

  it("in the day on the hours", async () => {
    await open(`/calendar?date=${DAY}&view=day`, "hours");
    await expectMarks();
  });

  it("in the week, its hours and its all-day row", async () => {
    await open(`/calendar?date=${DAY}&view=week`);
    await expectMarks();
  });

  it("in the month", async () => {
    await open(`/calendar?date=${DAY}&view=month`);
    await expectMarks();
  });

  it("in the agenda", async () => {
    await open(`/calendar?date=${DAY}&view=agenda`);
    await expectMarks();
  });
});
