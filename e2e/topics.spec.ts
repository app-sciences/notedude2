import { test, expect, type Page } from "@playwright/test";
import { clearEmulatorData } from "./emulator-setup";

/*
 * Topics mode end to end (#345; spec: Topics mode), against the emulators with the
 * NEXT_PUBLIC_TOPICS build flag on (playwright.config.ts sets it for the emulator build only).
 *
 * The worker that writes topic pages runs in notedude_mcp, not here, so each test writes the
 * worker's documents straight into the Firestore emulator with the `owner` token, which
 * bypasses the rules exactly as the Admin SDK does in production.
 */

const AUTH_EMULATOR = "http://127.0.0.1:9099";
const FIRESTORE = "http://127.0.0.1:8080/v1/projects/notedude2/databases/(default)/documents";
const EMAIL = "topics@notedude.test";
const PASSWORD = "password123";

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function toValue(v: Json): Record<string, unknown> {
  if (v === null) return { nullValue: null };
  if (typeof v === "string") return { stringValue: v };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  return { mapValue: { fields: toFields(v) } };
}

function toFields(o: { [key: string]: Json }): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, toValue(v)]));
}

function fromValue(v: Record<string, unknown>): Json {
  if ("stringValue" in v) return v.stringValue as string;
  if ("booleanValue" in v) return v.booleanValue as boolean;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue as number;
  if ("nullValue" in v) return null;
  if ("arrayValue" in v) return ((v.arrayValue as { values?: Record<string, unknown>[] }).values ?? []).map(fromValue);
  if ("mapValue" in v) {
    const fields = (v.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields ?? {};
    return Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, fromValue(x)]));
  }
  return null;
}

const OWNER = { Authorization: "Bearer owner", "Content-Type": "application/json" };

async function put(path: string, data: { [key: string]: Json }) {
  const res = await fetch(`${FIRESTORE}/${path}`, { method: "PATCH", headers: OWNER, body: JSON.stringify({ fields: toFields(data) }) });
  if (!res.ok) throw new Error(`write ${path}: ${res.status} ${await res.text()}`);
}

async function remove(path: string) {
  const res = await fetch(`${FIRESTORE}/${path}`, { method: "DELETE", headers: OWNER });
  if (!res.ok) throw new Error(`delete ${path}: ${res.status}`);
}

async function read(path: string): Promise<{ [key: string]: Json } | null> {
  const res = await fetch(`${FIRESTORE}/${path}`, { headers: OWNER });
  if (res.status === 404) return null;
  const body = (await res.json()) as { fields?: Record<string, Record<string, unknown>> };
  return Object.fromEntries(Object.entries(body.fields ?? {}).map(([k, v]) => [k, fromValue(v)]));
}

