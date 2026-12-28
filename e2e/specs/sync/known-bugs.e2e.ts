// SC-441: the defects the survey found on the compendium Sync / migration surface, as real-Obsidian scenarios. Each `knownBug` encodes the CORRECT
// behaviour: it passes while the bug exists and FAILS the moment it is fixed (then the marker comes off). `failsWith` pins WHAT fails, so a marker cannot
// go green for another reason. Every side effect stays inside the disposable vault (startSyncTest: guard, trash setting read back, canary, pristine tree).
//   K the markers (a fixed one becomes a plain test, id kept)
//   D08..D10 a `.trash` / `.obsidian` / file Destination is refused in real Obsidian (SC-700 / #273, fixed)
import { expect } from '@wdio/globals';
import { fs, path } from '../../driver/node';
import { CONFIG_DIR } from '../../driver/env';
import '../../driver/dse';
import { dse, knownBug } from '../../driver/dse';
import { ev } from '../../driver/page';
import { allowPageErrors } from '../../driver/settingsDrive';
import {
	COMPLETE, FILES, LEGACY, MANIFEST, OLD_ROOT, PREVIEW, createFolders, createNotes, dismiss, fixtureRelease, hold, noWindows, noticeTexts, palette, seedCompendiumLike, seedLegacy, startSyncTest, waitNotice, waitWindow, windows, windowsWithin, within,
} from '../../driver/sync';
import { DC, legacyFixture, planOrder, publishNewTree, reachPreview, reachRunning, reachStopped, reachSummary } from '../../driver/syncMigration';

const RELEASE_A = { 'class/shadow.md': 'shadow A', 'rule/combat/turn.md': 'turn A', 'kit/panther.md': 'panther A' };
const clearNotices = (): Promise<unknown> => ev(`(document.querySelectorAll('.notice').forEach((n) => n.click()), true)`);
const TRASH_ID = 'sync.legacy.trash';
/** #273: the Destination Notice for a dot-folder (the vault root's Notice, reworded to name the case). */
const DOT_REFUSED = /the Destination folder can't be the vault root, outside the vault, or a folder whose name starts with a dot/;
const setDestination = (value: string): Promise<unknown> =>
	ev(`(() => { app.plugins.plugins['draw-steel-elements'].settings.compendiumDestinationDirectory = ${JSON.stringify(value)}; return true; })()`);
/** Every text file under the vault copy (including dot-folders), path -> text. */
function everyText(base: string): Record<string, string> {
	const out: Record<string, string> = {};
	const walk = (dir: string, rel: string): void => {
		for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
			const r = rel ? `${rel}/${e.name}` : e.name;
			if (e.isDirectory()) walk(path.join(dir, e.name), r);
			else if (!r.startsWith(`${CONFIG_DIR}/`)) out[r] = fs.readFileSync(path.join(dir, e.name), 'utf8');
		}
	};
	walk(base, '');
	return out;
}

