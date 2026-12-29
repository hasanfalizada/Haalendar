// +++===+++ 2026-11-25 18:27 +04 — Hasan Alizada — HAAL-196. Folding a one-line bar until it fits: level 0 shows
// everything, each level folds one more thing. The bar carries the attributes data-fold-1 … data-fold-N up to its level
// and its children fold by them (Tailwind group-data-[fold-1]:…). After every render and on every resize, before the
// browser paints, the levels are tried from 0: the children are measured at their natural widths (with the gaps and the
// padding) against the bar's width, and the first level that fits stays; when none does, the bar also gets
// data-fold-wrap and wraps where the caller chose, its second line folded only as far as it needs. No state, so no extra render and no swinging between two levels.
// Fixed thresholds could not do this: what the bar needs changes with the date, the view, the sidebar and the buttons.
import { type RefObject, useLayoutEffect } from "react";

// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-274. "New event" could stand alone on a second line: offsetWidth is a
// whole number, and on a scaled screen (125 %, 150 %) the real widths have fractions, so a bar short of a pixel or two
// counted as fitting while the browser wrapped it. The fractions count now, with a pixel to spare, and a level holds
// only when the browser really kept the children on one line (wraps), whatever made it break.
const SPARE = 1;

/** The children of `bar`; `afterBreak`: only those after the child marked data-fold-break. */
function childrenOf(bar: HTMLElement, afterBreak: boolean): Element[] {
  const children = [...bar.children];
  const mark = afterBreak ? children.findIndex((child) => child.hasAttribute("data-fold-break")) : -1;
  return children.slice(mark + 1);
}

/**
 * Whether the browser put one of these children on a line below the first. A child not shown has no height, so its
 * style is not asked for.
 */
export function wraps(bar: HTMLElement, afterBreak = false): boolean {
  const boxes = childrenOf(bar, afterBreak)
    .map((child) => child.getBoundingClientRect())
    .filter((box) => box.height > 0);
  const first = boxes[0];
  return first !== undefined && boxes.some((box) => box.top >= first.bottom);
}

/**
 * The width the children of `bar` need on one line; `afterBreak`: only those after the child marked data-fold-break
 * (the second line of a wrapped bar).
 */
export function neededWidth(bar: HTMLElement, afterBreak = false): number {
  const style = getComputedStyle(bar);
  const gap = Number.parseFloat(style.columnGap) || 0;
  const padding = (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
  const shown = childrenOf(bar, afterBreak).filter(
    (child): child is HTMLElement => child instanceof HTMLElement && getComputedStyle(child).display !== "none",
  );
  const widths = shown.map((child) =>
    Math.max(child.offsetWidth, child.scrollWidth, child.getBoundingClientRect().width),
  );
  return padding + widths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, shown.length - 1);
}

function fits(bar: HTMLElement, afterBreak = false): boolean {
  return neededWidth(bar, afterBreak) + SPARE <= bar.clientWidth && !wraps(bar, afterBreak);
}

/** Puts the attributes of `level` on the bar (data-fold-1 … data-fold-level present, the others absent). */
function apply(bar: HTMLElement, level: number, max: number, wrap = false): void {
  for (let n = 1; n <= max; n++) bar.toggleAttribute(`data-fold-${String(n)}`, n <= level);
  bar.toggleAttribute("data-fold-wrap", wrap);
}

/**
 * Folds the bar to the first level at which it fits on one line and returns it; when even level `oneLine` does not fit,
 * the bar gets data-fold-wrap (its children break it into two lines at the child marked data-fold-break) and the
 * levels are tried again for the second line.
 */
export function fit(bar: HTMLElement, max: number, oneLine = max): number {
  // Not laid out (hidden, or a test without a layout): there is nothing to measure, and with the pixel to spare no
  // level would ever fit, so every render would try them all (HAAL-278).
  if (bar.clientWidth === 0) {
    apply(bar, 0, max);
    return 0;
  }
  for (let level = 0; level <= oneLine; level++) {
    apply(bar, level, max);
    if (fits(bar)) return level;
  }
  // Two lines: the second one folds only as far as it needs to.
  for (let level = 0; level <= max; level++) {
    apply(bar, level, max, true);
    if (fits(bar, true)) return level;
  }
  return max;
}

/**
 * Keeps `ref`'s bar folded to fit, on one line up to level `oneLine`, past it on two (`enabled` false, e.g. on a phone
 * where it wraps by design: folded fully).
 */
export function useFitLevel(
  ref: RefObject<HTMLElement | null>,
  max: number,
  { enabled = true, oneLine = max }: { enabled?: boolean; oneLine?: number } = {},
): void {
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    if (!enabled) {
      apply(bar, max, max, true);
      return;
    }
    fit(bar, max, oneLine);
  });

  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar || !enabled || typeof ResizeObserver === "undefined") return;
    let width = bar.clientWidth;
    const observer = new ResizeObserver(() => {
      // Folding changes the bar's height, not its width: only a new width asks again.
      if (bar.clientWidth === width) return;
      width = bar.clientWidth;
      fit(bar, max, oneLine);
    });
    observer.observe(bar);
    return () => {
      observer.disconnect();
    };
  }, [ref, max, enabled, oneLine]);
}
