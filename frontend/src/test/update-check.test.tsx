// +++===+++ 2026-12-04 12:00 +04 — Hasan Alizada — HAAL-227 (D-144). The banner of a new release for administrators,
// closing it per account, a security release that stays, the admin page's "Check now", regular users see nothing.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { UpdateStatus } from "@/api/generated/types.gen";

import { json, me, noContent, renderApp, stubApi } from "./fake-api";

function status(overrides: Partial<UpdateStatus> = {}): UpdateStatus {
  return {
    enabled: true,
    current: "1.3.0",
    latest: "1.4.0",
    available: true,
    security: false,
    release_url: "https://github.com/hasanfalizada/Haalendar/releases/tag/v1.4.0",
    checked_at: "2026-12-04T04:17:00Z",
    error: null,
    dismissed: false,
    ...overrides,
  };
}

describe("update check", { timeout: 15_000 }, () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows administrators a new release with its notes and the upgrade guide; Close remembers the version", async () => {
    const calls = stubApi({
      "GET /me": () => json(me()),
      "GET /admin/update": () => json(status()),
      "PUT /admin/update/dismissed": () => noContent(),
    });
    renderApp("/calendar");
    const banner = (await screen.findByText(/Haalendar 1.4.0 is available — this installation runs 1.3.0/)).closest(
      "[role=status]",
    );
    expect(banner).not.toBeNull();
    const box = within(banner as HTMLElement);
    expect(box.getByRole("link", { name: "What changed" })).toHaveAttribute(
      "href",
      "https://github.com/hasanfalizada/Haalendar/releases/tag/v1.4.0",
    );
    expect(box.getByRole("link", { name: "How to upgrade" }).getAttribute("href")).toMatch(
      /docs\/guide\/admin\/install\.md#3-upgrade$/,
    );
    await userEvent.setup().click(box.getByRole("button", { name: "Close the notice of this version" }));
    expect(screen.queryByText(/Haalendar 1.4.0 is available/)).not.toBeInTheDocument();
    await waitFor(() => {
      expect(calls.find((call) => call.method === "PUT")?.body).toEqual({ version: "1.4.0" });
    });
  });

  it("keeps a release with security fixes on screen: it has no Close", async () => {
    stubApi({ "GET /me": () => json(me()), "GET /admin/update": () => json(status({ security: true })) });
    renderApp("/calendar");
    expect(await screen.findByText(/available with security fixes/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close the notice of this version" })).not.toBeInTheDocument();
  });

  it("shows nothing for a closed version, the running one, or a regular user", async () => {
    const calls = stubApi({
      "GET /me": () => json(me()),
      "GET /admin/update": () => json(status({ dismissed: true })),
    });
    renderApp("/calendar");
    await screen.findByRole("heading", { name: /^Calendar:/, level: 1 });
    await waitFor(() => {
      expect(calls.some((call) => call.path.endsWith("/admin/update"))).toBe(true);
    });
    expect(screen.queryByText(/is available/)).not.toBeInTheDocument();

    vi.unstubAllGlobals();
    const userCalls = stubApi({
      "GET /me": () => json(me({ role: "user" })),
      "GET /admin/update": () => json(status()),
    });
    renderApp("/calendar");
    await screen.findAllByRole("heading", { name: /^Calendar:/, level: 1 });
    expect(userCalls.some((call) => call.path.endsWith("/admin/update"))).toBe(false);
  });

  it("checks now from the admin page", async () => {
    stubApi({
      "GET /me": () => json(me()),
      "GET /admin/users": () => json({ data: [], next_cursor: null }),
      "GET /admin/invites": () => json({ data: [] }),
      "GET /admin/update": () => json(status({ latest: "1.3.0", available: false, checked_at: null })),
      "POST /admin/update/check": () => json(status({ error: null })),
    });
    renderApp("/admin");
    const card = within(await screen.findByRole("region", { name: "Updates" }));
    expect(card.getByText(/runs Haalendar 1.3.0\. It is the latest release\./)).toBeInTheDocument();
    await userEvent.setup().click(card.getByRole("button", { name: "Check now" }));
    expect(await card.findByText(/Haalendar 1.4.0 is available\./)).toBeInTheDocument();
    expect(card.getByText(/^Checked /)).toBeInTheDocument();
  });

  it("says why the last check failed and that the check is off", async () => {
    stubApi({
      "GET /me": () => json(me()),
      "GET /admin/users": () => json({ data: [], next_cursor: null }),
      "GET /admin/invites": () => json({ data: [] }),
      "GET /admin/update": () =>
        json(status({ enabled: false, latest: null, available: false, error: "The release server answered 503" })),
    });
    renderApp("/admin");
    const card = within(await screen.findByRole("region", { name: "Updates" }));
    expect(card.getByText(/turned off/)).toBeInTheDocument();
    expect(card.getByText("The last check failed: The release server answered 503")).toBeInTheDocument();
    expect(card.queryByRole("button", { name: "Check now" })).not.toBeInTheDocument();
  });
});
