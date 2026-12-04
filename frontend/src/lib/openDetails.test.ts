import { describe, expect, it } from "vitest";

import { isOpenAt, openLook } from "./openDetails";

describe("isOpenAt", () => {
  it("opens the card only where it was opened", () => {
    const open = { key: "e1", place: "2026-11-19" };
    expect(isOpenAt(open, "e1", "2026-11-19")).toBe(true);
    expect(isOpenAt(open, "e1", "2026-11-20")).toBe(false); // the same event shown on the next day
    expect(isOpenAt(open, "e2", "2026-11-19")).toBe(false);
  });

  it("opens it wherever the entry is when no day is given, and nothing when no card is open", () => {
    expect(isOpenAt({ key: "e1", place: null }, "e1", "2026-11-19")).toBe(true);
    expect(isOpenAt(null, "e1", "2026-11-19")).toBe(false);
  });
});

// +++===+++ 2026-11-29 — Hasan Alizada — HAAL-208. The open card's event is framed, the others are dimmed, and nothing
// changes while no card is open.
describe("openLook", () => {
  it("frames the open card's event, dims the others, the same event on another day too", () => {
    const open = { key: "e1", place: "2026-11-19" };
    expect(openLook(open, "e1", "2026-11-19")).toBe("ring-2 ring-inset ring-primary");
    expect(openLook(open, "e1", "2026-11-20")).toBe("ev-dimmed");
    expect(openLook(open, "e2", "2026-11-19")).toBe("ev-dimmed");
  });

  it("leaves every event as it is while no card is open", () => {
    expect(openLook(null, "e1", "2026-11-19")).toBe("");
  });
});
