// +++===+++ 2026-12-06 10:40 +04 — Hasan Alizada — HAAL-241 (D-153). "Share to Haalendar": what another app shares
// (the manifest's share_target, GET /share?title=&text=&url=) becomes a new note — a note, not an event, as most shares
// are a link or a piece of text; a note can be turned into an event later.

/** The longest title of a note (NOTE_TITLE_MAX of the editor) and the longest body (Markdown in the API contract). */
const TITLE_MAX = 200;
const BODY_MAX = 100_000;

export interface Shared {
  title?: string | undefined;
  text?: string | undefined;
  url?: string | undefined;
}

/**
 * The title and the body of the new note. Apps fill the three fields differently: a browser gives the page title and
 * the address (often inside `text`), a notes app gives only `text`. Without a title the first line of the text becomes
 * it; the address is added once, at the end of the body.
 */
export function sharedNote({ title, text, url }: Shared): { title: string; body: string } {
  const address = (url ?? "").trim();
  let lines = (text ?? "").replace(/\r\n?/g, "\n").trim();
  const named = address !== "" && `${title ?? ""}\n${lines}`.includes(address);
  let heading = (title ?? "").replace(/\s+/g, " ").trim();
  if (!heading && lines) {
    const end = lines.indexOf("\n");
    const first = (end === -1 ? lines : lines.slice(0, end)).trim();
    // A lone address stays in the body, where it is a link; it is not a title.
    if (first !== address && !/^https?:\/\/\S+$/i.test(first)) {
      heading = first;
      lines = end === -1 ? "" : lines.slice(end + 1).trim();
    }
  }
  if (heading.length > TITLE_MAX) {
    lines = [heading, lines].filter(Boolean).join("\n");
    heading = `${heading.slice(0, TITLE_MAX - 1).trimEnd()}…`;
  }
  const body = address && !named ? [lines, address].filter(Boolean).join("\n") : lines;
  return { title: heading, body: body.slice(0, BODY_MAX) };
}
