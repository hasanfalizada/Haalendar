// +++===+++ 2026-12-06 10:40 +04 — Hasan Alizada — HAAL-241 (D-153). The target of "Share to Haalendar" (the manifest's
// share_target): what was shared opens as a new note in To-Do, which keeps it on the device even without a connection.
// Signed out, the app's sign-in comes first and brings the user back here.
import { createFileRoute, redirect } from "@tanstack/react-router";

import { sharedNote } from "@/lib/share";

interface ShareSearch {
  title?: string;
  text?: string;
  url?: string;
}

const field = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

export const Route = createFileRoute("/_app/share")({
  validateSearch: (search: Record<string, unknown>): ShareSearch => ({
    title: field(search.title),
    text: field(search.text),
    url: field(search.url),
  }),
  beforeLoad: ({ search }) => {
    const note = sharedNote(search);
    throw redirect({
      to: "/todo",
      search: { new: "note", title: note.title, body: note.body || undefined },
      replace: true,
    });
  },
});
