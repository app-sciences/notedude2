import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveKey, type KeyLike, type KeyState } from "./keymap.ts";
import { RESERVED, PLATFORMS, type Platform, type Reserved } from "./reservedShortcuts.ts";

/*
 * No app shortcut may collide with a chord the OS or Chrome reserves unless the collision is
 * a recorded decision below (#322; spec: Platforms and reserved shortcuts).
 *
 * Each reserved chord is pressed in every app state; if the app would act on it, it must be
 * listed in ACCEPTED with the reason. A browser-first chord (the page never sees it) may only
 * be accepted as a secondary binding.
 */

interface Accepted { reason: string; secondaryOnly?: boolean }

/** Keyed by `platform group:chord`, where the group is "mac" or "win/linux". */
const ACCEPTED: Record<string, Accepted> = {
  // Esc is the primary key in every mode, and the editor must never trap the user, so Esc is
  // honoured whatever modifiers are held. When the OS or Chrome takes a modified Esc first,
  // plain Esc still works.
  "mac:Alt+Cmd+Escape": { reason: "Esc tolerates modifiers; macOS force-quit wins, plain Esc still works", secondaryOnly: true },
  "win/linux:Ctrl+Shift+Escape": { reason: "Esc tolerates modifiers; Windows Task Manager wins, plain Esc still works", secondaryOnly: true },
  "win/linux:Shift+Escape": { reason: "Esc tolerates modifiers; if Chrome's Task Manager opens, plain Esc still works", secondaryOnly: true },

  // Copy and undo: the app's versions defer to the native ones (#231, #212).
  "mac:Cmd+C": { reason: "Copies the whole note only in Idle with no text selected; otherwise native copy runs (#231)" },
  "win/linux:Ctrl+C": { reason: "Copies the whole note only in Idle with no text selected; otherwise native copy runs (#231)" },
  "mac:Cmd+Z": { reason: "Only until the user types in a freshly opened editor, then native undo (#212)" },
  "mac:Shift+Cmd+Z": { reason: "Only until the user types in a freshly opened editor, then native redo (#212)" },
  "win/linux:Ctrl+Z": { reason: "Only until the user types in a freshly opened editor, then native undo (#212)" },
  "win/linux:Ctrl+Shift+Z": { reason: "Only until the user types in a freshly opened editor, then native redo (#212)" },

  // History: inside the app, Chrome's back/forward would leave the app; the app's own history
  // is what the user wants there.
  "mac:Cmd+[": { reason: "App note history (#321) replaces leaving the page while the app has focus" },
  "mac:Cmd+]": { reason: "App note history (#321) replaces leaving the page while the app has focus" },
  "win/linux:Ctrl+K": { reason: "Command menu (#312), as ⌘K on Mac; Chrome's search-from-anywhere stays in the address bar and its menu" },
  "win/linux:Alt+ArrowLeft": { reason: "App note history back on Windows/Linux (#328), as ⌘[ on Mac; Chrome's Back would leave the app" },
  "win/linux:Alt+ArrowRight": { reason: "App note history forward on Windows/Linux (#328), as ⌘] on Mac; Chrome's Forward would leave the app" },

  // Checklist and formatting chords, taken only while editing (spec: Checklists).
  "mac:Shift+Cmd+D": { reason: "Done checkbox, only while editing; bookmark-all-tabs is rarely needed there" },
  "win/linux:Ctrl+Shift+D": { reason: "Done checkbox, only while editing; bookmark-all-tabs is rarely needed there" },
  "mac:Shift+Cmd+I": { reason: "In-progress checkbox, only while editing; replaces Email page link there" },
  "win/linux:Ctrl+Shift+I": { reason: "In-progress checkbox, only while editing; DevTools stays on F12 and Ctrl+Shift+J. Verify by hand" },
  "mac:Shift+Cmd+T": { reason: "Secondary checklist key where an installed app window delivers it; Shift+Cmd+L is primary", secondaryOnly: true },
  "win/linux:Ctrl+Shift+T": { reason: "Secondary checklist key where an installed app window delivers it; Ctrl+Shift+L is primary", secondaryOnly: true },

  // Attach / select note (#259): Chrome's tab search loses the chord while the app has focus.
  "win/linux:Ctrl+Shift+A": { reason: "Attach while editing, select note text in Idle (#259); tab search stays in the tab strip" },

  // Raw Markdown toggle: Chrome claims the chord for profiles, so bare `m` is the primary.
  "mac:Shift+Cmd+M": { reason: "Secondary to bare m; Chrome's profile switcher may take it first", secondaryOnly: true },
  "win/linux:Ctrl+Shift+M": { reason: "Secondary to bare m; Chrome's profile switcher may take it first", secondaryOnly: true },
};

