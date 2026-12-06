// +++===+++ 2026-12-06 12:40 +04 — Hasan Alizada — HAAL-241 (D-153). The number of overdue events on the icon of the
// installed app (the Badging API), the same number as the counter under the mini month and only when the user turned
// that counter on (D-137); otherwise, and after signing out, the icon is cleared. It follows the local rows, so it is
// right offline too, and is set while the app is open (a closed app keeps the last number). Browsers without the API
// (Firefox, Android's Chrome) are left alone.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";

import { useSettings } from "@/api/settings";
import { useCalendars } from "@/components/calendar/useCalendars";
import { useDisplayTimeZone } from "@/lib/datetime";
import { overdueCount } from "@/lib/overdue";
import { useToday } from "@/lib/useToday";
import { localKeys, localRows } from "@/sync";

/** Sets the icon's number; a refusal (no permission on an iPhone, an app not installed) is not an error. */
export function showOnIcon(count: number): void {
  if (!("setAppBadge" in navigator) || !("clearAppBadge" in navigator)) return;
  const done = count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge();
  done.catch(() => undefined);
}

export function useAppBadge(user: string | undefined): void {
  const { overdue_counter: shown } = useSettings();
  const viewerTz = useDisplayTimeZone();
  const today = useToday(viewerTz);
  const { data: rows = [] } = useQuery({
    queryKey: [...localKeys.table("item"), user ?? ""],
    queryFn: () => (user ? localRows(user, "item") : Promise.resolve([])),
    enabled: Boolean(user) && shown,
  });
  const calendars = useCalendars(user);
  const { shown: visible } = calendars;
  const count = useMemo(
    () =>
      user && shown
        ? overdueCount(
            rows.filter((row) => visible(row.container_id)),
            today,
            viewerTz,
          )
        : 0,
    [user, shown, rows, visible, today, viewerTz],
  );
  useEffect(() => {
    showOnIcon(count);
  }, [count]);
  useEffect(
    () => () => {
      showOnIcon(0);
    },
    [],
  );
}
