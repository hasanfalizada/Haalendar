// +++===+++ 2026-10-15 — Hasan Alizada — HAAL-164. Modal dialog on Radix Dialog (focus trap, Esc, scroll lock, focus
// return). Centered card on desktop, bottom sheet on phones (design system: dialogs).
// +++===+++ 2026-10-16 — Hasan Alizada — HAAL-037. onOpenAutoFocus passes through (a dialog may focus its main button).
// +++===+++ 2026-10-19 — Hasan Alizada — HAAL-044. onCloseAutoFocus passes through (a dialog opened from a menu returns
// the focus to the menu's button, the menu item that opened it is gone).
// +++===+++ 2026-10-21 — Hasan Alizada — HAAL-170. The close button is a 44 px target on touch devices.
// +++===+++ 2026-12-13 11:30 +04 — Hasan Alizada — HAAL-254. A click on a notification (Undo, Retry, Close) is not a
// click outside: the dialog stays open. A tick in the note editor is written at once and its Undo is pressed while
// the editor is open; without this the editor closed or asked about unsaved changes.
import { Dialog as RadixDialog } from "radix-ui";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export const Dialog = RadixDialog.Root;
export const DialogClose = RadixDialog.Close;

interface DialogContentProps {
  title: string;
  description?: ReactNode;
  closeLabel: string;
  children?: ReactNode;
  className?: string;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
}

export function DialogContent({
  title,
  description,
  closeLabel,
  children,
  className,
  onOpenAutoFocus,
  onCloseAutoFocus,
}: DialogContentProps) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="fixed inset-0 z-40 bg-fg/40" />
      <RadixDialog.Content
        className={cn(
          "fixed z-50 flex flex-col gap-4 bg-bg p-5 shadow-xl",
          "inset-x-0 bottom-0 max-h-[90dvh] overflow-auto rounded-t-md pb-[max(1.25rem,env(safe-area-inset-bottom))]",
          "md:inset-auto md:top-1/2 md:left-1/2 md:w-full md:max-w-md md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-md",
          className,
        )}
        {...(description ? {} : { "aria-describedby": undefined })}
        {...(onOpenAutoFocus ? { onOpenAutoFocus } : {})}
        {...(onCloseAutoFocus ? { onCloseAutoFocus } : {})}
        onInteractOutside={(event) => {
          if (event.target instanceof Element && event.target.closest("[data-sonner-toaster]")) event.preventDefault();
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <RadixDialog.Title className="text-[15px] font-semibold">{title}</RadixDialog.Title>
            {description ? (
              <RadixDialog.Description className="text-[13px] text-muted">{description}</RadixDialog.Description>
            ) : null}
          </div>
          <RadixDialog.Close
            className="-m-2 inline-flex size-11 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-surface pointer-fine:md:size-10"
            aria-label={closeLabel}
          >
            <X className="size-5" aria-hidden />
          </RadixDialog.Close>
        </div>
        {children}
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}

// +++===+++ 2026-11-12 00:01 +04 — Hasan Alizada — HAAL-174 (UAT finding F15). `stacked`: the buttons stand one under another at any
// width, for a dialog whose choices do not fit in one row (the repeat choice: "All occurrences" was cut off).
export function DialogFooter({ children, stacked = false }: { children: ReactNode; stacked?: boolean }) {
  return <div className={cn("flex flex-col-reverse gap-2", !stacked && "md:flex-row md:justify-end")}>{children}</div>;
}
