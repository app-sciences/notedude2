/**
 * Google Tasks list name ↔ notedude tag. See #138, and taskLists.ts for the lists themselves.
 *
 * "Tasks Today" ↔ "task-today", and "Tasks Backlog" ↔ "task". A name already in tag form
 * passes through unchanged, so a user is free to name their lists either way. A list named
 * after one of the old tags ("Tasks Longterm") lands in the list that tag means now.
 */
import { TASK_LISTS, canonicalTaskTag } from "../taskLists";

/**
 * Lower-case, whitespace runs to a single dash, drop anything outside `[\w-]`, collapse
 * repeated dashes. The output must be a tag findTaskTag can match, hence the character filter.
 */
export function listNameToTag(listName: string): string {
  const slug = listName
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\w-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return canonicalTaskTag(`#${slug}`).slice(1);
}

/** Inverse, used when a tag has no list yet: "task-today" → "Tasks Today". */
export function tagToListName(tag: string): string {
  const bare = tag.replace(/^#/, "");
  const list = TASK_LISTS.find((l) => l.tag === `#${bare}`);
  return (list ? `tasks-${list.name}` : bare)
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * Whether a list is in scope for the sync. A bare "Tasks" normalizes to "tasks", which is not
 * a task tag, so it stays out — as does "Groceries".
 */
export function isSyncedListName(listName: string): boolean {
  return /^task$|^tasks?-[\w-]+$/.test(listNameToTag(listName));
}
