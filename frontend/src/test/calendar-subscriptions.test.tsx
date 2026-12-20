// +++===+++ 2026-12-19 — Hasan Alizada — HAAL-269 (FR-CAL-38, D-163). Calendars subscribed by their ICS link in the
// calendar list: "Subscribe by link…" only while subscribing is on here; the dialog sends the link, the name and the
// interval and says why a link cannot be read; a subscribed calendar is marked, its menu has "Subscription settings…"
// instead of the import and no "Make default", it is shared for viewing only and its events are read only; the
// settings dialog shows the host and the last read, saves the interval and refreshes now.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { localDb } from "@/sync/db";

import { json, me, noPush, problem, renderApp, settings, stubApi } from "./fake-api";
import { stubMatchMedia } from "./setup";

const USER = me().id;
const DAY = "2026-11-10";
const MINE = "0199f000-0000-7000-8000-0000000000d1";
const ZOHO = "0199f000-0000-7000-8000-0000000000d2";
const SUB = "0199f000-0000-7000-8000-0000000000d3";

const calendar = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  color: "blue",
  owner_id: USER,
  is_default: false,
  is_subscription: false,
  archived_at: null,
  deleted_at: null,
  version: 2,
  ...extra,
});

const subscription = (extra: Record<string, unknown> = {}) => ({
  id: SUB,
  calendar_id: ZOHO,
  host: "calendar.zoho.com",
  interval_minutes: 60,
  next_at: "2026-11-10T12:00:00Z",
  last_attempt_at: "2026-11-10T11:00:00Z",
  last_success_at: "2026-11-10T11:00:00Z",
  last_error: null,
  ...extra,
});

const listed = (enabled = true, subs: unknown[] = [subscription()]) => ({
  enabled,
  intervals: [15, 60, 360, 1440],
  max: 20,
  subscriptions: subs,
});

const report = { added: 1, changed: 2, removed: 0, unchanged: false, skipped: 0, skipped_events: [] };

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => {
      const min = /min-width:\s*(\d+)px/.exec(query);
      return {
        matches: min ? 1280 >= Number(min[1]) : false,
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
});

afterEach(() => {
  stubMatchMedia(false);
});

async function open(extra: Parameters<typeof stubApi>[0] = {}) {
  const db = await localDb(USER);
  await db.calendars.bulkPut([
    calendar(MINE, "My calendar", { is_default: true }),
    calendar(ZOHO, "Work (Zoho)", { is_subscription: true, color: "purple" }),
  ]);
  await db.items.bulkPut([
    {
      id: "e1",
      kind: "event",
      container_kind: "calendar",
      container_id: ZOHO,
      title: "Standup",
      color: "purple",
      priority: "medium",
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
      version: 1,
    },
  ]);
  const calls = stubApi({
    "GET /me": () => json(me()),
    "POST /sync/push": noPush,
    "GET /me/settings": () => json(settings()),
    "GET /calendar-subscriptions": () => json(listed()),
    ...extra,
  });
  renderApp(`/calendar?date=${DAY}`);
  const sidebar = await screen.findByRole("complementary", { name: "Calendar sidebar" });
  await within(sidebar).findByRole("checkbox", { name: "Show Work (Zoho)" });
  return { user: userEvent.setup(), calls, sidebar };
}

