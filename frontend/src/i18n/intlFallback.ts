// +++===+++ 2026-12-05 19:30 +04 — Hasan Alizada — HAAL-234. Dates of a language the browser does not know (D-150).
// Chrome and Edge keep the date data only of their own interface languages: they claim Azerbaijani, yet write
// "2026 M12", "Mon", "-1 d" and "a and b". For such a language the FormatJS implementations (MIT) of
// Intl.DateTimeFormat, ListFormat and RelativeTimeFormat with its data are loaded on demand and serve that language
// only; every other language keeps the browser's own. Nothing is loaded where the browser knows the language.
import { DateTimeFormat as PolyDateTimeFormat } from "@formatjs/intl-datetimeformat";
import PolyListFormat from "@formatjs/intl-listformat";
import PolyRelativeTimeFormat from "@formatjs/intl-relativetimeformat";

type Ctor = new (locales?: string | readonly string[], options?: object) => object;

/** The primary language of the first requested locale ("az-AZ" → "az"); "" for the browser's default. */
function primary(locales: unknown): string {
  const first: unknown = Array.isArray(locales) ? locales[0] : locales;
  return typeof first === "string" ? (first.split("-")[0] ?? "").toLowerCase() : "";
}

const served = new Set<string>();

/**
 * Puts `Poly` in place of the browser's `Intl[name]` for the languages in `served`; the static hooks through which
 * FormatJS data files register themselves reach `Poly`.
 */
function wrap(name: "DateTimeFormat" | "ListFormat" | "RelativeTimeFormat", Poly: unknown): void {
  const intl = Intl as unknown as Record<string, unknown>;
  const native = intl[name] as Ctor & Record<string, unknown>;
  if ((native as { __haalendarWrapped?: boolean }).__haalendarWrapped) return;
  const poly = Poly as Ctor & Record<string, unknown>;
  const Wrapped = function (this: unknown, locales?: string | readonly string[], options?: object) {
    return served.has(primary(locales)) ? new poly(locales, options) : new native(locales, options);
  } as unknown as Ctor & Record<string, unknown>;
  Object.assign(Wrapped, {
    __haalendarWrapped: true,
    supportedLocalesOf: native.supportedLocalesOf,
    __addLocaleData: (...data: unknown[]) => {
      (poly.__addLocaleData as (...d: unknown[]) => void)(...data);
    },
    __addTZData: (data: unknown) => {
      (poly.__addTZData as ((d: unknown) => void) | undefined)?.(data);
    },
  });
  Wrapped.prototype = native.prototype as unknown;
  intl[name] = Wrapped;
}

/** Whether the browser formats `language`'s dates itself: a known month in it differs from the bare pattern. */
export function browserKnowsDates(language: string, december: string): boolean {
  try {
    const text = new Intl.DateTimeFormat(language, { month: "long", timeZone: "UTC" }).format(Date.UTC(2026, 11, 5));
    return text.toLowerCase().includes(december);
  } catch {
    return false;
  }
}

/** Azerbaijani: the FormatJS data, loaded once, where the browser lacks it. */
export async function ensureAzerbaijaniDates(): Promise<void> {
  if (served.has("az") || browserKnowsDates("az", "dekabr")) return;
  wrap("DateTimeFormat", PolyDateTimeFormat);
  wrap("ListFormat", PolyListFormat);
  wrap("RelativeTimeFormat", PolyRelativeTimeFormat);
  await Promise.all([
    import("@formatjs/intl-datetimeformat/locale-data/az.js"),
    import("@formatjs/intl-datetimeformat/add-all-tz.js"),
    import("@formatjs/intl-listformat/locale-data/az.js"),
    import("@formatjs/intl-relativetimeformat/locale-data/az.js"),
  ]);
  // Without a time zone of its own a format uses the device's, as the browser's does (once the zones are loaded).
  PolyDateTimeFormat.__setDefaultTimeZone(new Intl.DateTimeFormat().resolvedOptions().timeZone);
  served.add("az");
}
