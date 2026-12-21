import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// The release workflow names each production release with the calendar tags this repository
// already uses (#338): vYYYY.MM.DD, then vYYYY.MM.DD.2, .3, … for more releases that day.

const script = fileURLToPath(new URL("../../scripts/next-release-tag.sh", import.meta.url));

function next(tags: string[], date = "2026.12.20") {
  const result = spawnSync("bash", [script, date], { input: tags.join("\n"), encoding: "utf8" });
  return { out: result.stdout.trim(), code: result.status };
}

test("the first release of a day is tagged with the date", () => {
  assert.deepEqual(next([]), { out: "v2026.12.20", code: 0 });
  assert.equal(next(["v2026.11.29", "v2026.11.26", "v0.1"]).out, "v2026.12.20");
});

test("further releases that day get the next free number", () => {
  assert.equal(next(["v2026.12.20"]).out, "v2026.12.20.2");
  assert.equal(next(["v2026.12.20", "v2026.12.20.2"]).out, "v2026.12.20.3");
  assert.equal(next(["v2026.12.20", "v2026.12.20.2", "v2026.12.20.10", "v2026.12.20.3"]).out, "v2026.12.20.4");
});

test("other days and other tag shapes do not count", () => {
  assert.equal(next(["v2026.12.19", "v2026.12.19.2", "v2026.12.200", "x2026.12.20"]).out, "v2026.12.20");
});

test("defaults to today's UTC date", () => {
  const result = spawnSync("bash", [script], { input: "", encoding: "utf8" });
  const today = new Date().toISOString().slice(0, 10).replaceAll("-", ".");
  assert.equal(result.stdout.trim(), `v${today}`);
});

test("rejects a date that is not YYYY.MM.DD", () => {
  assert.equal(next([], "2026-12-20").code, 2);
  assert.equal(next([], "26.12.20").code, 2);
});