describe("calendar subscriptions", { timeout: 15_000 }, () => {
  it("subscribes by link with a name and an interval, and says why a link cannot be read", async () => {
    let attempt = 0;
    const { user, calls, sidebar } = await open({
      "POST /calendar-subscriptions": () => {
        attempt += 1;
        return attempt === 1
          ? problem(422, "validation_failed", {
              errors: [{ pointer: "/url", code: "denied", detail: "The server refuses this link" }],
            })
          : json({ subscription: subscription(), report }, 201);
      },
    });
    await user.click(await within(sidebar).findByRole("button", { name: "Subscribe to a calendar by link" }));
    const dialog = await screen.findByRole("dialog", { name: "Subscribe to a calendar by link" });
    expect(within(dialog).getByLabelText("Read it again")).toHaveValue("60");
    await user.type(within(dialog).getByLabelText("Link"), "webcal://calendar.zoho.com/ical/secret/basic.ics");
    await user.type(within(dialog).getByLabelText(/^Name/), "Work");
    await user.selectOptions(within(dialog).getByLabelText("Read it again"), "15");
    await user.click(within(dialog).getByRole("button", { name: "Subscribe" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "The server refuses this link: it may need a sign-in or have been replaced",
    );

    await user.click(within(dialog).getByRole("button", { name: "Subscribe" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Subscribe to a calendar by link" })).not.toBeInTheDocument();
    });
    expect(await screen.findByText("Subscribed: 1 event")).toBeInTheDocument();
    const posted = calls.filter((c) => c.method === "POST" && c.path === "/calendar-subscriptions");
    expect(posted.at(-1)?.body).toEqual({
      url: "webcal://calendar.zoho.com/ical/secret/basic.ics",
      name: "Work",
      interval_minutes: 15,
    });
  });

  it("offers no subscribing where it is turned off", async () => {
    const { sidebar } = await open({ "GET /calendar-subscriptions": () => json(listed(false, [])) });
    expect(within(sidebar).getByRole("button", { name: "New calendar" })).toBeInTheDocument();
    expect(within(sidebar).queryByRole("button", { name: "Subscribe to a calendar by link" })).toBeNull();
  });

  it("a subscribed calendar is marked, read only, shared for viewing only, with its own settings", async () => {
    const { user, calls, sidebar } = await open({
      "PATCH /calendar-subscriptions/*": () => json({ subscription: subscription({ interval_minutes: 360 }) }),
      "POST /calendar-subscriptions/*/refresh": () => json({ subscription: subscription(), report }),
      "GET /shares": () => json({ data: [] }),
    });
    const own = within(sidebar).getByRole("region", { name: "My calendars" });
    expect(own).toHaveTextContent("Work (Zoho)· subscribed");

    // Its events are read only.
    await user.click(await screen.findByRole("button", { name: "Details of Standup" }));
    expect(await screen.findByText("View only")).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(within(sidebar).getByRole("button", { name: "Options for Work (Zoho)" }));
    const menu = await screen.findByRole("menu");
    const items = within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent);
    expect(items).toEqual([
      "Edit name and color…",
      "Share…",
      "Subscription settings…",
      "Export .ics",
      "Subscription link…",
      "Archive",
      "Delete…",
    ]);
    await user.click(within(menu).getByRole("menuitem", { name: "Share…" }));
    const share = await screen.findByRole("dialog", { name: /Work \(Zoho\)/ });
    expect(within(share).queryByRole("option", { name: "Can edit" })).toBeNull();
    await user.keyboard("{Escape}");

    await user.click(within(sidebar).getByRole("button", { name: "Options for Work (Zoho)" }));
    await user.click(await screen.findByRole("menuitem", { name: "Subscription settings…" }));
    const dialog = await screen.findByRole("dialog", { name: "Subscription: Work (Zoho)" });
    expect(dialog).toHaveTextContent("calendar.zoho.com");
    await user.selectOptions(within(dialog).getByLabelText("Read it again"), "360");
    await waitFor(() => {
      expect(calls.some((c) => c.method === "PATCH" && c.path === `/calendar-subscriptions/${SUB}`)).toBe(true);
    });
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ interval_minutes: 360 });
    await waitFor(() => {
      expect(within(dialog).getByRole("button", { name: "Refresh now" })).toBeEnabled();
    });
    await user.click(within(dialog).getByRole("button", { name: "Refresh now" }));
    expect(await screen.findByText("Read: 1 new, 2 changed, 0 removed")).toBeInTheDocument();
  });

  it("shows the reason of the last failed read", async () => {
    const { user, sidebar } = await open({
      "GET /calendar-subscriptions": () =>
        json(listed(true, [subscription({ last_error: "not_found", last_attempt_at: "2026-11-10T11:30:00Z" })])),
    });
    await user.click(within(sidebar).getByRole("button", { name: "Options for Work (Zoho)" }));
    await user.click(await screen.findByRole("menuitem", { name: "Subscription settings…" }));
    const dialog = await screen.findByRole("dialog", { name: "Subscription: Work (Zoho)" });
    expect(await within(dialog).findByRole("status")).toHaveTextContent(
      "The server says there is nothing at this link",
    );
  });
});
