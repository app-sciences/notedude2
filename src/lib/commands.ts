/**
 * The `/` command menu (#312): what it lists and how typing narrows it.
 *
 * A command is not a second implementation of an action. Each one names the key press that
 * already does it (`replay`), and running it replays that press, so a command and its shortcut
 * can never drift apart. `commands.test.ts` checks that every `replay` resolves, through the
 * real keymap, to the command named in `expect`.
 *
 * Editor-only commands (`needsEditor`) are not replayed: running one opens the selected note
 * for editing and names the shortcut, since formatting applies at the caret.
 */
import type { CommandType, KeyLike } from "./keymap";

export interface MenuCommand {
  id: string;
  label: string;
  /** The shortcut as shown in the menu and the help overlay. */
  keys: string;
  /** Extra words a user might type for it, besides the label's own. */
  words: string;
  /** The key press(es) that perform it: one key, or a two-key chord. */
  replay: KeyLike[];
  /** The keymap command `replay` must resolve to (checked by the tests). */
  expect: CommandType;
  needsEditor?: boolean;
}

const k = (key: string, code: string, mods: Partial<KeyLike> = {}): KeyLike =>
  ({ key, code, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...mods });
const letter = (l: string, mods: Partial<KeyLike> = {}): KeyLike =>
  k(mods.shiftKey ? l.toUpperCase() : l, `Key${l.toUpperCase()}`, mods);
const digit = (d: string, mods: Partial<KeyLike> = {}): KeyLike => k(d, `Digit${d}`, mods);
const shift = { shiftKey: true };
const cmd = { metaKey: true };

