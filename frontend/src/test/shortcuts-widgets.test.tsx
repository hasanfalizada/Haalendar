// +++===+++ 2026-11-30 15:42 +04 — Hasan Alizada — HAAL-202. The keys a widget handles itself are listed in "?" while
// the widget is on screen: the checklist, "+ Add card" while its field is open, the Markdown editor, the image preview
// while it shows more than one image.
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import type { Attachment } from "@/api/generated/types.gen";
import { AttachmentPreview } from "@/components/attachments/Attachments";
import { AddCard } from "@/components/kanban/AddCard";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { ChecklistEditor } from "@/components/todo/ChecklistEditor";
import { useRegisteredShortcuts } from "@/lib/shortcuts";

import { renderWithProviders } from "./fake-api";

function Listed() {
  const ids = useRegisteredShortcuts().map((spec) => spec.id);
  return <output aria-label="listed">{ids.join(" ")}</output>;
}

const listed = () => (document.querySelector("output")?.textContent ?? "").split(" ");

function image(n: number): Attachment {
  return {
    id: `0199f000-0000-7000-8000-00000000000${String(n)}`,
    item_id: "0199f000-0000-7000-8000-0000000000aa",
    file_name: `picture-${String(n)}.png`,
    media_type: "image/png",
    size_bytes: 1000,
    url: `/files/${String(n)}`,
    thumbnail_url: `/files/${String(n)}/thumb`,
    created_at: "2026-11-01T08:00:00Z",
    updated_at: "2026-11-01T08:00:00Z",
  } as Attachment;
}

describe("keys of widgets in the shortcut overlay", () => {
  it("lists the checklist's Enter and Backspace", () => {
    renderWithProviders(
      <>
        <ChecklistEditor
          entries={[{ id: "a", text: "Milk", checked: false }]}
          onChange={() => {}}
          positionOf={() => null}
        />
        <Listed />
      </>,
    );
    expect(listed()).toEqual(expect.arrayContaining(["todo:checklist-new", "todo:checklist-remove-empty"]));
  });

  it("lists Enter and Esc of '+ Add card' only while its field is open", async () => {
    renderWithProviders(
      <>
        <AddCard columnName="To do" onAdd={() => Promise.resolve(true)} />
        <Listed />
      </>,
    );
    expect(listed()).not.toContain("kanban:add-card");
    await userEvent.setup().click(screen.getByRole("button", { name: "Add card to To do" }));
    expect(listed()).toEqual(expect.arrayContaining(["kanban:add-card", "kanban:add-card-cancel"]));
  });

  it("lists bold, italic and the tab keys of the Markdown editor", () => {
    renderWithProviders(
      <>
        <MarkdownEditor id="text" label="Text" value="" onChange={() => {}} />
        <Listed />
      </>,
    );
    expect(listed()).toEqual(expect.arrayContaining(["markdown-bold", "markdown-italic", "markdown-tabs"]));
  });

  it("lists ← / → of the image preview only while it shows more than one image", async () => {
    function Harness() {
      const [shown, setShown] = useState<Attachment[]>([image(1), image(2)]);
      const [index, setIndex] = useState<number | null>(null);
      return (
        <>
          <button
            type="button"
            onClick={() => {
              setIndex(0);
            }}
          >
            open
          </button>
          <button
            type="button"
            onClick={() => {
              setShown([image(1)]);
            }}
          >
            one
          </button>
          <AttachmentPreview attachments={shown} index={index} onIndex={setIndex} />
          <Listed />
        </>
      );
    }
    renderWithProviders(<Harness />);
    const user = userEvent.setup();
    expect(listed()).not.toContain("attachment-step");
    await user.click(screen.getByRole("button", { name: "open" }));
    expect(listed()).toContain("attachment-step");
    fireEvent.click(screen.getByText("one"));
    expect(listed()).not.toContain("attachment-step");
  });
});
