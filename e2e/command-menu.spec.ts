import { test, expect, type Page } from "@playwright/test";

// The `/` command menu (#312): a search query that starts with `/` lists commands instead of
// notes, and ⌘K / Ctrl+K opens it from anywhere, saving an open edit first.

test.beforeEach(async ({ page }) => {
  await page.goto("/test");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");
  await page.getByTestId("app").focus();
});

const app = (page: Page) => page.getByTestId("app");
const search = (page: Page) => page.getByTestId("top-pane").getByRole("searchbox");
const menu = (page: Page) => page.getByTestId("command-menu");
const rows = (page: Page) => menu(page).getByTestId("command-item");
const notes = (page: Page) => page.getByTestId("list-pane").getByTestId("note-item");
const selected = (page: Page) => page.getByTestId("list-pane").locator('[data-selected="true"]');

async function openMenu(page: Page) {
  await page.keyboard.press("/");
  await expect(app(page)).toHaveAttribute("data-state", "search");
  await page.keyboard.press("/");
  await expect(search(page)).toHaveValue("/");
  await expect(menu(page)).toBeVisible();
}

test("// opens the command menu, and the note list is not filtered by the / query", async ({ page }) => {
  await openMenu(page);
  await expect(rows(page).first()).toBeVisible();
  await expect(rows(page).first()).toHaveAttribute("data-selected", "true");
  await expect(notes(page)).toHaveCount(7);
});

test("typing narrows the commands by intent words, and each row shows its shortcut", async ({ page }) => {
  await openMenu(page);
  await page.keyboard.type("bullet");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText("Bulleted list");
  await expect(rows(page).first()).toContainText("⇧⌘7");
});

test("Enter runs the highlighted command exactly as its shortcut would", async ({ page }) => {
  await openMenu(page);
  await page.keyboard.type("dark");
  const before = await app(page).getAttribute("data-theme");
  await page.keyboard.press("Enter");
  await expect(app(page)).toHaveAttribute("data-state", "idle");
  await expect(app(page)).not.toHaveAttribute("data-theme", before ?? "");
  await expect(search(page)).toHaveValue("");
});

test("↓ moves the highlight and Enter runs that row", async ({ page }) => {
  await openMenu(page);
  await page.keyboard.type("jump");
  await expect(rows(page)).toHaveCount(2);
  await page.keyboard.press("ArrowDown");
  await expect(rows(page).nth(1)).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("Enter");
  await expect(selected(page)).toContainText("Getting started"); // the end of the list
});

test("a two-key command runs too (t → t shows #tasks-today)", async ({ page }) => {
  await openMenu(page);
  await page.keyboard.type("today");
  await page.keyboard.press("Enter");
  await expect(search(page)).toHaveValue("#tasks-today");
});

test("Esc closes the menu and leaves the filter as it was", async ({ page }) => {
  await openMenu(page);
  await page.keyboard.type("arch");
  await page.keyboard.press("Escape");
  await expect(app(page)).toHaveAttribute("data-state", "idle");
  await expect(menu(page)).toHaveCount(0);
  await expect(search(page)).toHaveValue("");
  await expect(notes(page)).toHaveCount(7);
});

test("an editor-only command opens the note for editing and names its shortcut", async ({ page }) => {
  await openMenu(page);
  await page.keyboard.type("numbered");
  await page.keyboard.press("Enter");
  await expect(app(page)).toHaveAttribute("data-state", "editing");
  await expect(page.getByTestId("mode-line")).toContainText("numbered list: ⇧⌘9");
});

test("⌘K / Ctrl+K from the editor saves and opens the menu with / typed", async ({ page }) => {
  await page.keyboard.press("e");
  await expect(app(page)).toHaveAttribute("data-state", "editing");
  await page.keyboard.press("End");
  await page.keyboard.type(" saved-by-cmd-k");
  await page.keyboard.press(process.platform === "darwin" ? "Meta+K" : "Control+K");
  await expect(app(page)).toHaveAttribute("data-state", "search");
  await expect(search(page)).toHaveValue("/");
  await expect(menu(page)).toBeVisible();
  await expect(page.getByTestId("content-pane")).toContainText("saved-by-cmd-k");
});

test("no match says so, and Enter just closes the menu", async ({ page }) => {
  await openMenu(page);
  await page.keyboard.type("zzqx");
  await expect(page.getByTestId("command-menu-empty")).toContainText("no matching command");
  await page.keyboard.press("Enter");
  await expect(app(page)).toHaveAttribute("data-state", "idle");
});

test("clicking a row runs it", async ({ page }) => {
  await openMenu(page);
  await page.keyboard.type("jump end");
  await rows(page).first().click();
  await expect(selected(page)).toContainText("Getting started");
});
