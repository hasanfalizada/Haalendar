// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-101. Checklists on the To-Do page (FR-TODO-02, D-88): the card shows up to
// 8 unchecked items with working checkboxes and the counts of the rest; New list opens the editor with a checklist —
// Enter adds the next item, Backspace in an empty one removes it, Alt+↑ moves one up — and Save writes the note and
// its items in order as one undo step; checking in the editor sends the item to "Checked"; Remove checklist deletes
// the items.
// +++===+++ 2026-12-13 11:30 +04 — Hasan Alizada — HAAL-254. A tick in the editor is written at once
// (note-keep.test.tsx).
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { comparePositions } from "@/lib/position";
import { undoHistory } from "@/lib/undo";
import { localDb } from "@/sync/db";

import { json, me, noPush, renderApp, stubApi } from "./fake-api";

const USER = me().id;
const SHOPPING = "0199f000-0000-7000-8000-0000000000b1";

const note = {
  id: SHOPPING,
  kind: "note",
  container_kind: "note",
  container_id: SHOPPING,
  title: "Shopping",
  body: "",
  color: "yellow",
  priority: "medium",
  pinned: false,
  archived_at: null,
  position: "U",
  is_checklist: true,
  deleted_at: null,
  version: 2,
};

const item = (n: number, text: string, position: string, checked = false) => ({
  id: `0199f000-0000-7000-8000-0000000001${String(n).padStart(2, "0")}`,
  item_id: SHOPPING,
  container_kind: "note",
  container_id: SHOPPING,
  text,
  position,
  checked,
  checked_at: checked ? "2026-10-29T10:00:00Z" : null,
  deleted_at: null,
  version: 1,
});

const ITEMS = [
  item(1, "Milk", "B"),
  item(2, "Bread", "C", true),
  ...Array.from({ length: 9 }, (_, i) => item(10 + i, `Thing ${String(i + 1)}`, `D${String(i + 1)}`)),
];

async function open() {
  const db = await localDb(USER);
  await db.items.put(note);
  await db.checklistItems.bulkPut(ITEMS);
  // Pushes never answer here, so the outbox keeps what the page wrote.
  stubApi({ "GET /me": () => json(me()), "POST /sync/push": noPush });
  renderApp("/todo");
  await screen.findByRole("button", { name: /Account menu/ });
  return { user: userEvent.setup(), db };
}

async function outbox() {
  const db = await localDb(USER);
  return db.outbox.orderBy("seq").toArray();
}

