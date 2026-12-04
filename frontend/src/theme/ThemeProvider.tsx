// +++===+++ 2026-10-14 — Hasan Alizada — HAAL-017. React context for the theme preference. Server-side persistence of the
// preference (user settings, FR-ACC-09) replaces localStorage when settings sync exists (HAAL-045).
// +++===+++ 2026-10-19 — Hasan Alizada — HAAL-045. The user's settings are the source of the preference (synced by the
// shell); localStorage keeps the last one as a cache for the first paint and the sign-in pages. A preview (Settings
// form before saving) is shown without being stored.
// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-220. The colour theme beside it, the same way: the setting, the cache for
// the first paint, a preview while the form is open (D-140).
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import {
  applyTheme,
  readPreference,
  resolveTheme,
  systemPrefersDark,
  watchSystemTheme,
  writePreference,
  type ResolvedTheme,
  type ThemePreference,
} from "./theme";
import { applyColorTheme, readColorTheme, writeColorTheme, type ColorTheme } from "./colorTheme";

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
  /** Show a preference without storing it; null ends the preview. */
  setPreview: (preview: ThemePreference | null) => void;
  color: ColorTheme;
  setColor: (color: ColorTheme) => void;
  /** Show a colour theme without storing it; null ends the preview. */
  setColorPreview: (preview: ColorTheme | null) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => readPreference());
  const [preview, setPreview] = useState<ThemePreference | null>(null);
  const [prefersDark, setPrefersDark] = useState<boolean>(() => systemPrefersDark());
  const resolved = resolveTheme(preview ?? preference, prefersDark);
  const [color, setColorState] = useState<ColorTheme>(() => readColorTheme());
  const [colorPreview, setColorPreview] = useState<ColorTheme | null>(null);
  const shownColor = colorPreview ?? color;

  useEffect(() => {
    applyTheme(resolved);
    applyColorTheme(shownColor); // after the scheme: the phone's bar takes the colour of both
  }, [resolved, shownColor]);
  useEffect(() => watchSystemTheme(setPrefersDark), []);

  const setPreference = useCallback((next: ThemePreference) => {
    writePreference(next);
    setPreferenceState(next);
  }, []);

  const setColor = useCallback((next: ColorTheme) => {
    writeColorTheme(next);
    setColorState(next);
  }, []);

  const value = useMemo(
    () => ({ preference, resolved, setPreference, setPreview, color, setColor, setColorPreview }),
    [preference, resolved, setPreference, color, setColor],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- hook belongs to its provider
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("useTheme must be used inside <ThemeProvider>");
  return context;
}
