// SC-643 — an empty Destination folder used to make the VAULT ROOT "the compendium folder":
// Sync found a non-empty root folder with no manifest and opened "Existing compendium folder
// found", whose "Move old compendium to trash" choice handed the root to trashFile. Driven
// through the REAL onload() plugin (same makeLoadedPlugin() shape as syncCompendiumBusy.test.ts)
// over the mock vault; both legacy-flow windows are mocked so "no window" is a constructor
// count. Nothing here touches a real vault or the network.
import DrawSteelAdmonitionPlugin from 'main';
import { App, Notice, requestUrl, flushAsync, type FakeVault } from '../../mocks/obsidian';
import { DESTINATION_CHANGED_AFTER_MOVE_NOTICE, DESTINATION_CHANGED_NOTICE, DESTINATION_REFUSED_NOTICE, FOLDER_CHANGED_NOTICE } from '@model/CompendiumDestination';
import type { MigrationPlan } from '@/data/CompendiumMigration';
import { MANIFEST_SCHEMA_VERSION, type CompendiumManifest } from '@/data/manifest';
import { compendiumLikePaths, seedMockCompendiumFolder } from '../../fakes/compendiumLike';

jest.mock('@views/LegacyCompendiumModal', () => ({
	LegacyCompendiumModal: jest.fn().mockImplementation(() => ({ open: jest.fn() })),
}));
jest.mock('@views/CompendiumMigrationModal', () => ({
	CompendiumMigrationModal: jest.fn().mockImplementation(() => ({ open: jest.fn() })),
}));
import { LegacyCompendiumModal } from '@views/LegacyCompendiumModal';
import { CompendiumMigrationModal } from '@views/CompendiumMigrationModal';

const ROOT_FORMS = ['/', '.', './', '//', ' / ', '\\', 'a/..'];
const BLANK_FORMS = ['', ' ', '   ', '\t'];

type VaultFile = { path: string; content: string };

async function makeLoadedPlugin(destination: string): Promise<DrawSteelAdmonitionPlugin> {
	const app = new App();
	(app as unknown as { fileManager: Record<string, jest.Mock> }).fileManager = {
		trashFile: jest.fn(async () => {}),
		renameFile: jest.fn(async () => {}),
	};
	const plugin = new DrawSteelAdmonitionPlugin(
		app as never, { id: 'draw-steel-elements', version: 'test' } as never);
	await plugin.onload();
	plugin.settings.compendiumDestinationDirectory = destination;
	return plugin;
}

/** A vault whose ROOT folder is non-empty and which has no sync manifest: exactly the
 *  precondition under which the bug opened the trash window for the vault root. */
async function seedUserVault(plugin: DrawSteelAdmonitionPlugin): Promise<{ rootFolder: any; files: VaultFile[] }> {
	const vault = plugin.app.vault as unknown as FakeVault;
	const rootFolder = await vault.createFolder('/');
	const seeded = [
		['Welcome.md', 'my welcome note'],
		['Daily/2026-01-01.md', 'a diary entry'],
		['Campaign/Session 1.md', 'session notes'],
	];
	for (const [path, content] of seeded) rootFolder.children.push(vault.setFile(path, content));
	return { rootFolder, files: seeded.map(([path, content]) => ({ path, content })) };
}

/** `sync` without the network: the release "downloads" at once, so the step `sync` runs before its first write (#268: the folder trash) still runs. */
function stubSync(plugin: DrawSteelAdmonitionPlugin) {
	return jest.spyOn(plugin.syncService, 'sync').mockImplementation(async (_options, _token, beforeApply) => {
		await beforeApply?.();
		return null;
	});
}

/** Neither trash path was used: not the vault's own (`vault.trash`), not Obsidian's "Deleted files" one (`fileManager.trashFile`). */
function expectNothingTrashed(plugin: DrawSteelAdmonitionPlugin): void {
	expect((plugin.app.vault as unknown as FakeVault).trashCalls).toEqual([]);
	expect(plugin.app.fileManager.trashFile).not.toHaveBeenCalled();
}

