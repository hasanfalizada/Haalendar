// +++===+++ 2026-12-05 12:00 +04 — Hasan Alizada — HAAL-232 (D-147). Choosing the language: the switch before sign-in
// (kept on this device), the profile's language after sign-in, the language saved in the profile. A made-up second
// language "xx" stands in until the real ones arrive (HAAL-233…235).
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { Me } from "@/api/generated/types.gen";
import i18n from "@/i18n";
import { LANGUAGES, LOADERS } from "@/i18n/languages";
import en from "@/i18n/locales/en.json";

import { json, me, problem, renderApp, stubApi } from "./fake-api";

// The real list gets the made-up language for this file (the i18n module is loaded before any mock could apply).
const xx = structuredClone(en);
xx.auth.login.title = "XX sign in";
xx.profile.save = "XX save profile";
const list = LANGUAGES as unknown as { code: string; name: string }[];
const loaders = LOADERS as Record<string, () => Promise<{ default: unknown }>>;

beforeAll(() => {
  list.push({ code: "xx", name: "Xx-lang" });
  loaders.xx = () => Promise.resolve({ default: xx });
});

afterAll(() => {
  list.pop();
  delete loaders.xx;
});

const XX = "xx" as Me["locale"];

afterEach(async () => {
  await i18n.changeLanguage("en");
  localStorage.removeItem("haalendar.language");
});

describe("interface language", { timeout: 15_000 }, () => {
  it("switches before sign-in and keeps the choice on this device", async () => {
    stubApi({ "GET /me": () => problem(401, "session_expired") });
    renderApp("/login");
    expect(await screen.findByRole("heading", { name: "Sign in to Haalendar" })).toBeInTheDocument();
    await userEvent.setup().selectOptions(screen.getByRole("combobox", { name: "Language" }), "xx");
    expect(await screen.findByRole("heading", { name: "XX sign in" })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("xx");
    expect(localStorage.getItem("haalendar.language")).toBe("xx");
  });

  it("speaks Russian, loaded on demand (HAAL-233)", async () => {
    stubApi({ "GET /me": () => problem(401, "session_expired") });
    renderApp("/login");
    await userEvent.setup().selectOptions(await screen.findByRole("combobox", { name: "Language" }), "ru");
    expect(await screen.findByRole("heading", { name: "Вход в Haalendar" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Язык" })).toHaveValue("ru");
    expect(document.documentElement.lang).toBe("ru");
  });

  it("speaks Azerbaijani, loaded on demand (HAAL-234)", async () => {
    stubApi({ "GET /me": () => problem(401, "session_expired") });
    renderApp("/login");
    await userEvent.setup().selectOptions(await screen.findByRole("combobox", { name: "Language" }), "az");
    expect(await screen.findByRole("heading", { name: "Haalendar-a daxil olun" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Dil" })).toHaveValue("az");
    expect(document.documentElement.lang).toBe("az");
  });

  it("speaks Turkish, loaded on demand (HAAL-235)", async () => {
    stubApi({ "GET /me": () => problem(401, "session_expired") });
    renderApp("/login");
    await userEvent.setup().selectOptions(await screen.findByRole("combobox", { name: "Language" }), "tr");
    expect(await screen.findByRole("heading", { name: "Haalendar'da oturum açın" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Dil" })).toHaveValue("tr");
    expect(document.documentElement.lang).toBe("tr");
  });

  it("follows the profile's language once signed in", async () => {
    stubApi({ "GET /me": () => json(me({ locale: XX })) });
    renderApp("/settings");
    expect(await screen.findByRole("button", { name: "XX save profile" })).toBeInTheDocument();
    expect(localStorage.getItem("haalendar.language")).toBe("xx"); // the next start opens in it at once
  });

  it("saves a new language in the profile and switches to it", async () => {
    let current = me();
    const calls = stubApi({
      "GET /me": () => json(current),
      "PATCH /me": () => {
        current = { ...current, locale: XX, version: 2 };
        return json(current);
      },
    });
    renderApp("/settings");
    const user = userEvent.setup();
    await user.selectOptions(await screen.findByLabelText("Language"), "xx");
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    expect(await screen.findByRole("button", { name: "XX save profile" })).toBeInTheDocument();
    await waitFor(() => {
      expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ locale: "xx" });
    });
  });
});
