// +++===+++ 2026-12-04 08:00 +04 — Hasan Alizada — HAAL-226. What only the signed-in app needs, registered with the
// shell instead of the entry, so that the sign-in page does not load it: the undo handlers (registered before any page
// of the app records a step, also steps restored from the tab's history after a reload) and the bulk operations.
import "@/components/attachments/undo-attachments";
// +++===+++ 2026-10-23 — Hasan Alizada — HAAL-063. Undo / redo of the event editor.
import "@/components/calendar/undo-events";
// +++===+++ 2026-11-25 17:09 +04 — Hasan Alizada — HAAL-122. Undo / redo of converting an item to another kind.
import "@/components/convert/convertWrites";
import "@/components/sharing/undo-sharing";
// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-100. Notes (D-87).
import "@/components/todo/noteWrites";
import "@/lib/bulk";
