// +++===+++ 2026-10-14 — Hasan Alizada — HAAL-017. i18n-ready (SRS 4.10): every UI string lives in locales/<lang>.json.
// +++===+++ 2026-12-05 12:00 +04 — Hasan Alizada — HAAL-232 (D-147). Several languages (languages.ts): the app starts in
// the language of this device or browser and follows the profile once it is known; `<html lang>` follows the language.
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import { log } from "@/lib/log";

import { DEFAULT_LANGUAGE, isLanguage, keepDeviceLanguage, type Language, LOADERS, startLanguage } from "./languages";
import en from "./locales/en.json";

export const defaultNS = "translation";
export const resources = { en: { translation: en } } as const;

void i18n.use(initReactI18next).init({
  resources,
  lng: DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  defaultNS,
  interpolation: { escapeValue: false }, // React already escapes output
  returnNull: false,
});

/** Switches the interface to `code`, loading its texts first; a language that fails to load leaves the current one. */
export async function switchLanguage(code: Language): Promise<void> {
  if (!i18n.hasResourceBundle(code, defaultNS)) {
    const load = LOADERS[code];
    if (!load) return;
    try {
      i18n.addResourceBundle(code, defaultNS, (await load()).default);
    } catch (error) {
      log.warn("language_load_failed", { language: code, error: String(error) });
      return;
    }
  }
  if (i18n.language !== code) await i18n.changeLanguage(code);
  document.documentElement.lang = code;
}

/** The language chosen by the person (sign-in page, profile): kept on this device for the next start. */
export async function chooseLanguage(code: Language): Promise<void> {
  keepDeviceLanguage(code);
  await switchLanguage(code);
}

/** The profile's language, once the server (or the profile kept on this device) says it. */
export function followProfile(locale: string | null | undefined): void {
  if (isLanguage(locale) && locale !== i18n.language) void chooseLanguage(locale);
}

/** The interface language now — sent at sign-up so a new account starts in it. */
export function currentLanguage(): Language {
  return isLanguage(i18n.language) ? i18n.language : DEFAULT_LANGUAGE;
}

/** Resolves when the start language is in place (main.tsx waits for it before the first paint). */
export const languageReady: Promise<void> = switchLanguage(startLanguage());

export default i18n;
