// +++===+++ 2026-11-29 — Hasan Alizada — HAAL-200 (D-132). Today's date in `timeZone`, re-read every minute and when
// the tab comes back, so whatever shows "today" moves on at midnight by itself (first written for the overdue counter,
// HAAL-068). The calendar's own "today" was read once per render and stayed on the day before until something else
// re-rendered it.
import { useEffect, useState } from "react";

import { todayIn } from "@/lib/datetime";

const RECHECK_MS = 60_000;

export function useToday(timeZone: string): string {
  const [today, setToday] = useState(() => todayIn(timeZone));
  useEffect(() => {
    const check = () => {
      setToday(todayIn(timeZone));
    };
    check();
    const timer = setInterval(check, RECHECK_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [timeZone]);
  return today;
}
