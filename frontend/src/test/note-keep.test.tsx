// +++===+++ 2026-12-13 11:30 +04 — Hasan Alizada — HAAL-253, HAAL-254 (maintainer decision, 2026-12-13: as in Google
// Keep). On the card only the checkbox checks an item and a click on its text opens the note; in the editor the
// checklist comes before the text; a tick of a stored item in the editor is written at once (notification, undo, no
// question on closing), a new item's tick waits for Save, and an undone tick goes back in a form with other changes.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { undoHistory } from "@/lib/undo";
import { localDb } from "@/sync/db";

import { json, me, noPush, renderApp, stubApi } from "./fake-api";

const USER = me().id;
const SHOPPING = "0199f000-0000-7000-8000-0000000000c1";

const note = {
  id: SHOPPING,
  kind: "note",
  container_kind: "note",
  container_id: SHOPPING,
  title: "Shopping",
  body: "For the weekend",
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
  id: `0199f000-0000-7000-8000-0000000002${String(n).padStart(2, "0")}`,
  item_id: SHOPPING,
  container_kind: "note",
  container_id: SHOPPING,
  text,
  position,
  checked,
  checked_at: checked ? "2026-12-13T08:00:00Z" : null,
  deleted_at: null,
  version: 1,
});

const MILK = item(1, "Milk", "B");
const BREAD = item(2, "Bread", "C");
const EGGS = item(3, "Eggs", "D", true);

async function open() {
  const db = await localDb(USER);
  await db.items.put(note);
  await db.checklistItems.bulkPut([MILK, BREAD, EGGS]);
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

async function openEditor(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: "Open Shopping" }));
  const editor = await screen.findByRole("dialog", { name: "Edit note" });
  expect(await within(editor).findByLabelText("Item 1")).toHaveValue("Milk");
  return editor;
}

