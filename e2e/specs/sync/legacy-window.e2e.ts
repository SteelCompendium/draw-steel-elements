// SC-441: the first-sync windows of src/views/LegacyCompendiumModal.ts, in real Obsidian. The "Existing compendium folder found" one is the only flow that can
// TRASH a folder; since SC-653 it is offered only for a folder that LOOKS like a compendium (at least 20 compendium files) and the folder always goes to the
// vault's own `.trash`. Any other folder with files gets "This folder already has files in it": no trash button, "Cancel" / "Sync into".
// Both are reached the real way (the palette's "Sync compendium" before the first sync). Each scenario asserts the whole tree.
//   E the windows' buttons, focus on open and the ways out · R the re-run after it
import { expect } from '@wdio/globals';
import '../../driver/dse';
import { dse } from '../../driver/dse';
import { ev, waitFor } from '../../driver/page';
import {
	FILES, LEGACY, MANIFEST, createNotes, dismiss, enterOn, fixtureRelease, noWindows, noticeTexts, palette, seedCompendiumLike, startSyncTest, waitNotice, waitWindow, windows,
} from '../../driver/sync';
import type { SyncTest } from '../../driver/sync';

const DC = 'DS Compendium';
const RELEASE_A = {
	'class/shadow.md': 'shadow A',
	'rule/combat/turn.md': 'turn A',
	'kit/panther.md': 'panther A',
};
const USER = {
	[`${DC}/old-download.md`]: 'a file from an older plugin version',
	[`${DC}/class/shadow.md`]: 'shadow, edited by the user',
	[`${DC}/My homebrew.md`]: 'the user\'s own note, inside the folder',
	'Journal.md': 'my journal, outside the folder',
	'DS Compendium Notes/x.md': 'a sibling folder whose name starts the same',
};
const clearNotices = (): Promise<unknown> => ev(`(document.querySelectorAll('.notice').forEach((n) => n.click()), true)`);
const bodyText = (): Promise<string> => dse.page<string>(`document.querySelector('.modal-container .dse-modal__body').textContent`);

/** A folder that LOOKS like a compendium (20 files at 7.0.0 compendium paths) with the user's three notes in it: the compendium window. `seeded` are the 20 paths, folder-relative. */
async function openWindow(opts: { trash?: 'local' | 'none' } = {}): Promise<SyncTest & { seeded: string[] }> {
	const t = await startSyncTest(opts);
	const seeded = await seedCompendiumLike(20, DC, Object.keys(RELEASE_A));
	await createNotes(USER);
	await t.rebase();
	await fixtureRelease.publish('v1', RELEASE_A);
	await palette.sync();
	await waitWindow(LEGACY);
	return Object.assign(t, { seeded });
}
/** The vault holds only the user's own notes in the Destination folder (no compendium file among them): the "already has files" window. */
async function openFilesWindow(): Promise<SyncTest> {
	const t = await startSyncTest();
	await createNotes(USER);
	await t.rebase();
	await fixtureRelease.publish('v1', RELEASE_A);
	await palette.sync();
	await waitWindow(FILES);
	return t;
}

