// +++===+++ 2026-10-22 — Hasan Alizada — HAAL-061. Calendar navigation (FR-CAL-02..04, F-01..F-04, D-62): the month
// grid (six weeks from the user's week start, month and year boundaries), ‹ Today › and the keys ← / → / T, the mini
// month (click, dots for days with events, ARIA grid keyboard that does not move the day by itself), the sidebar on
// desktops (collapsible, remembered), on tablets (overlay) and the date sheet on phones.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { addMonths, monthGrid, sameDayIn } from "@/lib/monthGrid";
import { localDb } from "@/sync/db";

import { fixToday, json, me, renderApp, settings, stubApi } from "./fake-api";
import { stubMatchMedia } from "./setup";

const USER = me().id;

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

// +++===+++ 2026-12-01 10:30 +04 — Hasan Alizada — HAAL-215. The dates here are fixed, so "today" is too: T went to December on
// 2026-12-01, where October 31 is not in the mini month, and December 1 was left out of the address that day.
beforeEach(() => {
  fixToday();
});

afterEach(() => {
  stubMatchMedia(false);
});

async function open(path: string, extra: Parameters<typeof stubApi>[0] = {}) {
  stubApi({ "GET /me": () => json(me()), ...extra });
  const { router } = renderApp(path);
  await screen.findByRole("button", { name: /Account menu/ });
  return { router, user: userEvent.setup() };
}

const selectedDate = (router: { state: { location: { search: unknown } } }) =>
  (router.state.location.search as { date?: string }).date;

describe("month grid", () => {
  it("six weeks from the week start, across month and year ends", () => {
    const monday = monthGrid("2026-10", 1);
    expect(monday).toHaveLength(42);
    expect([monday[0], monday[41]]).toEqual(["2026-09-28", "2026-11-08"]);
    expect(monthGrid("2026-10", 0)[0]).toBe("2026-09-27"); // Sunday start
    expect(monthGrid("2026-02", 1)[0]).toBe("2026-01-26");
    expect([addMonths("2026-12", 1), addMonths("2026-01", -1)]).toEqual(["2027-01", "2025-12"]);
    expect([sameDayIn("2026-01-31", "2026-02"), sameDayIn("2028-03-31", "2028-02")]).toEqual([
      "2026-02-28",
      "2028-02-29",
    ]);
    // A missing or broken week start (partial settings answer) falls back to Monday instead of crashing.
    expect(monthGrid("2026-10", undefined as unknown as number)[0]).toBe("2026-09-28");
    expect(monthGrid("2026-10", 9)[0]).toBe("2026-09-28");
  });
});

