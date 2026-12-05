// +++===+++ 2026-12-05 12:00 +04 — Hasan Alizada — HAAL-232 (D-147). The language before sign-in: under the card of the
// sign-in, sign-up, setup and password pages, only while the app speaks more than one language. The choice is kept on
// this device; once signed in, the profile's language takes over (Settings → Profile).
import { useTranslation } from "react-i18next";

import { Select } from "@/components/ui/input";
import { chooseLanguage } from "@/i18n";
import { isLanguage, LANGUAGES } from "@/i18n/languages";

export function LanguageSwitch() {
  const { t, i18n } = useTranslation();
  if (LANGUAGES.length < 2) return null;
  return (
    <Select
      aria-label={t("auth.language")}
      className="w-fit"
      value={i18n.language}
      onChange={(event) => {
        if (isLanguage(event.target.value)) void chooseLanguage(event.target.value);
      }}
    >
      {LANGUAGES.map((language) => (
        <option key={language.code} value={language.code} lang={language.code}>
          {language.name}
        </option>
      ))}
    </Select>
  );
}
