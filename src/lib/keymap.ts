/**
 * The app's mode state machine, as pure functions.
 *
 * `App.tsx` used to decide what a key does inline, in one 450-line `keydown` handler that
 * mixed the decision with the side effects. That made the machine impossible to test except
 * through a browser. This module owns the decision; `App.tsx` owns the effects.
 *
 * - `resolveKey(state, key)` says which command a key press means in the current state,
 *   or `null` when the app leaves the key alone (it types, or the browser handles it).
 * - `nextMode(mode, command)` says which mode the command leaves the app in.
 * - `focusFor(mode)` says which element holds keyboard focus in that mode.
 *
 * The spec's **Application States**, **State Transitions**, **Keyboard Shortcuts** and
 * **Tag Search Keyboard Shortcuts** sections are the contract; `keymap.test.ts` checks every
 * mode against every key.
 */

import { isArchiveKey } from "./shortcuts.ts";

export type Mode = "idle" | "editing" | "search" | "substitute";

/** A modal layer over the current mode. While one is open it receives every key. */
export type Overlay = "help" | "deleteConfirm" | "taskMove" | "attachments" | "topicsOff" | null;

/**
 * Topics mode (#345). `off`: the build has no Topics, or nobody is signed in, so no Topics key
 * exists. `notes` / `topics`: Topics is available and that list is showing.
 */
export type TopicsKeys = "off" | "notes" | "topics";

/** An armed two-key chord in Idle: `t …`, `d …`, `l l`, `r r`. */
export type Prefix = "t" | "d" | "l" | "r" | null;

export type KeyLike = Pick<KeyboardEvent, "key" | "code" | "shiftKey" | "metaKey" | "ctrlKey" | "altKey"> & {
  /**
   * `getModifierState("AltGraph")`. On Windows and Linux, AltGr arrives as Ctrl+Alt, and on
   * German, Polish, French, Nordic and many other layouts AltGr+digit types a character
   * (`{ [ ] }` `@` `²`). Without this, typing `}` in the editor would fire Ctrl+Alt+0.
   */
  altGraph?: boolean;
};

export interface KeyState {
  mode: Mode;
  overlay: Overlay;
  prefix: Prefix;
  /** An `Esc` landed less than `ESC_DOUBLE_MS` ago, so this one completes `Esc Esc`. */
  escPending: boolean;
  /** Search / substitution tag dropdown: shown with at least one row, and whether a row is highlighted. */
  searchDropdown: { open: boolean; highlighted: boolean };
  /** In-editor tag completion dropdown, likewise. */
  editorDropdown: { open: boolean; highlighted: boolean };
  /** The open textarea has native undo history of its own (the user typed in it). */
  editorHasHistory: boolean;
  /** Topics mode (#345). Absent means `off`. */
  topics?: TopicsKeys;
}

export const ESC_DOUBLE_MS = 500;
export const PREFIX_TIMEOUT_MS = 1500;

export type HeadingKey = 1 | 2 | 3;
export type TaskKey = "todo" | "progress" | "done";
export type ListKey = "bullet" | "dash" | "number";

export const TASK_FILTERS: Record<string, string> = {
  i: "#tasks-inbox",
  t: "#tasks-today",
  n: "#tasks-nearterm",
  l: "#tasks-longterm",
  d: "#tasks-done",
};

