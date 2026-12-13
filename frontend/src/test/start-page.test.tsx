// +++===+++ 2026-12-13 — Hasan Alizada — HAAL-255 (D-157). "/" opens the start page kept on the device; the module of
// each page opened is kept for "last".
import { screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { json, me, renderApp, settings, stubApi } from "./fake-api";

afterEach(() => {
  localStorage.clear();
});

describe("the start page", { timeout: 20_000 }, () => {
  it('"/" opens To-Do when it is the start page, and the module opened is kept for "last"', async () => {
    localStorage.setItem("haalendar.startPage", "todo");
    stubApi({ "GET /me": () => json(me()), "GET /me/settings": () => json(settings({ start_page: "todo" })) });
    const { router } = renderApp("/");
    await screen.findByRole("button", { name: /Account menu/ });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/todo");
    });
    expect(localStorage.getItem("haalendar.lastModule")).toBe("todo");
  });

  it('"/" opens the calendar by default', async () => {
    stubApi({ "GET /me": () => json(me()) });
    const { router } = renderApp("/");
    await screen.findByRole("button", { name: /Account menu/ });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/calendar");
    });
    // The setting arrives with the settings and is kept on the device.
    await waitFor(() => {
      expect(localStorage.getItem("haalendar.startPage")).toBe("calendar");
    });
  });
});
