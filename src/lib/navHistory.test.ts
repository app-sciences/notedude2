import { test } from "node:test";
import assert from "node:assert/strict";
import { visit, step, emptyHistory, NAV_HISTORY_LIMIT, type NavHistory } from "./navHistory.ts";
import { resolveKey, nextMode, focusFor, type KeyState, type Mode, type KeyLike } from "./keymap.ts";

/*
 * Exhaustive tests for ⌘[ / ⌘] navigation history.
 *
 * Part 1 checks the history module against an independent reference model (a browser's
 * back/forward stacks) over every sequence of visits, steps and deletions up to length 7.
 * Part 2 drives history through the mode state machine over every key sequence up to
 * length 6, across Idle, Editing, Search and Tag Substitution.
 */

const all = () => true;

// ---------------------------------------------------------------------------------------
// Unit behaviour

test("an empty history goes nowhere", () => {
  assert.equal(step(emptyHistory, -1, all), null);
  assert.equal(step(emptyHistory, 1, all), null);
});

test("visiting appends, and the current note is not recorded twice", () => {
  let h = visit(emptyHistory, "a");
  h = visit(h, "a");
  h = visit(h, "b");
  assert.deepEqual(h, { entries: ["a", "b"], index: 1 });
});

test("an empty id (nothing selected) is not a visit", () => {
  const h = visit(emptyHistory, "a");
  assert.equal(visit(h, ""), h);
});

test("back then forward returns to where you were", () => {
  const h = ["a", "b", "c"].reduce(visit, emptyHistory);
  const back = step(h, -1, all)!;
  assert.equal(back.target, "b");
  const fwd = step(back.history, 1, all)!;
  assert.equal(fwd.target, "c");
  assert.deepEqual(fwd.history, h);
});

test("visiting after going back drops the forward entries", () => {
  const h = ["a", "b", "c"].reduce(visit, emptyHistory);
  const back = step(step(h, -1, all)!.history, -1, all)!.history; // at a
  const v = visit(back, "d");
  assert.deepEqual(v, { entries: ["a", "d"], index: 1 });
  assert.equal(step(v, 1, all), null);
});

test("arriving through history is not a visit: the history is unchanged by selecting the target", () => {
  const h = ["a", "b", "c"].reduce(visit, emptyHistory);
  const back = step(h, -1, all)!;
  assert.equal(visit(back.history, back.target), back.history);
});

test("a deleted note is skipped over in both directions", () => {
  const h = ["a", "b", "c", "d"].reduce(visit, emptyHistory);
  const exists = (id: string) => id !== "c" && id !== "b";
  const back = step(h, -1, exists)!;
  assert.equal(back.target, "a");
  assert.equal(step(back.history, 1, exists)!.target, "d");
});

test("when every note in a direction is gone, nothing moves", () => {
  const h = ["a", "b", "c"].reduce(visit, emptyHistory);
  assert.equal(step(h, -1, (id) => id === "c"), null);
});

test("stepping never lands on the note already open", () => {
  const h = ["a", "b", "a"].reduce(visit, emptyHistory);
  assert.equal(step(h, -1, (id) => id !== "b"), null);
});

test(`history keeps the newest ${NAV_HISTORY_LIMIT} entries`, () => {
  let h: NavHistory = emptyHistory;
  for (let i = 0; i < NAV_HISTORY_LIMIT + 50; i++) h = visit(h, `n${i}`);
  assert.equal(h.entries.length, NAV_HISTORY_LIMIT);
  assert.equal(h.entries[0], "n50");
  assert.equal(h.index, NAV_HISTORY_LIMIT - 1);
});

// ---------------------------------------------------------------------------------------
// Part 1: every sequence of operations against a reference model

