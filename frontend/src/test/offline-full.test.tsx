// +++===+++ 2026-12-04 22:00 +04 — Hasan Alizada — HAAL-230. Fully offline (FR-OFF-01): the app starts from this
// device while the server does not answer, a session ended on the server leads to the sign-in page, reads have a time
// limit, the settings come from this device without the server, and view switches are kept on the device and sent
// when the server answers again.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchWithTimeLimit, READ_TIME_LIMIT_MS } from "@/api/client";
import type { Settings } from "@/api/generated/types.gen";
import { settingsQuery } from "@/api/settings";
import { sendKeptSettings } from "@/api/settingChoice";
import { rememberProfile } from "@/lib/profileCache";
import { localDb } from "@/sync/db";
import { pendingSettings } from "@/sync/pendingSettings";
import { createQueryClient } from "@/router";

import { json, me, problem, renderApp, settings, stubApi } from "./fake-api";

const USER = me().id;
const DAY = "2026-10-28";
const never = () => new Promise<Response>(() => undefined);
const unreachable = () => Promise.reject(new TypeError("Failed to fetch"));

afterEach(() => {
  vi.useRealTimers();
});

describe("start without an answer from the server", () => {
  it("opens the app from this device at once while the server does not answer", async () => {
    await rememberProfile(me());
    stubApi({ "GET /me": never, "GET /setup/status": never, "GET /me/settings": never, "GET /health/live": never });
    renderApp("/calendar");
    // Well before the time limit of reads: nothing waits for the server.
    expect(
      await screen.findByRole("heading", { name: /^Calendar:/, level: 1 }, { timeout: 3_000 }),
    ).toBeInTheDocument();
  });

  it("goes to the sign-in page when the server says the session has ended", async () => {
    await rememberProfile(me());
    stubApi({ "GET /me": () => problem(401, "session_expired") });
    const { router } = renderApp("/calendar");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
  });
});

describe("time limit of reads", () => {
  const hanging = vi.fn(
    (request: Request) =>
      new Promise<Response>((_, reject) => {
        request.signal.addEventListener("abort", () => {
          reject(request.signal.reason as Error);
        });
      }),
  );

  it("a read without an answer fails like a lost connection", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", hanging);
    const read = fetchWithTimeLimit("http://localhost/api/v1/me/settings");
    const outcome = expect(read).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(READ_TIME_LIMIT_MS);
    await outcome;
  });

  it("a write has no limit", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", hanging);
    let settled = false;
    void fetchWithTimeLimit("http://localhost/api/v1/sync/push", { method: "POST" }).finally(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(READ_TIME_LIMIT_MS * 3);
    expect(settled).toBe(false);
  });
});

describe("settings without the server", () => {
  it("come from the synced row on this device, with the kept switches over them", async () => {
    const db = await localDb(USER);
    await db.settings.put({
      ...settings({ week_start: 0, day_layout: "list" }),
      week_ab: undefined,
      week_ab_enabled: true,
      week_ab_anchor: "2026-10-26",
      week_ab_labels: ["X", "Y"],
      owner_id: USER,
    });
    await db.meta.put({ key: "settings_pending", value: [{ field: "day_layout", value: "hours" }] });
    stubApi({ "GET /me/settings": unreachable });
    const client = createQueryClient();
    client.setQueryData(["session", "me"], me());
    const read = settingsQuery.queryFn as (context: { client: typeof client }) => Promise<Settings>;
    expect(await read({ client })).toMatchObject({
      week_start: 0,
      day_layout: "hours",
      week_ab: { enabled: true, anchor: "2026-10-26", labels: ["X", "Y"] },
    });
  });
});

describe("view switches without a connection", { timeout: 15_000 }, () => {
  async function openDay(patch: (call: { body: unknown }) => Response | Promise<Response>) {
    const db = await localDb(USER);
    await db.settings.put({ ...settings(), owner_id: USER });
    const calls = stubApi({ "GET /me": () => json(me()), "PATCH /me/settings": patch });
    const { queryClient } = renderApp(`/calendar?date=${DAY}`);
    await screen.findByRole("heading", { level: 1, name: /^Calendar:/ });
    return { calls, queryClient, user: userEvent.setup(), layout: screen.getByRole("radiogroup", { name: "Day as" }) };
  }

  it("keep the choice on this device, quietly, and send it when the server answers", async () => {
    let answer: (call: { body: unknown }) => Response | Promise<Response> = unreachable;
    const { calls, queryClient, user, layout } = await openDay((call) => answer(call));

    await user.click(within(layout).getByRole("radio", { name: "Hours" }));
    await waitFor(async () => {
      expect(await pendingSettings(USER)).toEqual([{ field: "day_layout", value: "hours" }]);
    });
    await waitFor(() => {
      expect(calls.some((c) => c.method === "PATCH")).toBe(true);
    });
    expect(within(layout).getByRole("radio", { name: "Hours" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByText(/Not saved/)).not.toBeInTheDocument();

    answer = () => json(settings({ day_layout: "hours", version: 2 }));
    await act(async () => {
      expect(await sendKeptSettings(queryClient, USER)).toBe("ok");
    });
    expect(calls.filter((c) => c.method === "PATCH").at(-1)?.body).toEqual({ day_layout: "hours" });
    expect(await pendingSettings(USER)).toEqual([]);
    expect(within(layout).getByRole("radio", { name: "Hours" })).toHaveAttribute("aria-checked", "true");
  });

  it("put the choice back when the server refuses it", async () => {
    const { calls, user, layout } = await openDay(() => problem(422, "validation_failed"));
    await user.click(within(layout).getByRole("radio", { name: "Hours" }));
    await waitFor(() => {
      expect(calls.some((c) => c.method === "PATCH")).toBe(true);
    });
    expect(await screen.findByText(/Not saved|check/i)).toBeInTheDocument();
    await waitFor(() => {
      expect(within(layout).getByRole("radio", { name: "List" })).toHaveAttribute("aria-checked", "true");
    });
    expect(await pendingSettings(USER)).toEqual([]);
  });
});
