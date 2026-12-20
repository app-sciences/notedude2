import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveKey, nextMode, focusFor, PREFIX_COMMANDS, TASK_FILTERS,
  type KeyState, type KeyLike, type Mode, type Overlay, type Prefix, type Command, type CommandType,
} from "./keymap.ts";

/*
 * Exhaustive tests for the mode state machine (spec: Application States, State Transitions,
 * Keyboard Shortcuts, Tag Search Keyboard Shortcuts, Task-Move Overlay).
 *
 * The core check walks every mode against a universe of key presses — every letter, digit,
 * symbol and named key, under every modifier combination — and requires each press to
 * resolve to exactly what the binding table below says, and everything not in the table to
 * resolve to nothing. A shortcut added to the code but not to the table, or available in a
 * mode it should not be, fails here.
 */

// ---------------------------------------------------------------------------------------
// Key universe

const LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");
const DIGITS = "0123456789".split("");
const US_SHIFTED_DIGITS: Record<string, string> = {
  "1": "!", "2": "@", "3": "#", "4": "$", "5": "%", "6": "^", "7": "&", "8": "*", "9": "(", "0": ")",
};
const SYMBOLS: Array<{ key: string; shifted: string; code: string }> = [
  { key: "/", shifted: "?", code: "Slash" },
  { key: "[", shifted: "{", code: "BracketLeft" },
  { key: "]", shifted: "}", code: "BracketRight" },
  { key: ",", shifted: "<", code: "Comma" },
  { key: ".", shifted: ">", code: "Period" },
  { key: "-", shifted: "_", code: "Minus" },
  { key: "=", shifted: "+", code: "Equal" },
  { key: ";", shifted: ":", code: "Semicolon" },
  { key: "'", shifted: '"', code: "Quote" },
  { key: "`", shifted: "~", code: "Backquote" },
];
const NAMED = ["Escape", "Enter", "Tab", "Backspace", "Delete", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "Home", "End"];
const NAMED_CODES: Record<string, string> = { " ": "Space" };

type Mods = { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; altKey: boolean };
const MOD_COMBOS: Mods[] = [];
for (const shiftKey of [false, true]) for (const metaKey of [false, true])
  for (const ctrlKey of [false, true]) for (const altKey of [false, true])
    MOD_COMBOS.push({ shiftKey, metaKey, ctrlKey, altKey });

function universe(): KeyLike[] {
  const out: KeyLike[] = [];
  for (const m of MOD_COMBOS) {
    for (const l of LETTERS) out.push({ ...m, key: m.shiftKey ? l.toUpperCase() : l, code: `Key${l.toUpperCase()}` });
    for (const d of DIGITS) out.push({ ...m, key: m.shiftKey ? US_SHIFTED_DIGITS[d] : d, code: `Digit${d}` });
    for (const s of SYMBOLS) out.push({ ...m, key: m.shiftKey ? s.shifted : s.key, code: s.code });
    for (const n of NAMED) out.push({ ...m, key: n, code: NAMED_CODES[n] ?? n });
  }
  return out;
}
const ALL_KEYS = universe();

/** A readable, unique name for a press: modifiers in a fixed order, then the key. */
function sig(e: KeyLike): string {
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Cmd");
  let name = e.key;
  if (e.code.startsWith("Key")) name = e.code.slice(3);
  else if (e.code.startsWith("Digit")) name = e.code.slice(5);
  else if (e.key === " ") name = "Space";
  else if (/^[a-z]$/.test(e.key)) name = e.key.toUpperCase();
  return [...parts, name].join("+");
}

/** Canonical order for a written name: "Shift+Mod+A" and "Ctrl+Shift+A" style names agree with `sig`. */
function canon(name: string): string {
  const parts = name.split("+");
  const base = parts.pop()!;
  const order = ["Ctrl", "Alt", "Shift", "Cmd"];
  return [...order.filter((m) => parts.includes(m)), base].join("+");
}

/** Build a press from a name like "Shift+Cmd+A", "Escape", "Shift+?". */
function press(name: string): KeyLike {
  const found = ALL_KEYS.find((e) => sig(e) === canon(name));
  if (!found) throw new Error(`no such press in the universe: ${name}`);
  return found;
}

