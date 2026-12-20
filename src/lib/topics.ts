/**
 * Topics mode (#345; spec: Topics mode), as pure functions.
 *
 * Topic pages are written by the worker in notedude_mcp (`docs/specs/004-topics-worker.md`
 * there). Everything here reads those documents defensively: a field of the wrong type is
 * dropped or defaulted, never thrown on, because a bad document must not take the app down.
 *
 * No imports beyond `noteList.ts`: `npm run test:unit` runs before `npm ci` in CI.
 */

import { noteMatchesQuery } from "./noteList.ts";

export type TopicLineKind = "text" | "bullet" | "todo" | "quote";
export interface TopicLine { readonly text: string; readonly kind: TopicLineKind; readonly sources: readonly string[] }
export interface TopicSection { readonly heading: string; readonly lines: readonly TopicLine[] }
export interface TopicPage { readonly summary: readonly TopicLine[]; readonly sections: readonly TopicSection[] }

/** Where one passage sits in its note, as of the topic's last rebuild. */
export interface PassageRef { readonly id: string; readonly noteId: string; readonly start: number; readonly end: number }

export type TopicStatus = "forming" | "active" | "dismissed" | "merged";

export interface Topic {
  readonly id: string;
  readonly title: string;
  readonly status: TopicStatus;
  readonly page: TopicPage | null;
  readonly passageRefs: readonly PassageRef[];
  readonly sourceNoteIds: readonly string[];
  readonly stale: boolean;
  readonly compiledAt: number | null;
  readonly activatedAt: number | null;
  readonly updatedAt: number;
}

export interface TopicsState {
  readonly buildStatus: "idle" | "building" | "failed" | "paused";
  readonly lastBuiltAt: number | null;
}

type Data = Record<string, unknown>;

const isObject = (v: unknown): v is Data => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

const LINE_KINDS: ReadonlySet<string> = new Set(["text", "bullet", "todo", "quote"]);
const STATUSES: ReadonlySet<string> = new Set(["forming", "active", "dismissed", "merged"]);
const BUILD_STATUSES: ReadonlySet<string> = new Set(["idle", "building", "failed", "paused"]);

function parseLine(v: unknown): TopicLine | null {
  if (!isObject(v) || typeof v.text !== "string") return null;
  const kind = typeof v.kind === "string" && LINE_KINDS.has(v.kind) ? (v.kind as TopicLineKind) : "text";
  return { text: v.text, kind, sources: strings(v.sources) };
}

function parseLines(v: unknown): TopicLine[] {
  if (!Array.isArray(v)) return [];
  return v.map(parseLine).filter((l): l is TopicLine => l !== null);
}

function parsePage(v: unknown): TopicPage | null {
  if (!isObject(v)) return null;
  const sections = Array.isArray(v.sections)
    ? v.sections.filter(isObject).map((s) => ({ heading: typeof s.heading === "string" ? s.heading : "", lines: parseLines(s.lines) }))
    : [];
  return { summary: parseLines(v.summary), sections };
}

function parseRefs(v: unknown): PassageRef[] {
  if (!Array.isArray(v)) return [];
  const out: PassageRef[] = [];
  for (const r of v) {
    if (!isObject(r) || typeof r.id !== "string" || typeof r.noteId !== "string") continue;
    out.push({ id: r.id, noteId: r.noteId, start: num(r.start) ?? 0, end: num(r.end) ?? 0 });
  }
  return out;
}

/** A topic document as the worker writes it, or null when it is not a document at all. */
export function parseTopic(id: string, data: unknown): Topic | null {
  if (!isObject(data)) return null;
  return {
    id,
    title: typeof data.title === "string" && data.title.trim() ? data.title : "Untitled topic",
    status: typeof data.status === "string" && STATUSES.has(data.status) ? (data.status as TopicStatus) : "forming",
    page: parsePage(data.page),
    passageRefs: parseRefs(data.passageRefs),
    sourceNoteIds: strings(data.sourceNoteIds),
    stale: data.stale === true,
    compiledAt: num(data.compiledAt),
    activatedAt: num(data.activatedAt),
    updatedAt: num(data.updatedAt) ?? 0,
  };
}

