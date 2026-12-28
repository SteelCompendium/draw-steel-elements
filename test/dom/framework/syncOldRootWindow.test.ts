// GH #277: the "Old compendium folder" window, drawn for real, over the REAL plugin and a fixture release server
// (syncOldRootFolder.test.ts mocks the window, to press its callback directly).
import { Notice } from '../../mocks/obsidian';
import {
	captureWindows, control, makeSyncHarness, seedLegacyTree, settle, until, windowTitles,
} from '../../fakes/syncHarness';
import type { SyncHarness } from '../../fakes/syncHarness';
import { SYNC_BUSY_NOTICE } from '@/data/CompendiumSyncService';

const OLD_WINDOW = 'Old compendium folder';
const FILES_WINDOW = 'This folder already has files in it';
let windows: ReturnType<typeof captureWindows>;
beforeEach(() => {
	Notice.notices.length = 0;
	document.body.innerHTML = '';
	windows = captureWindows();
});
afterEach(() => {
	windows.restore();
	jest.restoreAllMocks();
});

/** A vault synced into "A" whose Destination is now "B". */
async function syncedThenMoved(): Promise<SyncHarness> {
	const h = await makeSyncHarness('A');
	h.server.publish('v1', { 'class/a.md': 'A1', 'class/b.md': 'B1' });
	await h.plugin.syncCompendium();
	h.plugin.settings.compendiumDestinationDirectory = 'B';
	return h;
}

describe('GH #277: the window and turning the plugin off', () => {
	test('open when the plugin is turned off: the window closes and nothing is trashed', async () => {
		const h = await syncedThenMoved();
		await h.plugin.syncCompendium();
		expect(windowTitles()).toEqual([OLD_WINDOW]);
		h.plugin.unload();
		await settle();
		expect(windowTitles()).toEqual([]);
		expect(h.fileManager.trashed).toEqual([]);
		expect(h.vault.text('A/class/a.md')).toBe('A1');
	});

	test('the plugin turned off while the Sync runs: the window does not open afterwards', async () => {
		const h = await syncedThenMoved();
		const save = h.plugin.syncService.beforeManifestSave!;
		h.plugin.syncService.beforeManifestSave = async () => { await save(); h.plugin.unload(); };
		await h.plugin.syncCompendium();
		await settle();
		expect(h.vault.text('B/class/a.md')).toBe('A1'); // the Sync itself finished
		expect(windowTitles()).toEqual([]);
	});
});

describe('GH #146: a migration asked for while the old files are moved to the trash', () => {
	test('it is refused, and the lock is free when the last file is in the trash', async () => {
		const h = await syncedThenMoved();
		await h.plugin.syncCompendium();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const trashFile = h.fileManager.trashFile.bind(h.fileManager);
		const held = jest.spyOn(h.fileManager, 'trashFile').mockImplementation(async (file) => { await gate; await trashFile(file); });
		const plan = jest.spyOn(h.plugin.migrationService, 'plan');
		control('sync.old-root.trash').click();
		await until(() => held.mock.calls.length === 1, 'the first file to be held');
		Notice.notices.length = 0;
		await h.plugin.migrateCompendium();
		expect(plan).not.toHaveBeenCalled();
		expect(windowTitles()).toEqual([]);
		expect(Notice.notices).toEqual([SYNC_BUSY_NOTICE]);
		release();
		await until(() => !h.plugin.syncService.isBusy(), 'the lock to be released');
		expect([...h.fileManager.trashed].sort()).toEqual(['A/class/a.md', 'A/class/b.md']);
	});
});

describe('GH #277: a file edited before a migration that was stopped, then a Destination that already holds a file', () => {
	test('the edited file is counted as maybe edited, and "Move it to trash" leaves it', async () => {
		const h = await makeSyncHarness('A');
		h.server.publish('v1', { 'class/a.md': 'A1' });
		await h.plugin.syncCompendium(); // a real Sync: the manifest carries a release tag
		// a later migration in A moves one file the user had edited, and is stopped
		const pairs = seedLegacyTree(h.vault, 3, 'A');
		for (const pair of pairs) h.vault.setText(`A/${pair.oldRelative}`, 'legacy, WITH MY OWN NOTES');
		let moves = 0;
		h.fileManager.beforeRename = () => { moves++; };
		const run = await h.plugin.migrationService.execute(await h.plugin.migrationService.plan('A'), { writeReportNote: false, shouldAbort: () => moves >= 1 });
		expect([run.aborted, run.migrated.length]).toEqual([true, 1]);
		const edited = run.migrated[0].newRelative;
		// the Destination changes to a folder with a note of the user's own in it
		h.vault.setText('B/Session 1.md', 'my session');
		h.plugin.settings.compendiumDestinationDirectory = 'B';
		h.server.publish('v2', { 'class/a.md': 'A2', [edited]: 'official' });
		await h.plugin.syncCompendium();
		expect(windowTitles()).toEqual([FILES_WINDOW]);
		control('sync.legacy.sync-into').click();
		await until(() => windowTitles().includes(OLD_WINDOW), 'the old folder window');
		expect(document.body.textContent).toContain('moves the one you have not changed');
		expect(document.body.textContent).toContain('The one that may hold changes of yours stays');
		control('sync.old-root.trash').click();
		await until(() => Notice.notices.some((n) => n.includes('to the trash.')), 'the trash to finish');
		expect(h.fileManager.trashed).toEqual(['A/class/a.md']);
		expect(h.vault.text(`A/${edited}`)).toBe('legacy, WITH MY OWN NOTES');
	});
});
