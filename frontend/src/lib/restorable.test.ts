// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-276 (D-166). What the History can bring back: only what is still missing.
import { describe, expect, it } from "vitest";

import { type OnDevice, missingRows, removedTogether } from "./restorable";

const at = (seconds: number) => new Date(Date.UTC(2026, 11, 29, 10, 0, seconds)).toISOString();
const note = { id: "n", kind: "note", body: "- [ ] Eggs\nFor Sunday" };
const item = (id: string, text: string, deleted: string | null) => ({ id, item_id: "n", text, deleted_at: deleted });

const device = (rows: Partial<OnDevice["rows"]>): OnDevice => ({
  rows: { checklist_item: [], item_label: [], card_assignee: [], link: [], attachment: [], comment: [], ...rows },
  labels: new Set(["red"]),
  items: new Set(["other"]),
  members: new Set(["bob"]),
});
const ids = (rows: readonly Record<string, unknown>[]) => rows.map((row) => row.id);

describe("missingRows", () => {
  it("offers removed items, not those typed anew, kept in the text or of another note", () => {
    const rows = [
      item("a", "Milk", at(1)),
      item("b", "Bread", at(1)),
      item("b2", "Bread", null),
      item("c", "Eggs", at(1)),
      { ...item("d", "Tea", at(1)), item_id: "other" },
    ];
    expect(ids(missingRows("checklist_item", note, device({ checklist_item: rows })))).toEqual(["a"]);
  });

  it("offers a label, a person and a link only while they still exist", () => {
    const off = { item_id: "n", deleted_at: at(1) };
    const labels = [
      { ...off, id: "l1", label_id: "red" },
      { ...off, id: "l2", label_id: "gone" },
    ];
    expect(ids(missingRows("item_label", note, device({ item_label: labels })))).toEqual(["l1"]);
    const people = [
      { ...off, id: "p1", user_id: "bob" },
      { ...off, id: "p2", user_id: "left" },
    ];
    expect(ids(missingRows("card_assignee", note, device({ card_assignee: people })))).toEqual(["p1"]);
    const links = [
      { id: "k1", from_item_id: "other", to_item_id: "n", deleted_at: at(1) },
      { id: "k2", from_item_id: "n", to_item_id: "trashed", deleted_at: at(1) },
    ];
    expect(ids(missingRows("link", note, device({ link: links })))).toEqual(["k1"]);
  });
});

describe("removedTogether", () => {
  it("groups removals a moment apart, each text once", () => {
    const rows = [
      item("a", "Milk", at(1)),
      item("b", "Tea", at(3)),
      item("b2", "Tea", at(4)),
      item("z", "Old", at(40)),
    ];
    expect(ids(removedTogether("a", rows))).toEqual(["a", "b"]);
    expect(ids(removedTogether("z", rows))).toEqual(["z"]);
    expect(removedTogether("unknown", rows)).toEqual([]);
  });
});
