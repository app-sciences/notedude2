import { test, expect } from "@playwright/test";

/*
 * Topics stays out of every deployed build (#345; spec: Topics mode). The main suite builds
 * without NEXT_PUBLIC_TOPICS, so here none of the Topics keys may do anything and the help
 * overlay must not mention Topics. The emulator suite (e2e/topics.spec.ts) covers the flag on.
 */

test.beforeEach(async ({ page }) => {
  await page.goto("/test");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");
  await page.getByTestId("app").focus();
});

test("without the Topics build flag, Shift+T, Shift+N, Shift+J, Shift+K and Shift+O do nothing", async ({ page }) => {
  const app = page.getByTestId("app");
  const selected = page.getByTestId("list-pane").locator("[data-selected='true']");
  const before = await selected.getAttribute("data-note-id");
  for (const key of ["Shift+T", "Shift+N", "Shift+J", "Shift+K", "Shift+O"]) {
    await page.keyboard.press(key);
    await expect(app).toHaveAttribute("data-list-mode", "notes");
    await expect(app).toHaveAttribute("data-state", "idle");
  }
  await expect(page.getByTestId("topic-list")).toHaveCount(0);
  await expect(page.getByTestId("topics-off")).toHaveCount(0);
  await expect(selected).toHaveAttribute("data-note-id", before!);
});

test("without the Topics build flag, the help overlay has no Topics section", async ({ page }) => {
  await page.keyboard.press("?");
  const help = page.getByTestId("help-overlay");
  await expect(help).toBeVisible();
  await expect(help).not.toContainText("Topics");
});
