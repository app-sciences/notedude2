import assert from "node:assert/strict";
import { test } from "node:test";
import { contentWithoutTags, formatTimestamp, getNoteMetaSnippet, getNoteTitle } from "./noteSummary.ts";

test("titles distinguish new, empty, and formatted notes", () => {
  assert.equal(contentWithoutTags("#one two #three-four"), "two");
  assert.equal(getNoteTitle({ content: "#one", isNew: true }), "New Note");
  assert.equal(getNoteTitle({ content: "  \n " }), "No Text Entered");
  assert.equal(getNoteTitle({ content: "\n## Groceries\nbuy milk" }), "Groceries");
});

test("the snippet comes from below the title and truncates after 30 characters", () => {
  assert.equal(getNoteMetaSnippet({ content: "#tag" }), "No Content");
  assert.equal(getNoteMetaSnippet({ content: "Title" }), "");
  assert.equal(getNoteMetaSnippet({ content: "\nTitle\n\n- milk" }), "milk");
  assert.equal(getNoteMetaSnippet({ content: "Title\n" + "x".repeat(31) }), "x".repeat(30) + "…");
});

test("timestamps use local time today, weekday since Sunday, and month/day before Sunday", () => {
  const now = new Date(2026, 10, 25, 12);
  const today = new Date(2026, 10, 25, 0);
  const sunday = new Date(2026, 10, 22, 0);
  const saturday = new Date(2026, 10, 21, 23, 59);
  assert.equal(formatTimestamp(+today, now), today.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
  assert.equal(formatTimestamp(+sunday, now), sunday.toLocaleDateString([], { weekday: "short" }));
  assert.equal(formatTimestamp(+saturday, now), saturday.toLocaleDateString([], { month: "short", day: "numeric" }));
});
