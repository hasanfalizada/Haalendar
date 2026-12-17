// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-094. The calendar list (FR-CAL-32, D-82) in the desktop sidebar: own
// calendars with the default marked (no Archive / Delete for it), shared ones, the archived group; events of hidden and
// archived calendars leave the views; hiding saves the setting; new, edit, make default, archive and delete go through
// the outbox, delete after a confirmation naming the events, with Undo; leaving a shared calendar.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { localDb } from "@/sync/db";

import { json, me, noPush, problem, renderApp, settings, stubApi } from "./fake-api";
import { stubMatchMedia } from "./setup";

const USER = me().id;
const DAY = "2026-11-10";
const MINE = "0199f000-0000-7000-8000-0000000000c1";
const WORK = "0199f000-0000-7000-8000-0000000000c2";
const OLD = "0199f000-0000-7000-8000-0000000000c3";
const BOBS = "0199f000-0000-7000-8000-0000000000c4";

const calendar = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  color: "blue",
  owner_id: USER,
  is_default: false,
  archived_at: null,
  deleted_at: null,
  version: 2,
  ...extra,
});

const event = (id: string, title: string, container: string) => ({
  id,
  kind: "event",
  container_kind: "calendar",
  container_id: container,
  title,
  color: "green",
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
});

beforeEach(() => {
  // Desktop: the sidebar with the list is on the page.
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

async function outbox() {
  const db = await localDb(USER);
  return db.outbox.orderBy("seq").toArray();
}

async function open(extra: Parameters<typeof stubApi>[0] = {}, hidden: string[] = []) {
  const db = await localDb(USER);
  await db.calendars.bulkPut([
    calendar(MINE, "My calendar", { is_default: true }),
    calendar(WORK, "Work", { color: "red" }),
    calendar(OLD, "Old", { archived_at: "2026-01-01T00:00:00Z" }),
    // Bob's own default calendar, shared with the user (UAT finding F21).
    calendar(BOBS, "Family", { owner_id: "someone-else", is_default: true }),
  ]);
  await db.items.bulkPut([
    event("e1", "Dentist", MINE),
    event("e2", "Review", WORK),
    event("e3", "Forgotten", OLD),
    event("e4", "Birthday", BOBS),
  ]);
  // No push starts here, so the outbox keeps what the page wrote.
  const calls = stubApi({
    "GET /me": () => json(me()),
    "POST /sync/push": noPush,
    "GET /me/settings": () => json(settings({ hidden_calendars: hidden })),
    ...extra,
  });
  renderApp(`/calendar?date=${DAY}`);
  const sidebar = await screen.findByRole("complementary", { name: "Calendar sidebar" });
  await within(sidebar).findByRole("checkbox", { name: "Show Family" }); // the list has loaded
  return { user: userEvent.setup(), db, calls, sidebar };
}

// +++===+++ 2026-10-30 — Hasan Alizada — The list follows the local store a moment after a write (a renamed calendar
// may not be there yet under load): wait for the menu button instead of expecting it at once.
const menuOf = async (user: ReturnType<typeof userEvent.setup>, sidebar: HTMLElement, name: string) => {
  await user.click(await within(sidebar).findByRole("button", { name: `Options for ${name}` }));
  return screen.findByRole("menu");
};

describe("calendar list", { timeout: 15_000 }, () => {
  it("lists own, shared and archived calendars; hidden and archived ones leave the views", async () => {
    const { sidebar, user } = await open({}, [WORK]);
    const own = within(sidebar).getByRole("region", { name: "My calendars" });
    expect(own).toHaveTextContent("My calendar(default)");
    expect(within(own).getByRole("checkbox", { name: "Show My calendar" })).toBeChecked();
    expect(within(own).getByRole("checkbox", { name: "Show Work" })).not.toBeChecked();
    expect(within(sidebar).getByRole("region", { name: "Shared with me" })).toHaveTextContent("Family");
    expect(within(sidebar).getByText("Archived (1)")).toBeInTheDocument();

    expect(await screen.findByRole("button", { name: "Details of Dentist" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Details of Birthday" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Details of Review" })).not.toBeInTheDocument(); // hidden
    expect(screen.queryByRole("button", { name: "Details of Forgotten" })).not.toBeInTheDocument(); // archived

    const menu = await menuOf(user, sidebar, "My calendar");
    const items = within(menu)
      .getAllByRole("menuitem")
      .map((item) => item.textContent);
    // The default: no default, archive or delete. +++===+++ 2026-10-29 — Hasan Alizada — HAAL-095: import and export.
    // +++===+++ 2026-12-06 — Hasan Alizada — HAAL-240: the subscription link.
    expect(items).toEqual(["Edit name and color…", "Share…", "Import .ics…", "Export .ics", "Subscription link…"]);
  });

  it("hiding saves the setting and the events go", async () => {
    let saved: unknown = null;
    const { sidebar, user } = await open({
      "PATCH /me/settings": (call) => {
        saved = call.body;
        return json(settings({ hidden_calendars: [MINE], version: 2 }));
      },
    });
    expect(await screen.findByRole("button", { name: "Details of Dentist" })).toBeInTheDocument();
    await user.click(within(sidebar).getByRole("checkbox", { name: "Show My calendar" }));
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Details of Dentist" })).not.toBeInTheDocument();
    });
    expect(saved).toEqual({ hidden_calendars: [MINE] });
    expect(within(sidebar).getByRole("checkbox", { name: "Show My calendar" })).not.toBeChecked();
  });

  // +++===+++ 2026-11-12 15:25 +04 — Hasan Alizada — HAAL-174 (UAT finding F16). The box and the views change at once,
  // before the server has answered; a refused save puts them back and says so.
  it("the show box changes at once and goes back when the save fails", async () => {
    let answer: (response: Response) => void = () => undefined;
    const { sidebar, user } = await open({
      "PATCH /me/settings": () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    expect(await screen.findByRole("button", { name: "Details of Dentist" })).toBeInTheDocument();
    const box = within(sidebar).getByRole("checkbox", { name: "Show My calendar" });
    await user.click(box);
    // The server has not answered yet.
    await waitFor(() => {
      expect(box).not.toBeChecked();
    });
    expect(box).toBeEnabled();
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Details of Dentist" })).not.toBeInTheDocument();
    });

    answer(problem(500, "internal_error"));
    await waitFor(() => {
      expect(box).toBeChecked();
    });
    expect(await screen.findByRole("button", { name: "Details of Dentist" })).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("two quick clicks end on the last state: the saves go one after another", async () => {
    let stored: string[] = [];
    let version = 1;
    const bodies: unknown[] = [];
    const { sidebar, user } = await open({
      "GET /me/settings": () => json(settings({ hidden_calendars: stored, version })),
      "PATCH /me/settings": (call) => {
        bodies.push(call.body);
        stored = (call.body as { hidden_calendars: string[] }).hidden_calendars;
        version += 1;
        return json(settings({ hidden_calendars: stored, version }));
      },
    });
    const box = within(sidebar).getByRole("checkbox", { name: "Show Work" });
    await user.click(box);
    await user.click(box);
    // +++===+++ 2026-12-06 — Hasan Alizada — HAAL-247 (was P30). Since HAAL-230 the choices kept on the device go in one
    // request with all of them: a second click before the first save left makes one save of the last state, a later
    // one two saves. Either way the server ends on the last state, and no save brings an older one back.
    await waitFor(() => {
      expect(bodies.at(-1)).toEqual({ hidden_calendars: [] });
    });
    expect(bodies.length).toBeLessThanOrEqual(2);
    if (bodies.length === 2) expect(bodies[0]).toEqual({ hidden_calendars: [WORK] });
    expect(stored).toEqual([]);
    expect(box).toBeChecked();
  });

  it("two clicks before the saved state is read again: the box turns over at each, the calendar stays shown", async () => {
    let stored: string[] = [];
    let version = 1;
    const bodies: unknown[] = [];
    const { sidebar } = await open({
      "GET /me/settings": () => json(settings({ hidden_calendars: stored, version })),
      "PATCH /me/settings": (call) => {
        bodies.push(call.body);
        stored = (call.body as { hidden_calendars: string[] }).hidden_calendars;
        version += 1;
        return json(settings({ hidden_calendars: stored, version }));
      },
    });
    const box = within(sidebar).getByRole("checkbox", { name: "Show Work" });
    // +++===+++ 2026-12-17 — Hasan Alizada — HAAL-264 (was P34). Both clicks at once, as on a slow device: the second
    // used to read the old state from the local database and hide the calendar again.
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(box).toBeChecked();
    await waitFor(() => {
      expect(bodies.at(-1)).toEqual({ hidden_calendars: [] });
    });
    expect(stored).toEqual([]);
    await waitFor(() => {
      expect(box).toBeChecked();
    });
  });

  it("new, edit, make default and archive go through the outbox", async () => {
    const { sidebar, user, db } = await open();
    await user.click(within(sidebar).getByRole("button", { name: "New calendar" }));
    let dialog = await screen.findByRole("dialog", { name: "New calendar" });
    await user.type(within(dialog).getByLabelText("Name"), "Gym");
    await user.click(within(dialog).getByRole("button", { name: "Create" }));
    await screen.findByText("Calendar created: Gym");

    await user.click(
      within(await menuOf(user, sidebar, "Work")).getByRole("menuitem", { name: "Edit name and color…" }),
    );
    dialog = await screen.findByRole("dialog", { name: "Edit calendar" });
    await user.clear(within(dialog).getByLabelText("Name"));
    await user.type(within(dialog).getByLabelText("Name"), "Office");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Saved Work");

    await user.click(within(await menuOf(user, sidebar, "Office")).getByRole("menuitem", { name: "Make default" }));
    await screen.findByText("Office is now the default calendar");
    expect(await db.calendars.get(MINE)).toMatchObject({ is_default: false });

    await user.click(within(await menuOf(user, sidebar, "My calendar")).getByRole("menuitem", { name: "Archive" }));
    await screen.findByText("Archived My calendar");
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Details of Dentist" })).not.toBeInTheDocument();
    });

    const ops = (await outbox()).map((entry) => [entry.entity_id, entry.op, entry.data]);
    expect(ops[0]).toMatchObject([expect.any(String), "create", { name: "Gym", color: "blue" }]);
    // The edit and the default merged into one waiting update of Work; then the archive of My calendar.
    expect(ops.slice(1)).toMatchObject([
      [WORK, "update", { name: "Office", is_default: true }],
      [MINE, "update", {}],
    ]);
    expect(typeof (await outbox())[2]?.data?.archived_at).toBe("string");
  });

  it("delete asks with the number of events and can be undone", async () => {
    const { sidebar, user } = await open();
    await user.click(within(await menuOf(user, sidebar, "Work")).getByRole("menuitem", { name: "Delete…" }));
    const ask = await screen.findByRole("dialog", { name: "Delete calendar?" });
    expect(ask).toHaveTextContent("Delete “Work”? Its 1 event goes to the trash with it.");
    await user.click(within(ask).getByRole("button", { name: "Delete" }));
    const toast = await screen.findByText("Deleted Work");
    expect(await outbox()).toMatchObject([{ entity_type: "calendar", entity_id: WORK, op: "delete", base_version: 2 }]);
    await user.click(within(toast.closest("li") ?? document.body).getByRole("button", { name: "Undo" }));
    await waitFor(async () => {
      expect(await outbox()).toEqual([]); // delete and restore cancel out
    });
  });

  it("leaves a calendar shared with the user", async () => {
    let left = false;
    const share = {
      id: "0199f000-0000-7000-8000-0000000000s1",
      container_kind: "calendar",
      container_id: BOBS,
      container_name: "Family",
      grantee_id: USER,
      grantee_name: "Ada",
      grantee_email: "ada@example.org",
      owner_id: "someone-else",
      owner_name: "Bob",
      permission: "view",
      granted_by: "someone-else",
      created_at: "2026-10-01T00:00:00Z",
      revoked_at: null,
      version: 1,
    };
    const { sidebar, user } = await open({
      "GET /shares": () => json({ data: [share] }),
      "DELETE /shares/*": () => {
        left = true;
        return new Response(null, { status: 204 });
      },
    });
    const shared = within(sidebar).getByRole("region", { name: "Shared with me" });
    await waitFor(() => {
      expect(within(shared).getByTitle("Shared by Bob")).toBeInTheDocument();
    });
    // UAT finding F21: another user's default calendar is not "(default)" here; the owner's name tells it apart.
    expect(within(shared).queryByText("(default)")).not.toBeInTheDocument();
    expect(within(shared).getByText("· Bob")).toBeInTheDocument();
    expect(within(sidebar).getByRole("region", { name: "My calendars" })).toHaveTextContent("(default)");
    await user.click(within(await menuOf(user, sidebar, "Family")).getByRole("menuitem", { name: "Leave" }));
    await screen.findByText("You left “Family”.");
    expect(left).toBe(true);
  });

  // +++===+++ 2026-10-29 — Hasan Alizada — HAAL-095. ICS import (D-83): the file as the body, the report, Undo.
  it("imports an .ics file: the report, Undo; a calendar shared for viewing offers only the export", async () => {
    const report = {
      imported: 2,
      skipped: 1,
      warnings: ["Reminders of 1 events were not imported: set them in Haalendar"],
      item_ids: ["0199f000-0000-7000-8000-0000000000f1", "0199f000-0000-7000-8000-0000000000f2"],
      skipped_events: [{ title: "Ping", reason: "Its repeat rule is not supported" }],
    };
    const { sidebar, user, calls } = await open({ "POST /calendars/*/import-ics": () => json(report) });
    let menu = await menuOf(user, sidebar, "Family");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["Export .ics", "Subscription link…", "Leave"]);
    await user.keyboard("{Escape}");

    await user.click(within(await menuOf(user, sidebar, "Work")).getByRole("menuitem", { name: "Import .ics…" }));
    const dialog = await screen.findByRole("dialog", { name: "Import into Work" });
    const file = new File(["BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"], "work.ics", { type: "text/calendar" });
    await user.upload(within(dialog).getByLabelText("iCalendar file"), file);
    await user.click(within(dialog).getByRole("button", { name: "Import" }));

    expect(await within(dialog).findByText("Imported: 2 · Skipped: 1")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Ping — Its repeat rule is not supported");
    expect(dialog).toHaveTextContent("Reminders of 1 events were not imported");
    const sent = calls.find((call) => call.method === "POST" && call.path.endsWith("/import-ics"));
    expect(sent?.path).toBe(`/calendars/${WORK}/import-ics`);
    expect(sent?.headers.get("Content-Type")).toBe("text/calendar");

    const toast = await screen.findByText("Imported 2 events into Work");
    const closers = within(dialog).getAllByRole("button", { name: "Close" }); // the corner and the footer
    await user.click(closers[closers.length - 1] as HTMLElement);
    await user.click(within(toast.closest("li") ?? document.body).getByRole("button", { name: "Undo" }));
    await waitFor(async () => {
      expect((await outbox()).map((entry) => [entry.entity_id, entry.op])).toEqual([
        [report.item_ids[1], "delete"],
        [report.item_ids[0], "delete"],
      ]);
    });
    menu = await menuOf(user, sidebar, "Work");
    expect(within(menu).getByRole("menuitem", { name: "Export .ics" })).toBeInTheDocument();
  });
});

