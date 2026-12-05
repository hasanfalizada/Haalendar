// +++===+++ 2026-12-05 19:30 +04 — Hasan Alizada — HAAL-234. A browser without Azerbaijani dates (Chrome, Edge) gets
// them from FormatJS; the other languages keep the browser's own formats. Node knows Azerbaijani, so the test stands
// in a browser that writes the bare pattern for it.
import { afterEach, describe, expect, it, vi } from "vitest";

const real = { dtf: Intl.DateTimeFormat, list: Intl.ListFormat, relative: Intl.RelativeTimeFormat };

afterEach(() => {
  Object.assign(Intl, { DateTimeFormat: real.dtf, ListFormat: real.list, RelativeTimeFormat: real.relative });
  vi.resetModules();
});

/** A browser that claims Azerbaijani but writes "2026 M12" in it, like Chrome. */
function chromeWithoutAzerbaijani(): void {
  const Native = real.dtf;
  const Fake = function (locales?: string | string[], options?: Intl.DateTimeFormatOptions) {
    const first = Array.isArray(locales) ? locales[0] : locales;
    return first?.startsWith("az") ? new Native("und", options) : new Native(locales, options);
  } as unknown as typeof Intl.DateTimeFormat;
  Object.assign(Fake, { supportedLocalesOf: Native.supportedLocalesOf.bind(Native) });
  Object.defineProperty(Fake, "prototype", { value: Native.prototype });
  Object.assign(Intl, { DateTimeFormat: Fake });
}

describe("Azerbaijani dates where the browser lacks them", () => {
  it("loads them for Azerbaijani only", async () => {
    chromeWithoutAzerbaijani();
    const { browserKnowsDates, ensureAzerbaijaniDates } = await import("./intlFallback");
    expect(browserKnowsDates("az", "dekabr")).toBe(false);
    await ensureAzerbaijaniDates();
    const december = Date.UTC(2026, 11, 7, 9, 5);
    expect(new Intl.DateTimeFormat("az", { month: "long", year: "numeric", timeZone: "UTC" }).format(december)).toBe(
      "dekabr 2026",
    );
    expect(new Intl.DateTimeFormat("az", { weekday: "long", timeZone: "Asia/Baku" }).format(december)).toBe(
      "Bazar ertəsi",
    );
    expect(new Intl.ListFormat("az", { type: "conjunction" }).format(["a", "b"])).toBe("a və b");
    expect(new Intl.RelativeTimeFormat("az", { numeric: "auto" }).format(-1, "day")).toBe("dünən");
    // English stays with the browser.
    expect(new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(december)).toBe("December");
  });

  it("loads nothing where the browser knows Azerbaijani", async () => {
    const { ensureAzerbaijaniDates } = await import("./intlFallback");
    await ensureAzerbaijaniDates();
    expect(Intl.DateTimeFormat).toBe(real.dtf);
  });
});
