/**
 * Topics data in Firestore (#345; spec: Topics mode). The worker in notedude_mcp writes
 * everything here except `topicsMeta/settings`, which is the only document the app writes.
 * The rules (#344) let the owner read the rest and write nothing else.
 */

import { collection, doc, getDoc, onSnapshot, query, setDoc, where } from "firebase/firestore";
import { db } from "./firebase";
import {
  parseTopic, parseTopicsEnabled, parseTopicsState,
  type PassageAnchor, type Topic, type TopicsState,
} from "./topics";

/**
 * The build flag. Off in every deployed build; only the emulator suite and local builds that
 * set `NEXT_PUBLIC_TOPICS=true` have Topics. Spelled out so Next.js inlines it.
 */
export const TOPICS_BUILD = process.env.NEXT_PUBLIC_TOPICS === "true";

/** The worker's callable, in notedude_mcp's `src/topics-functions.ts`. */
const BUILD_NOW_REGION = "us-central1";
const BUILD_NOW_FUNCTION = "topicsBuildNow";

const userDoc = (uid: string, ...path: string[]) => doc(db, "users", uid, ...path);
const userCol = (uid: string, name: string) => collection(db, "users", uid, name);

export function subscribeTopicsEnabled(uid: string, onEnabled: (enabled: boolean) => void, onError: (e: Error) => void) {
  return onSnapshot(userDoc(uid, "topicsMeta", "settings"), (snap) => onEnabled(parseTopicsEnabled(snap.data())), onError);
}

/** Active topics only: forming, dismissed and merged ones are the worker's business. */
export function subscribeTopics(uid: string, onTopics: (topics: Topic[]) => void, onError: (e: Error) => void) {
  return onSnapshot(
    query(userCol(uid, "topics"), where("status", "==", "active")),
    (snap) => onTopics(snap.docs.map((d) => parseTopic(d.id, d.data())).filter((t): t is Topic => t !== null)),
    onError,
  );
}

/** Ids of notes waiting for the worker. Each queue document is named after its note. */
export function subscribeTopicsQueue(uid: string, onQueue: (noteIds: string[]) => void, onError: (e: Error) => void) {
  return onSnapshot(userCol(uid, "topicsQueue"), (snap) => onQueue(snap.docs.map((d) => d.id)), onError);
}

export function subscribeTopicsState(uid: string, onState: (state: TopicsState) => void, onError: (e: Error) => void) {
  return onSnapshot(userDoc(uid, "topicsMeta", "state"), (snap) => onState(parseTopicsState(snap.data())), onError);
}

/** Turning Topics on backfills every note; turning it off makes the worker delete all Topics data. */
export function setTopicsEnabled(uid: string, enabled: boolean): Promise<void> {
  return setDoc(userDoc(uid, "topicsMeta", "settings"), enabled ? { enabled: true, enabledAt: Date.now() } : { enabled: false });
}

/** The passage's head and tail, to find it again in a note that changed since the last rebuild. */
export async function readPassageAnchor(uid: string, passageId: string): Promise<PassageAnchor | null> {
  const snap = await getDoc(userDoc(uid, "passages", passageId));
  const anchor = snap.data()?.anchor as { head?: unknown; tail?: unknown } | undefined;
  if (!anchor || typeof anchor.head !== "string" || typeof anchor.tail !== "string") return null;
  return { head: anchor.head, tail: anchor.tail };
}

/**
 * Asks the worker to build now, as the Topics list opens with notes queued. Best effort: the
 * queued build runs anyway, so a failure (offline, worker not deployed) changes nothing the
 * user can see. `firebase/functions` loads only on first use.
 */
export async function requestTopicsBuild(): Promise<void> {
  const { getFunctions, httpsCallable, connectFunctionsEmulator } = await import("firebase/functions");
  const functions = getFunctions(db.app, BUILD_NOW_REGION);
  if (process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true" && !emulatorConnected) {
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
    emulatorConnected = true;
  }
  await httpsCallable(functions, BUILD_NOW_FUNCTION)({});
}

let emulatorConnected = false;

/** When the user last left the Topics list on this device: what "new" is measured against. */
const SEEN_KEY = (uid: string) => `notedude_topics_seen:${uid}`;

export function readTopicsSeen(uid: string): number | null {
  try {
    const raw = localStorage.getItem(SEEN_KEY(uid));
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function writeTopicsSeen(uid: string, at: number): void {
  try { localStorage.setItem(SEEN_KEY(uid), String(at)); } catch { /* private mode */ }
}
