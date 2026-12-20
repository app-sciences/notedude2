/**
 * Shortcuts the operating system or Chrome reserves, per platform (#322).
 *
 * Sources (retrieved 2026-12-20):
 * - Chrome: https://support.google.com/chrome/answer/157179 (Windows & Linux, and Mac lists)
 * - macOS: https://support.apple.com/102650 (Mac keyboard shortcuts)
 * - Windows and GNOME system chords are the long-standing defaults (Task Manager, lock,
 *   switch workspace); they are listed where an app binding could plausibly reach them.
 *
 * Only chords that can arrive while the app's page has focus are listed: address-bar-only and
 * Finder-only shortcuts are left out.
 *
 * `pageSees`: whether the page receives the keydown at all. `false` means the browser or OS
 * acts first and the app never hears the key (Chrome's tab and window keys, OS chords).
 * `true` means the page gets it first and the browser's action only runs if the page does
 * not call `preventDefault`, so binding it takes the browser feature away while the app has
 * focus. `"verify"` means the published lists do not say; the manual checklist covers it.
 *
 * Chords are written in the canonical order Ctrl, Alt, Shift, Cmd, then the key, with letters
 * and digits by physical key (`KeyT` → `T`).
 */

export type Platform = "mac" | "windows" | "linux";
export const PLATFORMS: Platform[] = ["mac", "windows", "linux"];

export interface Reserved {
  chord: string;
  platforms: Platform[];
  owner: "Chrome" | "macOS" | "Windows" | "GNOME" | "Text editing";
  action: string;
  pageSees: boolean | "verify";
}

const WL: Platform[] = ["windows", "linux"];
const MAC: Platform[] = ["mac"];