function vaultSnapshot(plugin: DrawSteelAdmonitionPlugin): VaultFile[] {
	const vault = plugin.app.vault as unknown as FakeVault;
	return vault.allFiles()
		.map((f) => ({ path: f.path, content: vault.getContent(f.path) ?? '' }))
		.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** Spies on every vault / file-manager / adapter method that writes, so "no vault write"
 *  is asserted for real rather than inferred. Installed AFTER seeding. */
function spyOnWrites(plugin: DrawSteelAdmonitionPlugin): jest.SpyInstance[] {
	const spies: jest.SpyInstance[] = [];
	const targets: object[] = [plugin.app.vault, (plugin.app.vault as any).adapter, plugin.app.fileManager];
	for (const target of targets) {
		let proto: object | null = target;
		const seen = new Set<string>();
		while (proto && proto !== Object.prototype) {
			for (const name of Object.getOwnPropertyNames(proto)) {
				if (seen.has(name)) continue;
				seen.add(name);
				if (!/^(create|modify|process|delete|rename|copy|trash|write|remove|append)/i.test(name)) continue;
				if (typeof (target as any)[name] !== 'function') continue;
				spies.push(jest.spyOn(target as any, name));
			}
			proto = Object.getPrototypeOf(proto);
		}
	}
	return spies;
}

function stubMigrationPlan(plugin: DrawSteelAdmonitionPlugin): jest.SpyInstance {
	return jest.spyOn(plugin.migrationService, 'plan').mockImplementation(async (root: string) => ({
		root,
		detection: { root, filesInRoot: 1, legacyPaths: 1, newLayoutPaths: 0, isLegacyLayout: false },
		renames: [{
			fromPath: `${root}/old.md`, toPath: `${root}/new/path.md`,
			oldRelative: 'old.md', newRelative: 'new/path.md', modified: false,
		}],
		blocked: [], unmapped: [], alreadyInPlace: [], backupCount: 0, backupFolder: `${root}/.backup`,
	} as MigrationPlan));
}

beforeEach(() => {
	Notice.notices.length = 0;
	(requestUrl as jest.Mock).mockClear();
	(LegacyCompendiumModal as unknown as jest.Mock).mockClear();
	(CompendiumMigrationModal as unknown as jest.Mock).mockClear();
});

describe('SC-643 — Sync with an empty Destination folder (D1)', () => {
	test.each(BLANK_FORMS)('destination %j: no trash window for the vault root, nothing trashed, the sync targets "DS Compendium"', async (destination) => {
		const plugin = await makeLoadedPlugin(destination);
		const { files } = await seedUserVault(plugin);
		const writes = spyOnWrites(plugin);
		const sync = stubSync(plugin);
		const detect = jest.spyOn(plugin.migrationService, 'detect');

		await plugin.syncCompendium();

		expect(LegacyCompendiumModal).not.toHaveBeenCalled();
		expect(CompendiumMigrationModal).not.toHaveBeenCalled();
		expectNothingTrashed(plugin);
		expect(sync).toHaveBeenCalledTimes(1);
		expect(sync.mock.calls[0][0]).toMatchObject({ root: 'DS Compendium' });
		// The migration offer looked at the SAME folder Sync writes to — never at the vault root.
		for (const call of detect.mock.calls) expect(call[0]).toBe('DS Compendium');
		expect(Notice.notices).not.toContain(DESTINATION_REFUSED_NOTICE);
		// Integrity probe: every pre-existing note is still there, byte-for-byte; nothing was written.
		expect(vaultSnapshot(plugin)).toEqual(expect.arrayContaining(files));
		expect(vaultSnapshot(plugin)).toHaveLength(files.length);
		expect(writes.flatMap((s) => s.mock.calls)).toEqual([]);
	});

	test('the stored setting is not rewritten (the field still shows its placeholder)', async () => {
		const plugin = await makeLoadedPlugin('   ');
		await seedUserVault(plugin);
		stubSync(plugin);
		await plugin.syncCompendium();
		expect(plugin.settings.compendiumDestinationDirectory).toBe('   ');
	});

	test('a real "DS Compendium" folder that looks like a compendium, with no manifest, still gets the trash window, for THAT folder; its trash choice moves that folder to .trash (never the root, never trashFile)', async () => {
		const plugin = await makeLoadedPlugin('');
		const { rootFolder } = await seedUserVault(plugin);
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await seedMockCompendiumFolder(vault, 'DS Compendium');
		folder.children.push(vault.setFile('DS Compendium/homebrew.md', 'a note of the user\'s own'));
		const sync = stubSync(plugin);

		await plugin.syncCompendium();
		expect(LegacyCompendiumModal).toHaveBeenCalledTimes(1);
		const [, shownRoot, facts, onChoice] = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0] as
			[unknown, string, { filesInRoot: number; compendiumFiles: number; looksLikeCompendium: boolean }, (trash: boolean) => void];
		expect(shownRoot).toBe('DS Compendium');
		expect(facts).toEqual({ root: 'DS Compendium', filesInRoot: 21, compendiumFiles: 20, looksLikeCompendium: true });

		onChoice(true);
		await flushAsync(3);
		expect(vault.trashCalls).toEqual([{ path: 'DS Compendium', system: false }]);
		expect(plugin.app.fileManager.trashFile).not.toHaveBeenCalled();
		expect(vault.trashCalls.map((c) => c.path)).not.toContain(rootFolder.path);
		expect(sync).toHaveBeenCalledTimes(1);
	});
});

