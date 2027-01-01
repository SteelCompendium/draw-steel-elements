// GH #277: after a Sync into a NEW Destination folder, the plugin offers to trash the previous folder's untouched
// compendium files (OldCompendiumFolderModal, main.ts `offerTrashOldRoot`). Driven through the REAL onload() plugin over
// the mock vault, with the window mocked so its callback can be pressed directly.
import DrawSteelAdmonitionPlugin from 'main';
import { App, Notice } from '../../mocks/obsidian';
import { DESTINATION_CHANGED_NOTICE, DESTINATION_REFUSED_NOTICE } from '@model/CompendiumDestination';
import { MIGRATION_BUSY_NOTICE, SYNC_BUSY_NOTICE, type SyncReport } from '@/data/CompendiumSyncService';

jest.mock('@views/OldCompendiumFolderModal', () => ({
	OldCompendiumFolderModal: jest.fn().mockImplementation(() => ({ open: jest.fn() })),
}));
import { OldCompendiumFolderModal } from '@views/OldCompendiumFolderModal';

const flush = async (): Promise<void> => {
	for (let i = 0; i < 5; i++) await Promise.resolve();
};

async function loadedPlugin(destination: string): Promise<DrawSteelAdmonitionPlugin> {
	const plugin = new DrawSteelAdmonitionPlugin(new App() as never, { id: 'draw-steel-elements', version: 'test' } as never);
	await plugin.onload();
	plugin.settings.compendiumDestinationDirectory = destination;
	return plugin;
}

function report(left: SyncReport['leftInOldRoot']): SyncReport {
	return {
		releaseTag: 'v1', created: [], updated: [], unchanged: [], skippedConflicts: [], trashed: [], keptModified: [], keptEdited: [],
		rejectedPaths: [], leftInOldRoot: left,
	};
}
const LEFT = { root: 'DS Compendium', files: { 'class/shadow.md': 'h1', 'kit/panther.md': 'h2' }, maybeEdited: 1 };

/** The arguments the window was opened with, and its "Move them to trash" callback. */
function opened(): { args: unknown[]; trash: () => void } {
	const mock = OldCompendiumFolderModal as unknown as jest.Mock;
	expect(mock).toHaveBeenCalledTimes(1);
	const args = mock.mock.calls[0] as unknown[];
	return { args, trash: args[5] as () => void };
}

beforeEach(() => {
	(OldCompendiumFolderModal as unknown as jest.Mock).mockClear();
	Notice.notices.length = 0;
});
afterEach(() => jest.restoreAllMocks()); // the trashOldRootFiles spies are per test

