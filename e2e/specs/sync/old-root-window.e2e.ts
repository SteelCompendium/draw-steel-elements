// GH #277: after a Sync into a NEW Destination folder, the "Old compendium folder" window (src/views/OldCompendiumFolderModal.ts, manifest
// e2e/manifest/sync-old-root-window.ts) offers to trash the previous folder's compendium files the user has not changed. Each scenario: one Sync
// into "DS Compendium" (3 files), the user edits one of them and adds a note of their own there, the Destination becomes "Compendium", and a
// second Sync writes the new copy and then opens the window. "Keep them" and every dismissal change nothing; "Move them to trash" moves the two
// untouched files to the trash (this harness's "Deleted files" option: the vault's `.trash`) and leaves the edited file and the note.
import { expect } from '@wdio/globals';
import '../../driver/dse';
import { dse } from '../../driver/dse';
import { ev } from '../../driver/page';
import {
	MANIFEST, OLD_ROOT, createNotes, dismiss, enterOn, fixtureRelease, noWindows, palette, startSyncTest, waitNotice, waitWindow, windows,
} from '../../driver/sync';
import type { SyncTest, Way } from '../../driver/sync';
import { DC } from '../../driver/syncMigration';

const RELEASE_A = { 'class/shadow.md': 'shadow A', 'rule/combat/turn.md': 'turn A', 'kit/panther.md': 'panther A' };
const EDITED = 'panther A, plus my own notes';
const MINE = 'my session notes';
const clearNotices = (): Promise<unknown> => ev(`(document.querySelectorAll('.notice').forEach((n) => n.click()), true)`);
const setDestination = (value: string): Promise<unknown> =>
	ev(`(() => { app.plugins.plugins['draw-steel-elements'].settings.compendiumDestinationDirectory = ${JSON.stringify(value)}; return true; })()`);
/** The text of a vault file, or null when there is none at that path. */
const textAt = (p: string): Promise<string | null> =>
	ev<string | null>(`(async () => { const f = app.vault.getAbstractFileByPath(${JSON.stringify(p)}); return f && 'extension' in f ? await app.vault.read(f) : null; })()`);

/** Sync into DS Compendium, edit one file and add a note there, point the Destination at "Compendium", Sync again: the window is
 *  open, and the vault tree as it stands then is the baseline (`t.rebase()`) for `t.expectChange`. */
async function reachOldRootWindow(): Promise<SyncTest> {
	const t = await startSyncTest();
	await fixtureRelease.publish('v1', RELEASE_A);
	await palette.sync();
	await waitNotice(/compendium v1 synced — 3 new/);
	await ev(`(async () => { await app.vault.modify(app.vault.getAbstractFileByPath('${DC}/kit/panther.md'), ${JSON.stringify(EDITED)}); return true; })()`);
	await createNotes({ [`${DC}/Session 1.md`]: MINE });
	await clearNotices();
	await setDestination('Compendium');
	await palette.sync();
	await waitNotice(/compendium v1 synced — 3 new, 0 updated, 0 removed\./);
	await waitWindow(OLD_ROOT);
	expect((await windows()).map((w) => w.title)).toEqual([OLD_ROOT]);
	await t.rebase();
	return t;
}

/** Everything the first Sync and the user left in DS Compendium is still there, as it was, and nothing else in the vault
 *  changed (`modified` names what a later step rewrote on purpose, such as the manifest a further Sync saves). */
async function expectOldFolderKept(t: SyncTest, modified: Record<string, string | null> = {}): Promise<void> {
	await t.expectChange({ modified });
	expect(await textAt(`${DC}/class/shadow.md`)).toBe('shadow A');
	expect(await textAt(`${DC}/rule/combat/turn.md`)).toBe('turn A');
	expect(await textAt(`${DC}/kit/panther.md`)).toBe(EDITED);
	expect(await textAt(`${DC}/Session 1.md`)).toBe(MINE);
}

/** The two untouched files went to the trash; the edited one and the user's note stayed; the new copy is in "Compendium";
 *  nothing else in the vault changed. This harness's "Deleted files" option puts them in the vault's `.trash`; the paths
 *  under it are read from the vault, not assumed. */