// Long click-and-key scenarios: the same 15 s budget as the other typing-heavy suites.
describe("desktop", { timeout: 15_000 }, () => {
  it("day buttons, keys and the mini month change the date", async () => {
    screenWidth(1280);
    await localDb(USER).then((db) =>
      db.items.put({
        id: "e1",
        kind: "event",
        title: "Dentist",
        color: "blue",
        all_day: true,
        start_date: "2026-10-23",
        end_date: "2026-10-23",
        start_time: null,
        end_time: null,
        tzid: me().time_zone,
        rrule: null,
        deleted_at: null,
      }),
    );
    const { router, user } = await open("/calendar?date=2026-10-22");
    const sidebar = await screen.findByRole("complementary", { name: "Calendar sidebar" });
    const grid = within(sidebar).getByRole("grid", { name: "October 2026" });
    expect(
      await within(grid).findByRole("button", { name: "Friday, October 23, 2026, has events" }),
    ).toBeInTheDocument();
    expect(within(grid).getByRole("gridcell", { selected: true })).toHaveTextContent("22");

    await user.click(screen.getByRole("button", { name: "Next day" }));
    await waitFor(() => {
      expect(selectedDate(router)).toBe("2026-10-23");
    });
    await user.click(screen.getByRole("button", { name: "Previous day" }));
    await waitFor(() => {
      expect(selectedDate(router)).toBe("2026-10-22");
    });

    await user.keyboard("{ArrowRight}{ArrowRight}");
    await waitFor(() => {
      expect(selectedDate(router)).toBe("2026-10-24");
    });
    // HAAL-200 (D-132): T opens today and leaves the date out of the address, so a reload opens the current day.
    await user.keyboard("t");
    await waitFor(() => {
      expect(selectedDate(router)).toBeUndefined();
    });
    expect(screen.getByRole("heading", { level: 1, name: /^Calendar:/ })).toHaveTextContent(/Today/);
    expect(screen.getByRole("button", { name: "Today" })).toBeEnabled();

    await user.click(within(grid).getByRole("button", { name: /Saturday, October 31, 2026/ }));
    await waitFor(() => {
      expect(selectedDate(router)).toBe("2026-10-31");
    });
    // Next day into November: the mini month follows.
    await user.click(screen.getByRole("button", { name: "Next day" }));
    expect(await within(sidebar).findByRole("grid", { name: "November 2026" })).toBeInTheDocument();
  });

  it("the grid keyboard moves the focus, Enter selects, and the page keys stay quiet meanwhile", async () => {
    screenWidth(1280);
    const { router, user } = await open("/calendar?date=2026-10-22");
    const sidebar = await screen.findByRole("complementary", { name: "Calendar sidebar" });
    const selected = within(sidebar).getByRole("button", { name: /Thursday, October 22, 2026/ });
    expect(selected).toHaveAttribute("tabindex", "0");
    selected.focus();
    await user.keyboard("{ArrowRight}");
    expect(within(sidebar).getByRole("button", { name: /Friday, October 23, 2026/ })).toHaveFocus();
    expect(selectedDate(router)).toBe("2026-10-22"); // only the focus moved
    await user.keyboard("{ArrowDown}{End}");
    expect(within(sidebar).getByRole("button", { name: /Sunday, November 1, 2026/ })).toHaveFocus();
    await user.keyboard("{PageDown}");
    expect(await within(sidebar).findByRole("grid", { name: "December 2026" })).toBeInTheDocument();
    expect(within(sidebar).getByRole("button", { name: /Tuesday, December 1, 2026/ })).toHaveFocus();
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(selectedDate(router)).toBe("2026-12-01");
    });
  });

  it("collapses the sidebar and remembers it on this device", async () => {
    screenWidth(1280);
    const { user } = await open("/calendar?date=2026-10-22");
    const toggle = await screen.findByRole("button", { name: "Hide the sidebar" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await user.click(toggle);
    expect(screen.queryByRole("complementary", { name: "Calendar sidebar" })).not.toBeInTheDocument();
    expect(window.localStorage.getItem("haalendar.calendar.sidebar")).toBe("collapsed");
    expect(screen.getByRole("button", { name: "Show the sidebar" })).toHaveAttribute("aria-expanded", "false");
  });

  it("starts the week on the day from the settings", async () => {
    screenWidth(1280);
    await open("/calendar?date=2026-10-22", { "GET /me/settings": () => json(settings({ week_start: 0 })) });
    const grid = await screen.findByRole("grid", { name: "October 2026" });
    await waitFor(() => {
      expect(within(grid).getAllByRole("columnheader")[1]).toHaveAttribute("abbr", "Sunday");
    });
    // +++===+++ 2026-10-29 — Hasan Alizada — HAAL-097. A row from Sunday shows the ISO week of its Thursday (D-85).
    expect(
      within(grid)
        .getAllByRole("rowheader")
        .map((cell) => cell.textContent),
    ).toEqual(["40Week 40", "41Week 41", "42Week 42", "43Week 43", "44Week 44", "45Week 45"]);
  });

  // +++===+++ 2026-10-29 — Hasan Alizada — HAAL-097. ISO week numbers in the mini month (FR-CAL-35, D-85).
  it("shows the ISO week of every row, across the turn of the year", async () => {
    screenWidth(1280);
    await open("/calendar?date=2026-12-28");
    const grid = await screen.findByRole("grid", { name: "December 2026" });
    expect(within(grid).getAllByRole("columnheader")[0]).toHaveAttribute("abbr", "ISO week");
    const weeks = within(grid).getAllByRole("rowheader");
    expect(weeks.map((cell) => cell.getAttribute("title"))).toEqual([
      "ISO week 49 of 2026",
      "ISO week 50 of 2026",
      "ISO week 51 of 2026",
      "ISO week 52 of 2026",
      "ISO week 53 of 2026",
      "ISO week 1 of 2027",
    ]);
    expect(weeks[4]).toHaveAccessibleName("Week 53");
  });
});

// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-221. A far date without paging month by month (D-141): the month's name
// opens the months of a year, "Go to date" opens a typed date, G puts the focus there; on a desktop and on a phone.
describe("go to a far date", { timeout: 15_000 }, () => {
  it("desktop: the month's name opens the months of a year, a month shows it, Escape closes", async () => {
    screenWidth(1280);
    const { router, user } = await open("/calendar?date=2026-10-22");
    const sidebar = await screen.findByRole("complementary", { name: "Calendar sidebar" });
    const name = within(sidebar).getByRole("button", { name: "October 2026 — choose a month and year" });
    await user.click(name);
    expect(name).toHaveAttribute("aria-expanded", "true");
    expect(within(sidebar).getByRole("button", { name: "October 2026" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(sidebar).getByRole("button", { name: "Next year" }));
    await user.click(within(sidebar).getByRole("button", { name: "Next year" }));
    await user.click(within(sidebar).getByRole("button", { name: "March 2028" }));
    expect(within(sidebar).getByRole("grid", { name: "March 2028" })).toBeInTheDocument();
    expect(selectedDate(router)).toBe("2026-10-22"); // only shown, as with ‹ ›
    await user.click(within(sidebar).getByRole("button", { name: /Wednesday, March 15, 2028/ }));
    await waitFor(() => {
      expect(selectedDate(router)).toBe("2028-03-15");
    });

    await user.click(within(sidebar).getByRole("button", { name: "March 2028 — choose a month and year" }));
    await user.keyboard("{Escape}");
    expect(within(sidebar).getByRole("grid", { name: "March 2028" })).toBeInTheDocument();
    expect(within(sidebar).getByRole("button", { name: "March 2028 — choose a month and year" })).toHaveFocus();
  });

  it("desktop: G focuses Go to date, a date typed opens it", async () => {
    screenWidth(1280);
    const { router, user } = await open("/calendar?date=2026-10-22");
    const sidebar = await screen.findByRole("complementary", { name: "Calendar sidebar" });
    const go = within(sidebar).getByRole("button", { name: "Go" });
    expect(go).toBeDisabled();
    await user.keyboard("g");
    const field = within(sidebar).getByLabelText("Go to date");
    await waitFor(() => {
      expect(field).toHaveFocus();
    });
    fireEvent.change(field, { target: { value: "1999-12-31" } });
    expect(go).toBeEnabled();
    await user.click(go);
    await waitFor(() => {
      expect(selectedDate(router)).toBe("1999-12-31");
    });
    expect(within(sidebar).getByRole("grid", { name: "December 1999" })).toBeInTheDocument();
  });

  it("phone: Go to date in the date sheet opens the date and closes the sheet", async () => {
    screenWidth(360);
    const { router, user } = await open("/calendar?date=2026-10-22");
    await user.click(screen.getByRole("button", { name: "Thursday, October 22, 2026 — choose another date" }));
    const dialog = await screen.findByRole("dialog", { name: "Choose a date" });
    await user.click(within(dialog).getByRole("button", { name: "October 2026 — choose a month and year" }));
    await user.keyboard("{Escape}"); // closes the months, not the sheet
    expect(within(dialog).getByRole("grid", { name: "October 2026" })).toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Go to date"), { target: { value: "2030-07-04" } });
    await user.click(within(dialog).getByRole("button", { name: "Go" }));
    await waitFor(() => {
      expect(selectedDate(router)).toBe("2030-07-04");
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("tablet and phone", { timeout: 15_000 }, () => {
  it("tablet: the sidebar is an overlay", async () => {
    screenWidth(900);
    const { router, user } = await open("/calendar?date=2026-10-22");
    expect(screen.queryByRole("complementary", { name: "Calendar sidebar" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show the sidebar" }));
    const sheet = await screen.findByRole("dialog", { name: "Calendar sidebar" });
    await user.click(within(sheet).getByRole("button", { name: /Monday, October 26, 2026/ }));
    await waitFor(() => {
      expect(selectedDate(router)).toBe("2026-10-26");
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("phone: the date button opens the mini month as a sheet", async () => {
    screenWidth(360);
    const { router, user } = await open("/calendar?date=2026-10-22");
    expect(screen.queryByRole("button", { name: /sidebar/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Thursday, October 22, 2026 — choose another date" }));
    const dialog = await screen.findByRole("dialog", { name: "Choose a date" });
    await user.click(within(dialog).getByRole("button", { name: /Sunday, November 1, 2026/ }));
    await waitFor(() => {
      expect(selectedDate(router)).toBe("2026-11-01");
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  // +++===+++ 2026-10-29 — Hasan Alizada — HAAL-098. A swipe over the content moves by the view's period (FR-CAL-36, D-86).
  it.each([
    ["day", "2026-10-23"],
    ["week", "2026-10-29"],
    ["month", "2026-11-22"],
    ["agenda", "2026-11-21"],
  ])("swiping in the %s view goes to the next and back to the previous period", async (view, next) => {
    screenWidth(360);
    const { router } = await open(`/calendar?date=2026-10-22&view=${view}`);
    const area = document.querySelector(".touch-pan-y");
    expect(area).not.toBeNull();
    const swipe = (from: number, to: number) => {
      fireEvent.touchStart(area!, { touches: [{ clientX: from, clientY: 300 }] });
      fireEvent.touchMove(area!, { touches: [{ clientX: (from + to) / 2, clientY: 302 }] });
      fireEvent.touchMove(area!, { touches: [{ clientX: to, clientY: 305 }] });
      fireEvent.touchEnd(area!, { touches: [] });
    };
    swipe(300, 120);
    await waitFor(() => {
      expect(selectedDate(router)).toBe(next);
    });
    swipe(120, 300);
    await waitFor(() => {
      expect(selectedDate(router)).toBe("2026-10-22");
    });
  });
});
