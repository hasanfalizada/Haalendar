// +++===+++ 2026-12-17 — Hasan Alizada — HAAL-264 (was P34). A checkbox of the calendar sidebar (a calendar or a layer
// of due dates shown) shows a click at once: its saved state comes from the local database a moment later, and a second
// click before that read the old state and repeated the first click (two quick clicks hid the calendar). The click is
// kept here until the saved state agrees, so every click turns over what the box shows; a refused save forgets it (the
// saved state was put back).
import { useRef, useState } from "react";

type Clicked = { shown: boolean; done: boolean };

/** `saved` answers whether the box of `key` is checked in the saved state. */
export function useClickedBoxes(saved: (key: string) => boolean) {
  const [clicked, setClicked] = useState<ReadonlyMap<string, Clicked>>(() => new Map());
  const turns = useRef(new Map<string, number>());

  const edit = (key: string, entry: Clicked | null) => {
    setClicked((old) => {
      const next = new Map(old);
      if (entry) next.set(key, entry);
      else next.delete(key);
      return next;
    });
  };

  // A finished click whose state the saved one now shows is no longer needed (dropped while rendering, so the box
  // follows the saved state again from this render on).
  const settled = [...clicked].filter(([key, entry]) => entry.done && saved(key) === entry.shown);
  if (settled.length > 0) {
    const gone = new Set(settled.map(([, entry]) => entry));
    setClicked((old) => new Map([...old].filter(([, entry]) => !gone.has(entry))));
  }

  return {
    /** What the box shows: the last click until the saved state has it, else the saved state. */
    shown(key: string): boolean {
      return clicked.get(key)?.shown ?? saved(key);
    },
    /** Shows `shown` at once and saves it; `save` answers false when the server refused it. */
    async click(key: string, shown: boolean, save: () => Promise<boolean>): Promise<void> {
      const turn = (turns.current.get(key) ?? 0) + 1;
      turns.current.set(key, turn);
      edit(key, { shown, done: false });
      let ok = false;
      try {
        ok = await save();
      } finally {
        if (turns.current.get(key) === turn) edit(key, ok ? { shown, done: true } : null);
      }
    },
  };
}
