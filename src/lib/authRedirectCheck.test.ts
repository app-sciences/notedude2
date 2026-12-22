import { test } from "node:test";
import assert from "node:assert/strict";
import { handlerUri, refusal } from "./authRedirectCheck.ts";

// What Google and Firebase actually answered for production on 2026-12-22 (#364), trimmed.
const MISMATCH =
  "https://accounts.google.com/signin/oauth/error?authError=ChVyZWRpcmVjdF91cmlfbWlzbWF0Y2gSsAEKWW91IGNhbid0IHNpZ24gaW4gdG8gdGhpcyBhcHAgYmVjYXVzZSBpdCBkb2Vzbid0IGNvbXBseSB3aXRoIEdvb2dsZSdzIE9BdXRoIDIuMCBwb2xpY3ku&flowName=GeneralOAuthFlow&client_id=282004568508-s760qb2jjs45u5l3l761nmo08j8kiasn.apps.googleusercontent.com";
const ACCEPTED =
  "https://accounts.google.com/v3/signin/identifier?opparams=%253Finclude_profile%253Dtrue&client_id=282004568508-s760qb2jjs45u5l3l761nmo08j8kiasn.apps.googleusercontent.com&redirect_uri=https%3A%2F%2Fnotedude-mcp.firebaseapp.com%2F__%2Fauth%2Fhandler&flowName=GeneralOAuthLite";
const UNAUTHORIZED = { error: { code: 400, message: "INVALID_CONTINUE_URI : Invalid OAuth request for google.com" } };

test("a host's handler address is its /__/auth/handler", () => {
  assert.equal(handlerUri("app.notedude.app"), "https://app.notedude.app/__/auth/handler");
});

test("Google's redirect_uri_mismatch page is a refusal that names the address to register", () => {
  const r = refusal("app.notedude.app", { location: MISMATCH });
  assert.ok(r);
  assert.match(r, /https:\/\/app\.notedude\.app\/__\/auth\/handler/);
  assert.match(r, /redirect URI/i);
});

test("Firebase refusing the host is a refusal that names Authorized domains", () => {
  const r = refusal("evil.example", { createAuthUriError: UNAUTHORIZED });
  assert.ok(r);
  assert.match(r, /evil\.example/);
  assert.match(r, /Authorized domains/);
});

test("Google going on to its sign-in page is not a refusal", () => {
  assert.equal(refusal("notedude-mcp.firebaseapp.com", { location: ACCEPTED }), null);
});

test("anything not recognised is not a refusal, so a change in Google's pages can't block a release", () => {
  assert.equal(refusal("app.notedude.app", { location: null }), null);
  assert.equal(refusal("app.notedude.app", { location: "https://accounts.google.com/somewhere/new" }), null);
  assert.equal(refusal("app.notedude.app", { location: "https://accounts.google.com/signin/oauth/error?authError=!!!" }), null);
  assert.equal(refusal("app.notedude.app", { createAuthUriError: { error: { code: 503, message: "UNAVAILABLE" } } }), null);
  assert.equal(refusal("app.notedude.app", { createAuthUriError: "socket hang up" }), null);
});