async function expectUntouchedTrashed(t: SyncTest): Promise<void> {
	await waitNotice(/moved 2 old compendium files from "DS Compendium" to the trash\./);
	expect(await textAt(`${DC}/class/shadow.md`)).toBeNull();
	expect(await textAt(`${DC}/rule/combat/turn.md`)).toBeNull();
	expect(await textAt(`${DC}/kit/panther.md`)).toBe(EDITED);
	expect(await textAt(`${DC}/Session 1.md`)).toBe(MINE);
	const trashed = await ev<string[]>(`(async () => { const walk = async (d) => { const l = await app.vault.adapter.list(d); return [...l.files, ...(await Promise.all(l.folders.map(walk))).flat()]; }; return (await app.vault.adapter.exists('.trash')) ? walk('.trash') : []; })()`);
	expect(trashed.filter((p) => /(shadow|turn)\.md$/.test(p))).toHaveLength(2);
	expect(await textAt('Compendium/class/shadow.md')).toBe('shadow A');
	// adapter.list gives vault paths (".trash/…")
	const to = (name: RegExp): string => {
		const found = trashed.find((p) => name.test(p));
		if (found === undefined) throw new Error(`no file matching ${String(name)} in the trash: ${JSON.stringify(trashed)}`);
		return found;
	};
	const moved = { [`${DC}/class/shadow.md`]: to(/shadow\.md$/), [`${DC}/rule/combat/turn.md`]: to(/turn\.md$/) };
	await t.expectChange({ moved, dirsCreated: t.dirsFor(Object.values(moved)) });
}

describe('sync: the old compendium folder after a Destination change (GH #277)', () => {
	afterEach(async () => {
		// startSyncTest restores it too; this covers a failed last scenario, so no later spec starts with "Compendium"
		await setDestination('DS Compendium');
	});

	it('[SYNC-O01] Enter straight away does what the focused "Keep them" does: the window closes and the old folder is left as it was', async () => {
		const t = await reachOldRootWindow();
		expect(await dse.focusedControl()).toBe('sync.old-root.keep');
		await dse.press('Enter', dse.control('sync.old-root.keep'));
		await noWindows();
		await expectOldFolderKept(t);
	});

	it('[SYNC-O02] a click on "Keep them" leaves the old folder as it was', async () => {
		const t = await reachOldRootWindow();
		await dse.click(dse.control('sync.old-root.keep'));
		await noWindows();
		await expectOldFolderKept(t);
	});

	it('[SYNC-O03] a click on "Move them to trash" trashes the two untouched compendium files; the edited one and the user\'s note stay', async () => {
		const t = await reachOldRootWindow();
		await dse.click(dse.control('sync.old-root.trash'));
		await noWindows();
		await expectUntouchedTrashed(t);
	});

	it('[SYNC-O04] Tab to "Move them to trash" and Enter does the same as the click', async () => {
		const t = await reachOldRootWindow();
		await enterOn('sync.old-root.trash');
		await noWindows();
		await expectUntouchedTrashed(t);
	});

	const DISMISSALS: [Way, string, string][] = [['escape', 'SYNC-O05', 'Escape'], ['x', 'SYNC-O06', 'its X'], ['backdrop', 'SYNC-O07', 'a click outside']];
	for (const [way, id, how] of DISMISSALS) {
		it(`[${id}] closing the window by ${how} trashes nothing`, async () => {
			const t = await reachOldRootWindow();
			await dismiss('old-root', way);
			await noWindows();
			await expectOldFolderKept(t);
		});
	}

	it('[SYNC-O08] the next Sync into the new folder does not ask again', async () => {
		const t = await reachOldRootWindow();
		await dse.click(dse.control('sync.old-root.keep'));
		await noWindows();
		await clearNotices();
		await palette.sync();
		await waitNotice(/compendium v1 synced — 0 new, 0 updated, 0 removed\./);
		await noWindows();
		await expectOldFolderKept(t, { [MANIFEST]: null }); // the further Sync saves its manifest (a new syncedAt)
	});
});
