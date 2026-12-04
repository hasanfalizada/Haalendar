// +++===+++ 2026-10-30 — Hasan Alizada — HAAL-140. Signing in and out with the administrator's password (its own
// session, so the stored one of the other scenarios stays valid).
import { ADMIN } from "../users";
import { expect, test } from "../fixtures";

test.use({ storageState: { cookies: [], origins: [] } });

// +++===+++ 2026-11-30 17:30 +04 — Hasan Alizada — HAAL-203. A visitor who is not signed in: the app asks
// GET /auth/session (200, `me` null) and goes to the sign-in page; nothing in the console, no answer of 400 or more.
test("the sign-in page logs nothing for a visitor who is not signed in", async ({ page }) => {
  await page.goto("/calendar");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("E-mail")).toBeVisible();
});

test("signs in, refuses a wrong password and signs out", async ({ page, watch }) => {
  // Expected: the wrong password (the app logs it as a warning).
  watch.allow(/^401 POST \/api\/v1\/auth\/login$/);
  watch.allow(/api_request_failed .*status: 401/);
  await page.goto("/calendar");
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel("E-mail").fill(ADMIN.email);
  await page.getByLabel("Password").fill("not-the-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toBeVisible();

  await page.getByLabel("Password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/calendar/);

  await page.getByRole("button", { name: `Account menu of ${ADMIN.name}` }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/todo");
  await expect(page).toHaveURL(/\/login/);
});