describe('GH #277: the old compendium folder after a Destination change', () => {
	test('onload wires the hook: a Sync that left files in the old folder opens the window, naming the old folder, the one the Sync went into, and the counts', async () => {
		const plugin = await loadedPlugin('Compendium');
		plugin.syncService.afterSyncLeftOldRoot!(report(LEFT), 'Synced Into');
		const { args } = opened();
		expect(args.slice(1, 5)).toEqual(['DS Compendium', 'Synced Into', 2, 1]);
	});

	test('onload gives the Sync the migration\'s list of moved paths', async () => {
		const plugin = await loadedPlugin('Compendium');
		jest.spyOn(plugin.migrationService, 'movedPaths').mockResolvedValue(['class/shadow.md']);
		expect(await plugin.syncService.movedPaths!()).toEqual(['class/shadow.md']);
	});

	test('the Destination became one that is refused while the window was open: nothing is trashed, and the refusal Notice shows, as for a Sync', async () => {
		const plugin = await loadedPlugin('Compendium');
		const trash = jest.spyOn(plugin.syncService, 'trashOldRootFiles');
		plugin.syncService.afterSyncLeftOldRoot!(report(LEFT), 'Compendium');
		plugin.settings.compendiumDestinationDirectory = '/';
		opened().trash();
		await flush();
		expect(trash).not.toHaveBeenCalled();
		expect(Notice.notices).toEqual([DESTINATION_REFUSED_NOTICE]);
	});

	test('no window when no untouched file is left: a report with only edited ones, or no report', async () => {
		const plugin = await loadedPlugin('Compendium');
		plugin.syncService.afterSyncLeftOldRoot!(report({ root: 'DS Compendium', files: {}, maybeEdited: 2 }), 'Compendium');
		plugin.syncService.afterSyncLeftOldRoot!(report(undefined), 'Compendium');
		expect(OldCompendiumFolderModal).not.toHaveBeenCalled();
	});

	test('"Move them to trash" trashes through the service and says how many', async () => {
		const plugin = await loadedPlugin('Compendium');
		const trash = jest.spyOn(plugin.syncService, 'trashOldRootFiles').mockResolvedValue({ trashed: 2, changed: 0, failed: 0, noCopy: 0 });
		plugin.syncService.afterSyncLeftOldRoot!(report(LEFT), 'Compendium');
		opened().trash();
		await flush();
		expect(trash).toHaveBeenCalledWith(LEFT);
		expect(Notice.notices).toContain('Draw Steel Elements: moved 2 old compendium files from "DS Compendium" to the trash.');
	});

	test('a file changed after the Sync stays, and the Notice says so', async () => {
		const plugin = await loadedPlugin('Compendium');
		jest.spyOn(plugin.syncService, 'trashOldRootFiles').mockResolvedValue({ trashed: 1, changed: 1, failed: 0, noCopy: 0 });
		plugin.syncService.afterSyncLeftOldRoot!(report(LEFT), 'Compendium');
		opened().trash();
		await flush();
		expect(Notice.notices).toContain('Draw Steel Elements: moved 1 old compendium file from "DS Compendium" to the trash. Kept 1 file that changed or moved after the Sync.');
	});

	test('nothing left to move (every file gone or tracked again): the Notice says so instead of "moved 0"', async () => {
		const plugin = await loadedPlugin('Compendium');
		jest.spyOn(plugin.syncService, 'trashOldRootFiles').mockResolvedValue({ trashed: 0, changed: 0, failed: 0, noCopy: 0 });
		plugin.syncService.afterSyncLeftOldRoot!(report(LEFT), 'Compendium');
		opened().trash();
		await flush();
		expect(Notice.notices).toEqual(['Draw Steel Elements: nothing in "DS Compendium" needed moving to the trash.']);
	});

	test('nothing moved because every file was changed after the Sync: the Notice does not say "moved 0"', async () => {
		const plugin = await loadedPlugin('Compendium');
		jest.spyOn(plugin.syncService, 'trashOldRootFiles').mockResolvedValue({ trashed: 0, changed: 2, failed: 0, noCopy: 0 });
		plugin.syncService.afterSyncLeftOldRoot!(report(LEFT), 'Compendium');
		opened().trash();
		await flush();
		expect(Notice.notices).toEqual(['Draw Steel Elements: nothing was moved from "DS Compendium". Kept 2 files that changed or moved after the Sync.']);
	});

	test('a file kept because its new copy is missing is counted in the Notice', async () => {
		const plugin = await loadedPlugin('Compendium');
		jest.spyOn(plugin.syncService, 'trashOldRootFiles').mockResolvedValue({ trashed: 1, changed: 0, failed: 0, noCopy: 1 });
		plugin.syncService.afterSyncLeftOldRoot!(report(LEFT), 'Compendium');
		opened().trash();
		await flush();
		expect(Notice.notices).toEqual(['Draw Steel Elements: moved 1 old compendium file from "DS Compendium" to the trash. Kept 1 file whose new copy in the Destination is missing.']);
	});

	test('a file the trash refused is counted in the Notice', async () => {
		const plugin = await loadedPlugin('Compendium');
		jest.spyOn(plugin.syncService, 'trashOldRootFiles').mockResolvedValue({ trashed: 1, changed: 0, failed: 1, noCopy: 0 });
		plugin.syncService.afterSyncLeftOldRoot!(report(LEFT), 'Compendium');
		opened().trash();
		await flush();
		expect(Notice.notices).toContain('Draw Steel Elements: moved 1 old compendium file from "DS Compendium" to the trash. 1 file could not be moved; see the developer console.');
	});

	test.each(['DS Compendium', 'DS Compendium/', 'ds compendium'])('the Destination set back to the old folder (%j; the last is the same folder on macOS and Windows) while the window was open: nothing is trashed', async (back) => {
		const plugin = await loadedPlugin('Compendium');
		const trash = jest.spyOn(plugin.syncService, 'trashOldRootFiles');
		plugin.syncService.afterSyncLeftOldRoot!(report(LEFT), 'Compendium');
		plugin.settings.compendiumDestinationDirectory = back;
		opened().trash();
		await flush();
		expect(trash).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(DESTINATION_CHANGED_NOTICE);
	});

	test.each([
		['sync', SYNC_BUSY_NOTICE],
		['migrate', MIGRATION_BUSY_NOTICE], // GH #146
	] as const)('another compendium operation running (%s): nothing is trashed, its busy Notice shows, and the window opens again', async (kind, busy) => {
		const plugin = await loadedPlugin('Compendium');
		const trash = jest.spyOn(plugin.syncService, 'trashOldRootFiles');
		const token = plugin.syncService.beginOperation(kind);
		plugin.syncService.afterSyncLeftOldRoot!(report(LEFT), 'Compendium');
		opened().trash();
		plugin.syncService.endOperation(token!); // at once: the Notice still names the operation that refused it
		await flush();
		expect(Notice.notices).toEqual([busy]);
		expect(trash).toHaveBeenCalledTimes(1);
		expect(await trash.mock.results[0].value).toBeNull(); // the service refused: it trashed nothing
		const calls = (OldCompendiumFolderModal as unknown as jest.Mock).mock.calls as unknown[][];
		expect(calls).toHaveLength(2);
		expect(calls[1].slice(1, 5)).toEqual(calls[0].slice(1, 5));
		trash.mockResolvedValue({ trashed: 2, changed: 0, failed: 0, noCopy: 0 });
		(calls[1][5] as () => void)(); // the lock is free now
		await flush();
		expect(trash).toHaveBeenCalledTimes(2);
		expect(Notice.notices[1]).toContain('moved 2 old compendium files');
		expect(calls).toHaveLength(2);
	});
});
