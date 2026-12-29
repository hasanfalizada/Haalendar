// +++===+++ 2026-12-29 — Hasan Alizada — HAAL-276 (D-166). Brings back what the History of an item shows as taken off it:
// through the local store and the outbox (offline too), images on the server only, with one notification and one undo
// step. A checklist item of a note without its checklist turns the checklist on again.
import { runWrite } from "@/api/write";
import { restoreAttachment } from "@/components/attachments/undo-attachments";
import i18n from "@/i18n";
import type { RestorableType } from "@/lib/restorable";
import { type UndoStep, batchStep, newStep } from "@/lib/undo";
import { mutate, syncNow } from "@/sync";

type Row = Record<string, unknown>;

// Undoing a return takes the thing off again: the undo of having added it.
const UNDO: Record<RestorableType, string> = {
  checklist_item: "checklist.create",
  item_label: "itemLabel.create",
  card_assignee: "assignee.create",
  link: "link.create",
  attachment: "attachment.create",
  comment: "comment.create",
};

/** Restores `rows` of one type on `item` (`name`: how the notification calls them); true when written. */
export async function restoreRows(
  user: string,
  item: Row,
  type: RestorableType,
  rows: readonly Row[],
  name: string,
): Promise<boolean> {
  const id = String(item.id);
  const showList = type === "checklist_item" && item.kind === "note" && item.is_checklist !== true;
  const label = { key: "undo.labels.returned", values: { name } };
  const result = await runWrite<unknown>({
    name: "history_restore",
    run: async () => {
      if (type === "attachment") return restoreAttachment({ id: String(rows[0]?.id) });
      let written: { data: unknown } = { data: true };
      for (const row of rows) {
        written = await mutate(user, { entity_type: type, entity_id: String(row.id), op: "restore" });
      }
      if (showList) {
        written = await mutate(user, {
          entity_type: "item",
          entity_id: id,
          op: "update",
          base: { is_checklist: false },
          data: { is_checklist: true },
        });
      }
      return written;
    },
    success: i18n.t("activity.returned", { name }),
    undo: () => {
      const steps: UndoStep[] = rows.map((row) => newStep(UNDO[type], label, { user, id: String(row.id) }));
      if (showList) {
        const change = { user, id, before: { is_checklist: false }, after: { is_checklist: true } };
        steps.push(newStep("note.update", label, change));
      }
      return steps.length === 1 && steps[0] ? steps[0] : batchStep(label, steps);
    },
  });
  if (result.ok && type === "attachment") syncNow();
  return result.ok;
}
