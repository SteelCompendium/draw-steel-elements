// SC-343 (spec SC-340 §8 "Durable miss", §13 Q2 — Scott: "Show the obsidian notice.").
//
// A pending write is DROPPED when its block changed or vanished on disk first (sync, a hand
// edit, or undo landing inside the ~400 ms persist debounce, or a stale leaked embed copy
// writing an old model). A dropped write is lost user data, so it is never silent: an
// Obsidian Notice (at most one per note per 5 s, so a burst of misses is one message) plus
// a console.warn on every drop for diagnosis.
//
// SC-455 adds the second reason a write is lost: the block is somewhere DSE cannot address (a fence
// indented inside a list item, say) — `notifyUnsavableWrite`. Same rate limit (separate clock, so one
// reason never hides the other), same rule: a write that cannot land is never silent.
//
// GH #210 adds the third: the note's file could not be written (read-only, locked, a full disk) — `notifyFailedWrite`.
import { Notice } from 'obsidian';

export const DROPPED_WRITE_NOTICE_INTERVAL_MS = 5000;

/** Approved text, verbatim (spec §8). `noteName` is the note's basename, no extension. */
export function droppedWriteMessage(noteName: string): string {
	return `Draw Steel Elements: a change to a block in ${noteName} was not saved — the block changed on disk first.`;
}

/** SC-455 text (plain words, the note's name). The list hint only when the block sits in a list shape. */
export function unsavableWriteMessage(noteName: string, listShape = false): string {
	return `Draw Steel Elements: a change to a block in ${noteName} was not saved — the plugin can't tell where this block sits in the note${listShape ? " (blocks inside lists can't be edited yet)" : ''}.`;
}

/** GH #210 text: Obsidian could not write the note's file. */
export function failedWriteMessage(noteName: string): string {
	return `Draw Steel Elements: a change to a block in ${noteName} was not saved — the note's file couldn't be written. It may be read-only, locked or deleted, or the disk may be full.`;
}

/** sourcePath -> time (ms) the last Notice for that note was shown. */
const lastShownAt = new Map<string, number>();
const lastUnsavableAt = new Map<string, number>();
const lastFailedAt = new Map<string, number>();

/**
 * Report one dropped write. Always warns; shows the Notice unless one was shown for the same
 * note less than DROPPED_WRITE_NOTICE_INTERVAL_MS ago. Returns whether a Notice was shown.
 *
 * SC-556 `force`: a user's own Save (the block edit form) is never rate limited. The limit exists to fold a burst of card
 * writes into one message; a form Save that writes nothing and says nothing (a second Save within 5 s, or one right after a
 * card write on the note was dropped) would leave the user with an open form and no explanation. A forced Notice also
 * restarts the note's clock, so the card writes right behind it do not repeat the message.
 */
export function notifyDroppedWrite(sourcePath: string, noteName: string, now: number = Date.now(), force = false): boolean {
	console.warn(
		`Draw Steel Elements: dropped a write to ${sourcePath} — the block was not found by its last known body.`,
	);
	const previous = lastShownAt.get(sourcePath);
	if (!force && previous !== undefined && now - previous < DROPPED_WRITE_NOTICE_INTERVAL_MS) return false;
	lastShownAt.set(sourcePath, now);
	new Notice(droppedWriteMessage(noteName));
	return true;
}

/**
 * SC-455: report one write that could not be placed at all (the block's position cannot be worked
 * out, or its shape is not supported). Always warns; shows the Notice unless one was shown for the same
 * note less than DROPPED_WRITE_NOTICE_INTERVAL_MS ago (`force`: SC-556, as for `notifyDroppedWrite`). Returns whether a Notice was shown.
 */
export function notifyUnsavableWrite(
	sourcePath: string,
	noteName: string,
	listShape = false,
	now: number = Date.now(),
	force = false,
): boolean {
	console.warn(`Draw Steel Elements: could not save a write to ${sourcePath} — the block's location is not one the plugin can edit.`);
	const previous = lastUnsavableAt.get(sourcePath);
	if (!force && previous !== undefined && now - previous < DROPPED_WRITE_NOTICE_INTERVAL_MS) return false;
	lastUnsavableAt.set(sourcePath, now);
	new Notice(unsavableWriteMessage(noteName, listShape));
	return true;
}

/**
 * GH #210: report one write the disk failed, with the error for diagnosis. Always logs; shows the Notice unless one was shown for the
 * same note less than DROPPED_WRITE_NOTICE_INTERVAL_MS ago (`force`: SC-556, as for `notifyDroppedWrite`). Returns whether a Notice was shown.
 */
export function notifyFailedWrite(sourcePath: string, noteName: string, error: unknown, now: number = Date.now(), force = false): boolean {
	console.error(`Draw Steel Elements: could not write ${sourcePath}`, error);
	const previous = lastFailedAt.get(sourcePath);
	if (!force && previous !== undefined && now - previous < DROPPED_WRITE_NOTICE_INTERVAL_MS) return false;
	lastFailedAt.set(sourcePath, now);
	new Notice(failedWriteMessage(noteName));
	return true;
}

/** Test-only: forget every note's last-shown time. */
export function resetDroppedWriteNotices(): void {
	lastShownAt.clear();
	lastUnsavableAt.clear();
	lastFailedAt.clear();
}
