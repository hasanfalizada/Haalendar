// +++===+++ 2026-10-16 — Hasan Alizada — HAAL-033. Trash queries on the generated client.
import { infiniteQueryOptions } from "@tanstack/react-query";

import { listTrash } from "./generated/sdk.gen";
import type { TrashEntry } from "./generated/types.gen";
import { ApiError } from "./problem";

export type TrashModule = TrashEntry["type"];

export const trashKeys = {
  all: ["trash"] as const,
  list: (module: TrashModule | "", q = "") => ["trash", module, q] as const,
};

// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-222 (D-142). With the words searched for (`q`, on the server: the
// trash comes in pages).
export function trashQuery(module: TrashModule | "", q = "") {
  return infiniteQueryOptions({
    queryKey: trashKeys.list(module, q),
    queryFn: async ({ pageParam }) => {
      const { data, error } = await listTrash({
        query: {
          limit: 50,
          ...(module ? { module } : {}),
          ...(q ? { q } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
      });
      if (error !== undefined) throw new ApiError(error);
      return data;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    retry: false,
  });
}