/** Creates the test account (tolerating the emulator's delete race, see firebase-roundtrip) and returns its uid. */
async function createUser(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt++) {
    await fetch(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }),
    });
    const res = await fetch(`${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }),
    });
    if (res.ok) return ((await res.json()) as { localId: string }).localId;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("could not create the Topics test user");
}

async function signIn(page: Page) {
  await page.goto("/");
  await page.evaluate(
    async ([email, password]: [string, string]) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (window as any).__testSignIn(email, password);
    },
    [EMAIL, PASSWORD] as [string, string],
  );
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle", { timeout: 10_000 });
  await page.getByTestId("app").focus();
}

// --- Fixtures ---------------------------------------------------------------------------

const GARDEN = "# Garden plan\nThe fence needs cedar boards and stain before spring.\nCall Sam on Friday about the posts.\n#backyard";
const BUDGET = "# Budget\nGroceries are fine this month.\nThe fence will cost about $800 in wood and nails.";

function span(content: string, text: string) {
  const start = content.indexOf(text);
  if (start < 0) throw new Error(`fixture text not found: ${text}`);
  return { start, end: start + text.length };
}

function anchorFor(content: string, text: string) {
  const { start, end } = span(content, text);
  return {
    start, end, textHash: "",
    head: text.slice(0, 32), tail: text.slice(-32),
    prefix: content.slice(Math.max(0, start - 32), start), suffix: content.slice(end, end + 32),
  };
}

const P_CEDAR = "The fence needs cedar boards and stain before spring.";
const P_SAM = "Call Sam on Friday about the posts.";
const P_COST = "The fence will cost about $800 in wood and nails.";

async function seedNotes(uid: string) {
  await put(`users/${uid}/notes/garden`, { content: GARDEN, pinned: false, tagPinned: false, createdAt: 1_000, updatedAt: 3_000 });
  await put(`users/${uid}/notes/budget`, { content: BUDGET, pinned: false, tagPinned: false, createdAt: 1_000, updatedAt: 2_000 });
  const passages: Array<[string, string, string, string]> = [
    ["p-cedar", "garden", GARDEN, P_CEDAR],
    ["p-sam", "garden", GARDEN, P_SAM],
    ["p-cost", "budget", BUDGET, P_COST],
  ];
  for (const [id, noteId, content, text] of passages) {
    const { start, end } = span(content, text);
    await put(`users/${uid}/passages/${id}`, { noteId, start, end, anchor: anchorFor(content, text), textHash: "" });
  }
}

function fenceTopic(over: { [key: string]: Json } = {}): { [key: string]: Json } {
  return {
    title: "Backyard fence",
    titleBy: "ai",
    description: "",
    status: "active",
    page: {
      summary: [{ text: "Rebuilding the **fence** this spring.", kind: "text", sources: ["p-cedar"] }],
      sections: [
        { heading: "Plans", lines: [
          { text: "Cedar boards and stain", kind: "bullet", sources: ["p-cedar"] },
          { text: "Call Sam about the posts", kind: "todo", sources: ["p-sam"] },
        ] },
        { heading: "Costs", lines: [{ text: "About $800", kind: "bullet", sources: ["p-cost", "p-cedar"] }] },
      ],
    },
    passageRefs: [
      { id: "p-cedar", noteId: "garden", ...span(GARDEN, P_CEDAR) },
      { id: "p-sam", noteId: "garden", ...span(GARDEN, P_SAM) },
      { id: "p-cost", noteId: "budget", ...span(BUDGET, P_COST) },
    ],
    sourceNoteIds: ["garden", "budget"],
    stale: false,
    compiledAt: 5_000,
    activatedAt: 4_000,
    createdAt: 4_000,
    updatedAt: 5_000,
    ...over,
  };
}

function groceriesTopic(over: { [key: string]: Json } = {}): { [key: string]: Json } {
  return {
    title: "Groceries",
    titleBy: "ai",
    description: "",
    status: "active",
    page: { summary: [{ text: "Spending is on track.", kind: "text", sources: ["p-groc"] }], sections: [] },
    passageRefs: [{ id: "p-groc", noteId: "budget", ...span(BUDGET, "Groceries are fine this month.") }],
    sourceNoteIds: ["budget"],
    stale: false,
    compiledAt: 3_000,
    activatedAt: 3_000,
    createdAt: 3_000,
    updatedAt: 3_000,
    ...over,
  };
}

async function seedTopics(uid: string) {
  await put(`users/${uid}/topicsMeta/settings`, { enabled: true, enabledAt: 1_000 });
  await put(`users/${uid}/topics/fence`, fenceTopic());
  await put(`users/${uid}/topics/groceries`, groceriesTopic());
  await put(`users/${uid}/topics/forming`, { ...groceriesTopic({ title: "Not shown yet", status: "forming", updatedAt: 9_000 }) });
}

const app = (page: Page) => page.getByTestId("app");
const rows = (page: Page) => page.getByTestId("topic-list").getByTestId("topic-item");
const modeLine = (page: Page) => page.getByTestId("mode-line");

let uid = "";

test.beforeEach(async () => {
  await clearEmulatorData();
  uid = await createUser();
  await seedNotes(uid);
});

test.describe("Topics mode (#345)", () => {
  test("Shift+T shows the Topics list, which explains Topics while it is off; Shift+O turns it on", async ({ page }) => {
    await signIn(page);
    await expect(app(page)).toHaveAttribute("data-list-mode", "notes");
    await page.keyboard.press("Shift+T");
    await expect(app(page)).toHaveAttribute("data-list-mode", "topics");
    await expect(page.getByTestId("topics-off")).toBeVisible();
    await expect(page.getByTestId("topics-off")).toContainText("Shift+O");
    await expect(rows(page)).toHaveCount(0);

    await page.keyboard.press("Shift+O");
    await expect(page.getByTestId("topics-off")).toHaveCount(0);
    await expect(page.getByTestId("topics-empty")).toBeVisible();
    await expect.poll(async () => (await read(`users/${uid}/topicsMeta/settings`))?.enabled).toBe(true);
    const settings = await read(`users/${uid}/topicsMeta/settings`);
    expect(typeof settings?.enabledAt).toBe("number");

    await page.keyboard.press("Shift+N");
    await expect(app(page)).toHaveAttribute("data-list-mode", "notes");
    await expect(page.getByTestId("list-pane").getByTestId("note-item")).toHaveCount(2);
  });

  test("the list shows active topics, most recently updated first, and the page shows the selected one", async ({ page }) => {
    await seedTopics(uid);
    await signIn(page);
    await page.keyboard.press("Shift+T");
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(0)).toHaveAttribute("data-topic-id", "fence");
    await expect(rows(page).nth(1)).toHaveAttribute("data-topic-id", "groceries");
    await expect(rows(page).nth(0)).toHaveAttribute("data-selected", "true");
    await expect(rows(page).nth(0).getByTestId("topic-item-meta")).toContainText("2 notes");

    const pageView = page.getByTestId("topic-page");
    await expect(pageView.getByTestId("topic-page-title")).toHaveText("Backyard fence");
    await expect(pageView.getByTestId("topic-section-heading")).toHaveText(["Plans", "Costs"]);
    await expect(pageView.getByTestId("topic-source")).toHaveText(["Garden plan", "Garden plan", "Garden plan", "Budget", "Garden plan"]);

    await page.keyboard.press("j");
    await expect(rows(page).nth(1)).toHaveAttribute("data-selected", "true");
    await expect(pageView.getByTestId("topic-page-title")).toHaveText("Groceries");
    await page.keyboard.press("1");
    await expect(pageView.getByTestId("topic-page-title")).toHaveText("Backyard fence");
  });

  test("Shift+J / Shift+K move the source cursor, and o opens the source note with the passage highlighted", async ({ page }) => {
    await seedTopics(uid);
    await signIn(page);
    await page.keyboard.press("Shift+T");
    const chips = page.getByTestId("topic-page").getByTestId("topic-source");
    await expect(chips.nth(0)).toHaveAttribute("data-cursor", "true");
    await page.keyboard.press("Shift+J");
    await page.keyboard.press("Shift+J");
    await page.keyboard.press("Shift+J");
    await expect(chips.nth(3)).toHaveAttribute("data-cursor", "true");
    await page.keyboard.press("Shift+K");
    await page.keyboard.press("Shift+J");
    await expect(chips.nth(3)).toHaveAttribute("data-cursor", "true");
    await expect(chips.nth(2)).toHaveAttribute("data-cursor", "false");

    await page.keyboard.press("o");
    await expect(app(page)).toHaveAttribute("data-list-mode", "notes");
    await expect(page.getByTestId("list-pane").locator("[data-selected='true']")).toHaveAttribute("data-note-id", "budget");
    const highlight = page.getByTestId("content-pane").getByTestId("passage-highlight");
    await expect(highlight).toHaveCount(1);
    await expect(highlight).toContainText("$800");

    // Coming back to Topics lands on the same topic and source.
    await page.keyboard.press("Shift+T");
    await expect(rows(page).nth(0)).toHaveAttribute("data-selected", "true");
    await expect(chips.nth(3)).toHaveAttribute("data-cursor", "true");
    // The highlight belonged to that visit; it is gone when the list switches.
    await page.keyboard.press("Shift+N");
    await expect(page.getByTestId("passage-highlight")).toHaveCount(0);
  });

  test("clicking a source chip jumps the same way, and the raw Markdown view marks the exact passage", async ({ page }) => {
    await seedTopics(uid);
    await signIn(page);
    await page.keyboard.press("Shift+T");
    await page.getByTestId("topic-page").getByTestId("topic-source").nth(2).click();
    await expect(app(page)).toHaveAttribute("data-list-mode", "notes");
    await expect(page.getByTestId("list-pane").locator("[data-selected='true']")).toHaveAttribute("data-note-id", "garden");
    await page.getByTestId("app").focus();
    await page.keyboard.press("m");
    await expect(page.getByTestId("content-pane").getByTestId("passage-highlight")).toHaveText(P_SAM);
  });

  test("a passage that changed since the last rebuild opens its note without a highlight, and says so", async ({ page }) => {
    await seedTopics(uid);
    await put(`users/${uid}/notes/budget`, {
      content: "# Budget\nEverything about money was rewritten.", pinned: false, tagPinned: false, createdAt: 1_000, updatedAt: 6_000,
    });
    await signIn(page);
    await page.keyboard.press("Shift+T");
    await expect(rows(page).nth(0)).toHaveAttribute("data-topic-id", "fence");
    for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+J");
    await page.keyboard.press("o");
    await expect(page.getByTestId("list-pane").locator("[data-selected='true']")).toHaveAttribute("data-note-id", "budget");
    await expect(modeLine(page)).toContainText("This passage changed since the last rebuild.");
    await expect(page.getByTestId("passage-highlight")).toHaveCount(0);
  });

  test("a jump clears a filter that would hide the source note", async ({ page }) => {
    await seedTopics(uid);
    await signIn(page);
    // Narrow the Notes list to the garden note first; the filter carries into Topics.
    await page.keyboard.press("/");
    await page.keyboard.type("cedar");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("list-pane").getByTestId("note-item")).toHaveCount(1);
    await page.keyboard.press("Shift+T");
    await expect(rows(page)).toHaveCount(1);
    for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+J");
    await page.keyboard.press("o");
    await expect(page.getByTestId("list-pane").locator("[data-selected='true']")).toHaveAttribute("data-note-id", "budget");
  });

  test("queued notes mark their topics updating and the mode line counts them, until the queue empties", async ({ page }) => {
    await seedTopics(uid);
    await put(`users/${uid}/topicsQueue/garden`, { changedAt: 7_000 });
    await signIn(page);
    await page.keyboard.press("Shift+T");
    await expect(rows(page).nth(0).getByTestId("topic-updating")).toBeVisible();
    await expect(rows(page).nth(1).getByTestId("topic-updating")).toHaveCount(0);
    await expect(modeLine(page)).toContainText("updating 1 topic");

    await put(`users/${uid}/topicsQueue/budget`, { changedAt: 7_100 });
    await expect(modeLine(page)).toContainText("updating 2 topics");

    await remove(`users/${uid}/topicsQueue/garden`);
    await remove(`users/${uid}/topicsQueue/budget`);
    await expect(page.getByTestId("topic-updating")).toHaveCount(0);
    await expect(modeLine(page)).not.toContainText("updating");
  });

  test("a stale topic or a paused build marks rows out of date", async ({ page }) => {
    await seedTopics(uid);
    await put(`users/${uid}/topics/groceries`, groceriesTopic({ stale: true }));
    await signIn(page);
    await page.keyboard.press("Shift+T");
    await expect(rows(page).nth(1).getByTestId("topic-out-of-date")).toBeVisible();
    await expect(rows(page).nth(0).getByTestId("topic-out-of-date")).toHaveCount(0);
    await put(`users/${uid}/topicsMeta/state`, { buildStatus: "paused", lastBuiltAt: 6_000 });
    await expect(rows(page).nth(0).getByTestId("topic-out-of-date")).toBeVisible();
  });

  test("rows keep their places while the list shows; the order is worked out again on the next visit", async ({ page }) => {
    await seedTopics(uid);
    await signIn(page);
    await page.keyboard.press("Shift+T");
    await expect(rows(page)).toHaveCount(2);
    // A rebuild bumps groceries above fence, and a new topic appears.
    await put(`users/${uid}/topics/groceries`, groceriesTopic({ updatedAt: 9_000, compiledAt: 9_000 }));
    await put(`users/${uid}/topics/sam`, groceriesTopic({ title: "Sam", updatedAt: 8_000, activatedAt: 8_000 }));
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).nth(0)).toHaveAttribute("data-topic-id", "fence");
    await expect(rows(page).nth(1)).toHaveAttribute("data-topic-id", "groceries");
    await expect(rows(page).nth(2)).toHaveAttribute("data-topic-id", "sam");

    await page.keyboard.press("Shift+N");
    await page.keyboard.press("Shift+T");
    await expect(rows(page).nth(0)).toHaveAttribute("data-topic-id", "groceries");
    await expect(rows(page).nth(1)).toHaveAttribute("data-topic-id", "sam");
    await expect(rows(page).nth(2)).toHaveAttribute("data-topic-id", "fence");
  });

  test("a topic that became active since the last visit is marked new", async ({ page }) => {
    await seedTopics(uid);
    await signIn(page);
    await page.keyboard.press("Shift+T");
    await expect(page.getByTestId("topic-new")).toHaveCount(0);
    await page.keyboard.press("Shift+N");
    await put(`users/${uid}/topics/sam`, groceriesTopic({ title: "Sam", activatedAt: Date.now() + 60_000, updatedAt: 1 }));
    await page.keyboard.press("Shift+T");
    await expect(rows(page).getByTestId("topic-new")).toHaveCount(1);
    await expect(page.locator("[data-topic-id='sam']").getByTestId("topic-new")).toBeVisible();
  });

  test("search filters topics by page and source text, and names the source notes that matched", async ({ page }) => {
    await seedTopics(uid);
    await signIn(page);
    await page.keyboard.press("Shift+T");
    await page.keyboard.press("/");
    await page.keyboard.type("nails");
    await page.keyboard.press("Enter");
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).nth(0)).toHaveAttribute("data-topic-id", "fence");
    await expect(rows(page).nth(0).getByTestId("topic-matched")).toHaveText("matched in: Budget");
    // Esc Esc clears it, as in Notes.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(rows(page)).toHaveCount(2);
  });

  test("note-only keys do nothing in the Topics list, and c switches to Notes to compose", async ({ page }) => {
    await seedTopics(uid);
    await signIn(page);
    await page.keyboard.press("Shift+T");
    for (const key of ["e", "i", "p", "Shift+Y", "z", "m"]) {
      await page.keyboard.press(key);
      await expect(app(page)).toHaveAttribute("data-state", "idle");
      await expect(app(page)).toHaveAttribute("data-list-mode", "topics");
    }
    await page.keyboard.press("d");
    await page.keyboard.press("d");
    await expect(page.getByTestId("delete-confirm-overlay")).toHaveCount(0);
    expect((await read(`users/${uid}/notes/garden`))?.content).toBe(GARDEN);

    await page.keyboard.press("c");
    await expect(app(page)).toHaveAttribute("data-list-mode", "notes");
    await expect(app(page)).toHaveAttribute("data-state", "editing");
  });

  test("Shift+O asks before turning Topics off: Esc keeps it on, Enter turns it off", async ({ page }) => {
    await seedTopics(uid);
    await signIn(page);
    await page.keyboard.press("Shift+T");
    await expect(rows(page)).toHaveCount(2);
    await page.keyboard.press("Shift+O");
    await expect(page.getByTestId("topics-off-confirm")).toBeVisible();
    await expect(page.getByTestId("topics-off-confirm")).toContainText("Your notes are not touched");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("topics-off-confirm")).toHaveCount(0);
    expect((await read(`users/${uid}/topicsMeta/settings`))?.enabled).toBe(true);

    await page.keyboard.press("Shift+O");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("topics-off-confirm")).toHaveCount(0);
    await expect.poll(async () => (await read(`users/${uid}/topicsMeta/settings`))?.enabled).toBe(false);
    await expect(page.getByTestId("topics-off")).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
  });

  test("the help overlay lists the Topics keys in a Topics build", async ({ page }) => {
    await signIn(page);
    await page.keyboard.press("?");
    const help = page.getByTestId("help-overlay");
    await expect(help).toContainText("Shift+T");
    await expect(help).toContainText("show the Topics list");
  });
});
