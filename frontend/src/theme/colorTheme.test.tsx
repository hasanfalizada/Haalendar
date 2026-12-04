// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-220. Colour themes (D-140): every theme has its rules in styles.css for
// light and dark and keeps WCAG AA there (text and links on the page and the surface, the text on a button, on its
// hover, the main colour on its tint ≥ 4.5:1); the cache never breaks; a click previews the theme on the page, Save
// stores it with the preferences, the setting from the server is applied on the device.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import styles from "../styles.css?raw";
import { json, me, renderApp, settings, stubApi } from "@/test/fake-api";

import { COLOR_THEME_STORAGE_KEY, COLOR_THEMES, readColorTheme, writeColorTheme } from "./colorTheme";

function block(selector: string): Record<string, string> {
  const start = styles.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  const body = styles.slice(start, styles.indexOf("}", start));
  const pairs = [...body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m): [string, string] => [
    m[1] ?? "",
    m[2] ?? "",
  ]);
  return Object.fromEntries(pairs);
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const s = parseInt(hex.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a = "", b = ""): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const light = block(":root");
const dark = { ...light, ...block('[data-theme="dark"]') };

describe("colour themes in styles.css", () => {
  for (const theme of COLOR_THEMES) {
    for (const [scheme, page, selector] of [
      ["light", light, `[data-color="${theme}"]`],
      ["dark", dark, `[data-theme="dark"] [data-color="${theme}"]`],
    ] as const) {
      it(`${theme}, ${scheme}: WCAG AA`, () => {
        const own = block(selector);
        expect(Object.keys(own).sort()).toEqual(["primary", "primary-hover", "primary-ink", "primary-tint"]);
        expect(contrast(own.primary, page.bg)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(own.primary, page.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(own["primary-ink"], own.primary)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(own["primary-ink"], own["primary-hover"])).toBeGreaterThanOrEqual(4.5);
        expect(contrast(own.primary, own["primary-tint"])).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  it("teal is the app as it was", () => {
    expect(block('[data-color="teal"]').primary).toBe(light.primary);
    expect(block('[data-theme="dark"] [data-color="teal"]').primary).toBe(block('[data-theme="dark"]').primary);
  });
});

describe("the colour theme cache", () => {
  it("falls back to teal for a missing, unknown or unreadable value", () => {
    expect(readColorTheme({ getItem: () => null })).toBe("teal");
    expect(readColorTheme({ getItem: () => "green" })).toBe("teal");
    expect(readColorTheme({ getItem: () => "violet" })).toBe("violet");
    const throwing = () => {
      throw new Error("SecurityError");
    };
    expect(readColorTheme({ getItem: throwing })).toBe("teal");
    expect(() => {
      writeColorTheme("blue", { setItem: throwing });
    }).not.toThrow();
  });
});

describe("the colour theme in the app", () => {
  afterEach(() => {
    window.localStorage.removeItem(COLOR_THEME_STORAGE_KEY);
  });

  it("previews a theme at once and stores it with the preferences", async () => {
    const user = userEvent.setup();
    let saved = settings();
    stubApi({
      "GET /me": () => json(me()),
      "GET /me/settings": () => json(saved),
      "PATCH /me/settings": (call) => {
        saved = { ...saved, ...(call.body as object), version: saved.version + 1 };
        return json(saved);
      },
    });
    renderApp("/settings");
    const violet = await screen.findByRole("radio", { name: "Violet" });
    expect(screen.getByRole("radio", { name: "Teal" })).toHaveAttribute("aria-checked", "true");
    await user.click(violet);
    expect(document.documentElement.dataset.color).toBe("violet");
    expect(window.localStorage.getItem(COLOR_THEME_STORAGE_KEY)).toBeNull(); // a preview is not stored

    await user.click(screen.getByRole("button", { name: "Save preferences" }));
    await waitFor(() => {
      expect(window.localStorage.getItem(COLOR_THEME_STORAGE_KEY)).toBe("violet");
    });
    expect(saved.color_theme).toBe("violet");
    expect(document.documentElement.dataset.color).toBe("violet");
  });

  it("applies the theme of the user's settings on this device", async () => {
    stubApi({ "GET /me": () => json(me()), "GET /me/settings": () => json(settings({ color_theme: "orange" })) });
    renderApp("/calendar");
    await waitFor(() => {
      expect(document.documentElement.dataset.color).toBe("orange");
    });
    expect(window.localStorage.getItem(COLOR_THEME_STORAGE_KEY)).toBe("orange");
  });
});