export type Command =
  // Overlays
  | { type: "helpKey" }
  | { type: "confirmDelete" }
  | { type: "cancelDelete" }
  | { type: "confirmTopicsOff" }
  | { type: "cancelTopicsOff" }
  | { type: "overlayNext" }
  | { type: "overlayPrev" }
  | { type: "overlayPick" }
  | { type: "overlayClose" }
  | { type: "swallow" }
  // Any mode
  | { type: "history"; dir: -1 | 1 }
  | { type: "help" }
  // Idle
  | { type: "copyNote" }
  | { type: "selectAllNote" }
  | { type: "toggleSource" }
  | { type: "pin" }
  | { type: "tagPin" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "export" }
  | { type: "import" }
  | { type: "compose" }
  | { type: "composeClean" }
  | { type: "edit" }
  | { type: "openAttachment" }
  | { type: "next" }
  | { type: "prev" }
  | { type: "search" }
  | { type: "archive" }
  | { type: "donate" }
  | { type: "armPrefix"; prefix: Exclude<Prefix, null> }
  | { type: "cancelPrefix" }
  | { type: "taskFilter"; tag: string }
  | { type: "openTaskMove" }
  | { type: "requestDelete" }
  | { type: "toggleTheme" }
  | { type: "logout" }
  | { type: "reportIssue" }
  | { type: "escape" }
  | { type: "clearFilter" }
  | { type: "selectNth"; n: number }
  // Topics (#345)
  | { type: "showNotes" }
  | { type: "showTopics" }
  | { type: "lineNext" }
  | { type: "linePrev" }
  | { type: "openSource" }
  | { type: "toggleTopics" }
  // Editing
  | { type: "editorTagNext" }
  | { type: "editorTagPrev" }
  | { type: "editorTagPick" }
  | { type: "editorTagDismiss" }
  | { type: "exitEditing" }
  | { type: "appUndo"; redo: boolean }
  | { type: "heading"; level: HeadingKey }
  | { type: "body" }
  | { type: "task"; action: TaskKey }
  | { type: "list"; marker: ListKey }
  | { type: "attach" }
  | { type: "indent"; dir: -1 | 1 }
  | { type: "continueList" }
  // Search
  | { type: "searchTagMove"; dir: -1 | 1 }
  | { type: "searchTagDismiss" }
  | { type: "searchTagInsert" }
  | { type: "openSubstitute" }
  | { type: "applyFilter" }
  | { type: "keepFilter" }
  // Substitution
  | { type: "cancelSubstitute" }
  | { type: "substituteTagMove"; dir: -1 | 1 }
  | { type: "substituteFill" }
  | { type: "applySubstitution" };

export type CommandType = Command["type"];

/** Commands that end an armed chord. Everything resolved while a prefix is armed is one. */
export const PREFIX_COMMANDS: ReadonlySet<CommandType> = new Set<CommandType>([
  "cancelPrefix", "taskFilter", "openTaskMove", "requestDelete", "toggleTheme", "logout", "reportIssue",
]);

// Formatting chords are keyed by `KeyboardEvent.code`, not the character: ⇧⌘7 arrives as "&"
// and Option+1 as "¡", and both differ again on other layouts. Headings follow Google Docs
// (Cmd/Ctrl+Alt+1/2/3, 0 for body); not Shift, because Cmd+Shift+T is Chrome's reopen-tab and
// Cmd+Shift+3 the macOS screenshot. Lists follow Apple Notes (Shift+Cmd/Ctrl+7/8/9).
const HEADING_CODES: Record<string, HeadingKey> = { Digit1: 1, Digit2: 2, Digit3: 3 };
/** `T` is the same action as `L` where the browser delivers it; Chrome tabs reserve it. */
const TASK_CODES: Record<string, TaskKey> = { KeyL: "todo", KeyT: "todo", KeyI: "progress", KeyD: "done" };
const LIST_CODES: Record<string, ListKey> = { Digit7: "bullet", Digit8: "dash", Digit9: "number" };

/**
 * `Cmd/Ctrl` in the spec means exactly one of the two. Holding both is no binding: it is
 * almost always a stuck key or an OS-level chord, and treating it as either one would make
 * the table ambiguous.
 */
function primary(e: KeyLike): boolean {
  return e.metaKey !== e.ctrlKey;
}

