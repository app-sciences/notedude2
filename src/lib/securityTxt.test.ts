import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

// security.txt (RFC 9116) for app.notedude.app (notedude-web#14). The file must keep the
// two required fields, and Expires must stay in the future and under a year out, so this
// test starts failing in time to renew it (renewal is due November 2027).

const root = new URL("../../", import.meta.url);
const path = new URL("public/.well-known/security.txt", root);

function fields(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const line of text.split("\n")) {
    const m = line.match(/^([A-Za-z-]+):\s*(.+)$/);
    if (!m) continue;
    out.set(m[1], [...(out.get(m[1]) ?? []), m[2].trim()]);
  }
  return out;
}

test("security.txt exists at /.well-known/security.txt", () => {
  assert.ok(existsSync(path), "public/.well-known/security.txt is missing");
});

test("security.txt lists the security mailbox and GitHub private reporting as contacts", () => {
  const f = fields(readFileSync(path, "utf8"));
  assert.deepEqual(f.get("Contact"), [
    "mailto:security@notedude.app",
    "https://github.com/app-sciences/notedude2/security/advisories/new",
  ]);
  assert.deepEqual(f.get("Policy"), ["https://notedude.app/security"]);
  assert.ok(f.get("Canonical")?.includes("https://app.notedude.app/.well-known/security.txt"));
});

test("security.txt Expires is in the future and less than a year away", () => {
  const f = fields(readFileSync(path, "utf8"));
  const expires = f.get("Expires");
  assert.equal(expires?.length, 1, "exactly one Expires field");
  const at = Date.parse(expires![0]);
  assert.ok(!Number.isNaN(at), "Expires is an ISO 8601 date-time");
  const now = Date.now();
  assert.ok(at > now, "Expires has passed: renew security.txt");
  assert.ok(at - now <= 366 * 24 * 3600 * 1000, "Expires is more than a year out (RFC 9116)");
});
