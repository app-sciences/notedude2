import { test, expect, type Page } from "@playwright/test";
import { clearEmulatorData } from "./emulator-setup";

// #346: attachments are read with getBlob as the signed-in user, so storage.rules decide every
// read, and shown from blob: URLs, so no shareable download link to a file ever exists. This
// runs against the Auth, Firestore and Storage emulators, with the repo's storage.rules.

const AUTH_EMULATOR = "http://127.0.0.1:9099";
const PASSWORD = "password123";
const OWNER = "owner@notedude.test";
const OTHER = "other@notedude.test";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAEklEQVR4nGNgGAWjYBSMAggAAAQQAAFVN1rQAAAAAElFTkSuQmCC",
  "base64",
).toString("base64");
const PDF = Buffer.from("%PDF-1.4").toString("base64");

// The auth emulator's bulk delete can race a following signUp; EMAIL_EXISTS is then fine (#103).
async function createUser(email: string, retries = 10) {
  for (let attempt = 0; attempt < retries; attempt++) {
    const res = await fetch(
      `${AUTH_EMULATOR}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
      },
    );
    if (res.ok) return;
    const body = await res.json().catch(() => null);
    if (body?.error?.message === "EMAIL_EXISTS") return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Failed to create ${email}`);
}

async function signIn(page: Page, email: string) {
  await page.evaluate(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ([e, p]) => (window as any).__testSignIn(e, p),
    [email, PASSWORD] as [string, string],
  );
}

async function loadAndSignIn(page: Page, baseURL: string, email: string) {
  await page.goto(baseURL);
  await signIn(page, email);
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle", { timeout: 10000 });
  await page.getByTestId("app").focus();
}

const editor = (page: Page) => page.getByTestId("content-pane").getByRole("textbox");
const pane = (page: Page) => page.getByTestId("content-pane");

async function startNote(page: Page, text: string) {
  await expect(async () => {
    if ((await page.getByTestId("app").getAttribute("data-state")) !== "editing") {
      await page.keyboard.press("c");
    }
    await expect(page.getByTestId("app")).toHaveAttribute("data-state", "editing", { timeout: 1000 });
  }).toPass();
  await editor(page).fill(text);
  await editor(page).press("End");
}

async function pasteFile(page: Page, file: { name: string; type: string; base64: string }) {
  await editor(page).evaluate((ta, f) => {
    const dt = new DataTransfer();
    const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
    dt.items.add(new File([bytes], f.name, { type: f.type }));
    ta.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, file);
}

test.beforeEach(async () => {
  await clearEmulatorData();
  await createUser(OWNER);
  await createUser(OTHER);
});

test("the owner's attachments are drawn and opened from blob: URLs read through the rules", async ({ page, baseURL }) => {
  await loadAndSignIn(page, baseURL!, OWNER);
  await startNote(page, "Report");
  await pasteFile(page, { name: "shot.png", type: "image/png", base64: PNG });
  await expect(editor(page)).toHaveValue(/shot\.png\]\(attach:/, { timeout: 10000 });
  await pasteFile(page, { name: "plan.pdf", type: "application/pdf", base64: PDF });
  await expect(editor(page)).toHaveValue(/plan\.pdf\]\(attach:/, { timeout: 10000 });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");

  await expect(pane(page).locator("img")).toHaveAttribute("src", /^blob:/, { timeout: 10000 });
  await expect(pane(page).getByTestId("attachment-chip")).toContainText("plan.pdf");
  // Opens the picture, not the PDF: headless Chromium has no PDF viewer, so a PDF tab downloads.
  const popup = page.waitForEvent("popup");
  await pane(page).locator("img").click();
  const tab = await popup;
  await tab.waitForURL(/^blob:/);
});

test("another account is refused the owner's file at its exact path", async ({ page, baseURL }) => {
  await loadAndSignIn(page, baseURL!, OWNER);
  await startNote(page, "Private");
  await pasteFile(page, { name: "plan.pdf", type: "application/pdf", base64: PDF });
  await expect(editor(page)).toHaveValue(/plan\.pdf\]\(attach:/, { timeout: 10000 });
  const id = /attach:([A-Za-z0-9]+)\)/.exec(await editor(page).inputValue())![1];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ownerUid = await page.evaluate(() => (window as any).__testUid() as string);
  const path = `users/${ownerUid}/attachments/${id}`;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const read = () => page.evaluate((p) => (window as any).__testReadStorage(p), path);
  expect(await read()).toEqual({ ok: true, type: "application/pdf", size: 8 });

  await signIn(page, OTHER);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await expect.poll(() => page.evaluate(() => (window as any).__testUid())).not.toBe(ownerUid);
  expect(await read()).toEqual({ ok: false, code: "storage/unauthorized" });
});
