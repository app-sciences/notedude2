import { test, expect, type Page, type BrowserContext } from "@playwright/test";

// Two demo tabs share one localStorage array (#216). Each tab used to write its whole array
// on every change, so a stale tab saving note B put back its old copy of note A, and two tabs
// saving the same note silently kept only the last one. Both tabs here are fully in demo
// before either edits — a tab still on the sign-in screen holds no stale state.

const KEY = "notedude_demo_notes";

const seed = [
  { id: "qa-a", content: "QA tab A\nA base", pinned: false, tagPinned: false, createdAt: 10, updatedAt: 10 },
  { id: "qa-b", content: "QA tab B\nB base", pinned: false, tagPinned: false, createdAt: 11, updatedAt: 11 },
];

const app = (page: Page) => page.getByTestId("app");
const editor = (page: Page) => page.getByTestId("content-pane").getByRole("textbox");

async function enterDemo(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("login-screen")).toBeVisible();
  await page.keyboard.press("d");
  await expect(app(page)).toHaveAttribute("data-state", "idle");
  await app(page).focus();
}

async function twoDemoTabs(context: BrowserContext) {
  const one = await context.newPage();
  await one.goto("/");
  await one.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(seed)]);
  await enterDemo(one);
  const two = await context.newPage();
  await enterDemo(two);
  for (const p of [one, two]) await expect(p.getByTestId("list-pane")).toContainText("QA tab B");
  return [one, two] as const;
}

/** Select the note titled `title`, append `text` in the editor and save with Escape. */
async function append(page: Page, title: string, text: string) {
  await page.bringToFront();
  await page.getByTestId("list-pane").getByTestId("note-item").filter({ hasText: title }).click();
  await app(page).focus();
  await page.keyboard.press("e");
  await expect(app(page)).toHaveAttribute("data-state", "editing");
  await editor(page).press("ControlOrMeta+End");
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
  await expect(app(page)).toHaveAttribute("data-state", "idle");
}

const stored = (page: Page) =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "[]") as { id: string; content: string }[], KEY);

/**
 * Another tab saving note A once per entry of `contents`, as this tab sees it: the shared array
 * changes and a `storage` event fires. All in one task, so this tab draws nothing in between —
 * the way saves from a fast typist arrive while this tab is busy. With `watchWrites`, every
 * write this tab makes to the array from then on is recorded in `window.demoWrites`.
 */
async function savesFromAnotherTab(page: Page, contents: string[], { watchWrites = false } = {}) {
  await page.evaluate(([k, list, watch]) => {
    const notes = JSON.parse(localStorage.getItem(k) ?? "[]") as { id: string; updatedAt: number }[];
    let t = Date.now();
    for (const content of list) {
      t += 1;
      const next = notes.map((n) => (n.id === "qa-a" ? { ...n, content, updatedAt: t, isNew: false } : n));
      localStorage.setItem(k, JSON.stringify(next));
      window.dispatchEvent(new StorageEvent("storage", { key: k }));
    }
    if (!watch) return;
    const w = window as unknown as { demoWrites: string[] };
    w.demoWrites = [];
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === k) w.demoWrites.push(value);
      return setItem.call(this, key, value);
    };
  }, [KEY, contents, watchWrites] as const);
}

async function oneDemoTab(page: Page) {
  await page.goto("/");
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(seed)]);
  await enterDemo(page);
  await expect(page.getByTestId("list-pane")).toContainText("QA tab B");
}

test("a stale tab saving one note keeps another tab's saved edit to a different note", async ({ context }) => {
  const [one, two] = await twoDemoTabs(context);
  await append(one, "QA tab A", " A update");
  await append(two, "QA tab B", " B update");

  const notes = await stored(one);
  expect(notes.find((n) => n.id === "qa-a")?.content).toBe("QA tab A\nA base A update");
  expect(notes.find((n) => n.id === "qa-b")?.content).toBe("QA tab B\nB base B update");

  const fresh = await context.newPage();
  await enterDemo(fresh);
  await expect(fresh.getByTestId("list-pane")).toContainText("A update");
  await expect(fresh.getByTestId("list-pane")).toContainText("B update");
});

