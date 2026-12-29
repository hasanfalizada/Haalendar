// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-276 (D-166). The History of an open note brings back what was removed: a
// checklist thrown away whole returns with one button, the checklist view with it, and stays after the note's own
// save; an earlier text shows and goes back into the note; a view share offers neither.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { localDb } from "@/sync/db";

import { json, me, noPush, renderApp, stubApi } from "./fake-api";

const USER = me().id;
const NOTE = "0199f000-0000-7000-8000-0000000000e1";
const GONE = "2026-12-29T10:00:00Z";
const ITEMS = ["Milk", "Bread"].map((text, index) => ({
  id: `0199f000-0000-7000-8000-0000000000f${String(index)}`,
  item_id: NOTE,
  container_kind: "note",
  container_id: NOTE,
  text,
  checked: index === 1,
  position: ["B", "M"][index],
  deleted_at: GONE,
  version: 2,
}));

const record = (over: Record<string, unknown>) => ({
  id: crypto.randomUUID(),
  occurred_at: GONE,
  actor_id: USER,
  actor_name: "Ada Admin",
  action: "update",
  entity_type: "item",
  entity_id: NOTE,
  before: null,
  after: null,
  ...over,
});

async function open(share?: Record<string, unknown>) {
  window.localStorage.clear();
  window.sessionStorage.clear();
  const db = await localDb(USER);
  await db.items.put({
    id: NOTE,
    kind: "note",
    container_kind: "note",
    container_id: NOTE,
    owner_id: share ? "someone-else" : USER,
    title: "Shopping",
    body: "Now",
    is_checklist: false,
    pinned: false,
    color: "green",
    priority: "medium",
    position: "C",
    deleted_at: null,
    archived_at: null,
    version: 3,
  });
  await db.checklistItems.bulkPut(ITEMS);
  if (share) await db.shares.put(share);
  stubApi({
    "GET /me": () => json(me()),
    "POST /sync/push": noPush,
    [`GET /items/${NOTE}/history`]: () =>
      json({
        data: [
          ...ITEMS.map((item) => record({ action: "delete", entity_type: "checklist_item", entity_id: item.id })),
          record({ occurred_at: "2026-12-28T10:00:00Z", before: { body: "Before" }, after: { body: "Now" } }),
        ],
        next_cursor: null,
      }),
  });
  renderApp("/todo");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Open Shopping" }));
  const editor = await screen.findByRole("dialog", { name: "Edit note" });
  const summary = within(editor).getByText("History", { exact: true });
  fireEvent.click(summary);
  // jsdom does not toggle <details> on a click of its summary in every version: make sure it is open.
  const details = summary.closest("details");
  if (details && !details.open) details.open = true;
  await within(editor).findByText(/removed “Milk” from the checklist/);
  return { user, db, editor };
}

describe("restoring from the History", { timeout: 20_000 }, () => {
  it("brings a removed checklist back at once, and it stays after the note's own save", async () => {
    const { user, db, editor } = await open();
    // A change not written yet: it is written first and does not take the items off again.
    await user.type(within(editor).getByLabelText("Title"), "!");
    await user.click(within(editor).getByRole("button", { name: "Restore all 2 items" }));
    expect(await within(editor).findByLabelText("Item 1")).toHaveValue("Milk");
    expect(within(editor).getByRole("checkbox", { name: "Bread" })).toBeChecked();
    expect(within(editor).queryByRole("button", { name: /^Restore/ })).not.toBeInTheDocument();
    await user.click(within(editor).getByRole("button", { name: "Done" }));
    await waitFor(async () => {
      expect(await db.items.get(NOTE)).toMatchObject({ title: "Shopping!", is_checklist: true });
    });
    const items = await db.checklistItems.toArray();
    expect(items.map((item) => item.deleted_at)).toEqual([null, null]);
    expect((await db.outbox.toArray()).filter((entry) => entry.op === "restore")).toHaveLength(2);
  });

  it("restores a single item, and puts an earlier text back into the note", async () => {
    const { user, db, editor } = await open();
    await user.click(within(editor).getByRole("button", { name: "Restore Bread" }));
    expect(await within(editor).findByRole("checkbox", { name: "Bread" })).toBeChecked();
    expect(await within(editor).findByRole("button", { name: "Restore Milk" })).toBeInTheDocument();
    fireEvent.click(within(editor).getByText("Earlier text"));
    expect(within(editor).getByText("Before")).toBeInTheDocument();
    fireEvent.click(within(editor).getByRole("button", { name: "Use this text", hidden: true }));
    expect(within(editor).getByLabelText("Note")).toHaveValue("Before");
    await user.click(within(editor).getByRole("button", { name: "Done" }));
    await waitFor(async () => {
      expect(await db.items.get(NOTE)).toMatchObject({ body: "Before" });
    });
  });

  it("offers nothing on a note shared for viewing", async () => {
    const { editor } = await open({
      id: "s1",
      container_kind: "note",
      container_id: NOTE,
      owner_id: "someone-else",
      grantee_id: USER,
      permission: "view",
      deleted_at: null,
      version: 1,
    });
    expect(within(editor).queryByRole("button", { name: /^Restore/ })).not.toBeInTheDocument();
    expect(within(editor).queryByText("Earlier text")).not.toBeInTheDocument();
  });
});