const state = (over: Partial<KeyState> = {}): KeyState => ({
  mode: "idle", overlay: null, prefix: null, escPending: false,
  searchDropdown: { open: false, highlighted: false },
  editorDropdown: { open: false, highlighted: false },
  editorHasHistory: false,
  ...over,
});

const type = (s: KeyState, name: string | KeyLike) =>
  resolveKey(s, typeof name === "string" ? press(name) : name)?.type ?? null;

// ---------------------------------------------------------------------------------------
// Binding tables: the spec's Keyboard Shortcuts table, one per mode. "Cmd" and "Ctrl" both
// appear because the spec binds `Cmd/Ctrl` on every chord except ⌘[ / ⌘].

type Table = Record<string, CommandType>;
const both = (chord: string, t: CommandType): Table =>
  ({ [chord.replace("Mod", "Cmd")]: t, [chord.replace("Mod", "Ctrl")]: t });

/** Bound in every mode with no overlay open. */
const GLOBAL: Table = {
  ...both("Mod+/", "help"),
  // ⌘[ / ⌘] navigation history (#169 lists it as a way into Editing). Cmd only.
  "Cmd+[": "history",
  "Cmd+]": "history",
  // ⌘/ with Shift is ⌘? on a US layout: not bound.
};

const IDLE: Table = {
  ...GLOBAL,
  C: "compose",
  "Shift+C": "composeClean",
  E: "edit",
  I: "edit",
  ...both("Mod+C", "copyNote"),
  ...both("Shift+Mod+A", "selectAllNote"),
  "/": "search",
  J: "next",
  ArrowDown: "next",
  K: "prev",
  ArrowUp: "prev",
  Escape: "escape",
  // Shift with a named key is still that key (Shift+↓ moves, Shift+Esc is Esc).
  "Shift+Escape": "escape",
  "Shift+ArrowDown": "next",
  "Shift+ArrowUp": "prev",
  T: "armPrefix",
  D: "armPrefix",
  L: "armPrefix",
  R: "armPrefix",
  P: "pin",
  "Shift+P": "tagPin",
  "Shift+?": "help",
  "Shift+D": "donate",
  "Shift+Y": "archive",
  Z: "undo",
  "Shift+Z": "redo",
  "Shift+E": "export",
  "Shift+I": "import",
  O: "openAttachment",
  // Raw Markdown toggle (#12): bare `m`, and ⇧⌘M where the browser lets the page have it.
  M: "toggleSource",
  ...both("Shift+Mod+M", "toggleSource"),
  // `1`–`9` jump to the nth note (9 = last).
  ...Object.fromEntries("123456789".split("").map((d) => [d, "selectNth" as CommandType])),
};

const EDITING_BASE: Table = {
  ...GLOBAL,
  Escape: "exitEditing",
  ...both("Mod+Enter", "exitEditing"),
  ...both("Mod+Z", "appUndo"),
  ...both("Shift+Mod+Z", "appUndo"),
  ...both("Alt+Mod+1", "heading"),
  ...both("Alt+Mod+2", "heading"),
  ...both("Alt+Mod+3", "heading"),
  ...both("Alt+Mod+0", "body"),
  ...both("Shift+Mod+7", "list"),
  ...both("Shift+Mod+8", "list"),
  ...both("Shift+Mod+9", "list"),
  ...both("Shift+Mod+L", "task"),
  ...both("Shift+Mod+T", "task"),
  ...both("Shift+Mod+I", "task"),
  ...both("Shift+Mod+D", "task"),
  ...both("Shift+Mod+A", "attach"),
  Tab: "indent",
  "Shift+Tab": "indent",
  Enter: "continueList",
};
const EDITING: Table = withModifierVariants(EDITING_BASE, ["Escape"]);

// Enter and Esc with modifiers are still Enter and Esc to the search box.
const SEARCH_BASE: Table = { ...GLOBAL, Enter: "applyFilter", Escape: "keepFilter" };

const SEARCH = (): Table => anyMods(anyMods(SEARCH_BASE, "Enter", "applyFilter"), "Escape", "keepFilter");

