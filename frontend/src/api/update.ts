// +++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227 (D-144). The update check for administrators: the stored
// result of the worker's daily check; "Check now" and closing the notice go through runWrite in their components.
import { queryOptions } from "@tanstack/react-query";

import { adminGetUpdate } from "@/api/generated/sdk.gen";
import type { UpdateStatus } from "@/api/generated/types.gen";
import { ApiError } from "@/api/problem";

export const updateKey = ["admin", "update"] as const;

export const updateQuery = queryOptions({
  queryKey: updateKey,
  queryFn: async (): Promise<UpdateStatus> => {
    const { data, error } = await adminGetUpdate();
    if (error !== undefined) throw new ApiError(error);
    return data;
  },
  // The worker checks once a day; an hour is fresh enough, and a return to the tab looks again.
  staleTime: 60 * 60 * 1000,
  retry: false,
});

/** The notice is shown for a newer version this administrator has not closed (a security release cannot be closed). */
export function showsNotice(status: UpdateStatus | undefined): status is UpdateStatus & { latest: string } {
  return status !== undefined && status.available && status.latest !== null && !status.dismissed;
}
