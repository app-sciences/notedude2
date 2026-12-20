import { test } from "node:test";
import assert from "node:assert/strict";
import { inheritedTags, extractTags, getHashTokenBeforeCursor, sortNotes, type Note } from "./noteList.ts";
import { isArchivedContent, withTaskTag, withoutTaskTag } from "./tags.ts";

const note = (id: string, content: string, updatedAt: number, pinned = false): Note => ({
  id, content, updatedAt, createdAt: 1, pinned, tagPinned: false,
});

test("a new note inherits each filter tag once and never inherits archive status", () => {
  assert.deepEqual(inheritedTags("#WORK plain #archived #work #next-step"), ["#work", "#next-step"]);
});

test("sort is pinned first, then most recently updated and created, without mutating input", () => {
  const notes = [note("old", "", 1), note("new", "", 5), note("pin", "", 1, true),
    { ...note("tie", "", 5), createdAt: 3 }];
  assert.deepEqual(sortNotes(notes).map(n => n.id), ["pin", "tie", "new", "old"]);
  assert.equal(notes[0].id, "old");
});

test("tag suggestions combine casing and sort by most recent use then alphabetically", () => {
  assert.deepEqual(extractTags([note("a", "#B #A", 5), note("b", "#b #other", 2)]), [
    { tag: "#a", lastUsed: 5 }, { tag: "#b", lastUsed: 5 }, { tag: "#other", lastUsed: 2 },
  ]);
  assert.equal(getHashTokenBeforeCursor("text #tasks-next", 11), "#tasks");
  assert.equal(getHashTokenBeforeCursor("# ", 2), null);
  assert.equal(getHashTokenBeforeCursor("#", 1), "#");
});

test("archive recognition and task retagging preserve ordinary text and unrelated tags", () => {
  assert.ok(isArchivedContent("note #ARCHIVED."));
  assert.equal(isArchivedContent("note #archived-later"), false);
  const note = "Review #work";
  const today = withTaskTag(note, "#tasks-today");
  assert.equal(today, "Review #work #tasks-today");
  assert.equal(withTaskTag(today, "#tasks-done"), "Review #work #tasks-done");
  assert.equal(withoutTaskTag(today), note);
  assert.equal(withoutTaskTag(note), note);
});
