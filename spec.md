# notedude - Specification

## Overview

A keyboard-driven note-taking app combining Google Keep's keyboard navigation with Apple Notes' layout and features. Built with Next.js.

## Mobile Support

notedude runs on phones as an installable PWA. It previously refused to load on any mobile user-agent; that block was removed in #108.

Below a **640px** viewport the three-pane layout cannot fit, so the list and content panes are shown **one at a time**:

- The list pane opens first, at full width. The content pane and the vertical rule between panes are not rendered
- Tapping a note in the list opens it **in the editor, in Editing State** (a phone has no `e` key to hand, and the list offers nothing to select or copy). On desktop a click only selects, and so does a **mouse** click in a narrow desktop window: only a touch tap (`pointerType === "touch"`) opens the editor (#327). Once in a note, `← notes` (`Esc`) saves and returns to the list; the read-only pane is not reachable on a phone, which is why tapping the pane has no edit behaviour to specify there
- A toolbar (`data-testid="mobile-toolbar"`) sits above the footer carrying the two actions that are otherwise keyboard-only:
  - **`$ new note█`** (`data-testid="mobile-compose"`) in list view — equivalent to `c`, and inherits the active filter's tags the same way
  - **`$ cd ..`** (`data-testid="mobile-back"`) in content view — equivalent to `Esc`: it commits the edit, then returns to the list
  - Both are drawn as shell prompts, not boxed buttons: a dim `$`, the command, and (on compose) a blinking block cursor that holds still under `prefers-reduced-motion`. They remain real `<button>`s spanning the row, at least 44px tall
  - **`[keys]`** (`data-testid="mobile-keys-toggle"`) at the right of the toolbar, idle state only, opens the **command keypad**
- **Command keypad** (`data-testid="command-keypad"`): a pad of exactly the keys that do something in idle state — `c C e i / o ?`, `j k z Z p P Y`, `t d b l m`, `esc` and `↵` — and no alphabet, so it can command a note but not type into one. Each tap dispatches the same `keydown` a hardware key would, so chords (`t` `t`) and shifted commands (`C`, `Z`) behave identically and no command is implemented twice. The pad takes no focus, so it never raises the native keyboard. It shows only in idle state (editing and searching use the native keyboard) and its open/closed choice is remembered per device (`localStorage` `notedude:keypad`)
- **Search field**: tapping it must raise the keyboard on iOS, which only does so for an input that is focused and not read-only *inside the tap*. The field is read-only in idle, so the tap handler makes it editable and re-focuses it synchronously, before the app moves to search state
- Entering editing by any route — including `c` from a hardware keyboard on a narrow window — surfaces the content pane
- At 640px and above the layout, the toolbar, and every keyboard shortcut are **unchanged**

The breakpoint is evaluated on the client after mount, so the server-rendered markup is always the desktop layout (the app is a static export and has no request-time viewport).

### Web Share Target

The manifest registers notedude as an Android share target, so text can be sent to it from any app without opening notedude first.

- Android opens `/share` with `title`, `text` and `url` query params (`method: "GET"` — a POST target would need a service worker fetch handler, which the static export does not have)
- `/share` joins the non-empty values with newlines in that order, dropping duplicates — a shared link commonly arrives as both `text` and `url`
- The result is parked in `localStorage` under `notedude:pendingShare`, and the route `replace`s itself with `/`, so a back press from the note leaves the app rather than re-triggering the share
- **Hosting**: the static export emits this route as `share.html`, not `share/index.html`, so Firebase's catch-all rewrite (`**` → `/index.html`) would otherwise swallow `/share` and serve the root page — silently doing nothing. `firebase.json` carries an explicit `/share` → `/share.html` rewrite **above** the catch-all, since the first matching rewrite wins. The same catch-all still shadows `/test`, which is why that route resolves to the login page in production
- The app claims a parked share on mount, **exactly once** (claiming clears the key, so a reload cannot resurrect it), and opens it as a new note

Unlike a note created with `c`, a shared note is **written immediately** and is never subject to the discard-if-untouched rule (see **Composing a Note**): its content came from a deliberate action in another app, so it is real from the start.

If no user is signed in when the share arrives, the payload stays parked and is claimed after sign-in.

### Sign-in: popup vs redirect

**Same-origin auth handler (#364, #260).** Sign-in runs through Firebase's auth handler (`/__/auth/handler`) and a hidden iframe (`/__/auth/iframe`) on the `authDomain`. With the default `<project>.firebaseapp.com` that is a third site next to `app.notedude.app`, and browsers that partition third-party storage (every iOS browser, since all of them are WebKit; Safari and Firefox on desktop; Chrome 115+) split the handler's storage from the app's, so the credential never comes back. On iPhone this surfaced as Google's handler page stopping on "Unable to process request due to missing initial state" (#364), and in the home-screen app as an empty login screen after Google accepted the password (#260). Firebase Hosting serves both reserved paths on every domain of the project, without the `X-Frame-Options: DENY` header `firebase.json` applies to the app's own pages (checked on production and DEV, 2026-12-22). So **every client on a registered host initialises Firebase with that host as `authDomain`**, popup and redirect alike. Production registers `app.notedude.app` and `notedude-app.web.app` (`PRODUCTION_SAME_ORIGIN_AUTH_HOSTS`); DEV lists its hosts in `NEXT_PUBLIC_SAME_ORIGIN_AUTH_HOSTS`. Any other host (preview channels, localhost) keeps `<project>.firebaseapp.com`.

**Console prerequisite, before a build with a newly registered host ships:** `https://<host>/__/auth/handler` must be an Authorized redirect URI on that project's "Web client (auto created by Google Service)" (its domain first added under Google Auth Platform → Branding → Authorized domains), and the host must be an Authorized domain in its Firebase Authentication. A registered host without the redirect URI fails every sign-in on it with `redirect_uri_mismatch`.

`signInWithPopup` is the flow for **desktop and Android**, including the installed desktop PWA.

**iOS and iPadOS use `signInWithRedirect`** when either:
- the page is on a registered host. A popup on iOS opens as a separate tab, and in-app browsers turn it into a navigation, so its session storage is not the app tab's; the redirect keeps the whole round trip in one tab, and with a same-origin handler nothing crosses a storage partition (#364);
- the app runs from the home screen, on any host, because there a popup opens in a detached context that never returns a credential at all (#111).

An iOS browser tab on an unregistered host keeps the popup, since a redirect through a cross-origin handler fails outright there. iOS is identified by an iOS user-agent (or an iPadOS one, which reports as a Mac and is disambiguated by `maxTouchPoints`); Chrome, Firefox and Edge for iOS all carry `iPhone`/`iPad` in theirs. Standalone means `display-mode: standalone` or the iOS-only `navigator.standalone`.

The rule never sends a desktop client to the redirect, because the broad version regressed the desktop PWA (#132): routing *any* `display-mode: standalone` client, or any device whose **primary** pointer is coarse, to the redirect sent an installed desktop PWA through a cross-origin handler, and picking an account returned the user to the login screen, signed out and with no error.

If a redirect sign-in returns with no credential and no user, the login screen says `sign-in didn't finish` instead of showing nothing. The app records that it left for Google in `localStorage` (`notedude:redirectPending`) and reads it once on return.

The redirect result is claimed on mount before the auth listener is attached, so a returning user is not flashed the login screen.

A failed sign-in **shows an error on the login screen**. Failures used to be invisible: `auth/popup-closed-by-user` was discarded and every other error became an unhandled rejection, so a broken sign-in was indistinguishable from a no-op. Deliberately dismissing the popup is still silent — that is a user choice, not a failure.

### Install appearance

`background_color` and `theme_color` in the manifest are `#1a1a1a`, matching the app's dark default. They previously described a white/black app, which made the generated launch splash flash white on every cold start of the installed PWA (#109).

## UI Layout

The app consists of three panes:

### The page never scrolls

The app owns exactly the viewport and no more. The document itself is **never scrollable**: `scrollHeight` always equals the viewport height, in every state — idle, search, with the tag dropdown open, and while browsing filtered results. Scrolling happens **inside** the list pane and the content pane, never at the page level.

This is a correctness requirement, not a cosmetic one. When the page can scroll, the account header scrolls out of view and the whole UI appears to drift up and down as the note list changes size underneath it. See #124.

Three rules keep it true:

- `html` and `body` carry no margin and are exactly viewport-height. Without this the default 8px body margin alone makes a `100vh` child overflow by 16px.
- Every flex item in the vertical chain that wraps a scrollable region sets **`min-height: 0`**. A flex item's default `min-height: auto` resolves to its *content's* height, so a `flex: 1` wrapper silently refuses to shrink below its content and pushes the page taller than the viewport. This is what broke it in #124: the wrapper around `<App>` rendered 893px tall inside a 720px `100vh` container.
- The header row (account email + logout, or the demo-mode banner) is **`flex-shrink: 0`**, so it can never be compressed, and the container clips rather than scrolls.

### Header (account row)

Above the app, the authenticated and demo shells each render a header row. It is **always visible and never moves** — its position must be byte-identical across idle, search, dropdown-open, and result-browsing states. It is outside the app's own scroll regions and cannot be scrolled away.

Both headers carry `export` and `import` links (`data-testid="export-link"` / `"import-link"`) — the pointer route to **Export / Import**.

### Top Pane (Search Bar)
- Contains a search/filter input field (similar to Google Keep)
- Used to filter the message list
- The tag suggestion dropdown is **overlaid, not inserted into the flow** (`position: absolute`, matching the in-editor completion dropdown). Opening or closing it must not move the panes below it — it used to push them down 48px and pull them back. See #124

### Left Pane (List Pane)
- Displays a list of notes in Apple Notes style (see **Note List Item Display** below)
- The currently selected note is visually highlighted
- The list pane always scrolls to keep the selected note on screen (#193) — after `j`/`k`, a search filter, cancelling a search, or any other change to the selection or the visible rows. It scrolls the minimum distance (`block: "nearest"`), so a row already in view never moves.
- Filtered by the active Message Filter (if any)

### Right Pane (Content Pane)
- Displays the content of the selected note
- Editable when in Editing State
- Read-only when in Idle State
- Blank when no note is selected (e.g. the active filter matches nothing — see Behaviors)
- Text renders at an **identical position** in read and edit modes. The editing `<textarea>` carries no padding of its own (the browser default `padding: 2px` is reset), so content does not shift when entering or leaving Editing State. See #91 / #31
- Read mode renders Markdown; edit mode shows the raw source; `m` in read mode shows the source read-only. See **Markdown**
- **Tab in the editor** (#175): in Editing State, off a list line, `Tab` inserts a literal `\t` at the caret instead of moving focus, so ASCII tables can be typed. `Shift+Tab` and modified Tab combos keep the browser default. On a list line Tab / Shift+Tab indent and outdent instead — see **`Tab` shares with #154**.
  - A modifier combo was not an option: `Cmd+Tab` is the macOS app switcher and `Ctrl+Tab` is the browser's next-tab key, and neither reaches the page. Gmail has no insert-tab shortcut. Its nearest one, `⌘]` ("indent more"), is already NoteDude's history-forward key.
  - The editor does not trap focus, because `Esc` still saves and leaves it.
  - The tab is inserted through the textarea's native edit path (`insertText`), so native undo (`⌘Z`) removes it like any typed character.
  - Tabs render at the same width in read and edit modes (default `tab-size`; the read view uses `white-space: pre-wrap`).

## Data Model

### Note
| Field     | Type     | Description                          |
|-----------|----------|--------------------------------------|
| id        | string   | Unique identifier                    |
| content   | string   | Full note content                    |
| title     | string   | Derived — see Note List Item Display |
| pinned    | boolean  | Pinned to top of list in idle mode   |
| tagPinned | boolean  | Pinned to top of filtered results when first tag matches query |
| createdAt | datetime | Creation timestamp                   |
| updatedAt | datetime | Last modification timestamp          |

### Message Filter
| Field | Type   | Description                        |
|-------|--------|------------------------------------|
| query | string | Current search/filter query string |

## Application States

### 1. Idle State (IS)
- **Default state** on app launch
- No editing is active
- App listens for keyboard commands
- The last selected note (or first note in a new session) is selected
- Selected note content is displayed (read-only) in Content Pane

### 2. Editing State (ES)
- Note content is editable in the Content Pane
- Keyboard shortcuts are intercepted only for exit commands
- **An existing note becomes editable only with `e` or `i` (#327).** Nothing else puts a note
  that already exists into Editing State: not `Enter`, a click, a double-click, focus or blur,
  clearing the search, or `⌘[` / `⌘]`. Creating a note opens the new note
  for editing (`c`, `Shift+C`, the compose button, a share). Two further routes exist because
  there is no keyboard: a **touch** tap on a note in the single-pane (phone) layout, and clicking
  another note in the list **while already editing**, which saves the note being left and keeps
  editing on the target (#169). `⌘[` / `⌘]` always land out of Editing State, even when pressed
  while editing (#328). A mouse click
  in a narrow desktop window only selects. Pinned by `src/lib/keymap.test.ts` (no key but
  `e`, `i`, `c`, `Shift+C` enters Editing from Idle or Search) and `e2e/edit-entry.spec.ts`.
- **Editing opens with `e`, never with `Enter`.** `Enter` is the reflex key — pressed after
  navigating, after a search, after anything — and in Editing State every bare key types
  instead of commanding, so an accidental entry reads as the keyboard having stopped
  working. It is also the key most likely to be held down while text is selected, where it
  replaces the selection. `Enter` therefore keeps one meaning per state and none of them
  switch modes: a newline in the editor, apply-filter in search, nothing at all in idle.
  `e` matches the single-key idiom of `j` `k` `p` `c` `t` and is not pressed by reflex (#155).
  `i` is an alias for `e`, as insert mode in Vim; it is likewise a single letter that is not
  pressed by reflex (#217).

- **Mode line (#188).** Editing State was only distinguishable from Idle by the caret, which
  is easy to miss on coming back to the app. Copying Vim, a one-line mode line sits at the
  bottom of the window (above the footer / mobile toolbar) and reads `-- INSERT --` while
  editing; it is blank in Idle, as Vim's normal mode is. The row is always rendered at a fixed
  height, so entering or leaving Editing State moves nothing (`data-testid="mode-line"`).
  It carries a constant 6px (`space.sm`) margin above it, in every state, so the selected
  list row and the content pane never touch it (#237).
  Search State shows nothing in it. Its right-hand side carries the save status when a write
  is failing, offline, too long or slow — see **Save reliability** (#76).
- **Caps Lock indicator (#232).** Idle shortcuts are case-sensitive bare keys (`c` vs
  `Shift+C`, `p` vs `Shift+P`), so with Caps Lock on `c` arrives as `C` without Shift,
  matches nothing, and the keyboard seems dead. While Caps Lock is on, the mode line shows
  `CAPS LOCK` (`data-testid="caps-lock"`) after the mode text, in every state. The state is
  read from `getModifierState("CapsLock")` on key and mouse events; browsers do not expose it
  without an event, so the indicator appears from the first key or click after load. It sits
  inside the fixed-height mode line, so it never moves the layout.
- **Leaving the app ends editing (#187).** When the window loses focus (`window` `blur`) or
  the tab becomes hidden (`visibilitychange`), Editing State runs the same path as `Esc`:
  save, discard-if-empty (undoable, #159), return to Idle. Only the window itself counts —
  `blur` does not bubble, so the textarea or the tag popover losing focus inside the app does
  not end editing. Idle and Search State ignore it.
- **Editing times out (#160).** Leaving the window ends editing at once (#187, above), but an
  editor the user has forgotten about with the window still focused keeps swallowing
  shortcuts, because every bare key types instead of commanding. After **15 minutes** with no
  keystroke or pointer input, Editing State therefore runs the same path as `Esc`: save,
  discard-if-empty, return to Idle. Any keystroke or pointer press restarts the countdown
  with the cursor untouched. Idle and Search State are unaffected.
- **Background work never moves the caret or overwrites in-flight text (#169).** While a note
  is in the editor, nothing but the user's own input changes its text: the 500ms debounced
  save, the Firestore snapshot that echoes it back (which can be older than what is on
  screen — the user typed on while the write was in flight), and snapshots from other tabs
  or devices all leave the textarea's value and selection alone. The snapshot merge keeps
  the local copy of **the note on screen in the editor**, however editing was reached — `e`,
  a click, `c`, `⌘[` / `⌘]` history navigation, or clicking another note in the list while
  editing. (The last two used to bypass the merge's bookkeeping, so the echo of the user's
  own save erased whatever they had typed since it was sent and threw the caret to the end.)
  Remote changes to that note are applied once editing ends.
- **Rich-text paste inserts in place (#169).** Pasting HTML (converted to plain text, lists
  kept) goes through the textarea's own edit path, like `Tab`: the caret is after the pasted
  text immediately, the selection it replaced is gone, and `⌘Z` undoes it. It no longer
  rewrites the whole value, which parked the caret at the end of the note for a frame — any
  keystroke in that frame landed there.

### 3. Search State (SS)
- Search bar in Top Pane is focused and editable
- User types a filter query

### 4. Tag Substitution (SS-sub)
- A sub-state of SS, reached from the tag dropdown with `Shift+Backspace`
- The search bar becomes a substitution prompt; the same input now holds the replacement
- `data-state` is `substitute`. See **Tag Substitution**

## State Transitions

```
App Start → IS

IS → 'c'                    → ES    (new note created, inheriting the active filter's tags)
IS → 'Shift+C'              → ES    (filter cleared, new blank note created)
IS → 'e' / 'i'              → ES    (selected note becomes editable, cursor at end)
IS/SS → '⌘[' / '⌘]'         → IS    (previous / next note selected; never editable, #327)
IS → '/'                    → SS    (search bar focused)
IS → 'Esc Esc'              → IS    (message filter cleared)

ES → 'Esc'                  → IS    (edits saved)
ES → '⌘[' / '⌘]'            → IS    (edits saved, previous / next note selected, #328)
ES → 'Cmd/Ctrl + Enter'     → IS    (edits saved)
ES → window loses focus     → IS    (edits saved, same as Esc — #187)
ES → 15 min without input  → IS    (edits saved — inactivity timeout, #160)

SS → 'Enter'                → IS    (message filter applied with current query)
SS → 'Esc'                  → IS    (filter applied, return to idle)
SS → 'Esc Esc'              → IS    (message filter cleared)
IS/ES/SS/SS-sub → '⌘K'      → SS    (command menu: open edit saved, `/` typed, #312)
SS → 'Enter' on a command   → IS    (command menu: the command then runs as its shortcut would)
SS → 'Esc' in command menu  → IS    (menu closed, filter as before)

SS → 'Shift+Backspace'      → SS-sub (tag highlighted: open substitution prompt)
SS-sub → 'Enter'            → IS    (substitution applied to every note carrying the tag)
SS-sub → 'Esc'              → SS    (cancelled; previous query and filter restored)
```

## Keyboard Shortcuts

| Shortcut         | From State | Action                                      |
|------------------|------------|---------------------------------------------|
| `c`              | IS         | Create new note inheriting the active filter's tags, enter editing state |
| `Shift+C`        | IS         | Clear the active filter, create a new blank note, enter editing state    |
| `e` / `i`        | IS         | Edit selected note, cursor at end of content (`i` is the Vim insert alias, #217)|
| `⌘C` / `Ctrl+C`  | IS         | Copy the selected note's full content to the clipboard. With text selected, the browser's own copy runs instead. See **Copying a note** |
| `Shift+⌘A` / `Shift+Ctrl+A` | IS | Select all the text of the selected note (the note only, not the whole page). The selection can then be copied with `⌘C` |
| `/`              | IS         | Focus search bar, enter search state        |
| `j` / `↓`        | IS         | Select next note in list                    |
| `k` / `↑`        | IS         | Select previous note in list                |
| `Esc Esc`        | IS         | Clear message filter                        |
| `t` then `b`     | IS         | Show the backlog (`#task` filter), select first matching note |
| `t` then `o`     | IS         | Show todo (`#task-todo` filter), select first matching note |
| `t` then `t`     | IS         | Show today (`#task-today` filter), select first matching note |
| `t` then `d`     | IS         | Show done (`#task-done` filter), select first matching note |
| `t` then `m`     | IS         | Open task-move overlay to move the selected note to a task list (see **Task lists**) |
| `p`              | IS         | Toggle regular pin on selected note (idle-mode top only)    |
| `Shift+P`        | IS         | Toggle tag-pin on selected note (search-mode top when first tag matches) |
| `?`              | IS         | Show keyboard shortcuts help overlay                        |
| `⌘/` / `Ctrl+/`  | IS/ES/SS   | Show keyboard shortcuts help overlay (works from any state)  |
| `Shift+D`        | IS         | Open `https://notedude.app#donate` in a new browser tab (was `d` then `d` before #174) |
| `r` then `r`     | IS         | Open `mailto:issues20260531@notedude.app` to report an issue |
| `d` then `m`     | IS         | Toggle dark/light mode                                      |
| `l` then `l`     | IS         | Log out the current user                                    |
| `Shift+Y`        | IS         | Toggle archive on the selected note. Active note: append `#archived`, move it to the archived section at the end of the list, select the next active note. Archived note: remove every `#archived` tag (unarchive), keep it selected. See **Archive** |
| `d` then `d`     | IS         | Permanently delete the selected note, after a confirmation dialog. See **Permanent Delete** |
| `z`              | IS         | Undo the last action — text edits included, coalesced into bursts (archive / delete / discard / pin / tag-pin / task-move / text) |
| `Shift+Z`        | IS         | Redo the last undone note action            |
| `Shift+E`        | IS         | Export all notes (including archived) to a `notedude-YYYY-MM-DD.json` backup file — see **Export / Import** |
| `Shift+I`        | IS         | Import notes from a backup file (opens the file picker) — see **Export / Import** |
| `m` / `Shift+⌘M` / `Shift+Ctrl+M` | IS | Toggle the selected note between rendered and raw Markdown, read-only (#12) |
| `1` … `9`        | IS         | Select the 1st … 8th note in the list; `9` selects the last |
| `⌘[` / `⌘]`      | IS/ES/SS/SS-sub | Back / forward through the notes selected before. Always lands on the target in Idle; an open edit is saved first (#327, #328). See **Navigation history** |
| `Alt+←` / `Alt+→` | IS/ES/SS/SS-sub | Windows and Linux only: the same as `⌘[` / `⌘]` (#328) |
| `⌘K` (`Ctrl+K` on Windows, Linux) | IS/ES/SS/SS-sub | Command menu: saves an open edit, opens Search with `/` typed. See **Command Menu** (#312) |
| `Esc`            | ES         | Save edits, return to idle                  |
| `Cmd/Ctrl+Enter` | ES         | Save edits, return to idle                  |
| `Alt+Cmd/Ctrl+1` | ES         | Title — toggle `# ` on the lines the selection touches |
| `Alt+Cmd/Ctrl+2` | ES         | Heading — toggle `## `                      |
| `Alt+Cmd/Ctrl+3` | ES         | Subheading — toggle `### `                  |
| `Alt+Cmd/Ctrl+0` | ES         | Body — strip any heading or list marker     |
| `Shift+Cmd/Ctrl+7` | ES       | Bulleted list — toggle `* `                 |
| `Shift+Cmd/Ctrl+8` | ES       | Dashed list — toggle `- `                   |
| `Shift+Cmd/Ctrl+9` | ES       | Numbered list — toggle `1. `                |
| `Shift+Cmd/Ctrl+L` | ES       | Checklist — add `- [ ] ` (todo) to the lines the selection touches, or remove the checklist if they all have one. Also `Shift+Cmd/Ctrl+T` where the browser delivers it. See **Checklists** |
| `Shift+Cmd/Ctrl+I` | ES       | In progress — mark `- [/] `; again unticks to `- [ ] ` |
| `Shift+Cmd/Ctrl+D` | ES       | Done — mark `- [x] `; again unticks to `- [ ] ` |
| `Shift+Cmd/Ctrl+A` | ES       | Attach a file — opens the file picker, inserts a reference at the caret. See **Attachments** |
| `o`              | IS         | Open the selected note's attachment (one: opens it; several: opens the attachment list). See **Attachments** |
| `Tab` / `Shift+Tab` | ES      | Indent / outdent a list item (list lines only) |
| `Enter`          | ES         | On a list item: open the next one. On an empty item: end the list |
| `Tab`            | ES         | Off a list line: insert a literal tab character at the caret (replaces any selection) — see **Tab in the editor** |
| `Enter`          | SS         | Apply filter, return to idle                |
| `Esc`            | SS         | Return to idle, keep filter                 |
| `Esc Esc`        | SS         | Clear filter, return to idle                |
| `Shift+Backspace`| SS         | Open the tag-substitution prompt for the highlighted tag (delete / rename / merge) |
| `Enter`          | SS-sub     | Apply the substitution to every note carrying the tag |
| `Esc`            | SS-sub     | Cancel, restoring the previous query and filter |

### Copying a note (#231)

In Idle State, `⌘C` / `Ctrl+C` copies the selected note to the clipboard.

- **Nothing selected** → the note's full raw content is copied, exactly as stored — Markdown
  markers and `#tags` included — and the mode line confirms with `copied note`.
- **Text selected on the page** → the app does nothing and the browser's native copy runs, so
  a partial selection copies exactly that selection.
- It never creates a note, changes the selected note, or leaves Idle State.
- If the clipboard cannot be written, the mode line says `couldn't copy`.
- With no note selected it does nothing.

`⌘C` rather than `Shift+C`: `Shift+C` is compose-clean (#100), and copy is the reflex.

**Modifier rules (#320).**

- `Cmd/Ctrl` in this table means exactly one of the two. Holding both is not a binding.
- `Esc` leaves the editor whatever modifiers are held, so the editor is never a trap.
- **AltGr is a character key, never a shortcut.** On Windows and Linux AltGr arrives as
  `Ctrl+Alt`, and on German, Polish, French, Nordic and many other layouts AltGr plus a digit
  types `{ [ ] }`, `@` or `²`. A key press with AltGr held (`getModifierState("AltGraph")`)
  is always text, so typing `}` never fires `Ctrl+Alt+0`.
- The whole table is implemented as a pure state machine in `src/lib/keymap.ts` and tested
  exhaustively, every mode against every key, in `src/lib/keymap.test.ts`.

**Bare-key idle shortcuts ignore modifier combinations.** A bare key such as `c` or `p` does
not fire while `⌘`, `Ctrl` or `Alt` is held unless that combination is explicitly bound.
Before this, `⌘C` matched the bare `c` and composed a new note instead of copying (#211).

### Platforms and reserved shortcuts (#322, #84, #298)

The app runs in Chrome on macOS, Windows and Linux. `Cmd/Ctrl` in this spec means `Cmd` on
macOS and `Ctrl` on Windows and Linux.

- **No shortcut may collide with one the OS or Chrome reserves** unless the collision is a
  recorded decision. `src/lib/reservedShortcuts.ts` lists the reserved chords per platform,
  taken from Chrome's and Apple's published shortcut lists, each marked with whether the page
  ever sees the key. `src/lib/reservedShortcuts.test.ts` resolves every app binding on each
  platform and fails on any collision that is not in its accepted list with a reason.
- A key the browser keeps for itself (it never reaches the page, such as `Shift+⌘T`) may only
  be bound as a secondary key with a primary that works everywhere (checklists use `Shift+⌘L`).
- The Playwright suite runs on macOS, Windows and Ubuntu (`ControlOrMeta` for the platform
  modifier). Headless browsers cannot show which keys the real browser takes before the page,
  so those are checked by hand before each release with `docs/qa/cross-platform-shortcuts.md`.

## Task lists

ToDude is a to-do list made of notes (#307): a task is a note that carries one list tag. There are
four lists, and these are their names everywhere the app names them.

| List | Tag | What goes there |
|------|-----|-----------------|
| **backlog** | `#task` | The default. Every new task starts here, and nothing in it is late |
| **todo** | `#task-todo` | Only what was deliberately marked high priority |
| **today** | `#task-today` | What the user means to do today. Whatever is left moves back to todo or backlog |
| **done** | `#task-done` | Finished |

- The backlog's tag is the bare `#task` because a task nobody has decided anything about is in the
  backlog. Any other `#task-<name>` is a list of the user's own: it is a task tag, with no shortcut
- **A task tag** is a bare `#task`, `#task-<name>`, or the older `#tasks-<name>`, in any case, not
  preceded by a letter, digit, `_` or `/` (so a link ending in `#task-3` is not a task). A bare
  `#tasks` is not a task tag. If a note has several, one decides which list it is in, and moving the
  note replaces only that one: first a named standard list (todo, today, done or an older tag), then
  a bare `#task`, then a list of the user's own. So `#tasks-acme #tasks-near-term` is in todo,
  and moved to today it reads `#tasks-acme #task-today`
- **Older tags** keep working, so no note drops out of its list. The app never rewrites them by
  itself: a note gets the current tag when the user moves it to a list (`t` `m`)

| Older tag | List |
|-----------|------|
| `#tasks-inbox`, `#tasks-shortterm`, `#tasks-longterm` (also spelled `-short-term`, `-long-term`), `#tasks-backlog`, `#task-backlog` | backlog |
| `#tasks-nearterm` (also spelled `-near-term`), `#tasks-todo` | todo |
| `#tasks-today` | today |
| `#tasks-done` | done |

- Searching for a list's current tag also finds notes with its older tags. Searching for an older
  tag finds only that tag
- The table lives in `src/lib/taskLists.ts`, with copies in notedude-core and notedude_mcp. Change
  all three together

## Tag Search Keyboard Shortcuts

From Idle State, pressing `t` arms a tag-shortcut prefix. A second key within 1500ms selects a preset tag filter:

| Second key | Tag applied / Action |
|------------|----------------------|
| `b`        | Show the **b**acklog: apply `#task` filter |
| `o`        | Show t**o**do: apply `#task-todo` filter   |
| `t`        | Show **t**oday: apply `#task-today` filter |
| `d`        | Show **d**one: apply `#task-done` filter   |
| `m`        | Open task-move overlay (includes done)     |

- The filter is applied immediately and the first matching note is selected
- If the second key is not one of the above, the prefix is cancelled silently **and the key does nothing else** (#320). The same holds for the other chords, `d d`, `d m`, `l l` and `r r`: an armed chord owns the next bare key. So `d` then `Shift+D` neither deletes nor opens the donate page, and `d`, `t`, `d` never deletes
- Chords with `⌘`, `Ctrl` or `Alt` held (`⌘C`, `⌘/`, `⌘[`) are not part of a chord and keep their own meaning
- A chord lapses after 1500ms, and is cancelled when a command leaves Idle State
- Shortcuts only fire from Idle State

## Command Menu (#312)

There is no separate palette overlay. The search prompt is the one place to type, the way a
command-line prompt works: plain text searches notes, and a query that **starts with `/`**
lists commands instead. Typing narrows the list by intent words ("bullet", "archive", "new",
"dark"), and every row shows the command's own shortcut, so using the menu teaches the keys.

- **Opening it.** From an empty search, type `/` (so `//` from Idle). From any mode, `⌘K`
  (Mac) / `Ctrl+K` (Windows, Linux) saves an open edit, opens Search and types the `/`. With a
  filter already applied, `/` opens Search on that query, so `//` appends to it; `⌘K` always
  works.
- **While it shows**, the note list keeps the filter it had: the `/…` query never filters
  notes. `↓` / `↑` move the highlight (the first row starts highlighted), `Enter` runs the
  highlighted command, `Esc` closes the menu and leaves Search with the filter as it was
  before. A click runs a row.
- **Running a command** leaves Search for Idle and then performs it exactly as its shortcut
  would, so a command and its key can never drift apart.
- **Editor-only commands** (headings, lists, checklist marks, attach a file) need the editor:
  running one opens the selected note for editing and the mode line names the shortcut to
  press. In the editor itself `/` types a slash; `Esc` (which saves), then `//`, or `⌘K`.
- No match: the menu says `no matching command`, and `Enter` just closes it.
- Searching for text that begins with `/` (a path like `/etc`): start the query with a space.
- Commands live in `src/lib/commands.ts`; its tests check that every command's chord resolves
  to the command it names.

## Navigation history (#321)

`⌘[` and `⌘]` move back and forward through the notes the user has selected, like a
browser's back and forward buttons with notes for pages.

- **Keys per platform** (#328). Mac: `⌘[` / `⌘]`, as in Slack and Notion. Windows and Linux:
  `Alt+←` / `Alt+→`, Chrome's and Slack's back / forward keys there. Both take over the browser's
  own back / forward while the app has focus, which would otherwise leave the app (notes have
  no URLs of their own). `Alt+←` / `Alt+→` are not bound on a Mac, where they move by word in
  text, and `Ctrl+[` is not used, since it is Escape in terminals and on some layouts.
  Everything said below about `⌘[` / `⌘]` holds for `Alt+←` / `Alt+→` too.

- **Every selection is a visit**, however it happened: `j` / `k`, a click, a search, a task
  filter, `c`. A visit is appended after the current position and drops every forward entry.
  Selecting the note already at the current position records nothing.
- `⌘[` / `⌘]` work from **every state** (Idle, Editing, Search, Tag Substitution) and always
  **select** the target and leave the app in Idle, for consistency: only `e` / `i` make an
  existing note editable (#327, #328). From Editing the open note is saved first (and an
  untouched new note discarded, as with `Esc`). Leaving Search this way keeps the typed query
  as the filter, as `Esc` does, and cancels a substitution prompt. If the target does not match
  the filter, the filter is cleared so the target can be shown, and the mode line says
  `filter cleared`.
  They do nothing while an overlay (help, delete confirmation, task-move, attachments) is open.
- Arriving at a note through history is **not** a visit, so going back and then forward
  returns exactly where the user was.
- **A note that no longer exists is skipped** (deleted, discarded, removed in another tab), in
  both directions. When nothing exists in that direction, nothing happens: no note changes
  and the state stays as it was.
- History holds the newest 200 entries and lives for the session only.
- `⌘` only, not `Ctrl`: `Ctrl+[` is Escape on some keyboards. A Windows and Linux binding is
  open in #298.

Implemented as pure functions in `src/lib/navHistory.ts`, tested against a reference model
over every sequence of seven operations and through the state machine over every six-key
sequence in `src/lib/navHistory.test.ts`.

## Task-Move Overlay

Pressing `t` then `m` in Idle State opens a task-move overlay on the selected note.

- Lists the four task lists, each with its name and tag: backlog `#task`, todo `#task-todo`, today `#task-today`, done `#task-done` (see **Task lists**)
- Tags are sorted by most recently used (most recent `updatedAt` of any note containing that tag or one of its older tags); unseen tags appear last in their natural order
- The first tag in the list is highlighted by default (`data-selected="true"`)
- `j` / `↓` and `k` / `↑` navigate the list
- `Enter` applies the highlighted tag to the selected note:
  - If the note already contains a task tag, current or older, it is replaced
  - Otherwise the tag is appended to the note content
  - The note is saved immediately
- `Esc` dismisses the overlay without changes
- Applying a tag is reversible with `z` — see **Undo / Redo**
- Has `data-testid="task-move-overlay"`

## Archive

### Archive is a tag in the note's content — by design (#75)

A note is archived **if and only if its content carries the `#archived` tag**. There is no
`archived` field on the note document and none is planned: tags are the app's folder system,
and archive is one more folder. Consequences that are intended, not bugs:

- Typing `#archived` into a note archives it; deleting the tag from the text unarchives it
- Search, the MCP server and Keep sync all see archive state the same way, because they read
  the same content
- No migration, no Firestore rules change: the data model is just `content`

What the design does guarantee:

- **Whole-tag matching only.** `#archived` counts only as a whole tag: preceded by the start
  of the content or whitespace, and followed by whitespace, `,`, `.` or the end of the
  content. `#archived-2024`, `#archivedstuff`, `#archive`, `example.com/#archived` and
  `foo#archived` are not archived. The same rule is used by the app, the MCP `delete_note`
  tool and Keep sync's scope check. (Quoted tags are #167's business; this rule does not
  change how quotes are treated.)
- **Idempotent archive.** Archiving an already-archived note never adds a second tag (#67).
- **Explicit unarchive, any time.** `Shift+Y` on an archived note unarchives it — no undo
  stack needed, so it works after a reload or days later.
- **Unarchive is complete and clean.** It removes **every** `#archived` tag, each together
  with the single space or tab in front of it (a tag at the start of a line takes the space
  after it instead). Nothing else in the content changes — no other whitespace is touched.
- **Never silently gone.** Archived notes stay listed below the divider (see below), and a
  note archived by typing the tag gets a notice (see **Archiving by typing**).

### `Shift+Y`

Pressing `Shift+Y` in Idle State **toggles** archive on the selected note.

The key is matched as Shift+Y however the browser reports it: `Y`, a lowercase `y` with Shift
held (Caps Lock on, or a tool that sends the base key plus Shift), or the `KeyY` key on a
non-Latin layout. Cmd+Y and Ctrl+Y are not archive (#168, not planned). See #295.

On an active note it archives:

- Appends ` #archived` to the note's content
- The note remains in the data store — it is not deleted
- After archiving, the next **active** note is selected (or the previous one if it was the last). Selection does not jump into the archived section
- Archiving is reversible with `z` — see **Undo / Redo**

On an archived note it unarchives:

- Removes every `#archived` tag as described above
- The note moves back to the active section and **stays selected**
- Unarchiving is itself undoable with `z` (which re-appends ` #archived`)

### The archived section

- Archived notes sort to the **end of the List Pane**, below a labelled divider (`data-testid="archived-divider"`), in **both Idle State and Search State**. They are never hidden outright — an archived note that cannot be seen cannot be recovered. See #95 / #96
  - Idle State: the archived section lists **all** archived notes, ordered like the active section (pinned first, then most recently modified first)
  - Search State: the archived section lists archived notes **matching the query**
- Archived notes are displayed at 50% opacity to distinguish them from active notes
- Archived notes are **keyboard-reachable**: `j` / `k` / `↑` / `↓` and the `1`–`9` jump keys traverse the whole list — active notes first, then archived notes
- Tags that appear only on archived notes are not offered as suggestions — see Tags

### Archiving by typing

- While editing, the list is frozen (order **and** section): a note does not jump below the
  divider the moment `#archived` is typed into it
- On leaving editing, a note that was active when editing began and is archived now moves to
  the archived section, stays selected, and the Mode Line shows the non-modal notice
  `archived — Shift+Y to restore` (`data-testid="mode-line"`). The notice clears on the next
  key press or after a few seconds. Nothing is blocked or confirmed

## Permanent Delete

Pressing `d` then `d` (vim's delete) in Idle State opens a terminal-style confirmation dialog; accepting it permanently deletes the selected note. See #174, #195.

- **Any note, active or archived** (#195; #174 originally limited it to archived notes). Deletion is the app's only irreversible action, so what guards a live note from two stray `d` presses is the confirmation dialog below, not an archive-first rule. Archiving remains the reversible alternative
- **Confirmation.** `dd` never deletes on its own. It opens a modal dialog (`delete-confirm-overlay`) styled like a terminal prompt — `delete "<title>"? [Enter] yes  [Esc] no`. `Enter` deletes; `Esc` cancels and leaves the note untouched. Every other key is swallowed while the dialog is open (no accidental navigation); clicking the scrim cancels. Because the dialog is a gate, a deletion needs `dd` then `Enter` — two deliberate steps
- The note's Firestore document is removed (`deleteDoc`), not tagged or flagged. In demo mode it is removed from local storage
- After deleting, the note at the same position is selected (or the previous one if the deleted note was last), mirroring archive
- Deleting is reversible with `z` **for as long as the tab is open, reloads included** — see **Undo / Redo**. Once the tab is closed the deletion is final
- The second `d` must follow within the usual 1500ms prefix window. `d` then `m` (dark mode) is unaffected
- `dd` does not fire in Editing or Search State
- Google Keep sync: deleting a note that is mapped to Keep counts as *leaving scope* (document removed) — the mapping is unlinked and the Keep note is left in place, per **Deletion and leaving scope**

## Undo / Redo

`z` undoes the last **note action**; `Shift+Z` redoes it. Both are Idle State only.

### What is undoable

Only actions taken *on* a note — the ones a single keystroke can perform, and therefore the ones a single mis-keystroke can perform by accident:

| Action              | Shortcut                | Reversal                                                        |
|---------------------|-------------------------|-----------------------------------------------------------------|
| Archive             | `Shift+Y`               | Strip the `#archived` tag                                        |
| Unarchive           | `Shift+Y` on an archived note | Re-append ` #archived`                                    |
| Permanent delete    | `d` → `d`               | Re-create the note under its original id from the snapshot held in the undo entry |
| Pin                 | `p`                     | Restore the previous `pinned` value                              |
| Tag-pin             | `Shift+P`               | Restore the previous `tagPinned` value                           |
| Move to task list   | `t` → `m` (or overlay click) | Restore the previous task tag as it was written, or remove it if the note had none |
| Tag substitution    | `Shift+Backspace` → `Enter` | Restore the pre-substitution content of every note the substitution touched |
| Text edit           | typing in the editor    | Restore the content as it stood when the burst of typing began   |
| Discard emptied note | emptying a written note, then exiting | Put the note back, with the content it held when it was discarded |

### Text editing

**Text edits are undoable with `z` from Idle State.** The editor is a plain `<textarea>`, and inside it the browser's own undo (`⌘Z`) handles fine-grained, per-keystroke recovery. `z` and `Shift+Z` are bound only in Idle State — in Editing State they type a literal `z`, and in Search State they type into the search bar.

**Every change to the text goes through the textarea's edit path** — typing, plain and rich paste, and the heading and list shortcuts (`insertText`), so each is in native `⌘Z` history *and* in the app-level stack. A formatting shortcut is a burst of its own: undo reverses the heading or list change alone, not the typing before it (#212).

**`⌘Z` in a freshly opened editor falls back to the app stack** (#212). A textarea that has just been mounted has no native history, so `⌘Z` there did nothing even when the note had just been edited. Until the first change in the newly opened editor, `⌘Z` / `⇧⌘Z` undo / redo the top entry of the app stack — **only if it is a text edit of this note**; any other entry (another note's edit, a pin, an archive) leaves `⌘Z` to the browser. After the first change, `⌘Z` is the browser's again.

What the app-level stack adds is the part native undo cannot do: **survive the textarea**. Native undo lives on the live element, so leaving editing, the inactivity timeout (#160) or a remount takes it with them, and before #159 that left an emptied note unrecoverable.

Edits are **coalesced into bursts** rather than recorded per keystroke, so one `z` reverses a spell of typing rather than one character:

- A burst opens on the first content change after entering editing, and on the first change after a pause of **1 second** or more.
- Every change within a burst extends it; none of them push a further entry.
- Leaving editing closes the current burst.

An entry records the content as it stood when the burst opened, so undo rewinds to before that spell of typing and redo puts it back.

### What is not

Note *creation* is also excluded: creation is not destructive.

The discard of an **untouched** note is excluded for the same reason — it held nothing the user wrote. The discard of a note the user *had* written into is **not** excluded: emptying an existing note removes it from the list, and that is real loss, so it is undoable (#159). The two are told apart by `isNew`, which is false from the first content change onwards.

### Semantics

- Two stacks, the standard linear model: performing a new action pushes it onto the undo stack and **clears the redo stack**.
- `z` on an empty undo stack and `Shift+Z` on an empty redo stack are silent no-ops.
- Undo and redo **select the affected note**, so the result of the reversal is visible. This matters most for archive, which moves the selection elsewhere when it fires.
- Tag and flag entries record a **transform, not a content snapshot**. Undoing an archive strips `#archived` from the note's content *as it currently stands*, rather than restoring the content captured at archive time, so it composes with whatever else has happened to the note.
- The stack is **strictly chronological**. Since text edits joined it (#159), an edit made after an archive is unwound *before* that archive, because it is the more recent action — the same order any editor uses.
- **Permanent delete, discard and text edits are the snapshot entries.** For a delete or a discard the note is gone, so there is nothing left to transform and nothing can have edited it in the meantime; the entry holds the whole note (content, pin flags, `createdAt`). For a text edit there is no transform to express — free text has no inverse operation — so the entry carries the content from before the burst, and the content to redo to is captured at the moment of the undo.
- Redoing a delete removes the note again; if it is already gone (e.g. deleted from another tab) the entry is skipped. Undoing a delete whose note has somehow reappeared is likewise skipped rather than overwriting it. A discard behaves the same way, except that its snapshot is the content from **before the note was emptied** — the note as it stands at discard time is empty by definition, and restoring that would hand back an empty shell.
- **Tag substitution is a snapshot entry too, with a guard.** Deleting a tag leaves no anchor to re-insert it at, so a transform would have to append the tag back at the end of the note — moving `Meeting #work notes` to `Meeting notes #work`. The entry therefore records per-note `before` and `after` content. Unlike a deleted note, these notes are still there to be changed, so a note is restored **only if its current content still equals `after`**; a note changed since the substitution is left alone rather than clobbered, and the rest of the batch still reverses. See #163.
- An entry whose note no longer exists (discarded in the meantime) is **skipped**, and the undo moves on to the next entry down the stack.
- **The stacks survive a reload of the tab** (#212). They are kept in `sessionStorage` under `notedude_history:<uid>` (or `notedude_history:demo`), so they are per tab, outlive a reload, and are gone when the tab is closed. The undo stack keeps the **100** most recent entries. The `/test` harness keeps no history across loads, since its notes reset on every load.
- Reversals are persisted the same way the forward action is, via the field-level writes described under **Write semantics**.

## Export / Import

Users' only copy of their notes is in the app, so there must always be a way out — and back in. See #16. Export is **free** on every plan (#173).

### Reaching it

- **Keyboard:** `Shift+E` exports, `Shift+I` opens the file picker to import. Idle State only — in Editing State they type a capital letter, in Search State they type into the search bar. Both are listed in the help overlay.
- **Pointer:** the account header (signed-in and demo) carries `export` and `import` links next to `logout` / `sign in`.
- The result is announced on the mode line (`data-testid="mode-line"`), the row that otherwise shows `-- INSERT --`: e.g. `exported 12 notes`, `imported 3, skipped 2 duplicates`, or `import failed: <reason>`. The message is cleared by the next key press.

### File format

A single UTF-8 JSON file named `notedude-YYYY-MM-DD.json` (local date of the export):

```json
{
  "format": "notedude-backup",
  "version": 1,
  "exportedAt": "2026-10-02T14:03:00.000Z",
  "notes": [
    { "id": "…", "content": "Title #tag\nbody", "pinned": false, "tagPinned": false,
      "createdAt": 1727870000000, "updatedAt": 1727870000000 }
  ]
}
```

- **All** notes are exported, archived ones included (archive is just the `#archived` tag). `createdAt` / `updatedAt` are epoch milliseconds.
- Tags live inside `content` as `#tag`, so they round-trip with no extra field.
- An untouched draft (a note created with `c` and never typed into) is not exported — it is not a note yet (see **Discarding an untouched note**).
- The serialization, validation and merge logic lives in `src/lib/backup.ts`, a pure module with no React, Firebase or DOM dependency, so it can be reused by other front ends (#201). Triggering the download and the file picker is a thin layer in `App`.

### Validation — all or nothing

Import parses and validates the **whole** file before writing anything. Any failure aborts the import with a message and writes nothing:

- Not JSON, or not an object → `not a notedude backup file`.
- `format` is not `"notedude-backup"` → `not a notedude backup file`.
- `version` is not `1` → `unsupported backup version <v>` (a newer app wrote it).
- `notes` is not an array, or any note is malformed: `id` must be a non-empty string usable as a Firestore document id (no `/`, not `.` or `..`, at most 1500 characters); `content` a string; `pinned` / `tagPinned` booleans; `createdAt` / `updatedAt` finite numbers. The message names the offending note's position.
- `content` longer than **100,000** characters (the limit in `firestore.rules`) is rejected rather than truncated.
- Unknown keys on a note are ignored — **only the fields the security rules whitelist are ever written** (`content`, `pinned`, `tagPinned`, `createdAt`, `updatedAt`).

### Duplicates — nothing is overwritten

Each incoming note is compared, by `id`, against every note already in the account (archived included) and against the notes earlier in the same file:

| Incoming note                         | Result                                                       |
|---------------------------------------|--------------------------------------------------------------|
| `id` not present                      | Imported under its original `id`                             |
| Same `id`, **identical** `content`    | **Skipped** — counted as a duplicate                         |
| Same `id`, **different** `content`    | Imported as a **new note** under a fresh id; the existing note is left untouched |

Importing the same file twice is therefore a no-op the second time. The summary reads `imported N, skipped M duplicates`, or `imported N notes` when nothing was skipped.

### Write path

- Signed in: each imported note is written with `saveNote` (`src/lib/notes.ts`) — the same full-document `setDoc` as a normal save, carrying only whitelisted fields. A restore keeps the note's original `updatedAt` (a number, which the rules accept) rather than stamping the import time, so search ordering is preserved.
- Demo mode: notes are added to local state, which persists to `localStorage` as every demo change does.
- Import and export wait for the initial load: before the first snapshot arrives they announce `still loading notes` and do nothing, so a backup can never be taken of — or merged against — an empty list that is really just not loaded yet.
- Import is not on the undo stack.

## Error Monitoring (Sentry)

Client-side errors are reported to Sentry (#206). The app is a static export on Firebase Hosting, so only the browser is instrumented — there is no server or edge runtime.

### Opt-in

Sentry initialises only when `NEXT_PUBLIC_SENTRY_DSN` is set at build time. Without it (local dev, the test suite, forks) it is never initialised and the app makes no request to Sentry. The CI deploy build supplies the DSN from a repository variable.

### Every event says which deploy it came from

Events carry `release` (the commit SHA the bundle was built from) and `environment` (`NEXT_PUBLIC_SENTRY_ENVIRONMENT`, default `development`; the deploy build sets `production`). Installed PWAs keep running an old bundle, so an error's timestamp says nothing about which deploy produced it — the release does.

When `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` are set, the build uploads source maps for that release; otherwise the upload is skipped silently.

### Note content never leaves the device

- `dataCollection` is set explicitly (SDK v11 removed `sendDefaultPii` and collects more by default): user info, cookies, HTTP headers, HTTP bodies and URL query params are all off. With user info off, Sentry is told never to infer the visitor's IP address (`sdk.settings.infer_ip: "never"`), and sessions carry no IP. The options are typed against the SDK's `BrowserOptions`, so an option the SDK drops fails the build instead of being ignored (#332).
- `beforeSend` removes `user` and every field of `request` except its URL, and cuts the query string and fragment off that URL. `dataCollection` does not cover the page URL of a browser event, and `/share` carries shared note text in its query string (#332).
- `beforeBreadcrumb` drops DOM (`ui.click`, `ui.input`) and `console` breadcrumbs, which can hold note text. Navigation and network breadcrumbs are kept, with the query string and fragment cut off their `url`, `from` and `to` (this also drops Storage download tokens).
- The SDK's default `CultureContext` integration is left out, so events carry no time zone, locale or calendar (`contexts.culture`); `beforeSend` removes that context too, should anything add it. They hint at where the visitor is and rarely help fix a bug (#360).
- Session Replay and performance tracing are not enabled.
- Exception messages and stack traces are sent as thrown; code must not put note text in an error message.

React render errors that escape every boundary are reported by `src/app/global-error.tsx`.

### Sentry account settings

These live in Sentry, not the repo; `docs/ops/console-setup-checklist.md` section 3 lists them: data storage location **EU** (chosen when the organization is created; it cannot be changed later), "Prevent storing of IP addresses" on with a rule removing `user.geo`, and "Show Generative AI Features" off. A content security policy must allow the EU ingest host, `https://*.ingest.de.sentry.io`.

### Testing (#332)

- Without a DSN: the main suite asserts the app never contacts Sentry, even on an uncaught error (`e2e/monitoring.spec.ts`).
- Options and scrubbing rules are unit-tested (`src/lib/monitoring.test.ts`).
- With a DSN: `SENTRY_ON=true npx playwright test` builds the export with a fake EU DSN, intercepts every envelope (nothing reaches Sentry), and asserts that an uncaught error is reported with `infer_ip: "never"`, no user, headers or cookies, no `{{auto}}` IP placeholder, no time zone or locale (the browser runs with an unusual one of each), a page URL and breadcrumb URLs without query strings, and no note text or `/share` payload anywhere (`e2e/sentry-on.spec.ts`, CI job `sentry-on`).

## Uptime and Backend Monitoring (#225)

Sentry only sees errors that reach it; it cannot say the site is down or that Firestore is misbehaving. Cloud Monitoring covers that, configured as code in `ops/monitoring/` and applied per project with `ops/monitoring/setup.sh` (idempotent; `--dry-run` prints the plan).

| What | Signal | Alert when |
|---|---|---|
| Site up | HTTPS uptime check on `/` every 5 min from several regions; the page must contain `notedude` | more than one region fails |
| Runaway reads | `firestore.googleapis.com/document/read_count`, summed per hour | above `--reads-per-hour` (default 50,000) |
| Runaway writes | `firestore.googleapis.com/document/write_count`, summed per hour | above `--writes-per-hour` (default 10,000) |
| Rules out of step | `firestore.googleapis.com/rules/evaluation_count` with `result=DENY`, per hour | above `--denies-per-hour` (default 500) |

All alerts go to one email notification channel. Each alert's description says what to check first. Thresholds are guards against loops and abuse, not usage reports; revisit them after a week of real traffic. Crashlytics is not an option (no web/PWA support); Firebase Performance Monitoring is not enabled.

## Dark Mode

- **Dark mode is the default** for both the login / pre-app screens and the main app. New users, and any user who has never toggled the theme, see dark mode.
- Light mode is applied only when the user has explicitly selected it, persisted as `localStorage` key `theme` with the value `"light"`. Absence of a stored preference (or the value `"dark"`) means dark mode.
- Pressing `d` then `m` in Idle State toggles between dark and light mode and persists the choice
- Preference persists across sessions via `localStorage` key `theme`
- The app root element carries `data-theme="dark"` or `data-theme="light"` reflecting the current mode
- Dark mode uses a dark background, light text, and adjusted borders and highlights
- The default dark background is applied globally (via the root layout, before first paint) so the page loads dark with no light flash; the login screen and pre-app screens (loading, demo-mode bar, signed-in bar) follow the same default and respect an explicit light preference

### Two independent theme readers

The pre-app chrome (`src/app/page.tsx`) and the app itself (`App.tsx`) each read the stored preference on mount and hold their own copy. Only the app's copy is toggled by `d → m`, so **toggling the theme repaints the app but not the surrounding chrome until the next load**. This is long-standing behaviour and is preserved deliberately; changing it is a behavioural change, not a refactor.

## Design System (`@notedude/ui`)

The presentational layer lives in a workspace package at `packages/ui`, built to `dist/` (esbuild for the bundle, `tsc` for declarations) with React left external so the app and the library share one instance. The app's `prebuild` / `predev` scripts build it.

**The split:** the library draws, the app decides. `App.tsx` keeps the state machine, the global keyboard handler, Firestore sync, undo/redo, and all filtering and sorting. The library holds no application state and never reaches the network.

### Tokens

`tokens.ts` is the single place a colour, step, or size is decided. Colours are declared as dark/light pairs; `ThemeProvider` resolves a pair to the active side so a component reads `c.bg.app` rather than re-deciding the theme at each use.

| Group | Covers |
|---|---|
| `colors` | canvas, raised surfaces, selection, save-flash, text (default / muted / dim / subtle / danger), borders, overlays |
| `fonts`, `fontSizes`, `lineHeights` | `'Fira Code', monospace`; the 16 / 14 / 12 / 11 / 10 scale |
| `space`, `radii` | 0 / 2 / 4 / 6 / 8 / 12 / 16 / 24 / 32 / 40; radii 4 and 6 |
| `sizes`, `zIndices` | list-pane width, `1ch` divider, breakpoint; popover → dropdown → overlay → dialog |
| `opacities`, `letterSpacings`, `transitions` | label / dim / bullet; the uppercase label tracking; the save-flash fade |

Three greys are deliberately distinct and must not be collapsed: `fg.muted` (note metadata), `fg.dim` (account header and secondary buttons), and `fg.subtle` (the footer — the same grey in *both* themes, so it recedes equally against black and white).

### Components

| Area | Components |
|---|---|
| Foundation | `ThemeProvider` / `useTheme`, `Button` |
| Layout & chrome | `AppShell`, `AppSlot`, `AccountHeader`, `SearchBar`, `Rule`, `PaneDivider`, `MobileToolbar`, `ModeLine`, `Footer` |
| Notes | `NoteList`, `NoteListItem`, `NoteContent`, `NoteText`, `NoteEditor`, `TagDropdown` |
| Screens & overlays | `HelpOverlay`, `TaskMoveDialog`, `LoginScreen`, `LoadingScreen` |

Notes on specific components:

- **`SearchBar`** doubles as the tag-substitution prompt. Given a `substitute` prop it swaps its `>` sigil for `s`, shows the source tag as fixed text, and lets the same input hold the replacement — so the operation needs no surface of its own and focus never moves. See **Tag Substitution**.
- **`TagDropdown`** takes an optional `header`, the dim label that says what picking a row will do. It is what distinguishes the substitution target picker from the filter picker, so a list with a header renders even when it has no rows.
- **`TagDropdown`** serves both the search dropdown and the editor's caret popover. They are one component with a `variant`, differing only in anchoring, test-id prefix, and how a row commits — the editor variant commits on `mousedown` with the default prevented, so the textarea never loses focus and the caret stays where the tag is going.
- **`useTheme` throws** when used outside a `ThemeProvider` rather than defaulting to dark. A wrong-but-plausible theme is far harder to notice than a crash.
- **`NoteEditor`** sets `padding: 0` to override the browser's 2px textarea default, which is what keeps text from shifting between read and edit modes (#91).

### Gallery

`/test/ui` renders every component with representative props, and `e2e/ui-gallery.spec.ts` drives its contract tests through that route: rendering, the test ids the app suite depends on, per-theme colour resolution, and the monospace character grid the layout is built on. `?theme=light` switches the gallery's theme.

The gallery is also the set of worked usage examples the design-system export is generated from.

## Analytics (Google Analytics)

Usage is measured with Google Analytics 4 via `gtag.js` (#207). The app is a static export, so the script is added to the root layout at build time and covers every route.

### Opt-in

It loads only when `NEXT_PUBLIC_GA_MEASUREMENT_ID` is set at build time and is a valid GA4 ID (`G-` followed by letters and digits; anything else is ignored, because the ID is written into an inline script). Without it (local dev, the test suite, forks) no script is added and the app makes no request to Google. The CI deploy build supplies the ID from a repository variable.

### What is tracked

Page views only: the automatic `page_view` that `gtag('config', …)` sends on load. No custom events.

### What is never sent

Note content, titles, tags and search text; no user id, email or any other identity. `anonymize_ip` is on, and Google signals and ad personalization are off.

### Testing (#324)

- Without an ID: the main suite asserts no page loads `gtag.js` or contacts Google (`e2e/analytics.spec.ts`).
- With an ID: `ANALYTICS_ON=true npx playwright test` builds the export with a fake `G-` ID,
  stubs `gtag.js`, and asserts the script loads with that ID, the bootstrap carries exactly
  `js` and one `config` with `anonymize_ip` on and signals off, and that note text, tags,
  search text and the account email never appear in `dataLayer` or any request to a Google
  host (`e2e/analytics-on.spec.ts`, CI job `analytics-on`).

## Markdown

Notes support **three heading levels** and **three kinds of list** in the free tier. Bold,
italic, code, links, quotes, tables and the rest are the premium tier — see **Full syntax
(premium)** below (#12).

Notes stay plain text in Firestore. A heading *is* the characters `## `, so there is no schema
change, no new field, and a note remains readable and portable everywhere else it is shown —
export, the share target, Keep sync.

### Preview and source are the modes the app already has

There is no separate preview toggle. **Idle State renders; Editing State shows the source.**
`e`/`i` and `Esc` are the toggle.

The one exception is **`m` (or `⇧⌘M`) in Idle State**, which swaps the rendered view for the
raw source, read-only — for reading or copying the exact Markdown without risking an edit.
Pressing it again returns to the rendered view. It resets whenever the selected note changes,
so the app never silently stays in source view. `⇧⌘M` is claimed by some browsers (Chrome's
profile switcher), which is why the bare `m` exists.

That keeps the editor an ordinary `<textarea>` — the custom key handling, paste path, and the
identical-origin guarantee (#91) all continue to hold — and it avoids a second mode axis on top
of `idle | editing | search`. Live-styled editing, where markup renders as you type, needs a
different editor entirely and belongs to the premium tier.

### Syntax

| Rendered as | Source | Shortcut |
|---|---|---|
| Title | `# ` | `Alt+Cmd/Ctrl+1` |
| Heading | `## ` | `Alt+Cmd/Ctrl+2` |
| Subheading | `### ` | `Alt+Cmd/Ctrl+3` |
| Bulleted list (•) | `* ` | `Shift+Cmd/Ctrl+7` |
| Dashed list (–) | `- ` | `Shift+Cmd/Ctrl+8` |
| Numbered list | `1. ` | `Shift+Cmd/Ctrl+9` |

**Headings follow Google Docs**: `Alt+Cmd/Ctrl+1/2/3` for levels one to three (`#`, `##`, `###`) and `0` for normal text. They are deliberately not `Shift` chords: Chrome reserves `Cmd/Ctrl+Shift+T` (reopen closed tab), so the page never receives it and `preventDefault` cannot win it back, and macOS takes `Cmd+Shift+3` for a screenshot before any app sees it. The earlier `Shift+Cmd/Ctrl+T/H/J/B` combos are gone — `H`, `J` and `B` also collide with Chrome on Mac (home, downloads, bookmarks bar). Bound on the physical key (`Digit1`…), since `Option+1` types `¡` on a Mac. On keyboard layouts where `Ctrl+Alt` is `AltGr` the Windows/Linux chord may type a character instead, as it does in Docs.

The list shortcuts follow **Apple Notes**. Where Gmail disagrees — it puts numbered lists on
`Cmd+Shift+7` and bulleted on `Cmd+Shift+8`, inverting Apple's — Apple wins, since the rest of
the app's layout and behaviour already follows it. Google Keep has no formatting shortcuts to
borrow from.

Apple Notes' bulleted (•) and dashed (–) lists both exist in CommonMark as `*` and `-`, which
preserve their marker, so both styles survive a round trip through any other Markdown tool.

### Behaviour

- A shortcut applies to the line the caret is on, or to every line a selection touches
- Pressing the active level or marker again toggles it **off**; a mixed selection is levelled
  **up** rather than toggled off
- Applying a different level or marker **replaces** the existing one — prefixes never stack
- Blank lines inside a selection are skipped, never given a marker
- Typing the characters by hand produces exactly the same result; the shortcuts are sugar
- Numbered lists **renumber on render**, so reordering the source never leaves stale numbers.
  Numbering restarts when the list is interrupted, and is tracked per nesting level

### A marker needs a space after it

`#task-today` and `#archived` are how this app stores task state and archiving, so `#` alone
is never a heading — the parser requires a space. `#### x` is not a heading either; the free
tier stops at three levels. This is what keeps tag filtering, the task lists, and Archive
working unchanged.

### Pasting rich text writes the same source

Pasting HTML — from a web page, a document, an email — converts it to the Markdown above
rather than to display glyphs. `<ul>` items become `* `, `<ol>` items become `N. ` at every
depth, and each level of nesting adds two spaces. A list nested inside an item starts on its
own line rather than running into its parent's text.

The markers matter: the reader parses them back. Writing a literal `•`, or lettering nested
ordered items `a.` the way a word processor does, produces something no marker matches, so the
items land in the note as plain prose with no hanging indent, and `Enter` and `Tab` stop
treating them as a list. See #179 and #135.

Numbering in the source need not be correct — the renderer derives the displayed ordinals.

### `Tab` shares with #154

`Tab` / `Shift+Tab` indent and outdent **only on a list line**. Anywhere else the key falls
through to the literal-tab insertion described under **Tab in the editor** (#175).

`Cmd+[` / `Cmd+]` — which Apple Notes, Gmail and Keep all use for indenting — stay bound to
navigation history here. That is existing behaviour, and history is global while list indent
is not.

### Layout independence

The shortcuts match on `KeyboardEvent.code`, not `.key`. `Shift+Cmd+7` reports `"&"` on a US
layout and something else again elsewhere, so matching on the character would break the list
shortcuts outside a single keyboard layout.

### Checklists

Apple Notes-style checklists with a third state (#263). The source is the existing task syntax plus `[/]`:

| State | Source | Drawn |
|---|---|---|
| Todo | `- [ ] ` | ☐ |
| In progress | `- [/] ` | ◐ |
| Done | `- [x] ` | ☑ |

`[/]` is Obsidian Tasks' spelling of in-progress; `◐` (U+25D0) is the half-filled circle. Rendering is premium like the rest of the task syntax; the shortcuts are sugar over typing the characters, so they work in any tier.

In Editing State, each shortcut acts on every non-blank line the selection touches:

- **`Shift+Cmd/Ctrl+L`** (Apple Notes' checklist key) adds a `- [ ] ` box. Lines that already have a box keep their state; if every line already has one, the checklist is removed instead, leaving plain text. A mixed selection is levelled up rather than toggled off.
- **`Shift+Cmd/Ctrl+I`** and **`Shift+Cmd/Ctrl+D`** set in progress and done, converting a plain line on the way. Pressing the key for the state a line is already in puts it back to todo — what ticking a box twice does. Done and in progress move directly between each other.
- A line that already has a list marker keeps it (`*`, `1.`); any other line becomes a `-` item, and a heading line drops its hashes.
- **`Enter`** on a checklist item opens a fresh `- [ ] ` item whatever the state of the one above; on an empty one it ends the list, as for any list.

`Shift+Cmd/Ctrl+T` triggers the same action as `L` **only where the browser delivers it**: Chrome reserves it to reopen a closed tab, so in a browser tab the page never sees it (the same reason the Title shortcut moved, see **Headings follow Google Docs**), but an installed app window does. `L` works everywhere. `D` and `I` are not reserved; the page takes them with `preventDefault` (`Ctrl+Shift+D` is Chrome's bookmark-all-tabs and `Ctrl+Shift+I` its DevTools, so they are claimed only while editing).

The shortcuts are listed in the `todude (to do list)` section of the help overlay.

### Full syntax (premium)

Behind the premium entitlement, the read view also renders:

| Rendered as | Source |
|---|---|
| **Bold** | `**text**` or `__text__` |
| *Italic* | `*text*` or `_text_` |
| ~~Strikethrough~~ | `~~text~~` |
| Inline code | `` `code` `` |
| Link | `[label](https://…)` |
| Code block | a line of ` ``` ` (optionally ` ```lang `) … a closing ` ``` ` |
| Blockquote | `> text` |
| Horizontal rule | a line of only `---`, `***` or `___` |
| Task list | `- [ ] todo` / `- [/] in progress` / `- [x] done` (also with `*` or `1.`) |
| Table | GitHub-style pipe table: header row, `|---|---|` separator, body rows; `:` sets alignment |

Rules:

- **Inside a code block nothing is parsed** — not headings, lists, inline marks or bare URLs.
  An unclosed fence runs to the end of the note, as in CommonMark.
- **Inline marks don't fire inside words for `_`.** `snake_case_name` stays as typed; `*` does
  not have this restriction. A mark must hug its text (`** x**` is not bold).
- Inline code is literal: `` `**not bold**` `` shows the asterisks.
- **Links are only made for `http:`, `https:` and `mailto:` targets.** Any other scheme —
  `javascript:` above all — renders as the literal source text. Links open in a new tab.
- A table needs its separator row; without one the pipes are just text.
- Task boxes render as ☐ (todo), ◐ (in progress) and ☑ (done) and are read-only in view mode; change them with the checklist shortcuts or by editing the `[ ]`. Only done items are dimmed and struck through.
- `#tags` are never markup, as before — they sit happily inside bold, quotes and tables.

### The entitlement gate

Premium syntax is gated by a single `isPremium` read (`src/lib/entitlement.ts`). There is no
billing yet (#173), so it currently returns `true` for everyone; when payments land, only that
function changes.

A non-premium reader sees premium syntax **exactly as typed** — plain text, never mangled or
dropped. Headings and lists render for everyone.

The list pane strips inline marks from titles and snippets regardless of tier: a note opening
`**Groceries**` is titled `Groceries`.

## Attachments

Files — images above all — are attached to a note by **pasting them into the editor**, the way
WhatsApp does it, or by **`Shift+Cmd/Ctrl+A`**. There is no button, no drop zone and no toolbar:
those two are the only ways in, by design.

### Attaching

- **Paste** (ES): when the clipboard carries files and **no text** (a screenshot, a copied
  image, a file copied in Finder/Explorer), each one is uploaded and a reference is inserted at
  the caret. A clipboard with text always pastes as text — Excel, for one, puts a picture of
  the cells beside the cells, and a table paste must not turn into an image.
- **`Shift+Cmd/Ctrl+A`** (ES): opens the system file picker (multi-select). Each chosen file is
  uploaded and referenced exactly as a pasted one is.
- Why this chord: nothing in Gmail, Vim or the other keyboard-driven editors claims a plain
  "attach" key (Slack's `Cmd+U` is the nearest, and `Ctrl+U` is the browser's view-source). In
  Editing State bare keys type, so the chord needs a modifier, and `Shift+Cmd/Ctrl+<letter>` is
  already this app's editor family (`7 8 9` for lists, with `Alt` for headings). `A` for *attach*. Chrome binds
  `Ctrl+Shift+A` to "Search tabs" on Windows/Linux; the app calls `preventDefault`, and that
  must be verified in Chrome and Firefox before release.
- **Premium.** Attaching is gated by `isPremium` like the full Markdown syntax; without it the
  shortcut and the paste show `attachments are a premium feature`. Existing references keep
  rendering and opening in every tier.
- **Any file type**, up to **20 MB** each (the same cap the MCP server puts on audio). Larger
  files are refused with a notice and nothing is inserted.
- The reference goes in **only after the upload succeeds**; while it runs the Mode Line reads
  `Attaching <name>…` (beside `-- INSERT --`, until the next key). A failed upload (offline, refused) shows a notice and leaves the note
  unchanged. Attachments need an account — in demo mode `Shift+Cmd/Ctrl+A` and file-paste show
  `Sign in to attach files`.

### How an attachment appears in the note

The note stays plain text — no schema change. An attachment is a Markdown link whose target is
the scheme `attach:` and an opaque id:

```
![Screenshot 2026-10-31.png](attach:Xk3f9Qw2LmPz)    ← image (by file type)
[Q3 report.pdf](attach:Rt8vN1aYc0Ub)                 ← anything else
```

- Edit State shows exactly that source; Idle State renders it. An image renders **inline**
  (max width the pane's, original aspect). Any other file renders as a `📎 name` chip.
- Rendered regardless of the premium syntax gate: attachments are their own feature, and the
  `attach:` scheme is recognised only by this renderer (the link parser's http(s)/mailto
  allow-list is unchanged, so the scheme is never followed as a URL).
- Deleting the line deletes the reference. Copying the text to another note carries the
  reference, which still resolves — the id is keyed by user, not by note.
- Elsewhere (export, Keep sync, share target, another Markdown tool) it degrades to an ordinary
  link with the file's name.

### Storage

Firebase Storage, the bucket the MCP server already writes audio to. Path:
`users/{uid}/attachments/{id}`; the original filename and content type are stored as object
metadata. `storage.rules` (new) lets a signed-in user read and write only under their own
`users/{uid}/` prefix, caps an object at 20 MB, and blocks overwrite of an existing id. The
MCP server's older `users/{uid}/audio-notes/...` objects are untouched (Admin SDK); audio notes
now store their recording here, as an attachment (see "Audio notes" below).

The bucket allows cross-origin `GET` (`storage.cors.json`, applied once per project; see the
README), which the browser needs to read a file with `getBlob`. It allows any origin, so preview
channels and localhost work; that opens nothing, because every read carries the signed-in
user's ID token and `storage.rules` decide it.

### Removing an attachment — 30 days

Deleting a reference does not delete the file. When editing ends (Esc) and a reference that was
in the note during the session is gone, the Mode Line says
`attachment removed — its file is deleted in 30 days` (`N attachments removed — their files are
deleted in 30 days`), and the object is flagged with a `removedAt` timestamp in its metadata.

The flag is a hint, not the authority. The sweep that deletes files (a scheduled job in
`notedude_mcp`, which holds Admin credentials) removes an object only when it is flagged more
than 30 days ago **and** no note of that user still mentions its id — so an undone deletion, or
a reference pasted into another note, never loses the file. Saving a note that still holds the
reference clears the flag. Until that job ships, nothing is deleted and files simply persist.

Deleting a whole note flags nothing (v1), so its files persist; a later version of the sweep
can also reclaim old objects no note mentions.

### Opening and browsing — keyboard-driven

- **Click** an image or chip: opens the file in a new browser tab. The browser does the
  viewing — there are no viewers in the app.
- **`o`** (IS): opens the selected note's attachment. With **one** attachment it opens at once.
  With **several** it opens the attachment list (the shape of the **Task-Move Overlay**):
  `j`/`k` (or arrows) move, `Enter` opens in a new tab, `Esc` closes.
- **No shareable link (#346).** The file is read with `getBlob`, as the signed-in user, so
  `storage.rules` decide every read, and shown from a `blob:` URL made in the page. That URL
  works only inside this browser session; copied anywhere else it opens nothing. The app never
  calls `getDownloadURL`: its URL carries a token that anyone holding it can use, that never
  expires, and for which the rules are not checked.
- The tab is opened inside the keypress or click so popup blockers allow it, with no opener,
  then pointed at the file once its bytes arrive.
- A `blob:` URL carries the app's own origin, so only types a browser shows without running
  anything open in the tab: images (not SVG), audio, video and PDF. Anything else (HTML, SVG,
  text, archives…) closes the tab and is **saved** under its name, as a generic download.
- An inline image's `blob:` URL is revoked when the image leaves the screen. An opened tab's
  lives until the account changes or the app closes, because seeking in a recording reads it
  again.
- **Media browser (not v1).** WhatsApp's conversation-wide gallery is the right eventual model:
  an overlay that pages through every image in the note (then every note in the current
  filter) with `h`/`l` or ←/→. It is deferred until the basics have been used; the `o` list is
  designed so it can grow into it.

### MCP

`appsciences/notedude_mcp` already stores audio sources in the same bucket and validates
base64 uploads (`audio-input.ts`, `firebase-storage.ts`). Planned in that repo, separately:

- a generalised input decoder that accepts any MIME type (the audio decoder stays as is);
- an `attach_file` tool — `note_id`, `file_base64`, `mime_type`, `filename` — that stores the
  object at the path above and appends the reference line to the note;
- note reads return the references untouched, so Claude can see what is attached.

### Audio notes

A note made from a voice recording through the MCP server (`create_audio_note` with audio,
notedude_mcp #67) links to its recording as an ordinary attachment, on a paragraph of its own
after the text and before the tags:

```
Call Sam about the contract.

[Recording.m4a](attach:Xk3f9Qw2LmPz0abc)

#work
```

It renders as a `📎 Recording.m4a` chip; clicking it or `o` opens the recording in a new tab, in
the browser's own player. Nothing here is specific to audio: it is stored, protected, opened and
removed exactly like any other attachment, so deleting the link deletes the recording 30 days
later unless a note mentions it again.

### Not in scope

Drag-and-drop, an attach button, in-app viewers or previews of non-image files (an inline audio
player included), thumbnails for the list pane, deleting objects, per-note quotas.

## Note List Item Display (Apple Notes Style)

Each note in the List Pane displays two lines:

| Line | Content | Fallback |
|------|---------|----------|
| **Line 1 — Title** | First **non-blank** line of note content | `"New Note"` (just created, blank) / `"No Text Entered"` (no text at all) |
| **Line 2 — Metadata** | Creation timestamp + abbreviated next non-blank line | Timestamp + `"No Content"` (when there is none) |

Each item carries `data-testid="note-item"` plus state attributes: `data-selected`, `data-pinned`, `data-tagpinned`, `data-flash`, and `data-archived`.

### Display rules
- **New note** (created via `c` / `Shift+C`, holding no text beyond any inherited tags): Title = `"New Note"`, metadata = `<timestamp> No Content`. A note seeded with the active filter's tags counts as new until the user types — the tags show in the Content Pane but not in the list placeholders
- **Note with content**: Title = the **first line that has something on it**, metadata = `<timestamp> <abbreviated following non-blank line>`
- **Note with all content deleted** (while editing): Title = `"No Text Entered"`, metadata = `<timestamp> No Content`. A note left empty when editing exits is **discarded** (removed from the list) rather than kept — see Behaviors. If the note was one the user had written into, the discard is undoable with `z` (#159).
- **Markdown markup is stripped** from both lines: a note opening `# Groceries` is titled `Groceries`, and a first line of `* milk` reads `milk`. A line that is *only* a marker keeps its raw text, so an empty heading still shows something rather than blanking the row. See **Markdown**.

### Leading blank lines do not make a note look empty

The title is the first line **with something on it**, not literally line 1, and blank means "nothing but whitespace". A note whose content opens with one or more empty lines is titled by its first real line, and its snippet comes from the next non-blank line **after** that one.

Deriving the title from line 1 alone made any note starting with a blank line report `"No Text Entered"` / `"No Content"` — the list claiming the note was empty while the Content Pane showed its text. A whitespace-only first line was worse: non-empty as a string, so it was used as the title and the entry rendered blank, with no text and no placeholder. See #126.

`"No Text Entered"` and `"No Content"` are reserved for notes that genuinely hold no text, whitespace-only content included.

A note consisting only of `#tags` is unaffected: its tag line is real text, so it remains the title, and the snippet stays `"No Content"`.

## Composing a Note

A search is a **context**, not just a view: in notedude tags are the folder system, so a note composed while a filter is active belongs to that filter by default.

### `c` — compose in context

Creates a new note that inherits the `#tags` of the active filter and enters Editing State. The filter stays applied.

- The note's content is seeded with a leading space followed by the inherited tags, and the **caret is placed at position 0**, so typing a title yields the house convention `Title #tag`:

  ```
  filter: #task-today   →  c  →  editor: "▮ #task-today"
                               type "Call the vet"
                               →  "Call the vet #task-today"
  ```
- Tags are de-duplicated and lower-cased. **Free-text terms in the query are not seeded** — the app cannot know whether they belong in the title or the body.
- **`#archived` is never inherited**, since that would archive the note before a character is typed.
- Because the seeded note genuinely matches the filter, it appears at the top of the list the user is already looking at.
- With no active filter, `c` creates a blank note as before.

### `Shift+C` — compose clean

Clears the active filter and the search query, then creates a new **blank** note (no inherited tags) and enters Editing State. This is the escape hatch for "the note I want isn't part of what I'm looking at".

### The note being edited is never filtered out

While in Editing State, the note under the editor is **always present in the List Pane**, regardless of whether it matches the active filter. If it does not match, it is shown at the top of the list.

This holds for a new note under a free-text filter (which it can never match), a filter that matches nothing at all, and an existing note whose matching tag is deleted mid-edit. Without this guarantee the note is evicted from the list and the editor silently retargets whichever note takes its place (#93).

The mechanism is the editing freeze described under **Stable list while editing** in Behaviors: list membership and order are captured on entry to Editing State, and the note under the editor is prepended if it was not in that snapshot. Freezing the order too is what stops the `updatedAt` bump from every keystroke re-sorting search results mid-edit (#94).

When editing exits, a note that no longer matches drops out of the filtered list normally; the save flash on the row is the user's confirmation that it was saved rather than lost.

### Discarding an untouched note

Extending the empty-note rule: when editing exits, the note is discarded if either

- its content is blank (any note), **or**
- it is still untouched (`isNew`) and contains nothing but tags — i.e. stripping every `#tag` leaves no text.

The second clause means `c` followed immediately by `Esc` leaves no junk tag-only note behind. A tag-only note also shows the `"New Note"` / `"No Content"` placeholders in the List Pane, exactly as a blank one does.

### No write before first keystroke

A newly created note is **not** written to Firestore on creation — only once the user types content (`#77`). A discarded note also cancels any queued write, so it can never be resurrected by a pending flush.

## Tags

### Definition
A **tag** is any word in a note's content preceded by `#` (e.g., `#work`, `#todo`). Tags are case-insensitive for matching purposes.

### Tag suggestions are derived from active notes only
Both tag dropdowns — the search dropdown and the in-editor completion dropdown — list tags collected from **non-archived notes only**. A tag stops being suggested as soon as it is no longer used by any active note, whether because it was edited out of its last note, its last note was discarded, or its last note was archived. See #90.

This affects suggestion only, never matching: typing a tag in full still searches every note, and matching archived notes appear in the archived section of the results. `#archived` itself is therefore never suggested.

### Tag Search in Search State (SS)
When the user types `#` as the first character in the search bar:
1. A **tag dropdown** (`data-testid="tag-dropdown"`) appears below the search bar, listing all tags found across all notes
2. Tags are ordered: **recently used first** (by most recent `updatedAt` of any note containing the tag), then **alphabetically** for the rest
3. Typing additional characters after `#` incrementally filters the tag list (e.g., `#wo` shows `#work` but not `#todo`)
4. Each tag in the dropdown is a selectable item (`data-testid="tag-item"`)
5. Arrow Up/Down keys navigate the tag list, highlighting the selected tag (`data-selected="true"`)
6. Pressing Enter when a tag is highlighted applies it directly as a filter — same as clicking
7. Clicking a tag applies it directly as a filter — only notes containing that tag are shown in the List Pane
8. However a filter is applied — typing + `Enter`, clicking a tag, or a `t →` shortcut — the query **remains visible in the search box**. An applied filter is never invisible, so the user can always see why the list is narrowed and what `c` will inherit
6. The tag dropdown disappears when:
   - A tag is selected
   - The `#` is removed from the search bar
   - The user presses Escape (returns to IS, clears filter)

### Tag Filtering
When a tag filter is active, the List Pane shows only notes whose content contains the selected tag (matched as `#tagname` with word boundary).

### Tag Substitution — delete, rename, merge (SS)

Tags have no independent existence: there is no tag collection, and a tag exists only because
some note contains `#word`. So deleting a tag, renaming a typo'd one, and merging two tags that
mean the same thing are all **one operation** — rewrite `#old` to `#new` across every note that
carries it, where `#new` may be empty.

They therefore share one gesture. With a tag highlighted in the tag dropdown, `Shift+Backspace`
turns the search bar into a substitution prompt:

```
> #wo                                                    ← search state
  ┌─────────────┐
  │ #work        │  ← highlighted, press ⇧⌫
  │ #workshop    │
  └─────────────┘

s #work → █                       remove from 12 notes · ⏎ · esc
  ┌─────────────┐
  │ replace with │  ← dim header; rows now pick the target, not a filter
  │ #project     │
  │ #personal    │
  └─────────────┘

s #work → #project                merge into #project · 12 notes · ⏎
```

The prompt lives in the search bar because the search bar is already a terminal prompt — a `>`
sigil and a borderless input. Focus never leaves the input it is already in, and the panes never
move, which the layout rule in **Layout** requires.

#### The prompt
- Container `data-testid="substitute-prompt"`; the sigil changes from `>` to `s`
- The source tag is shown as static text (`data-testid="substitute-source"`), never editable —
  the substitution is anchored to the tag that was highlighted
- The **same search input** now holds the target. It starts empty
- A hint (`data-testid="substitute-hint"`) states the outcome and the blast radius, recomputed as
  the target is typed: `remove from 12 notes`, `rename to #hints · 3 notes`, or
  `merge into #project · 12 notes` when the target already exists
- The app's `data-state` is `substitute`

#### The dropdown as target picker
The tag dropdown stays open and switches role: rows now commit a **target**, not a filter. It is
labelled with a dim header (`data-testid="tag-dropdown-header"`) reading `replace with`, and the
rows filter against what has been typed so far. This is what makes merge discoverable — the user
sees that the tag they are about to rename into already exists.

#### Applying
`Enter` applies the substitution to **every note carrying the source tag**, including archived
ones — otherwise unarchiving a note would resurrect a deleted tag.

| Target | Outcome |
|--------|---------|
| _empty_ | **Delete** — `#old` is stripped from every note, along with one adjacent space |
| a tag no note carries | **Rename** — `#old` is rewritten in place, preserving its position in the text |
| a tag other notes already carry | **Merge** — as rename, but a note carrying **both** ends up with the target **once** |

- Every occurrence in a note is rewritten, not just the first
- Matching is case-insensitive; the substitution writes the target exactly as typed
- A note whose content is left empty stays as an empty note; it is **not** silently discarded
- Applying is reversible with `z` — see **Undo / Redo**
- The mode line (`data-testid="mode-line"`) reports it, like any other notice — cleared by the
  next key press: `removed #work from 12 notes · z to undo`
- Each rewritten note is written through the tracked tag-only content write that archive and
  task-move use, so a refused write shows on the mode line — see **Save reliability**
- Applying returns to Idle State and **clears the query and the active filter**. The old filter
  may no longer match anything, and leaving a stale one applied would show an empty list with no
  visible reason. See the rule under **Tag Search** that a filter is never invisible

#### Refusals
- `#archived` and any task tag (see **Task lists**) are **rejected as targets**. Renaming a tag into `#archived`
  would mass-archive every note carrying it, and into `#task-today` would mass-move them — both
  expensive accidents, and neither obviously reversible to the user who triggered it. The hint
  reads `cannot rename into #archived` and `Enter` does nothing
- A target equal to the source is a no-op that simply closes the prompt
- A target containing whitespace is rejected; a leading `#` is implied and may be typed or omitted

#### Cancelling
`Esc` closes the prompt and restores the query and active filter exactly as they were. The
substitution is never partially applied on the device — every note is rewritten in one state
update or none is. On the server it is one tracked write per note, not a batch: a write that
fails shows on the Mode Line and is retried like any other save (see **Save reliability**).

#### Not in the editor
The in-editor tag popover does **not** offer substitution. Editing a global tag from inside a
note being written is mode confusion: the same keystroke would mean "fix my typing" in one pane
and "rewrite twelve notes" in the other.

## Help Overlay

Pressing `⌘/` (`Ctrl+/`) from any state — or `?` from Idle State — shows a full-screen overlay listing all keyboard shortcuts. The overlay:
- Includes an MCP integration link that opens a short connection guide in a new tab. Tab and Shift+Tab cycle through the help links, and Enter opens the focused link.
- Has `data-testid="help-overlay"`
- Is dismissed by pressing any key or clicking anywhere, except link navigation, scroll keys and the scrollbar (#219)
- Its panel (`data-testid="help-overlay-panel"`) scrolls when the reference is taller than the viewport: `↑`/`↓`/`j`/`k` scroll a line, `PageUp`/`PageDown`/`Space` a page, `Home`/`End` to the ends — none of these dismiss the overlay. Clicking or dragging the panel's scrollbar does not dismiss it either.
- `⌘/` works from Idle, Editing, and Search state (it is a modifier combo, so it is safe while typing — plain `/` still types normally). `?` is only recognized in Idle State, so it cannot be reached once a note is being edited; `⌘/` is the reliable way to surface shortcuts from edit mode.

## Pinning Indicators

Each note item in the List Pane shows a bullet character before its title based on its pin state:

| Condition | Bullet | Character |
|-----------|--------|-----------|
| `pinned === true` | Circle | `○` |
| `tagPinned === true` | Small hash | `#` (smaller, muted) |
| Neither | _(none)_ | |

- Both indicators can appear simultaneously when a note is both pinned and tag-pinned with a matching filter
- Bullets are part of the title line display only; they do not affect note content

## Pinning

Two independent pin modes exist, toggled via separate shortcuts:

### Regular pin (`p`)
- Toggles `pinned` on the selected note
- Works in Idle State and Search State
- Pinned notes sort to the **top of the list in idle mode only**
- Pinning and unpinning is not a modification: it does **not** change `updatedAt`, so toggling a pin never moves a note among the unpinned notes (#252)
- In search/filter mode, pinned notes behave like regular notes — no sort boost

### Tag-pin (`Shift+P`)
- Toggles `tagPinned` on the selected note
- Works in Idle State and Search State
- Tag-pinned notes sort to the **top of filtered results** when the note's **first tag** appears in the active search query
- Has no effect on sort order in idle mode (no active filter)
- Like `pinned`, toggling it does **not** change `updatedAt` (#252)

### Tag-pin details
- **First tag** = the first `#word` token in the note's content
- A note is "active tag-pinned" when: `tagPinned === true` AND `firstTag` is in the active query tags
- In a tag-filtered list, active tag-pinned notes appear before all others; ties broken by `updatedAt` descending
- One note can be tag-pinned for at most one tag (its first tag) — deliberate primary-context authorship

### Why it is scoped to one tag
The case this exists for is consulting work, which splits into clients and then into projects.
Each client-project has a few facts referenced constantly — repository, environment URLs, where
credentials live, who to ask — alongside a long tail of meeting notes and scratch work. Those two
kinds of note belong in the same place, but a flat list buries the reference note under everything
written since, and the moment it is needed is usually the minute before a call.

Scoping the pin to the note's **first tag** is what makes one reference note per context work: the
note that leads `#client_bob_proj1` tops that filter and no other, so every client-project can have
one without any of them crowding the rest of the app. A note pinned to every view would simply
recreate the flat-list problem one level up. Plain `p` remains the unscoped pin for notes that
belong on top of everything.

### Example
A note `#client-acme Status update...` with `tagPinned = true` will appear first when the filter is `#client-acme`, but not when filtering by `#meeting`. In idle mode (no filter) it sorts like any other note.

## Behaviors

- **Note selection**: In IS, the selected note's content is displayed in the Content Pane
- **New note**: Created blank, or seeded with the active filter's tags — see **Composing a Note**
- **Read-only pane**: In IS, clicking the Content Pane does not enter Editing State, so text can be selected and copied; only `e` / `i` enter it
- **Discard empty note**: When editing exits and the note holds no text the user wrote — blank, or untouched and tag-only — the note is discarded (removed from the list) rather than kept as a blank entry; discarding a note that had been written into pushes an undo entry, so `z` brings it back (#159)
- **Editing beats filtering**: The note being edited is always shown in the List Pane, even when it does not match the active filter — see **Composing a Note**
- **Filter**: When a message filter is active, only matching notes appear in the List Pane. Filtering is incremental — the note list updates live as the user types in the search bar
- **Empty filter results**: When the active filter matches no notes, the List Pane is empty **and the Content Pane is blank**. The previously selected note is deselected rather than left on screen, which would misrepresent a zero-result search as a hit. See #97
- **Stable list while editing**: Entering Editing State freezes the List Pane's membership and order until editing ends. While editing:
  - The note being edited stays in the list and stays selected **even if its content stops matching the active filter** — e.g. deleting the very tag being searched for. See #94
  - A note created with `c` under an active filter is prepended to the frozen list and remains the note being edited, rather than being filtered out and handing the editor to whichever note is first in the list. See #93
  - Live `updatedAt` bumps from typing do not re-sort the list mid-edit
  - Note titles and metadata still update live; only membership and order are frozen. The list re-evaluates against the filter on exit from Editing State
- **Filter clear**: Pressing Esc twice (within 500ms) in IS or SS clears the filter and shows all notes
- **Sort order**: Notes are ordered by **last modified** (`updatedAt`) descending, ties broken by `createdAt` descending — in idle mode and in search/filter mode alike. Editing a note moves it to the top once editing ends (see **Stable list while editing**). Pinning is not an edit and does not move a note (#252)
- **Pinning**: Pinned notes appear at the top of the List Pane in idle mode. In search/filter mode they behave like regular notes
- **Tag-pinning**: Tag-pinned notes appear at the top of filtered results when their first tag matches the active search query
- **Undo/redo**: `z` / `Shift+Z` reverse and reapply the last action (archive, delete, discard, pin, tag-pin, task-move, and text edits coalesced into bursts) — see **Undo / Redo**
- **Auto-save**: Edits are saved automatically on state transition out of ES, debounced 500ms while typing, and flushed when the page is hidden or unloaded. Failed or too-long saves are shown in the mode line and kept on the device — see **Save reliability**
- **Welcome note**: On first login a welcome note is automatically created with content `"Greetings\nPress ⌘/ (Ctrl+/) for keyboard shortcuts."`. It is created only once — subsequent logins with existing notes do not re-create it. The welcome note appears at the top of the note list and opens in **read (idle) mode**, never edit mode.

  "First login" is decided by an **authoritative server read** (`accountHasNotes()`, a `getDocsFromServer` query limited to one document), not by the first `onSnapshot` callback. That snapshot may be served from the local cache, and an empty cache hit is indistinguishable from a genuinely empty account — so deciding there gave a returning user on a fresh browser a *duplicate* welcome note, written into their own data (#120). A failed check (offline, or refused) counts as **unknown**, never as empty: nothing is seeded until the server answers.

  The welcome note always has the document id **`welcome`**, and it is created with a **create-if-absent transaction** (`createWelcomeNoteIfAbsent()`), never a plain write of a fresh id. Two tabs opening a new account at once, or a reload before the first seed is acknowledged, can each pass the empty-account check; on a fixed id with create-if-absent, exactly one of them creates the note and the rest write nothing, and no seed can overwrite a welcome note the user has already started editing elsewhere (#78). The losing tab shows the note when the subscription delivers it.

  The seeding decision deliberately lives outside the Firestore subscription, whose callback does nothing but merge. That merge is what protects against lost updates (#74), so it is kept free of any other responsibility.

## Persistence & Security

### Deployment model
- The web app is a **static export** (`output: "export"`) served by Firebase Hosting. There is no Next.js server runtime, so the app has **no API routes** — all reads/writes go directly from the browser to Firestore via the Firebase client SDK, authorized by Firestore Security Rules.
- The only privileged/server-side surface is the **MCP server** (`mcp/`), which uses the Firebase Admin SDK with a service account and bypasses Security Rules. It is run locally by the note owner, not exposed to the public.

### CI
`.github/workflows/firebase-hosting.yml` verifies every change and deploys to DEV. It never deploys to production; only the release workflow below does. It has these jobs:

- **`test`** — runs on every push to `main` **and** every pull request. Installs deps, installs the Chromium browser, and runs the full Playwright suite. Uploads `playwright-report/` as an artifact so a failure can be inspected without reproducing it locally.
- **`deploy-dev`** — after `test`, on a merge to `main` only, builds for DEV and deploys hosting, Firestore rules and indexes, and Storage rules to the DEV project, in the `dev` GitHub environment (see **Environments**). A missing variable fails the job with the list of what is missing; it never skips.
- **`preview`** — pull requests from this repo only. Builds for DEV (no Sentry or Analytics) and deploys to the PR's own Hosting preview channel on the DEV project's web app site (`hosting:channel:deploy pr<number>`, never `live`, expires after 14 days), in the `preview` GitHub environment, then posts or updates one comment on the PR with the link. Previews use DEV's Auth and Firestore, never production's. Google sign-in on a preview works only once its address is an authorized domain of the DEV project; the deploy tries to add it and only warns when it cannot, so the demo page is the default way to try a preview.
- **Keyless deploys (#338).** No job holds a service account key. Each deploy job has `id-token: write` and signs in with `google-github-actions/auth@v3` (Workload Identity Federation) as `github-deploy@<project>.iam.gserviceaccount.com`. Google accepts the token only for this repository's numeric id, in that project's GitHub environment, on `main` (DEV also accepts `preview` from any ref). The account, its roles and the trust are created by `ops/setup-gcp-deploy.sh` in notedude_mcp, once per project, for both repositories. Deploys pin `firebase-tools@15.37.0`, the version notedude_mcp deploys with.
- **`firebase-roundtrip`** — runs on the same triggers, in parallel with `test`. Installs Java and `firebase-tools`, then runs the emulator-backed `firebase-roundtrip` project (`FIREBASE_ROUNDTRIP=true`, which also starts the auth and Firestore emulators). In CI it is served from an emulator-mode production export (`NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true` at build time), not `next dev`, for the reason below. It is **not** yet a gate for the DEV deploy: it joins `deploy-dev`'s `needs` once it has a clean record (#122). Its report uploads as `playwright-report-firebase-roundtrip`.

### Releases to production (#338)
Production changes only when someone runs **Release to production** (`.github/workflows/release.yml`, Actions → Release to production → Run workflow, on `main`), the same procedure as notedude_mcp. A merge to `main` reaches DEV only, so a change can be checked on DEV before any user sees it.

- **What it releases:** the commit at the head of `main`, and only if the `dev` GitHub environment has a successful deployment of that exact commit (the `deploy-dev` job). Otherwise it fails and says to wait for DEV. Run from any other branch, it fails. It also fails when the newest release tag already points at that commit.
- **Version tags:** releases use the calendar tags this repository already has: `vYYYY.MM.DD` (UTC), and `vYYYY.MM.DD.2`, `.3`, … for further releases that day. `scripts/next-release-tag.sh` picks the next one from the existing tags. The tag and its GitHub Release (with generated notes) are created only after the production deploy succeeds, so a failed deploy uses up no tag.
- **The deploy:** in the `production` GitHub environment, where the required reviewer approves before anything goes live. It builds the released commit for production (Sentry and Analytics as configured), refuses to deploy unless the environment's `FIREBASE_PROJECT_ID` is that commit's `PRODUCTION_PROJECT_ID`, signs in keylessly, and deploys the web app's Hosting site, Firestore rules and indexes and Storage rules.
- **Rollback:** run the same workflow with `redeploy` set to an earlier release tag. It deploys that tag's commit, rules included, without the DEV check and without a new tag. A tag from before #338 names the old project, so the project check refuses it.
- **Order with the MCP service:** this repository owns each project's Firestore and Storage rules. When an MCP change needs a rules change, release the web app first.
- **Storage rules name their bucket (#348):** `firebase.json` deploys `storage.rules` to the storage target `main`, and `.firebaserc` maps that target to each project's default bucket, `<project-id>.firebasestorage.app`, for DEV and production. Without a named bucket the Firebase CLI looks the default bucket up first, and that lookup needs Cloud Storage read access the keyless deploy account doesn't have. It then fails as "Firebase Storage has not been set up". With the bucket named, the deploy only calls the Rules API.
- **Google must accept every sign-in address before a release ships (#364):** the production build signs in through each host in `PRODUCTION_SAME_ORIGIN_AUTH_HOSTS`, and Google refuses a host whose `https://<host>/__/auth/handler` isn't an authorized redirect URI on the project's web OAuth client, failing every sign-in there with `redirect_uri_mismatch`. So before it deploys, the release asks Firebase for the Google sign-in address of each host (`accounts:createAuthUri`) and follows it one step: if Google answers with its `redirect_uri_mismatch` error page for any host, the release fails and names the redirect URI to add, and nothing deploys. The DEV deploy runs the same check for the hosts in its `SAME_ORIGIN_AUTH_HOSTS`. The check (`scripts/check-auth-redirect-uris.mjs`) fails only on that recognised refusal, so a change in Google's pages can never block a release on its own.

Before #114 the workflow ran only `npm ci` + `npm run build` + deploy on push to `main`. Tests were never executed and pull requests carried no checks at all, which is how #112 — a test file that did not parse, silently skipping ~190 tests — survived unnoticed for a month. A successful build proves the code compiles, not that it works.

**CI runs against the production export, not `next dev`.** When `CI` is set, `playwright.config.ts` serves the built `out/` directory with `serve` instead of starting a dev server. `serve` resolves `/test` and `/share` to `test.html` and `share.html`, matching the clean-URL behaviour of the deployed site.

This is not a tuning preference. Dev mode compiles each route on demand and is pathologically slow on a GitHub runner: the suite took **12.2 minutes with 50 failures**, and simply widening the timeouts made it **36.9 minutes with 55** — the app frequently never became interactive, so more headroom only bought slower failures. Against the export the same 204 tests pass in **39 seconds**. It also means CI exercises the artifact that actually ships. Locally `next dev` is kept for its fast rebuild loop.

Because next-pwa is disabled in development but active in a production build, the export ships a service worker. `use.serviceWorkers: "block"` keeps it from caching between tests; nothing in the suite tests offline behaviour.

### Environments (#171, #338)
Each deployed environment is one Firebase project with its own Auth, Firestore, Storage and OAuth configuration, and it hosts both this web app and the NoteDude MCP service (notedude_mcp). The web app deploys to a Hosting site of its own in each project (hosting target `app`), never the project's default site, which the MCP service uses, so neither deploy can replace the other. Data is not copied between projects.

| Environment | Firebase project | How it is built | Who deploys |
|---|---|---|---|
| development | the local emulators (`npm run dev:emulator`), or a personal project | `NEXT_PUBLIC_APP_ENV=development` | nobody |
| DEV | `client-david-website-agent` (alias `dev` and `default` in `.firebaserc`) | `NEXT_PUBLIC_APP_ENV=staging` plus `NEXT_PUBLIC_FIREBASE_*` from the `dev` / `preview` environment variables | CI, on every merge to `main`, and pull request previews |
| production | `notedude-mcp` (alias `production`) | `NEXT_PUBLIC_APP_ENV=production` (also the default when unset) | the **Release to production** workflow, for a commit already deployed to DEV, through the `production` GitHub environment |

- **The project is resolved at build time** by `src/lib/firebaseConfig.ts` (`resolveFirebase`), called from `next.config.ts` and `src/lib/firebase.ts`. The build **fails** when a staging or development build names the production project, when a staging build has no project of its own, when a production build names any other project, when the Firebase config is incomplete, or when `NEXT_PUBLIC_APP_ENV` is not one of the three names. The emulators are the one exception: they never leave the machine, so development against them keeps the production id the e2e fixtures use.
- **Every non-production page says so**: an orange badge (`data-testid="env-badge"`) at the top of every page and a `[staging]` / `[development]` prefix on the tab title. Production shows neither.
- **Per-environment auth**: the default `authDomain` is `<project>.firebaseapp.com`, and the same-origin auth hosts (#260, #364) are `PRODUCTION_SAME_ORIGIN_AUTH_HOSTS` in production and come from `NEXT_PUBLIC_SAME_ORIGIN_AUTH_HOSTS` for other projects. Each project's authorized domains and OAuth redirect URIs are configured in that project's console.
- **Sentry** tags events with the environment (`NEXT_PUBLIC_SENTRY_ENVIRONMENT`, defaulting to the build's environment), so DEV errors never read as production.
- **Promotion**: a merge to `main` runs the suite and deploys hosting and rules to DEV. Production changes only through a release (see **Releases to production**), which waits for the `production` environment's required reviewer.
- **Rules**: Firestore rules and indexes and Storage rules ship with every deploy: to DEV on each merge, and to production with each release of a commit DEV already has. The MCP service ships no rules, so these are the only rules in each project.
- **A deploy can only reach the project its build names**: the release's production job refuses to deploy unless its environment's `FIREBASE_PROJECT_ID` is `PRODUCTION_PROJECT_ID`, and a DEV build that names the production project fails (above), so a mis-set variable fails the run instead of publishing one project's build into another.
- **Rollback**: release an earlier tag again (`redeploy`, see **Releases to production**). Firebase Hosting's release history (Hosting → Release history → Rollback) also works for hosting alone; it does not touch rules or data.

### Firestore Security Rules
Notes live at `users/{userId}/notes/{noteId}`.
- **Read / delete**: allowed only when `request.auth.uid == userId` (the owner).
- **Create / update**: allowed only for the owner **and** when the written document passes field validation:
  - Only these fields may be present: `content`, `pinned`, `tagPinned`, `createdAt`, `updatedAt` (no other keys).
  - `content` is a string of at most **100,000** characters.
  - `pinned` and `tagPinned` are booleans; `createdAt` is a number; `updatedAt` is a timestamp or number.
- Writes that include unknown fields or oversized content are rejected with `permission-denied`.

### Write semantics (avoiding lost updates)
- A note's **content** is written with a full-document `setDoc` (create and content-edit). No write is issued when the note is created — only once the user types (see **Composing a Note**).
- **Metadata-only toggles** — `pinned` (`p`) and `tagPinned` (`Shift+P`) — are written with a **field-level `updateDoc`** that touches only the toggled field; `updatedAt` is left alone because a pin is not an edit and the list sorts by modified date (#252). They must **not** rewrite `content`. This prevents a stale in-memory snapshot in one tab/device from overwriting a concurrent content edit made elsewhere (lost update). See #74.
- **Tag-only content changes** — archive/unarchive (`Shift+Y`, `z`) and task-move (`t` → `m`) — go through `setNoteContent(uid, noteId, content)`, a field-level `updateDoc` of `content` + `updatedAt`. The caller owns the tag arithmetic; the helper writes exactly the content it is handed and nothing else. The predecessor `archiveNote()` appended `#archived` itself while its only caller had already appended it, so Firestore received `#archived` twice — invisible to the UI suite, which reads local state. See #118.
- **Discarding an emptied note deletes its document** (`deleteNote`, a `deleteDoc`), the same write as `dd`. It used to be local-only, so the next snapshot or a reload brought the note back as "No Text Entered" on every device (#184). A note still `isNew` was never written (#77), so its discard issues no write. Undoing a discard re-creates the document from the snapshot (`saveNote`), and redoing it deletes the document again, so both hold on every device. The delete is tracked like any write, so a rejected one is reported rather than silently leaving the two sides disagreeing (#76).
- **Snapshots read pending timestamps as estimates.** `subscribeToNotes` reads each doc with `serverTimestamps: "estimate"`. A write still awaiting server ack carries `serverTimestamp()` as `null`, which would read as `updatedAt = 0` and sink the note to the bottom of every `updatedAt`-sorted list (search) until the ack landed, then jump it back to the top — e.g. `Shift+Y` in a filtered list made the note vanish and reappear. Covered by the emulator round-trip suite, since local-state tests never see it. See #192.
- **A pending estimate never moves a note backwards (#122).** Firestore's estimate has
  whole-second precision: a note archived at 12:00:00.988 reads back as 12:00:00.000 until the
  server acks it. Another note acked at 12:00:00.162 then briefly sorted above it, so the
  archived section flickered for one snapshot. While a snapshot's copy of a note has pending
  writes, the note keeps the later of its local and estimated `updatedAt`; once acked, the
  server's timestamp is used as is.

### Save reliability — no silent loss (#76, #198)
Every Firestore write used to be fire-and-forget (`.catch(console.error)`), and the list row
flashed "saved" whether or not the server accepted it. A rejected write (`permission-denied`
from an expired token or the 100k cap, `invalid-argument`, `resource-exhausted`, …) was
invisible, and the next snapshot quietly put the old content back. Text typed inside the 500ms
debounce was lost outright if the tab closed or reloaded (#198).

**Pending is not failed.** With Firestore's offline persistence a write resolves only when the
server acknowledges it; offline it simply stays pending and syncs on reconnect. That is not an
error and is not reported as one. A write that *rejects* is a failure.

- **Write helpers return their promise** (`saveNote`, `setNotePinned`, `setNoteTagPinned`,
  `setNoteContent`, `deleteNote` in `src/lib/notes.ts`). They no longer swallow errors; the app
  tracks every write (`src/lib/saveSync.ts`, `SaveTracker`) by target (`content:<id>`,
  `pin:<id>`, `tagPin:<id>`, `delete:<id>`). A newer write to the same target supersedes an
  older one, so a late failure of a stale write never reports or retries old content.
- **Local journal of unsynced content.** Every content change of a signed-in user's note is
  written synchronously to `localStorage` (`notedude:unsynced:<uid>:<noteId>`) *before* the
  debounced Firestore write, and the entry is removed only when the server acknowledges that
  exact revision. So text survives a closed tab, a reload, a crash or a rejected write.
  - On the next load (first snapshot), each journal entry is re-applied to the note and
    re-sent — unless the server already holds the same content (entry dropped) or the server
    copy was updated *after* the local edit (`updatedAt` newer than the entry's `editedAt`:
    another device won; entry dropped rather than clobbering a newer edit).
  - While a note has a journal entry that *this tab* wrote (or replayed), incoming snapshots do
    not overwrite its local content (same rule as the note being edited, #74), so a rejected
    write's rollback does not wipe the user's text from the screen. Other tabs sharing the
    storage keep following snapshots, so they never sit on stale text.
  - Discarding or permanently deleting a note removes its entry, so it cannot be resurrected.
- **Too long is caught before sending.** Content over **100,000** characters (the rules' cap,
  `MAX_NOTE_LENGTH`) is never sent. The text stays in the editor and in the journal; the mode
  line says the note is too long to sync and by how much. Shortening it below the cap syncs it.
- **Save status in the mode line.** The right-hand side of the mode line (`data-testid="save-status"`,
  `data-save-state`) is blank when everything is acknowledged, like Vim. Otherwise, most
  serious first:
  - `too-long` — `note too long to sync: N/100000 chars — kept on this device`
  - `error` — `couldn't save — kept on this device, retrying` (the Firestore error code is in
    the `title`). Non-modal; typing continues.
  - `offline` — `offline — saved on this device, will sync` (writes pending while
    `navigator.onLine` is false)
  - `saving` — `saving…`, only once a write has been pending for more than 2s while online
- **Retry.** Failed writes are retried on the next change to the same note, on the `online`
  event, and on a backoff timer (5s doubling to 60s) while any failure remains. A content retry
  always sends the journal's latest text, not the text of the failed attempt. A field-level
  update that fails with `not-found` (the note was deleted elsewhere) is dropped, not retried.
- **The "saved" flash means acknowledged.** Leaving the editor flashes the row only once the
  note's write is acknowledged by the server (immediately when there was nothing to write, and
  always immediately in the local-only `/test` and demo modes). A failed or too-long save
  never flashes; offline, the flash comes when the write syncs and the mode line covers the wait.
- **Flush on hide/unload (#198).** `pagehide` and `visibilitychange` → `hidden` flush the
  debounced write immediately, in every state (Editing State additionally runs the full `Esc`
  path, #187). The flush is best-effort — a page being torn down may never get the request out —
  which is why the journal, not the flush, is the guarantee.
- **Leave-site prompt (#228).** Closing or reloading the tab while the save status is anything
  but `saved` (`saving`, `offline`, `error`, `too-long`) raises the browser's generic
  "Leave site?" prompt via `beforeunload`. It is about the **server** copy and other devices —
  the text is already safe on this device (journal), which is why this is a confirmation and
  not a block on the data. It follows the mode line's own status, so a write that is merely in
  flight for under 2s never prompts; the listener is registered only while unsynced and
  re-checks the status when the event fires. Local-only `/test` and demo modes track no writes,
  so they never prompt. The prompt's text cannot be customised (browsers fix it).
- **No reload on reconnect (#137).** `reloadOnOnline` is `false` in `next.config.ts`. Reloading
  the moment connectivity returned threw away in-memory state (the open editor, queued
  memory-cache writes); Firestore reconnects by itself, and the `online` event now triggers the
  retry instead.
- **Demo mode across tabs (#216, #349).** Demo tabs share one `localStorage` array. Each tab
  remembers the array as it last read or wrote it, and merges per note on every save and every
  `storage` event: a note only one side changed takes that side's version (a deletion
  included), and a note both tabs changed differently keeps this tab's version and adds the
  other tab's as a copy, with the notice "this note was also changed in another tab — kept both
  versions". The note open in the editor never changes under the caret.
  - **A tab writes the array only when it changed something itself.** Taking in another tab's
    save writes nothing back: a tab can briefly still read the array as it was before that
    tab's next save, and writing that back would undo it (the lost last keystroke of #349).
  - **Saves that arrive back to back are merged against the list as already taken in**, not
    as last drawn on screen, so another tab's typing is never mistaken for a conflict.

### Authentication bypass guard
- `NEXT_PUBLIC_SKIP_AUTH=true` renders the app without the sign-in screen for local development. This bypass is **disabled in production builds** (`NODE_ENV === "production"`), so a leaked or mis-set env var can never disable authentication on the deployed site.
- While the bypass is on, the account header reads "dev mode: sign-in skipped (NEXT_PUBLIC_SKIP_AUTH)" and says that notes stay in the tab and `ll` does nothing, so the missing login screen, account name and logout are not mistaken for a bug (#230).

### Security headers
Firebase Hosting serves these response headers on all routes (configured in `firebase.json`, since Next's `headers()` does not apply to a static export):
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains`
- `Permissions-Policy: geolocation=(), microphone=(), camera=()`

### MCP archive consistency
- The MCP `delete_note` tool performs a **soft archive** consistent with the app: it appends a `#archived` tag to the note's content (matching `Shift+Y`), rather than setting a separate field. This ensures notes archived via MCP are hidden in the app's Idle State exactly like notes archived in-app. It is idempotent — a note already tagged `#archived` is left unchanged.

## Google Keep Sync

Two-way sync between notedude notes and Google Keep. See #142. The complement of #138, which syncs task notes to Google Tasks — a note belongs to exactly one of the two systems.

Sync runs **server-side in `mcp/`**. The web app is a static export with no server runtime, and the Keep API neither permits browser origins nor tolerates a client-side credential, so no part of sync runs in the browser.

### What syncs

A notedude note syncs to Keep if and only if **all** of these hold:

| Condition | Rationale |
|-----------|-----------|
| Carries no task tag | Task notes belong to Google Tasks (#138) |
| Not tagged `#archived` | Archived notes are not re-published to Keep |
| Not tagged `#sync-conflict` | Conflict copies are local resolution artifacts (below) |
| Content is not blank | Matches the app's discard-empty-note rule |
| Fits Keep's size caps | Title ≤ 1,000 and body ≤ 20,000 characters |

- A **task tag** is matched by the same rule the app uses (see **Task lists**). A bare `#tasks` is therefore *not* a task tag and such a note **does** sync.
- Tags are otherwise tokenised as `/#[\w-]+/`, matching the app.
- A note exceeding Keep's caps is **skipped and reported** — never truncated. notedude permits 100,000 characters, Keep 20,000, so this is reachable in normal use.

### Constraints imposed by the Keep API

The official [Keep API](https://developers.google.com/workspace/keep/api/guides) is **Workspace-only** — it is not available to personal `@gmail.com` accounts, and access requires a service account with **domain-wide delegation** impersonating the note owner. Beyond that, two limits shape the whole design:

1. **There is no update method.** The `notes` resource exposes only `create`, `get`, `list` and `delete`. An existing Keep note cannot be edited through the API.
2. **`notes.delete` is permanent.** It "removes the resource immediately and cannot be undone", and any collaborators lose access.

Together these mean a notedude edit reaches Keep only as **delete + recreate**. Consequently:

- The replacement is always **created before the old note is deleted**. An interrupted sync therefore leaves a duplicate — recoverable — rather than a hole, which would not be.
- Recreating mints a **new Keep note id** and **discards Keep-side metadata**: labels, reminders, collaborators, colour and pin state. This is a property of the API, not of this implementation.

### Change detection

Each synced pair has a mapping record at `users/{uid}/keepSync/{noteId}` holding the notedude id, the Keep resource `name`, and a hash of the content at last successful sync. Client access is denied by the default-deny Firestore rules; only the Admin SDK in `mcp/` reads or writes it.

The stored hash is the **three-way merge base**. Each run compares it against the current notedude content and the current Keep content, so each side is independently classified as changed or unchanged:

| notedude | Keep | Action |
|----------|------|--------|
| unchanged | unchanged | nothing |
| changed | unchanged | replace the Keep note (create, then delete) |
| unchanged | changed | update the notedude note |
| changed | changed | **conflict** — see below |

Hashes are taken over the **canonical** form, defined as `fromKeep(toKeep(content))`. Round-tripping through Keep's `{title, body}` shape is lossy for trailing whitespace, and hashing the canonical form stops that loss from being misread as a change on every run.

### Conflict resolution — nothing is destroyed

When both sides changed since the last sync, notedude's version wins the mapping and is pushed to Keep. The Keep version is **not** discarded: it is written to a **new notedude note tagged `#sync-conflict`** for the user to resolve by hand.

The conflict note is created **before** the Keep note is replaced, so the losing content is durably stored before the only remaining copy is deleted. This ordering is what makes an otherwise-destructive operation safe, and is chosen deliberately in light of #75 and #76.

### Deletion and leaving scope

Deletions are never mirrored destructively by default:

- **Deleted in Keep** → the notedude note is **archived** (`#archived` appended), matching the app's soft-delete convention. It is never hard-deleted.
- **Left scope in notedude** — gained a task tag, was archived, or the document was removed → the mapping is **unlinked and the Keep note is left in place**. Because `notes.delete` is irreversible, deleting is opt-in via `--on-leave-scope=delete` rather than the default.

### Content mapping

| notedude | Keep |
|----------|------|
| First line of `content` | `title` |
| Remaining lines | `body.text.text` |

A Keep **checklist** (`body.list`) imports as markdown checkboxes (`- [ ]` / `- [x]`). Because notedude stores plain text and the API cannot update a note in place, a checklist that is later edited in notedude is recreated as a **text** note — round-tripping degrades it. Checklists that are only read are left untouched.

### Running it

- MCP tool `sync_keep` runs a sync on demand and reports the plan and its outcome.
- `npm run sync:keep` runs the same from the CLI, for cron or launchd.
- `--dry-run` prints the planned operations without executing any of them.

## Google Tasks Sync

notedude's task notes stay in two-way sync with Google Tasks. The driving use case is voice capture: Gemini Assistant on a phone cannot reliably file a spoken task to a chosen list, so tasks land wherever it defaults and are re-filed later inside notedude. See #138.

Non-task notes are out of scope here — they sync with Google Keep, specified separately.

### Scope boundary

A Google task list participates in the sync when its **normalized name** is a task tag (see **Task lists**); a note participates when its content carries one. Everything else — a `Groceries` list, a plain note — is invisible to the sync in both directions.

### Where the sync runs

The sync runs **client-side, in the browser, while the app is open**. The app is a static export with no server runtime (see **Deployment model**), and the browser already holds the user's Google identity; the `https://www.googleapis.com/auth/tasks` scope is layered onto it via Google Identity Services and the access token is held in memory only, never persisted.

This deliberately rules out a scheduled script or Cloud Function. Either would be a **second writer that bypasses the Firestore Security Rules**, and would require storing a long-lived Google refresh token. The latency that matters is "tasks are present when I open notedude", which sync-on-load delivers; a push from notedude reaches Google Tasks immediately, because the app is by definition open at the moment of the edit.

### List ↔ tag naming

A list name is normalized to a tag by lower-casing it, replacing runs of whitespace with a single `-`, and dropping any character outside `[\w-]`. A name already in that form passes through unchanged. A name that spells an older tag, or `tasks-` and a list's name, gives that list's current tag.

| Google Tasks list | notedude tag |
|-------------------|--------------|
| `Tasks Backlog`   | `#task` |
| `Tasks Todo`      | `#task-todo` |
| `Tasks: Today`    | `#task-today` |
| `Tasks Longterm`  | `#task` |
| `Task Errands`    | `#task-errands` |
| `Groceries`       | _(not synced)_ |

The inverse (used when a tag has no matching list yet) names the four lists `Tasks Backlog`, `Tasks Todo`, `Tasks Today` and `Tasks Done`, and title-cases the words of any other: `task-errands` → `Task Errands`.

### Task ↔ note field mapping

| Google task field | Note content |
|-------------------|--------------|
| `title` | First line, with the task tag removed — the list already encodes it. **Other tags are preserved**, so nothing is lost |
| `notes` | Remaining lines, verbatim |
| `status: completed` | `#task-done` |

A task pulled into notedude is written in the house `Title #tag` convention (see **Composing a Note**), so a task `Call the vet` in `Tasks Todo` becomes the note `Call the vet #task-todo`. A task with an empty title becomes `Untitled task`, so the note is never tag-only — which the app would discard.

### Due dates and `#task-today`

Told "add X to tasks today", Gemini Assistant sets a **due date of today** rather than filing to the *Tasks Today* list. The due date therefore participates in tag resolution, with this precedence:

1. Task is completed → `#task-done`
2. Task is due **on or before today** → `#task-today`
3. Otherwise → the tag derived from its list

Overdue counts as today, so a task does not rot unseen in another list.

The push direction **must mirror this**, or the two systems oscillate. The note's tag is authoritative:

- Tagged `#task-today` → move the task to the *Tasks Today* list and set its due date to today
- Retagged away from `#task-today` → move the task to the matching list, and **clear the due date only if it was on or before today**. A future due date is never touched

Without the clearing step, retagging a due-today task to `#task-todo` would be pulled straight back to `#task-today` on the next sync, forever.

Google Tasks stores `due` as a **calendar date** encoded as midnight UTC. Comparisons therefore read the UTC date parts of `due` and compare them against the **local** calendar date as `YYYY-MM-DD` strings. Comparing instants instead would be off by one day for every user west of UTC.

### Completion and archiving

- Tagging a note `#task-done` completes the Google task **in place** — it is not moved to a `Tasks Done` list, so completion uses Google's native semantics and reads correctly on a phone
- Completing a task in Google Tasks retags its note `#task-done`
- Archiving a note (`Shift+Y` / `#archived`) **deletes** its Google task, keeping the lists clean. The note survives in notedude, which is the system of record for text
- A task deleted in Google Tasks **archives** its note rather than deleting it. Archiving is reversible (`z`) and the note stays visible at the end of the list. Leaving the note untouched instead would let the next push recreate the task, resurrecting it forever

### Sync state

Link records live in their own collection, one document per synced note:

```
users/{userId}/gtasks/{noteId} → { taskId, listId, noteHash, taskHash, lastSyncedAt }
```

They are deliberately **not** fields on the note document: the note schema is closed by the Security Rules, and that document is the one protected against lost updates (#74). Link records are disposable — if the collection is lost, the sync rebuilds it by matching titles within a list rather than duplicating every task.

### Change detection and conflicts

Each link stores a hash of the note's syncable projection (title, body, tag) and of the task's (title, notes, status, due). On each pass the current hashes are compared with the stored ones:

| Note changed | Task changed | Action |
|---|---|---|
| no  | no  | nothing |
| yes | no  | push to Google Tasks |
| no  | yes | pull into notedude |
| yes | yes | conflict |

A conflict resolves **last-write-wins** on timestamp — but the losing side's text is never discarded. It is appended to the note under a `#sync-conflict` marker, so a divergence is visible and recoverable rather than silently dropped. This follows the same principle as #75 / #76: the sync must not be able to lose text the user wrote.

### Triggers

- On app load, once the Tasks scope is available
- On tab focus, and every 60s while the tab is visible (paused when hidden)
- Debounced shortly after an edit to a note carrying a task tag
- Manually via `g` → `s`

### Security rules for link records

```
match /users/{userId}/gtasks/{noteId} {
  allow read, write: if request.auth.uid == userId;
}
```

Validated like notes: only `taskId`, `listId`, `noteHash`, `taskHash`, `lastSyncedAt` may be present.

> **Deploy note:** `npm run deploy` publishes **hosting only**. This rules change requires `firebase deploy --only firestore:rules`, or the sync fails in production with `permission-denied` while working fine against the emulator.

### Authorization

The Tasks scope is obtained through **Google Identity Services**, as an authorization layer alongside Firebase authentication rather than through it.

Requesting `auth/tasks` on the Firebase Google provider is the obvious shortcut and does not work. Firebase surfaces the provider's OAuth access token only at the moment of sign-in, it expires in about an hour, and Firebase offers no way to refresh it. The Firebase session then stays valid for weeks while the Tasks token is long dead — the sync works immediately after login and silently stops thereafter.

```
google.accounts.oauth2.initTokenClient({ client_id, scope, callback })
tokenClient.requestAccessToken({ prompt: "" })   // "" = silent when already granted
```

The browser flow issues **no refresh token**, by design. `prompt: ""` re-issues silently when the user has both a prior grant and a live Google session, which covers the common case — but it depends on Google's session cookies, so it degrades under Safari's ITP and third-party-cookie restrictions, and a request made without a user gesture can be popup-blocked.

Silent re-issue is therefore treated as best-effort, not as the happy path:

- The access token is held **in memory only** — never `localStorage`, never anywhere the service worker can cache it
- On `401` or a failed silent request, the sync stops and surfaces a visible **Reconnect Google Tasks** action rather than retrying in a loop
- Nothing is lost by stopping: the plan is recomputed from scratch on the next run

Setup: a **Web OAuth client** in each Firebase project with the app's origins listed under *Authorized JavaScript origins*, and the **Tasks API** enabled. `auth/tasks` is a sensitive scope; keeping the consent screen in Testing mode with the owner as a test user avoids Google's verification review. Testing mode's 7-day refresh-token expiry does not apply, as this flow issues none.

### Tasks API access

A thin typed `fetch` wrapper over `https://tasks.googleapis.com/tasks/v1` — not the `googleapis` package, which is Node-oriented and would bloat a static-export bundle. Four calls: list task lists, list tasks, insert task, patch task.

Four properties of the API shape the client:

- **Completed tasks are hidden by default.** `tasks.list` requires `showCompleted=true` **and** `showHidden=true`. Without the second, `#task-done` silently never populates, which presents as a mapping bug rather than a query-parameter one
- **There is no sync token.** Incremental pulls use `updatedMin` together with `showDeleted=true` — the latter being how a task deleted in Google is detected, and therefore how its note comes to be archived (see **Completion and archiving**). The watermark is the **maximum `updated` value the server returned**, never the local clock at fetch time; clock skew would otherwise open a gap of permanently unread tasks. First run is a full pull
- **Pagination is mandatory.** `maxResults` caps near 100, so `nextPageToken` looping is required, not an optimization
- **Backoff, not batching.** No batch endpoint is assumed. Concurrency is capped at a few requests in flight, with exponential backoff and jitter on `429` and `5xx`

Conditional writes (`ETag` / `If-Match`) are deliberately **not** used. The link record's `noteHash` / `taskHash` already provide a three-way-merge base — strictly more information than an ETag, and with no dependency on optional API behaviour.

### Sync pipeline

```
auth.ts     → access token
client.ts   → GTask[] / GTaskList[]
links.ts    → SyncLink records
              ↓
plan.ts     → SyncPlan          (pure: notes + tasks + links → ops)
              ↓
execute.ts  → the only module that writes
sync.ts     → orchestration, triggers, mode
```

`plan.ts` is pure and produces a list of operations:

```ts
type SyncOp =
  | { kind: "createTask";  listId; noteId; fields }
  | { kind: "patchTask";   listId; taskId; noteId; fields; due: DueAction }
  | { kind: "createNote";  content; taskId; listId }
  | { kind: "updateNote";  noteId; content }
  | { kind: "createList";  title; tag }
  | { kind: "deleteTask";  listId; taskId; noteId }
  | { kind: "archiveNote"; noteId }
  | { kind: "writeLink" | "deleteLink"; noteId; link? }
```

Two constraints on `execute.ts`:

- Note writes go through the **same guarded update path the app uses**, never a raw `setDoc`. #74 is an open lost-update bug and a background writer is exactly what would trigger it
- `plan.ts` takes a `NoteRepo` interface rather than importing Firestore, so the planner stays testable in-process against an in-memory fake

### Rollout

The sync is gated at **two levels**, because `NEXT_PUBLIC_*` values are inlined at build time and this app is a static export: a build-time flag alone could only be changed by a rebuild and redeploy, against a service worker configured with `aggressiveFrontEndNavCaching` that may keep serving the previous bundle (see **Deployment model**).

| Level | Control | Purpose |
|---|---|---|
| Build | `NEXT_PUBLIC_GTASKS_SYNC` | Off by default. When off the module is never imported, so it tree-shakes out and neither the GIS script nor the sync code reaches the bundle |
| Runtime | Per-user mode `off` \| `dry-run` \| `live` | The actual switch. Takes effect on next load with no rebuild — the kill switch that matters the first time a live run misbehaves |

**Dry-run is the absence of the final step, not a parallel mode.** The pipeline runs in full — authorize, fetch, normalize, map, diff, resolve conflicts — and the resulting `SyncPlan` is rendered as text instead of being handed to `execute.ts`. There is no second code path to drift, and no `if (dryRun)` branch inside the write logic where one missed case writes for real.

One limitation is inherent: when a plan cascades — create a list, create tasks in it, write links to the returned IDs — a dry-run cannot show IDs that do not yet exist. Those render symbolically (`createTask → <new list "Tasks Todo">`). Counts, titles and directions are accurate; identifiers are not.

Existing task notes are backfilled to Google Tasks as an explicit one-time action after a dry run has been reviewed, never automatically on first load.

### Testing

- Playwright `route()` interception of `tasks.googleapis.com/**` provides a scripted Google; no real OAuth runs in CI and no headed browser is required
- The token provider is faked under test, following the existing `NEXT_PUBLIC_SKIP_AUTH` precedent (see **Authentication bypass guard**)
- `plan.ts` and the phase 1 modules are tested as pure functions, with no browser, Firestore or network


---

## Product Direction: Durable Memory for AI and Storage for AI-Built Apps (Proposal, November 2026)

**Status:** Product vision and candidate requirements, **not an implemented feature contract**. Existing behavior described above remains authoritative. This section documents product ideas for prioritization, feasibility testing, and later implementation specs.

### Positioning and audience

The product is currently a keyboard-driven, terminal-inspired note-taking PWA with persistent note storage, tags, search, and MCP integration. Proposed evolution: **a user-controlled, durable, AI-accessible knowledge store and, eventually, a lightweight backend for AI-built applications**.

Core positioning candidates:
- **"Note Dude isn't another AI with memory. It's memory for your AI."**
- **"Build with any AI. Keep your data in Note Dude."**
- **"Your notes. Your memory. Any AI."** (aspiration, not a guarantee of universal provider compatibility)

There are two adjacent customer problems:
1. **Personal AI memory:** AI platforms retain and surface conversation context selectively, and a user needs explicitly persisted, searchable, portable source material that does not depend on any one model's memory feature.
2. **AI app persistence:** A prototype or artifact may need shared state, durable records, authentication and APIs to become a dependable multi-user application. Some artifact platforms already offer persistence; the differentiator is an **independent data layer**, not a claim that all artifacts are ephemeral.

**Terminology:** MCP is an interface by which authorized AI clients can use tools to read and write Note Dude data. MCP **does not itself supply durability, automatic recording, synchronization, access control, or a database**. Persistence comes from Note Dude's storage and operational guarantees.

The terminal-like/vi-inspired UI stays a valuable, fast human interface, but is no longer the whole positioning. Domain/brand changes (including a possible .ai domain) are a **marketing decision**, not part of this proposal or a prerequisite.

### Guiding principles

- **User-owned control:** Explicit capture, transparent source/provenance, export, deletion, and controllable retention; no silent indiscriminate transcript capture.
- **AI-provider independence:** Access through supported integrations, with feature availability and context limits stated honestly.
- **Source plus distillation:** A verbatim conversation archive and an AI-generated summary are different objects, and should be independently searchable, linked, and editable.
- **Text first, objects later:** Preserve the simplicity of existing notes while designing an extensible object model; support for arbitrary structured data or files must be specified and delivered separately.
- **Trust and privacy:** Least-privilege credentials, per-user isolation, secure transit/storage, clear consent for imported conversations, and no cross-user exposure.

### Conversational capture: proposed commands

Candidate natural-language intents (phrasing is illustrative, **not a reserved command syntax**):

| User request | Expected behavior | Caveat |
| --- | --- | --- |
| "Remember this" | Create or update a concise memory note containing the selected fact, decision or idea, with source metadata and suggested tags. | Do not assume permission to save unrelated sensitive content. |
| "Save this chat" / "Save this conversation" | Store the full transcript **only to the extent actually available to the client/tool**; indicate any missing messages or truncation. | An MCP tool does not grant access to the complete ChatGPT conversation history. |
| "Save a summary of this chat" | Store a distilled, searchable summary with key decisions, ideas, action items, topic tags and a link to source material when available. | Label generated summaries as derived content, not verbatim records. |
| "Note Dude, commit" | Optional short alias for an explicitly configured save operation. | Avoid surprising behavior: ask or let user choose transcript vs summary vs both. |
| "Update my chat archive" | Guide a user through supplying an exported archive, preview changes, then incrementally merge it. | Cannot invoke a consumer ChatGPT history/export API that is not offered. |

Acceptance criteria for a future capture implementation:
- Acknowledges whether the save was **full transcript, partial transcript, summary, or individual memory**.
- Shows the destination, record ID/link, source provider, captured date and (if known) conversation ID.
- Repeated requests are idempotent where stable source identity exists; explicit user edits are respected.
- Does not claim full historical coverage when the source is only the model's current context.
- Search retrieves the original record and its derived summary without conflating them.

### Manual historical conversation import and incremental updates

**Initial supported approach:** A user requests a ChatGPT data export in ChatGPT's own settings, downloads it, and supplies the archive to Note Dude. This is **distinct from Note Dude's existing note backup format and its Export / Import feature**; do not silently treat a ChatGPT export as a Note Dude backup.

Proposed flow:
1. User invokes "Update my chat archive" or opens an import screen.
2. Explain how to obtain the provider export; user explicitly selects/uploads the file.
3. Parse and validate the export format, check supported versions, and preview date range, item count, estimated storage, and whether messages are missing or unsupported.
4. Offer a date filter, such as **last 14 days**, or all history. A 14-day filter is a **user-facing option**, not an API capability.
5. Merge records by stable provider/conversation/message IDs where available. Use hashes and timestamps as controlled fallbacks; detect edited, branched, or regenerated messages; preserve source fidelity and avoid duplicate records.
6. Report created/updated/unchanged/skipped/failed totals and allow retry without duplicating.
7. Preserve import metadata (source, import batch, exported timestamp, original timestamps) and avoid overwriting user-curated memory summaries unless explicitly requested.

**Platform limitation and scope:** At time of writing, there is no general public consumer ChatGPT API to fetch the user's past two weeks of ChatGPT conversations or subscribe to new consumer chats. OpenAI API webhooks relate to developer API events, not automatic archival of a user's ChatGPT app history. An MCP integration or ChatGPT artifact cannot independently perform durable background monitoring or grant transcript access. Any future automatic sync must use a **documented, authorized provider integration** or a separately consented capture mechanism; eligibility and permissions need fresh verification at implementation time.

Do not promise "everything is always archived." Data exports are user-initiated and point-in-time; imports may be delayed or incomplete. Make gaps visible.

### Potential premium offering: Note Dude Memory Sync

This is a **commercial hypothesis**, not a locked pricing/entitlement decision. Candidate capabilities:
- Conversational one-command saves (consider making basic save free as product discovery).
- Bulk historical archive import, incremental deduplication, summaries and suggested tags.
- Improved cross-conversation search, clustering, provenance, source-summary linking and retention controls.
- Optional sync monitoring **only for providers and environments with a compliant, technically supported integration**.
- Transparent storage usage and tiers, with limits informed by real transcript sizes and operational cost.

Do **not** gate existing free Note Dude export behind premium; the existing Export / Import spec explicitly guarantees free note export. Existing attachment/Markdown premium rules remain unchanged until separately revised.

### Future: Note Dude as a backend for AI-built apps

**Vision:** Persistent object/record storage that AI-generated applications can use through a documented API/SDK and, when appropriate, MCP tools.

Suggested staged capabilities:
1. **Today / foundation:** Keep notes as the primary human-readable text records, backed by existing storage and MCP operations. Confirm actual MCP tool surface in its owning repository before specifying exact APIs.
2. **Structured records:** Add typed JSON objects, collections, basic queries, validation/schema versions and stable IDs without forcing structured app data into note content.
3. **Application access:** Provide API keys or OAuth as appropriate, scoped permissions, tenant/user separation, quotas, usage accounting, audit logging, rate limiting, backups, and predictable error semantics.
4. **Shared app state:** Support multi-user access, conflict/concurrency policy, indexing and eventually subscriptions or real-time updates where justified.
5. **Binary objects/files:** Extend existing attachment concepts to general objects with metadata and access policy, rather than claiming arbitrary file support already exists.

**Boundary:** Making an AI demo production-ready requires more than persistence: authorization, validation, operational reliability, observability, concurrency handling, and secure deployment are part of the offering. Do not claim that connecting MCP alone "productionalizes" an artifact.

Potential examples: a Claude/ChatGPT-built CRM storing contacts and tasks; a personal knowledge assistant using notes and transcript summaries; multiple AI assistants working from the same authorized project knowledge.

### Technical separation and candidate data model

Maintain distinct responsibilities:
- **Note Dude web/PWA:** Fast terminal-inspired human interface; manual import/export UI; review and search.
- **Note Dude persistence service:** Durable storage, object types, metadata, permissions, audit and backup policy.
- **MCP server:** AI-facing operations over the same authorized data. Does not own all persistence or magically get host chat history.
- **Optional provider adapters/import workers:** Parse export formats and normalize data. Background workers, if later introduced, run in service infrastructure, not in transient chat artifacts.

Illustrative future entity types, **not a migration mandate**:
- \`note\`: existing text note and tags.
- \`conversation\`: provider, source conversation ID, timestamps, ordered message references, raw transcript and import status.
- \`conversation_summary\`: derived note/summary, model/version where available, source conversation link, tags and human edits.
- \`memory\`: curated fact/decision/action item, source links and explicit retention.
- \`object\`: future typed JSON or binary payload plus schema, owner, permissions and revision.

Before implementation, decide whether conversations are stored as notes, as separate records, or both; preserve existing \`Note\` contract and backup compatibility. If summaries are rendered as notes, retain source links and never overwrite the original archive.

### Delivery phases and open questions

**Phase A: Product language and feasibility**
- Update landing-page positioning without asserting unbuilt features.
- Inventory current capabilities across \`notedude2\`, \`notedude_mcp\` and \`notedude_core\`.
- Test what an AI client can reliably pass for "Save this chat" and how to disclose truncation.

**Phase B: Conversational memory MVP**
- Implement explicit save/summary tool workflows, links, clear success/failure results and provenance.
- Search and retrieve saved memories through existing notes/MCP.

**Phase C: Historical archive importer**
- Support a documented ChatGPT export version; privacy review, preview, date filtering, incremental merge, dedup and error recovery.
- Maintain separate Note Dude backup import/export compatibility and ensure users can export imported content.

**Phase D: Optional premium and platform extensions**
- Evaluate storage/search costs, premium entitlements, provider-specific sync feasibility.
- Prototype a scoped structured-object API after confirming developer demand.

Questions requiring product/engineering decisions: exact one-command semantics; full transcript vs summary default; retention/delete policy; source fidelity for branching chats; whether imported conversations should clutter the everyday note list; object API authorization and billing; sync feasibility by provider; and whether a .ai domain improves acquisition enough to justify a brand change.

### Advanced search: a flagship product capability (proposed)

**Goal:** Note Dude should be a high-quality search system for notes, saved conversations, structured objects and AI-built app data, not merely a text box searching substrings. Support several distinct query modes through a common permission-aware search service.

| Query mode | Example intent | Design |
| --- | --- | --- |
| Plain text / filters | \`#task-today budget\` | Preserve current fast search, tags, exact phrases and context filters. |
| Regular expressions | Find all notes matching \`invoice[- ]?\d+\` | Explicit regex mode, documented syntax and flags, safe execution limits, deterministic matches and highlighting. |
| SQL / relational | Select notes joined to projects, filtered by creation date | Offer a **read-only, scoped SQL** capability for technical users, initially against curated views/functions, not arbitrary database access. |
| GraphQL (candidate) | Ask for a project and its nested notes and tasks | Consider a typed API for client applications and agents; **GraphQL is an API query language, not a replacement for full-text search or a database**. This is likely the "Facebook" query technology mentioned in the product discussion. |
| Natural language | "Find the discussion where I decided to move the backend to Supabase" | Translate intent into a transparent query plan combining filters, full-text/semantic retrieval, ranking and cited source matches. |
| Semantic / hybrid | Find conceptually related passages even without exact words | Combine vector similarity and keyword/full-text relevance; include exact-match controls to avoid semantic-only misses. |

**AI component:** Start with model-assisted query planning, structured filter extraction, synonyms/query expansion and reranking over known source records. Evaluate retrieval quality before attempting to **train a proprietary search model**. Training a bespoke model is a possible later investment, not a prerequisite. The AI must not fabricate results: return matching records, snippets, source IDs, provenance, relevance explanation and links. Allow users to inspect the interpreted query and switch to literal/exact mode.

**Search architecture candidates for PostgreSQL:** SQL predicates and joins; PostgreSQL regex operators; \`tsvector\`/\`tsquery\` full-text indexes; trigram indexing (\`pg_trgm\`) for fuzzy/substring matching; \`pgvector\` embeddings for semantic recall; hybrid ranking and reranking. Evaluate query latency, index size, multi-language content, incremental indexing, cost, and authorization across all modes. Index original transcripts separately from derived summaries, preserving links.

**Non-negotiable security and reliability:**
- Never execute unrestricted model-generated SQL directly with a privileged connection. Constrain to a read-only query AST, parameterized expressions and allowlisted schema/views; server-enforced row-level authorization remains in force.
- Enforce per-user/tenant scope and object permissions **before retrieval, embeddings, snippets and reranking**, preventing cross-tenant leakage.
- Time-bound expensive regex/SQL, reject catastrophic patterns and full-table abuse, enforce result limits, rate limits, and query-cost budgets.
- Test relevance on realistic benchmarks: precision/recall, ranking quality, exact match, source attribution, latency, and cost, including adversarial and ambiguous natural-language queries.
- Make search equally available via the UI and appropriately scoped MCP/API surfaces; exact entitlements and quotas remain product decisions.

### Infrastructure direction: Firebase to Supabase/PostgreSQL and Vercel (proposed migration)

**Target direction:** Move the app's hosting/deployment to **Vercel** and persistence toward **Supabase (PostgreSQL)**, with relational structure, security and search as primary design considerations. The current Next.js app is configured for a static export on Firebase Hosting and uses Firebase Auth, Firestore and attachment storage; this section expresses the **desired migration**, not a claim it is already complete or that a database swap is trivial.

**Rationale:** A relational core enables joins, queryable structured objects, transactional consistency and sophisticated indexed search, while retaining Note Dude's text-first experience. Reducing Firebase/GCP operational and permission-management friction is a stated product priority. Verify actual tradeoffs rather than asserting a blanket superiority claim. Supabase has documented full-text, vector/hybrid search, and Vercel integration options.

**Migration design requirements:**
1. **Audit dependencies:** Inventory Firestore collections/document shapes, auth flows, rules, attachment paths, MCP server access, Google Keep/Tasks sync, backups/import/export, offline behavior, tests, deploy scripts, env vars and service credentials before selecting a cutover plan.
2. **Design relational schema:** Users/identities, notes, tags or content-derived tags, conversations/messages, memory summaries, collections/projects, structured objects, object versions, permissions, audit and import batches. Preserve current note IDs/timestamps/content, tag behavior, archives and ordering; avoid breaking existing \`#tag\`-in-content semantics.
3. **Auth/authorization:** Plan migration from Firebase Auth to Supabase Auth or a compatible identity strategy; verify identity continuity, session transitions and row-level security. Design explicit scoped credentials for MCP clients and app backends. Do not expose service-role secrets to the browser or LLM.
4. **Storage:** Migrate Firestore records to PostgreSQL, existing file attachments to appropriate object storage with immutable references or a mapping, then reconcile counts, hashes, timestamps and ownership. Maintain portable backups and documented rollback.
5. **Dual-run and cutover:** Stage schema and backfill; validate against production-shaped data; run shadow reads/search comparisons; choose a bounded write-freeze or dual-write protocol with conflict strategy; deploy Vercel preview/staging; cut over only after data reconciliation and rollback readiness.
6. **Search first-class:** Prototype indexed keyword, regex, SQL, vector/hybrid and natural-language retrieval against the same representative dataset. Measure relevance, cost and latency before committing to a model architecture.
7. **Preserve product invariants:** Mobile PWA, terminal/vi keyboard flows, rich text/plain text fidelity, pinning, \`#archived\`, offline/save guarantees, attachment access, free export, premium gates, existing public links and MCP/automation integrations. Maintain backward-compatible note backup imports/exports.
8. **Operational readiness:** Environments and migrations as code; monitoring, access logs, database backups/restore drills, quotas, key rotation, regional/privacy choices, rate limiting, and incident recovery. Confirm Vercel function/background-worker limits and keep recurring sync in a suitable worker/runtime.

**Decision gate:** Build a small proof of concept with a representative dataset demonstrating (a) exact current note behavior, (b) secure user-scoped PostgreSQL reads/writes and MCP access, (c) materially better hybrid search, and (d) a reversible migration path. Only then lock migration sequencing and production cutover.

**Implementation phases (added to earlier roadmap):**
- **Phase A parallel track:** Schema/search evaluation, Firebase dependency inventory, Supabase/Vercel proof of concept.
- **Phase B:** Search API contract and MVP for keyword, filters, regex, safe read-only structured queries and cited natural-language retrieval.
- **Phase C:** Planned auth/data/attachment migration and staging validation, before production cutover.
- **Phase D:** GraphQL/structured object API (if justified), custom reranking/model research, and scaling.

**Open design questions:** Is GraphQL needed if SQL-like read-only queries and REST/MCP tools already suffice? Will searching notes and JSON object collections require unified or separate indexes? Is the embedding pipeline provider-managed or independently hosted? What baseline relevance benchmarks and query latency are required? How much offline functionality can be maintained during the infrastructure shift?

### Two presentation modes: broaden appeal without fragmenting the product (proposed)

**Product rationale:** The current terminal/vi-inspired interaction is efficient for technical users but unfamiliar mouse behavior, shell-style controls and technical language can discourage mainstream users. Offer a deliberately friendly entry point while keeping the advanced interface for its enthusiastic audience. **Both modes use the same notes, accounts, storage, tags, search corpus and AI integrations.** Switching must never duplicate, hide, or migrate data.

#### Website / landing page: consumer mode vs. "RED ALERT - NERD" mode

- **Default presentation: approachable.** Explain Note Dude as a simple, reliable notes app that keeps important information organized and accessible, with intuitive examples and plain language. Avoid requiring visitors to understand MCP, SQL or model memory architecture. Surface AI benefits in human terms: "Find what you saved," "Keep your ideas," and "Bring your knowledge to your AI."
- **Prominent playful red button: \`RED ALERT - NERD\`.** Activating it switches the page into **Nerd Mode**, not merely a paragraph accordion. Change the hero headline, subhead, feature descriptions, diagrams/examples, CTAs and tone to explicitly describe **durable AI storage, MCP interoperability, portable memory, structured objects and state-of-the-art AI-assisted search**, clearly labeling planned versus available capabilities.
- **Exit control:** In Nerd Mode, give an equally discoverable \`Exit Nerd Mode\` / \`Normal Mode\` action. A user should be able to compare both narratives without navigating away or losing place.
- **Visual treatment:** The red-alert control may be theatrical/funny, but readable, accessible, keyboard-operable and mobile-friendly. Avoid a literal emergency-alert pattern that could be mistaken for a real security warning. Use animation sparingly and honor \`prefers-reduced-motion\`.
- **Behavior:** The same product, plans, capabilities and truthful availability badges are described in different language. No misleading claim that experimental AI search or cross-provider automatic capture is already shipped.
- **State:** Choose default consumer messaging for first-time visitors; remember a chosen mode on that device when practical, with a direct toggle always available. Deep links and analytics must work in either mode without tracking sensitive note content.
- **Acceptance:** Both variants convey the same core value, switching updates all principal marketing copy (not just a label), and signup/get-started continues to the corresponding preferred app UI mode.

Suggested illustrative copy, subject to marketing review:

| Area | Normal Mode | RED ALERT - NERD Mode |
| --- | --- | --- |
| Hero | "Notes that stay yours." | "Durable memory and storage for your AI." |
| Supporting message | "Write things down. Find them later. Keep everything together." | "Persistent, searchable data through MCP and APIs, with relational and AI-powered retrieval on the roadmap." |
| Feature presentation | Everyday notes, familiar navigation, organization, search | MCP tools, provenance, SQL/regex/hybrid retrieval, object storage, portability |
| CTA | "Start taking notes" | "Explore the architecture" |

#### In-app UI: Normal Mode and Nerd Mode

- **Normal Mode** should feel familiar to Apple Notes users: conventional pointer interactions, clearly labeled buttons, natural selection/editing and predictable tap/click behavior; a note list and editable detail pane, ordinary add/search/delete/organize controls, and intuitive mobile navigation. The current app already borrows a similar pane layout; evolve that pattern, not a literal reproduction of Apple branding or proprietary assets.
- **Nerd Mode** retains today's keyboard-driven, vi/terminal-inspired workflows: existing shortcuts, shell-style affordances, mode indicators, filtered/pinned notes, command keypad and efficient interactions.
- **Prominent but unobtrusive toggle** in settings or header, available from both modes. Default first-time users to Normal Mode; offer Nerd Mode explicitly for power users. Never make keyboard expertise a requirement to perform core tasks.
- **Shared data/engine:** Mode is a presentation and interaction preference only, not a security boundary, separate account, separate subscription or a different storage representation. Notes saved in either mode open immediately in the other, with identical IDs, content, tags, permissions and sync behavior.
- **Shared functional coverage:** Create, edit, delete/archive, organize, search, attach, import/export and access AI features in both modes (subject to existing plan entitlements). Advanced search may have a dedicated power-user UI, while natural-language search remains accessible to everyone.
- **Compatibility:** Preserve existing Nerd Mode shortcut meanings and state semantics; Normal Mode must not accidentally fire bare-key shortcuts while typing or editing. Maintain keyboard accessibility in both modes. No invisible behavior changes to existing users without a migration/onboarding decision.
- **Accessibility and testing:** Keyboard, pointer and touch acceptance tests across desktop and mobile; screen-reader labels, focus handling, contrast, reduced motion, responsive layouts, and mode-specific help.
- **Preference sync:** Store mode locally at minimum; consider syncing account preference across devices. If a URL links directly to a note, changing modes must not break the URL or selection.
- **Visual scope:** Aim for familiar UX, not feature-by-feature cloning of Apple Notes. Specify feature parity and interaction details before building, rather than promising every Apple Notes feature.

#### Rollout / questions

1. Mock both landing narratives and both app interaction models, then usability-test mainstream and technically inclined first-time users.
2. Implement shared UI primitives and a mode-aware interaction layer, rather than maintaining two divergent apps.
3. Launch with deliberate onboarding, easy switching, usage metrics and regression tests for current power users.
4. Decide what first-time and existing users see, whether the landing choice carries into the app, where toggle preference is stored, whether both modes need independent help materials, and how to market advanced functions that are not yet implemented.

**Success criteria:** Higher first-session comprehension and activation for mainstream users without reducing efficiency or breaking existing workflows for power users. No data divergence after a mode switch.

### Search infrastructure decision and model-agnostic RAG (mandatory proposed capability)

**Architecture decision:** Retain PostgreSQL/Supabase as Note Dude's proposed **system of record** for notes, conversations, objects, identities and access policy. Implement vector search initially in PostgreSQL using **pgvector** (HNSW as appropriate) alongside native PostgreSQL full-text search and relational filtering. Do not require a separate vector database merely to launch AI search. Maintain a search-service boundary that permits an independent engine if tested requirements justify it.

**RAG is mandatory**, not an optional demonstration. Retrieval must expose permission-filtered passages to external AI clients through MCP and a documented API, independent of whether the calling model is a hosted proprietary model or a locally hosted/open-weight one. Note Dude need not itself host a generator model.

Proposed retrieval pipeline:
1. Ingest notes, chats, summaries and future JSON records, preserving ownership, provenance, timestamps and source IDs. Chunk longer text with stable chunk IDs, offsets and parent links.
2. Generate embeddings through configurable providers (hosted or self-hosted/open-weight), storing embedding model and version so changes can trigger explicit reindexing. Keep indexing asynchronous, retryable and idempotent.
3. Retrieve candidates using **hybrid search**: exact/keyword/full-text plus vector similarity, filtered by allowed users, projects, records and tenants. Apply optional reranking and configurable relevance weights. Favor exact matches where users request literal or regex queries.
4. Return source passages with note/conversation IDs, source links, excerpts, metadata and citation positions, not just opaque embedding scores. Offer top-k and context-token-budget controls. An AI client can supply those passages to its model and attribute conclusions to sources.
5. Apply authorizations during search, retrieval and reranking, not only after generated answers; don't expose cross-tenant embeddings, snippets or metadata.
6. Benchmark retrieval accuracy, latency and cost for literal, conceptual, multilingual, filtered and adversarial questions; test edits, deletions, index freshness and absence of a matching answer.

**Search technology/brand evaluation:**
- **pgvector:** Recognizable open-source Postgres vector extension; primary launch candidate and credible landing-page technology once actually deployed. Not a complete RAG solution by itself.
- **ParadeDB / pg_search:** Evaluate as a strong Postgres-native BM25 + hybrid-search partner/extension candidate. Confirm licensing, technical availability, compatibility, and operational needs. In the documented Supabase partner configuration ParadeDB runs in a **separate PostgreSQL search replica using logical replication**; do not promise a one-click extension on managed Supabase.
- **Dedicated vector service (e.g., Qdrant or Milvus):** Optional later, when benchmarks show pgvector fails relevant recall, latency, ingestion, index-size, availability, or cost targets. Introduces another system, synchronization, cost, permission consistency and operational complexity.
- **Brand claims:** Landing page may explain the planned technical stack but must not imply that Note Dude has integrated, partnered with, been certified by, or been endorsed by an external project until independently verified. Obtain permission if using third-party logos beyond permitted trademark usage.

**Decision tests:** With realistic Note Dude corpora, compare PostgreSQL pgvector + full-text against ParadeDB and optionally a dedicated vector engine on filtered recall@k, retrieval relevance, p95 latency, ingestion/update lag, operational overhead and monthly cost. Keep primary records in Postgres even if adding an independent index.

### Mobile product strategy: native-feeling mainstream apps (proposed)

**Product decision:** Develop a polished **cross-platform mobile application for iOS and Android** as the primary **Normal Mode / mainstream mobile experience**, rather than relying solely on the existing installable mobile PWA. Keep the **mobile website/PWA as Nerd Mode**, optimized for terminal/keyboard-oriented power users. This supersedes the earlier assumption that the in-app two-mode toggle necessarily needs to exist within every mobile client, while preserving the **two-mode principle** and a coherent way to discover/switch experiences.

**Important scope boundary:** This is a proposed new product, not an existing app-store release. The current mobile PWA remains supported until a deliberately planned migration. No premature decision that a standalone native app should replace the web client entirely.

**Mobile app experience:**
- Deliver a high-quality, conventional touch-first notes experience inspired by the usability of Apple Notes, without copying protected Apple branding, artwork or proprietary assets.
- Full **Note Dude feature parity** as a target, including note creation/editing, tags, filtered search, archive, pinning, attachments, undo where practical, bulk import/export through supported mobile flows, advanced/AI search, RAG-backed features, account management, subscriptions and accessible UI. Document any unavoidable platform-specific exceptions explicitly instead of quietly omitting features.
- Onboarding optimized for first-time/nontechnical users; recognizable tap targets, menus, gestures, native-feeling animations, sharing, notifications only where useful, accessibility, and responsive typography.
- Offline-first read/edit where feasible: deterministic local persistence, clear pending-save/connection state, retries, cross-device sync and defined edit conflict behavior.
- Keep one **shared identity, permissions model, storage layer, search/RAG API and note schema** across mobile apps, desktop web, Nerd PWA and MCP clients. A note added on Android must appear on iPhone, web and authorized AI tools without manual export/import.
- Offer a discoverable route such as "Power-user web interface" linking to Nerd Mode; do not promise an embedded full terminal mode inside native apps until demand justifies it.

**Share target (required for both native apps):** The iOS and Android apps must register with the operating system as **share targets**, so a user can send content to Note Dude from any other app's share sheet without opening Note Dude first. This is the native counterpart of the Android PWA's web share target (see **Web Share Target** above), and on iOS it is the *only* route: iOS does not support the web Share Target API for installed web apps.

- **Registration:** Android declares intent filters for \`ACTION_SEND\` and \`ACTION_SEND_MULTIPLE\` (plain text, URLs, \`image/*\`, \`audio/*\`, PDF and generic files). iOS ships a **Share Extension** that shares an App Group container and keychain group with the main app. Evaluate share-intent libraries and Expo config plugins against writing the native targets directly, since the iOS extension is a separate native target.
- **What is accepted:** text, links, images, audio/voice memos, PDFs and other files, and multi-item shares. Unsupported or oversized items are refused with a clear message; nothing is silently dropped. The 20 MB per-file attachment limit and the existing premium rules for attachments apply; a free account sharing a file gets a clear upgrade message rather than a partial save.
- **Mapping to notes:** the same rules as the web share target: title, text and URL joined with newlines, dropping duplicates (a shared link often arrives as both \`text\` and \`url\`); the note is **written immediately** and is never discarded as untouched. Images and files become attachments referenced in the note. Shared voice transcripts are used as written; shared audio follows the audio-note rules and entitlements.
- **Destination:** a new note by default. Offer, at share time and without opening the full app, an optional tag (recent and task-list tags suggested) and, when supported, **append to an existing note**.
- **Reliability:** works when the app is closed, the user is signed out (the payload is parked locally and claimed **exactly once** after sign-in) or the device is offline (queued, synced later). A retry, a crash or a double tap must never create duplicate notes or lose the shared item. The extension shows a lightweight confirmation (for example "Saved to Note Dude") and offers to open the note.
- **Security and privacy:** the extension sees only the item the user chose to share; credentials live in the shared keychain group, not the shared container; shared content is never logged or sent to analytics.
- **Parity:** the Android web share target on the Nerd PWA keeps working unchanged until the native app ships.
- **Acceptance:** from real iOS and Android devices, share a link from the browser, text from another app, an image from Photos, a PDF from Files and a voice memo; verify each appears as a note on every other client, then repeat while offline, while signed out and with the app force-quit; confirm no duplicates and a correct premium/limit message.

**Implementation candidates and integration constraints:**
- Evaluate a shared-code **React Native / Expo** app for iOS and Android, given the existing TypeScript/React investment, versus other approaches using measurable criteria: UX fidelity, performance, platform APIs, delivery cost, maintenance, accessibility, and app-store compliance.
- Target the proposed Vercel/Supabase backend, but define migration interfaces to avoid blocking mobile UX work on the database cutover; audit auth token handling, session persistence, realtime/offline behavior, file upload and any service-worker assumptions.
- Mobile-specific integration needs: **share target on both platforms (required, see above)**, share sheet/inbound share (including voice transcripts where available), keyboard/dictation, secure credential storage, deep links into notes, app-store release pipeline, crash/performance instrumentation and privacy disclosures.
- Use the existing \`notedude_mobile\` and other related repositories as discovery inputs before determining repo ownership or whether to reuse code; do not assume this spec change has selected a new codebase.
- Support feature flags, internal builds, regression tests and a staged release. Avoid splitting business logic into two incompatible implementations.

**Relationship to website modes:**
- Landing site keeps the **Normal Mode** marketing presentation and the playful **RED ALERT - NERD** technical toggle.
- Desktop browser remains eligible for both conventional and power-user UI modes per the previous section.
- Mobile app is **Normal Mode by default**; mobile browser/PWA serves the **Nerd Mode** audience. Preserve clear access to either without implying separate products, accounts or data.
- Decide whether mobile browser can also expose a simplified mode, but do not make it a prerequisite for launching the native-feeling apps.

**Acceptance/quality gate:** Test real workflows on current iOS and Android phones (create/edit/search/sync/offline/attachments/import/export) and run moderated usability studies with first-time users. Track activation, retention, crash-free sessions, perceived responsiveness, and parity with the existing web app. Launch only when security, sync reliability and critical functionality meet documented acceptance criteria.

**Open decisions:** Exact tech stack, mobile repo ownership, share-extension approach (library versus native targets) and whether "append to existing note" is in the first release, first-release parity versus phased rollout, app-store distribution and billing, auth migration timing, how the same user transitions between Nerd PWA and mobile app, and offline conflict resolution.

### Native mobile context-sensitive command keyboard (proposed)

**Requirement:** On iOS and Android in optional Nerd/power-user interactions, provide a context-sensitive on-screen command pad that presents only actions valid in the current application state, rather than forcing the user to interact with a full QWERTY keyboard for navigation.

- **Idle/navigation:** Compact, large touch targets for \`j\`/\`k\` navigation, create, edit, search, pin, tags, archive/open, help and escape where applicable. Use friendly labels alongside shortcut glyphs.
- **Search:** Filter/tag shortcuts, query operators, recent searches and a conspicuous switch to full text entry. Keyboard layout follows the actual supported search state.
- **Editing:** Standard iOS/Android keyboard for entering note text, with an optional compact action toolbar for save, undo, tags and attachments. Do not make freeform writing depend on a limited command pad.
- **Implementation:** React Native can render the pad as in-app UI and prevent the ordinary soft keyboard from showing on focused command inputs (e.g. \`TextInput.showSoftInputOnFocus=false\`). iOS can also use app-specific native custom input views. **Do not require installing a systemwide keyboard extension or assume a mobile app can arbitrarily change the operating-system keyboard's own keys.**
- **Behavior:** Trigger the shared app command dispatch layer from taps rather than synthesizing platform keyboard events; align with existing desktop/PWA shortcuts and suppress actions unavailable for the current state. Support external hardware keyboards.
- **UX:** Follow safe-area/inset rules, accommodate rotation and small screens, support large touch targets, screen readers, haptics if appropriate and reduced motion. Make the command panel dismissible, with no surprise keyboard pop-ups.
- **Coexistence:** Normal Mode mobile remains conventional touch-first. The mobile PWA remains the primary power-user interface, but the reusable command pad may be offered as an optional mobile app power-user affordance if desired.
- **Validation:** Test idle/search/edit transitions, back/escape, focus, Android back, text input, accessibility and hardware keyboards on physical iOS/Android devices.

### Mobile business model and social-impact allocation (proposed)

**Commercial intent:** Offer the polished Note Dude iOS/Android app with a meaningful **free tier** (for example a note-count limit, storage limit or time-based trial, subject to product economics and platform rules), then optional paid access. Position app payments as funding the **broader Note Dude project**, including the durable AI memory, search and infrastructure roadmap, rather than only ongoing mobile-app work.

**Guatemala commitment:** The stated aim is to direct **15%** toward initiatives supporting **clean-water access, healthcare and substance-abuse education in Guatemala**, potentially through a project called **Papitas**, named in memory of the founder's late dog, under the founder's umbrella corporation **BINA (Naughty Brains Innovations)**. The project is **not yet a registered nonprofit**; fiscal sponsorship is prospective, not completed or approved.

**Before publishing monetary claims or collecting designated charitable funds:**
- Define and publish an unambiguous **15% calculation basis** (gross customer payments, net receipts after app-store commissions/taxes/refunds, or profits) and payout frequency. Do not call it a guaranteed donation of 15% of proceeds until the basis is fixed, recipient arrangements are established and implementation is operational.
- Verify applicable Apple/Google billing rules, platform charitable-fundraising policies, nonprofit/fiscal-sponsorship status, permitted payment flows, donation-related state/country rules, marketing and tax obligations with qualified advisers as needed.
- Obtain a signed fiscal-sponsor or implementing-partner agreement before implying Papitas has tax-exempt status, that a donation is tax-deductible or that funds already go to a nonprofit.
- Track revenue and social-impact allocations separately in auditable accounting; publish plain-language transparency reporting about recipients, dates, amounts and results as the program launches.
- Explain the social-impact mission respectfully and specifically; do not use misleading charity badges or claim impact not yet delivered.

**Open decisions:** Paid plan structure and trial versus freemium; what remains free forever; cross-platform subscription entitlements; exact 15% basis and timing; confirmed Papitas/fiscal-sponsor legal arrangement; which Guatemala programs administer funds; and how to display the mission without confusing purchases with charitable donations.

### Explicit non-goals for this proposal

- No automatic scraping of consumer ChatGPT conversations or dependence on undocumented private endpoints.
- No claim of general access to every conversation, every LLM, or every client.
- No new production feature shipped by this spec-only change.
- No alteration to current keyboard interaction, note storage format, free note export, or existing premium attachment rules.