const SYMBOL_CODES: Record<string, string> = {
  "[": "BracketLeft", "]": "BracketRight", "=": "Equal", "-": "Minus", ",": "Comma", "`": "Backquote", "/": "Slash",
};

function pressFor(chord: string): KeyLike {
  const parts = chord.split("+");
  // "Ctrl+-" splits into ["Ctrl", "", ""]: the key is "-".
  let base = parts.pop()!;
  if (base === "" && parts[parts.length - 1] === "") { parts.pop(); base = "-"; }
  const shiftKey = parts.includes("Shift");
  const m = { shiftKey, metaKey: parts.includes("Cmd"), ctrlKey: parts.includes("Ctrl"), altKey: parts.includes("Alt") };
  if (/^[A-Z]$/.test(base)) return { ...m, key: shiftKey ? base : base.toLowerCase(), code: `Key${base}` };
  if (/^[0-9]$/.test(base)) return { ...m, key: base, code: `Digit${base}` };
  if (SYMBOL_CODES[base]) return { ...m, key: base, code: SYMBOL_CODES[base] };
  if (base === "Space") return { ...m, key: " ", code: "Space" };
  return { ...m, key: base, code: base };
}

const base: KeyState = {
  mode: "idle", overlay: null, prefix: null, escPending: false,
  searchDropdown: { open: false, highlighted: false },
  editorDropdown: { open: false, highlighted: false },
  editorHasHistory: false,
  mac: true,
  commandMenu: false,
};

/** Every state a key can meet with no overlay open. */
const STATES: Array<[string, KeyState]> = [
  ["idle", base],
  ["idle, chord armed", { ...base, prefix: "d" }],
  ["editing", { ...base, mode: "editing" }],
  ["editing, typed", { ...base, mode: "editing", editorHasHistory: true }],
  ["editing, tag dropdown", { ...base, mode: "editing", editorDropdown: { open: true, highlighted: true } }],
  ["search", { ...base, mode: "search" }],
  ["search, tag dropdown", { ...base, mode: "search", searchDropdown: { open: true, highlighted: true } }],
  ["substitute", { ...base, mode: "substitute" }],
];

const group = (p: Platform) => (p === "mac" ? "mac" : "win/linux");

function collisions(): Array<{ platform: Platform; r: Reserved; state: string; command: string }> {
  const out: Array<{ platform: Platform; r: Reserved; state: string; command: string }> = [];
  for (const platform of PLATFORMS) {
    for (const r of RESERVED.filter((x) => x.platforms.includes(platform))) {
      const press = pressFor(r.chord);
      for (const [state, ks] of STATES) {
        const cmd = resolveKey({ ...ks, mac: platform === "mac" }, press);
        if (cmd) out.push({ platform, r, state, command: cmd.type });
      }
    }
  }
  return out;
}

test("every chord in the reserved list is a real, parseable key press", () => {
  for (const r of RESERVED) {
    const p = pressFor(r.chord);
    assert.ok(p.key && p.code, r.chord);
  }
});

test("no app shortcut collides with an OS or Chrome shortcut unless the collision is a recorded decision", () => {
  const unaccepted = collisions()
    .filter((c) => !ACCEPTED[`${group(c.platform)}:${c.r.chord}`])
    .map((c) => `${c.platform}: ${c.r.chord} (${c.r.owner}: ${c.r.action}) → app ${c.command} in ${c.state}`);
  assert.deepEqual([...new Set(unaccepted)], []);
});

test("a key the browser keeps for itself is only ever a secondary binding", () => {
  for (const c of collisions()) {
    if (c.r.pageSees !== false) continue;
    const a = ACCEPTED[`${group(c.platform)}:${c.r.chord}`];
    assert.ok(a?.secondaryOnly, `${c.platform}: ${c.r.chord} never reaches the page, so ${c.command} needs another key`);
  }
});

test("every accepted collision still happens (stale entries are removed)", () => {
  const live = new Set(collisions().map((c) => `${group(c.platform)}:${c.r.chord}`));
  for (const k of Object.keys(ACCEPTED)) assert.ok(live.has(k), `${k} no longer collides; remove it from ACCEPTED`);
});