describe("checklists", { timeout: 20_000 }, () => {
  it("the card shows 8 unchecked items with working checkboxes and the counts of the rest", async () => {
    const { user, db } = await open();
    const card = await screen.findByRole("article", { name: "Shopping" });
    const list = within(card).getByRole("list", { name: "Checklist" });
    expect(within(list).getAllByRole("checkbox")).toHaveLength(8);
    expect(within(list).getAllByRole("listitem")[0]).toHaveTextContent("Milk");
    expect(within(card).getByText("+ 2 more items")).toBeInTheDocument();
    expect(within(card).getByText("+ 1 checked item")).toBeInTheDocument();

    await user.click(within(list).getByRole("checkbox", { name: "Milk" }));
    const toast = await screen.findByText("Checked Milk");
    expect(await outbox()).toMatchObject([
      {
        entity_type: "checklist_item",
        entity_id: ITEMS[0]?.id,
        op: "update",
        base: { checked: false },
        data: { checked: true },
      },
    ]);
    await waitFor(() => {
      expect(within(card).getByText("+ 2 checked items")).toBeInTheDocument();
    });
    await user.click(within(toast.closest("li") ?? document.body).getByRole("button", { name: "Undo" }));
    await waitFor(async () => {
      expect((await db.checklistItems.get(String(ITEMS[0]?.id)))?.checked).toBe(false);
    });
  });

  // +++===+++ 2026-12-18 — Hasan Alizada — HAAL-268 (D-162). Done closes and writes; no notification; Ctrl+Z undoes the opening.
  it("New list: Enter adds the next item, Backspace removes an empty one, Alt+↑ moves one; Done writes them in order", async () => {
    const { user, db } = await open();
    await user.click(await screen.findByRole("button", { name: "New list" }));
    const editor = await screen.findByRole("dialog", { name: "New note" });
    await user.type(within(editor).getByLabelText("Title"), "Packing");
    await user.click(within(editor).getByLabelText("Item 1"));
    await user.keyboard("Passport{Enter}Charger{Enter}{Backspace}");
    expect(within(editor).queryByLabelText("Item 3")).not.toBeInTheDocument();
    expect(within(editor).getByLabelText("Item 2")).toHaveFocus();
    await user.keyboard("{Enter}Socks{Alt>}{ArrowUp}{/Alt}");
    await waitFor(() => {
      expect(within(editor).getByLabelText("Item 2")).toHaveValue("Socks");
    });
    // UAT finding F18: the keys are named to assistive technology, and the move is told.
    expect(within(editor).getByLabelText("Item 2")).toHaveAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
    expect(within(editor).getByText("“Socks” moved to place 2 of 3")).toBeInTheDocument();
    await user.click(within(editor).getByRole("button", { name: "Done" }));
    await waitFor(async () => {
      expect(await outbox()).toHaveLength(4);
    });
    // The modal editor blocks the page until it has closed.
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "New note" })).not.toBeInTheDocument();
    });
    expect(screen.queryByText("Created Packing")).not.toBeInTheDocument();

    const writes = await outbox();
    expect(writes[0]).toMatchObject({ entity_type: "item", op: "create", data: { kind: "note", is_checklist: true } });
    const created = writes.slice(1).map((entry) => [entry.entity_type, entry.op, entry.data?.text]);
    expect(created).toEqual([
      ["checklist_item", "create", "Passport"],
      ["checklist_item", "create", "Socks"],
      ["checklist_item", "create", "Charger"],
    ]);
    const positions = writes.slice(1).map((entry) => String(entry.data?.position));
    expect([...positions].sort(comparePositions)).toEqual(positions);

    await waitFor(() => {
      expect(undoHistory().done.at(-1)?.kind).toBe("batch");
    });
    await user.keyboard("{Control>}z{/Control}");
    await waitFor(async () => {
      expect((await db.items.get(String(writes[0]?.entity_id)))?.deleted_at).toBeTruthy();
    });
  });

  // +++===+++ 2026-12-18 — Hasan Alizada — HAAL-268 (D-162). The tick goes with the note's own write, without a notification.
  it("checking in the editor sends an item to Checked; Hide checkboxes keeps the items in the text", async () => {
    const { user } = await open();
    await user.click(await screen.findByRole("button", { name: "Open Shopping" }));
    const editor = await screen.findByRole("dialog", { name: "Edit note" });
    expect(await within(editor).findByLabelText("Item 1")).toHaveValue("Milk");
    await user.click(within(editor).getByRole("checkbox", { name: "Milk" }));
    expect(within(editor).getByRole("button", { name: "Checked (2)" })).toHaveAttribute("aria-expanded", "true");
    expect(within(editor).getByLabelText("Item 1")).toHaveValue("Thing 1");
    await user.click(within(editor).getByRole("button", { name: "Done" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Edit note" })).not.toBeInTheDocument();
    });
    await waitFor(async () => {
      expect(await outbox()).toMatchObject([
        { entity_type: "checklist_item", entity_id: ITEMS[0]?.id, op: "update", data: { checked: true } },
      ]);
    });
    expect(screen.queryByText("Checked Milk")).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Open Shopping" }));
    const again = await screen.findByRole("dialog", { name: "Edit note" });
    await user.click(within(again).getByRole("button", { name: "Hide checkboxes" }));
    // HAAL-275: nothing is lost, the ticks included.
    expect(within(again).getByLabelText<HTMLTextAreaElement>("Note").value).toContain("- [x] Milk");
    await user.click(within(again).getByRole("button", { name: "Done" }));
    await waitFor(async () => {
      const writes = await outbox();
      expect(writes.filter((entry) => entry.entity_type === "checklist_item" && entry.op === "delete")).toHaveLength(
        ITEMS.length,
      );
    });
    const writes = await outbox();
    expect(writes.find((entry) => entry.entity_type === "item")).toMatchObject({
      op: "update",
      base: { is_checklist: true },
      data: { is_checklist: false, body: expect.stringContaining("- [ ] Thing 1\n") as string },
    });
  });
});