describe('sync: known bugs', () => {
	// SC-653 (fixed): the two markers are plain tests now (ids kept).
	it('[SYNC-K01] a Destination folder holding only the user\'s own notes is NOT offered "Move old compendium to trash"', async () => {
		const t = await startSyncTest();
		await createNotes({ [`${DC}/Session 1.md`]: 'my session notes', [`${DC}/NPCs/Innkeeper.md`]: 'my innkeeper' });
		await t.rebase();
		await fixtureRelease.publish('v1', RELEASE_A);
		await palette.sync();
		await waitWindow(FILES);
		const ws = await windows();
		expect(ws.map((w) => w.title)).toEqual([FILES]);
		expect(ws[0].buttons.map((b) => b.id)).toEqual(['sync.legacy.cancel', 'sync.legacy.sync-into']);
		expect(ws.some((w) => w.buttons.some((b) => b.id === TRASH_ID))).toBe(false);
		await dismiss('legacy', 'escape');
		await noWindows();
		await t.expectChange({});
	});

	it('[SYNC-K02] under "Permanently delete" the trash choice leaves the folder recoverable under .trash', async () => {
		const t = await startSyncTest({ trash: 'none' });
		await seedCompendiumLike(20, DC, Object.keys(RELEASE_A));
		await createNotes({ [`${DC}/old-download.md`]: 'from an older plugin', [`${DC}/class/shadow.md`]: 'shadow, edited' });
		await t.rebase();
		await fixtureRelease.publish('v1', RELEASE_A);
		await palette.sync();
		await waitWindow(LEGACY);
		await dse.click(dse.control(TRASH_ID));
		await waitNotice(/compendium v1 synced/);
		const after = await t.settled();
		expect(Object.keys(after.files).some((p) => p.startsWith('.trash/') && /old-download\.md$/.test(p))).toBe(true);
		expect(t.read(`.trash/${DC}/old-download.md`)).toBe('from an older plugin');
		expect(t.read(`.trash/${DC}/class/shadow.md`)).toBe('shadow, edited');
	});

	it('[SYNC-K03] a Sync keeps what the user wrote in a compendium file it updates (in place or copied aside)', async () => {
		const t = await startSyncTest();
		await fixtureRelease.publish('v1', RELEASE_A);
		await palette.sync();
		await waitNotice(/compendium v1 synced — 3 new/);
		const edit = 'shadow A, with what the user wrote in it';
		await ev(`(async () => { const f = app.vault.getAbstractFileByPath('${DC}/class/shadow.md'); await app.vault.modify(f, ${JSON.stringify(edit)}); return true; })()`);
		await clearNotices();
		await fixtureRelease.publish('v2', { ...RELEASE_A, 'class/shadow.md': 'shadow B' });
		await palette.sync();
		await waitNotice(/compendium v2 synced/);
		await t.settled();
		if (!Object.values(everyText(t.base)).includes(edit)) throw new Error('the user\'s edit is gone from the vault: no file holds it after the Sync');
	});

	// SC-695 / #268 (fixed): a plain test now (id kept).
	it('[SYNC-K04] when the Sync cannot start (the release lookup fails), "Move old compendium to trash" has trashed nothing', async () => {
		const t = await startSyncTest();
		allowPageErrors(/compendium sync failed/);
		await seedCompendiumLike(20, DC); // a folder that looks like a compendium: the only kind the window offers to trash (SC-653)
		await createNotes({ [`${DC}/old-download.md`]: 'from an older plugin', [`${DC}/My homebrew.md`]: 'mine' });
		await t.rebase();
		await fixtureRelease.publish('v1', RELEASE_A);
		await fixtureRelease.failLookup(503);
		await palette.sync();
		await waitWindow(LEGACY);
		await dse.click(dse.control(TRASH_ID));
		await waitNotice(/compendium sync failed/);
		await noWindows();
		await t.expectChange({});
	});

	knownBug('SC-357', '[SYNC-K05] while a migration run is still going, a second Migrate command opens no second window', async () => {
		const t = await startSyncTest();
		await legacyFixture(t);
		try {
			// The open window blocks the palette (its scope takes Ctrl+P), so the second command can only come after the window is dismissed; the run
			// itself carries on until its file in flight is done (here: held), and it holds no busy lock in the meantime.
			await reachRunning(2);
			await clearNotices();
			await dismiss('running', 'x');
			await noWindows();
			await palette.migrate();
			const opened = await windowsWithin(1, 5000);
			const titles = (await windows()).map((w) => w.title);
			if (opened) throw new Error(`a second window opened over the running migration: ${JSON.stringify(titles)}`);
		} finally {
			await hold.release();
			await within(10000, async () => (await noticeTexts()).some((n) => /stopped after moving/.test(n))); // let the run end before the next scenario starts
		}
	}, { failsWith: /a second window opened over the running migration/ });

	// SC-696 / #269 (fixed): the marker is a plain test now (id kept).
	it('[SYNC-K06] closing the migration window in the middle of a run does not say the compendium was left as it is', async () => {
		const t = await startSyncTest();
		await legacyFixture(t);
		try {
			await reachRunning(2);
			await clearNotices();
			await dismiss('running', 'escape');
			await noWindows();
			await hold.release();
			await waitNotice(/stopped after moving 3 file\(s\)/);
			const texts = (await noticeTexts()).join(' | ');
			if (/left as it is/.test(texts)) throw new Error(`a Notice says the compendium was left as it is although files moved: ${texts.slice(0, 200)}`);
		} finally {
			await hold.release();
			await within(10000, async () => (await noticeTexts()).some((n) => /stopped after moving/.test(n)));
		}
	});

	// SC-698 / #271 (fixed): the marker is a plain test now (id kept). The blocked files stay put with a Notice that says why, and Sync carries on
	// to the existing-folder window instead of stopping silently.
	it('[SYNC-K07] a Sync of a folder whose every legacy file is blocked says why they stay put and opens the existing-folder window', async () => {
		const t = await startSyncTest();
		const pairs = await seedLegacy(25);
		await createNotes(Object.fromEntries(pairs.map((p) => [`${DC}/${p.newRelative}`, `already here: ${p.newRelative}`])));
		await t.rebase();
		await fixtureRelease.publish('v1', RELEASE_A);
		await palette.sync();
		await waitNotice(/nothing to migrate — 25 pre-7\.0\.0 compendium files stay where they are, because their 7\.0\.0 paths are already taken\./);
		await waitWindow(LEGACY);
		expect((await windows()).map((w) => w.title)).toEqual([LEGACY]);
		await dismiss('legacy', 'escape');
		await noWindows();
		await t.expectChange({}); // every path and its contents as before
		expect(await fixtureRelease.calls()).toEqual([]); // read after the vault has settled
	});

	// SC-701 (fixed, with SC-653): a folder with no FILE in it is empty for the first-sync check. The marker is a plain test now (id kept).
	it('[SYNC-K08] a Destination folder that holds only empty folders syncs without asking about "existing" files', async () => {
		const t = await startSyncTest();
		await ev(`(async () => { for (const f of ['${DC}', '${DC}/class', '${DC}/rule']) if (!app.vault.getAbstractFileByPath(f)) await app.vault.createFolder(f); return true; })()`);
		await t.rebase();
		await fixtureRelease.publish('v1', RELEASE_A);
		await palette.sync();
		await waitNotice(/compendium v1 synced — 3 new, 0 updated, 0 removed\./);
		await noWindows();
	});

	// SC-700 / #273 (fixed): the marker is a plain test now (id kept). It compares against the vault as the test found it: `.obsidian` always holds
	// Obsidian's own files, so "a path under the Destination exists" is not the question. D08..D09 below pin each refusal with no request too.
	it(`[SYNC-K09] a Destination of ".trash" or "${CONFIG_DIR}" is refused with a Notice and nothing is written`, async () => {
		for (const dest of ['.trash', CONFIG_DIR]) {
			const t = await startSyncTest();
			await setDestination(dest);
			await fixtureRelease.publish('v1', RELEASE_A);
			await palette.sync();
			await waitNotice(DOT_REFUSED);
			await t.expectChange({});
		}
	});

	// SC-702 / #274 (fixed): the marker is a plain test now (id kept).
	it('[SYNC-K10] with "Automatically update internal links" OFF the migration preview names that setting before the run', async () => {
		const t = await startSyncTest({ updateLinks: false });
		await legacyFixture(t);
		expect(await ev<unknown>(`app.vault.getConfig('alwaysUpdateLinks')`)).toBe(false);
		await reachPreview();
		const body = await dse.page<string>(`document.querySelector('.modal-container .dse-modal__body').textContent`);
		// with the setting OFF the preview names the setting and does not promise that Obsidian updates the links "automatically"
		expect(body).toMatch(/Automatically update internal links" setting \(Settings → Files and links\) is off/);
		expect(body).toMatch(/lets Obsidian offer to update the links in your own notes/);
		expect(body).not.toMatch(/in your own notes automatically/);
		await dismiss('preview', 'x');
		await noWindows();
	});

	// SC-703 / #275 (fixed): the marker is a plain test now (id kept).
	it('[SYNC-K11] after a phase change the keyboard focus is inside the window (the complete summary): on Close, and Enter closes it', async () => {
		const t = await startSyncTest();
		await legacyFixture(t);
		await reachSummary();
		const [w] = await windows();
		expect(w.focus).toBe('migration.summary.close');
		await dse.press('Enter', dse.control('migration.summary.close'));
		await noWindows();
	});
});

describe('sync: odd Destinations are refused in real Obsidian (SC-700 / #273)', () => {
	/** A hidden-folder Destination: the refusal Notice, no request, no window, no change. */
	async function refusedHidden(dest: string): Promise<void> {
		const t = await startSyncTest();
		await setDestination(dest);
		await fixtureRelease.publish('v1', RELEASE_A);
		await palette.sync();
		await waitNotice(DOT_REFUSED);
		await noWindows();
		await t.expectChange({});
		expect(await fixtureRelease.calls()).toEqual([]);
	}
	it('[SYNC-D08] a Destination of ".trash" is refused with the Destination Notice: no request, no window, nothing written into the vault\'s trash folder', () => refusedHidden('.trash'));
	it(`[SYNC-D09] a Destination of "${CONFIG_DIR}" is refused with the Destination Notice: no request, no window, nothing written into the vault's configuration folder`, () => refusedHidden(CONFIG_DIR));

	it('[SYNC-D10] a Destination that is a FILE is refused before the download: a Notice names the file, no request, no window, the note is left alone', async () => {
		const t = await startSyncTest();
		await createNotes({ 'Notes.md': 'my note, not a folder' });
		await t.rebase();
		await setDestination('Notes.md');
		await fixtureRelease.publish('v1', RELEASE_A);
		await palette.sync();
		await waitNotice(/"Notes\.md" is a file, so it can't hold the compendium/);
		await noWindows();
		await t.expectChange({});
		expect(await fixtureRelease.calls()).toEqual([]);
		expect(t.read('Notes.md')).toBe('my note, not a folder');
	});
});

describe('sync: after the Destination folder was changed (SC-706)', () => {
	const MINE = 'MY OWN notes about the shadow class, written by the user';
	/** One sync into "DS Compendium", then the Destination points at "Notes" (the user's folder, if `files` is given). */
	async function changedDestination(files: Record<string, string> | null) {
		const t = await startSyncTest();
		await fixtureRelease.publish('v1', RELEASE_A);
		await palette.sync();
		await waitNotice(/compendium v1 synced — 3 new/);
		if (files !== null) await createNotes(files);
		await t.rebase();
		await clearNotices();
		await setDestination('Notes');
		return t;
	}

	it('[SYNC-K12] a Sync into a CHANGED Destination never overwrites a file the plugin did not install there, and asks first if the folder holds files', async () => {
		const t = await changedDestination({ 'Notes/class/shadow.md': MINE, 'Notes/Session 1.md': 'my session notes' });
		try {
			await palette.sync();
			await waitWindow(FILES);
			// asked first: nothing was written into the folder, and the user's text is where they left it
			await t.expectChange({});
			expect(t.read('Notes/class/shadow.md')).toBe(MINE);
			expect(Object.values(everyText(t.base))).toContain(MINE);
			await dismiss('legacy', 'escape');
			await noWindows();
			await t.expectChange({});
		} finally {
			await setDestination('DS Compendium'); // startSyncTest also restores it for the next scenario
		}
	});

	it('[SYNC-D11] "Sync into" on that window syncs into the folder: the colliding note keeps its bytes and the Notice says it was skipped', async () => {
		const t = await changedDestination({ 'Notes/class/shadow.md': MINE, 'Notes/Session 1.md': 'my session notes' });
		try {
			await palette.sync();
			await waitWindow(FILES);
			await dse.click(dse.control('sync.legacy.sync-into'));
			await waitNotice(/compendium v1 synced — 2 new, 0 updated, 0 removed\./);
			await waitNotice(/1 file\(s\) skipped to protect your changes/);
			// GH #277: the old folder still holds the first sync's files, so the old-folder window asks; keeping them changes nothing
			await waitWindow(OLD_ROOT);
			await dse.click(dse.control('sync.old-root.keep'));
			await noWindows();
			await t.expectChange({
				created: { 'Notes/rule/combat/turn.md': 'turn A', 'Notes/kit/panther.md': 'panther A' },
				modified: { [MANIFEST]: null },
				dirsCreated: ['Notes/rule', 'Notes/rule/combat', 'Notes/kit'].sort(),
			});
			expect(t.read('Notes/class/shadow.md')).toBe(MINE);
			expect(t.read('Notes/Session 1.md')).toBe('my session notes');
		} finally {
			await setDestination('DS Compendium');
		}
	});

	it('[SYNC-D12] a changed Destination that is an empty folder syncs without the existing-folder window, as a first sync would; after it the old-folder window asks about the first folder (GH #277)', async () => {
		const t = await changedDestination(null);
		try {
			await createFolders(['Notes']);
			await t.rebase();
			await palette.sync();
			await waitNotice(/compendium v1 synced — 3 new, 0 updated, 0 removed\./);
			await waitWindow(OLD_ROOT); // GH #277: about the first sync's files, still in "DS Compendium"
			await dse.click(dse.control('sync.old-root.keep'));
			await noWindows();
			await t.expectChange({
				created: { 'Notes/class/shadow.md': 'shadow A', 'Notes/rule/combat/turn.md': 'turn A', 'Notes/kit/panther.md': 'panther A' },
				modified: { [MANIFEST]: null },
				dirsCreated: ['Notes/class', 'Notes/rule', 'Notes/rule/combat', 'Notes/kit'].sort(),
			});
		} finally {
			await setDestination('DS Compendium');
		}
	});

	it('[SYNC-D13] a compendium folder RENAMED in Obsidian and set as the Destination keeps updating: the window asks once, "Keep everything" updates the changed file in place, and the next sync (same folder now) updates it again', async () => {
		const t = await startSyncTest();
		try {
			await fixtureRelease.publish('v1', RELEASE_A);
			await palette.sync();
			await waitNotice(/compendium v1 synced — 3 new/);
			await ev(`(async () => { await app.fileManager.renameFile(app.vault.getAbstractFileByPath('${DC}'), 'Compendium'); return true; })()`);
			await t.rebase();
			await clearNotices();
			await setDestination('Compendium');
			await fixtureRelease.publish('v2', { ...RELEASE_A, 'class/shadow.md': 'shadow B' });
			await palette.sync();
			await waitWindow(FILES);
			await dse.click(dse.control('sync.legacy.sync-into'));
			await waitNotice(/compendium v2 synced — 0 new, 1 updated, 0 removed\./);
			await noWindows();
			expect((await noticeTexts()).join('\n')).not.toMatch(/skipped to protect your changes/);
			expect(t.read('Compendium/class/shadow.md')).toBe('shadow B');
			expect(JSON.parse(t.read(MANIFEST)).root).toBe('Compendium');
			await clearNotices();
			await fixtureRelease.publish('v3', { ...RELEASE_A, 'class/shadow.md': 'shadow C' });
			await palette.sync();
			await waitNotice(/compendium v3 synced — 0 new, 1 updated, 0 removed\./);
			await noWindows();
			expect(t.read('Compendium/class/shadow.md')).toBe('shadow C');
		} finally {
			await setDestination('DS Compendium');
		}
	});

	it('[SYNC-D14] a changed Destination that holds a pre-7.0.0 compendium: the Sync offers the migration, and after the run the next sync UPDATES the moved files (none skipped as the user\'s)', async () => {
		const t = await startSyncTest();
		try {
			await fixtureRelease.publish('v1', RELEASE_A);
			await palette.sync();
			await waitNotice(/compendium v1 synced — 3 new/);
			await setDestination('Legacy Compendium');
			const pairs = await seedLegacy(25, 'Legacy Compendium');
			await t.rebase();
			await clearNotices();
			await fixtureRelease.publish('v4', Object.fromEntries(pairs.map((p) => [p.newRelative, `official ${p.newRelative}`])));
			await palette.sync();
			await waitWindow(PREVIEW);
			await dse.click(dse.control('migration.preview.move'));
			await waitWindow(COMPLETE);
			await clearNotices();
			// The migration saved a manifest naming "Legacy Compendium", so this Sync stays in that folder
			// and the old-folder window (GH #277) has nothing to ask about "DS Compendium".
			const savedRoot = () => (JSON.parse(t.read(MANIFEST)) as { root: string }).root;
			expect(savedRoot()).toBe('Legacy Compendium');
			await dse.click(dse.control('migration.summary.sync-now'));
			await waitNotice(/compendium v4 synced — 0 new, 25 updated, 0 removed\./);
			expect((await noticeTexts()).join('\n')).not.toMatch(/skipped to protect your changes/);
			await noWindows();
			for (const p of pairs) expect(t.read(`Legacy Compendium/${p.newRelative}`)).toBe(`official ${p.newRelative}`);
			expect(savedRoot()).toBe('Legacy Compendium');
		} finally {
			await setDestination('DS Compendium');
		}
	});

	it('[SYNC-D15] a SECOND migration, into another Destination, never claims the user\'s own note at a path the first run moved, and the next sync leaves it alone', async () => {
		const MINE = 'MY OWN notes, written by the user, at a compendium path';
		const t = await startSyncTest();
		try {
			// Migration 1 in "DS Compendium", then a sync there.
			const pairs = await seedLegacy(25, 'DS Compendium');
			await fixtureRelease.publish('v4', Object.fromEntries(pairs.map((p) => [p.newRelative, `official ${p.newRelative}`])));
			await palette.sync();
			await waitWindow(PREVIEW);
			await dse.click(dse.control('migration.preview.move'));
			await waitWindow(COMPLETE);
			await clearNotices();
			await dse.click(dse.control('migration.summary.sync-now'));
			await waitNotice(/compendium v4 synced/);
			await noWindows();
			// Migration 2: the Destination becomes a second legacy folder that also holds the user's note at a 7.0.0 path run 1 moved.
			await setDestination('Legacy B');
			const mine = `Legacy B/${pairs[0].newRelative}`;
			await createNotes(Object.fromEntries([...pairs.slice(1).map((p) => [`Legacy B/${p.oldRelative}`, p.content]), [mine, MINE]]));
			await t.rebase();
			await clearNotices();
			await palette.sync();
			await waitWindow(PREVIEW);
			await dse.click(dse.control('migration.preview.move'));
			await waitWindow(COMPLETE);
			const manifest = JSON.parse(t.read(MANIFEST)) as { root: string; files: Record<string, string> };
			expect(manifest.root).toBe('Legacy B');
			expect(manifest.files[pairs[0].newRelative]).toBeUndefined();
			await clearNotices();
			// the manifest names "Legacy B" already, so this Sync stays in it: no old-folder window (GH #277)
			await dse.click(dse.control('migration.summary.sync-now'));
			await waitNotice(/compendium v4 synced/);
			await noWindows();
			expect(t.read(mine)).toBe(MINE);
		} finally {
			await setDestination('DS Compendium');
		}
	});

	it('[SYNC-D16] after a migration STOPPED part-way in one folder, two Syncs into a changed Destination never overwrite the user\'s own note at a path the stopped run had recorded (and the first one does not offer to trash the files that run moved)', async () => {
		const MINE = 'MY OWN notes, written by the user, at a compendium path';
		const idle = (): Promise<unknown> => ev(`new Promise((resolve) => { const t = setInterval(() => { if (!app.plugins.plugins['draw-steel-elements'].syncService.isBusy()) { clearInterval(t); resolve(true); } }, 25); })`);
		const t = await startSyncTest();
		try {
			const f = await legacyFixture(t);
			await publishNewTree(f.pairs);
			await reachStopped(3);
			await dse.click(dse.control('migration.stopped.close'));
			await waitNotice(/stopped after moving/);
			await noWindows();
			const target = planOrder(f.pairs)[f.pairs.length - 1]; // recorded by the stopped run, not moved by it
			const mine = `Notes/${target.newRelative}`;
			await setDestination('Notes');
			await createNotes({ [mine]: MINE, 'Notes/Session 1.md': 'my session notes' });
			await t.rebase();
			await clearNotices();
			await palette.sync();
			await waitWindow(FILES);
			await dse.click(dse.control('sync.legacy.sync-into'));
			await waitNotice(/compendium v4 synced/);
			await idle();
			// GH #277: the stopped run's moved files are still in "DS Compendium", but none holds this release's text, so
			// each may have been edited before the migration: no old-folder window offers to trash them
			expect(await windowsWithin(1, 3000)).toBe(false);
			expect(t.read(mine)).toBe(MINE);
			await clearNotices();
			await palette.sync();
			await waitNotice(/compendium v4 synced/);
			await idle(); // the second sync's writes must have landed before the note is read
			await noWindows();
			const manifest = JSON.parse(t.read(MANIFEST)) as { root: string; files: Record<string, string> };
			expect(manifest.root).toBe('Notes');
			expect(manifest.files[target.newRelative]).toBeUndefined();
			expect(t.read(mine)).toBe(MINE);
		} finally {
			await setDestination('DS Compendium');
		}
	});
	it('[SYNC-D17] a Destination moved UP to the parent of the compendium folder (Notes/DS Compendium -> Notes): the window has no trash button, "Sync into" (then "Keep them" in the old-folder window, GH #277) leaves the old compendium and every note alone', async () => {
		const t = await startSyncTest();
		try {
			await setDestination('Notes/DS Compendium');
			await fixtureRelease.publish('v1', RELEASE_A);
			await palette.sync();
			await waitNotice(/compendium v1 synced — 3 new/);
			await seedCompendiumLike(20, 'Notes/DS Compendium', Object.keys(RELEASE_A)); // the old compendium folder is a full compendium; "Notes" around it is not
			await createNotes({ 'Notes/Session 1.md': 'my session notes' });
			await t.rebase();
			await clearNotices();
			await setDestination('Notes');
			await palette.sync();
			await waitWindow(FILES);
			expect((await windows())[0].buttons.map((b) => b.id)).toEqual(['sync.legacy.cancel', 'sync.legacy.sync-into']);
			expect(await dse.page<string>(`document.querySelector('.modal-container .dse-modal__body').textContent`)).toContain('"Notes" already holds 24 files');
			await t.expectChange({});
			await dse.click(dse.control('sync.legacy.sync-into'));
			await waitNotice(/compendium v1 synced — 3 new, 0 updated, 0 removed\./);
			await waitWindow(OLD_ROOT); // GH #277: about the first sync's files in "Notes/DS Compendium"
			// the body of the old-folder window itself, found by its title (as waitWindow finds it), not whichever window is first
			expect(await dse.page<string>(`[...document.querySelectorAll('.modal-container .dse-modal')].find((m) => m.querySelector('.dse-modal__title')?.textContent === ${JSON.stringify(OLD_ROOT)})?.querySelector('.dse-modal__body')?.textContent ?? ''`)).toContain('"Notes/DS Compendium" still holds 3 compendium files');
			await dse.click(dse.control('sync.old-root.keep'));
			await noWindows();
			const after = await t.settled();
			expect(Object.keys(after.files).some((p) => p.startsWith('.trash/'))).toBe(false);
			expect(t.read('Notes/Session 1.md')).toBe('my session notes');
			expect(t.read('Notes/DS Compendium/class/shadow.md')).toBe('shadow A'); // the old compendium folder is where it was
			expect(t.read('Notes/class/shadow.md')).toBe('shadow A');
			expect(JSON.parse(t.read(MANIFEST)).root).toBe('Notes');
		} finally {
			await setDestination('DS Compendium');
		}
	});
});
