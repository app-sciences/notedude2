# notedude

A keyboard-driven note-taking app. Built with Next.js, Firebase, and Playwright.

## What it's for

Consulting work splits naturally into clients, and clients into projects. Each client-project
has a handful of facts you reach for constantly — the git repository, environment URLs, where
the credentials live, who to ask — and then a long tail of ordinary notes: meeting records,
decisions, scratch work.

The awkward part is that the constant facts and the long tail belong together. Keep them in
separate apps and you maintain two systems; keep them in one flat list and the reference note
sinks under everything written since.

notedude's answer is **tag-pinning**. Tag a note with the context it belongs to, filter to
that context, and `Shift+P` pins the note to the top of *that filter only*:

```
#client_bob_proj1  Repo: github.com/acme/bob-proj1
                   Staging: staging.bob.example.com
                   Prod: bob.example.com · creds in 1Password "Bob / proj1"
                   PM: Dana (dana@…), standup Tue 09:00
```

Press `/`, type `#client_bob_proj1`, and that note is first — every time, including the thirty
seconds before a call starts. Everything else tagged the same way sits underneath in the usual
most-recent-first order.

Because the pin is scoped to the note's **first tag**, it only applies in its own context. The
same note sorts like any other when you filter by `#meeting`, or when you are browsing with no
filter at all — so one pinned reference note per client-project never crowds another view. Plain
`p` is the separate, unscoped pin for notes that should sit on top of the whole list.

## Stack

- **Next.js** (App Router, static export)
- **Firebase** — Auth (Google sign-in) + Firestore (note storage)
- **Tailwind CSS**
- **Playwright** — E2E tests

## Development

```bash
npm install
npm run dev          # start dev server at localhost:3000
```

To skip Google auth and use local seed notes:

```bash
NEXT_PUBLIC_SKIP_AUTH=true npm run dev
```

## Testing

Run the unit suite with `npm run test:unit`. Browser tests run headless by default. Use `HEADED=1 npm test` to watch them.

### Standard suite (no Firebase required)

```bash
npx playwright test
```

Runs against the local dev server using in-memory seed data. No Firebase account or emulator needed.

### Firebase roundtrip suite

Tests actual Firestore reads/writes against a local Firebase emulator. Requires Java (for the Firestore emulator).

```bash
# Install Java if needed
brew install --cask temurin

# Run the roundtrip suite
FIREBASE_ROUNDTRIP=true npx playwright test
```

