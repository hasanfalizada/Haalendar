// +++===+++ 2026-12-06 13:00 +04 — Hasan Alizada — HAAL-241 (D-153). What another app shares becomes the title and
// the body of a new note.
import { describe, expect, it } from "vitest";

import { sharedNote } from "./share";

describe("a shared item as a note", () => {
  it("takes a browser's page title and puts its address in the body", () => {
    expect(sharedNote({ title: "Release notes", text: "https://example.org/notes" })).toEqual({
      title: "Release notes",
      body: "https://example.org/notes",
    });
    expect(sharedNote({ title: "Release notes", url: "https://example.org/notes" })).toEqual({
      title: "Release notes",
      body: "https://example.org/notes",
    });
  });

  it("makes the first line of a text its title when nothing else names it", () => {
    expect(sharedNote({ text: "Groceries\r\nmilk\nbread" })).toEqual({ title: "Groceries", body: "milk\nbread" });
    expect(sharedNote({ text: "  Call the dentist  " })).toEqual({ title: "Call the dentist", body: "" });
  });

  it("keeps a lone address in the body, where it is a link, and adds it only once", () => {
    expect(sharedNote({ text: "https://example.org/a" })).toEqual({ title: "", body: "https://example.org/a" });
    expect(sharedNote({ text: "Look at https://example.org/a", url: "https://example.org/a" })).toEqual({
      title: "Look at https://example.org/a",
      body: "",
    });
    expect(sharedNote({ title: "Article", text: "Worth reading", url: "https://example.org/a" })).toEqual({
      title: "Article",
      body: "Worth reading\nhttps://example.org/a",
    });
  });

  it("shortens a long title and keeps all of it in the body", () => {
    const long = "word ".repeat(60).trim();
    const note = sharedNote({ title: long });
    expect(note.title).toHaveLength(200);
    expect(note.title.endsWith("…")).toBe(true);
    expect(note.body).toBe(long);
  });

  it("gives an empty note for an empty share", () => {
    expect(sharedNote({})).toEqual({ title: "", body: "" });
  });
});