export const RESERVED: Reserved[] = [
  // --- Chrome, Windows & Linux -----------------------------------------------------------
  { chord: "Ctrl+N", platforms: WL, owner: "Chrome", action: "New window", pageSees: false },
  { chord: "Ctrl+Shift+N", platforms: WL, owner: "Chrome", action: "New Incognito window", pageSees: false },
  { chord: "Ctrl+T", platforms: WL, owner: "Chrome", action: "New tab", pageSees: false },
  { chord: "Ctrl+Shift+T", platforms: WL, owner: "Chrome", action: "Reopen closed tab", pageSees: false },
  { chord: "Ctrl+W", platforms: WL, owner: "Chrome", action: "Close tab", pageSees: false },
  { chord: "Ctrl+Shift+W", platforms: WL, owner: "Chrome", action: "Close window", pageSees: false },
  { chord: "Ctrl+Tab", platforms: WL, owner: "Chrome", action: "Next tab", pageSees: false },
  { chord: "Ctrl+Shift+Tab", platforms: WL, owner: "Chrome", action: "Previous tab", pageSees: false },
  { chord: "Ctrl+PageDown", platforms: WL, owner: "Chrome", action: "Next tab", pageSees: false },
  { chord: "Ctrl+PageUp", platforms: WL, owner: "Chrome", action: "Previous tab", pageSees: false },
  ...["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d): Reserved => (
    { chord: `Ctrl+${d}`, platforms: WL, owner: "Chrome", action: "Go to tab", pageSees: true })),
  { chord: "Ctrl+L", platforms: WL, owner: "Chrome", action: "Focus address bar", pageSees: true },
  { chord: "Alt+D", platforms: WL, owner: "Chrome", action: "Focus address bar", pageSees: true },
  { chord: "Ctrl+K", platforms: WL, owner: "Chrome", action: "Search from anywhere", pageSees: true },
  { chord: "Ctrl+E", platforms: WL, owner: "Chrome", action: "Search from anywhere", pageSees: true },
  { chord: "Ctrl+P", platforms: WL, owner: "Chrome", action: "Print", pageSees: true },
  { chord: "Ctrl+S", platforms: WL, owner: "Chrome", action: "Save page", pageSees: true },
  { chord: "Ctrl+O", platforms: WL, owner: "Chrome", action: "Open file", pageSees: true },
  { chord: "Ctrl+R", platforms: WL, owner: "Chrome", action: "Reload", pageSees: true },
  { chord: "Ctrl+Shift+R", platforms: WL, owner: "Chrome", action: "Hard reload", pageSees: true },
  { chord: "Ctrl+U", platforms: WL, owner: "Chrome", action: "View source", pageSees: true },
  { chord: "Ctrl+D", platforms: WL, owner: "Chrome", action: "Bookmark page", pageSees: true },
  { chord: "Ctrl+Shift+D", platforms: WL, owner: "Chrome", action: "Bookmark all tabs", pageSees: true },
  { chord: "Ctrl+F", platforms: WL, owner: "Chrome", action: "Find", pageSees: true },
  { chord: "Ctrl+G", platforms: WL, owner: "Chrome", action: "Next match", pageSees: true },
  { chord: "Ctrl+Shift+G", platforms: WL, owner: "Chrome", action: "Previous match", pageSees: true },
  { chord: "Ctrl+H", platforms: WL, owner: "Chrome", action: "History", pageSees: true },
  { chord: "Ctrl+J", platforms: WL, owner: "Chrome", action: "Downloads", pageSees: true },
  { chord: "Ctrl+Shift+B", platforms: WL, owner: "Chrome", action: "Bookmarks bar", pageSees: true },
  { chord: "Ctrl+Shift+O", platforms: WL, owner: "Chrome", action: "Bookmark Manager", pageSees: true },
  { chord: "Ctrl+Shift+J", platforms: WL, owner: "Chrome", action: "Developer Tools", pageSees: "verify" },
  { chord: "Ctrl+Shift+I", platforms: WL, owner: "Chrome", action: "Developer Tools", pageSees: "verify" },
  { chord: "Ctrl+Shift+C", platforms: WL, owner: "Chrome", action: "Developer Tools inspector", pageSees: "verify" },
  { chord: "Ctrl+Shift+M", platforms: WL, owner: "Chrome", action: "Switch profile / Guest", pageSees: "verify" },
  { chord: "Ctrl+Shift+A", platforms: WL, owner: "Chrome", action: "Search tabs", pageSees: true },
  { chord: "Shift+Escape", platforms: WL, owner: "Chrome", action: "Chrome Task Manager", pageSees: "verify" },
  { chord: "Alt+Shift+I", platforms: WL, owner: "Chrome", action: "Feedback form", pageSees: "verify" },
  { chord: "Alt+Shift+N", platforms: WL, owner: "Chrome", action: "Split view", pageSees: "verify" },
  { chord: "Alt+F", platforms: WL, owner: "Chrome", action: "Chrome menu", pageSees: "verify" },
  { chord: "Alt+E", platforms: WL, owner: "Chrome", action: "Chrome menu", pageSees: "verify" },
  { chord: "Alt+ArrowLeft", platforms: WL, owner: "Chrome", action: "Back", pageSees: true },
  { chord: "Alt+ArrowRight", platforms: WL, owner: "Chrome", action: "Forward", pageSees: true },
  { chord: "Alt+Home", platforms: WL, owner: "Chrome", action: "Home page", pageSees: true },
  { chord: "Ctrl+=", platforms: WL, owner: "Chrome", action: "Zoom in", pageSees: true },
  { chord: "Ctrl+-", platforms: WL, owner: "Chrome", action: "Zoom out", pageSees: true },
  { chord: "Ctrl+0", platforms: WL, owner: "Chrome", action: "Reset zoom", pageSees: true },
  // --- Windows and GNOME system chords ---------------------------------------------------
  { chord: "Ctrl+Shift+Escape", platforms: ["windows"], owner: "Windows", action: "Task Manager", pageSees: false },
  { chord: "Ctrl+Alt+Delete", platforms: ["windows"], owner: "Windows", action: "Security screen", pageSees: false },
  { chord: "Alt+Tab", platforms: WL, owner: "Windows", action: "Switch apps", pageSees: false },
  { chord: "Alt+F4", platforms: WL, owner: "Windows", action: "Close window", pageSees: false },
  { chord: "Ctrl+Alt+T", platforms: ["linux"], owner: "GNOME", action: "Open terminal (Ubuntu)", pageSees: false },
  { chord: "Ctrl+Alt+ArrowUp", platforms: ["linux"], owner: "GNOME", action: "Switch workspace", pageSees: false },
  { chord: "Ctrl+Alt+ArrowDown", platforms: ["linux"], owner: "GNOME", action: "Switch workspace", pageSees: false },
  { chord: "Ctrl+Alt+ArrowLeft", platforms: ["linux"], owner: "GNOME", action: "Switch workspace", pageSees: false },
  { chord: "Ctrl+Alt+ArrowRight", platforms: ["linux"], owner: "GNOME", action: "Switch workspace", pageSees: false },
  { chord: "Ctrl+Alt+L", platforms: ["linux"], owner: "GNOME", action: "Lock screen (Ubuntu)", pageSees: false },
  // --- Text editing that the app must not take from the editor or search box -------------
  ...(["Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "Ctrl+Z", "Ctrl+Y", "Ctrl+Shift+Z", "Ctrl+Backspace",
    "Ctrl+ArrowLeft", "Ctrl+ArrowRight"].map((chord): Reserved => (
    { chord, platforms: WL, owner: "Text editing", action: "Edit text", pageSees: true }))),

  // --- Chrome, Mac -----------------------------------------------------------------------
  { chord: "Cmd+N", platforms: MAC, owner: "Chrome", action: "New window", pageSees: false },
  { chord: "Shift+Cmd+N", platforms: MAC, owner: "Chrome", action: "New Incognito window", pageSees: false },
  { chord: "Cmd+T", platforms: MAC, owner: "Chrome", action: "New tab", pageSees: false },
  { chord: "Shift+Cmd+T", platforms: MAC, owner: "Chrome", action: "Reopen closed tab", pageSees: false },
  { chord: "Cmd+W", platforms: MAC, owner: "Chrome", action: "Close tab", pageSees: false },
  { chord: "Shift+Cmd+W", platforms: MAC, owner: "Chrome", action: "Close window", pageSees: false },
  { chord: "Alt+Cmd+ArrowRight", platforms: MAC, owner: "Chrome", action: "Next tab", pageSees: false },
  { chord: "Alt+Cmd+ArrowLeft", platforms: MAC, owner: "Chrome", action: "Previous tab", pageSees: false },
  ...["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d): Reserved => (
    { chord: `Cmd+${d}`, platforms: MAC, owner: "Chrome", action: "Go to tab", pageSees: true })),
  { chord: "Cmd+M", platforms: MAC, owner: "macOS", action: "Minimize", pageSees: false },
  { chord: "Cmd+H", platforms: MAC, owner: "macOS", action: "Hide app", pageSees: false },
  { chord: "Cmd+Q", platforms: MAC, owner: "macOS", action: "Quit", pageSees: false },
  { chord: "Cmd+L", platforms: MAC, owner: "Chrome", action: "Focus address bar", pageSees: true },
  { chord: "Cmd+P", platforms: MAC, owner: "Chrome", action: "Print", pageSees: true },
  { chord: "Cmd+S", platforms: MAC, owner: "Chrome", action: "Save page", pageSees: true },
  { chord: "Cmd+O", platforms: MAC, owner: "Chrome", action: "Open file", pageSees: true },
  { chord: "Cmd+R", platforms: MAC, owner: "Chrome", action: "Reload", pageSees: true },
  { chord: "Shift+Cmd+R", platforms: MAC, owner: "Chrome", action: "Hard reload", pageSees: true },
  { chord: "Alt+Cmd+U", platforms: MAC, owner: "Chrome", action: "View source", pageSees: true },
  { chord: "Alt+Cmd+J", platforms: MAC, owner: "Chrome", action: "JavaScript console", pageSees: "verify" },
  { chord: "Alt+Cmd+I", platforms: MAC, owner: "Chrome", action: "Developer Tools", pageSees: "verify" },
  { chord: "Cmd+D", platforms: MAC, owner: "Chrome", action: "Bookmark page", pageSees: true },
  { chord: "Shift+Cmd+D", platforms: MAC, owner: "Chrome", action: "Bookmark all tabs", pageSees: true },
  { chord: "Cmd+F", platforms: MAC, owner: "Chrome", action: "Find", pageSees: true },
  { chord: "Cmd+G", platforms: MAC, owner: "Chrome", action: "Next match", pageSees: true },
  { chord: "Shift+Cmd+G", platforms: MAC, owner: "Chrome", action: "Previous match", pageSees: true },
  { chord: "Cmd+E", platforms: MAC, owner: "Chrome", action: "Search selected text", pageSees: true },
  { chord: "Alt+Cmd+F", platforms: MAC, owner: "Chrome", action: "Search the web", pageSees: true },
  { chord: "Shift+Cmd+H", platforms: MAC, owner: "Chrome", action: "Home page", pageSees: true },
  { chord: "Cmd+[", platforms: MAC, owner: "Chrome", action: "Back", pageSees: true },
  { chord: "Cmd+]", platforms: MAC, owner: "Chrome", action: "Forward", pageSees: true },
  { chord: "Cmd+ArrowLeft", platforms: MAC, owner: "Chrome", action: "Back (outside text fields)", pageSees: true },
  { chord: "Cmd+ArrowRight", platforms: MAC, owner: "Chrome", action: "Forward (outside text fields)", pageSees: true },
  { chord: "Shift+Cmd+I", platforms: MAC, owner: "Chrome", action: "Email page link", pageSees: true },
  { chord: "Cmd+,", platforms: MAC, owner: "Chrome", action: "Settings", pageSees: "verify" },
  { chord: "Shift+Cmd+B", platforms: MAC, owner: "Chrome", action: "Bookmarks bar", pageSees: true },
  { chord: "Alt+Cmd+B", platforms: MAC, owner: "Chrome", action: "Bookmark Manager", pageSees: true },
  { chord: "Cmd+Y", platforms: MAC, owner: "Chrome", action: "History", pageSees: true },
  { chord: "Shift+Cmd+J", platforms: MAC, owner: "Chrome", action: "Downloads", pageSees: true },
  { chord: "Shift+Cmd+M", platforms: MAC, owner: "Chrome", action: "Switch profile / Guest", pageSees: "verify" },
  { chord: "Alt+Shift+Cmd+I", platforms: MAC, owner: "Chrome", action: "Feedback form", pageSees: "verify" },
  { chord: "Alt+Cmd+N", platforms: MAC, owner: "Chrome", action: "Split view", pageSees: "verify" },
  { chord: "Cmd+=", platforms: MAC, owner: "Chrome", action: "Zoom in", pageSees: true },
  { chord: "Cmd+-", platforms: MAC, owner: "Chrome", action: "Zoom out", pageSees: true },
  { chord: "Cmd+0", platforms: MAC, owner: "Chrome", action: "Reset zoom", pageSees: true },
  // --- macOS system ----------------------------------------------------------------------
  { chord: "Cmd+Space", platforms: MAC, owner: "macOS", action: "Spotlight", pageSees: false },
  { chord: "Alt+Cmd+Space", platforms: MAC, owner: "macOS", action: "Spotlight in Finder", pageSees: false },
  { chord: "Ctrl+Cmd+Space", platforms: MAC, owner: "macOS", action: "Character Viewer", pageSees: false },
  { chord: "Shift+Cmd+Space", platforms: MAC, owner: "macOS", action: "Ask Siri about the window", pageSees: false },
  { chord: "Shift+Cmd+3", platforms: MAC, owner: "macOS", action: "Screenshot", pageSees: false },
  { chord: "Shift+Cmd+4", platforms: MAC, owner: "macOS", action: "Screenshot selection", pageSees: false },
  { chord: "Shift+Cmd+5", platforms: MAC, owner: "macOS", action: "Screenshot / recording", pageSees: false },
  { chord: "Shift+Cmd+6", platforms: MAC, owner: "macOS", action: "Ask Siri about the selection", pageSees: false },
  { chord: "Cmd+Tab", platforms: MAC, owner: "macOS", action: "Switch apps", pageSees: false },
  { chord: "Cmd+`", platforms: MAC, owner: "macOS", action: "Switch windows", pageSees: false },
  { chord: "Ctrl+ArrowUp", platforms: MAC, owner: "macOS", action: "Mission Control", pageSees: false },
  { chord: "Ctrl+ArrowDown", platforms: MAC, owner: "macOS", action: "App windows", pageSees: false },
  { chord: "Ctrl+Cmd+F", platforms: MAC, owner: "macOS", action: "Full screen", pageSees: false },
  { chord: "Ctrl+Cmd+Q", platforms: MAC, owner: "macOS", action: "Lock screen", pageSees: false },
  { chord: "Alt+Cmd+Escape", platforms: MAC, owner: "macOS", action: "Force quit", pageSees: false },
  { chord: "Shift+Cmd+Q", platforms: MAC, owner: "macOS", action: "Log out", pageSees: false },
  { chord: "Alt+Cmd+D", platforms: MAC, owner: "macOS", action: "Show or hide the Dock", pageSees: false },
  { chord: "Alt+Cmd+H", platforms: MAC, owner: "macOS", action: "Hide other apps", pageSees: false },
  { chord: "Alt+Cmd+M", platforms: MAC, owner: "macOS", action: "Minimize all", pageSees: false },
  { chord: "Alt+Cmd+W", platforms: MAC, owner: "macOS", action: "Close all windows", pageSees: false },
  // --- Text editing ----------------------------------------------------------------------
  ...(["Cmd+C", "Cmd+V", "Cmd+X", "Cmd+A", "Cmd+Z", "Shift+Cmd+Z", "Alt+Backspace"].map((chord): Reserved => (
    { chord, platforms: MAC, owner: "Text editing", action: "Edit text", pageSees: true }))),
];