const SUBSTITUTE: Table = {
  ...GLOBAL,
  Escape: "cancelSubstitute",
  ArrowDown: "substituteTagMove",
  ArrowUp: "substituteTagMove",
  Enter: "applySubstitution",
};

/** Expand a table so that every modifier variant of Enter / Escape / arrows that the code treats alike is listed. */
function withModifierVariants(t: Table, keys: string[]): Table {
  const out = { ...t };
  for (const e of ALL_KEYS) {
    const s = sig(e);
    const bare = s.split("+").pop()!;
    const has = Object.keys(out).some((k) => canon(k) === s);
    if (keys.includes(bare) && !has && bare in t) out[s] = t[bare];
  }
  return out;
}

/** Bind a named key under every modifier combination, replacing what the table had. */
function anyMods(t: Table, bare: string, cmd: CommandType): Table {
  const out: Table = Object.fromEntries(Object.entries(t).filter(([k]) => canon(k).split("+").pop() !== bare));
  for (const e of ALL_KEYS) if (sig(e).split("+").pop() === bare) out[sig(e)] = cmd;
  return out;
}

/** Bind a named key bare and with Shift only (Ctrl, Alt and Cmd variants stay as the table had them). */
function plainMods(t: Table, bare: string, cmd: CommandType): Table {
  return { ...t, [bare]: cmd, [`Shift+${bare}`]: cmd };
}

function assertTable(s: KeyState, raw: Table, label: string) {
  const table: Table = Object.fromEntries(Object.entries(raw).map(([k, v]) => [canon(k), v]));
  for (const k of Object.keys(table)) {
    assert.ok(ALL_KEYS.some((e) => sig(e) === k), `${label}: table names ${k}, which is not in the key universe`);
  }
  const wrong: string[] = [];
  for (const e of ALL_KEYS) {
    const got = resolveKey(s, e)?.type ?? null;
    const want = table[sig(e)] ?? null;
    if (got !== want) wrong.push(`${sig(e)} (key ${JSON.stringify(e.key)}): got ${got}, want ${want}`);
  }
  assert.deepEqual(wrong, [], `${label}: ${wrong.length} presses resolve wrongly`);
}

// ---------------------------------------------------------------------------------------
// Every mode × every key

test("Idle: every key press resolves exactly as the shortcut table says, and nothing else is bound", () => {
  assertTable(state(), IDLE, "idle");
});

test("Idle: the second Esc within the double-press window clears the filter instead", () => {
  assertTable(state({ escPending: true }), { ...IDLE, Escape: "clearFilter", "Shift+Escape": "clearFilter" }, "idle, Esc pending");
});

test("Editing: only exit, formatting, list and global chords are intercepted; every other key types", () => {
  assertTable(state({ mode: "editing" }), EDITING, "editing");
});

test("Editing: Esc leaves the editor whatever modifiers are held, so the editor is never a trap (#175)", () => {
  for (const e of ALL_KEYS.filter((x) => x.key === "Escape")) {
    assert.equal(type(state({ mode: "editing" }), e), "exitEditing", sig(e));
  }
});

test("Editing: once the textarea has its own history, ⌘Z / ⇧⌘Z are left to the browser", () => {
  const t = { ...EDITING };
  for (const k of ["Cmd+Z", "Ctrl+Z", "Shift+Cmd+Z", "Shift+Ctrl+Z"]) delete t[k];
  assertTable(state({ mode: "editing", editorHasHistory: true }), t, "editing with history");
});

test("Editing: the tag-completion dropdown takes plain arrows and Esc, and Enter only with a row highlighted", () => {
  const open = anyMods(plainMods(plainMods(EDITING, "ArrowDown", "editorTagNext"), "ArrowUp", "editorTagPrev"), "Escape", "editorTagDismiss");
  assertTable(state({ mode: "editing", editorDropdown: { open: true, highlighted: false } }), open, "editor dropdown");
  const picked = anyMods(open, "Enter", "editorTagPick");
  assertTable(state({ mode: "editing", editorDropdown: { open: true, highlighted: true } }), picked, "editor dropdown, highlighted");
});

