// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-279 (D-167). Several writes tell the views once, at their end.
import { describe, expect, it, vi } from "vitest";

import { announce, asOneChange } from "./hold";

describe("asOneChange", () => {
  it("tells once at the end, also after a failure, and at once outside", async () => {
    const tell = vi.fn();
    await asOneChange(async () => {
      announce(tell);
      await Promise.resolve();
      announce(tell);
      expect(tell).not.toHaveBeenCalled();
    });
    expect(tell).toHaveBeenCalledTimes(1);
    await expect(
      asOneChange(() => {
        announce(tell);
        return Promise.reject(new Error("no"));
      }),
    ).rejects.toThrow("no");
    expect(tell).toHaveBeenCalledTimes(2);
    announce(tell);
    expect(tell).toHaveBeenCalledTimes(3);
    await asOneChange(() => Promise.resolve());
    expect(tell).toHaveBeenCalledTimes(3);
  });
});
