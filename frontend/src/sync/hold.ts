// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-279 (D-167). Several writes shown as one: while `asOneChange` runs, the
// views are not told about each write, only once at its end, so an undo of many parts shows its result and not the way
// there. The writes themselves are stored one by one as always.
let held = 0;
let waiting: (() => void) | null = null;

/** Tells the views now, or at the end of the change being made. */
export function announce(tell: () => void): void {
  if (held > 0) waiting = tell;
  else tell();
}

export async function asOneChange<T>(run: () => Promise<T>): Promise<T> {
  held += 1;
  try {
    return await run();
  } finally {
    held -= 1;
    if (held === 0) {
      const tell = waiting;
      waiting = null;
      tell?.();
    }
  }
}
