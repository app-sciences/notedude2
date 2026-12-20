/**
 * Note navigation history for ⌘[ / ⌘] (back / forward), as pure functions.
 *
 * It behaves like a browser's history, with notes in place of pages:
 *
 * - Every note that becomes selected, by any means (`j`/`k`, a click, a search, `c`, a task
 *   filter), is *visited*: it is appended after the current position and any forward entries
 *   are dropped. Selecting the note already at the current position records nothing.
 * - `back` / `forward` move the position one entry and open that note for editing, from any
 *   mode. Arriving at a note by moving through history is not a visit, so it never truncates.
 * - An entry whose note no longer exists (deleted, discarded) is skipped over, so a removed
 *   note can never make ⌘[ or ⌘] stop working. When nothing exists in that direction the
 *   history is left unchanged.
 * - History is capped at `NAV_HISTORY_LIMIT` entries; the oldest fall off first.
 */

export interface NavHistory {
  readonly entries: readonly string[];
  /** Position of the current entry; -1 only while empty. */
  readonly index: number;
}

export const NAV_HISTORY_LIMIT = 200;

export const emptyHistory: NavHistory = { entries: [], index: -1 };

/** Record that `id` became the selected note. */
export function visit(h: NavHistory, id: string): NavHistory {
  if (!id) return h;
  if (h.entries[h.index] === id) return h;
  const entries = [...h.entries.slice(0, h.index + 1), id];
  const drop = Math.max(0, entries.length - NAV_HISTORY_LIMIT);
  const kept = drop ? entries.slice(drop) : entries;
  return { entries: kept, index: kept.length - 1 };
}

/**
 * Move one step back (-1) or forward (1), skipping entries whose note no longer exists.
 * Returns the new history and the note to open, or `null` (history unchanged) when there is
 * nowhere to go.
 */
export function step(
  h: NavHistory,
  dir: -1 | 1,
  exists: (id: string) => boolean,
): { history: NavHistory; target: string } | null {
  for (let i = h.index + dir; i >= 0 && i < h.entries.length; i += dir) {
    if (h.entries[i] !== h.entries[h.index] && exists(h.entries[i])) {
      return { history: { entries: h.entries, index: i }, target: h.entries[i] };
    }
  }
  return null;
}

export function canStep(h: NavHistory, dir: -1 | 1, exists: (id: string) => boolean): boolean {
  return step(h, dir, exists) !== null;
}
