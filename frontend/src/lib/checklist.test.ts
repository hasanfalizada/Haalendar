// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-101. Checklist logic (D-88): groups, positions kept where they fit, what
// Save writes, where an unchecked item goes back.
import { describe, expect, it } from "vitest";

import {
  MAX_ITEMS,
  checklistChanges,
  checklistOf,
  entriesOf,
  listAsText,
  pastedLines,
  reposition,
  textAsList,
  uncheckedIndex,
} from "./checklist";
import { comparePositions } from "./position";

const item = (id: string, text: string, position: string, checked = false, extra: object = {}) => ({
  id,
  item_id: "n1",
  text,
  position,
  checked,
  deleted_at: null,
  ...extra,
});

const stored = [
  item("a", "Milk", "M"),
  item("b", "Bread", "U", true),
  item("c", "Eggs", "k"),
  item("d", "Old", "A", false, { deleted_at: "2026-10-01T00:00:00Z" }),
  { ...item("e", "Other note", "B"), item_id: "n2" },
];

describe("checklists", () => {
  it("groups a note's live items: unchecked by position, then checked", () => {
    const groups = checklistOf(stored, "n1");
    expect(groups.unchecked.map((row) => row.id)).toEqual(["a", "c"]);
    expect(groups.checked.map((row) => row.id)).toEqual(["b"]);
    expect(entriesOf(groups)).toEqual([
      { id: "a", text: "Milk", checked: false },
      { id: "c", text: "Eggs", checked: false },
      { id: "b", text: "Bread", checked: true },
    ]);
  });

  it("keeps positions that still fit and gives moved or new items a key between their neighbours", () => {
    expect(reposition(["A", "M", "U"])).toEqual(["A", "M", "U"]);
    const moved = reposition(["U", "A", "M"]);
    expect(moved.slice(1)).toEqual(["A", "M"]);
    const fresh = reposition(["A", null, "M", null]);
    expect([fresh[0], fresh[2]]).toEqual(["A", "M"]);
    expect([...fresh].sort(comparePositions)).toEqual(fresh);
  });

  it("Save writes new, changed and removed items; a checked item keeps its position", () => {
    const changes = checklistChanges(
      "n1",
      checklistOf(stored, "n1").unchecked.concat(checklistOf(stored, "n1").checked),
      [
        { id: "c", text: "Eggs ", checked: false },
        { id: "a", text: "Oat milk", checked: true },
        { id: "x", text: "Butter", checked: false },
        { id: "y", text: "   ", checked: false },
        { id: "b", text: "Bread", checked: true },
      ],
    );
    expect(changes.create).toMatchObject([{ id: "x", data: { item_id: "n1", text: "Butter", checked: false } }]);
    const butter = String(changes.create[0]?.data.position);
    expect(comparePositions("k", butter)).toBeLessThan(0);
    expect(changes.update).toEqual([
      { id: "a", base: { text: "Milk", checked: false }, data: { text: "Oat milk", checked: true } },
    ]);
    expect(changes.remove).toEqual([]);
    expect(checklistChanges("n1", [item("a", "Milk", "M")], []).remove).toEqual(["a"]);
  });

  it("an unchecked item goes back before the first unchecked one with a later position", () => {
    const positions: Record<string, string> = { a: "M", c: "k", b: "U" };
    const entries = [
      { id: "a", text: "Milk", checked: false },
      { id: "c", text: "Eggs", checked: false },
    ];
    expect(uncheckedIndex(entries, "U", (id) => positions[id] ?? null)).toBe(1);
    expect(uncheckedIndex(entries, "A", (id) => positions[id] ?? null)).toBe(0);
    expect(uncheckedIndex(entries, null, (id) => positions[id] ?? null)).toBe(2);
  });
});

// +++===+++ 2026-12-05 14:00 +04 — Hasan Alizada — HAAL-236. Pasted lines become items.
describe("pasted lines", () => {
  it("splits on every kind of line break, skips blank lines and drops list markers", () => {
    expect(pastedLines("Milk\r\nBread\n\n  Eggs  \rTea")).toEqual([
      { text: "Milk", checked: false },
      { text: "Bread", checked: false },
      { text: "Eggs", checked: false },
      { text: "Tea", checked: false },
    ]);
    expect(pastedLines("- Milk\n* Bread\n• Eggs\n1. Tea\n2) Jam\n- [ ] Rice\n- [x] Salt\n[X] Oil")).toEqual([
      { text: "Milk", checked: false },
      { text: "Bread", checked: false },
      { text: "Eggs", checked: false },
      { text: "Tea", checked: false },
      { text: "Jam", checked: false },
      { text: "Rice", checked: false },
      { text: "Salt", checked: true },
      { text: "Oil", checked: true },
    ]);
  });

  it("leaves one line, and text that only looks like a marker, as it is", () => {
    expect(pastedLines("Milk")).toBeNull();
    expect(pastedLines("Milk\n\n")).toBeNull();
    expect(pastedLines("-5 degrees\n2026 plan")).toEqual([
      { text: "-5 degrees", checked: false },
      { text: "2026 plan", checked: false },
    ]);
  });

  it("cuts a line to the item length", () => {
    expect(pastedLines(`${"a".repeat(600)}\nb`)?.[0]?.text).toHaveLength(500);
  });
});

// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-275 (D-165). The items as text and back.
describe("a checklist as text", () => {
  const entries = [
    { id: "a", text: "Milk", checked: false },
    { id: "b", text: " ", checked: false },
    { id: "c", text: "Bread *fresh*", checked: true },
  ];

  it("keeps the items, their ticks and the text", () => {
    const text = listAsText(entries, "For Sunday\n\n- plain line");
    expect(text).toBe("- [ ] Milk\n- [x] Bread *fresh*\n\nFor Sunday\n\n- plain line");
    expect(textAsList(text)).toEqual({
      items: [
        { text: "Milk", checked: false },
        { text: "Bread *fresh*", checked: true },
      ],
      body: "For Sunday\n\n- plain line",
    });
    expect(textAsList(listAsText(entries, "")).body).toBe("");
    expect(listAsText([], "Text")).toBe("Text");
  });

  it("leaves text without task lines, code blocks and what does not fit as they are", () => {
    expect(textAsList("Just\ntext")).toEqual({ items: [], body: "Just\ntext" });
    const code = "```\n- [ ] not an item\n```";
    expect(textAsList(code)).toEqual({ items: [], body: code });
    const many = Array.from({ length: MAX_ITEMS + 1 }, (_, index) => `- [ ] ${String(index)}`).join("\n");
    expect(textAsList(many).items).toHaveLength(MAX_ITEMS);
    expect(textAsList(many).body).toBe(`- [ ] ${String(MAX_ITEMS)}`);
  });
});
