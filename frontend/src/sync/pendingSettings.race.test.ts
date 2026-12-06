// +++===+++ 2026-12-06 — Hasan Alizada — HAAL-249 (was P33). A choice kept while an earlier one is being forgotten
// stays: the read and the write of the kept list are one step, never interleaved with another change.
import { describe, expect, it, vi } from "vitest";

import { localDb } from "./db";
import { forgetSettings, keepSetting, pendingSettings } from "./pendingSettings";

describe("kept settings", () => {
  it("a choice kept while an earlier one of the same switch is forgotten stays", async () => {
    const user = "race-user";
    await keepSetting(user, { field: "time_scale", value: "60" });
    const meta = (await localDb(user)).meta;
    const read = meta.get.bind(meta);
    const chosen: Promise<void>[] = [];
    // The new choice comes right after the forgetting has read the list (as after a reload in CI run 47686434001).
    const spy = vi.spyOn(meta, "get").mockImplementation(((key: string) =>
      read(key).then(async (row) => {
        if (chosen.length === 0) {
          chosen.push(keepSetting(user, { field: "time_scale", value: "fit" }));
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        return row;
      })) as typeof meta.get);
    await forgetSettings(user, [{ field: "time_scale", value: "60" }]);
    await Promise.all(chosen);
    spy.mockRestore();
    expect(await pendingSettings(user)).toEqual([{ field: "time_scale", value: "fit" }]);
  });
});