describe("checklist notes as in Google Keep", { timeout: 20_000 }, () => {
  it("on the card a click on an item's text opens the note and checks nothing; the checkbox checks it", async () => {
    const { user } = await open();
    const card = await screen.findByRole("article", { name: "Shopping" });
    const list = within(card).getByRole("list", { name: "Checklist" });
    await user.click(within(list).getByText("Milk"));
    const editor = await screen.findByRole("dialog", { name: "Edit note" });
    expect(await outbox()).toEqual([]);
    expect(within(editor).getByRole("checkbox", { name: "Milk" })).not.toBeChecked();
    await user.click(within(editor).getByRole("button", { name: "Close" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Edit note" })).not.toBeInTheDocument();
    });

    // "+ 1 checked item" below the list opens it as well.
    await user.click(within(card).getByText("+ 1 checked item"));
    await screen.findByRole("dialog", { name: "Edit note" });
    await user.click(screen.getByRole("button", { name: "Close" }));

    await user.click(within(list).getByRole("checkbox", { name: "Milk" }));
    await screen.findByText("Checked Milk");
    expect(screen.queryByRole("dialog", { name: "Edit note" })).not.toBeInTheDocument();
    expect(await outbox()).toMatchObject([
      { entity_type: "checklist_item", entity_id: MILK.id, op: "update", data: { checked: true } },
    ]);
  });

  it("in the editor the checklist comes before the text, and Show / Hide checkboxes right after it", async () => {
    const { user } = await open();
    const editor = await openEditor(user);
    const firstItem = within(editor).getByLabelText("Item 1");
    const body = within(editor).getByLabelText("Note");
    expect(firstItem.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // HAAL-260: Hide checkboxes right under the items, before the text; Show checkboxes at the same place.
    const remove = within(editor).getByRole("button", { name: "Hide checkboxes" });
    const lastItem = within(editor)
      .getAllByLabelText(/^Item \d+$/)
      .at(-1);
    expect(lastItem?.compareDocumentPosition(remove)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(remove.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(remove);
    const add = within(editor).getByRole("button", { name: "Show checkboxes" });
    expect(add.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // HAAL-268: the change saves itself; the test ends once it is written.
    await waitFor(
      async () => {
        expect(await outbox()).toHaveLength(4); // the note and its three items
      },
      { timeout: 3000 },
    );
  });

  // +++===+++ 2026-12-29 — Hasan Alizada — HAAL-275 (D-165). Hiding the checkboxes loses nothing: Undo and Show
  // checkboxes both bring the items back, also after the change was written.
  it("Hide checkboxes turns the items into text; Undo and Show checkboxes bring them back", async () => {
    const { user, db } = await open();
    const editor = await openEditor(user);
    const names = () =>
      within(editor)
        .getAllByLabelText<HTMLInputElement>(/^Item \d+$/)
        .map((input) => input.value);
    const body = () => within(editor).getByLabelText<HTMLTextAreaElement>("Note").value;
    const [itemsBefore, bodyBefore] = [names(), body()];
    await user.click(within(editor).getByRole("button", { name: "Hide checkboxes" }));
    expect(body()).toContain("- [ ] Milk");
    // jsdom has no styles, so the toast over the dialog takes no pointer there (styles.css; the e2e test clicks it).
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(names()).toEqual(itemsBefore);
    expect(body()).toBe(bodyBefore);

    await user.click(within(editor).getByRole("button", { name: "Hide checkboxes" }));
    await waitFor(
      async () => {
        expect((await db.checklistItems.toArray()).filter((row) => !row.deleted_at)).toHaveLength(0);
      },
      { timeout: 3000 },
    );
    await user.click(within(editor).getByRole("button", { name: "Show checkboxes" }));
    expect(names()).toEqual(itemsBefore);
    expect(body()).toBe(bodyBefore);
    await user.click(within(editor).getByRole("button", { name: "Done" }));
    await waitFor(async () => {
      expect((await db.checklistItems.toArray()).filter((row) => !row.deleted_at)).toHaveLength(3);
      // Everything is written and recorded: nothing runs into the next test.
      expect(window.sessionStorage.getItem("haalendar.undo")).toContain("checkboxesShown");
    });
  });

  // HAAL-279: an earlier write of the editor coming back from the store is not a new item.
  it("switching the checkboxes back and forth quickly doubles nothing", async () => {
    const { user, db } = await open();
    const editor = await openEditor(user);
    for (let round = 0; round < 3; round++) {
      fireEvent.click(within(editor).getByRole("button", { name: "Hide checkboxes" }));
      fireEvent.click(within(editor).getByRole("button", { name: "Show checkboxes" }));
    }
    await waitFor(
      async () => {
        expect(await outbox()).not.toHaveLength(0);
        expect((await db.checklistItems.toArray()).filter((row) => !row.deleted_at)).toHaveLength(3);
        expect((await db.checklistItems.toArray()).length).toBe(12);
      },
      { timeout: 5000 },
    );
    await new Promise((resolve) => setTimeout(resolve, 1500)); // past the autosave
    expect(within(editor).getAllByLabelText(/^Item \d+$/)).toHaveLength(3);
    expect((await db.checklistItems.toArray()).filter((row) => !row.deleted_at)).toHaveLength(3);
    await user.click(within(editor).getByRole("button", { name: "Done" }));
    await waitFor(() => {
      expect(window.sessionStorage.getItem("haalendar.undo")).toContain("checkboxesShown");
    });
  });

  // +++===+++ 2026-12-18 — Hasan Alizada — HAAL-268 (D-162). A tick goes with the note's own save a moment later,
  // without a notification; closing asks nothing; a new item and its tick go the same way.
  it("a tick in the editor saves itself without a notification and closing asks nothing; a new item too", async () => {
    const { user, db } = await open();
    const editor = await openEditor(user);
    await user.click(within(editor).getByRole("checkbox", { name: "Milk" }));
    await waitFor(
      async () => {
        expect(await outbox()).toMatchObject([
          {
            entity_type: "checklist_item",
            entity_id: MILK.id,
            op: "update",
            base: { checked: false },
            data: { checked: true },
          },
        ]);
      },
      { timeout: 3000 },
    );
    expect(screen.queryByText("Checked Milk")).not.toBeInTheDocument();
    expect((await db.checklistItems.get(MILK.id))?.checked).toBe(true);
    await user.click(within(editor).getByRole("button", { name: "Close" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Edit note" })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Open Shopping" }));
    const again = await screen.findByRole("dialog", { name: "Edit note" });
    await user.click(await within(again).findByLabelText("Item 1"));
    await user.keyboard("{End}{Enter}Butter");
    await user.click(within(again).getByRole("checkbox", { name: "Butter" }));
    await user.click(within(again).getByRole("button", { name: "Done" }));
    await waitFor(async () => {
      const created = (await outbox()).filter(
        (entry) => entry.entity_type === "checklist_item" && entry.op === "create",
      );
      expect(created).toMatchObject([{ data: { text: "Butter", checked: true } }]);
    });
  });

  // +++===+++ 2026-12-29 — Hasan Alizada — HAAL-279 (D-167). A list made, ticked and hidden in one opening: the first undo
  // brings the checkboxes back with their ticks and they stay, the note is only taken back by the next one; the page
  // shows the result of an undo at once, never its parts.
  it("undoing the hiding brings the checklist back and keeps it", async () => {
    const { user, db } = await open();
    await user.click(screen.getAllByRole("button", { name: "New list" })[0]!);
    const editor = await screen.findByRole("dialog", { name: "New note" });
    await user.type(within(editor).getByLabelText("Title"), "Trip");
    await user.type(within(editor).getByLabelText("Item 1"), "Socks{Enter}");
    await user.type(within(editor).getByLabelText("Item 2"), "Passport");
    await user.click(within(editor).getByRole("checkbox", { name: "Passport" }));
    await user.click(within(editor).getByRole("button", { name: "Hide checkboxes" }));
    await user.click(within(editor).getByRole("button", { name: "Done" }));
    const trip = async () => (await db.items.toArray()).find((row) => row.title === "Trip");
    const listed = async () => {
      const id = (await trip())?.id;
      return (await db.checklistItems.toArray()).filter((row) => row.item_id === id && !row.deleted_at);
    };
    const card = await screen.findByRole("article", { name: "Trip" });
    await waitFor(async () => {
      expect((await trip())?.is_checklist).toBe(false);
      expect(await listed()).toHaveLength(0);
    });
    await waitFor(() => {
      expect(within(card).queryByRole("checkbox", { name: "Socks" })).not.toBeInTheDocument();
    });

    await waitFor(() => {
      expect(window.sessionStorage.getItem("haalendar.undo")).toContain("checkboxesHidden"); // recorded after closing
    });

    // The card shows unchecked items only ("+ 1 checked item" for the rest).
    const shown: boolean[] = [];
    const watch = new MutationObserver(() => {
      shown.push(within(card).queryByRole("checkbox", { name: "Socks" }) !== null);
    });
    watch.observe(card, { subtree: true, childList: true });
    await user.keyboard("{Control>}z{/Control}");
    expect(await screen.findByText(/^Undone: hiding the checkboxes of Trip/)).toBeInTheDocument();
    await waitFor(() => {
      expect(within(card).getByRole("checkbox", { name: "Socks" })).toBeInTheDocument();
    });
    watch.disconnect();
    // Once back, never away again.
    expect(shown.slice(shown.indexOf(true))).not.toContain(false);
    expect((await listed()).map((row) => [row.text, row.checked])).toEqual(
      expect.arrayContaining([
        ["Socks", false],
        ["Passport", true],
      ]),
    );
    expect(await trip()).toMatchObject({ is_checklist: true, body: "", deleted_at: null });

    await user.keyboard("{Control>}z{/Control}");
    await waitFor(async () => {
      expect((await trip())?.deleted_at).toBeTruthy();
    });
  });

  // +++===+++ 2026-12-18 — Hasan Alizada — HAAL-268 (D-162). The writes of one opening are one undo step.
  it("one opening is one undo step: Ctrl+Z after closing brings the note back as it was", async () => {
    const { user, db } = await open();
    const editor = await openEditor(user);
    await user.type(within(editor).getByLabelText("Title"), " list");
    await user.click(within(editor).getByRole("checkbox", { name: "Bread" }));
    await waitFor(
      async () => {
        expect((await db.items.get(SHOPPING))?.title).toBe("Shopping list");
      },
      { timeout: 3000 },
    );
    await user.type(within(editor).getByLabelText("Note"), " too");
    await user.click(within(editor).getByRole("button", { name: "Done" }));
    await waitFor(async () => {
      expect((await db.items.get(SHOPPING))?.body).toBe("For the weekend too");
    });
    expect((await db.checklistItems.get(BREAD.id))?.checked).toBe(true);
    await waitFor(() => {
      expect(undoHistory().done.at(-1)?.kind).toBe("batch");
    });

    await user.keyboard("{Control>}z{/Control}");
    await waitFor(async () => {
      expect((await db.items.get(SHOPPING))?.title).toBe("Shopping");
    });
    expect((await db.items.get(SHOPPING))?.body).toBe("For the weekend");
    expect((await db.checklistItems.get(BREAD.id))?.checked).toBe(false);
  });

  // +++===+++ 2026-12-16 — Hasan Alizada — HAAL-260 (maintainer decision, 2026-12-16). Ctrl+S saves the note also when
  // the focus is on the dialog itself, as after a click on an empty place of it once the new items are typed.
  // +++===+++ 2026-12-17 — Hasan Alizada — HAAL-267 (D-161). The folded "Checked (N)" group is kept in the note at
  // once and quietly: no notification, no question on closing, and the note opens folded again.
  it("the folded checked group is written at once without a notification and the note opens folded", async () => {
    const { user, db } = await open();
    const editor = await openEditor(user);
    const group = within(editor).getByRole("button", { name: /^Checked \(1\)/ });
    expect(group).toHaveAttribute("aria-expanded", "true");
    expect(within(editor).getByLabelText("Item 3")).toHaveValue("Eggs");
    await user.click(group);
    expect(group).toHaveAttribute("aria-expanded", "false");
    expect(within(editor).queryByDisplayValue("Eggs")).not.toBeInTheDocument();
    await waitFor(async () => {
      expect(await outbox()).toMatchObject([
        { entity_type: "item", entity_id: SHOPPING, op: "update", data: { checked_folded: true } },
      ]);
    });
    await waitFor(async () => {
      expect((await db.items.get(SHOPPING))?.checked_folded).toBe(true);
    });
    expect(screen.queryByRole("status", { name: /Shopping/ })).not.toBeInTheDocument();
    await user.click(within(editor).getByRole("button", { name: "Close" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Edit note" })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Open Shopping" }));
    const again = await screen.findByRole("dialog", { name: "Edit note" });
    expect(within(again).getByRole("button", { name: /^Checked \(1\)/ })).toHaveAttribute("aria-expanded", "false");
    expect(within(again).queryByDisplayValue("Eggs")).not.toBeInTheDocument();
  });

  it("Ctrl+S writes new items at once also with the focus on the dialog itself, and the note stays open", async () => {
    const { user, db } = await open();
    const editor = await openEditor(user);
    await user.click(within(editor).getByLabelText("Item 2"));
    await user.keyboard("{End}{Enter}Butter");
    editor.focus();
    expect(document.activeElement).toBe(editor);
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(async () => {
      const texts = (await db.checklistItems.where("item_id").equals(SHOPPING).toArray()).map((row) => row.text);
      expect(texts).toContain("Butter");
    });
    expect(screen.getByRole("dialog", { name: "Edit note" })).toBeInTheDocument();
  });
});
