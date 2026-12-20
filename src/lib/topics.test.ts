import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseTopic, parseTopicsState, parseTopicsEnabled, topicOrder, frozenTopicOrder,
  updatingTopicIds, topicsModeLine, isOutOfDate, isNewTopic, summaryLine, sourceStops,
  locatePassage, topicMatch, sourceCount, type Topic,
} from "./topics.ts";

/*
 * Topics mode helpers (#345; spec: Topics mode). Pure functions: the documents come from the
 * worker in notedude_mcp, so every parser must survive missing or wrongly typed fields.
 */

const line = (text: string, sources: string[], kind = "bullet") => ({ text, kind, sources });

function topicData(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    title: "Backyard",
    titleBy: "ai",
    status: "active",
    page: {
      summary: [line("Rebuilding the **fence** this spring.", ["p1"], "text")],
      sections: [
        { heading: "Plans", lines: [line("Cedar boards", ["p1", "p2"]), line("Call Sam", ["p3"], "todo")] },
        { heading: "Costs", lines: [line("About $800", ["p2"])] },
      ],
    },
    passageRefs: [
      { id: "p1", noteId: "n1", start: 0, end: 20 },
      { id: "p2", noteId: "n2", start: 5, end: 30 },
      { id: "p3", noteId: "n1", start: 40, end: 60 },
    ],
    sourceNoteIds: ["n1", "n2"],
    stale: false,
    compiledAt: 1_000,
    activatedAt: 500,
    updatedAt: 1_000,
    createdAt: 100,
    ...over,
  };
}

const topic = (id: string, over: Record<string, unknown> = {}): Topic => parseTopic(id, topicData(over))!;

test("parseTopic reads the worker's document and keeps only well-formed parts", () => {
  const t = topic("t1");
  assert.equal(t.id, "t1");
  assert.equal(t.title, "Backyard");
  assert.equal(t.status, "active");
  assert.equal(t.page?.sections.length, 2);
  assert.deepEqual(t.passageRefs[1], { id: "p2", noteId: "n2", start: 5, end: 30 });
  assert.deepEqual(t.sourceNoteIds, ["n1", "n2"]);
  assert.equal(t.compiledAt, 1_000);
  assert.equal(t.activatedAt, 500);
  assert.equal(t.updatedAt, 1_000);
});

test("parseTopic survives a malformed document instead of throwing", () => {
  assert.equal(parseTopic("x", null), null);
  assert.equal(parseTopic("x", "nope"), null);
  const t = parseTopic("x", {
    title: 7,
    status: "weird",
    page: { summary: [{ text: 1 }, line("ok", ["p1"]), { text: "no sources", kind: "text" }], sections: "no" },
    passageRefs: [{ id: "p1" }, { id: "p2", noteId: "n2", start: "a", end: 9 }, "junk"],
    sourceNoteIds: ["n1", 4],
    stale: "yes",
    updatedAt: "later",
  })!;
  assert.equal(t.title, "Untitled topic");
  assert.equal(t.status, "forming");
  assert.deepEqual(t.page?.summary.map((l) => l.text), ["ok", "no sources"]);
  assert.deepEqual(t.page?.summary[1].sources, []);
  assert.equal(t.page?.summary[0].kind, "bullet");
  assert.deepEqual(t.page?.sections, []);
  assert.deepEqual(t.passageRefs, [{ id: "p2", noteId: "n2", start: 0, end: 9 }]);
  assert.deepEqual(t.sourceNoteIds, ["n1"]);
  assert.equal(t.stale, false);
  assert.equal(t.updatedAt, 0);
  assert.equal(parseTopic("y", { title: "No page" })!.page, null);
});

test("an unknown line kind reads as text, never as markup the page cannot draw", () => {
  const t = parseTopic("x", { title: "T", page: { summary: [{ text: "a", kind: "table", sources: ["p"] }], sections: [] } })!;
  assert.equal(t.page?.summary[0].kind, "text");
});

test("state and settings parse defensively", () => {
  assert.deepEqual(parseTopicsState(undefined), { buildStatus: "idle", lastBuiltAt: null });
  assert.deepEqual(parseTopicsState({ buildStatus: "paused", lastBuiltAt: 5 }), { buildStatus: "paused", lastBuiltAt: 5 });
  assert.deepEqual(parseTopicsState({ buildStatus: "exploded", lastBuiltAt: "x" }), { buildStatus: "idle", lastBuiltAt: null });
  assert.equal(parseTopicsEnabled(undefined), false);
  assert.equal(parseTopicsEnabled({ enabled: "true" }), false);
  assert.equal(parseTopicsEnabled({ enabled: true }), true);
  assert.equal(parseTopicsEnabled({ enabled: false, enabledAt: 3 }), false);
});

