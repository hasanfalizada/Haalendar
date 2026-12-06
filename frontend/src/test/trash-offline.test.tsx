// +++===+++ 2026-12-05 00:00 +04 — Hasan Alizada — HAAL-231. The trash without a connection (FR-OFF-01): the list from
// this device by the server's rules (one entry per delete batch, contents counted, filters), restoring through the
// outbox with the rows of the same batch, the question about a container in the trash, attachments waiting for the
// connection; and converting an item says that it needs a connection.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { localDb } from "@/sync/db";
import { deviceTrash } from "@/sync/localTrash";

import { json, me, renderApp, stubApi } from "./fake-api";

const ADA = me();
const USER = ADA.id;
const id = (n: number) => `0199f000-0000-7000-8000-0000000003${String(n).padStart(2, "0")}`;
const CAL = id(1);
const KEPT_CAL = id(2);
const BATCH_CAL = id(50);
const unreachable = () => Promise.reject(new TypeError("Failed to fetch"));

function at(minutesAgo: number): string {
  return new Date(Date.now() - minutesAgo * 60_000).toISOString();
}

async function seed() {
  const db = await localDb(USER);
  await db.calendars.bulkPut([
    // A calendar deleted with one of its events (one batch) — one entry with "1 event".
    { id: CAL, name: "Trips", owner_id: USER, deleted_at: at(10), delete_batch_id: BATCH_CAL, updated_by: USER },
    { id: KEPT_CAL, name: "Work", owner_id: USER, deleted_at: null },
  ]);
  await db.items.bulkPut([
    {
      id: id(10),
      kind: "event",
      title: "Flight",
      container_kind: "calendar",
      container_id: CAL,
      deleted_at: at(10),
      delete_batch_id: BATCH_CAL,
      version: 2,
    },
    // A note deleted on its own, by someone else.
    {
      id: id(11),
      kind: "note",
      title: "Groceries",
      container_kind: "note",
      container_id: id(11),
      deleted_at: at(5),
      delete_batch_id: id(51),
      updated_by: id(99),
      version: 3,
    },
    // An event of a kept calendar deleted on this device (no batch yet).
    {
      id: id(12),
      kind: "event",
      title: "Dentist",
      container_kind: "calendar",
      container_id: KEPT_CAL,
      deleted_at: at(1),
      version: 4,
    },
    // An event of the deleted calendar, deleted earlier in its own batch: its container is in the trash.
    {
      id: id(13),
      kind: "event",
      title: "Hotel",
      container_kind: "calendar",
      container_id: CAL,
      deleted_at: at(20),
      delete_batch_id: id(52),
      version: 2,
    },
    { id: id(14), kind: "note", title: "Kept", container_kind: "note", container_id: id(14), deleted_at: null },
  ]);
  await db.attachments.put({
    id: id(20),
    item_id: id(14),
    container_kind: "note",
    container_id: id(14),
    file_name: "receipt.png",
    deleted_at: at(3),
    delete_batch_id: id(53),
  });
  return db;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the trash of this device", () => {
  it("lists one entry per batch, newest first, with what is inside, and filters", async () => {
    await seed();
    const all = await deviceTrash(USER, ADA, "", "");
    expect(all.map((e) => [e.type, e.title, e.contents])).toEqual([
      ["event", "Dentist", {}],
      ["attachment", "receipt.png", {}],
      ["note", "Groceries", {}],
      ["calendar", "Trips", { event: 1 }],
      ["event", "Hotel", {}],
    ]);
    const trips = all.find((e) => e.title === "Trips");
    expect(trips).toMatchObject({ deleted_by_name: ADA.display_name, delete_batch_id: BATCH_CAL });
    expect(all.find((e) => e.title === "Groceries")?.deleted_by_name).toBeNull();
    expect(all.find((e) => e.title === "Hotel")?.container_name).toBe("Trips");
    expect((await deviceTrash(USER, ADA, "note", "")).map((e) => e.title)).toEqual(["Groceries"]);
    expect((await deviceTrash(USER, ADA, "", "gro")).map((e) => e.title)).toEqual(["Groceries"]);
  });
});

describe("trash page without the server", { timeout: 20_000 }, () => {
  function open() {
    stubApi({ "GET /me": () => json(ADA), "GET /trash": unreachable, "POST /sync/push": unreachable });
    renderApp("/trash");
    return userEvent.setup();
  }

  const row = async (title: string) =>
    (await screen.findByText(title, { selector: "li *" })).closest("li") as HTMLElement;

  it("shows the device's trash and restores an entry with its batch through the outbox", async () => {
    const db = await seed();
    const user = open();
    expect(await screen.findByText(/^Without a connection: what this device keeps/)).toBeInTheDocument();
    await user.click(within(await row("Trips")).getByRole("button", { name: "Restore" }));
    await waitFor(async () => {
      expect((await db.calendars.get(CAL))?.deleted_at).toBeNull();
    });
    expect((await db.items.get(id(10)))?.deleted_at).toBeNull(); // the event of the same batch
    const sent = (await db.outbox.toArray()).map((e) => [e.entity_type, e.entity_id, e.op]);
    expect(sent).toEqual(
      expect.arrayContaining([
        ["calendar", CAL, "restore"],
        ["item", id(10), "restore"],
      ]),
    );
    await waitFor(() => {
      expect(screen.queryByText("Trips", { selector: "li *" })).not.toBeInTheDocument();
    });
  });

  it("asks about a container in the trash too and restores both", async () => {
    const db = await seed();
    const user = open();
    await user.click(within(await row("Hotel")).getByRole("button", { name: "Restore" }));
    const dialog = await screen.findByRole("dialog", { name: "“Trips” is in the trash too" });
    expect((await db.items.get(id(13)))?.deleted_at).not.toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Restore both" }));
    await waitFor(async () => {
      expect((await db.items.get(id(13)))?.deleted_at).toBeNull();
    });
    expect((await db.calendars.get(CAL))?.deleted_at).toBeNull();
  });

  it("says that an attachment needs a connection", async () => {
    const db = await seed();
    const user = open();
    await user.click(within(await row("receipt.png")).getByRole("button", { name: "Restore" }));
    expect(await screen.findByText(/1 attachment needs a connection to be restored/)).toBeInTheDocument();
    expect((await db.attachments.get(id(20)))?.deleted_at).not.toBeNull();
    expect(await db.outbox.count()).toBe(0);
  });
});