test("Search: only Enter, Esc and global chords are intercepted; every other key types into the query", () => {
  assertTable(state({ mode: "search" }), SEARCH(), "search");
});

test("Search: Esc Esc clears the filter", () => {
  assertTable(state({ mode: "search", escPending: true }), anyMods(SEARCH(), "Escape", "clearFilter"), "search, Esc pending");
});

test("Search: the tag dropdown takes arrows and Esc; Enter and Shift+Backspace need a highlighted tag", () => {
  const open = anyMods(plainMods(plainMods(SEARCH(), "ArrowDown", "searchTagMove"), "ArrowUp", "searchTagMove"), "Escape", "searchTagDismiss");
  assertTable(state({ mode: "search", searchDropdown: { open: true, highlighted: false } }), open, "search dropdown");
  const hl = anyMods(open, "Enter", "searchTagInsert");
  for (const e of ALL_KEYS) if (e.key === "Backspace" && e.shiftKey) hl[sig(e)] = "openSubstitute";
  assertTable(state({ mode: "search", searchDropdown: { open: true, highlighted: true } }), hl, "search dropdown, highlighted");
});

test("Tag substitution: Esc cancels, arrows pick, Enter applies; every other key types the replacement", () => {
  const sub = (enter: CommandType) => anyMods(plainMods(plainMods(anyMods(SUBSTITUTE, "Escape", "cancelSubstitute"),
    "ArrowDown", "substituteTagMove"), "ArrowUp", "substituteTagMove"), "Enter", enter);
  assertTable(state({ mode: "substitute" }), sub("applySubstitution"), "substitute");
  const filled = sub("substituteFill");
  assertTable(state({ mode: "substitute", searchDropdown: { open: true, highlighted: true } }), filled, "substitute, highlighted");
});

// ---------------------------------------------------------------------------------------
// Overlays are modal

const MODES: Mode[] = ["idle", "editing", "search", "substitute"];

test("the help overlay takes every key in every mode, before any shortcut", () => {
  for (const mode of MODES) for (const e of ALL_KEYS) {
    assert.equal(resolveKey(state({ mode, overlay: "help" }), e)?.type, "helpKey", `${mode} ${sig(e)}`);
  }
});

test("the delete confirmation accepts only Enter and Esc and swallows everything else (#195)", () => {
  for (const e of ALL_KEYS) {
    const want = e.key === "Enter" ? "confirmDelete" : e.key === "Escape" ? "cancelDelete" : "swallow";
    assert.equal(type(state({ overlay: "deleteConfirm" }), e), want, sig(e));
  }
});

for (const overlay of ["taskMove", "attachments"] as Overlay[]) {
  test(`the ${overlay} overlay navigates with j/k/arrows, picks with Enter, closes with Esc, and swallows the rest`, () => {
    for (const e of ALL_KEYS) {
      const want = e.key === "Escape" ? "overlayClose"
        : e.key === "j" || e.key === "ArrowDown" ? "overlayNext"
        : e.key === "k" || e.key === "ArrowUp" ? "overlayPrev"
        : e.key === "Enter" ? "overlayPick" : "swallow";
      assert.equal(type(state({ overlay }), e), want, sig(e));
    }
  });
}

test("an overlay never lets a key reach the mode underneath, even with a prefix armed", () => {
  const overlays: Overlay[] = ["help", "deleteConfirm", "taskMove", "attachments"];
  const modeOnly = new Set<CommandType>(Object.values({ ...IDLE, ...EDITING, ...SEARCH(), ...SUBSTITUTE }));
  for (const overlay of overlays) for (const prefix of [null, "t", "d"] as Prefix[]) for (const e of ALL_KEYS) {
    const got = type(state({ overlay, prefix }), e)!;
    assert.ok(!modeOnly.has(got), `${overlay} ${prefix} ${sig(e)} reached the mode as ${got}`);
  }
});

// ---------------------------------------------------------------------------------------
// Two-key chords (Tag Search Keyboard Shortcuts, d d, d m, l l, r r)

