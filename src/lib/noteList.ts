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
