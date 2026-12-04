// +++===+++ 2026-12-04 08:00 +04 — Hasan Alizada — HAAL-226. The query keys of the local tables on their own, so that the
// router can set their defaults without bringing the local database and the sync engine into the first page.
import type { EntityType } from "./db";

export const localKeys = {
  all: ["local"] as const,
  table: (entity: EntityType) => ["local", entity] as const,
  // +++===+++ 2026-10-22 — Hasan Alizada — HAAL-054. Open conflicts of a user.
  conflicts: (user: string) => ["local", "conflicts", user] as const,
};