test("the list shows active topics only, most recently updated first, ties by title then id", () => {
  const topics = [
    topic("old", { updatedAt: 1 }),
    topic("forming", { status: "forming", updatedAt: 99 }),
    topic("b", { title: "Beta", updatedAt: 5 }),
    topic("a", { title: "Alpha", updatedAt: 5 }),
    topic("a2", { title: "Alpha", updatedAt: 5 }),
    topic("merged", { status: "merged", updatedAt: 50 }),
    topic("new", { updatedAt: 9 }),
  ];
  assert.deepEqual(topicOrder(topics), ["new", "a", "a2", "b", "old"]);
});

test("a frozen order keeps rows in place, appends newcomers and drops topics that went away", () => {
  const first = [topic("a", { updatedAt: 3 }), topic("b", { updatedAt: 2 }), topic("c", { updatedAt: 1 })];
  const order = frozenTopicOrder(null, first);
  assert.deepEqual(order, ["a", "b", "c"]);
  // c is rebuilt (would now sort first), b is dismissed, d and e appear.
  const later = [topic("a", { updatedAt: 3 }), topic("b", { status: "dismissed" }), topic("c", { updatedAt: 10 }),
    topic("d", { updatedAt: 4 }), topic("e", { updatedAt: 8 })];
  assert.deepEqual(frozenTopicOrder(order, later), ["a", "c", "e", "d"]);
});

test("a topic is updating when one of its source notes waits in the queue", () => {
  const topics = [topic("t1"), topic("t2", { sourceNoteIds: ["n9"] }), topic("t3", { sourceNoteIds: ["n2"] })];
  assert.deepEqual([...updatingTopicIds(topics, ["n2", "n7"])].sort(), ["t1", "t3"]);
  assert.deepEqual([...updatingTopicIds(topics, [])], []);
  // A topic that is not shown in the list is never counted.
  assert.deepEqual([...updatingTopicIds([topic("f", { status: "forming" })], ["n1"])], []);
});

test("the mode line says how many topics are updating, or that new notes are being read", () => {
  const topics = [topic("t1"), topic("t2", { sourceNoteIds: ["n3"] })];
  assert.equal(topicsModeLine(topics, []), "");
  assert.equal(topicsModeLine(topics, ["n3"]), "updating 1 topic");
  assert.equal(topicsModeLine(topics, ["n1", "n3"]), "updating 2 topics");
  assert.equal(topicsModeLine(topics, ["n8"]), "updating topics");
});

test("out of date when the topic is stale or the last build failed or paused", () => {
  const idle = { buildStatus: "idle" as const, lastBuiltAt: 1 };
  assert.equal(isOutOfDate(topic("t"), idle), false);
  assert.equal(isOutOfDate(topic("t", { stale: true }), idle), true);
  assert.equal(isOutOfDate(topic("t"), { buildStatus: "failed", lastBuiltAt: 1 }), true);
  assert.equal(isOutOfDate(topic("t"), { buildStatus: "paused", lastBuiltAt: 1 }), true);
  assert.equal(isOutOfDate(topic("t"), { buildStatus: "building", lastBuiltAt: 1 }), false);
});

test("new means activated after the user last left the Topics list; never on a first visit", () => {
  assert.equal(isNewTopic(topic("t", { activatedAt: 500 }), null), false);
  assert.equal(isNewTopic(topic("t", { activatedAt: 500 }), 400), true);
  assert.equal(isNewTopic(topic("t", { activatedAt: 500 }), 500), false);
  assert.equal(isNewTopic(topic("t", { activatedAt: null }), 400), false);
});

test("the row summary is the first summary line, or the first section line when there is no summary", () => {
  assert.equal(summaryLine(topic("t")), "Rebuilding the **fence** this spring.");
  const noSummary = topic("t", { page: { summary: [], sections: [{ heading: "H", lines: [line("First", ["p1"])] }] } });
  assert.equal(summaryLine(noSummary), "First");
  assert.equal(summaryLine(topic("t", { page: null })), "");
});

test("source count is the number of distinct source notes", () => {
  assert.equal(sourceCount(topic("t")), 2);
  assert.equal(sourceCount(topic("t", { sourceNoteIds: [], passageRefs: [{ id: "p", noteId: "n5", start: 0, end: 1 }] })), 1);
});

test("source stops run in reading order, one per chip, skipping passages whose note is gone", () => {
  const stops = sourceStops(topic("t"), (id) => id !== "n2");
  assert.deepEqual(
    stops.map((s) => [s.line, s.passageId, s.noteId]),
    [[0, "p1", "n1"], [1, "p1", "n1"], [2, "p3", "n1"]],
  );
  const all = sourceStops(topic("t"), () => true);
  assert.deepEqual(all.map((s) => `${s.line}:${s.passageId}`), ["0:p1", "1:p1", "1:p2", "2:p3", "3:p2"]);
  assert.deepEqual(all[2], { line: 1, chip: 1, passageId: "p2", noteId: "n2", start: 5, end: 30 });
  // A source id with no passage reference has no chip.
  const dangling = topic("t", { passageRefs: [{ id: "p1", noteId: "n1", start: 0, end: 20 }] });
  assert.deepEqual(sourceStops(dangling, () => true).map((s) => s.passageId), ["p1", "p1"]);
  assert.deepEqual(sourceStops(topic("t", { page: null }), () => true), []);
});

