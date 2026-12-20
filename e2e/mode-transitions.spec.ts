import { test, expect, type Page } from "@playwright/test";

/*
 * The spec's State Transitions diagram, walked in the real app. src/lib/keymap.test.ts proves
 * the pure state machine exhaustively; this proves App.tsx follows it: after every
 * transition the app is in the expected mode and keyboard focus is on the element that mode
 * owns (editor while editing, search box in search and substitution, the app in idle).
 */

test.beforeEach(async ({ page }) => {
  await page.goto("/test");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");
  await page.getByTestId("app").focus();
});

const editor = (page: Page) => page.getByTestId("content-pane").getByRole("textbox");
const search = (page: Page) => page.getByTestId("top-pane").getByRole("searchbox");

async function expectMode(page: Page, mode: "idle" | "editing" | "search" | "substitute") {
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", mode);
  if (mode === "editing") await expect(editor(page)).toBeFocused();
  else if (mode === "idle") await expect(page.getByTestId("app")).toBeFocused();
  else await expect(search(page)).toBeFocused();
}

test("IS → c → ES → Esc → IS", async ({ page }) => {
  await page.keyboard.press("c");
  await expectMode(page, "editing");
  await page.keyboard.press("Escape");
  await expectMode(page, "idle");
});

test("IS → Shift+C → ES → Cmd+Enter → IS", async ({ page }) => {
  await page.keyboard.press("Shift+C");
  await expectMode(page, "editing");
  await page.keyboard.type("x");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expectMode(page, "idle");
});

test("IS → e → ES → Ctrl+Enter → IS", async ({ page }) => {
  await page.keyboard.press("e");
  await expectMode(page, "editing");
  await page.keyboard.press("Control+Enter");
  await expectMode(page, "idle");
});

test("IS → i → ES (Vim insert alias)", async ({ page }) => {
  await page.keyboard.press("i");
  await expectMode(page, "editing");
});

test("IS → Enter stays IS (#155)", async ({ page }) => {
  await page.keyboard.press("Enter");
  await expectMode(page, "idle");
});

test("IS → / → SS → Enter → IS", async ({ page }) => {
  await page.keyboard.press("/");
  await expectMode(page, "search");
  await page.keyboard.type("note");
  await page.keyboard.press("Enter");
  await expectMode(page, "idle");
});

test("IS → / → SS → Esc → IS", async ({ page }) => {
  await page.keyboard.press("/");
  await expectMode(page, "search");
  await page.keyboard.press("Escape");
  await expectMode(page, "idle");
});

test("SS → Shift+Backspace → SS-sub → Esc → SS → Esc → IS", async ({ page }) => {
  await page.keyboard.press("/");
  await page.keyboard.type("#intro");
  await expect(page.getByTestId("tag-dropdown")).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Shift+Backspace");
  await expectMode(page, "substitute");
  await page.keyboard.press("Escape");
  await expectMode(page, "search");
  await page.keyboard.press("Escape"); // dismiss the tag dropdown
  await page.keyboard.press("Escape");
  await expectMode(page, "idle");
});

test("a key typed in the editor or search box is text, never a shortcut", async ({ page }) => {
  await page.keyboard.press("e");
  await expectMode(page, "editing");
  await page.keyboard.type("jk/cp?");
  await expectMode(page, "editing");
  await page.keyboard.press("Escape");
  await page.keyboard.press("/");
  await page.keyboard.type("jkcpe");
  await expectMode(page, "search");
  await expect(search(page)).toHaveValue("jkcpe");
});

test("a chord armed in idle does not survive a trip through another mode", async ({ page }) => {
  // `d` arms delete; `/` is swallowed as the chord's cancel, so we stay in idle with no dialog.
  await page.keyboard.press("d");
  await page.keyboard.press("/");
  await expectMode(page, "idle");
  await page.keyboard.press("d");
  await expect(page.getByTestId("delete-confirm-overlay")).toHaveCount(0);
});
