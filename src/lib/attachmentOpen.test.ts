import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { viewableType } from "./attachmentOpen.ts";

// An attachment opens in a tab from a blob: URL, which carries the app's own origin (#346).
// Only types a browser shows without running anything may open that way; the rest download.

test("images a browser draws as pictures open in a tab", () => {
  for (const type of ["image/png", "image/jpeg", "image/jpg", "image/gif", "image/webp", "image/avif", "image/bmp"]) {
    assert.equal(viewableType(type), type);
  }
});

test("audio and video open in the browser's own player", () => {
  for (const type of ["audio/mp4", "audio/mpeg", "audio/x-m4a", "audio/m4a", "audio/ogg", "audio/wav", "audio/webm", "audio/flac", "audio/aac", "video/mp4", "video/webm", "video/quicktime"]) {
    assert.equal(viewableType(type), type);
  }
});

test("PDF opens in the browser's viewer", () => {
  assert.equal(viewableType("application/pdf"), "application/pdf");
});

test("case and parameters are normalised away", () => {
  assert.equal(viewableType("AUDIO/MP4"), "audio/mp4");
  assert.equal(viewableType("audio/webm;codecs=opus"), "audio/webm");
  assert.equal(viewableType(" image/png ; charset=binary"), "image/png");
});

test("anything that can carry script, or is unknown, is downloaded instead", () => {
  for (const type of [
    "text/html",
    "application/xhtml+xml",
    "image/svg+xml",
    "text/xml",
    "application/xml",
    "text/plain",
    "text/javascript",
    "application/javascript",
    "application/octet-stream",
    "multipart/x-mixed-replace",
    "",
    "audio",
    "audio/",
    "audio/x/html",
    "video/../text/html",
  ]) {
    assert.equal(viewableType(type), null, type);
  }
});

test("the bucket's CORS config only lets browsers read, never write or delete", () => {
  const cors = JSON.parse(readFileSync(new URL("../../storage.cors.json", import.meta.url), "utf8"));
  assert.ok(Array.isArray(cors) && cors.length > 0);
  for (const rule of cors) {
    assert.deepEqual(rule.method, ["GET"]);
    assert.equal(typeof rule.maxAgeSeconds, "number");
  }
});
