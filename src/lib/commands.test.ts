import { test } from "node:test";
import assert from "node:assert/strict";
import { MENU_COMMANDS, filterCommands, isCommandQuery } from "./commands.ts";
import { resolveKey, type KeyState } from "./keymap.ts";

// The `/` command menu (#312): the command list, its intent-word filter, and the guarantee that
// every command does exactly what its shortcut does.

const base: KeyState = {
  mode: "idle", overlay: null, prefix: null, escPending: false,
  searchDropdown: { open: false, highlighted: false },
  editorDropdown: { open: false, highlighted: false },
  editorHasHistory: false, mac: true, commandMenu: false,
};

test("a query is a command query only when it starts with /", () => {
  assert.equal(isCommandQuery("/"), true);
  assert.equal(isCommandQuery("/arch"), true);
  assert.equal(isCommandQuery(" /etc"), false);
  assert.equal(isCommandQuery("#work"), false);
  assert.equal(isCommandQuery("a/b"), false);
  assert.equal(isCommandQuery(""), false);
});

test("a bare / lists every command, in menu order", () => {
  assert.deepEqual(filterCommands("/").map((c) => c.id), MENU_COMMANDS.map((c) => c.id));
});

test("commands are found by intent words, by prefix, ignoring case", () => {
  const ids = (q: string) => filterCommands(q).map((c) => c.id);
  assert.ok(ids("/bul").includes("bulletList"));
  assert.ok(ids("/ARCH").includes("archive"));
  assert.ok(ids("/new").includes("compose"));
  assert.ok(ids("/dark").includes("toggleTheme"));
  assert.ok(ids("/dark mode").includes("toggleTheme"));
  assert.ok(ids("/today").includes("tasksToday"));
  assert.ok(ids("/backlog").includes("tasksBacklog"));
  assert.ok(ids("/todo").includes("tasksTodo"));
  assert.ok(ids("/heading").includes("heading2"));
});

test("every word must match, so more words narrow the list", () => {
  const all = filterCommands("/list").length;
  const narrowed = filterCommands("/list bul").map((c) => c.id);
  assert.deepEqual(narrowed, ["bulletList"]);
  assert.ok(all > narrowed.length);
});

test("nonsense matches nothing", () => {
  assert.deepEqual(filterCommands("/zzqx"), []);
});

test("ids are unique and every command has a label and a shortcut to show", () => {
  const ids = MENU_COMMANDS.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of MENU_COMMANDS) {
    assert.ok(c.label.trim(), c.id);
    assert.ok(c.keys.trim(), c.id);
    assert.ok(c.replay.length >= 1 && c.replay.length <= 2, c.id);
  }
});

test("every command's chord resolves to the command it names, in the mode it runs in", () => {
  for (const c of MENU_COMMANDS) {
    const state: KeyState = { ...base, mode: c.needsEditor ? "editing" : "idle" };
    let cmd = resolveKey(state, c.replay[0]);
    if (c.replay.length === 2) {
      assert.equal(cmd?.type, "armPrefix", `${c.id}: first key arms a chord`);
      const prefix = cmd?.type === "armPrefix" ? cmd.prefix : null;
      cmd = resolveKey({ ...state, prefix }, c.replay[1]);
    }
    assert.equal(cmd?.type, c.expect, `${c.id}: ${c.keys}`);
  }
});
