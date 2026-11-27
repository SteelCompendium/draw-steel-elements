// SC-693 — where a list pick writes. Obsidian refreshes an open EditorSuggest's context (the token's start, end and query) 50-70 ms AFTER an edit,
// not with it (measured in 1.14.4), so an Enter that follows an edit closely (the last typed letter, a sync, a second pane, another plugin) picks with
// the context the list was drawn for, not with the note as it is. Writing at that old range left a stray letter, wrote the wrong block, deleted 7
// characters of the user's text, or threw `RangeError: Invalid change range` before the list was closed. A pick now asks the note: the caller re-runs
// its own trigger at the editor's cursor (what Obsidian will do once its refresh comes) and hands the result here; this decides what to write and
// where. A pick writes over the token as it is in the note at the moment of the pick, or writes nothing.
import type { Editor, EditorPosition, EditorSuggestTriggerInfo } from 'obsidian';

/** What the list was drawn for: the token's range and its query. */
export interface StoredToken {
	start: EditorPosition;
	end: EditorPosition;
	query: string;
}

/** A write: `item` goes over [start, end). `stale`: the list's context was out of date (the token had changed since the list was drawn). */
export interface PickWrite<T> {
	item: T;
	start: EditorPosition;
	end: EditorPosition;
	stale: boolean;
}

const samePos = (a: EditorPosition, b: EditorPosition): boolean => a.line === b.line && a.ch === b.ch;

/**
 * Decide what a pick writes.
 * - `stored`: the context the list holds (what it was drawn for).
 * - `fresh`: the suggester's own trigger run at the editor's cursor NOW (null: the cursor is not on a token any more).
 * - `picked`: the row the list passed to the pick (the highlighted one, or the one clicked).
 * - `freshItems`: the rows the list would show for `fresh.query`, in the order it shows them.
 * - `same`: whether two rows are one row (identity when omitted).
 *
 * Policy (SC-693 O1, provisional until Scott chooses between this and "close and write nothing when the token changed"; that choice is the
 * `if (changed)` block below and nothing else):
 * - the token is unchanged: write `picked` over the stored range, as before;
 * - the token changed and `picked` is still one of the rows for the new query: write `picked` over the NEW range;
 * - the token changed and `picked` is not: write the first row for the new query over the new range;
 * - no token at the cursor, or no row matches the new query: write nothing.
 * The range written is always the fresh one, taken from the note as it is now, so it can never lie outside the note or over the user's other text.
 */
export function decideStalePick<T>(
	stored: StoredToken,
	fresh: EditorSuggestTriggerInfo | null,
	picked: T,
	freshItems: readonly T[],
	same: (a: T, b: T) => boolean = Object.is,
): PickWrite<T> | null {
	if (!fresh) return null;
	const changed = !samePos(stored.start, fresh.start) || !samePos(stored.end, fresh.end) || stored.query !== fresh.query;
	if (!changed) return { item: picked, start: fresh.start, end: fresh.end, stale: false };
	// The policy switch: for "close and write nothing when the token changed" replace this block with `return null`.
	const item = freshItems.some((x) => same(x, picked)) ? picked : freshItems[0];
	return item === undefined ? null : { item, start: fresh.start, end: fresh.end, stale: true };
}

// The other half of the same window. The keystroke typed just before a fast Enter also leaves a trigger run pending in Obsidian (it fires about 50-60 ms
// after the keystroke, measured). By then the pick has closed the list and moved the cursor, so that run lands on the NEW cursor: for a `/ds` pick the
// first body line of the new block, where the key list's empty-prefix trigger matches, and for a key pick the end of the written key, where the key
// itself is a one-row prefix match. The list then opens over the block / the key and the next Enter accepts it instead of adding a line.
// Two cases are told apart, both only for a pick whose context was stale (that is the pick with an edit right behind it, so a trigger run pending; a
// settled pick has none, and its onTrigger stays as SC-679 pinned it: it answers as for the same text and cursor without a pick):
// - 'exact': the note and the cursor are exactly as the pick left them. Typing changes the note, so this cannot be caused by typing.
// - 'early': the note changed since (a second Enter of the burst got in first), but the pick was less than EARLY_MS ago. Typing a letter makes a
//   non-empty prefix, so only a trigger with an EMPTY query is the leftover there; the caller checks that, as it knows the query.
const lastPick = new WeakMap<Editor, { cursor: EditorPosition; text: string; at: number; changed: boolean }>();

/** How long after a stale pick an empty-query trigger on a changed note still counts as the pick's leftover (the pending trigger fires after about 60 ms). */
export const EARLY_MS = 150;

export type Leftover = 'exact' | 'early' | null;

/** Call right after a pick wrote: remembers the note and the cursor as the pick left them, and when. */
export function markPicked(editor: Editor): void {
	lastPick.set(editor, { cursor: editor.getCursor(), text: editor.getValue(), at: performance.now(), changed: false });
}

/**
 * What a trigger run on `editor` at `cursor` is, relative to the last stale pick there. `'exact'`: the note and cursor are as the pick left them (typing
 * the note back to the same text does not revive it). `'early'`: not, but within EARLY_MS of the pick. `null`: no mark, or it has run out (and is dropped).
 */
export function pickLeftover(editor: Editor, cursor: EditorPosition): Leftover {
	const mark = lastPick.get(editor);
	if (!mark) return null;
	if (!mark.changed && samePos(mark.cursor, cursor) && mark.text === editor.getValue()) return 'exact';
	mark.changed = true;
	if (performance.now() - mark.at < EARLY_MS) return 'early';
	lastPick.delete(editor);
	return null;
}
