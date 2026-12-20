import { test, expect } from "@playwright/test";

// Analytics with a measurement ID (#324, spec: Analytics → Testing). Runs only with
// ANALYTICS_ON=true, against an export built with NEXT_PUBLIC_GA_MEASUREMENT_ID=G-E2ETEST1.
// gtag.js is stubbed, so nothing reaches Google; what the page would send is read from the
// stub's requests and from window.dataLayer.

const ID = "G-E2ETEST1";
const SECRET = "zebra-secret-content";
const TAG = "#privatetag";
const GOOGLE = /googletagmanager\.com|google-analytics\.com|analytics\.google\.com|doubleclick\.net/;

test.beforeEach(async ({ page }) => {
  await page.route(GOOGLE, (route) => {
    const url = route.request().url();
    if (url.includes("/gtag/js")) return route.fulfill({ contentType: "application/javascript", body: "window.__gtagRuns = (window.__gtagRuns || 0) + 1;" });
    return route.fulfill({ status: 204, body: "" });
  });
});

test("gtag.js loads once, with the build's measurement ID", async ({ page }) => {
  const scripts: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/gtag/js")) scripts.push(r.url()); });
  await page.goto("/test");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");
  // React may fetch the async script once as a preload and once as the script itself; it
  // must run exactly once, and every fetch must name this build's ID.
  expect(await page.evaluate(() => (window as unknown as { __gtagRuns: number }).__gtagRuns)).toBe(1);
  expect(scripts.length).toBeGreaterThan(0);
  for (const s of scripts) expect(new URL(s).searchParams.get("id")).toBe(ID);
});

test("the bootstrap queues exactly js and one privacy-restrictive config: page views only", async ({ page }) => {
  await page.goto("/test");
  await expect(page.getByTestId("app")).toHaveAttribute("data-state", "idle");
  const layer = await page.evaluate(() =>
    ((window as unknown as { dataLayer: IArguments[] }).dataLayer ?? []).map((a) => JSON.parse(JSON.stringify(Array.from(a)))));
  expect(layer.map((e: unknown[]) => e[0])).toEqual(["js", "config"]);
  const [, id, opts] = layer[1];
  expect(id).toBe(ID);
  expect(opts).toEqual({ anonymize_ip: true, allow_google_signals: false, allow_ad_personalization_signals: false });
});

test("note text, tags and search text never reach dataLayer or Google", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => { if (GOOGLE.test(r.url())) sent.push(r.url() + " " + (r.postData() ?? "")); });
  await page.goto("/test");
  const app = page.getByTestId("app");
  await expect(app).toHaveAttribute("data-state", "idle");
  await app.focus();

  await page.keyboard.press("c");
  await expect(app).toHaveAttribute("data-state", "editing");
  await page.getByTestId("content-pane").getByRole("textbox").fill(`${SECRET} ${TAG}`);
  await page.keyboard.press("Escape");
  await page.keyboard.press("/");
  await page.getByTestId("top-pane").getByRole("searchbox").pressSequentially(TAG);
  await page.keyboard.press("Enter");
  await expect(app).toHaveAttribute("data-state", "idle");
  await page.waitForLoadState("networkidle");

  const layer = await page.evaluate(() => JSON.stringify(
    ((window as unknown as { dataLayer: IArguments[] }).dataLayer ?? []).map((a) => Array.from(a))));
  for (const text of [SECRET, TAG.slice(1)]) {
    expect(layer).not.toContain(text);
    for (const s of sent) expect(decodeURIComponent(s)).not.toContain(text);
  }
  expect(layer).not.toMatch(/@/); // no email
});