test("an edit saved in one tab shows up in the other without a reload", async ({ context }) => {
  const [one, two] = await twoDemoTabs(context);
  await append(one, "QA tab A", " A update");
  await two.getByTestId("list-pane").getByTestId("note-item").filter({ hasText: "QA tab A" }).click();
  await expect(two.getByTestId("content-pane")).toContainText("A base A update");
});

test("a note created in one tab is not removed by the other tab's next save", async ({ context }) => {
  const [one, two] = await twoDemoTabs(context);
  await one.bringToFront();
  await one.keyboard.press("c");
  await expect(app(one)).toHaveAttribute("data-state", "editing");
  await one.keyboard.type("Made in tab one");
  await one.keyboard.press("Escape");
  await append(two, "QA tab B", " B update");
  expect((await stored(one)).map((n) => n.content)).toContain("Made in tab one");
});

test("saving the same note in both tabs keeps both versions", async ({ context }) => {
  const [one, two] = await twoDemoTabs(context);
  // Open the note in tab two first, so it is stale when tab one saves under it.
  await two.bringToFront();
  await two.getByTestId("list-pane").getByTestId("note-item").filter({ hasText: "QA tab A" }).click();
  await app(two).focus();
  await two.keyboard.press("e");
  await expect(app(two)).toHaveAttribute("data-state", "editing");

  await append(one, "QA tab A", " FIRST_TAB");

  await two.bringToFront();
  await editor(two).press("ControlOrMeta+End");
  await two.keyboard.type(" SECOND_TAB");
  await two.keyboard.press("Escape");
  await expect(app(two)).toHaveAttribute("data-state", "idle");

  const contents = (await stored(two)).map((n) => n.content);
  expect(contents).toContain("QA tab A\nA base SECOND_TAB");
  expect(contents).toContain("QA tab A\nA base FIRST_TAB");
  await expect(two.getByTestId("mode-line")).toContainText("another tab");
});

// #349: the last keystroke of an edit was sometimes undone. The tab that was only watching
// wrote back what it had just taken in, from a view that could already be one save behind,
// and two saves arriving before it redrew were mistaken for a conflict.

test("another tab's saves arriving back to back are taken in, never kept as a conflict", async ({ page }) => {
  await oneDemoTab(page);
  await savesFromAnotherTab(page, ["QA tab A\nA base A u", "QA tab A\nA base A up"]);

  const items = page.getByTestId("list-pane").getByTestId("note-item");
  await expect(page.getByTestId("list-pane")).toContainText("A base A up");
  await expect(items.filter({ hasText: "QA tab A" })).toHaveCount(1);
  await expect(items.filter({ hasText: "A base A up" })).toHaveCount(1);
  await expect.poll(async () => (await stored(page)).map((n) => n.content).sort())
    .toEqual(["QA tab A\nA base A up", "QA tab B\nB base"]);
});

test("a tab that only took in another tab's save writes nothing back", async ({ page }) => {
  await oneDemoTab(page);
  await savesFromAnotherTab(page, ["QA tab A\nA base A update"], { watchWrites: true });
  await expect(page.getByTestId("list-pane")).toContainText("A base A update");

  // Any key that redraws the app first runs every effect still pending from taking the save in.
  const selected = page.locator("[data-testid='note-item'][data-selected='true']");
  const before = await selected.getAttribute("data-note-id");
  await page.keyboard.press(before === "qa-a" ? "j" : "k");
  await expect(selected).not.toHaveAttribute("data-note-id", before ?? "");

  expect(await page.evaluate(() => (window as unknown as { demoWrites: string[] }).demoWrites)).toEqual([]);
});
