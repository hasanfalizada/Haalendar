// +++===+++ 2026-10-29 — Hasan Alizada — HAAL-112. "+ Add card" at the bottom of a column (D-92): opens a title field;
// Enter adds the card at the end of the column and keeps the field open for the next one, Esc (or leaving it empty)
// closes it.
import { Plus } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useShortcut } from "@/lib/shortcuts";

const TITLE_MAX = 200;

interface AddCardProps {
  columnName: string;
  /** Writes a card with this title; true when written. */
  onAdd: (title: string) => Promise<boolean>;
}

export function AddCard({ columnName, onAdd }: AddCardProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  // +++===+++ 2026-11-30 15:42 +04 — Hasan Alizada — HAAL-202. Enter and Esc of the title field are listed in "?" while it is open.
  useShortcut({ id: "kanban:add-card", keys: ["Enter"], group: "editing", label: "shortcuts.addCard", enabled: open });
  useShortcut({
    id: "kanban:add-card-cancel",
    keys: ["Esc"],
    group: "editing",
    label: "shortcuts.addCardCancel",
    enabled: open,
  });

  async function add() {
    const trimmed = title.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    const ok = await onAdd(trimmed);
    setBusy(false);
    if (ok) setTitle("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      void add();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setTitle("");
      setOpen(false);
    }
  }

  if (!open) {
    return (
      <Button
        variant="ghost"
        className="w-full justify-start text-muted"
        aria-label={t("kanban.cards.addTo", { column: columnName })}
        onClick={() => {
          setOpen(true);
        }}
      >
        <Plus aria-hidden />
        {t("kanban.cards.add")}
      </Button>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Input
        aria-label={t("kanban.cards.titleIn", { column: columnName })}
        placeholder={t("kanban.cards.titlePlaceholder")}
        value={title}
        maxLength={TITLE_MAX}
        autoFocus
        // +++===+++ 2026-11-11 23:57 +04 — Hasan Alizada — HAAL-174 (UAT finding F9). Read-only, not disabled, while
        // the card is written: a browser moves the focus to the page when the focused field is disabled, and the next
        // title could not be typed straight away. `add()` ignores Enter meanwhile.
        readOnly={busy}
        aria-busy={busy}
        onChange={(e) => {
          setTitle(e.target.value);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          if (!title.trim()) setOpen(false);
        }}
      />
      <div className="flex gap-2">
        <Button variant="primary" disabled={busy || !title.trim()} onClick={() => void add()}>
          {t("kanban.cards.addButton")}
        </Button>
        <Button
          onClick={() => {
            setTitle("");
            setOpen(false);
          }}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}
