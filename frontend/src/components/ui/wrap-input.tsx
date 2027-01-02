// +++===+++ 2026-12-31 19:46 +04 — Hasan Alizada — HAAL-284 (D-169, maintainer decision, 2026-12-31: as in Google Keep). A text field
// for one line of text that wraps: a long text goes on in the next line and the field grows, so all of it stays in
// view. It stays one line of text: Enter submits the form as in an input (unless the caller handles the key), and
// line breaks that come in another way (paste, drop, a phone's keyboard) become spaces.
// The height needs no script: a hidden copy of the text lies in the same grid cell and gives the cell its height
// (field-sizing: content is not in every supported browser).
import { type ChangeEvent, type ComponentProps, type KeyboardEvent, useEffect, useRef } from "react";

import { controlClass } from "@/components/ui/input";
import { singleLine } from "@/lib/singleLine";
import { cn } from "@/lib/utils";

interface WrapFieldProps extends Omit<ComponentProps<"textarea">, "value" | "onChange" | "rows"> {
  value: string;
  onText: (text: string) => void;
}

/** The bare field: `className` styles the text (its copy too), `wrapperClassName` the place in the layout. */
export function WrapField({
  value,
  onText,
  className,
  wrapperClassName,
  ...props
}: WrapFieldProps & { wrapperClassName?: string }) {
  const change = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const field = event.currentTarget;
    const text = singleLine(field.value);
    if (text !== field.value) {
      // The caret stays behind what came in; React would put it at the end.
      const caret = Math.min(singleLine(field.value.slice(0, field.selectionStart), true).length, text.length);
      field.value = text;
      field.setSelectionRange(caret, caret);
    }
    onText(text);
  };
  const shared = cn("col-start-1 row-start-1 min-w-0 wrap-anywhere whitespace-pre-wrap", className);
  return (
    <div className={cn("grid min-w-0", wrapperClassName)}>
      <span
        aria-hidden
        data-value={value}
        className={cn(shared, "pointer-events-none invisible after:content-[attr(data-value)_'_']")}
      />
      <textarea
        {...props}
        rows={1}
        value={value}
        onChange={change}
        className={cn(shared, "resize-none overflow-hidden")}
      />
    </div>
  );
}

/** `Input` that wraps: the titles of a note and of a card. */
export function WrapInput({ className, autoFocus, onKeyDown, ...props }: WrapFieldProps) {
  const field = useRef<HTMLTextAreaElement>(null);
  // A focused textarea starts with the caret before the text, an input after it.
  useEffect(() => {
    if (!autoFocus || !field.current) return;
    const end = field.current.value.length;
    field.current.setSelectionRange(end, end);
  }, [autoFocus]);
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || event.key !== "Enter" || event.nativeEvent.isComposing) return;
    // Ctrl/Cmd+Enter is the editor's own shortcut.
    if (event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (!event.repeat) event.currentTarget.form?.requestSubmit();
  };
  return (
    <WrapField
      {...props}
      ref={field}
      autoFocus={autoFocus}
      enterKeyHint="done"
      onKeyDown={keys}
      className={cn(
        controlClass,
        "h-auto min-h-11 py-[9px] pointer-fine:md:h-auto pointer-fine:md:min-h-9 pointer-fine:md:py-[7px]",
        className,
      )}
    />
  );
}
