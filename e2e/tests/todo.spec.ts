// +++===+++ 2026-10-30 — Hasan Alizada — HAAL-140. A note: create it and find it again after a reload (it reached the
// server and comes back from it).
import { expect, test, unique } from "../fixtures";

test("creates a note that is still there after a reload", async ({ page }) => {
  const title = unique("Call the bank");
  await page.goto("/todo");
  await page.getByRole("button", { name: "New note" }).first().click();
  const editor = page.getByRole("dialog", { name: "New note" });
  await editor.getByLabel("Title").fill(title);
  await editor.getByRole("button", { name: "Done" }).click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole("article", { name: title })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("article", { name: title })).toBeVisible();
});

// +++===+++ 2026-11-17 22:40 +04 — Hasan Alizada — HAAL-102. A personal label (D-109): made in the note editor, put on
// the note with Save, still there after a reload, and the Labels menu filters by it (`?labels=`).
test("labels a note and filters by the label", async ({ page }) => {
  const title = unique("Pack for the trip");
  const other = unique("Pay the rent");
  const name = unique("Trips");
  await page.goto("/todo");
  for (const note of [other, title]) {
    await page.getByRole("button", { name: "New note" }).first().click();
    const editor = page.getByRole("dialog", { name: "New note" });
    await editor.getByLabel("Title").fill(note);
    if (note === title) {
      await editor.getByRole("button", { name: "New label…" }).click();
      const dialog = page.getByRole("dialog", { name: "New label" });
      await dialog.getByLabel("Name").fill(name);
      await dialog.getByRole("button", { name: "Create" }).click();
      await expect(dialog).toBeHidden();
      await expect(editor.getByRole("button", { name, pressed: true })).toBeVisible();
    }
    await editor.getByRole("button", { name: "Done" }).click();
    await expect(editor).toBeHidden();
  }
  await expect(page.getByRole("article", { name: title })).toContainText(name);

  await page.reload();
  await expect(page.getByRole("article", { name: title })).toContainText(name);
  await page.getByRole("button", { name: "Labels", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name }).click();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/[?&]labels=/);
  await expect(page.getByRole("article", { name: title })).toBeVisible();
  await expect(page.getByRole("article", { name: other })).toBeHidden();
});

