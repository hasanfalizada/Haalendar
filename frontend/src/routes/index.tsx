// +++===+++ 2026-10-14 — Hasan Alizada — HAAL-017. "/" opens the Calendar module (legacy behaviour: the app starts on today).
// +++===+++ 2026-12-13 — Hasan Alizada — HAAL-255 (D-157). "/" opens the start page of the setting (Calendar by default).
import { createFileRoute, redirect } from "@tanstack/react-router";

import { startPath } from "@/lib/startPage";

export const Route = createFileRoute("/")({
  beforeLoad: () => {
    throw redirect({ to: startPath(), replace: true });
  },
});