export function parseTopicsState(data: unknown): TopicsState {
  if (!isObject(data)) return { buildStatus: "idle", lastBuiltAt: null };
  const status = typeof data.buildStatus === "string" && BUILD_STATUSES.has(data.buildStatus)
    ? (data.buildStatus as TopicsState["buildStatus"])
    : "idle";
  return { buildStatus: status, lastBuiltAt: num(data.lastBuiltAt) };
}

/** `topicsMeta/settings`: on only when `enabled` is exactly `true`. */
export function parseTopicsEnabled(data: unknown): boolean {
  return isObject(data) && data.enabled === true;
}

const shown = (t: Topic) => t.status === "active";

/** Active topics, most recently updated first; ties by title, then id, so the order is total. */
export function topicOrder(topics: readonly Topic[]): string[] {
  return topics
    .filter(shown)
    .sort((a, b) => b.updatedAt - a.updatedAt || a.title.localeCompare(b.title) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((t) => t.id);
}

/**
 * The list order while the Topics list is showing: rows never move under the user. Topics
 * that are still shown keep their places, ones that went away drop out, and newcomers join
 * the end in `topicOrder`. `previous` null starts a fresh order (the list was just opened).
 */
export function frozenTopicOrder(previous: readonly string[] | null, topics: readonly Topic[]): string[] {
  const current = topicOrder(topics);
  if (!previous) return current;
  const live = new Set(current);
  const kept = previous.filter((id) => live.has(id));
  const known = new Set(kept);
  return [...kept, ...current.filter((id) => !known.has(id))];
}

/** Shown topics with a source note waiting in the worker's queue. */
export function updatingTopicIds(topics: readonly Topic[], queuedNoteIds: Iterable<string>): Set<string> {
  const queued = new Set(queuedNoteIds);
  const out = new Set<string>();
  if (queued.size === 0) return out;
  for (const t of topics) if (shown(t) && t.sourceNoteIds.some((n) => queued.has(n))) out.add(t.id);
  return out;
}

/** The mode-line hint while notes are queued: "updating N topics", or "updating topics" for notes in no topic yet. */
export function topicsModeLine(topics: readonly Topic[], queuedNoteIds: Iterable<string>): string {
  const queued = [...queuedNoteIds];
  if (queued.length === 0) return "";
  const n = updatingTopicIds(topics, queued).size;
  if (n === 0) return "updating topics";
  return `updating ${n} topic${n === 1 ? "" : "s"}`;
}

export function isOutOfDate(topic: Topic, state: TopicsState): boolean {
  return topic.stale || state.buildStatus === "failed" || state.buildStatus === "paused";
}

/** Became active after the user last left the Topics list. With no earlier visit nothing is new. */
export function isNewTopic(topic: Topic, lastSeen: number | null): boolean {
  return lastSeen !== null && topic.activatedAt !== null && topic.activatedAt > lastSeen;
}

/** The row's second line: the first summary line, else the first line of the page. Markup is left for the row to strip. */
export function summaryLine(topic: Topic): string {
  const page = topic.page;
  if (!page) return "";
  const first = page.summary[0] ?? page.sections.find((s) => s.lines.length > 0)?.lines[0];
  return first?.text ?? "";
}

/** Distinct source notes. */
export function sourceCount(topic: Topic): number {
  const ids = new Set(topic.sourceNoteIds);
  if (ids.size === 0) for (const r of topic.passageRefs) ids.add(r.noteId);
  return ids.size;
}

/** Every line of a page in reading order: the summary, then each section's lines. */
export function pageLines(page: TopicPage | null): TopicLine[] {
  if (!page) return [];
  return [...page.summary, ...page.sections.flatMap((s) => s.lines)];
}

/** One chip on a topic page: the `chip`-th source of line `line` (lines counted as in `pageLines`). */
export interface SourceStop {
  readonly line: number;
  readonly chip: number;
  readonly passageId: string;
  readonly noteId: string;
  readonly start: number;
  readonly end: number;
}

/**
 * The cursor's stops, in reading order, one per chip. A source with no passage reference, or
 * whose note no longer exists, has no chip and no stop.
 */
export function sourceStops(topic: Topic, noteExists: (noteId: string) => boolean): SourceStop[] {
  const refs = new Map(topic.passageRefs.map((r) => [r.id, r]));
  const out: SourceStop[] = [];
  pageLines(topic.page).forEach((l, line) => {
    let chip = 0;
    for (const id of l.sources) {
      const ref = refs.get(id);
      if (!ref || !noteExists(ref.noteId)) continue;
      out.push({ line, chip: chip++, passageId: id, noteId: ref.noteId, start: ref.start, end: ref.end });
    }
  });
  return out;
}

/** What the worker stores to find a passage again: its first and last characters (32 each). */
export interface PassageAnchor { readonly head: string; readonly tail: string }

function occurrences(content: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  for (let i = content.indexOf(needle); i !== -1; i = content.indexOf(needle, i + 1)) out.push(i);
  return out;
}

/**
 * Finds a passage in the note's current text: first at its stored offsets, then by its head
 * nearest the old position with its tail close after. Null when it cannot be found, which
 * means the note changed since the last rebuild. A lighter cousin of `resolveAnchor` in
 * notedude-core, enough to point at the right lines.
 */
export function locatePassage(
  content: string,
  ref: { readonly start: number; readonly end: number },
  anchor: PassageAnchor | null,
): { start: number; end: number } | null {
  if (!anchor || !anchor.head || !anchor.tail) return null;
  const length = Math.max(0, ref.end - ref.start);
  if (
    ref.end <= content.length &&
    content.startsWith(anchor.head, ref.start) &&
    content.slice(Math.max(ref.start, ref.end - anchor.tail.length), ref.end) === anchor.tail
  ) {
    return { start: ref.start, end: ref.end };
  }
  const heads = occurrences(content, anchor.head).sort((a, b) => Math.abs(a - ref.start) - Math.abs(b - ref.start));
  const maxSpan = 2 * length + 64;
  for (const h of heads) {
    const t = content.indexOf(anchor.tail, Math.max(h, h + anchor.head.length - anchor.tail.length));
    if (t === -1) continue;
    const end = t + anchor.tail.length;
    if (end - h <= maxSpan) return { start: h, end };
  }
  return null;
}

/**
 * Search in Topics mode: the note rule (every word, whole tags) over the topic's title, page
 * text and the current text of its source passages. `matchedNoteIds` are the notes whose
 * passages alone match the whole query, in the order the topic lists its sources.
 */
export function topicMatch(
  topic: Topic,
  query: string,
  noteContent: (noteId: string) => string | undefined,
): { matches: boolean; matchedNoteIds: string[] } {
  if (!query.trim()) return { matches: true, matchedNoteIds: [] };
  const perNote = new Map<string, string[]>();
  for (const r of topic.passageRefs) {
    const content = noteContent(r.noteId);
    if (content === undefined) continue;
    const text = content.slice(r.start, r.end);
    const list = perNote.get(r.noteId) ?? [];
    list.push(text);
    perNote.set(r.noteId, list);
  }
  const pageText = [
    topic.title,
    ...(topic.page?.sections.map((s) => s.heading) ?? []),
    ...pageLines(topic.page).map((l) => l.text),
  ].join("\n");
  const passageText = [...perNote.values()].flat().join("\n");
  const matches = noteMatchesQuery(`${pageText}\n${passageText}`, query);
  if (!matches) return { matches: false, matchedNoteIds: [] };
  const matchedNoteIds = [...perNote.entries()]
    .filter(([, texts]) => noteMatchesQuery(texts.join("\n"), query))
    .map(([id]) => id);
  return { matches, matchedNoteIds };
}