const CHORDS: Record<Exclude<Prefix, null>, Record<string, CommandType>> = {
  t: { I: "taskFilter", T: "taskFilter", N: "taskFilter", L: "taskFilter", D: "taskFilter", M: "openTaskMove" },
  d: { D: "requestDelete", M: "toggleTheme" },
  l: { L: "logout" },
  r: { R: "reportIssue" },
};

for (const prefix of ["t", "d", "l", "r"] as const) {
  test(`after ${prefix}, the next bare key completes the chord or cancels it silently, and does nothing else`, () => {
    const s = state({ prefix });
    for (const e of ALL_KEYS) {
      const name = sig(e);
      const got = type(s, e);
      if (e.metaKey || e.ctrlKey || e.altKey) {
        // Chords with modifiers are not part of the prefix: they keep their Idle meaning.
        assert.equal(got, type(state(), e), `${prefix} then ${name}`);
      } else {
        assert.equal(got, CHORDS[prefix][name] ?? "cancelPrefix", `${prefix} then ${name}`);
        assert.ok(PREFIX_COMMANDS.has(got!), `${prefix} then ${name} must disarm the prefix`);
      }
    }
  });
}

test("t then i/t/n/l/d applies the matching #tasks-* filter", () => {
  for (const [k, tag] of Object.entries(TASK_FILTERS)) {
    assert.deepEqual(resolveKey(state({ prefix: "t" }), press(k.toUpperCase())), { type: "taskFilter", tag });
  }
});

test("a prefix only arms from Idle: t, d, l, r type in the editor and the search box", () => {
  for (const mode of ["editing", "search", "substitute"] as Mode[]) for (const k of ["T", "D", "L", "R"]) {
    assert.equal(type(state({ mode }), k), null, `${mode} ${k}`);
  }
});

test("Shift+D during a pending d cancels the chord instead of opening the donate page", () => {
  assert.equal(type(state({ prefix: "d" }), "Shift+D"), "cancelPrefix");
});

// ---------------------------------------------------------------------------------------
// Topics mode (#345; spec: Topics mode). Only in builds with NEXT_PUBLIC_TOPICS, for a
// signed-in account: `topics` is "off" otherwise, which is also the default.

/** Idle while the Notes list shows and Topics is available: the two switch keys join. */
const IDLE_TOPICS_AVAILABLE: Table = { ...IDLE, "Shift+N": "showNotes", "Shift+T": "showTopics" };

/** Idle while the Topics list shows. Note-only keys are gone; the page cursor and source keys join. */
const IDLE_TOPICS_LIST: Table = (() => {
  const noteOnly = new Set<CommandType>([
    "edit", "copyNote", "selectAllNote", "pin", "tagPin", "archive", "undo", "redo",
    "openAttachment", "toggleSource",
  ]);
  const t: Table = Object.fromEntries(Object.entries(IDLE_TOPICS_AVAILABLE).filter(([, v]) => !noteOnly.has(v)));
  return { ...t, "Shift+J": "lineNext", "Shift+K": "linePrev", O: "openSource", "Shift+O": "toggleTopics" };
})();

test("Topics off (the default): Shift+N, Shift+T, Shift+J, Shift+K and Shift+O do nothing", () => {
  for (const k of ["Shift+N", "Shift+T", "Shift+J", "Shift+K", "Shift+O"]) {
    assert.equal(type(state(), k), null, k);
    assert.equal(type(state({ topics: "off" }), k), null, k);
  }
  assertTable(state({ topics: "off" }), IDLE, "idle, Topics off");
});

test("Topics available, Notes list: only Shift+N and Shift+T are added", () => {
  assertTable(state({ topics: "notes" }), IDLE_TOPICS_AVAILABLE, "idle, Notes list");
});

test("Topics list: note-only keys do nothing; Shift+J / Shift+K, o and Shift+O are bound", () => {
  assertTable(state({ topics: "topics" }), IDLE_TOPICS_LIST, "idle, Topics list");
  assertTable(
    state({ topics: "topics", escPending: true }),
    { ...IDLE_TOPICS_LIST, Escape: "clearFilter", "Shift+Escape": "clearFilter" },
    "idle, Topics list, Esc pending",
  );
});