test("locatePassage trusts offsets that still hold the passage's head and tail", () => {
  const content = "intro line\nThe fence needs cedar boards and stain.\nother";
  const start = content.indexOf("The fence");
  const end = content.indexOf("\nother");
  const anchor = { head: content.slice(start, start + 32), tail: content.slice(end - 32, end) };
  assert.deepEqual(locatePassage(content, { start, end }, anchor), { start, end });
});

test("locatePassage finds the passage again after text was added above it", () => {
  const passage = "The fence needs cedar boards and stain, about $800 in total.";
  const before = `notes\n${passage}\nend`;
  const start = before.indexOf(passage);
  const end = start + passage.length;
  const anchor = { head: passage.slice(0, 32), tail: passage.slice(-32) };
  const after = `a new first line\nanother\nnotes\n${passage}\nend`;
  const found = locatePassage(after, { start, end }, anchor)!;
  assert.equal(after.slice(found.start, found.end), passage);
});

test("locatePassage picks the occurrence nearest the old offset when the head repeats", () => {
  const p = "Call Sam about the fence.";
  const content = `${p}\nfiller filler filler\n${p}`;
  const secondStart = content.lastIndexOf(p);
  const anchor = { head: p.slice(0, 32), tail: p.slice(-32) };
  const found = locatePassage(`x${content}`, { start: secondStart, end: secondStart + p.length }, anchor)!;
  assert.equal(found.start, secondStart + 1);
});

test("locatePassage gives up when the passage was rewritten or there is no anchor", () => {
  const anchor = { head: "The fence needs cedar boards and", tail: "stain, about $800 in total. Done" };
  assert.equal(locatePassage("Completely different text now.", { start: 0, end: 30 }, anchor), null);
  assert.equal(locatePassage("Anything", { start: 0, end: 4 }, null), null);
  // A tail far beyond any plausible span is not accepted.
  const far = `${anchor.head}${"x".repeat(500)}${anchor.tail}`;
  assert.equal(locatePassage(far, { start: 0, end: 70 }, anchor), null);
  // Offsets past the end of a shortened note never throw.
  assert.equal(locatePassage("short", { start: 100, end: 140 }, anchor), null);
});

test("search matches title, page text or source passages, and names the notes whose passages matched", () => {
  const notes: Record<string, string> = {
    n1: "Fence: cedar boards #tasks-today\nunrelated words here\nCall Sam on Friday about posts",
    n2: "xxxxxThe budget is about $800 for wood stain and nails.",
  };
  const ref = (id: string, noteId: string, text: string) => {
    const start = notes[noteId].indexOf(text);
    return { id, noteId, start, end: start + text.length };
  };
  const t = topic("t", {
    passageRefs: [
      ref("p1", "n1", "Fence: cedar boards #tasks-today"),
      ref("p2", "n2", "The budget is about $800"),
      ref("p3", "n1", "Call Sam on Friday about posts"),
    ],
  });
  const content = (id: string) => notes[id];
  assert.deepEqual(topicMatch(t, "", content), { matches: true, matchedNoteIds: [] });
  assert.deepEqual(topicMatch(t, "backyard", content), { matches: true, matchedNoteIds: [] });
  assert.deepEqual(topicMatch(t, "cedar", content), { matches: true, matchedNoteIds: ["n1"] });
  assert.deepEqual(topicMatch(t, "budget", content), { matches: true, matchedNoteIds: ["n2"] });
  assert.deepEqual(topicMatch(t, "#tasks-today", content), { matches: true, matchedNoteIds: ["n1"] });
  assert.deepEqual(topicMatch(t, "#tasks", content), { matches: false, matchedNoteIds: [] });
  assert.deepEqual(topicMatch(t, "zebra", content), { matches: false, matchedNoteIds: [] });
  // Text outside every passage of a source note does not count.
  assert.deepEqual(topicMatch(t, "unrelated", content), { matches: false, matchedNoteIds: [] });
  // Every word must appear somewhere in the topic, as for notes.
  assert.deepEqual(topicMatch(t, "cedar budget", content), { matches: true, matchedNoteIds: [] });
  // A deleted source note is simply not searched.
  assert.deepEqual(topicMatch(t, "budget", (id) => (id === "n1" ? notes.n1 : undefined)), { matches: false, matchedNoteIds: [] });
});