/** A browser's history written the other way round: a back stack, a current page, a forward stack. */
class Reference {
  back: string[] = [];
  current: string | null = null;
  fwd: string[] = [];
  visit(id: string) {
    if (id === this.current) return;
    if (this.current !== null) this.back.push(this.current);
    this.current = id;
    this.fwd = [];
  }
  move(dir: -1 | 1, exists: (id: string) => boolean): string | null {
    const saved = { back: [...this.back], current: this.current, fwd: [...this.fwd] };
    const from = this.current;
    const src = dir < 0 ? this.back : this.fwd;
    const dst = dir < 0 ? this.fwd : this.back;
    while (src.length) {
      dst.push(this.current!);
      this.current = src.pop()!;
      if (this.current !== from && exists(this.current)) return this.current;
    }
    Object.assign(this, saved);
    return null;
  }
}

type Op = "vA" | "vB" | "vC" | "back" | "fwd" | "delA" | "delB";
const OPS: Op[] = ["vA", "vB", "vC", "back", "fwd", "delA", "delB"];

test("matches a browser's back/forward behaviour for every sequence of 7 operations (823,543 sequences)", () => {
  const seq: Op[] = [];
  let checked = 0;
  function run() {
    let h: NavHistory = emptyHistory;
    const ref = new Reference();
    const gone = new Set<string>();
    const exists = (id: string) => !gone.has(id);
    for (const op of seq) {
      if (op.startsWith("v")) {
        const id = op.slice(1);
        if (gone.has(id)) continue; // a deleted note cannot be selected
        h = visit(h, id);
        ref.visit(id);
      } else if (op === "back" || op === "fwd") {
        const dir = op === "back" ? -1 : 1;
        const got = step(h, dir, exists);
        const want = ref.move(dir, exists);
        assert.equal(got?.target ?? null, want, `${seq.join(" ")}: ${op}`);
        if (got) {
          assert.ok(exists(got.target), "never lands on a deleted note");
          h = got.history;
        }
      } else {
        gone.add(op.slice(3));
      }
      // Invariants after every operation
      assert.equal(h.entries[h.index] ?? null, ref.current, `${seq.join(" ")}: current`);
      assert.ok(h.index >= -1 && h.index < h.entries.length);
      for (let i = 1; i < h.entries.length; i++) assert.notEqual(h.entries[i], h.entries[i - 1], "no adjacent duplicates");
    }
    checked++;
  }
  function gen(depth: number) {
    if (depth === 0) { run(); return; }
    for (const op of OPS) { seq.push(op); gen(depth - 1); seq.pop(); }
  }
  gen(7);
  assert.equal(checked, 7 ** 7);
});

// ---------------------------------------------------------------------------------------
// Part 2: history across modes, through the state machine

