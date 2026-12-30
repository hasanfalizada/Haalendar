// +++===+++ 2026-12-30 — Hasan Alizada — HAAL-281 (D-168). A day with nothing on the hours says so; a day or a week with nothing at all
// leads to the nearest days with something planned, of what the calendar shows.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { localDb } from "@/sync/db";

import { json, me, renderApp, settings, stubApi } from "./fake-api";

const USER = me().id;
const OWN = "0199f000-0000-7000-8000-0000000000c1";

const event = (id: string, date: string, over: Record<string, unknown> = {}) => ({
  id,
  title: id,
  kind: "event",
  container_kind: "calendar",
  container_id: OWN,
  deleted_at: null,
  version: 1,
  tzid: me().time_zone,
  color: "blue",
  priority: "medium",
  location: null,
  body: null,
  rrule: null,
  all_day: true,
  start_date: date,
  end_date: date,
  start_time: null,
  end_time: null,
  ...over,
});

async function open(
  path: string,
  rows: Record<string, unknown>[],
  layout: "list" | "hours" = "hours",
  hidden: ("note_due" | "card_due")[] = [],
) {
  const db = await localDb(USER);
  await db.items.clear();
  await db.calendars.put({ id: OWN, name: "Work", owner_id: USER, deleted_at: null });
  await db.items.bulkPut(rows);
  stubApi({
    "GET /me": () => json(me()),
    "GET /me/settings": () => json(settings({ day_layout: layout, hidden_layers: hidden })),
  });
  const { router } = renderApp(path);
  await screen.findByRole("heading", { level: 1, name: /^Calendar:/ });
  return { router, user: userEvent.setup() };
}

const FREE = "Nothing planned at set times";
const EMPTY = "Nothing planned for this day";
const nearest = () => screen.queryByRole("navigation", { name: "Nearest planned days" });

describe("empty hours, days and weeks", { timeout: 15_000 }, () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("says that nothing stands on the hours when a day has only all-day events", async () => {
    await open("/calendar?date=2026-10-28", [event("Trip", "2026-10-28"), event("Later", "2026-11-05")]);
    expect(await screen.findByText(FREE)).toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
    expect(nearest()).not.toBeInTheDocument();
  });

  it("says nothing with an event on the hours", async () => {
    const timed = { all_day: false, start_time: "10:00", end_time: "11:00" };
    await open("/calendar?date=2026-10-28", [event("Call", "2026-10-28", timed)]);
    await screen.findByRole("button", { name: "Details of Call" });
    expect(screen.queryByText(FREE)).not.toBeInTheDocument();
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
  });

  it.each(["hours", "list"] as const)("leads from an empty day to the nearest planned ones (%s)", async (layout) => {
    const { router, user } = await open(
      "/calendar?date=2026-10-28",
      [
        event("Before", "2026-10-20"),
        event("After", "2027-01-05"),
        {
          ...event("Note", "2026-11-03"),
          kind: "note",
          container_kind: "note",
          start_date: null,
          due_date: "2026-11-03",
        },
      ],
      layout,
    );
    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    const nav = await screen.findByRole("navigation", { name: "Nearest planned days" });
    expect(within(nav).getByRole("button", { name: "Previous planned day Tue, Oct 20" })).toBeInTheDocument();
    await user.click(within(nav).getByRole("button", { name: "Next planned day Tue, Nov 3" }));
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ date: "2026-11-03" });
    });
    expect(nearest()).not.toBeInTheDocument();
  });

  it("leaves out a hidden layer, names another year and has no button where nothing is planned", async () => {
    await open(
      "/calendar?date=2026-10-28",
      [
        event("After", "2027-01-05"),
        {
          ...event("Note", "2026-11-03"),
          kind: "note",
          container_kind: "note",
          start_date: null,
          due_date: "2026-11-03",
        },
      ],
      "hours",
      ["note_due"],
    );
    const nav = await screen.findByRole("navigation", { name: "Nearest planned days" });
    await waitFor(() => {
      expect(
        within(nav)
          .getAllByRole("button")
          .map((button) => button.textContent),
      ).toEqual(["Next planned day Tue, Jan 5, 2027"]);
    });
  });

  it("leads out of an empty week, not of an empty day in a week with events", async () => {
    const { router, user } = await open("/calendar?date=2026-10-28&view=week", [event("After", "2026-11-12")]);
    await user.click(await screen.findByRole("button", { name: "Next planned day Thu, Nov 12" }));
    await waitFor(() => {
      expect(router.state.location.search).toMatchObject({ date: "2026-11-12", view: "week" });
    });
    await screen.findByRole("button", { name: "Details of After" });
    expect(nearest()).not.toBeInTheDocument();
    expect(screen.queryByText(FREE)).not.toBeInTheDocument();
  });
});
