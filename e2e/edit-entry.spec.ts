import { test, expect, type Page } from "@playwright/test";

/*
 * An existing note becomes editable only with `e` or `i` (#327; spec: Editing State).
 * src/lib/keymap.test.ts proves it for every key in every state; this proves it for every
 * route a key test cannot see: pointer, focus, window and search paths, in the real app.
 */

test.beforeEach(async ({ page }) => {
  await page.goto("/test");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");
  await page.getByTestId("app").focus();
});

const app = (page: Page) => page.getByTestId("app");
const searchbox = (page: Page) => page.getByTestId("top-pane").getByRole("searchbox");

async function expectNotEditing(page: Page) {
  await expect(app(page)).not.toHaveAttribute("data-state", "editing");
  await expect(page.getByTestId("content-pane").getByRole("textbox")).toHaveCount(0);
}

test.describe("Never editable without e or i", () => {
  test("Enter in idle, after j / k", async ({ page }) => {
    await page.keyboard.press("j");
    await page.keyboard.press("Enter");
    await page.keyboard.press("k");
    await page.keyboard.press("Enter");
    await expectNotEditing(page);
  });

  test("Enter with any modifier in idle", async ({ page }) => {
    for (const k of ["Shift+Enter", "Alt+Enter", "ControlOrMeta+Enter", "Control+Enter"]) await page.keyboard.press(k);
    await expectNotEditing(page);
  });

  test("Enter to apply a search, then Enter again", async ({ page }) => {
    await page.keyboard.press("/");
    await searchbox(page).pressSequentially("note");
    await page.keyboard.press("Enter");
    await expect(app(page)).toHaveAttribute("data-state", "idle");
    await page.keyboard.press("Enter");
    await expectNotEditing(page);
  });

  test("picking a tag from the search dropdown with Enter", async ({ page }) => {
    await page.keyboard.press("/");
    await searchbox(page).pressSequentially("#");
    await expect(page.getByTestId("tag-dropdown")).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expectNotEditing(page);
  });

  test("Esc and Esc Esc (clearing the search) from search and from idle", async ({ page }) => {
    await page.keyboard.press("/");
    await searchbox(page).pressSequentially("note");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expectNotEditing(page);
  });

  test("a click on a note in the list", async ({ page }) => {
    await page.getByTestId("note-item").nth(1).click();
    await expectNotEditing(page);
  });

  test("a double-click on a note in the list", async ({ page }) => {
    await page.getByTestId("note-item").nth(1).dblclick();
    await expectNotEditing(page);
  });

  test("a click and a double-click on the note's content", async ({ page }) => {
    await page.getByTestId("content-pane").click();
    await page.getByTestId("content-pane").dblclick();
    await expectNotEditing(page);
  });

  test("clicking the search bar, then back on the app", async ({ page }) => {
    await searchbox(page).click();
    await page.getByTestId("content-pane").click();
    await expectNotEditing(page);
  });

  test("the window losing and regaining focus, and the tab hiding and showing", async ({ page }) => {
    await page.evaluate(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.keyboard.press("Enter");
    await expectNotEditing(page);
  });

  test("Tab and Shift+Tab", async ({ page }) => {
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expectNotEditing(page);
  });

  test("⌘[ / ⌘] from idle select without editing", async ({ page }) => {
    await page.keyboard.press("j");
    await page.keyboard.press("j");
    await page.keyboard.press("Meta+[");
    await page.keyboard.press("Meta+]");
    await expectNotEditing(page);
  });

  test("⌘[ from the editor saves and leaves edit mode (#328)", async ({ page }) => {
    await page.keyboard.press("j");
    await page.keyboard.press("e");
    await page.keyboard.press("Meta+[");
    await expectNotEditing(page);
  });

  test("⌘[ from search returns to idle without editing", async ({ page }) => {
    await page.keyboard.press("j");
    await page.keyboard.press("/");
    await page.keyboard.press("Meta+[");
    await expectNotEditing(page);
  });

  test("leaving the editor with Esc, then Enter", async ({ page }) => {
    await page.keyboard.press("e");
    await expect(app(page)).toHaveAttribute("data-state", "editing");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await expectNotEditing(page);
  });

  test("closing the help, task-move and delete dialogs with Enter or Esc", async ({ page }) => {
    await page.keyboard.press("?");
    await page.keyboard.press("Enter");
    await page.keyboard.press("t");
    await page.keyboard.press("m");
    await page.keyboard.press("Escape");
    await page.keyboard.press("d");
    await page.keyboard.press("d");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await expectNotEditing(page);
  });

  test("a mouse click on a note in a narrow desktop window only selects", async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 800 });
    await expect(page.getByTestId("list-pane")).toBeVisible();
    await page.getByTestId("note-item").first().click();
    await expectNotEditing(page);
  });
});

test.describe("The routes that do open the editor", () => {
  test("e and i", async ({ page }) => {
    await page.keyboard.press("e");
    await expect(app(page)).toHaveAttribute("data-state", "editing");
    await page.keyboard.press("Escape");
    await page.keyboard.press("i");
    await expect(app(page)).toHaveAttribute("data-state", "editing");
  });

  test("clicking another note while already editing keeps editing, on that note (#169)", async ({ page }) => {
    await page.keyboard.press("e");
    await page.getByTestId("note-item").nth(1).click();
    await expect(app(page)).toHaveAttribute("data-state", "editing");
  });
});

test.describe("On a phone", () => {
  test.use({ hasTouch: true });

  test("a touch tap on a note opens it in the editor", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId("list-pane")).toBeVisible();
    await page.getByTestId("note-item").first().tap();
    await expect(app(page)).toHaveAttribute("data-state", "editing");
  });
});