export function resolveKey(s: KeyState, e: KeyLike): Command | null {
  // Overlays are modal: they take every key before any mode sees it.
  switch (s.overlay) {
    case "help":
      // Tab through links, scroll, or close. The DOM work stays in the app.
      return { type: "helpKey" };
    case "deleteConfirm":
      // Enter accepts, Esc cancels, everything else is swallowed (#195).
      if (e.key === "Escape") return { type: "cancelDelete" };
      if (e.key === "Enter") return { type: "confirmDelete" };
      return { type: "swallow" };
    case "topicsOff":
      // Turning Topics off deletes every topic page, so it asks like a delete does.
      if (e.key === "Escape") return { type: "cancelTopicsOff" };
      if (e.key === "Enter") return { type: "confirmTopicsOff" };
      return { type: "swallow" };
    case "taskMove":
    case "attachments":
      if (e.key === "Escape") return { type: "overlayClose" };
      if (e.key === "j" || e.key === "ArrowDown") return { type: "overlayNext" };
      if (e.key === "k" || e.key === "ArrowUp") return { type: "overlayPrev" };
      if (e.key === "Enter") return { type: "overlayPick" };
      return { type: "swallow" };
  }

  // ⌘[ / ⌘] walk the navigation history from any mode, landing on the note in Idle.
  // Cmd only: Ctrl+[ is Escape in terminals and some layouts.
  if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === "[" || e.key === "]")) {
    return { type: "history", dir: e.key === "[" ? -1 : 1 };
  }
  // ⌘/ or Ctrl+/ shows the shortcuts from any mode. A chord, so a plain `/` still types.
  if (primary(e) && !e.altKey && e.key === "/") return { type: "help" };

  // AltGr is a character key, never a shortcut.
  if (e.altGraph) return null;

  switch (s.mode) {
    case "idle": return resolveIdle(s, e);
    case "editing": return resolveEditing(s, e);
    case "search": return resolveSearch(s, e);
    case "substitute": return resolveSubstitute(s, e);
  }
}

/** Idle commands that act on the selected note, and so do nothing in the Topics list (#345). */
const NOTE_ONLY: ReadonlySet<CommandType> = new Set<CommandType>([
  "edit", "copyNote", "selectAllNote", "pin", "tagPin", "archive", "undo", "redo",
  "openAttachment", "toggleSource", "openTaskMove", "requestDelete",
]);

function resolveIdle(s: KeyState, e: KeyLike): Command | null {
  const topics = s.topics ?? "off";
  const command = resolveIdleKey(s, e, topics);
  if (topics !== "topics" || !command) return command;
  if (!NOTE_ONLY.has(command.type)) return command;
  // `t m` and `d d` still end their chord, silently, like any other second key.
  return PREFIX_COMMANDS.has(command.type) ? { type: "cancelPrefix" } : null;
}

