import { test, expect, type Page } from "@playwright/test";

// On Windows and Linux, Alt+← / Alt+→ walk note history like ⌘[ / ⌘] on a Mac (#328). Like
// them, they always land on the note out of edit mode (#327). On a Mac, Alt+← / Alt+→ move by
// word, so they are not bound there.

test.skip(process.platform === "darwin", "Alt+← / Alt+→ are Windows and Linux keys");

test.beforeEach(async ({ page }) => {
  await page.goto("/test");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");
  await page.getByTestId("app").focus();
});

const selected = (page: Page) => page.getByTestId("list-pane").locator('[data-selected="true"]');
const firstLine = async (page: Page) => (await selected(page).innerText()).split("\n")[0];

test("Alt+← goes back to the previously selected note and Alt+→ forward again", async ({ page }) => {
  const start = await firstLine(page);
  await page.keyboard.press("j");
  const next = await firstLine(page);
  expect(next).not.toBe(start);

  await page.keyboard.press("Alt+ArrowLeft");
  await expect(selected(page)).toContainText(start);
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");

  await page.keyboard.press("Alt+ArrowRight");
  await expect(selected(page)).toContainText(next);
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");
});

test("Alt+← from the editor saves and lands on the previous note out of edit mode", async ({ page }) => {
  const start = await firstLine(page);
  await page.keyboard.press("j");
  await page.keyboard.press("e");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "editing");

  await page.keyboard.press("Alt+ArrowLeft");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");
  await expect(selected(page)).toContainText(start);
});

test("the help overlay lists Alt+← / Alt+→", async ({ page }) => {
  await page.keyboard.press("?");
  await expect(page.getByTestId("help-overlay-panel")).toContainText("Alt+← / Alt+→");
});