describe('sync: "Existing compendium folder found"', () => {
	it('[SYNC-E01] opens with the keyboard focus on "Keep everything" (the safe default), offers exactly the two buttons, states the file count and how many are not compendium files, and has changed no file and asked for nothing yet', async () => {
		const t = await openWindow();
		const [w] = await windows();
		expect(w.focus).toBe('sync.legacy.keep');
		expect(w.buttons.map((b) => [b.id, b.disabled])).toEqual([['sync.legacy.keep', false], ['sync.legacy.trash', false]]);
		const body = await bodyText();
		expect(body).toContain(`"${DC}" already holds 23 files`);
		expect(body).toContain('21 of them look like compendium files and 2 do not'); // the user's edited copy of a release file still sits at a compendium path
		expect(body).toContain('".trash" folder at the top of your vault');
		expect(body).not.toMatch(/older version|downloaded/i);
		await t.expectChange({});
		expect(await fixtureRelease.calls()).toEqual([]);
		await dismiss('legacy', 'x');
		await noWindows();
	});

	it('[SYNC-E02] Enter straight away does only what the focused "Keep everything" does: the sync runs INTO the folder, the edited file is skipped and reported, every existing file keeps its bytes, nothing is trashed', async () => {
		const t = await openWindow();
		expect((await windows())[0].focus).toBe('sync.legacy.keep');
		await dse.press('Enter', dse.control('sync.legacy.keep'));
		await waitNotice(/compendium v1 synced — 2 new, 0 updated, 0 removed\./);
		await waitNotice(/1 file\(s\) skipped to protect your changes/);
		await noWindows();
		await t.expectChange({
			created: { [`${DC}/rule/combat/turn.md`]: 'turn A', [`${DC}/kit/panther.md`]: 'panther A', [MANIFEST]: null },
			dirsCreated: [`${DC}/rule`, `${DC}/rule/combat`, `${DC}/kit`].sort(),
		});
		for (const [p, c] of Object.entries(USER)) expect(t.read(p)).toBe(c);
		for (const rel of t.seeded) expect(t.read(`${DC}/${rel}`)).toBe(`compendium ${rel}`);
		expect(Object.keys(JSON.parse(t.read(MANIFEST)).files).sort()).toEqual(['kit/panther.md', 'rule/combat/turn.md']); // the user's edited file is not the plugin's
		expect(t.exists('.trash')).toBe(false);
	});

	it('[SYNC-E03] a click on "Keep everything" does the same', async () => {
		const t = await openWindow();
		await dse.click(dse.control('sync.legacy.keep'));
		await waitNotice(/compendium v1 synced — 2 new, 0 updated, 0 removed\./);
		await noWindows();
		await t.expectChange({
			created: { [`${DC}/rule/combat/turn.md`]: 'turn A', [`${DC}/kit/panther.md`]: 'panther A', [MANIFEST]: null },
			dirsCreated: [`${DC}/rule`, `${DC}/rule/combat`, `${DC}/kit`].sort(),
		});
	});

	it('[SYNC-R03] after "Keep everything" a second Sync of the same release changes nothing but the manifest\'s timestamp and says 0 / 0 / 0', async () => {
		const t = await openWindow();
		await dse.click(dse.control('sync.legacy.keep'));
		await waitNotice(/compendium v1 synced — 2 new/);
		await noWindows();
		await t.rebase();
		await clearNotices();
		await palette.sync();
		await waitNotice(/compendium v1 synced — 0 new, 0 updated, 0 removed\./);
		await noWindows();
		await t.expectChange({ modified: { [MANIFEST]: null } });
	});

	// The runner reads `[ID]` from the first string literal after `it(`, so every id is written out: no title is built in a loop.
	/** The body shared by E04 / E05: the trash choice, by click or by Enter after Tab. */
	async function trashChoice(how: 'click' | 'enter'): Promise<void> {
		const t = await openWindow();
		if (how === 'click') await dse.click(dse.control('sync.legacy.trash'));
		else await enterOn('sync.legacy.trash');
		await waitNotice(/compendium v1 synced — 3 new, 0 updated, 0 removed\./);
		await waitNotice(/moved "DS Compendium" to the ".trash" folder at the top of your vault/);
		await noWindows();
		// The WHOLE tree (ledger O4): every file the folder held (the 20 compendium files, the two only the user had) moves into the vault's trash folder (the
		// folder keeps its name there), the edited file's bytes go there too while the path itself takes the release's, the release's other files and the
		// manifest are created, nothing else moves.
		const movedFrom = [...t.seeded.map((r) => `${DC}/${r}`), `${DC}/old-download.md`, `${DC}/My homebrew.md`];
		const trashPaths = [...movedFrom, `${DC}/class/shadow.md`].map((p) => `.trash/${p}`);
		const folders = (paths: string[]): string[] => [...new Set(paths.map((p) => p.slice(0, p.lastIndexOf('/'))))];
		const after = await t.expectChange({
			moved: Object.fromEntries(movedFrom.map((p) => [p, `.trash/${p}`])),
			created: {
				[`.trash/${DC}/class/shadow.md`]: USER[`${DC}/class/shadow.md`],
				[`${DC}/rule/combat/turn.md`]: 'turn A',
				[`${DC}/kit/panther.md`]: 'panther A',
				[MANIFEST]: null,
			},
			modified: { [`${DC}/class/shadow.md`]: 'shadow A' },
			dirsCreated: [...new Set(['.trash', `.trash/${DC}`, ...folders(trashPaths).flatMap((f) => [f]), `${DC}/rule`, `${DC}/rule/combat`, `${DC}/kit`])].sort(),
			dirsRemoved: folders(t.seeded.map((r) => `${DC}/${r}`)).sort(),
		});
		// what Obsidian's own trash did with the folder is recorded, not assumed
		const trashed = Object.keys(after.files).filter((p) => p.startsWith('.trash/'));
		console.debug(`SYNC-OBSERVED trash of a folder: ${trashed.length} files, e.g. ${JSON.stringify(trashed.slice(0, 3))}`);
		expect(trashed.sort()).toEqual([...trashPaths].sort());
		for (const [from, bytes] of [[`${DC}/old-download.md`, USER[`${DC}/old-download.md`]], [`${DC}/class/shadow.md`, USER[`${DC}/class/shadow.md`]], [`${DC}/My homebrew.md`, USER[`${DC}/My homebrew.md`]]] as const) {
			expect(t.read(`.trash/${from}`)).toBe(bytes);
		}
		expect(t.read(`${DC}/class/shadow.md`)).toBe('shadow A');
		expect(t.exists(`${DC}/old-download.md`)).toBe(false);
		expect(t.exists(`${DC}/My homebrew.md`)).toBe(false);
		expect(t.read('Journal.md')).toBe(USER['Journal.md']);
		expect(t.read('DS Compendium Notes/x.md')).toBe(USER['DS Compendium Notes/x.md']);
		expect(Object.keys(JSON.parse(t.read(MANIFEST)).files).sort()).toEqual(Object.keys(RELEASE_A).sort());
	}
	it('[SYNC-E04] "Move old compendium to trash" by click: exactly the folder the window names goes to the vault\'s .trash with its bytes, the sibling folder and the outside note are untouched, then a fresh sync fills a new folder', () => trashChoice('click'));
	it('[SYNC-E05] "Move old compendium to trash" by Enter after Tab to it: the same trash, the same fresh sync', () => trashChoice('enter'));

	/** The body shared by E06..E08: leaving without an answer changes nothing and the next Sync asks again. */
	async function leave(way: 'escape' | 'x' | 'backdrop'): Promise<void> {
		const t = await openWindow();
		await dismiss('legacy', way);
		await noWindows();
		await t.expectChange({});
		expect(await fixtureRelease.calls()).toEqual([]);
		expect(await ev<boolean>(`app.plugins.plugins['draw-steel-elements'].syncService.isBusy()`)).toBe(false);
		expect((await noticeTexts()).join('\n')).not.toMatch(/synced|failed/);
		await palette.sync();
		await waitWindow(LEGACY);
		await dismiss('legacy', 'x');
		await noWindows();
	}
	it('[SYNC-E06] leaving the window by Escape: no file changes, no request, nothing recorded, the lock is free, and the next Sync asks again', () => leave('escape'));
	it('[SYNC-E07] leaving the window by its X: no file changes, no request, nothing recorded, the lock is free, and the next Sync asks again', () => leave('x'));
	it('[SYNC-E08] leaving the window by a click outside it: no file changes, no request, nothing recorded, the lock is free, and the next Sync asks again', () => leave('backdrop'));

	it('[SYNC-E09] under "Deleted files: Permanently delete" the same trash button STILL moves the folder to .trash (nothing is deleted for good) and then syncs', async () => {
		const t = await openWindow({ trash: 'none' });
		expect(await ev<unknown>(`app.vault.getConfig('trashOption')`)).toBe('none');
		await dse.click(dse.control('sync.legacy.trash'));
		await waitNotice(/compendium v1 synced — 3 new, 0 updated, 0 removed\./);
		await noWindows();
		const after = await t.settled();
		const trashed = Object.keys(after.files).filter((p) => p.startsWith('.trash/'));
		const was = [...t.seeded.map((r) => `${DC}/${r}`), `${DC}/old-download.md`, `${DC}/My homebrew.md`, `${DC}/class/shadow.md`];
		expect(trashed.sort()).toEqual(was.map((p) => `.trash/${p}`).sort());
		for (const rel of t.seeded) expect(t.read(`.trash/${DC}/${rel}`)).toBe(`compendium ${rel}`);
		expect(t.read(`.trash/${DC}/old-download.md`)).toBe(USER[`${DC}/old-download.md`]);
		expect(t.read(`.trash/${DC}/My homebrew.md`)).toBe(USER[`${DC}/My homebrew.md`]);
		expect(t.read(`.trash/${DC}/class/shadow.md`)).toBe(USER[`${DC}/class/shadow.md`]);
		expect(t.read(`${DC}/class/shadow.md`)).toBe('shadow A');
		expect(t.read('Journal.md')).toBe(USER['Journal.md']);
	});
});

