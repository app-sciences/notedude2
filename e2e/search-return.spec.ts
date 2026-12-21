import { test, expect, type Page } from "@playwright/test";

// Clearing a search (Esc Esc) puts you back where you were before the search, instead of
// leaving you deep in the full list on whatever the search found. The found note stays one
// key away in ⌘[ history, and the mode line says so (#318).

// Short enough that the seven seed notes overflow the list pane.
test.use({ viewport: { width: 1100, height: 320 } });

test.beforeEach(async ({ page }) => {
  await page.goto("/test");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");
  await page.getByTestId("app").focus();
});

const items = (page: Page) => page.getByTestId("list-pane").getByTestId("note-item");
const selected = (page: Page) => page.getByTestId("list-pane").locator('[data-selected="true"]');

/** Searches for `text`, applies the filter with Enter, then clears it with Esc Esc. */
async function searchThenClear(page: Page, text: string) {
  await page.keyboard.press("/");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "search");
  await page.getByTestId("top-pane").getByRole("searchbox").fill(text);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");
  await expect(items(page)).toHaveCount(1);
  await expect(selected(page)).toContainText(text);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(items(page)).toHaveCount(7);
}

test("the searched note sits at the bottom of the full list", async ({ page }) => {
  // Guards the premise of the tests below: "Getting started" is the deepest seed note.
  await expect(items(page).last()).toContainText("Getting started");
});

test("clearing a search returns the selection to the note selected before it", async ({ page }) => {
  await expect(selected(page)).toContainText("Welcome");
  await searchThenClear(page, "Getting started");
  await expect(selected(page)).toContainText("Welcome");
  await expect
    .poll(() => page.getByTestId("list-pane").evaluate((el) => el.scrollTop))
    .toBe(0);
});

test("clearing a search returns to a note picked mid-list, not just the top", async ({ page }) => {
  await page.keyboard.press("j");
  await page.keyboard.press("j");
  const before = (await selected(page).innerText()).split("\n")[0];
  await searchThenClear(page, "Getting started");
  await expect(selected(page)).toContainText(before);
});

test("the mode line says how to get back to the found note", async ({ page }) => {
  await searchThenClear(page, "Getting started");
  await expect(page.getByTestId("mode-line")).toContainText("filter cleared · ⌘[ back to found note");
});

test("⌘[ after clearing goes back to the found note", async ({ page }) => {
  await searchThenClear(page, "Getting started");
  await page.keyboard.press("Meta+[");
  await expect(selected(page)).toContainText("Getting started");
});

test("the hint goes away on the next key", async ({ page }) => {
  await searchThenClear(page, "Getting started");
  await expect(page.getByTestId("mode-line")).toContainText("filter cleared");
  await page.keyboard.press("j");
  await expect(page.getByTestId("mode-line")).not.toContainText("filter cleared");
});

test("when there is nowhere earlier to go back to, the hint points to 1", async ({ page }) => {
  // Already on the deepest note when the search starts: the search finds the same note,
  // so the selection stays deep and the hint offers the way to the top.
  await page.keyboard.press("9");
  await expect(selected(page)).toContainText("Getting started");
  await searchThenClear(page, "Getting started");
  await expect(selected(page)).toContainText("Getting started");
  await expect(page.getByTestId("mode-line")).toContainText("filter cleared · 1 jumps to top");
  await page.keyboard.press("1");
  await expect(selected(page)).toContainText("Welcome");
});

test("clearing a search while on the top note shows no hint", async ({ page }) => {
  await searchThenClear(page, "Welcome");
  await expect(selected(page)).toContainText("Welcome");
  await expect(page.getByTestId("mode-line")).not.toContainText("filter cleared");
});