function resolveIdleKey(s: KeyState, e: KeyLike, topics: TopicsKeys): Command | null {
  const mod = e.metaKey || e.ctrlKey;

  // ⌘C copies the selected note (#231); the app decides at run time whether text is selected.
  if (primary(e) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "c") return { type: "copyNote" };
  // ⇧⌘A selects the note's text only (keyed by `code`, like the other ⇧⌘ chords).
  if (primary(e) && e.shiftKey && !e.altKey && e.code === "KeyA") return { type: "selectAllNote" };
  // ⇧⌘M swaps rendered and raw Markdown (#12). Chrome claims it for profiles, hence bare `m`.
  if (primary(e) && e.shiftKey && !e.altKey && e.code === "KeyM") return { type: "toggleSource" };

  // Every other Idle shortcut is a bare key: ⌘C must not compose, ⌘P must not pin (#211).
  if (mod || e.altKey) return null;

  // An armed chord owns the next key: either it completes the chord, or the chord is
  // cancelled silently and the key does nothing else.
  if (s.prefix) return resolvePrefix(s.prefix, e);

  if (isArchiveKey(e)) return { type: "archive" };

  // Topics (#345). Capitals with Shift only, like the other capital commands, so Caps Lock
  // never switches lists.
  if (topics !== "off" && e.shiftKey) {
    if (e.key === "N") return { type: "showNotes" };
    if (e.key === "T") return { type: "showTopics" };
  }
  if (topics === "topics") {
    if (e.shiftKey && e.key === "J") return { type: "lineNext" };
    if (e.shiftKey && e.key === "K") return { type: "linePrev" };
    if (e.shiftKey && e.key === "O") return { type: "toggleTopics" };
    if (e.key === "o") return { type: "openSource" };
  }

  switch (e.key) {
    case "p": return e.shiftKey ? null : { type: "pin" };
    case "P": return e.shiftKey ? { type: "tagPin" } : null;
    case "z": return e.shiftKey ? null : { type: "undo" };
    case "Z": return e.shiftKey ? { type: "redo" } : null;
    case "E": return e.shiftKey ? { type: "export" } : null;
    case "I": return e.shiftKey ? { type: "import" } : null;
    case "c": return e.shiftKey ? null : { type: "compose" };
    case "C": return e.shiftKey ? { type: "composeClean" } : null;
    // `e` or `i`, never Enter (#155, #217).
    case "e":
    case "i": return { type: "edit" };
    case "o": return { type: "openAttachment" };
    case "m": return { type: "toggleSource" };
    case "j":
    case "ArrowDown": return { type: "next" };
    case "k":
    case "ArrowUp": return { type: "prev" };
    case "/": return { type: "search" };
    case "?": return { type: "help" };
    case "D": return { type: "donate" };
    case "t":
    case "d":
    case "l":
    case "r": return { type: "armPrefix", prefix: e.key };
    case "Escape": return s.escPending ? { type: "clearFilter" } : { type: "escape" };
  }
  if (e.key.length === 1 && e.key >= "1" && e.key <= "9") return { type: "selectNth", n: Number(e.key) };
  return null;
}

function resolvePrefix(prefix: Exclude<Prefix, null>, e: KeyLike): Command {
  switch (prefix) {
    case "t":
      if (e.key === "m") return { type: "openTaskMove" };
      if (TASK_FILTERS[e.key]) return { type: "taskFilter", tag: TASK_FILTERS[e.key] };
      break;
    case "d":
      if (e.key === "d") return { type: "requestDelete" };
      if (e.key === "m") return { type: "toggleTheme" };
      break;
    case "l":
      if (e.key === "l") return { type: "logout" };
      break;
    case "r":
      if (e.key === "r") return { type: "reportIssue" };
      break;
  }
  return { type: "cancelPrefix" };
}

/**
 * Dropdown arrows are plain arrows (Shift tolerated). With Ctrl, Alt or Cmd they belong to
 * the OS (Ctrl+↑ is Mission Control on macOS, Ctrl+Alt+↑ switches workspace on GNOME) or to
 * the text field (Cmd+↑ goes to the start), never to the dropdown (#322).
 */
function plainArrow(e: KeyLike, key: "ArrowDown" | "ArrowUp"): boolean {
  return e.key === key && !e.metaKey && !e.ctrlKey && !e.altKey;
}

