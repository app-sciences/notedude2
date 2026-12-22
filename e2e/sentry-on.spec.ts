import { test, expect, type Page } from "@playwright/test";

// Sentry with a DSN (#332, spec: Error Monitoring → Testing). Runs only with SENTRY_ON=true,
// against an export built with a fake EU DSN. Every request to the ingest host is intercepted
// and answered locally, so nothing reaches Sentry; what the SDK would send is read from the
// intercepted envelopes.

const SECRET = "zebra-secret-content";
const INGEST = /^https:\/\/[^/]+\.ingest\.de\.sentry\.io\//;

// An unusual time zone and locale, so neither can turn up in an envelope by accident (#360).
const TIME_ZONE = "Pacific/Chatham";
const LOCALE = "is-IS";
test.use({ timezoneId: TIME_ZONE, locale: LOCALE });

interface SentryEvent {
  exception?: { values?: { value?: string }[] };
  request?: { url?: string; headers?: unknown; cookies?: unknown; query_string?: unknown; data?: unknown };
  user?: unknown;
  sdk?: { settings?: { infer_ip?: string } };
  breadcrumbs?: { category?: string; data?: Record<string, unknown> }[];
  environment?: string;
  contexts?: Record<string, unknown>;
}

/** Answers every Sentry request locally and keeps the bodies. */
async function interceptSentry(page: Page): Promise<string[]> {
  const bodies: string[] = [];
  await page.route(INGEST, async (route) => {
    bodies.push(route.request().postData() ?? "");
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  return bodies;
}

/** The error events among the intercepted envelopes (one JSON document per envelope line). */
function errorEvents(bodies: string[]): SentryEvent[] {
  const events: SentryEvent[] = [];
  for (const body of bodies) {
    for (const line of body.split("\n")) {
      try {
        const doc = JSON.parse(line) as SentryEvent;
        if (doc && typeof doc === "object" && doc.exception) events.push(doc);
      } catch {
        // Not every envelope line is a JSON object we care about.
      }
    }
  }
  return events;
}

/** The event for the error this test threw (the app may report others, e.g. with service workers blocked). */
function eventFor(bodies: string[], message: string): SentryEvent | undefined {
  return errorEvents(bodies).find((e) => e.exception?.values?.some((v) => v.value?.includes(message)));
}

async function throwUncaught(page: Page, message: string) {
  await page.evaluate((m) => setTimeout(() => { throw new Error(m); }, 0), message);
}

test("an uncaught error is reported without IP, user, headers, cookies, query strings or note text", async ({ page }) => {
  const bodies = await interceptSentry(page);

  await page.goto(`/test?q=${SECRET}#${SECRET}`);
  const app = page.getByTestId("app");
  await expect(app).toHaveAttribute("data-state", "idle");
  await app.focus();

  // Write a note: DOM breadcrumbs from typing must not carry its text.
  await page.keyboard.press("c");
  await expect(app).toHaveAttribute("data-state", "editing");
  await page.getByTestId("content-pane").getByRole("textbox").fill(SECRET);
  await page.keyboard.press("Escape");
  await expect(app).toHaveAttribute("data-state", "idle");

  // A navigation and a network request whose URLs carry the secret in the query.
  await page.evaluate(async (s) => {
    history.pushState(history.state, "", `/test?nav=${s}`);
    await fetch(`/favicon.ico?token=${s}`).catch(() => undefined);
  }, SECRET);

  await throwUncaught(page, "sentry-on-e2e");
  await expect.poll(() => eventFor(bodies, "sentry-on-e2e"), { timeout: 10_000 }).toBeTruthy();

  const event = eventFor(bodies, "sentry-on-e2e")!;
  expect(event.environment).toBe("e2e");

  // No identity: Sentry is told never to infer the IP, and no user, headers or cookies are sent.
  expect(event.sdk?.settings?.infer_ip).toBe("never");
  expect(event.user).toBeUndefined();
  expect(event.request?.headers).toBeUndefined();
  expect(event.request?.cookies).toBeUndefined();
  expect(event.request?.query_string).toBeUndefined();
  expect(event.request?.data).toBeUndefined();

  // URLs keep their path only.
  expect(new URL(event.request?.url ?? "").search).toBe("");
  expect(event.request?.url).not.toContain("#");
  const crumbUrls = (event.breadcrumbs ?? []).flatMap((c) =>
    ["url", "from", "to"].map((k) => c.data?.[k]).filter((v): v is string => typeof v === "string"));
  expect(crumbUrls.some((u) => u.includes("favicon.ico"))).toBe(true);
  for (const u of crumbUrls) expect(u).not.toMatch(/[?#]/);
  expect((event.breadcrumbs ?? []).some((c) => c.category?.startsWith("ui.") || c.category === "console")).toBe(false);

  // No time zone or locale (the SDK's culture context, #360).
  expect(event.contexts?.culture).toBeUndefined();

  // Nothing anywhere in any envelope (sessions included): no secret, no IP placeholder, no
  // time zone or locale.
  const all = bodies.join("\n");
  expect(all).not.toContain(SECRET);
  expect(all).not.toContain("{{auto}}");
  expect(all).not.toContain(TIME_ZONE);
  expect(all).not.toContain(LOCALE);
});

test("the /share payload never reaches Sentry", async ({ page }) => {
  const bodies = await interceptSentry(page);

  // The share landing page parks the payload and replaces itself with the app.
  await page.goto(`/share?title=${SECRET}&text=${SECRET}`);
  await page.waitForURL((url) => url.pathname === "/");
  await throwUncaught(page, "sentry-share-e2e");
  await expect.poll(() => eventFor(bodies, "sentry-share-e2e"), { timeout: 10_000 }).toBeTruthy();

  expect(decodeURIComponent(bodies.join("\n"))).not.toContain(SECRET);
});