const press = (name: string): KeyLike => {
  const parts = name.split("+");
  const key = parts.pop()!;
  return {
    key, code: key.length === 1 && /[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : key === "[" ? "BracketLeft" : key === "]" ? "BracketRight" : key,
    shiftKey: parts.includes("Shift"), metaKey: parts.includes("Cmd"), ctrlKey: parts.includes("Ctrl"), altKey: false,
  };
};

/**
 * A small model of the app: four notes in list order, a selection, a mode and a history,
 * driven only through `resolveKey` and `nextMode`. Search here does not filter, so every
 * note stays reachable; `c` creates a note at the top and selects it, like the app.
 */
interface Sim {
  mode: Mode;
  list: string[];
  selected: string;
  history: NavHistory;
  substituteOpen: boolean;
  created: number;
}

const KEYS = ["j", "k", "/", "Escape", "e", "Cmd+[", "Cmd+]", "c", "Shift+Backspace", "Enter"];

function apply(s: Sim, name: string): { sim: Sim; cmd: string | null; target?: string } {
  const ks: KeyState = {
    mode: s.mode, overlay: null, prefix: null, escPending: false,
    // In search the tag dropdown is open with a row highlighted, so Shift+Backspace substitutes.
    searchDropdown: { open: s.mode === "search", highlighted: s.mode === "search" },
    editorDropdown: { open: false, highlighted: false },
    editorHasHistory: true,
  };
  const cmd = resolveKey(ks, press(name));
  if (!cmd) return { sim: s, cmd: null };
  let { list, selected, history, created } = s;
  let target: string | undefined;
  const select = (id: string) => { selected = id; history = visit(history, id); };
  switch (cmd.type) {
    case "next": case "prev": {
      const i = list.indexOf(selected) + (cmd.type === "next" ? 1 : -1);
      if (list[i]) select(list[i]);
      break;
    }
    case "compose": {
      const id = `new${++created}`;
      list = [id, ...list];
      select(id);
      break;
    }
    case "history": {
      const r = step(history, cmd.dir, (id) => list.includes(id));
      if (!r) return { sim: s, cmd: "history-none" };
      history = r.history;
      selected = r.target;
      target = r.target;
      break;
    }
  }
  const mode = nextMode(s.mode, cmd, !!selected);
  return { sim: { mode, list, selected, history, created, substituteOpen: mode === "substitute" }, cmd: cmd.type, target };
}

test("history across every mode: every key sequence of length 6 keeps mode, selection, focus and history consistent", () => {
  const start: Sim = {
    mode: "idle", list: ["a", "b", "c", "d"], selected: "a",
    history: visit(emptyHistory, "a"), substituteOpen: false, created: 0,
  };
  let sequences = 0;
  let historyMoves = 0;
  const fromModes = new Set<Mode>();
  const path: string[] = [];

  function walk(s: Sim, depth: number) {
    if (depth === 0) { sequences++; return; }
    for (const k of KEYS) {
      const { sim, cmd, target } = apply(s, k);
      const where = `${path.join(" ")} ${k}`;
      if (cmd === "history") {
        historyMoves++;
        fromModes.add(s.mode);
        // ⌘[ / ⌘] open the target for editing from any mode, with focus in the editor.
        assert.equal(sim.mode, "editing", where);
        assert.equal(focusFor(sim.mode), "editor", where);
        assert.equal(sim.selected, target, where);
        assert.ok(sim.list.includes(sim.selected), `${where}: target exists`);
        // …and moving through history is not a visit: the opposite step goes straight back.
        const back = step(sim.history, k === "Cmd+[" ? 1 : -1, (id) => sim.list.includes(id));
        assert.equal(back?.target, s.selected, `${where}: the opposite step returns`);
      }
      if (cmd === "history-none") {
        assert.deepEqual(sim, s, `${where}: nowhere to go changes nothing, not even the mode`);
      }
      // The current history entry is always the selected note.
      assert.equal(sim.history.entries[sim.history.index], sim.selected, where);
      path.push(k);
      walk(sim, depth - 1);
      path.pop();
    }
  }
  walk(start, 6);
  assert.equal(sequences, KEYS.length ** 6);
  assert.ok(historyMoves > 10_000);
  assert.deepEqual([...fromModes].sort(), ["editing", "idle", "search", "substitute"],
    "history was exercised from every mode");
});

test("Ctrl+[ and Ctrl+] are not history (Ctrl+[ is Escape on some keyboards); only Cmd is", () => {
  for (const mode of ["idle", "editing", "search", "substitute"] as Mode[]) {
    const ks: KeyState = {
      mode, overlay: null, prefix: null, escPending: false,
      searchDropdown: { open: false, highlighted: false },
      editorDropdown: { open: false, highlighted: false }, editorHasHistory: false,
    };
    assert.equal(resolveKey(ks, press("Ctrl+["))?.type ?? null, null, mode);
    assert.equal(resolveKey(ks, press("Cmd+["))?.type, "history", mode);
  }
});

test("an open overlay blocks history: ⌘[ never leaves a dialog for the editor", () => {
  for (const overlay of ["help", "deleteConfirm", "taskMove", "attachments"] as const) {
    const ks: KeyState = {
      mode: "idle", overlay, prefix: null, escPending: false,
      searchDropdown: { open: false, highlighted: false },
      editorDropdown: { open: false, highlighted: false }, editorHasHistory: false,
    };
    assert.notEqual(resolveKey(ks, press("Cmd+["))?.type, "history", overlay);
  }
});
