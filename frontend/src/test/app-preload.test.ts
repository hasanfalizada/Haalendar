// +++===+++ 2026-12-04 10:40 +04 — Hasan Alizada — HAAL-226. The plan of app-preload.js from a build's bundle, and the
// script choosing the files of the page being opened.
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

import { appPreloadScript, preloadPlan, type PreloadPlan } from "@/app-preload";

const chunk = (fileName: string, facade: string | null, imports: string[] = [], entry = false) => ({
  type: "chunk",
  fileName,
  imports,
  isEntry: entry,
  isDynamicEntry: !entry,
  facadeModuleId: facade,
});

const BUNDLE = {
  "index.js": chunk("index.js", "/app/src/main.tsx", ["react.js"], true),
  "react.js": { ...chunk("react.js", null), isDynamicEntry: false },
  "_app.js": chunk("_app.js", "/app/src/routes/_app.tsx?tsr-split=component", ["sync.js", "react.js"]),
  "sync.js": { ...chunk("sync.js", null), isDynamicEntry: false },
  "calendar.js": chunk("calendar.js", "/app/src/routes/_app/calendar.tsx?tsr-split=component", ["grid.js", "sync.js"]),
  "grid.js": { ...chunk("grid.js", null), isDynamicEntry: false },
  "kanban.index.js": chunk("kanban.index.js", "/app/src/routes/_app/kanban.index.tsx?tsr-split=component", ["a.js"]),
  "kanban._boardId.js": chunk("kanban._boardId.js", "/app/src/routes/_app/kanban.$boardId.tsx?tsr-split=component", [
    "b.js",
  ]),
  "login.js": chunk("login.js", "/app/src/routes/login.tsx?tsr-split=component", ["card.js", "react.js"]),
  "card.js": { ...chunk("card.js", null), isDynamicEntry: false },
  "index-route.js": chunk("index-route.js", "/app/src/routes/index.tsx?tsr-split=component"),
  "search.js": chunk("search.js", "/app/src/components/search/SearchDialog.tsx"),
  "style.css": { type: "asset" },
};

describe("preloadPlan", () => {
  it("lists the shell's chunks and each page's, less what the entry loads", () => {
    const plan = preloadPlan(BUNDLE);
    expect(plan.shell.toSorted()).toEqual(["/_app.js", "/sync.js"]);
    expect(plan.app.calendar?.toSorted()).toEqual(["/calendar.js", "/grid.js", "/sync.js"]);
    expect(plan.app.kanban?.toSorted()).toEqual(["/a.js", "/b.js", "/kanban._boardId.js", "/kanban.index.js"]);
    expect(plan.outside).toEqual({ login: expect.arrayContaining(["/login.js", "/card.js"]) as string[] });
    expect(plan.outside.login).toHaveLength(2);
  });

  it("refuses a build without the shell's chunk", () => {
    const rest = Object.fromEntries(Object.entries(BUNDLE).filter(([file]) => file !== "_app.js"));
    expect(() => preloadPlan(rest)).toThrow(/shell/);
  });
});

describe("app-preload.js", () => {
  const plan: PreloadPlan = {
    shell: ["/s.js", "/common.js"],
    app: { calendar: ["/c.js", "/common.js"], todo: ["/t.js"] },
    outside: { login: ["/l.js"] },
  };

  function preloaded(pathname: string): string[] {
    const links: { rel: string; href: string }[] = [];
    const document = {
      createElement: () => ({ rel: "", href: "" }),
      head: { append: (link: { rel: string; href: string }) => links.push(link) },
    };
    runInNewContext(appPreloadScript(plan), { location: { pathname }, document, Object, Set });
    expect(links.every((link) => link.rel === "modulepreload")).toBe(true);
    return links.map((link) => link.href);
  }

  it("loads the shell and the calendar on the root and on the calendar, each file once", () => {
    expect(preloaded("/")).toEqual(["/s.js", "/common.js", "/c.js"]);
    expect(preloaded("/calendar")).toEqual(["/s.js", "/common.js", "/c.js"]);
  });

  it("loads the shell and the page on another page of the app", () => {
    expect(preloaded("/todo")).toEqual(["/s.js", "/common.js", "/t.js"]);
    expect(preloaded("/kanban/42")).toEqual(["/s.js", "/common.js"]);
  });

  it("loads only the page on a page outside the app, such as the sign-in page", () => {
    expect(preloaded("/login")).toEqual(["/l.js"]);
  });
});
