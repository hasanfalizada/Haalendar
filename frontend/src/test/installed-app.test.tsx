// +++===+++ 2026-12-06 13:00 +04 — Hasan Alizada — HAAL-241 (D-153). The installed app on a phone: "Share to Haalendar"
// opens a new note with what was shared; the icon shows the number of overdue events while the counter is on.
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { addDays, todayIn } from "@/lib/datetime";
import { localDb } from "@/sync/db";

import { json, me, noPush, renderApp, settings, stubApi } from "./fake-api";

afterEach(() => {
  vi.unstubAllGlobals();
  // The Badging API is stubbed on navigator below.
  Reflect.deleteProperty(navigator, "setAppBadge");
  Reflect.deleteProperty(navigator, "clearAppBadge");
});

describe("Share to Haalendar", { timeout: 20_000 }, () => {
  it("opens a new note with the shared title, text and address, and leaves the URL clean", async () => {
    stubApi({ "GET /me": () => json(me()), "POST /sync/push": noPush });
    const { router } = renderApp(
      `/share?${new URLSearchParams({ title: "Trip ideas", text: "Look at this", url: "https://example.org/trip" }).toString()}`,
    );
    const note = await screen.findByRole("dialog", { name: "New note" });
    expect(within(note).getByLabelText("Title")).toHaveValue("Trip ideas");
    expect(within(note).getByLabelText("Note")).toHaveValue("Look at this\nhttps://example.org/trip");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/todo");
    });
    await waitFor(() => {
      expect(router.state.location.search).toEqual({});
    });
  });
});

describe("the number on the icon", { timeout: 20_000 }, () => {
  async function seed(counter: boolean) {
    const today = todayIn(me().time_zone);
    const db = await localDb(me().id);
    await db.items.bulkPut(
      [-3, -1, 2].map((days, index) => ({
        id: `0199f000-0000-7000-8000-0000000000f${String(index)}`,
        kind: "event",
        all_day: true,
        rrule: null,
        deleted_at: null,
        tzid: "Europe/Berlin",
        title: `Event ${String(index)}`,
        start_date: addDays(today, days),
        end_date: addDays(today, days),
      })),
    );
    stubApi({
      "GET /me": () => json(me()),
      "GET /me/settings": () => json(settings({ overdue_counter: counter })),
      "POST /sync/push": noPush,
    });
    const setAppBadge = vi.fn(() => Promise.resolve());
    const clearAppBadge = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { setAppBadge, clearAppBadge });
    return { setAppBadge, clearAppBadge };
  }

  it("shows the overdue events while the counter is on, on every page", async () => {
    const { setAppBadge } = await seed(true);
    renderApp("/todo");
    await waitFor(() => {
      expect(setAppBadge).toHaveBeenLastCalledWith(2);
    });
  });

  it("stays clear while the counter is off", async () => {
    const { setAppBadge, clearAppBadge } = await seed(false);
    renderApp("/calendar");
    await screen.findByRole("button", { name: /Account menu/ });
    await waitFor(() => {
      expect(clearAppBadge).toHaveBeenCalled();
    });
    expect(setAppBadge).not.toHaveBeenCalled();
  });
});
