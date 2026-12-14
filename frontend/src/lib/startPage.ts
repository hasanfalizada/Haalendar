// +++===+++ 2026-12-13 — Hasan Alizada — HAAL-255 (D-157, maintainer decision 2026-12-13: a setting of the account,
// the same on every device). The page the app opens at its start: "/" and the icon of the installed app. The setting
// `start_page` comes with the settings after the start, so localStorage keeps a copy for the redirect of "/" before
// anything is loaded (as the colour theme does); "last" is the module last opened on this device, kept here too.
// +++===+++ 2026-12-14 — Hasan Alizada — HAAL-257 (D-158, maintainer decision 2026-12-14). An iPhone keeps the
// address of the page an icon was added on, so each icon opens its own module: only "/" follows the start page.
import type { Settings } from "@/api/generated/types.gen";
import { log } from "@/lib/log";

export type StartPage = Settings["start_page"];
export type StartPath = "/calendar" | "/todo" | "/kanban";

export const START_PAGES: readonly StartPage[] = ["calendar", "todo", "kanban", "last"];
export const START_PAGE_KEY = "haalendar.startPage";
export const LAST_MODULE_KEY = "haalendar.lastModule";

const MODULES: Readonly<Record<string, StartPath>> = { calendar: "/calendar", todo: "/todo", kanban: "/kanban" };

type Read = Pick<Storage, "getItem">;
type Write = Pick<Storage, "setItem">;

function storage(kind: "localStorage" | "sessionStorage"): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window[kind];
  } catch {
    return undefined;
  }
}

function read(key: string, from: Read | undefined): string | null {
  try {
    return from?.getItem(key) ?? null;
  } catch (error) {
    log.warn("start_page_storage_read_failed", { error: String(error) });
    return null;
  }
}

function write(key: string, value: string, to: Write | undefined): void {
  try {
    to?.setItem(key, value);
  } catch (error) {
    log.warn("start_page_storage_write_failed", { error: String(error) });
  }
}

/** Where the app starts on this device: the module of the setting, or the last one for "last" (Calendar else). */
export function startPath(from: Read | undefined = storage("localStorage")): StartPath {
  const page = read(START_PAGE_KEY, from);
  const module = page === "last" ? read(LAST_MODULE_KEY, from) : page;
  return (module && MODULES[module]) || "/calendar";
}

/** Keeps the account's setting on the device (called whenever the settings arrive). */
export function rememberStartPage(page: StartPage, to: Write | undefined = storage("localStorage")): void {
  write(START_PAGE_KEY, page, to);
}

/** Keeps the module of a page just opened, for "last". */
export function rememberModule(pathname: string, to: Write | undefined = storage("localStorage")): void {
  const module = /^\/(calendar|todo|kanban)(\/|$)/.exec(pathname)?.[1];
  if (module) write(LAST_MODULE_KEY, module, to);
}

/** The address to open at the start of the page: "/" goes to the start page; anything else stays as it is. */
export function startAddress(pathname: string, local?: Read): string | null {
  return pathname === "/" ? startPath(local) : null;
}
