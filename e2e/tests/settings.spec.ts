// +++===+++ 2026-12-03 — Hasan Alizada — HAAL-220. The colour theme (D-140): a click shows it at once, Save keeps it
// for the account and it stays after a reload, in light and dark; put back to teal at the end for the other scenarios.
import { expect, test } from "../fixtures";

test("a colour theme is shown at once, kept after a reload and follows light and dark", async ({ page }) => {
  await page.goto("/settings");
  const section = page.getByRole("region", { name: "Preferences" });
  const themes = section.getByRole("radiogroup", { name: "Colour theme" });
  const html = page.locator("html");
  const primary = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--primary").trim());
  const save = async () => {
    await section.getByRole("button", { name: "Save preferences" }).click();
    await expect(page.getByText("Preferences saved.")).toBeVisible();
  };
  await expect(themes.getByRole("radio", { name: "Teal" })).toHaveAttribute("aria-checked", "true");
  try {
    await themes.getByRole("radio", { name: "Violet" }).click();
    await expect(html).toHaveAttribute("data-color", "violet");
    expect(await primary()).toBe("#6d28d9");
    await save();
    await page.reload();
    await expect(html).toHaveAttribute("data-color", "violet");
    await expect(themes.getByRole("radio", { name: "Violet" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#6d28d9");

    await section.getByRole("radio", { name: "Dark" }).click();
    await expect(html).toHaveAttribute("data-theme", "dark");
    expect(await primary()).toBe("#a78bfa");
    await save();
  } finally {
    // On the same page: leaving it with unsaved choices would ask to keep them.
    await section.getByRole("radio", { name: "System" }).click();
    await themes.getByRole("radio", { name: "Teal" }).click();
    await expect(html).toHaveAttribute("data-color", "teal");
    if (await section.getByRole("button", { name: "Save preferences" }).isEnabled()) await save();
  }
});
