import { tagSpellings } from "./taskLists.ts";

export interface Note {
  id: string;
  content: string;
  pinned: boolean;
  tagPinned: boolean;
  createdAt: number;
  updatedAt: number;
  isNew?: boolean; // true until the user edits content for the first time
}

// Tags a new note inherits from the active filter. #archived is excluded — inheriting it
// would archive the note before a single character is typed.
const NON_INHERITABLE_TAGS = new Set(["#archived"]);
export function inheritedTags(query: string): string[] {
  const tags = (query.match(/#[\w-]+/g) ?? []).map((t) => t.toLowerCase());
  return Array.from(new Set(tags)).filter((t) => !NON_INHERITABLE_TAGS.has(t));
}

export function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort((a, b) => {
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    // Within same pin status, most recently modified first (#252)
    return b.updatedAt - a.updatedAt || b.createdAt - a.createdAt;
  });
}

// Callers pass active (non-archived) notes only: a tag whose last remaining note has been
// archived is no longer in use and must stop being suggested. See #90.
export function extractTags(notes: Note[]): { tag: string; lastUsed: number }[] {
  const tagMap = new Map<string, number>();
  for (const note of notes) {
    const matches = note.content.match(/#[\w-]+/g);
    if (matches) {
      for (const raw of matches) {
        const tag = raw.toLowerCase();
        const existing = tagMap.get(tag) ?? 0;
        if (note.updatedAt > existing) tagMap.set(tag, note.updatedAt);
      }
    }
  }
  return Array.from(tagMap.entries())
    .map(([tag, lastUsed]) => ({ tag, lastUsed }))
    .sort((a, b) => b.lastUsed - a.lastUsed || a.tag.localeCompare(b.tag));
}

// Returns the '#word' token immediately before the cursor, or null if none.
export function getHashTokenBeforeCursor(text: string, cursorPos: number): string | null {
  const before = text.slice(0, cursorPos);
  const match = before.match(/#[\w-]*$/);
  return match ? match[0] : null;
}

/**
 * The `updatedAt` to keep when a snapshot's copy of a note arrives (#122). Firestore's
 * `serverTimestamps: "estimate"` has whole-second precision, so while a write is pending the
 * estimate can read earlier than the local clock that made the write, and the note would sort
 * below one acked a moment before it. A pending copy therefore never moves the note backwards;
 * an acked copy carries the server's timestamp, which is the truth.
 */
export function pendingSafeUpdatedAt(
  localUpdatedAt: number | undefined,
  remote: { updatedAt: number; pendingWrite?: boolean },
): number {
  if (!remote.pendingWrite || localUpdatedAt === undefined) return remote.updatedAt;
  return Math.max(localUpdatedAt, remote.updatedAt);
}

/**
 * Whether a note matches a search / filter query: every word must appear, and a `#tag` word
 * must appear as a whole tag. A task list's tag also finds the list's old tags (#307). An
 * empty query matches everything.
 */
export function noteMatchesQuery(content: string, query: string): boolean {
  if (!query.trim()) return true;
  const lower = content.toLowerCase();
  return query.trim().split(/\s+/).every((part) => {
    if (part.startsWith("#")) {
      return tagSpellings(part).some((tag) => {
        const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`${escaped}(?=[\\s,.]|$)`, "i").test(content);
      });
    }
    return lower.includes(part.toLowerCase());
  });
}