test("Topics list: t then m and d then d cancel (no note to move or delete); the other chords work", () => {
  const topicsChords: typeof CHORDS = {
    t: { I: "taskFilter", T: "taskFilter", N: "taskFilter", L: "taskFilter", D: "taskFilter" },
    d: { M: "toggleTheme" },
    l: { L: "logout" },
    r: { R: "reportIssue" },
  };
  for (const prefix of ["t", "d", "l", "r"] as const) {
    const s = state({ topics: "topics", prefix });
    for (const e of ALL_KEYS) {
      if (e.metaKey || e.ctrlKey || e.altKey) continue;
      const got = type(s, e);
      assert.equal(got, topicsChords[prefix][sig(e)] ?? "cancelPrefix", `Topics list: ${prefix} then ${sig(e)}`);
    }
  }
});

test("Topics keys never reach the editor, the search box or the substitution prompt", () => {
  const variants: Partial<KeyState>[] = [
    { mode: "editing" }, { mode: "editing", editorHasHistory: true },
    { mode: "editing", editorDropdown: { open: true, highlighted: true } },
    { mode: "search" }, { mode: "search", escPending: true },
    { mode: "search", searchDropdown: { open: true, highlighted: true } },
    { mode: "substitute" }, { mode: "substitute", searchDropdown: { open: true, highlighted: true } },
  ];
  for (const topics of ["notes", "topics"] as const) for (const v of variants) for (const e of ALL_KEYS) {
    assert.deepEqual(resolveKey(state({ ...v, topics }), e), resolveKey(state(v), e), `${JSON.stringify(v)} ${topics} ${sig(e)}`);
  }
});

test("Caps Lock: N, T, J, K and O without Shift never switch lists or move the cursor", () => {
  for (const topics of ["notes", "topics"] as const) for (const k of ["N", "T", "J", "K", "O"]) {
    const got = type(state({ topics }), { key: k, code: `Key${k}`, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false });
    assert.equal(got, null, `${topics} ${k}`);
  }
});

test("the turn-Topics-off confirmation accepts only Enter and Esc and swallows everything else", () => {
  const s = state({ topics: "topics", overlay: "topicsOff" });
  for (const e of ALL_KEYS) {
    const want = e.key === "Enter" ? "confirmTopicsOff" : e.key === "Escape" ? "cancelTopicsOff" : "swallow";
    assert.equal(type(s, e), want, sig(e));
  }
});

// ---------------------------------------------------------------------------------------
// Rules that cut across the table

test("Caps Lock: Y without Shift still archives; other capitals without Shift do nothing (#232, #295)", () => {
  assert.equal(type(state(), { key: "Y", code: "KeyY", shiftKey: false, metaKey: false, ctrlKey: false, altKey: false }), "archive");
  for (const k of ["C", "P", "Z", "E", "I"]) {
    assert.equal(type(state(), { key: k, code: `Key${k}`, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false }), null, k);
  }
});

test("Shift+Y on a non-Latin layout archives by its physical key", () => {
  assert.equal(type(state(), { key: "Н", code: "KeyY", shiftKey: true, metaKey: false, ctrlKey: false, altKey: false }), "archive");
});

test("bare-key Idle shortcuts never fire with Cmd, Ctrl or Alt held unless that chord is bound (#211)", () => {
  const idle: Table = Object.fromEntries(Object.entries(IDLE).map(([k, v]) => [canon(k), v]));
  for (const name of Object.keys(idle)) {
    if (/Cmd|Ctrl|Alt/.test(name)) continue;
    for (const mod of ["Cmd", "Ctrl", "Alt"]) {
      const chord = canon(`${mod}+${name}`);
      const e = ALL_KEYS.find((x) => sig(x) === chord);
      if (!e) continue;
      assert.equal(type(state(), e), idle[chord] ?? null, `${chord} must not trigger ${idle[name]}`);
    }
  }
});

test("Enter never switches modes from Idle (#155)", () => {
  for (const e of ALL_KEYS.filter((x) => x.key === "Enter")) {
    const c = resolveKey(state(), e);
    assert.equal(nextMode("idle", c ?? { type: "swallow" }), "idle", sig(e));
  }
});

