// +++===+++ 2026-12-04 08:00 +04 — Hasan Alizada — HAAL-226. The shell of the app is its own chunk, so that the sign-in
// page does not load it. The build's small script app-preload.js starts loading the code of the page being opened at
// once, beside the entry, instead of only after the entry has run: on a page of the app the shell and the page, on a
// page outside it (sign-in, setup, …) that page alone. No inline script: the CSP allows scripts of the site only.

export const APP_PRELOAD_FILE = "app-preload.js";

/** What app-preload.js loads, by the first segment of the path: the pages of the app with the shell, the others alone. */
export interface PreloadPlan {
  shell: string[];
  app: Record<string, string[]>;
  outside: Record<string, string[]>;
}

/** The script: modulepreload links for the page being opened ("/" is the calendar, a page of the app). */
export function appPreloadScript(plan: PreloadPlan): string {
  return [
    "// Written by the build (HAAL-226): the code of the page being opened starts loading beside the entry.",
    `const plan = ${JSON.stringify(plan)};`,
    'const page = location.pathname.split("/")[1] || "calendar";',
    "const files = Object.hasOwn(plan.outside, page) ? plan.outside[page] : [...plan.shell, ...(plan.app[page] ?? [])];",
    "for (const href of new Set(files)) {",
    '  const link = document.createElement("link");',
    '  link.rel = "modulepreload";',
    "  link.href = href;",
    "  document.head.append(link);",
    "}",
    "",
  ].join("\n");
}

interface Chunk {
  type: "chunk";
  fileName: string;
  imports: string[];
  isEntry: boolean;
  isDynamicEntry: boolean;
  facadeModuleId: string | null;
}

const SHELL = /\/src\/routes\/_app\.tsx\b/;
const APP_PAGE = /\/src\/routes\/_app\/([^./]+)[^/]*\.tsx\b/;
const OUTSIDE_PAGE = /\/src\/routes\/([a-z][^./]*)\.tsx\b/;

/** The plan from the build's bundle: each chunk with the chunks it imports, less those the entry loads already. */
export function preloadPlan(bundle: Record<string, { type: string }>, base = "/"): PreloadPlan {
  const chunks = new Map<string, Chunk>();
  for (const output of Object.values(bundle)) {
    if (output.type === "chunk") chunks.set((output as Chunk).fileName, output as Chunk);
  }
  const reach = (start: string[]): Set<string> => {
    const seen = new Set<string>();
    const queue = [...start];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      if (seen.has(file)) continue;
      seen.add(file);
      queue.push(...(chunks.get(file)?.imports ?? []));
    }
    return seen;
  };
  const entry = reach([...chunks.values()].filter((chunk) => chunk.isEntry).map((chunk) => chunk.fileName));
  const files = (start: string): string[] =>
    [...reach([start])].filter((file) => !entry.has(file)).map((file) => base + file);
  const routes = [...chunks.values()].filter((chunk) => chunk.isDynamicEntry);
  const shell = routes.find((chunk) => SHELL.test(chunk.facadeModuleId ?? ""));
  if (!shell) throw new Error("app-preload: the chunk of the shell (src/routes/_app.tsx) was not found in the build");
  const plan: PreloadPlan = { shell: files(shell.fileName), app: {}, outside: {} };
  for (const chunk of routes) {
    const facade = chunk.facadeModuleId ?? "";
    const inApp = APP_PAGE.exec(facade)?.[1];
    const outside = inApp ? undefined : OUTSIDE_PAGE.exec(facade)?.[1];
    const into = inApp ? plan.app : outside && outside !== "index" ? plan.outside : undefined;
    const page = inApp ?? outside;
    if (into && page) into[page] = [...new Set([...(into[page] ?? []), ...files(chunk.fileName)])];
  }
  return plan;
}
