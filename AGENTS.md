# Codex instructions for notedude

Read and follow [CLAUDE.md](CLAUDE.md) before starting work. It defines the shared Git workflow and test-first development rules.

## Development and validation

- Follow [README.md](README.md) for local setup and Firebase emulator instructions.
- Use `npm run test:unit` for the dependency-free Node.js unit suite and `npm test` for the standard Playwright suite. The standard suite uses local seed data and needs no Firebase account or emulator.
- Set `HEADED=1` to watch a Playwright test. CI runs the standard suite against the production static export.
- For changes that affect Firestore reads, writes, or sync, also run `FIREBASE_ROUNDTRIP=true npm test`. The emulator requires Java.
- Consult [spec.md](spec.md) when changing documented app behavior, including keyboard shortcuts.

## Maintaining this file

As development proceeds, update this file when you confirm a lasting convention, a validation step, or a setup requirement that future Codex sessions need. Keep shared workflow rules in `CLAUDE.md` and setup details in `README.md`.
