// visual-harness/freeze/frozen-class.mjs — which PNGs the freeze gate checks, and (#330) clearing them.
//
// The frozen class is the print PNGs `npm run freeze` byte-checks against baseline.sha256. check.mjs (the
// gate) reads FROZEN_CLASS from here and never deletes anything. shoot.mjs imports the two #330 helpers: a
// full `npm run shots` (no arguments) deletes the frozen-class PNGs an earlier run left in visual-harness/shots/
// just before its first capture, so a fixture that is no longer captured cannot leave a stale PNG whose old
// bytes still match its baseline line. Only the frozen class goes: the other files there (screen combos,
// galleries, the ground truth from `npm run obsidian-shots`) are not read by the gate. This module has no
// side effects on import.
import fs from 'node:fs';
import path from 'node:path';

export const FROZEN_CLASS = /--steel-(print|realprint)\.png$/;

/**
 * #330: true only when shoot.mjs got no command-line arguments. Any argument, even one that does not
 * narrow the sweep, makes the run partial: a narrowed run that cleared would delete PNGs it never
 * recaptures. The cost is that a run with a new non-narrowing flag keeps the old set too; CI is safe
 * from that because it runs `npm run shots` with no arguments (pinned in freezeCheck.test.ts).
 */
export function isFullShotsRun(argv) {
	return argv.length === 0;
}

/**
 * #330: in `shotsDir` (which the caller has created), delete every entry whose name matches FROZEN_CLASS
 * and that is not itself a real directory, and return the count. A symlink (including one to a directory,
 * or a dangling one) is unlinked, never followed, so a capture cannot write through a stale link. A real
 * folder with such a name is left alone (no capture writes one). Throws if `shotsDir` is missing.
 */
export function clearFrozenClass(shotsDir) {
	let removed = 0;
	for (const entry of fs.readdirSync(shotsDir, { withFileTypes: true })) {
		if (entry.isDirectory() || !FROZEN_CLASS.test(entry.name)) continue;
		fs.unlinkSync(path.join(shotsDir, entry.name));
		removed++;
	}
	return removed;
}
