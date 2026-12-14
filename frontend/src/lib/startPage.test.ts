// +++===+++ 2026-12-13 — Hasan Alizada — HAAL-255 (D-157). The start page: the setting kept on the device, "last" as
// the module last opened, "/". HAAL-257 (D-158): every other address, the start address of each icon, stays.
import { describe, expect, it } from "vitest";

import {
  LAST_MODULE_KEY,
  START_PAGE_KEY,
  rememberModule,
  rememberStartPage,
  startAddress,
  startPath,
} from "./startPage";

function memory(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => {
      items.clear();
    },
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(key);
    },
    setItem: (key, value) => {
      items.set(key, value);
    },
  };
}

describe("start page", () => {
  it("is the calendar until a setting is kept, then the module of the setting", () => {
    const local = memory();
    expect(startPath(local)).toBe("/calendar");
    rememberStartPage("todo", local);
    expect(startPath(local)).toBe("/todo");
    rememberStartPage("kanban", local);
    expect(startPath(local)).toBe("/kanban");
  });

  it("last: the module of the page last opened on this device, the calendar before any", () => {
    const local = memory();
    rememberStartPage("last", local);
    expect(startPath(local)).toBe("/calendar");
    rememberModule("/kanban/0199f000-0000-7000-8000-000000000001", local);
    expect(startPath(local)).toBe("/kanban");
    rememberModule("/settings", local);
    rememberModule("/trash", local);
    expect(local.getItem(LAST_MODULE_KEY)).toBe("kanban");
    rememberModule("/todo", local);
    expect(startPath(local)).toBe("/todo");
  });

  it("an unknown kept value opens the calendar", () => {
    const local = memory();
    local.setItem(START_PAGE_KEY, "trash");
    expect(startPath(local)).toBe("/calendar");
    local.setItem(START_PAGE_KEY, "last");
    local.setItem(LAST_MODULE_KEY, "admin");
    expect(startPath(local)).toBe("/calendar");
  });

  it('"/" goes to the start page; other addresses, such as the start address of an icon, stay', () => {
    const local = memory();
    rememberStartPage("todo", local);
    expect(startAddress("/", local)).toBe("/todo");
    expect(startAddress("/calendar", local)).toBeNull();
    expect(startAddress("/kanban", local)).toBeNull();
    rememberStartPage("kanban", local);
    expect(startAddress("/", local)).toBe("/kanban");
    expect(startAddress("/todo", local)).toBeNull();
  });
});