export const MENU_COMMANDS: MenuCommand[] = [
  // Notes
  { id: "compose", label: "New note", keys: "c", words: "create add write compose", replay: [letter("c")], expect: "compose" },
  { id: "composeClean", label: "New note, clearing the search", keys: "Shift+C", words: "create add blank clean", replay: [letter("c", shift)], expect: "composeClean" },
  { id: "edit", label: "Edit note", keys: "e", words: "change open write insert", replay: [letter("e")], expect: "edit" },
  { id: "pin", label: "Pin note to top", keys: "p", words: "unpin top", replay: [letter("p")], expect: "pin" },
  { id: "tagPin", label: "Tag-pin note", keys: "Shift+P", words: "pin search top first tag", replay: [letter("p", shift)], expect: "tagPin" },
  { id: "archive", label: "Archive note", keys: "Shift+Y", words: "unarchive hide old", replay: [letter("y", shift)], expect: "archive" },
  { id: "delete", label: "Delete note permanently", keys: "d → d", words: "remove trash erase", replay: [letter("d"), letter("d")], expect: "requestDelete" },
  { id: "copyNote", label: "Copy note", keys: "⌘C", words: "clipboard duplicate", replay: [letter("c", cmd)], expect: "copyNote" },
  { id: "toggleSource", label: "Show raw Markdown", keys: "m", words: "source markdown render view", replay: [letter("m")], expect: "toggleSource" },
  { id: "openAttachment", label: "Open attachment", keys: "o", words: "file image download", replay: [letter("o")], expect: "openAttachment" },
  { id: "undo", label: "Undo", keys: "z", words: "revert back", replay: [letter("z")], expect: "undo" },
  { id: "redo", label: "Redo", keys: "Shift+Z", words: "again", replay: [letter("z", shift)], expect: "redo" },
  // Navigation
  { id: "top", label: "Jump to the top of the list", keys: "1", words: "first go start", replay: [digit("1")], expect: "selectNth" },
  { id: "bottom", label: "Jump to the end of the list", keys: "9", words: "last go bottom", replay: [digit("9")], expect: "selectNth" },
  { id: "historyBack", label: "Back in history", keys: "⌘[", words: "previous note navigate", replay: [k("[", "BracketLeft", cmd)], expect: "history" },
  { id: "historyForward", label: "Forward in history", keys: "⌘]", words: "next note navigate", replay: [k("]", "BracketRight", cmd)], expect: "history" },
  // Tasks
  { id: "tasksInbox", label: "Show #tasks-inbox", keys: "t → i", words: "todo task list filter", replay: [letter("t"), letter("i")], expect: "taskFilter" },
  { id: "tasksToday", label: "Show #tasks-today", keys: "t → t", words: "todo task list filter", replay: [letter("t"), letter("t")], expect: "taskFilter" },
  { id: "tasksNearterm", label: "Show #tasks-nearterm", keys: "t → n", words: "todo task list filter soon", replay: [letter("t"), letter("n")], expect: "taskFilter" },
  { id: "tasksLongterm", label: "Show #tasks-longterm", keys: "t → l", words: "todo task list filter later", replay: [letter("t"), letter("l")], expect: "taskFilter" },
  { id: "tasksDone", label: "Show #tasks-done", keys: "t → d", words: "todo task list filter finished", replay: [letter("t"), letter("d")], expect: "taskFilter" },
  { id: "taskMove", label: "Move note to a task list", keys: "t → m", words: "todo task done", replay: [letter("t"), letter("m")], expect: "openTaskMove" },
  // Formatting (while editing)
  { id: "heading1", label: "Title", keys: "⌥⌘1", words: "heading format h1 large", replay: [digit("1", { ...cmd, altKey: true })], expect: "heading", needsEditor: true },
  { id: "heading2", label: "Heading", keys: "⌥⌘2", words: "format h2", replay: [digit("2", { ...cmd, altKey: true })], expect: "heading", needsEditor: true },
  { id: "heading3", label: "Subheading", keys: "⌥⌘3", words: "heading format h3", replay: [digit("3", { ...cmd, altKey: true })], expect: "heading", needsEditor: true },
  { id: "body", label: "Body text", keys: "⌥⌘0", words: "format plain normal paragraph remove heading", replay: [digit("0", { ...cmd, altKey: true })], expect: "body", needsEditor: true },
  { id: "bulletList", label: "Bulleted list", keys: "⇧⌘7", words: "format bullets", replay: [k("&", "Digit7", { ...cmd, ...shift })], expect: "list", needsEditor: true },
  { id: "dashList", label: "Dashed list", keys: "⇧⌘8", words: "format dashes", replay: [k("*", "Digit8", { ...cmd, ...shift })], expect: "list", needsEditor: true },
  { id: "numberList", label: "Numbered list", keys: "⇧⌘9", words: "format ordered numbers", replay: [k("(", "Digit9", { ...cmd, ...shift })], expect: "list", needsEditor: true },
  { id: "checkbox", label: "Checklist item", keys: "⇧⌘L", words: "task todo checkbox box", replay: [letter("l", { ...cmd, ...shift })], expect: "task", needsEditor: true },
  { id: "inProgress", label: "Mark in progress", keys: "⇧⌘I", words: "task checkbox started doing", replay: [letter("i", { ...cmd, ...shift })], expect: "task", needsEditor: true },
  { id: "done", label: "Mark done", keys: "⇧⌘D", words: "task checkbox complete tick", replay: [letter("d", { ...cmd, ...shift })], expect: "task", needsEditor: true },
  { id: "attach", label: "Attach a file", keys: "⇧⌘A", words: "attachment upload image premium", replay: [letter("a", { ...cmd, ...shift })], expect: "attach", needsEditor: true },
  // App
  { id: "toggleTheme", label: "Toggle dark mode", keys: "d → m", words: "light theme colors", replay: [letter("d"), letter("m")], expect: "toggleTheme" },
  { id: "help", label: "Keyboard shortcuts", keys: "?", words: "help keys", replay: [k("?", "Slash", shift)], expect: "help" },
  { id: "export", label: "Export all notes", keys: "Shift+E", words: "backup download save", replay: [letter("e", shift)], expect: "export" },
  { id: "import", label: "Import notes", keys: "Shift+I", words: "restore backup upload", replay: [letter("i", shift)], expect: "import" },
  { id: "reportIssue", label: "Report an issue", keys: "r → r", words: "bug feedback problem", replay: [letter("r"), letter("r")], expect: "reportIssue" },
  { id: "donate", label: "Donate", keys: "Shift+D", words: "support pay", replay: [letter("d", shift)], expect: "donate" },
  { id: "logout", label: "Log out", keys: "l → l", words: "sign out exit", replay: [letter("l"), letter("l")], expect: "logout" },
];

/** A query that lists commands rather than searching notes: it starts with `/`. */
export function isCommandQuery(query: string): boolean {
  return query.startsWith("/");
}

const wordsOf = (c: MenuCommand) => `${c.label} ${c.words} ${c.keys}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * The commands matching a `/…` query, in menu order. Every typed word must be the start of
 * one of the command's words (label, extra words or shortcut). A bare `/` lists everything.
 */
export function filterCommands(query: string, list: MenuCommand[] = MENU_COMMANDS): MenuCommand[] {
  const typed = query.replace(/^\//, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (typed.length === 0) return list;
  return list.filter((c) => {
    const words = wordsOf(c);
    return typed.every((t) => words.some((w) => w.startsWith(t)));
  });
}
