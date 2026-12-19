// +++===+++ 2026-12-19 — Hasan Alizada — HAAL-269 (D-163). The user's subscribed calendars, whether subscribing is on
// here and the refresh intervals offered (GET /calendar-subscriptions; needs a connection).
import { useQuery } from "@tanstack/react-query";

import { listCalendarSubscriptions } from "@/api/generated/sdk.gen";
import type { CalendarSubscriptionList } from "@/api/generated/types.gen";
import { ApiError } from "@/api/problem";

export const subscriptionsKey = ["calendar-subscriptions"] as const;

/** The user's subscriptions, whether subscribing is on here and the intervals offered. */
export function useSubscriptions(enabled = true) {
  return useQuery({
    queryKey: subscriptionsKey,
    queryFn: async (): Promise<CalendarSubscriptionList> => {
      const { data, error } = await listCalendarSubscriptions();
      if (error !== undefined) throw new ApiError(error);
      return data;
    },
    enabled,
    retry: false,
    staleTime: 30_000,
  });
}
