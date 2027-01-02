// +++===+++ 2026-12-31 19:46 +04 — Hasan Alizada — HAAL-284 (D-169). The wrapping field stays one line of text; how it wraps is
// checked in the browser (e2e/tests/todo.spec.ts).
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { WrapInput } from "@/components/ui/wrap-input";

function Form({ start, onSubmit }: { start: string; onSubmit: () => void }) {
  const [text, setText] = useState(start);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <WrapInput aria-label="Title" autoFocus value={text} onText={setText} />
    </form>
  );
}
const field = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Title" });

describe("the wrapping field", () => {
  it("submits with Enter as an input does, not with Ctrl+Enter", () => {
    const submit = vi.fn();
    render(<Form start="Plan" onSubmit={submit} />);
    expect(fireEvent.keyDown(field(), { key: "Enter" })).toBe(false);
    expect(submit).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(field(), { key: "Enter", ctrlKey: true });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("takes line breaks as spaces and keeps the caret behind what came in", () => {
    render(<Form start="" onSubmit={vi.fn()} />);
    fireEvent.change(field(), { target: { value: "one\r\ntwo\n" } });
    expect(field().value).toBe("one two");
    const next = "one\nand two";
    fireEvent.change(field(), { target: { value: next, selectionStart: 4, selectionEnd: 4 } });
    expect(field().value).toBe("one and two");
    expect(field().selectionStart).toBe(4);
  });

  it("starts with the caret after the text", () => {
    render(<Form start="Plan" onSubmit={vi.fn()} />);
    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe(4);
  });
});
