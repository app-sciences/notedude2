import { test } from "node:test";
import assert from "node:assert/strict";
import { sentryOptions, scrubEvent, scrubBreadcrumb, stripQuery, withoutCultureContext } from "./monitoring.ts";

/**
 * Sentry is opt-in and must never carry note content (#206). Everything that decides
 * *whether* and *what* we send is pure, so it is tested here without a browser.
 */

test("no DSN means no options — Sentry is never initialised", () => {
  assert.equal(sentryOptions({}), null);
  assert.equal(sentryOptions({ dsn: "" }), null);
  assert.equal(sentryOptions({ dsn: "   " }), null);
});

test("with a DSN, options carry release and environment, and tracing is off", () => {
  const o = sentryOptions({ dsn: "https://k@o1.ingest.de.sentry.io/1", release: "abc123", environment: "production" });
  assert.ok(o);
  assert.equal(o.dsn, "https://k@o1.ingest.de.sentry.io/1");
  assert.equal(o.release, "abc123");
  assert.equal(o.environment, "production");
  assert.equal(o.tracesSampleRate, 0);
});

// SDK v11 removed `sendDefaultPii` and collects user info (and so the IP), cookies, headers and
// bodies by default. Everything must be turned off explicitly (#332).
test("with a DSN, dataCollection turns off user info, cookies, headers, bodies and query params", () => {
  const o = sentryOptions({ dsn: "https://k@o1.ingest.de.sentry.io/1" });
  assert.ok(o);
  assert.equal("sendDefaultPii" in o, false);
  const dc = o.dataCollection;
  assert.equal(dc.userInfo, false);
  assert.equal(dc.cookies, false);
  assert.equal(dc.httpHeaders, false);
  assert.deepEqual(dc.httpBodies, []);
  assert.equal(dc.urlQueryParams, false);
  assert.equal(dc.stackFrameVariables, false);
  assert.deepEqual(dc.graphQL, { document: false, variables: false });
  assert.deepEqual(dc.genAI, { inputs: false, outputs: false });
  assert.equal(dc.databaseQueryData, false);
  assert.equal(dc.queues, false);
});

// The SDK's default CultureContext integration attaches the visitor's time zone and locale to
// every event. They hint at where someone is and don't help fix bugs (#360).
test("with a DSN, the CultureContext integration (time zone, locale) is left out", () => {
  const o = sentryOptions({ dsn: "https://k@o1.ingest.de.sentry.io/1" });
  assert.ok(o);
  assert.equal(o.integrations, withoutCultureContext);
  const defaults = [{ name: "GlobalHandlers" }, { name: "CultureContext" }, { name: "Breadcrumbs" }];
  assert.deepEqual(withoutCultureContext(defaults).map((i) => i.name), ["GlobalHandlers", "Breadcrumbs"]);
});

test("environment defaults to 'development' and release to undefined", () => {
  const o = sentryOptions({ dsn: "https://k@o1.ingest.sentry.io/1" });
  assert.ok(o);
  assert.equal(o.environment, "development");
  assert.equal(o.release, undefined);
});

test("scrubEvent drops user, request data/cookies/headers and keeps the error", () => {
  const event = {
    message: "boom",
    exception: { values: [{ type: "TypeError", value: "x is not a function" }] },
    user: { id: "u1", email: "a@b.c", ip_address: "1.2.3.4" },
    request: {
      url: "https://notedude2.web.app/",
      data: "note body text",
      cookies: { a: "b" },
      headers: { cookie: "a=b", "user-agent": "UA" },
      query_string: "q=secret note search",
    },
  };
  const out = scrubEvent(event);
  assert.equal(out.user, undefined);
  assert.equal(out.request?.data, undefined);
  assert.equal(out.request?.cookies, undefined);
  assert.equal(out.request?.headers, undefined);
  assert.equal(out.request?.query_string, undefined);
  assert.equal(out.request?.url, "https://notedude2.web.app/");
  assert.equal(out.message, "boom");
  assert.deepEqual(out.exception, event.exception);
});

test("scrubEvent cuts the query string and fragment off the page URL — /share carries note text there", () => {
  const out = scrubEvent({
    request: { url: "https://app.notedude.app/share?title=Groceries&text=buy%20milk#top" },
  });
  assert.deepEqual(out.request, { url: "https://app.notedude.app/share" });
});

test("scrubEvent removes the culture context (time zone, locale) and keeps the others", () => {
  const out = scrubEvent({
    contexts: {
      culture: { locale: "en-US", timezone: "America/Chicago", calendar: "gregory" },
      trace: { trace_id: "t" },
    },
  });
  assert.deepEqual(out.contexts, { trace: { trace_id: "t" } });
});

test("scrubEvent tolerates an event with no user or request", () => {
  assert.deepEqual(scrubEvent({ message: "m" }), { message: "m" });
});

test("scrubBreadcrumb drops DOM and console crumbs — they can hold note text", () => {
  assert.equal(scrubBreadcrumb({ category: "ui.click", message: "div.note > p" }), null);
  assert.equal(scrubBreadcrumb({ category: "ui.input", message: "textarea" }), null);
  assert.equal(scrubBreadcrumb({ category: "console", message: "saving: my secret note" }), null);
});

test("scrubBreadcrumb keeps navigation and network crumbs", () => {
  const nav = { category: "navigation", data: { from: "/", to: "/share" } };
  const xhr = { category: "fetch", data: { url: "https://firestore.googleapis.com/x", status_code: 200 } };
  assert.deepEqual(scrubBreadcrumb(nav), nav);
  assert.deepEqual(scrubBreadcrumb(xhr), xhr);
});

test("scrubBreadcrumb cuts query strings and fragments off breadcrumb URLs", () => {
  const nav = { category: "navigation", data: { from: "/share?text=my%20note", to: "/?q=search#x" } };
  assert.deepEqual(scrubBreadcrumb(nav), { category: "navigation", data: { from: "/share", to: "/" } });

  // Storage download URLs carry a bearer token in the query (security review L5).
  const fetchCrumb = {
    category: "fetch",
    type: "http",
    data: { method: "GET", url: "https://firebasestorage.googleapis.com/v0/b/x/o/a.png?alt=media&token=abc", status_code: 200 },
  };
  assert.deepEqual(scrubBreadcrumb(fetchCrumb), {
    category: "fetch",
    type: "http",
    data: { method: "GET", url: "https://firebasestorage.googleapis.com/v0/b/x/o/a.png", status_code: 200 },
  });
  // The original is not mutated: the SDK may still hold it.
  assert.match(fetchCrumb.data.url, /token=abc/);
});

test("stripQuery removes everything from the first ? or #", () => {
  assert.equal(stripQuery("https://a.b/c?d=e#f"), "https://a.b/c");
  assert.equal(stripQuery("https://a.b/c#f?g"), "https://a.b/c");
  assert.equal(stripQuery("/share?text=x"), "/share");
  assert.equal(stripQuery("https://a.b/c"), "https://a.b/c");
  assert.equal(stripQuery(""), "");
});