test("Editing: no printable key without Cmd or Ctrl is intercepted, so typing is never eaten", () => {
  for (const e of ALL_KEYS.filter((x) => x.key.length === 1 && !x.metaKey && !x.ctrlKey)) {
    assert.equal(type(state({ mode: "editing" }), e), null, sig(e));
  }
});

test("Search and substitution: no printable key without Cmd or Ctrl is intercepted", () => {
  for (const mode of ["search", "substitute"] as Mode[]) {
    for (const e of ALL_KEYS.filter((x) => x.key.length === 1 && !x.metaKey && !x.ctrlKey)) {
      assert.equal(type(state({ mode }), e), null, `${mode} ${sig(e)}`);
    }
  }
});

// ---------------------------------------------------------------------------------------
// Transitions and focus (State Transitions)

/** The spec's transition diagram, line by line. */
const TRANSITIONS: Array<[Mode, string, Mode, Partial<KeyState>?]> = [
  ["idle", "C", "editing"],
  ["idle", "Shift+C", "editing"],
  ["idle", "E", "editing"],
  ["idle", "I", "editing"],
  ["idle", "/", "search"],
  ["idle", "Escape", "idle", { escPending: true }],
  ["editing", "Escape", "idle"],
  ["editing", "Cmd+Enter", "idle"],
  ["editing", "Ctrl+Enter", "idle"],
  ["search", "Enter", "idle"],
  ["search", "Escape", "idle"],
  ["search", "Escape", "idle", { escPending: true }],
  ["search", "Shift+Backspace", "substitute", { searchDropdown: { open: true, highlighted: true } }],
  ["substitute", "Enter", "idle"],
  ["substitute", "Escape", "search"],
  // ⌘[ / ⌘] always select and land in Idle, even from Editing (#327, #328).
  ["idle", "Cmd+[", "idle"],
  ["search", "Cmd+]", "idle"],
  ["substitute", "Cmd+[", "idle"],
  ["editing", "Cmd+]", "idle"],
];

for (const [from, key, to, extra] of TRANSITIONS) {
  test(`${from} → ${key} → ${to}`, () => {
    const c = resolveKey(state({ mode: from, ...extra }), press(key));
    assert.ok(c, `${key} is bound in ${from}`);
    assert.equal(nextMode(from, c), to);
  });
}

test("leaving the window and the 15-minute timeout end Editing and nothing else (#187, #160)", () => {
  for (const mode of MODES) {
    assert.equal(nextMode(mode, { type: "windowBlur" }), mode === "editing" ? "idle" : mode);
    assert.equal(nextMode(mode, { type: "idleTimeout" }), mode === "editing" ? "idle" : mode);
  }
});

test("e / i with no note selected stays in Idle", () => {
  assert.equal(nextMode("idle", { type: "edit" }, false), "idle");
});

/** Every command any key can produce in a mode, and the mode it must leave the app in. */
const EXPECTED_EXIT: Record<Mode, Partial<Record<CommandType, Mode>>> = {
  idle: { compose: "editing", composeClean: "editing", edit: "editing", search: "search" },
  editing: { exitEditing: "idle", history: "idle" },
  search: { applyFilter: "idle", keepFilter: "idle", clearFilter: "idle", openSubstitute: "substitute", history: "idle" },
  substitute: { applySubstitution: "idle", cancelSubstitute: "search", history: "idle" },
};

test("every command reachable from every state leaves the app in the mode the spec says, and no other", () => {
  const variants: Partial<KeyState>[] = [
    {}, { escPending: true }, { prefix: "t" }, { prefix: "d" }, { prefix: "l" }, { prefix: "r" },
    { searchDropdown: { open: true, highlighted: true } }, { searchDropdown: { open: true, highlighted: false } },
    { editorDropdown: { open: true, highlighted: true } }, { editorHasHistory: true },
    { overlay: "help" }, { overlay: "deleteConfirm" }, { overlay: "taskMove" }, { overlay: "attachments" },
    { overlay: "topicsOff" }, { topics: "notes" }, { topics: "topics" }, { topics: "topics", prefix: "t" },
  ];
  let checked = 0;
  for (const mode of MODES) for (const v of variants) for (const e of ALL_KEYS) {
    const c: Command | null = resolveKey(state({ mode, ...v }), e);
    if (!c) continue;
    const want = EXPECTED_EXIT[mode][c.type] ?? mode;
    assert.equal(nextMode(mode, c), want, `${mode} ${JSON.stringify(v)} ${sig(e)} → ${c.type}`);
    checked++;
  }
  assert.ok(checked > 1000);
});

