// +++===+++ 2026-12-05 14:00 +04 — Hasan Alizada — HAAL-236. Pasting several lines into a checklist item makes one item
// per line (maintainer decision, 2026-12-05: as in Trello and Google Keep), in the editor of notes and of cards alike.
import { fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { ChecklistEditor } from "@/components/todo/ChecklistEditor";
import type { ChecklistEntry } from "@/lib/checklist";

import { renderWithProviders } from "./fake-api";

function Editor({ start }: { start: ChecklistEntry[] }) {
  const [entries, setEntries] = useState(start);
  return <ChecklistEditor entries={entries} onChange={setEntries} positionOf={() => null} />;
}

/** The unchecked items (the first list; the checked ones are in a list of their own). */
const texts = () =>
  within(screen.getAllByRole("list")[0] as HTMLElement)
    .queryAllByRole("textbox")
    .map((input) => (input as HTMLTextAreaElement).value);

function paste(field: HTMLTextAreaElement, text: string, caret: number, end = caret) {
  field.focus();
  field.setSelectionRange(caret, end);
  return fireEvent.paste(field, { clipboardData: { getData: () => text } });
}

describe("pasting lines into a checklist", () => {
  it("makes one item per line after the item, the text after the caret going to the last one", () => {
    renderWithProviders(
      <Editor
        start={[
          { id: "a", text: "Buy: , later", checked: false },
          { id: "b", text: "Call Ann", checked: false },
        ]}
      />,
    );
    const first = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Item 1" });
    const notCancelled = paste(first, "milk\n- bread\n\neggs", 5);
    expect(notCancelled).toBe(false); // the browser's own paste would join the lines
    expect(texts()).toEqual(["Buy: milk", "bread", "eggs, later", "Call Ann"]);
    const last = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Item 3" });
    expect(document.activeElement).toBe(last);
    expect(last.selectionStart).toBe("eggs".length);
  });

  it("replaces the selection and puts checked lines among the checked items", () => {
    renderWithProviders(<Editor start={[{ id: "a", text: "old text", checked: false }]} />);
    paste(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Item 1" }), "[ ] one\n[x] two\nthree", 0, 8);
    expect(texts()).toEqual(["one", "three"]);
    expect(screen.getByRole("button", { name: "Checked (1)" })).toBeInTheDocument();
    expect(screen.getByDisplayValue("two")).toBeInTheDocument();
  });

  it("pastes one line as before", () => {
    renderWithProviders(<Editor start={[{ id: "a", text: "", checked: false }]} />);
    const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Item 1" });
    expect(paste(field, "just one line", 0)).toBe(true); // not handled: the browser pastes it
    expect(texts()).toEqual([""]);
  });

  it("adds no more than 200 items and says how many lines did not fit", async () => {
    const start = Array.from({ length: 198 }, (_, i) => ({
      id: `i${String(i)}`,
      text: `Item ${String(i)}`,
      checked: false,
    }));
    renderWithProviders(<Editor start={start} />);
    paste(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Item 1" }), "a\nb\nc\nd\ne", 0);
    expect(texts()).toHaveLength(200);
    expect(await screen.findByText("2 lines were not added: a checklist holds at most 200 items.")).toBeInTheDocument();
  });
});