// SC-653: any other folder that holds files. No trash button; "Sync into" adds the compendium beside the files, "Cancel" does nothing.
describe('sync: "This folder already has files in it"', () => {
	/** Every user file (and the outside ones) still holds the bytes it was given. */
	const userNotesIntact = (t: SyncTest): void => {
		for (const [p, c] of Object.entries(USER)) expect(t.read(p)).toBe(c);
	};

	it('[SYNC-E12] a Destination folder of the user\'s own notes opens a window with the focus on "Cancel", exactly the two buttons and NO trash button, naming the folder and its file count, and has changed no file and asked for nothing yet', async () => {
		const t = await openFilesWindow();
		const [w] = await windows();
		expect(w.focus).toBe('sync.legacy.cancel');
		expect(w.buttons.map((b) => [b.id, b.label, b.disabled])).toEqual([['sync.legacy.cancel', 'Cancel', false], ['sync.legacy.sync-into', `Sync into "${DC}"`, false]]);
		expect(await dse.page<boolean>(`!!document.querySelector('.modal-container [data-dse-control="sync.legacy.trash"]')`)).toBe(false);
		const body = await bodyText();
		expect(body).toContain(`"${DC}" already holds 3 files. Sync adds the compendium beside them. It never changes or removes a file that is already there.`);
		expect(body).not.toMatch(/trash/i);
		await t.expectChange({});
		expect(await fixtureRelease.calls()).toEqual([]);
		await dismiss('legacy', 'x');
		await noWindows();
		await t.expectChange({});
	});

	// The runner reads `[ID]` from the first string literal after `it(`, so every id is written out: no title is built in a loop.
	/** The body shared by E13 / E14: "Sync into", by click or by Enter after Tab. */
	async function syncInto(how: 'click' | 'enter'): Promise<void> {
		const t = await openFilesWindow();
		if (how === 'click') await dse.click(dse.control('sync.legacy.sync-into'));
		else await enterOn('sync.legacy.sync-into');
		await waitNotice(/compendium v1 synced — 2 new, 0 updated, 0 removed\./);
		await waitNotice(/1 file\(s\) skipped to protect your changes/);
		await noWindows();
		// the compendium lands beside the user's files; the one note of theirs at a release path keeps its bytes; nothing is removed or trashed
		await t.expectChange({
			created: { [`${DC}/rule/combat/turn.md`]: 'turn A', [`${DC}/kit/panther.md`]: 'panther A', [MANIFEST]: null },
			dirsCreated: [`${DC}/rule`, `${DC}/rule/combat`, `${DC}/kit`].sort(),
		});
		userNotesIntact(t);
		expect(Object.keys(JSON.parse(t.read(MANIFEST)).files).sort()).toEqual(['kit/panther.md', 'rule/combat/turn.md']); // the user's edited note is not the plugin's
		expect(t.exists('.trash')).toBe(false);
	}
	it('[SYNC-E13] "Sync into" by click: the compendium is added beside the files, every note of the user\'s is byte-identical (the one at a release path is skipped and reported), nothing is trashed', () => syncInto('click'));
	it('[SYNC-E14] "Sync into" by Enter after Tab to it: the same sync, the same untouched notes', () => syncInto('enter'));

	/** The body shared by E15 / E16: "Cancel" does nothing at all. */
	async function cancel(how: 'click' | 'enter'): Promise<void> {
		const t = await openFilesWindow();
		await clearNotices();
		if (how === 'click') await dse.click(dse.control('sync.legacy.cancel'));
		else await dse.press('Enter', dse.control('sync.legacy.cancel')); // the focused button: Enter straight away
		await noWindows();
		await t.expectChange({});
		userNotesIntact(t);
		expect(await fixtureRelease.calls()).toEqual([]);
		expect(await ev<boolean>(`app.plugins.plugins['draw-steel-elements'].syncService.isBusy()`)).toBe(false);
		expect((await noticeTexts()).join('\n')).not.toMatch(/synced|failed|skipped/);
		expect(t.exists('.trash')).toBe(false);
		// nothing recorded: the next Sync asks again
		await palette.sync();
		await waitWindow(FILES);
		await dismiss('legacy', 'x');
		await noWindows();
	}
	it('[SYNC-E15] "Cancel" by click: no file changes, no request, no Notice about a sync, the lock is free, and the next Sync asks again', () => cancel('click'));
	it('[SYNC-E16] "Cancel" by Enter (it holds the focus on open): the same, nothing happens', () => cancel('enter'));

	it('[SYNC-R06] after "Sync into" a note the user writes at a path no compendium file uses survives the next Sync of a newer release, and so does everything else of theirs', async () => {
		const t = await openFilesWindow();
		await dse.click(dse.control('sync.legacy.sync-into'));
		await waitNotice(/compendium v1 synced — 2 new/);
		await noWindows();
		await createNotes({ [`${DC}/Homebrew/Mine.md`]: 'written after the first sync' });
		await t.rebase();
		await clearNotices();
		await fixtureRelease.publish('v2', { ...RELEASE_A, 'class/shadow.md': 'shadow B', 'rule/combat/turn.md': 'turn B', 'kit/new.md': 'new B' });
		await palette.sync();
		await waitNotice(/compendium v2 synced — 1 new, 1 updated, 0 removed\./);
		await noWindows(); // a manifest for this folder exists now: no question
		await t.expectChange({
			created: { [`${DC}/kit/new.md`]: 'new B' },
			modified: { [`${DC}/rule/combat/turn.md`]: 'turn B', [MANIFEST]: null },
		});
		userNotesIntact(t);
		expect(t.read(`${DC}/Homebrew/Mine.md`)).toBe('written after the first sync');
		expect(t.exists('.trash')).toBe(false);
	});

	it('[SYNC-E17] a folder of 25 notes that name their own path in their frontmatter (real metadata cache) looks like a compendium: the trash window opens, and says how many files are not compendium files', async () => {
		const t = await startSyncTest();
		const rels = Array.from({ length: 25 }, (_, i) => `kobold/statblock/kobold-${i}.md`);
		await createNotes({
			...Object.fromEntries(rels.map((r, i) => [`${DC}/${r}`, `---\nfile_dpath: kobold/statblock\nfile_basename: kobold-${i}\n---\nbody ${i}`])),
			[`${DC}/My homebrew.md`]: 'the user\'s own note, inside the folder',
			// shares a compendium file's basename but sits in another folder: not counted
			[`${DC}/Mine/kobold-1.md`]: '---\nfile_dpath: kobold/statblock\nfile_basename: kobold-1\n---\nmine',
		});
		await waitFor(`app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(${JSON.stringify(`${DC}/`)})).every((f) => app.metadataCache.getFileCache(f)?.frontmatter !== undefined || f.path.endsWith('My homebrew.md'))`, 'the metadata cache to read the frontmatter');
		await t.rebase();
		await fixtureRelease.publish('v1', RELEASE_A);
		await palette.sync();
		await waitWindow(LEGACY);
		const body = await bodyText();
		expect(body).toContain(`"${DC}" already holds 27 files`);
		expect(body).toContain('25 of them look like compendium files and 2 do not');
		await dismiss('legacy', 'x');
		await noWindows();
		await t.expectChange({});
	});
	it('[SYNC-E18] the threshold is exactly 20 compendium files: 19 get the window without the trash button, the 20th makes it "Existing compendium folder found"', async () => {
		const t = await startSyncTest();
		const rels = await seedCompendiumLike(20, DC, Object.keys(RELEASE_A));
		await createNotes({ [`${DC}/My homebrew.md`]: 'the user\'s own note, no compendium path' });
		const twentieth = `${DC}/${rels[19]}`;
		await ev(`(async () => { await app.vault.delete(app.vault.getAbstractFileByPath(${JSON.stringify(twentieth)})); return true; })()`);
		await t.rebase();
		await fixtureRelease.publish('v1', RELEASE_A);
		await palette.sync();
		await waitWindow(FILES); // 19 compendium files + 1 note: 20 files, 19 of them compendium files
		expect(await dse.page<boolean>(`!!document.querySelector('.modal-container [data-dse-control="sync.legacy.trash"]')`)).toBe(false);
		expect(await bodyText()).toContain(`"${DC}" already holds 20 files.`);
		await dismiss('legacy', 'x');
		await noWindows();
		await createNotes({ [twentieth]: `compendium ${rels[19]}` });
		await t.rebase();
		await palette.sync();
		await waitWindow(LEGACY); // the 20th compendium file
		const [w] = await windows();
		expect(w.buttons.map((b) => b.id)).toEqual(['sync.legacy.keep', 'sync.legacy.trash']);
		expect(await bodyText()).toContain('20 of them look like compendium files and 1 does not');
		await dismiss('legacy', 'x');
		await noWindows();
		await t.expectChange({});
	});
});