function resolveEditing(s: KeyState, e: KeyLike): Command | null {
  const mod = e.metaKey || e.ctrlKey;

  if (s.editorDropdown.open) {
    if (plainArrow(e, "ArrowDown")) return { type: "editorTagNext" };
    if (plainArrow(e, "ArrowUp")) return { type: "editorTagPrev" };
    if (e.key === "Enter" && s.editorDropdown.highlighted) return { type: "editorTagPick" };
    if (e.key === "Escape") return { type: "editorTagDismiss" };
  }
  if (e.key === "Escape") return { type: "exitEditing" };
  // A freshly opened textarea has no ⌘Z history, so until the user types, ⌘Z / ⇧⌘Z step the
  // app's history (this note's text edits only, which the app checks) (#212).
  if (e.code === "KeyZ" && primary(e) && !e.altKey && !s.editorHasHistory) return { type: "appUndo", redo: e.shiftKey };
  if (e.key === "Enter" && primary(e) && !e.altKey && !e.shiftKey) return { type: "exitEditing" };

  // Markdown formatting, keyed by `code` so it works on every layout (#156, #157).
  if (primary(e) && e.altKey && !e.shiftKey) {
    if (HEADING_CODES[e.code]) return { type: "heading", level: HEADING_CODES[e.code] };
    if (e.code === "Digit0") return { type: "body" };
  }
  if (primary(e) && e.shiftKey && !e.altKey) {
    if (e.code === "KeyA") return { type: "attach" };
    if (TASK_CODES[e.code]) return { type: "task", action: TASK_CODES[e.code] };
    if (LIST_CODES[e.code]) return { type: "list", marker: LIST_CODES[e.code] };
  }
  // Tab indents a list line; off a list line the app types a literal tab instead (#154, #175).
  // Cmd+Tab and Ctrl+Tab belong to the OS and browser.
  if (e.key === "Tab" && !mod && !e.altKey) return { type: "indent", dir: e.shiftKey ? -1 : 1 };
  if (e.key === "Enter" && !mod && !e.shiftKey && !e.altKey) return { type: "continueList" };
  // Everything else types.
  return null;
}

function resolveSearch(s: KeyState, e: KeyLike): Command | null {
  if (s.searchDropdown.open) {
    // A chord, not a letter: the search input has focus, so anything typeable is query text.
    if (e.key === "Backspace" && e.shiftKey && s.searchDropdown.highlighted) return { type: "openSubstitute" };
    if (plainArrow(e, "ArrowDown")) return { type: "searchTagMove", dir: 1 };
    if (plainArrow(e, "ArrowUp")) return { type: "searchTagMove", dir: -1 };
    if (e.key === "Escape") return { type: "searchTagDismiss" };
    if (e.key === "Enter" && s.searchDropdown.highlighted) return { type: "searchTagInsert" };
  }
  if (e.key === "Enter") return { type: "applyFilter" };
  if (e.key === "Escape") return s.escPending ? { type: "clearFilter" } : { type: "keepFilter" };
  return null;
}

function resolveSubstitute(s: KeyState, e: KeyLike): Command | null {
  if (e.key === "Escape") return { type: "cancelSubstitute" };
  if (plainArrow(e, "ArrowDown")) return { type: "substituteTagMove", dir: 1 };
  if (plainArrow(e, "ArrowUp")) return { type: "substituteTagMove", dir: -1 };
  // A highlighted row fills the target in; committing takes a second, deliberate Enter.
  if (e.key === "Enter") return s.searchDropdown.highlighted ? { type: "substituteFill" } : { type: "applySubstitution" };
  return null;
}

/**
 * The mode a command leaves the app in. `hasNote` is whether a note is selected: the
 * commands that open one for editing do nothing without one. Window blur and the editing
 * timeout are not keys but end editing the same way as `Esc` (#187, #160).
 */
export function nextMode(
  mode: Mode,
  command: Command | { type: "windowBlur" } | { type: "idleTimeout" },
  hasNote = true,
): Mode {
  switch (command.type) {
    case "compose":
    case "composeClean":
      return "editing";
    case "edit":
      return hasNote ? "editing" : mode;
    // History selects its target and always lands in Idle, even from Editing (#327, #328).
    case "history":
      return "idle";
    case "search":
      return "search";
    case "exitEditing":
    case "applyFilter":
    case "keepFilter":
    case "applySubstitution":
      return "idle";
    case "clearFilter":
      return mode === "search" ? "idle" : mode;
    case "windowBlur":
    case "idleTimeout":
      return mode === "editing" ? "idle" : mode;
    case "openSubstitute":
      return "substitute";
    case "cancelSubstitute":
      return "search";
    default:
      return mode;
  }
}

/** The element that holds keyboard focus in each mode. */
export type FocusTarget = "editor" | "search" | "app";

export function focusFor(mode: Mode): FocusTarget {
  switch (mode) {
    case "editing": return "editor";
    case "search":
    case "substitute": return "search";
    case "idle": return "app";
  }
}
