# Cross-platform shortcut check (manual, before each release)

Spec: **Platforms and reserved shortcuts** (#322). Automated coverage:

- `src/lib/keymap.test.ts`: every mode against every key press (pure state machine).
- `src/lib/reservedShortcuts.test.ts`: no app shortcut collides with an OS or Chrome shortcut
  unless the collision is recorded with a reason.
- Playwright on macOS, Windows and Ubuntu runners (CI job `e2e-cross-platform`).

What none of those can show: a headless browser delivers every synthetic key to the page, so it
cannot tell which keys the real browser or OS takes first. Check these by hand in Chrome, once
in a normal tab and once in the installed app window (Install Note Dude from the address bar).

Mark each cell ✓ (the app acts), ✗ (the browser or OS acts instead), or n/a.

| # | Check | Mode | macOS | Windows | Linux |
|---|---|---|---|---|---|
| 1 | `Shift+Cmd/Ctrl+L` adds a checklist box | Editing | | | |
| 2 | `Shift+Cmd/Ctrl+T` adds a box in the installed app window (in a tab Chrome reopens a tab: expected) | Editing | | | |
| 3 | `Shift+Cmd/Ctrl+I` marks in progress (Windows/Linux: DevTools must not open) | Editing | | | |
| 4 | `Shift+Cmd/Ctrl+D` marks done (no bookmark dialog) | Editing | | | |
| 5 | `Shift+Cmd/Ctrl+A` opens the file picker (Windows/Linux: no tab search) | Editing | | | |
| 6 | `Shift+Cmd/Ctrl+A` selects only the note's text | Idle | | | |
| 7 | `Shift+Cmd/Ctrl+M` toggles raw Markdown (if Chrome opens the profile menu, record ✗; bare `m` is the primary) | Idle | | | |
| 8 | `m` toggles raw Markdown | Idle | | | |
| 9 | `⌘[` / `⌘]` move through note history and the page does not navigate away | Idle, Editing | | n/a | n/a |
| 10 | `Alt+←` / `Alt+→` move through note history and the page does not navigate away (#328) | Idle, Editing | n/a | | |
| 11 | `Cmd/Ctrl+/` opens the help overlay from Idle, Editing and Search | All | | | |
| 12 | `Cmd/Ctrl+C` with nothing selected copies the whole note; with a selection copies only it | Idle | | | |
| 13 | `Alt+Cmd/Ctrl+1`, `2`, `3`, `0` set headings (macOS: Option does not type `¡`) | Editing | | | |
| 14 | `Shift+Cmd/Ctrl+7`, `8`, `9` toggle lists | Editing | | | |
| 15 | Esc, `Shift+Esc` leave the editor (Windows/Linux: Chrome Task Manager may open on Shift+Esc; plain Esc must work) | Editing | | | |
| 16 | German keyboard layout: AltGr+7/8/9/0 type `{ [ ] }` in the editor and the search box, and change no heading | Editing, Search | n/a | | |
| 17 | Polish or French layout: AltGr letters (`ą`, `€`) type normally | Editing | n/a | | |
| 18 | Caps Lock on: `Shift+Y` archives, the mode line shows CAPS LOCK | Idle | | | |
| 19 | Ctrl+↑ / Ctrl+↓ in the tag dropdown: the OS acts (Mission Control, workspace) and the dropdown does not move | Search | | | |
| 20 | Tab in the editor inserts a tab off a list line; Ctrl+Tab still switches browser tabs | Editing | | | |

Record the Chrome version and OS version with each run. Any ✗ outside the expected cases is a
bug against #322.
