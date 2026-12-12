// +++===+++ 2026-12-05 12:00 +04 — Hasan Alizada — HAAL-232 (D-147). Every language is complete (maintainer decision,
// 2026-12-05: checked in CI): the same keys as English, every plural form the language's rules use (Russian has one,
// few, many…), the same {{placeholders}}, and a file for every listed language and a listed language for every file. A
// new English text cannot ship without its translations.
import { describe, expect, it } from "vitest";

import { DEFAULT_LANGUAGE, LANGUAGES, LOADERS } from "./languages";

type Tree = { [key: string]: string | Tree };

const files = import.meta.glob<Tree>("./locales/*.json", { eager: true, import: "default" });
const byLanguage = new Map(
  Object.entries(files).map(([path, tree]) => [path.replace("./locales/", "").replace(".json", ""), tree]),
);

const PLURAL = /_(zero|one|two|few|many|other)$/;

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [inner, text] of flatten(value, path)) out.set(inner, text);
  }
  return out;
}

const placeholders = (text: string) => [...text.matchAll(/{{\s*([\w.]+)[^}]*}}/g)].map((m) => m[1] ?? "").sort();

/** The keys of a language with each plural group as one key ("trash.restored" for its _one/_few/… forms). */
function groups(texts: Map<string, string>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [key, text] of texts) {
    const base = key.replace(PLURAL, "");
    out.set(base, [...(out.get(base) ?? []), text]);
  }
  return out;
}

describe("translations", () => {
  const english = flatten(byLanguage.get(DEFAULT_LANGUAGE) ?? {});

  it("has a file for every listed language and lists every file; English is bundled, the others load", () => {
    expect([...byLanguage.keys()].sort()).toEqual(LANGUAGES.map((l) => l.code).sort());
    expect([DEFAULT_LANGUAGE, ...Object.keys(LOADERS)].sort()).toEqual(LANGUAGES.map((l) => l.code).sort());
  });

  for (const { code } of LANGUAGES) {
    it(`${code}: the keys, plural forms and placeholders of English`, () => {
      const texts = flatten(byLanguage.get(code) ?? {});
      const plural = new Set(new Intl.PluralRules(code).resolvedOptions().pluralCategories);
      const ours = groups(texts);
      const theirs = groups(english);
      expect([...ours.keys()].sort()).toEqual([...theirs.keys()].sort());
      for (const [key, text] of texts) {
        expect(text.trim(), key).not.toBe("");
        const base = key.replace(PLURAL, "");
        const englishTexts = theirs.get(base) ?? [];
        const expected = new Set(englishTexts.flatMap(placeholders));
        // A plural form may leave the count out ("one" in some languages says "a" instead of "1").
        for (const name of placeholders(text)) expect(expected.has(name), `${key}: {{${name}}}`).toBe(true);
        if (!PLURAL.test(key)) expect(placeholders(text), key).toEqual(placeholders(englishTexts[0] ?? ""));
      }
      for (const [key] of theirs) {
        const isPlural = [...english.keys()].some((k) => k !== key && k.replace(PLURAL, "") === key);
        if (!isPlural) continue;
        for (const form of plural) expect(texts.has(`${key}_${form}`), `${key}_${form}`).toBe(true);
      }
    });
  }
});
