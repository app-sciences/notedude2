import { spawn, ChildProcess } from "child_process";

let emulatorProcess: ChildProcess | null = null;

async function waitForEmulators(retries = 90, delayMs = 1000) {
  for (let i = 0; i < retries; i++) {
    try {
      const responses = await Promise.all([
        fetch("http://127.0.0.1:9099/"),
        fetch("http://127.0.0.1:8080/"),
        fetch("http://127.0.0.1:9199/"),
      ]);
      if (responses.every((r) => r.ok || r.status === 404 || r.status === 501)) return;
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error(
    "Firebase emulators did not start in time.\n" +
    "The Firestore emulator requires Java. Install it with:\n" +
    "  brew install --cask temurin"
  );
}

export async function clearEmulatorData() {
  await fetch(
    "http://127.0.0.1:8080/emulator/v1/projects/notedude-mcp/databases/(default)/documents",
    { method: "DELETE" }
  );
  await fetch(
    "http://127.0.0.1:9099/emulator/v1/projects/notedude-mcp/accounts",
    { method: "DELETE" }
  );
}

export default async function globalSetup() {
  emulatorProcess = spawn(
    "firebase",
    // Storage too: attachments are read through storage.rules (#346).
    ["emulators:start", "--only", "auth,firestore,storage", "--project", "notedude-mcp"],
    { stdio: "pipe", detached: false }
  );

  await waitForEmulators();

  return async () => {
    if (emulatorProcess) {
      emulatorProcess.kill("SIGTERM");
      emulatorProcess = null;
    }
  };
}