// +++===+++ 2026-11-18 15:40 +04 — Hasan Alizada — HAAL-103. The manual order (D-110): a note moved with Alt+↓ and one
// dragged by its handle keep their places after a reload (the position reached the server); the List layout is kept too.
test("orders notes by keyboard and by dragging, and keeps the list layout", async ({ page }) => {
  const first = unique("Water the plants");
  const second = unique("Book the tickets");
  await page.goto("/todo");
  for (const title of [first, second]) {
    await page.getByRole("button", { name: "New note" }).first().click();
    const editor = page.getByRole("dialog", { name: "New note" });
    await editor.getByLabel("Title").fill(title);
    await editor.getByRole("button", { name: "Done" }).click();
    await expect(editor).toBeHidden();
  }
  // Both are in the same section (the user's unpinned notes), whatever its heading.
  const order = async () => {
    const names = await page
      .getByRole("article")
      .evaluateAll((cards) => cards.map((c) => c.getAttribute("aria-label")));
    if (!names.includes(first) || !names.includes(second)) return Number.NaN;
    return names.indexOf(first) - names.indexOf(second);
  };
  // The move has reached the server before the page is reloaded (a reload with a change still to send is held).
  const sent = () => page.waitForResponse((r) => r.url().endsWith("/api/v1/sync/push") && r.ok());
  // A new note goes on top: the second one is first.
  await expect.poll(order).toBeGreaterThan(0);

  await page.getByRole("button", { name: `Open ${second}` }).focus();
  let pushed = sent();
  await page.keyboard.press("Alt+ArrowDown");
  await pushed;
  await expect(page.getByText(`Moved ${second}`).first()).toBeVisible();
  await expect.poll(order).toBeLessThan(0);
  await page.reload();
  await expect.poll(order).toBeLessThan(0);

  const handle = page.getByRole("button", { name: `Drag ${second} to another place` });
  const target = page.getByRole("article", { name: first });
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("no box to drag");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  pushed = sent();
  await page.mouse.up();
  await pushed;
  await expect.poll(order).toBeGreaterThan(0);
  await page.reload();
  await expect.poll(order).toBeGreaterThan(0);

  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/api/v1/me/settings") && r.request().method() === "PATCH" && r.ok(),
  );
  await page.getByRole("radio", { name: "List" }).click();
  await saved;
  await page.reload();
  await expect(page.getByRole("radio", { name: "List" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("radio", { name: "Grid" }).click();
  await expect(page.getByRole("radio", { name: "Grid" })).toHaveAttribute("aria-checked", "true");
});

// +++===+++ 2026-11-23 22:10 +04 — Hasan Alizada — HAAL-104. The due date of a note (D-121): set in the editor, shown on
// the card with "Overdue" when passed, still there after a reload (it reached the server and comes back from it).
test("gives a note a due date that is still there after a reload", async ({ page }) => {
  const title = unique("Renew the passport");
  await page.goto("/todo");
  await page.getByRole("button", { name: "New note" }).first().click();
  const editor = page.getByRole("dialog", { name: "New note" });
  await editor.getByLabel("Title").fill(title);
  await editor.getByLabel("Due date").fill("2020-01-15");
  await editor.getByLabel("Time (optional)").fill("09:30");
  const pushed = page.waitForResponse((r) => r.url().endsWith("/api/v1/sync/push") && r.ok());
  await editor.getByRole("button", { name: "Done" }).click();
  await expect(editor).toBeHidden();
  const card = page.getByRole("article", { name: title });
  await expect(card.getByLabel(/^Overdue, due .*2020/)).toBeVisible();
  await pushed;

  await page.reload();
  await expect(page.getByRole("article", { name: title }).getByLabel(/^Overdue, due .*2020/)).toBeVisible();
  await page.getByRole("button", { name: `Open ${title}` }).click();
  await expect(page.getByRole("dialog", { name: "Edit note" }).getByLabel("Time (optional)")).toHaveValue("09:30");
});

// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-275 (D-165). Hiding the checkboxes keeps the items as text: Undo works in
// the note still open, and after a reload Show checkboxes brings the items back with their ticks.
test("hides the checkboxes of a note without losing its items", async ({ page }) => {
  const title = unique("Groceries");
  await page.goto("/todo");
  await page.getByRole("button", { name: "New list" }).first().click();
  const editor = page.getByRole("dialog", { name: "New note" });
  await editor.getByLabel("Title").fill(title);
  await editor.getByLabel("Item 1", { exact: true }).fill("Milk");
  await editor.getByLabel("Item 1", { exact: true }).press("Enter");
  await editor.getByLabel("Item 2", { exact: true }).fill("Bread");
  await editor.getByRole("checkbox", { name: "Bread" }).click();
  const text = editor.getByLabel("Note", { exact: true });
  await editor.getByRole("button", { name: "Hide checkboxes" }).click();
  await expect(text).toHaveValue("- [ ] Milk\n- [x] Bread");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(editor.getByLabel("Item 1", { exact: true })).toHaveValue("Milk");
  await expect(text).toHaveValue("");

  await editor.getByRole("button", { name: "Hide checkboxes" }).click();
  await editor.getByRole("button", { name: "Done" }).click();
  await expect(editor).toBeHidden();
  await expect(page.getByRole("article", { name: title })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: `Open ${title}` }).click();
  const again = page.getByRole("dialog", { name: "Edit note" });
  await expect(again.getByLabel("Note", { exact: true })).toHaveValue("- [ ] Milk\n- [x] Bread");
  await again.getByRole("button", { name: "Show checkboxes" }).click();
  await expect(again.getByLabel("Item 1", { exact: true })).toHaveValue("Milk");
  await expect(again.getByRole("checkbox", { name: "Bread" })).toBeChecked();
  await again.getByRole("button", { name: "Done" }).click();
  await expect(again).toBeHidden();
});

// +++===+++ 2026-12-31 19:46 +04 — Hasan Alizada — HAAL-284 (D-169). A long item and a long title wrap and stay whole in
// view, on a phone too; Enter still adds the next item.
test("wraps a long checklist item and a long title", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/todo");
  await page.getByRole("button", { name: "New list" }).first().click();
  const editor = page.getByRole("dialog", { name: "New note" });
  const long = "Ask at the station which of the two morning trains to the mountains takes bicycles on a holiday";
  const item = editor.getByLabel("Item 1", { exact: true });
  const heading = editor.getByLabel("Title");
  for (const field of [heading, item]) {
    const height = () => field.evaluate((element) => element.getBoundingClientRect().height);
    const one = await height();
    await field.fill(field === heading ? `${unique("Trip")} ${long}` : long);
    expect(await height()).toBeGreaterThan(one + 15);
    const hidden = await field.evaluate((element) => [
      element.scrollHeight - element.clientHeight,
      element.scrollWidth - element.clientWidth,
    ]);
    expect(Math.max(...hidden)).toBeLessThanOrEqual(1);
  }
  await item.press("Enter");
  await expect(item).toHaveValue(long);
  await expect(editor.getByLabel("Item 2", { exact: true })).toBeFocused();
  await editor.getByRole("button", { name: "Done" }).click();
  await expect(editor).toBeHidden();
});

// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-276 (D-166). Items removed from a checklist come back from the note's
// History, and are still there after a reload (the server restored them).
test("brings removed checklist items back from the History", async ({ page }) => {
  const title = unique("Suitcase");
  await page.goto("/todo");
  await page.getByRole("button", { name: "New list" }).first().click();
  const editor = page.getByRole("dialog", { name: "New note" });
  await editor.getByLabel("Title").fill(title);
  await editor.getByLabel("Item 1", { exact: true }).fill("Socks");
  await editor.getByLabel("Item 1", { exact: true }).press("Enter");
  await editor.getByLabel("Item 2", { exact: true }).fill("Passport");
  await editor.getByRole("button", { name: "Done" }).click();
  await expect(editor).toBeHidden();

  await page.getByRole("button", { name: `Open ${title}` }).click();
  const again = page.getByRole("dialog", { name: "Edit note" });
  const names = again.getByLabel(/^Item \d+$/);
  await expect(names).toHaveCount(2);
  for (const left of [1, 0]) {
    await again
      .getByRole("button", { name: /^Remove (Socks|Passport)$/ })
      .first()
      .click();
    await expect(names).toHaveCount(left);
  }
  await again.getByText("History", { exact: true }).click();
  // The server has them back before the page is reloaded.
  const sent = page.waitForResponse(
    (r) => r.url().endsWith("/api/v1/sync/push") && r.ok() && (r.request().postData() ?? "").includes('"restore"'),
  );
  await again.getByRole("button", { name: "Restore all 2 items" }).click();
  await sent;
  await expect(names).toHaveCount(2);
  await again.getByRole("button", { name: "Done" }).click();
  await expect(again).toBeHidden();
  await expect(page.getByRole("article", { name: title })).toContainText("Passport");
  await page.reload();
  await expect(page.getByRole("article", { name: title })).toContainText("Socks");
  await expect(page.getByRole("article", { name: title })).toContainText("Passport");
});

// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-279 (D-167). A list made and hidden in one opening: undoing the hiding from
// the History brings the checkboxes back with their ticks, and they stay.
test("undoing the hiding of the checkboxes keeps the checklist", async ({ page }) => {
  const title = unique("Picnic");
  await page.goto("/todo");
  await page.getByRole("button", { name: "New list" }).first().click();
  const editor = page.getByRole("dialog", { name: "New note" });
  await editor.getByLabel("Title").fill(title);
  await editor.getByLabel("Item 1", { exact: true }).fill("Blanket");
  await editor.getByLabel("Item 1", { exact: true }).press("Enter");
  await editor.getByLabel("Item 2", { exact: true }).fill("Bread");
  await editor.getByRole("checkbox", { name: "Bread" }).click();
  await editor.getByRole("button", { name: "Hide checkboxes" }).click();
  await editor.getByRole("button", { name: "Done" }).click();
  await expect(editor).toBeHidden();
  const card = page.getByRole("article", { name: title });
  await expect(card).toBeVisible();
  await page.keyboard.press("Alt+h");
  const history = page.getByRole("dialog", { name: "History" });
  await history.getByRole("button", { name: `Undo up to: hiding the checkboxes of ${title}` }).click();
  // The undo is over: nothing takes the items away again.
  await expect(page.getByText(/^Undone: /)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(history).toBeHidden();
  await expect(card.getByRole("checkbox", { name: "Blanket" })).not.toBeChecked();
  await expect(card).toContainText("1 checked item");
});