describe('SC-643 — Sync with a Destination folder that is the vault root (D2/D3)', () => {
	test.each(ROOT_FORMS)('destination %j: Notice naming the setting; no sync, no migration, no window, no trash, no vault write', async (destination) => {
		const plugin = await makeLoadedPlugin(destination);
		const { files } = await seedUserVault(plugin);
		const writes = spyOnWrites(plugin);
		const sync = jest.spyOn(plugin.syncService, 'sync');
		const reconcile = jest.spyOn(plugin.migrationService, 'reconcile');
		const detect = jest.spyOn(plugin.migrationService, 'detect');
		const plan = jest.spyOn(plugin.migrationService, 'plan');
		const lookup = jest.spyOn(plugin.app.vault, 'getAbstractFileByPath');

		await plugin.syncCompendium();

		expect(Notice.notices).toContain(DESTINATION_REFUSED_NOTICE);
		expect(DESTINATION_REFUSED_NOTICE).toContain('Destination folder');
		expect(sync).not.toHaveBeenCalled();
		expect(reconcile).not.toHaveBeenCalled();
		expect(detect).not.toHaveBeenCalled();
		expect(plan).not.toHaveBeenCalled();
		expect(lookup).not.toHaveBeenCalled(); // not even a lookup of the root folder
		expect(LegacyCompendiumModal).not.toHaveBeenCalled();
		expect(CompendiumMigrationModal).not.toHaveBeenCalled();
		expectNothingTrashed(plugin);
		expect(requestUrl).not.toHaveBeenCalled();
		expect(plugin.syncService.isBusy()).toBe(false);
		expect(vaultSnapshot(plugin)).toEqual(expect.arrayContaining(files));
		expect(vaultSnapshot(plugin)).toHaveLength(files.length);
		expect(writes.flatMap((s) => s.mock.calls)).toEqual([]);
	});

	test('a destination that climbs out of the vault is refused the same way', async () => {
		const plugin = await makeLoadedPlugin('../elsewhere');
		await seedUserVault(plugin);
		const sync = jest.spyOn(plugin.syncService, 'sync');
		await plugin.syncCompendium();
		expect(Notice.notices).toContain(DESTINATION_REFUSED_NOTICE);
		expect(sync).not.toHaveBeenCalled();
		expect(LegacyCompendiumModal).not.toHaveBeenCalled();
	});

	test('defence in depth: a lookup that hands back the vault root is never offered in the window and never trashed', async () => {
		// Whatever path got a root TFolder this far (a resolver bug, a lying lookup), main.ts
		// itself refuses: no window, no trash.
		const plugin = await makeLoadedPlugin('DS Compendium');
		const { rootFolder } = await seedUserVault(plugin);
		jest.spyOn(plugin.app.vault, 'getAbstractFileByPath').mockReturnValue(rootFolder);
		const sync = stubSync(plugin);

		await plugin.syncCompendium();

		expect(LegacyCompendiumModal).not.toHaveBeenCalled();
		expectNothingTrashed(plugin);
		expect(sync).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(DESTINATION_REFUSED_NOTICE);
	});

	test('defence in depth at the trash site: a window answered after its folder turned out to be the root trashes nothing', async () => {
		const plugin = await makeLoadedPlugin('');
		await seedUserVault(plugin);
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await seedMockCompendiumFolder(vault, 'DS Compendium');
		const sync = stubSync(plugin);
		await plugin.syncCompendium();
		const onChoice = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0][3] as (trash: boolean) => void;

		folder.path = '/'; // the captured folder is (somehow) the vault root by the time the user answers
		onChoice(true);
		await flushAsync(3);

		expectNothingTrashed(plugin);
		expect(sync).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(DESTINATION_REFUSED_NOTICE);
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test('a setting changed to the vault root while the window sits open: answering it trashes nothing', async () => {
		const plugin = await makeLoadedPlugin('');
		await seedUserVault(plugin);
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await seedMockCompendiumFolder(vault, 'DS Compendium');
		const sync = stubSync(plugin);
		await plugin.syncCompendium();
		const onChoice = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0][3] as (trash: boolean) => void;

		plugin.settings.compendiumDestinationDirectory = '/';
		onChoice(true);
		await flushAsync(3);

		expectNothingTrashed(plugin);
		expect(sync).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(DESTINATION_REFUSED_NOTICE);
	});
});

describe('SC-643 — the Migrate compendium command', () => {
	test.each(BLANK_FORMS)('destination %j: plans the migration for "DS Compendium", never the vault root', async (destination) => {
		const plugin = await makeLoadedPlugin(destination);
		await seedUserVault(plugin);
		const plan = stubMigrationPlan(plugin);

		await plugin.migrateCompendium();

		expect(plan).toHaveBeenCalledTimes(1);
		expect(plan.mock.calls[0][0]).toBe('DS Compendium');
		expect(CompendiumMigrationModal).toHaveBeenCalledTimes(1);
		expect(((CompendiumMigrationModal as unknown as jest.Mock).mock.calls[0][1] as MigrationPlan).root).toBe('DS Compendium');
		expect(Notice.notices).not.toContain(DESTINATION_REFUSED_NOTICE);
	});

	test.each(ROOT_FORMS)('destination %j: Notice naming the setting; no plan, no window, no state write, no vault write', async (destination) => {
		const plugin = await makeLoadedPlugin(destination);
		const { files } = await seedUserVault(plugin);
		const writes = spyOnWrites(plugin);
		const plan = stubMigrationPlan(plugin);
		const markSettled = jest.spyOn(plugin.migrationService, 'markSettled');
		const markDeclined = jest.spyOn(plugin.migrationService, 'markDeclined');

		await plugin.migrateCompendium();

		expect(Notice.notices).toContain(DESTINATION_REFUSED_NOTICE);
		expect(plan).not.toHaveBeenCalled();
		expect(markSettled).not.toHaveBeenCalled();
		expect(markDeclined).not.toHaveBeenCalled();
		expect(CompendiumMigrationModal).not.toHaveBeenCalled();
		expectNothingTrashed(plugin);
		expect(vaultSnapshot(plugin)).toHaveLength(files.length);
		expect(vaultSnapshot(plugin)).toEqual(expect.arrayContaining(files));
		expect(writes.flatMap((s) => s.mock.calls)).toEqual([]);
	});
});

