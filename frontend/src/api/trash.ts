// +++===+++ 2026-10-16 — Hasan Alizada — HAAL-033. Trash queries on the generated client.
import { infiniteQueryOptions } from "@tanstack/react-query";

import { listTrash } from "./generated/sdk.gen";
import type { Me, TrashEntry } from "./generated/types.gen";
import { ApiError } from "./problem";
import { meQueryKey } from "./session";
import { log } from "@/lib/log";

export type TrashModule = TrashEntry["type"];

export const trashKeys = {
  all: ["trash"] as const,
  list: (module: TrashModule | "", q = "") => ["trash", module, q] as const,
};

// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-222 (D-142). With the words searched for (`q`, on the server: the
// trash comes in pages).
// +++===+++ 2026-12-04 23:30 +04 — Hasan Alizada — HAAL-231. Without the server the list comes from this device
// (sync/localTrash, loaded only then): one page, marked `fromDevice`, so restoring goes through the outbox.
const UNREACHABLE = new Set([502, 503, 504]);

export type TrashPage = Awaited<ReturnType<typeof listTrash>>["data"] & { fromDevice?: true };

export function trashQuery(module: TrashModule | "", q = "") {
  return infiniteQueryOptions({
    queryKey: trashKeys.list(module, q),
    queryFn: async ({ pageParam, client }): Promise<NonNullable<TrashPage>> => {
      const answer = await listTrash({
        query: {
          limit: 50,
          ...(module ? { module } : {}),
          ...(q ? { q } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
        },
      }).catch(() => null);
      if (!answer?.response || UNREACHABLE.has(answer.response.status)) {
        const me = client.getQueryData<Me | null>(meQueryKey);
        if (!me || pageParam) throw new Error("GET /trash: server unreachable");
        const { deviceTrash } = await import("@/sync/localTrash");
        log.info("trash_from_device");
        return { data: await deviceTrash(me.id, me, module, q), next_cursor: null, fromDevice: true };
      }
      const { data, error } = answer;
      if (error !== undefined) throw new ApiError(error);
      return data;
    },
    // +++===+++ 2026-12-05 01:00 +04 — Hasan Alizada — HAAL-231. Runs without a connection too: it has its own answer
    // from this device, and TanStack Query pauses ("online" mode) a query started while the browser is offline.
    networkMode: "always",
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
    retry: false,
  });
}
