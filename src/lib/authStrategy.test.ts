import { test } from "node:test";
import assert from "node:assert/strict";
import {
  prefersRedirect,
  authDomainFor,
  DEFAULT_AUTH_DOMAIN,
  SAME_ORIGIN_AUTH_HOSTS,
} from "./authStrategy.ts";
import { PRODUCTION_SAME_ORIGIN_AUTH_HOSTS } from "./firebaseConfig.ts";

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
// Chrome for iOS, the browser in the #364 report.
const IPHONE_CHROME_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1";
const DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Mobile Safari/537.36";

const touch = (ua: string) => (ua === IPHONE_UA || ua === IPHONE_CHROME_UA || ua === ANDROID_UA ? 5 : 0);
const win = (host: string, userAgent: string, standalone: boolean) =>
  ({
    location: { host },
    navigator: { userAgent, maxTouchPoints: touch(userAgent), standalone },
    matchMedia: () => ({ matches: standalone }),
  }) as unknown as Window;

const dev = {
  defaultDomain: "client-david-website-agent.firebaseapp.com",
  sameOriginHosts: ["notedude-dev.web.app"],
};

// --- authDomain -------------------------------------------------------------------------

test("every client on a registered production host uses that host for the auth handler (#364)", () => {
  for (const host of ["app.notedude.app", "notedude-app.web.app"]) {
    for (const ua of [IPHONE_UA, IPHONE_CHROME_UA, DESKTOP_UA, ANDROID_UA]) {
      for (const standalone of [false, true]) {
        assert.equal(authDomainFor(win(host, ua, standalone)), host, `${host} ${ua} standalone=${standalone}`);
      }
    }
  }
});

test("production registers both of the web app's hosts, and the two lists agree", () => {
  assert.deepEqual(SAME_ORIGIN_AUTH_HOSTS, ["app.notedude.app", "notedude-app.web.app"]);
  assert.deepEqual(SAME_ORIGIN_AUTH_HOSTS, PRODUCTION_SAME_ORIGIN_AUTH_HOSTS);
});

test("the defaults are the production project's (#338)", () => {
  assert.equal(DEFAULT_AUTH_DOMAIN, "notedude-mcp.firebaseapp.com");
  // The old project's address is no longer one of ours, so it gets no same-origin handler.
  assert.equal(authDomainFor(win("notedude2.web.app", IPHONE_UA, true)), DEFAULT_AUTH_DOMAIN);
});

test("a host the console has not been told about falls back to the default", () => {
  assert.equal(authDomainFor(win("localhost:3000", IPHONE_UA, true)), DEFAULT_AUTH_DOMAIN);
  assert.equal(authDomainFor(win("evil.example", DESKTOP_UA, false)), DEFAULT_AUTH_DOMAIN);
  // A preview channel can't be registered ahead of time.
  assert.equal(authDomainFor(win("notedude-app--pr-12-abcd.web.app", DESKTOP_UA, false)), DEFAULT_AUTH_DOMAIN);
});

test("no window (static export, server) means the default", () => {
  assert.equal(authDomainFor(undefined), DEFAULT_AUTH_DOMAIN);
});

test("another environment's project uses its own default domain and host list (#171)", () => {
  assert.equal(authDomainFor(win("notedude-dev.web.app", IPHONE_UA, true), dev), "notedude-dev.web.app");
  assert.equal(authDomainFor(win("notedude-dev.web.app", DESKTOP_UA, false), dev), "notedude-dev.web.app");
  assert.equal(authDomainFor(win("app.notedude.app", IPHONE_UA, true), dev), "client-david-website-agent.firebaseapp.com");
});

// --- popup or redirect ------------------------------------------------------------------

test("an iPhone browser tab on a registered host redirects in the tab instead of opening a popup tab (#364)", () => {
  assert.equal(prefersRedirect(win("app.notedude.app", IPHONE_CHROME_UA, false)), true);
  assert.equal(prefersRedirect(win("app.notedude.app", IPHONE_UA, false)), true);
  assert.equal(prefersRedirect(win("notedude-app.web.app", IPHONE_UA, false)), true);
  assert.equal(prefersRedirect(win("notedude-dev.web.app", IPHONE_UA, false), dev.sameOriginHosts), true);
});

test("an iPhone browser tab on an unregistered host keeps the popup", () => {
  // A redirect through a cross-origin handler fails outright there.
  assert.equal(prefersRedirect(win("localhost", IPHONE_UA, false)), false);
  assert.equal(prefersRedirect(win("notedude-dev.web.app", IPHONE_UA, false)), false);
});

test("the iOS home-screen app redirects on any host (#111, #260)", () => {
  assert.equal(prefersRedirect(win("app.notedude.app", IPHONE_UA, true)), true);
  assert.equal(prefersRedirect(win("localhost", IPHONE_UA, true)), true);
  const ipad = {
    navigator: { userAgent: DESKTOP_UA, maxTouchPoints: 5 },
    matchMedia: (query: string) => ({ matches: query === "(display-mode: standalone)" }),
  };
  assert.equal(prefersRedirect(ipad as unknown as Window), true);
  assert.equal(prefersRedirect({ navigator: { userAgent: IPHONE_UA, standalone: true } } as unknown as Window), true);
});

test("desktop and Android keep the popup, installed or not, registered host or not (#132)", () => {
  for (const ua of [DESKTOP_UA, ANDROID_UA]) {
    for (const host of ["app.notedude.app", "localhost"]) {
      for (const standalone of [false, true]) {
        assert.equal(prefersRedirect(win(host, ua, standalone)), false, `${host} ${ua} standalone=${standalone}`);
      }
    }
  }
  assert.equal(prefersRedirect(undefined), false);
});
