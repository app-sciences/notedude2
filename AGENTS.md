# Agent instructions for notedude2

This file is the one set of instructions for every coding agent working in this repository
(Claude Code reads it through `CLAUDE.md`; Codex and others read it directly). Put shared rules
here. Keep Claude-only notes in `CLAUDE.md` and setup details in `README.md`.

## What this is

notedude is a keyboard-driven note-taking web app: a Next.js App Router **static export**
(`output: "export"`) served by Firebase Hosting, with Firebase Auth (Google sign-in),
Firestore and Storage. There is no server runtime and no API routes: the browser talks to
Firestore and Storage directly, and `firestore.rules` and `storage.rules` decide every read
and write.

- Stack: Next.js (App Router) with TypeScript, Tailwind CSS, Playwright for E2E testing.
- `src/app/`: routes (`page.tsx`, `share/`, `test/`). `src/components/`: the app UI.
- `src/lib/`: app logic, with Node unit tests beside it (`*.test.ts`).
- `packages/ui/`: the `@notedude/ui` design system, an npm workspace. `npm run dev` and
  `npm run build` build it first.
- `e2e/`: the Playwright suite. `playwright.config.ts` picks the server and port per mode.
- `mcp/`: the owner's local MCP server and Google Keep sync (`mcp/keep/`). It uses the
  Firebase Admin SDK and bypasses the security rules. It is not the hosted MCP service, which
  lives in the notedude_mcp repository.
- `docs/`: ops, QA and security notes. `ops/monitoring/`: uptime and alerting setup.
  `scripts/`: release and sign-in checks used by CI.

## Spec first

`spec.md` is the behavior contract. Consult it when changing documented app behavior,
including keyboard shortcuts.

- Write tests before implementation (spec-driven development). The history shows the order:
  a `Spec: …` commit, then `Tests: …` (failing tests), then the change, each naming its issue.
- The last section, "Product Direction … (Proposal, November 2026)", is a proposal, not an
  implemented contract. `free-form-spec.md` is the original idea and `todude.md` is about a
  separate product; neither is this app's contract.

## Git workflow

- Always use feature branches for new features and bug fixes.
- Create a corresponding GitHub issue before starting work.
- Reference the issue in commits and PRs, as `(#123)` at the end of the subject.
- All tests must pass before merging.

## Development and validation

Follow `README.md` for local setup and Firebase emulator instructions.

```bash
npm install
npm run dev                            # localhost:3000
NEXT_PUBLIC_SKIP_AUTH=true npm run dev # local seed notes, no Google sign-in
npm run dev:emulator                   # against the local Firebase emulators
npm run test:unit                      # dependency-free Node.js unit suite
npm test                               # standard Playwright suite (npx playwright test)
FIREBASE_ROUNDTRIP=true npm test       # emulator-backed round-trip suite
```

- The standard suite uses local seed data and needs no Firebase account or emulator.
- Set `HEADED=1` to watch a Playwright test.
- For changes that affect Firestore reads, writes or sync, also run the round-trip suite. The
  emulator requires Java (CI uses Java 25 and `firebase-tools@16`).
- There is no lint or typecheck script.
- CI (`.github/workflows/firebase-hosting.yml`) runs the standard suite against the production
  static export on every pull request, plus the round-trip, analytics-on, sentry-on and
  macOS/Windows jobs. The round-trip and cross-platform jobs don't gate the DEV deploy yet.

## Deploys and environments

- A merge to `main` deploys to DEV (`client-david-website-agent`). Each pull request gets a
  preview channel on DEV.
- Production (`notedude-mcp`) changes only through the **Release to production** workflow
  (`.github/workflows/release.yml`), which its owner runs and approves. Don't run
  `npm run deploy` or `npm run deploy:dev`, and don't start a release.
- This repository owns each project's Firestore and Storage rules; the MCP service ships none.
  When an MCP change needs new rules, the web app is released first.
- The build refuses a DEV build that names the production project, and the reverse
  (`src/lib/firebaseConfig.ts`). Don't work around that check.
- New sign-in hosts need their OAuth redirect URIs set up before a build that uses them ships
  (README, "Sign-in"; #260, #364).

## Shared with other repositories

- The task lists table in `src/lib/taskLists.ts` has copies in notedude-core and notedude_mcp.
  Change all three together.

## Maintaining this file

As development proceeds, update this file when you confirm a lasting convention, a validation
step or a setup requirement that future agent sessions need. Keep it short: link to
`README.md` and `spec.md` rather than copying them.
