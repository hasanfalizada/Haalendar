// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-220. The colour theme of the app (D-140): the setting `color_theme` of the
// account, written to <html data-color>; styles.css gives each theme its main colour in light and dark. localStorage
// keeps the last one for the first paint and the sign-in pages, as for light and dark. The bar of a phone
// (<meta name="theme-color">) takes the main colour of the page.
import type { Settings } from "@/api/generated/types.gen";
import { log } from "@/lib/log";

export type ColorTheme = Settings["color_theme"];
export const COLOR_THEMES: readonly ColorTheme[] = ["teal", "blue", "violet", "pink", "orange", "red", "graphite"];
export const DEFAULT_COLOR_THEME: ColorTheme = "teal";
export const COLOR_THEME_STORAGE_KEY = "haalendar.colorTheme";

export function isColorTheme(value: unknown): value is ColorTheme {
  return typeof value === "string" && (COLOR_THEMES as readonly string[]).includes(value);
}

export function readColorTheme(storage: Pick<Storage, "getItem"> | undefined = safeLocalStorage()): ColorTheme {
  try {
    const stored = storage?.getItem(COLOR_THEME_STORAGE_KEY);
    return isColorTheme(stored) ? stored : DEFAULT_COLOR_THEME;
  } catch (error) {
    log.warn("color_theme_storage_read_failed", { error: String(error) });
    return DEFAULT_COLOR_THEME;
  }
}

export function writeColorTheme(
  theme: ColorTheme,
  storage: Pick<Storage, "setItem"> | undefined = safeLocalStorage(),
): void {
  try {
    storage?.setItem(COLOR_THEME_STORAGE_KEY, theme);
  } catch (error) {
    log.warn("color_theme_storage_write_failed", { error: String(error) });
  }
}

/** Puts the theme on <html> and gives the phone's bar the main colour that results (light or dark). */
export function applyColorTheme(theme: ColorTheme, root: HTMLElement = document.documentElement): void {
  root.dataset.color = theme;
  const primary = getComputedStyle(root).getPropertyValue("--primary").trim();
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta && primary) meta.content = primary;
  log.debug("color_theme_applied", { theme });
}

function safeLocalStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
