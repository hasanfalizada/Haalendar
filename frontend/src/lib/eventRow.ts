// +++===+++ 2026-10-28 — Hasan Alizada — HAAL-089. What an event row of the day list and the agenda shows besides its
// title, taken out of the day list (HAAL-083, D-72): active attachments per item from the local database (one query for
// the whole list, offline too) and the row's flags read as its accessible description.
// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-209. A bell for an event with an active reminder of the user, and the
// marks of an event (useEventMarks) for every view: the day list and the agenda, and smaller in the hours of the day
// and the week, their all-day row and the month (maintainer decision, 2026-12-03: the icons everywhere, smaller in the
// grids).
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { meQuery } from "@/api/session";
import { localKeys, localRows } from "@/sync";

import type { DayEntry } from "./dayView";

export function useAttachmentCounts(user: string | undefined): Map<string, number> {
  const { data = [] } = useQuery({
    queryKey: [...localKeys.table("attachment"), user ?? ""],
    queryFn: () => (user ? localRows(user, "attachment") : Promise.resolve([])),
    enabled: Boolean(user),
  });
  return useMemo(() => {
    const counts = new Map<string, number>();
    for (const attachment of data) {
      const itemId = attachment.item_id;
      if (typeof itemId !== "string" || attachment.deleted_at) continue;
      counts.set(itemId, (counts.get(itemId) ?? 0) + 1);
    }
    return counts;
  }, [data]);
}

/** Items with at least one active reminder of the user (local rows, offline too). */
export function useReminderItems(user: string | undefined): Set<string> {
  const { data = [] } = useQuery({
    queryKey: [...localKeys.table("reminder"), user ?? ""],
    queryFn: () => (user ? localRows(user, "reminder") : Promise.resolve([])),
    enabled: Boolean(user),
  });
  return useMemo(
    () => new Set(data.flatMap((row) => (typeof row.item_id === "string" && !row.deleted_at ? [row.item_id] : []))),
    [data],
  );
}

/** What an event shows besides its title: its icons and the same in words for screen readers. */
export interface EventMarks {
  attachments: number;
  reminder: boolean;
  /** "repeats, has a reminder, has a description, 2 attachments". */
  flags: string[];
}

/** The marks of an event for any view; the user's attachments and reminders from the device (the signed-in user
 * when the view has no `user`). */
export function useEventMarks(user?: string): (entry: DayEntry) => EventMarks {
  const { t } = useTranslation();
  const { data: me } = useQuery(meQuery);
  const owner = user ?? me?.id;
  const attachmentCounts = useAttachmentCounts(owner);
  const reminders = useReminderItems(owner);
  return (entry) => {
    const attachments = attachmentCounts.get(entry.id) ?? 0;
    const reminder = reminders.has(entry.id);
    const flags = [
      entry.recurring ? t("calendar.day.flagRepeats") : null,
      reminder ? t("calendar.day.flagReminder") : null,
      entry.hasDescription ? t("calendar.day.flagDescription") : null,
      attachments > 0 ? t("calendar.day.flagAttachments", { count: attachments }) : null,
    ].filter((flag): flag is string => flag !== null);
    return { attachments, reminder, flags };
  };
}