// +++===+++ 2026-12-06 15:40 +04 — Hasan Alizada — HAAL-240 (D-154). The subscription link: none, created (the address
// to copy and Subscribe with webcal:), replaced and turned off; a shared calendar has it too.
describe("the subscription link", { timeout: 20_000 }, () => {
  const URL_1 = "https://cal.example.org/api/v1/feeds/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.ics";
  const URL_2 = "https://cal.example.org/api/v1/feeds/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.ics";
  const on = (url: string) => ({
    active: true,
    url,
    webcal_url: url.replace("https://", "webcal://"),
    created_at: "2026-12-06T10:00:00Z",
  });

  it("is created, shown with its address, replaced and turned off", async () => {
    let created = 0;
    const { user, sidebar, calls } = await open({
      [`GET /calendars/${WORK}/feed`]: () => json({ active: false }),
      [`POST /calendars/${WORK}/feed`]: () => json(on(++created === 1 ? URL_1 : URL_2)),
      [`DELETE /calendars/${WORK}/feed`]: () => new Response(null, { status: 204 }),
    });
    await user.click(within(await menuOf(user, sidebar, "Work")).getByRole("menuitem", { name: "Subscription link…" }));
    const dialog = await screen.findByRole("dialog", { name: "Subscription link of Work" });
    expect(await within(dialog).findByText("No subscription link yet.")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Create link" }));
    expect(await within(dialog).findByRole("textbox", { name: "Subscription address" })).toHaveValue(URL_1);
    expect(within(dialog).getByRole("link", { name: "Subscribe" })).toHaveAttribute(
      "href",
      URL_1.replace("https://", "webcal://"),
    );

    await user.click(within(dialog).getByRole("button", { name: "New link" }));
    await waitFor(() => {
      expect(within(dialog).getByRole("textbox", { name: "Subscription address" })).toHaveValue(URL_2);
    });

    await user.click(within(dialog).getByRole("button", { name: "Turn off" }));
    expect(await within(dialog).findByText("No subscription link yet.")).toBeInTheDocument();
    expect(calls.filter((call) => call.path.endsWith("/feed")).map((call) => call.method)).toEqual([
      "GET",
      "POST",
      "POST",
      "DELETE",
    ]);
  });

  it("is offered for a calendar shared with the user", async () => {
    const { user, sidebar } = await open({ [`GET /calendars/${BOBS}/feed`]: () => json(on(URL_1)) });
    await user.click(
      within(await menuOf(user, sidebar, "Family")).getByRole("menuitem", { name: "Subscription link…" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Subscription link of Family" });
    expect(await within(dialog).findByRole("textbox", { name: "Subscription address" })).toHaveValue(URL_1);
  });
});
