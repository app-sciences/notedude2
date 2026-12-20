import { test } from "node:test";
import assert from "node:assert/strict";
import { inheritedTags, extractTags, getHashTokenBeforeCursor, sortNotes, pendingSafeUpdatedAt, type Note } from "./noteList.ts";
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

test("a pending snapshot never moves a note's updatedAt backwards (Firestore estimates whole seconds) (#122)", () => {
  // Archived locally at .988; the pending snapshot's estimate reads .000 of the same second.
  assert.equal(pendingSafeUpdatedAt(1_000_988, { updatedAt: 1_000_000, pendingWrite: true }), 1_000_988);
  // A later estimate (another device's newer write echoed while ours is pending) still wins.
  assert.equal(pendingSafeUpdatedAt(1_000_988, { updatedAt: 1_002_000, pendingWrite: true }), 1_002_000);
  // Once acked, the server's timestamp is the truth, even if it is earlier than the local clock.
  assert.equal(pendingSafeUpdatedAt(1_000_988, { updatedAt: 1_000_950, pendingWrite: false }), 1_000_950);
  // No local copy: the snapshot is all there is.
  assert.equal(pendingSafeUpdatedAt(undefined, { updatedAt: 1_000_000, pendingWrite: true }), 1_000_000);
});
