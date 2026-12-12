// +++===+++ 2026-12-05 12:00 +04 — Hasan Alizada — HAAL-232 (D-147). The interface languages (maintainer decision,
// 2026-12-05): before sign-in the browser's language (or the one chosen on this device), after sign-in the profile's.
// English is in the main bundle; every other language is a chunk of its own, loaded only when it is chosen, so the
// sign-in page stays light (HAAL-226). Adding a language: its JSON in locales/, a row here and a loader below, the
// server's catalog (backend/src/haalendar/texts) and the contract's `Locale` — src/i18n/completeness.test.ts checks the
// file.
import type en from "./locales/en.json";

export type Resources = typeof en;

/** The codes of the interface languages (the contract's `Locale`). */
export type Language = "en" | "ru" | "az" | "tr";

/** Each language named in itself, as a language switch lists it. */
export const LANGUAGES: readonly { code: Language; name: string }[] = [
  { code: "en", name: "English" },
  { code: "ru", name: "Русский" },
  { code: "az", name: "Azərbaycan dili" },
  { code: "tr", name: "Türkçe" },
];

export const DEFAULT_LANGUAGE: Language = "en";

/** The languages outside the main bundle. */
export const LOADERS: Partial<Record<Language, () => Promise<{ default: unknown }>>> = {
  ru: () => import("./locales/ru.json"),
  tr: () => import("./locales/tr.json"),
  // Azerbaijani brings the dates Chrome and Edge lack (HAAL-234).
  az: async () => {
    const [messages] = await Promise.all([
      import("./locales/az.json"),
      import("./intlFallback").then((m) => m.ensureAzerbaijaniDates()),
    ]);
    return messages;
  },
};

const DEVICE_KEY = "haalendar.language";

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((language) => language.code === value);
}

/** The first of the browser's languages the app speaks ("ru-RU" → "ru"), else English. */
export function browserLanguage(preferred: readonly string[] = navigator.languages): Language {
  for (const tag of preferred) {
    const code = tag.toLowerCase().split("-")[0];
    if (isLanguage(code)) return code;
  }
  return DEFAULT_LANGUAGE;
}

/** The language chosen on this device (on the sign-in page, or the profile's at the last start), if any. */
export function deviceLanguage(): Language | null {
  try {
    const stored = localStorage.getItem(DEVICE_KEY);
    return isLanguage(stored) ? stored : null;
  } catch {
    return null; // storage blocked
  }
}

export function keepDeviceLanguage(code: Language): void {
  try {
    localStorage.setItem(DEVICE_KEY, code);
  } catch {
    // storage blocked: the choice lasts for this page only
  }
}

/** The language to start in before the profile is known. */
export function startLanguage(): Language {
  return deviceLanguage() ?? browserLanguage();
}