describe('SC-643 (review L1) — the Destination folder changed to ANOTHER real folder while the window is open', () => {
	test.each([true, false])('answering the window (trash=%s) does nothing: no trash, no sync, no write, every file byte-identical, a Notice says to run Sync again', async (trash) => {
		const plugin = await makeLoadedPlugin('');
		await seedUserVault(plugin);
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await seedMockCompendiumFolder(vault, 'DS Compendium');
		const notes = await vault.createFolder('Notes');
		notes.children.push(vault.setFile('Notes/Welcome.md', 'my notes folder'));
		const sync = stubSync(plugin);
		await plugin.syncCompendium(); // the window offers "DS Compendium"
		expect(LegacyCompendiumModal).toHaveBeenCalledTimes(1);
		const [, shownRoot, , onChoice] = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0] as
			[unknown, string, unknown, (trash: boolean) => void];
		expect(shownRoot).toBe('DS Compendium');
		const before = vaultSnapshot(plugin);
		const writes = spyOnWrites(plugin);
		Notice.notices.length = 0;

		plugin.settings.compendiumDestinationDirectory = 'Notes';
		onChoice(trash);
		await flushAsync(3);

		expectNothingTrashed(plugin);
		expect(sync).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(DESTINATION_CHANGED_NOTICE);
		expect(vaultSnapshot(plugin)).toEqual(before);
		expect(writes.flatMap((spy) => spy.mock.calls)).toEqual([]);
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test('the same folder spelled differently ("DS Compendium/") is still the same folder: the answer goes through', async () => {
		const plugin = await makeLoadedPlugin('');
		await seedUserVault(plugin);
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await seedMockCompendiumFolder(vault, 'DS Compendium');
		const sync = stubSync(plugin);
		await plugin.syncCompendium();
		const onChoice = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0][3] as (trash: boolean) => void;

		plugin.settings.compendiumDestinationDirectory = ' DS Compendium/ ';
		onChoice(true);
		await flushAsync(3);

		expect((plugin.app.vault as unknown as FakeVault).trashCalls).toEqual([{ path: folder.path, system: false }]);
		expect(plugin.app.fileManager.trashFile).not.toHaveBeenCalled();
		expect(sync).toHaveBeenCalledTimes(1);
		expect(Notice.notices).not.toContain(DESTINATION_CHANGED_NOTICE);
	});
});