test("focus follows the mode: editor while editing, search box in search and substitution, app otherwise", () => {
  assert.equal(focusFor("idle"), "app");
  assert.equal(focusFor("editing"), "editor");
  assert.equal(focusFor("search"), "search");
  assert.equal(focusFor("substitute"), "search");
});

test("every transition lands focus where its target mode wants it", () => {
  for (const [from, key, to, extra] of TRANSITIONS) {
    const c = resolveKey(state({ mode: from, ...extra }), press(key))!;
    assert.equal(focusFor(nextMode(from, c)), focusFor(to), `${from} ${key}`);
  }
});

test("AltGr (Ctrl+Alt on Windows and Linux) types characters and is never a shortcut, in any mode", () => {
  // German layout: AltGr+7/8/9/0 type { [ ] }, AltGr+Q types @, AltGr+2 types ².
  const typed = [["7", "{"], ["8", "["], ["9", "]"], ["0", "}"], ["2", "²"], ["3", "³"]];
  for (const mode of MODES) for (const [d, ch] of typed) {
    const e = { key: ch, code: `Digit${d}`, shiftKey: false, metaKey: false, ctrlKey: true, altKey: true, altGraph: true };
    assert.equal(type(state({ mode }), e), null, `${mode} AltGr+${d}`);
  }
  // The same physical chord without AltGr is still the heading shortcut.
  assert.equal(type(state({ mode: "editing" }), "Ctrl+Alt+0"), "body");
});

test("an existing note becomes editable only with e or i: no other key enters Editing from any other state (#327)", () => {
  const variants: Partial<KeyState>[] = [
    {}, { escPending: true }, { prefix: "t" }, { prefix: "d" }, { prefix: "l" }, { prefix: "r" },
    { searchDropdown: { open: true, highlighted: true } }, { searchDropdown: { open: true, highlighted: false } },
    { overlay: "help" }, { overlay: "deleteConfirm" }, { overlay: "taskMove" }, { overlay: "attachments" },
    { overlay: "topicsOff" }, { topics: "notes" }, { topics: "topics" },
  ];
  const entered = new Map<string, Set<string>>();
  for (const mode of ["idle", "search", "substitute"] as Mode[]) for (const v of variants) for (const e of ALL_KEYS) {
    const c = resolveKey(state({ mode, ...v }), e);
    if (!c || nextMode(mode, c) !== "editing") continue;
    if (!entered.has(c.type)) entered.set(c.type, new Set());
    entered.get(c.type)!.add(`${mode}:${sig(e)}`);
  }
  // `edit` opens the selected note; `compose` / `composeClean` create a new one.
  assert.deepEqual([...entered.keys()].sort(), ["compose", "composeClean", "edit"]);
  assert.deepEqual([...entered.get("edit")!].sort(), ["idle:E", "idle:I"]);
  assert.deepEqual([...entered.get("compose")!].sort(), ["idle:C"]);
  assert.deepEqual([...entered.get("composeClean")!].sort(), ["idle:Shift+C"]);
});

test("Enter never enters Editing, in any state, with any modifiers", () => {
  for (const mode of ["idle", "search", "substitute"] as Mode[]) {
    for (const e of ALL_KEYS.filter((x) => x.key === "Enter")) {
      for (const v of [{}, { searchDropdown: { open: true, highlighted: true } }, { overlay: "taskMove" as Overlay }]) {
        const c = resolveKey(state({ mode, ...v }), e);
        if (c) assert.notEqual(nextMode(mode, c), "editing", `${mode} ${sig(e)} ${JSON.stringify(v)}`);
      }
    }
  }
});
