// +++===+++ 2026-12-31 19:46 +04 — Hasan Alizada — HAAL-284. A text of one line: line breaks at its end go, others become a space.
const BREAKS = /[\r\n\u2028\u2029]+/g;
const BREAKS_AT_END = /[\r\n\u2028\u2029]+$/;

export function singleLine(text: string, keepEnd = false): string {
  return (keepEnd ? text : text.replace(BREAKS_AT_END, "")).replace(BREAKS, " ");
}