When `FIREBASE_ROUNDTRIP=true`:
- Dev server starts on **port 3001** with `NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true`
- Firebase Auth (port 9099), Firestore (port 8080) and Storage (port 9199) emulators start automatically
- A test user is created in the emulator and signed in headlessly via `window.__testSignIn`
- Among the tests: reload persistence, cross-session sync, the Firestore rules, and
  `e2e/attachments-roundtrip.spec.ts` (#346): attachments are read through `storage.rules`, shown
  from `blob:` URLs, and refused to another account

## Deployment

CI deploys; nobody needs a key. A merge to `main` runs the tests and deploys to DEV. Each pull
request gets a 14-day preview channel on DEV, linked in a PR comment. See `spec.md` (CI,
Releases to production, Environments) and #338.

**Releasing to PROD** works like notedude_mcp's: nothing reaches users until you release.

1. Check the change on DEV.
2. Actions → **Release to production** → Run workflow, on `main` (or `gh workflow run release.yml`).
   It releases the head of `main`, and only if DEV deployed that exact commit successfully.
3. Approve the waiting `production` deploy. When it is live, the release is tagged
   `vYYYY.MM.DD` (`.2`, `.3`, … for more that day), with a GitHub Release listing its changes.

To roll back, run the same workflow with `redeploy` set to an earlier tag, such as
`gh workflow run release.yml -f redeploy=v2026.12.20`. When an MCP change needs new Firestore or
Storage rules, release the web app first: it owns the rules.

| Environment | Firebase project | Web app | MCP service |
|---|---|---|---|
| DEV | `client-david-website-agent` | its own Hosting site, `https://<site>.web.app` | the default site, `https://client-david-website-agent.web.app` |
| PROD | `notedude-mcp` | its own Hosting site, served as `https://app.notedude.app` | the default site, served as `https://mcp.notedude.app` |

Each project has its own Auth, Firestore and Storage, shared by the web app and the
[MCP service](https://github.com/app-sciences/notedude_mcp) in that project. The web app owns
the Firestore and Storage rules; the MCP service ships none. The old `notedude2` project is no
longer deployed to.

By hand, signed in to the Firebase CLI as an owner (map the `app` target to the web app's site
once per checkout: `firebase target:apply hosting app <site> -P dev`):

```bash
npm run deploy:dev       # build for DEV, deploy hosting, rules and indexes to DEV
npm run deploy           # build for production, deploy hosting to PROD
```

### One-time setup

Per project, as its owner (the MCP repository's README covers its own side):

1. **Firebase:** a Web app (Project settings, Your apps), Authentication with Google sign-in,
   Firestore, Storage (needs the Blaze plan), and a second Hosting site for the web app
   (`firebase hosting:sites:create <site> --project <project>`). PROD's web app values are
   built into `src/lib/firebaseConfig.ts`. Storage rules deploy to the storage target `main`,
   which `.firebaserc` maps to each project's `<project>.firebasestorage.app`, so a new project
   needs its own entry there (#348).
2. **Keyless deploys:** in Cloud Shell, run notedude_mcp's
   `ops/setup-gcp-deploy.sh <project> <dev|production> notedude_mcp notedude2`. It creates the
   deploy-only account `github-deploy@<project>` and lets only these repositories, in that GitHub
   environment and on `main`, use it.
3. **GitHub environments** (Settings, Environments) with these variables:

   | Variable | `dev` (branch `main` only) | `preview` (any branch) | `production` (branch `main`, you as reviewer) |
   |---|---|---|---|
   | `FIREBASE_PROJECT_ID` | `client-david-website-agent` | `client-david-website-agent` | `notedude-mcp` |
   | `FIREBASE_HOSTING_SITE` | the web app's DEV site | same as `dev` | the web app's PROD site |
   | `GCP_WIF_PROVIDER` | printed by the setup script | same as `dev` | printed by the setup script |
   | `FIREBASE_APP_ID`, `FIREBASE_API_KEY`, `FIREBASE_MESSAGING_SENDER_ID` | DEV's web app config | same as `dev` | not used (built in) |
   | `FIREBASE_STORAGE_BUCKET` | optional, default `<project>.firebasestorage.app` | same as `dev` | not used |
   | `SAME_ORIGIN_AUTH_HOSTS` | DEV hosts that sign in through themselves, e.g. `notedude-dev.web.app` (#260, #364); each needs step 4 first | not used | not used (built in) |

4. **Sign-in:** add the web app's hosts (`<site>.web.app`, and `app.notedude.app` in PROD) to
   Authentication, Authorized domains. Every host the build signs in through (PROD:
   `app.notedude.app` and `notedude-app.web.app`; DEV: whatever `SAME_ORIGIN_AUTH_HOSTS` lists)
   also needs `https://<host>/__/auth/handler` as an authorized redirect URI on that project's
   "Web client (auto created by Google Service)", with its domain under Google Auth Platform,
   Branding, Authorized domains. Do this **before** a build with a new host ships, or sign-in
   on that host fails with `redirect_uri_mismatch` (#260, #364).
5. **Custom domain:** connect `app.notedude.app` to PROD's web app site (Hosting, Add custom
   domain) and update the DNS records it shows.
6. **Storage CORS:** attachments are read in the browser with `getBlob` (#346), which needs the
   bucket to allow cross-origin reads. From a checkout in Cloud Shell:

   ```bash
   gcloud storage buckets update gs://<project>.firebasestorage.app --cors-file=storage.cors.json
   gcloud storage buckets describe gs://<project>.firebasestorage.app --format="default(cors_config)"
   ```

   `storage.cors.json` allows `GET` from any origin, which keeps preview channels and localhost
   working. That opens nothing: every read carries the signed-in user's ID token and
   `storage.rules` decide it. Without this step attachments fail to open, with a CORS error in
   the console. The deploy account is not given bucket admin to do it, since that role could
   read every user's files.
7. After the first green keyless deploy, delete the `FIREBASE_SERVICE_ACCOUNT_NOTEDUDE2` and
   `FIREBASE_SERVICE_ACCOUNT_STAGING` secrets and disable those keys in the Cloud console.

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `c` | Create new note, inheriting the active filter's tags |
| `Shift+C` | Clear the filter, create a blank note |
| `e` | Edit selected note |
| `/` | Open search |
| `j` / `↓` | Next note |
| `k` / `↑` | Previous note |
| `1`–`9` | Jump to note by position |
| `p` | Toggle pin — top of the list in idle mode |
| `Shift+P` | Toggle tag-pin — top of the filter matching the note's first tag |
| `Shift+Y` | Archive selected note |
| `d` → `d` | Permanently delete selected note (archived notes only) |
| `z` / `Shift+Z` | Undo / redo the last action, text edits included |
| `Esc` | Save / exit editing or search |
| `Cmd+Enter` | Save and exit editing |
| `Esc Esc` | Clear active filter |
| `t` → `b` / `o` / `t` / `d` | Show a task list: backlog `#task`, todo `#task-todo`, today `#task-today`, done `#task-done` |
| `t` → `m` | Move selected note to a task list |
| `?` / `Cmd+/` | Keyboard shortcuts overlay |
| `Shift+D` | Open donate page |
| `d` → `m` | Toggle dark mode |

`spec.md` carries the full list, including the editor's Markdown shortcuts.