// SC-653 (review LOW-1) — the window describes the folder as it was when it opened. At the trash click the folder is looked at again.
describe('SC-653 (review LOW-1) — the folder changed while the trash window was open', () => {
	async function openTrashWindow() {
		const plugin = await makeLoadedPlugin('');
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await seedMockCompendiumFolder(vault, 'DS Compendium');
		const sync = stubSync(plugin);
		await plugin.syncCompendium();
		expect(LegacyCompendiumModal).toHaveBeenCalledTimes(1);
		const [, , facts, onChoice] = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0] as
			[unknown, string, { filesInRoot: number; compendiumFiles: number }, (trash: boolean) => void];
		expect(facts).toMatchObject({ filesInRoot: 20, compendiumFiles: 20 }); // "All of them look like compendium files"
		Notice.notices.length = 0;
		return { plugin, vault, folder, sync, onChoice };
	}

	test('files of the user\'s arrive while the window is open: the click trashes nothing and syncs nothing, and a Notice says to run Sync again', async () => {
		const { plugin, vault, folder, sync, onChoice } = await openTrashWindow();
		for (let i = 0; i < 200; i++) folder.children.push(vault.setFile(`DS Compendium/Mine/note-${i}.md`, `mine ${i}`));
		const before = vaultSnapshot(plugin);

		onChoice(true);
		await flushAsync(3);

		expectNothingTrashed(plugin);
		expect(sync).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(FOLDER_CHANGED_NOTICE);
		expect(vaultSnapshot(plugin)).toEqual(before);
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test('the folder is renamed while the window is open (Obsidian moves the captured folder in place): the click trashes nothing, not even the renamed folder', async () => {
		const { plugin, vault, folder, sync, onChoice } = await openTrashWindow();
		folder.path = 'Kept Compendium';
		const before = vaultSnapshot(plugin);

		onChoice(true);
		await flushAsync(3);

		expectNothingTrashed(plugin);
		expect(sync).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(FOLDER_CHANGED_NOTICE);
		expect(vaultSnapshot(plugin)).toEqual(before);
		expect(vault.trashCalls).toEqual([]);
	});

	test('the folder is renamed away AND another folder is created at the old path while the window is open: the click trashes neither (the captured folder is not the one at that path now)', async () => {
		const { plugin, vault, folder, sync, onChoice } = await openTrashWindow();
		folder.path = 'Kept Compendium'; // Obsidian moves the captured folder in place on a rename
		const newcomer = await vault.createFolder('DS Compendium'); // a different folder now sits at the path the window named
		expect(newcomer).not.toBe(folder);
		// the files are still counted under that path, so the path lookup and the re-assessment alone would both pass
		expect(plugin.migrationService.assessFolder('DS Compendium')).toMatchObject({ looksLikeCompendium: true, filesInRoot: 20 });
		const before = vaultSnapshot(plugin);

		onChoice(true);
		await flushAsync(3);

		expectNothingTrashed(plugin);
		expect(sync).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(FOLDER_CHANGED_NOTICE);
		expect(vaultSnapshot(plugin)).toEqual(before);
	});

	test('the folder lost compendium files and no longer looks like a compendium: the trash is refused the same way', async () => {
		const { plugin, vault, folder, sync, onChoice } = await openTrashWindow();
		for (const child of folder.children.slice(0, 5)) await vault.delete(child as never);

		onChoice(true);
		await flushAsync(3);

		expectNothingTrashed(plugin);
		expect(sync).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(FOLDER_CHANGED_NOTICE);
	});

	test('"Keep everything" is not affected: the answer still syncs into the changed folder', async () => {
		const { plugin, vault, folder, sync, onChoice } = await openTrashWindow();
		for (let i = 0; i < 5; i++) folder.children.push(vault.setFile(`DS Compendium/Mine/n-${i}.md`, 'mine'));
		onChoice(false);
		await flushAsync(3);
		expect(sync).toHaveBeenCalledTimes(1);
		expectNothingTrashed(plugin);
		expect(Notice.notices).not.toContain(FOLDER_CHANGED_NOTICE);
	});
});

describe('SC-643 (review L2) — the migration window\'s callbacks and offerMigration refuse the vault root themselves', () => {
	async function openMigrationWindow() {
		const plugin = await makeLoadedPlugin('');
		await seedUserVault(plugin);
		stubMigrationPlan(plugin);
		await plugin.migrateCompendium();
		expect(CompendiumMigrationModal).toHaveBeenCalledTimes(1);
		const callbacks = (CompendiumMigrationModal as unknown as jest.Mock).mock.calls[0][2] as
			{ syncAnyway: () => void; syncAfter: (report: unknown) => void };
		return { plugin, callbacks };
	}
	const report = { aborted: false, migrated: [], remaining: 0, reportNotePath: null };

	test('syncAnyway after the setting was changed to the vault root: Notice, no markSettled, no sync, lock released', async () => {
		const { plugin, callbacks } = await openMigrationWindow();
		const sync = stubSync(plugin);
		const markSettled = jest.spyOn(plugin.migrationService, 'markSettled');
		Notice.notices.length = 0;

		plugin.settings.compendiumDestinationDirectory = '/';
		callbacks.syncAnyway();
		await flushAsync(3);

		expect(Notice.notices).toContain(DESTINATION_REFUSED_NOTICE);
		expect(markSettled).not.toHaveBeenCalled();
		expect(sync).not.toHaveBeenCalled();
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test('syncAfter after the setting was changed to the vault root: Notice, no sync', async () => {
		const { plugin, callbacks } = await openMigrationWindow();
		const sync = stubSync(plugin);
		Notice.notices.length = 0;

		plugin.settings.compendiumDestinationDirectory = '.';
		callbacks.syncAfter(report);
		await flushAsync(3);

		expect(Notice.notices).toContain(DESTINATION_REFUSED_NOTICE);
		expect(sync).not.toHaveBeenCalled();
	});

	test('#278: syncAnyway after the setting was changed to another folder: Notice, nothing settled, adopted or synced, lock released', async () => {
		const { plugin, callbacks } = await openMigrationWindow();
		const sync = stubSync(plugin);
		const markSettled = jest.spyOn(plugin.migrationService, 'markSettled');
		const reconcile = jest.spyOn(plugin.migrationService, 'reconcile');
		Notice.notices.length = 0;

		plugin.settings.compendiumDestinationDirectory = 'Other Folder';
		callbacks.syncAnyway();
		await flushAsync(3);

		expect(Notice.notices).toEqual([DESTINATION_CHANGED_NOTICE]);
		expect(markSettled).not.toHaveBeenCalled();
		expect(reconcile).not.toHaveBeenCalled();
		expect(sync).not.toHaveBeenCalled();
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test('#278: syncAfter after the setting was changed to another folder: the run is announced, a Notice says only that nothing was synced, no sync', async () => {
		const { plugin, callbacks } = await openMigrationWindow();
		const sync = stubSync(plugin);
		const reconcile = jest.spyOn(plugin.migrationService, 'reconcile');
		Notice.notices.length = 0;

		plugin.settings.compendiumDestinationDirectory = 'Other Folder';
		callbacks.syncAfter(report);
		await flushAsync(3);

		expect(Notice.notices).toHaveLength(2);
		expect(Notice.notices[0]).toContain('moved to the 7.0.0 layout');
		expect(Notice.notices[1]).toBe(DESTINATION_CHANGED_AFTER_MOVE_NOTICE);
		expect(reconcile).not.toHaveBeenCalled();
		expect(sync).not.toHaveBeenCalled();
	});

	test('#278: the same folder spelled differently is still the same folder: both buttons sync', async () => {
		const { plugin, callbacks } = await openMigrationWindow();
		const sync = stubSync(plugin);

		plugin.settings.compendiumDestinationDirectory = ' DS Compendium/ ';
		callbacks.syncAfter(report);
		await flushAsync(3);
		expect(sync).toHaveBeenCalledTimes(1);
		callbacks.syncAnyway();
		await flushAsync(3);

		expect(sync).toHaveBeenCalledTimes(2);
		for (const call of sync.mock.calls) expect(call[0]).toMatchObject({ root: 'DS Compendium' });
	});

	test('syncAfter / syncAnyway with the setting unchanged still sync the resolved folder (the guard is not a blanket refusal)', async () => {
		const { plugin, callbacks } = await openMigrationWindow();
		const sync = stubSync(plugin);

		const begin = jest.spyOn(plugin.syncService, 'beginOperation');
		callbacks.syncAfter(report);
		await flushAsync(3); // let syncAfter release the busy lock first: syncAnyway is refused otherwise (GH #146)
		callbacks.syncAnyway();
		await flushAsync(3);

		expect(sync).toHaveBeenCalledTimes(2);
		for (const call of sync.mock.calls) expect(call[0]).toMatchObject({ root: 'DS Compendium' });
		// each hands over the lock it holds, or `sync` would refuse it (GH #146), and releases it afterwards
		expect(sync.mock.calls.map((call) => call[1])).toEqual(begin.mock.results.map((result) => result.value));
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test.each(['', '/', '.', '..'])('offerMigration(%j) called directly: Notice, no plan, no window, no state write', async (root) => {
		const plugin = await makeLoadedPlugin('DS Compendium');
		await seedUserVault(plugin);
		const plan = stubMigrationPlan(plugin);
		const markSettled = jest.spyOn(plugin.migrationService, 'markSettled');
		const markDeclined = jest.spyOn(plugin.migrationService, 'markDeclined');
		Notice.notices.length = 0;

		await (plugin as unknown as { offerMigration(root: string): Promise<void> }).offerMigration(root);

		expect(Notice.notices).toContain(DESTINATION_REFUSED_NOTICE);
		expect(plan).not.toHaveBeenCalled();
		expect(markSettled).not.toHaveBeenCalled();
		expect(markDeclined).not.toHaveBeenCalled();
		expect(CompendiumMigrationModal).not.toHaveBeenCalled();
	});
});

// SC-706 — a manifest written for ANOTHER Destination counts as "no manifest" for the first-sync check of
// the NEW folder: vault-root refusal, the migration offer and the "Existing compendium folder found" window
// (when the new folder holds files). An empty or absent new folder, or the same folder, syncs as before.
describe('SC-706 — Sync after the Destination folder was changed', () => {
	const manifestFor = (root: string): CompendiumManifest => ({
		schemaVersion: MANIFEST_SCHEMA_VERSION, source: 'SteelCompendium/data-unified', releaseTag: 'v1',
		locale: 'en', format: 'md-dse', root, syncedAt: '2026-06-01T00:00:00.000Z', files: { 'class/shadow.md': 'abc' },
	});
	/** A loaded plugin whose last sync went to "DS Compendium", now pointed at "Notes". */
	async function changedDestination(newFolderFiles: Record<string, string> | null, manifestRoot = 'DS Compendium') {
		const plugin = await makeLoadedPlugin('Notes');
		const vault = plugin.app.vault as unknown as FakeVault;
		if (newFolderFiles !== null) {
			const folder = await vault.createFolder('Notes');
			for (const [path, content] of Object.entries(newFolderFiles)) folder.children.push(vault.setFile(path, content));
		}
		jest.spyOn(plugin.manifestStore, 'load').mockResolvedValue(manifestFor(manifestRoot));
		const sync = stubSync(plugin);
		return { plugin, sync };
	}

	test('the new folder holds files: the window opens for THAT folder (here the no-trash "This folder already has files" kind: they are the user\'s notes), and nothing is synced or written before a choice', async () => {
		const { plugin, sync } = await changedDestination({ 'Notes/class/shadow.md': 'my own notes', 'Notes/Session 1.md': 'my session notes' });
		const writes = spyOnWrites(plugin);
		const before = vaultSnapshot(plugin);

		await plugin.syncCompendium();

		expect(LegacyCompendiumModal).toHaveBeenCalledTimes(1);
		expect((LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0][1]).toBe('Notes');
		expect((LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0][2]).toMatchObject({ filesInRoot: 2, compendiumFiles: 1, looksLikeCompendium: false }); // `class/shadow.md` is a real compendium path: one hit is not 20
		expect(sync).not.toHaveBeenCalled();
		expect(writes.flatMap((spy) => spy.mock.calls)).toEqual([]);
		expect(vaultSnapshot(plugin)).toEqual(before);
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test('the new folder does not exist yet: syncs with no window, as a first sync would', async () => {
		const { plugin, sync } = await changedDestination(null);
		await plugin.syncCompendium();
		expect(LegacyCompendiumModal).not.toHaveBeenCalled();
		expect(CompendiumMigrationModal).not.toHaveBeenCalled();
		expect(sync).toHaveBeenCalledTimes(1);
		expect(sync.mock.calls[0][0]).toMatchObject({ root: 'Notes' });
	});

	test('the new folder exists but is empty: syncs with no window', async () => {
		const { plugin, sync } = await changedDestination({});
		await plugin.syncCompendium();
		expect(LegacyCompendiumModal).not.toHaveBeenCalled();
		expect(sync).toHaveBeenCalledTimes(1);
		expect(sync.mock.calls[0][0]).toMatchObject({ root: 'Notes' });
	});

	test('the manifest names the SAME folder (spelled with a trailing slash): no window, the sync goes straight through', async () => {
		const plugin = await makeLoadedPlugin('DS Compendium');
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await vault.createFolder('DS Compendium');
		folder.children.push(vault.setFile('DS Compendium/class/shadow.md', 'managed'));
		jest.spyOn(plugin.manifestStore, 'load').mockResolvedValue(manifestFor('DS Compendium/'));
		const sync = stubSync(plugin);

		await plugin.syncCompendium();

		expect(LegacyCompendiumModal).not.toHaveBeenCalled();
		expect(sync).toHaveBeenCalledTimes(1);
	});

	test('defence in depth: a lookup that hands back the vault root for a changed Destination is refused too (no window, no sync)', async () => {
		const plugin = await makeLoadedPlugin('Notes');
		const { rootFolder } = await seedUserVault(plugin);
		jest.spyOn(plugin.app.vault, 'getAbstractFileByPath').mockReturnValue(rootFolder);
		jest.spyOn(plugin.manifestStore, 'load').mockResolvedValue(manifestFor('DS Compendium'));
		const sync = stubSync(plugin);
		await plugin.syncCompendium();
		expect(Notice.notices).toContain(DESTINATION_REFUSED_NOTICE);
		expect(LegacyCompendiumModal).not.toHaveBeenCalled();
		expect(sync).not.toHaveBeenCalled();
	});

	test('the changed-Destination window follows the first-sync migration offer: a legacy-layout new folder opens the migration window, not a sync', async () => {
		const { plugin, sync } = await changedDestination({ 'Notes/old.md': 'x' });
		jest.spyOn(plugin.migrationService, 'detect').mockReturnValue(
			{ root: 'Notes', filesInRoot: 1, legacyPaths: 1, newLayoutPaths: 0, isLegacyLayout: true });
		stubMigrationPlan(plugin);
		await plugin.syncCompendium();
		expect(CompendiumMigrationModal).toHaveBeenCalledTimes(1);
		expect(LegacyCompendiumModal).not.toHaveBeenCalled();
		expect(sync).not.toHaveBeenCalled();
	});

	// SC-653 (D6): the same decision on this entry path. The compendium paths are counted relative to the Destination, so the folder the compendium
	// lives in is not a compendium of its PARENT.
	test('SC-653: moving the Destination up to the PARENT of the old compendium folder (Notes/DS Compendium -> Notes): the window has no trash button for "Notes", and answering it trashes nothing', async () => {
		const files: Record<string, string> = { 'Notes/Session 1.md': 'my session notes', 'Notes/Daily/2026-01-01.md': 'a diary entry' };
		for (const rel of compendiumLikePaths(25)) files[`Notes/DS Compendium/${rel}`] = 'the old compendium';
		const { plugin, sync } = await changedDestination(files, 'Notes/DS Compendium');
		const vault = plugin.app.vault as unknown as FakeVault;

		await plugin.syncCompendium();

		expect(LegacyCompendiumModal).toHaveBeenCalledTimes(1);
		const [, shownRoot, facts, onChoice] = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0] as
			[unknown, string, { filesInRoot: number; looksLikeCompendium: boolean }, (trash: boolean) => void];
		expect(shownRoot).toBe('Notes');
		expect(facts).toMatchObject({ filesInRoot: 27, compendiumFiles: 0, looksLikeCompendium: false });
		expect(sync).not.toHaveBeenCalled();
		onChoice(true); // the window cannot send this; if it ever did, the folder is still not trashed
		await flushAsync(3);
		expectNothingTrashed(plugin);
		expect(vault.getContent('Notes/Session 1.md')).toBe('my session notes');
	});

	test('SC-653: a changed Destination folder that LOOKS like a compendium gets the trash window, and its trash choice moves exactly that folder to .trash', async () => {
		const plugin = await makeLoadedPlugin('Compendium');
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await seedMockCompendiumFolder(vault, 'Compendium');
		jest.spyOn(plugin.manifestStore, 'load').mockResolvedValue(manifestFor('DS Compendium'));
		const sync = stubSync(plugin);

		await plugin.syncCompendium();

		const [, shownRoot, facts, onChoice] = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0] as
			[unknown, string, { looksLikeCompendium: boolean }, (trash: boolean) => void];
		expect(shownRoot).toBe('Compendium');
		expect(facts.looksLikeCompendium).toBe(true);
		onChoice(true);
		await flushAsync(3);
		expect(vault.trashCalls).toEqual([{ path: folder.path, system: false }]);
		expect(plugin.app.fileManager.trashFile).not.toHaveBeenCalled();
		expect(sync).toHaveBeenCalledTimes(1);
	});
});

// SC-653 / SC-701 — what the first-sync check does with a folder that holds files, for the no-manifest entry path.
describe('SC-653 — the first sync into a folder that holds files', () => {
	test('a folder of the user\'s own notes gets the window WITHOUT a trash choice; "Sync into" syncs into it, nothing is trashed', async () => {
		const plugin = await makeLoadedPlugin('');
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await vault.createFolder('DS Compendium');
		folder.children.push(vault.setFile('DS Compendium/homebrew.md', 'not a compendium file'));
		const sync = stubSync(plugin);

		await plugin.syncCompendium();

		expect(LegacyCompendiumModal).toHaveBeenCalledTimes(1);
		const [, shownRoot, facts, onChoice] = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0] as
			[unknown, string, { looksLikeCompendium: boolean; filesInRoot: number }, (trash: boolean) => void];
		expect(shownRoot).toBe('DS Compendium');
		expect(facts).toMatchObject({ filesInRoot: 1, compendiumFiles: 0, looksLikeCompendium: false });
		expect(sync).not.toHaveBeenCalled();

		onChoice(false); // "Sync into": the same call "Keep everything" makes
		await flushAsync(3);
		expect(sync).toHaveBeenCalledTimes(1);
		expectNothingTrashed(plugin);
		expect(vault.getContent('DS Compendium/homebrew.md')).toBe('not a compendium file');
	});

	test('defence in depth: even a "trash" answer to the no-trash window trashes nothing', async () => {
		const plugin = await makeLoadedPlugin('');
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await vault.createFolder('DS Compendium');
		folder.children.push(vault.setFile('DS Compendium/homebrew.md', 'not a compendium file'));
		stubSync(plugin);
		await plugin.syncCompendium();
		const onChoice = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0][3] as (trash: boolean) => void;

		onChoice(true);
		await flushAsync(3);

		expectNothingTrashed(plugin);
		expect(vault.getContent('DS Compendium/homebrew.md')).toBe('not a compendium file');
	});

	test('SC-701: a folder that holds only EMPTY subfolders counts as empty: no window, the sync runs', async () => {
		const plugin = await makeLoadedPlugin('');
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await vault.createFolder('DS Compendium');
		folder.children.push(await vault.createFolder('DS Compendium/class'), await vault.createFolder('DS Compendium/rule'));
		const sync = stubSync(plugin);

		await plugin.syncCompendium();

		expect(LegacyCompendiumModal).not.toHaveBeenCalled();
		expect(sync).toHaveBeenCalledTimes(1);
		expect(sync.mock.calls[0][0]).toMatchObject({ root: 'DS Compendium' });
	});

	test('SC-701, changed Destination: a new folder that holds only empty subfolders syncs with no window too', async () => {
		const plugin = await makeLoadedPlugin('Notes');
		const vault = plugin.app.vault as unknown as FakeVault;
		const folder = await vault.createFolder('Notes');
		folder.children.push(await vault.createFolder('Notes/old'));
		jest.spyOn(plugin.manifestStore, 'load').mockResolvedValue({
			schemaVersion: MANIFEST_SCHEMA_VERSION, source: 'SteelCompendium/data-unified', releaseTag: 'v1', locale: 'en', format: 'md-dse',
			root: 'DS Compendium', syncedAt: '2026-06-01T00:00:00.000Z', files: {},
		});
		const sync = stubSync(plugin);

		await plugin.syncCompendium();

		expect(LegacyCompendiumModal).not.toHaveBeenCalled();
		expect(sync).toHaveBeenCalledTimes(1);
		expect(sync.mock.calls[0][0]).toMatchObject({ root: 'Notes' });
	});
});
