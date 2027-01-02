// SC-441 — defects the survey of the compendium Sync / migration surface found, pinned so they cannot be forgotten. Each open
// defect is TWO tests: a plain one that states what the code does today (so the repro is proven to reach the
// defect, and a later fix breaks it loudly), and a `test.failing` that encodes the CORRECT behaviour and asserts only what any fix must satisfy,
// never a specific design. When a ticket is fixed: delete the plain test, drop `.failing`.
// Each defect's describe title carries its ticket (SC-441 ledger O13); a fixer flips the pair when the ticket lands.
// SC-357, SC-653, SC-694, SC-695, SC-696, SC-697, SC-698, SC-699, SC-700, SC-701 and SC-706 are fixed: their pairs became plain tests (below).
import { Notice } from '../../mocks/obsidian';
import { DESTINATION_REFUSED_NOTICE } from '@model/CompendiumDestination';
import {
	MANIFEST_PATH, captureWindows, control, makeSyncHarness, pressEscape, seedCompendiumLikeTree, seedLegacyTree, settle, treeOf, until, windowTitles,
} from '../../fakes/syncHarness';
import { migrationMap } from '@/data/CompendiumMigration';
import { MIGRATION_BUSY_NOTICE, SYNC_BUSY_NOTICE } from '@/data/CompendiumSyncService';

const ROOT = 'DS Compendium';
const LEGACY_WINDOW = 'Existing compendium folder found';
const FILES_WINDOW = 'This folder already has files in it';
const MIGRATION_PREVIEW = 'Move your compendium to the 7.0.0 layout';
const notices = (): string => Notice.notices.join('\n');
const everyFileHolds = (tree: Record<string, string>, text: string): boolean => Object.values(tree).some((v) => v === text);

let windows: ReturnType<typeof captureWindows>;
beforeEach(() => {
	Notice.notices.length = 0;
	document.body.innerHTML = '';
	windows = captureWindows();
	jest.spyOn(console, 'error').mockImplementation(() => {});
	jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	windows.restore();
	jest.restoreAllMocks();
});

// ---------- SC-694 (High) — fixed
// A Sync used to overwrite a compendium file the user edited, with no copy and no warning, whenever its bytes differed from the release. Now Sync never
// writes a note whose bytes differ from the hash recorded at install: it keeps it, names it in a Notice (and the console) when the release changed it,
// and says how to get the release text (delete the note and Sync again).
describe('SC-694 a Sync keeps a compendium file the user edited', () => {
	const EDIT = 'A1 + the user\'s own edit';
	async function arrange(files: Record<string, string> = { 'class/a.md': 'A1', 'rule/b.md': 'B1' }, v2: Record<string, string> = { 'class/a.md': 'A2', 'rule/b.md': 'B1' }) {
		const h = await makeSyncHarness();
		h.server.publish('v1', files);
		await h.plugin.syncCompendium();
		h.vault.setText(`${ROOT}/class/a.md`, EDIT);
		h.server.publish('v2', v2);
		Notice.notices.length = 0;
		await h.plugin.syncCompendium();
		return h;
	}
	test('the user\'s edit survives in place and the Notice says one note was kept', async () => {
		const h = await arrange();
		expect(h.vault.text(`${ROOT}/class/a.md`)).toBe(EDIT);
		expect(everyFileHolds(treeOf(h.vault), EDIT)).toBe(true);
		expect(notices()).toContain('compendium v2 synced \u2014 0 new, 0 updated, 0 removed, 1 kept (you edited it).');
		expect(notices()).toContain('kept 1 compendium note you edited (a). The new release changed it. To get the new version, delete the note and Sync again.');
		expect(notices()).not.toContain('skipped to protect your changes');
	});
	test('the full list goes to the console under its own key', async () => {
		await arrange();
		const calls = (console.warn as jest.Mock).mock.calls;
		expect(calls.some((c) => JSON.stringify(c[1]) === JSON.stringify({ keptEditedNotes: ['class/a.md'] }))).toBe(true);
	});
	test('an edited note the release did NOT change is not reported: no kept count, no kept Notice', async () => {
		const h = await arrange({ 'class/a.md': 'A1', 'rule/b.md': 'B1' }, { 'class/a.md': 'A1', 'rule/b.md': 'B2' });
		expect(h.vault.text(`${ROOT}/class/a.md`)).toBe(EDIT);
		expect(notices()).toContain('1 updated');
		expect(notices()).not.toContain('kept');
	});
	test('two kept notes are named in a plural Notice; the singular wording is not used', async () => {
		const h = await makeSyncHarness();
		h.server.publish('v1', { 'class/panther.md': 'P1', 'rule/goblin warrior.md': 'G1' });
		await h.plugin.syncCompendium();
		h.vault.setText(`${ROOT}/class/panther.md`, 'P1 mine');
		h.vault.setText(`${ROOT}/rule/goblin warrior.md`, 'G1 mine');
		h.server.publish('v2', { 'class/panther.md': 'P2', 'rule/goblin warrior.md': 'G2' });
		Notice.notices.length = 0;
		await h.plugin.syncCompendium();
		expect(notices()).toContain('2 kept (you edited them)');
		expect(notices()).toContain('kept 2 compendium notes you edited (panther, goblin warrior). The new release changed them.');
	});
	test('more than five kept notes: the first five are named, then "and N more"; the console holds all of them', async () => {
		const h = await makeSyncHarness();
		const names = ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'];
		h.server.publish('v1', Object.fromEntries(names.map((n) => [`rule/${n}.md`, `${n} v1`])));
		await h.plugin.syncCompendium();
		for (const n of names) h.vault.setText(`${ROOT}/rule/${n}.md`, `${n} mine`);
		h.server.publish('v2', Object.fromEntries(names.map((n) => [`rule/${n}.md`, `${n} v2`])));
		Notice.notices.length = 0;
		await h.plugin.syncCompendium();
		expect(notices()).toContain('kept 7 compendium notes you edited (n1, n2, n3, n4, n5 and 2 more).');
		const calls = (console.warn as jest.Mock).mock.calls;
		expect(calls.some((c) => (c[1] as { keptEditedNotes?: string[] })?.keptEditedNotes?.length === 7)).toBe(true);
	});
	test('kept notes that share a name grow by parent folders until each is unique; a name that is alone stays short; the console list holds the sorted full paths', async () => {
		const h = await makeSyncHarness();
		const paths = [
			'feature/fury/level-2/perk.md', 'feature/summoner/level-2/perk.md', // collide at parent/name
			'perk/level-1/skill.md', 'perk/level-10/skill.md', // collide at 1 folder, unique at 2
			'a/b/c/deep.md', 'x/b/c/deep.md', 'a/y/c/deep.md', // three-deep collision
			'kit/panther.md',
		];
		h.server.publish('v1', Object.fromEntries(paths.map((p) => [p, `${p} v1`])));
		await h.plugin.syncCompendium();
		for (const p of paths) h.vault.setText(`${ROOT}/${p}`, `${p} mine`);
		h.server.publish('v2', Object.fromEntries(paths.map((p) => [p, `${p} v2`])));
		Notice.notices.length = 0;
		await h.plugin.syncCompendium();
		// sorted by path: a/b/c/deep, a/y/c/deep, feature/fury/..., feature/summoner/..., kit/panther, perk/level-1/skill, perk/level-10/skill, x/b/c/deep
		expect(notices()).toContain('kept 8 compendium notes you edited (a/b/c/deep, y/c/deep, fury/level-2/perk, summoner/level-2/perk, panther and 3 more).');
		const warned = (console.warn as jest.Mock).mock.calls.map((c) => c[1] as { keptEditedNotes?: string[] }).find((o) => o?.keptEditedNotes !== undefined);
		expect(warned!.keptEditedNotes).toEqual([...paths].sort());
	});
	test('the shortest unique suffix is shown for every collision shape (five names, no "more")', async () => {
		const h = await makeSyncHarness();
		const paths = ['feature/fury/level-2/perk.md', 'feature/summoner/level-2/perk.md', 'perk/level-1/skill.md', 'perk/level-10/skill.md', 'kit/panther.md'];
		h.server.publish('v1', Object.fromEntries(paths.map((p) => [p, `${p} v1`])));
		await h.plugin.syncCompendium();
		for (const p of paths) h.vault.setText(`${ROOT}/${p}`, `${p} mine`);
		h.server.publish('v2', Object.fromEntries(paths.map((p) => [p, `${p} v2`])));
		Notice.notices.length = 0;
		await h.plugin.syncCompendium();
		expect(notices()).toContain('(fury/level-2/perk, summoner/level-2/perk, panther, level-1/skill, level-10/skill).');
	});
	test('the user deletes the kept note and Syncs again: it comes back at the release text', async () => {
		const h = await arrange();
		h.vault.files.delete(`${ROOT}/class/a.md`);
		Notice.notices.length = 0;
		await h.plugin.syncCompendium();
		expect(h.vault.text(`${ROOT}/class/a.md`)).toBe('A2');
		expect(notices()).toContain('1 new');
	});
});

// ---------- SC-695 / #268 (High) — fixed
// "Move old compendium to trash" used to trash the folder BEFORE the release was looked up and downloaded: offline (or a GitHub outage, a rate limit,
// a broken release), the user ended with the old compendium in the trash and nothing in its place. Now the folder is moved once the release is
// downloaded and read, right before the first write.
describe('SC-695 / #268 "Move old compendium to trash" moves the folder only once the new release is downloaded and read', () => {
	async function arrange() {
		const h = await makeSyncHarness();
		seedCompendiumLikeTree(h.vault, 20); // a folder that looks like a compendium: the only kind the window offers to trash (SC-653)
		h.vault.setText(`${ROOT}/old.md`, 'old compendium file');
		h.vault.setText(`${ROOT}/mine.md`, 'the user\'s note');
		h.server.publish('v1', { 'class/a.md': 'A1' });
		await h.plugin.syncCompendium();
		return h;
	}
	const expectUntouched = (h: Awaited<ReturnType<typeof arrange>>, before: Record<string, string>): void => {
		expect(h.vault.trashCalls).toEqual([]);
		expect(h.fileManager.trashed).toEqual([]);
		expect(treeOf(h.vault)).toEqual(before);
		expect(notices()).not.toContain('".trash" folder');
		expect(h.plugin.syncService.isBusy()).toBe(false);
	};

	test.each<[string, (h: Awaited<ReturnType<typeof arrange>>) => void]>([
		['the release lookup fails', (h) => { h.server.lookupStatus = 503; }],
		['the download fails', (h) => { h.server.downloadStatus = 500; }],
		['the downloaded file is not a zip', (h) => { h.server.brokenZip = true; }],
		['the downloaded zip holds no files', (h) => { h.server.publish('v1', {}); }],
	])('%s: the sync reports it and the vault is as it was', async (_what, breakIt) => {
		const h = await arrange();
		const before = treeOf(h.vault);
		breakIt(h);
		control('sync.legacy.trash').click();
		await until(() => notices().includes('compendium sync failed'), 'the sync to fail');
		await until(() => !h.plugin.syncService.isBusy(), 'the lock to clear');
		expectUntouched(h, before);
	});

	test.each<[string, (h: Awaited<ReturnType<typeof arrange>>) => void]>([
		['a file of the user\'s lands in the folder', (h) => { h.vault.setText(`${ROOT}/new note.md`, 'written during the download'); }],
		['the folder is deleted', (h) => { for (const p of h.vault.paths()) if (p.startsWith(`${ROOT}/`)) h.vault.files.delete(p); }],
	])('%s during the download: nothing is moved or synced, and the Notice says to run Sync again', async (_what, change) => {
		const h = await arrange();
		let release!: () => void;
		h.server.gate = new Promise<void>((resolve) => { release = resolve; });
		control('sync.legacy.trash').click();
		await until(() => h.server.calls.length === 1, 'the release lookup');
		expect(h.vault.trashCalls).toEqual([]); // still in place while the sync waits for the network
		change(h);
		const before = treeOf(h.vault);
		release();
		await until(() => notices().includes('changed while the compendium was downloading'), 'the Notice');
		await until(() => !h.plugin.syncService.isBusy(), 'the lock to clear');
		expectUntouched(h, before);
		expect(notices()).not.toMatch(/synced \u2014|sync failed/);
	});

	test('the move to the trash itself fails: the sync reports it and writes nothing', async () => {
		const h = await arrange();
		const before = treeOf(h.vault);
		const trash = jest.spyOn(h.vault, 'trash').mockRejectedValue(new Error('EPERM: the folder is in use'));
		control('sync.legacy.trash').click();
		await until(() => notices().includes('compendium sync failed'), 'the sync to fail');
		await until(() => !h.plugin.syncService.isBusy(), 'the lock to clear');
		expect(trash).toHaveBeenCalledTimes(1);
		expect(notices()).toContain('EPERM: the folder is in use');
		expectUntouched(h, before);
	});

	test('the download succeeds: the old folder is in .trash with its bytes and the new compendium is in its place', async () => {
		const h = await arrange();
		const old = Object.entries(treeOf(h.vault)).filter(([p]) => p.startsWith(`${ROOT}/`)).map(([p, text]) => [`.trash/${p}`, text]);
		expect(old).toHaveLength(22);
		control('sync.legacy.trash').click();
		await until(() => notices().includes('compendium v1 synced'), 'the sync');
		expect(h.vault.trashCalls).toEqual([{ path: ROOT, system: false }]);
		expect(treeOf(h.vault)).toMatchObject(Object.fromEntries(old));
		expect(h.vault.paths().filter((p) => p.startsWith(`${ROOT}/`))).toEqual([`${ROOT}/class/a.md`]);
	});
});

// ---------- SC-357 / #146 (Medium) — fixed
// A migration held no busy lock (only Sync and Check did). While one ran, a second "Migrate" command or a Sync opened another migration window on
// the same folder, and both could be run. Now the check of the layout and the run hold the lock, and whatever else is asked for meanwhile is refused.
describe('SC-357 / #146 a migration holds the busy lock', () => {
	/** A run held at its second move. */
	async function heldRun() {
		const h = await makeSyncHarness();
		seedLegacyTree(h.vault, 25);
		await h.plugin.migrateCompendium();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		let moves = 0;
		h.fileManager.beforeRename = async () => { if (moves++ === 1) await gate; };
		control('migration.preview.move').click();
		await until(() => moves === 2, 'the 2nd move to be held');
		Notice.notices.length = 0;
		return { h, release };
	}
	test('a second Migrate or a Sync during a run opens no second window and says why; the lock is free when the run ends', async () => {
		const { h, release } = await heldRun();
		expect(h.plugin.syncService.currentBusy()).toBe('migrate');
		await h.plugin.migrateCompendium();
		await h.plugin.syncCompendium();
		await settle();
		expect(windowTitles()).toEqual(['Moving your compendium…']);
		expect(Notice.notices).toEqual([MIGRATION_BUSY_NOTICE, MIGRATION_BUSY_NOTICE]);
		expect(h.server.calls).toEqual([]);
		release();
		await until(() => h.fileManager.renamed.length === 25, 'the run to finish');
		await until(() => !h.plugin.syncService.isBusy(), 'the lock to be released');
	});
	test('closing the window does not free the lock before the file in flight is done', async () => {
		const { h, release } = await heldRun();
		pressEscape(windows.migration[0]);
		await settle();
		expect(windowTitles()).toEqual([]);
		await h.plugin.syncCompendium();
		expect(windowTitles()).toEqual([]);
		expect(Notice.notices).toEqual([MIGRATION_BUSY_NOTICE]);
		release();
		await until(() => !h.plugin.syncService.isBusy(), 'the lock to be released');
		await until(() => notices().includes('stopped after moving 2 file(s)'), 'the report');
	});
	test('two Migrate commands at once: the layout is checked once and one window opens', async () => {
		const h = await makeSyncHarness();
		seedLegacyTree(h.vault, 25);
		const plan = jest.spyOn(h.plugin.migrationService, 'plan');
		await Promise.all([h.plugin.migrateCompendium(), h.plugin.migrateCompendium()]);
		expect(plan).toHaveBeenCalledTimes(1);
		expect(windowTitles()).toEqual([MIGRATION_PREVIEW]);
		expect(Notice.notices).toContain(MIGRATION_BUSY_NOTICE);
		expect(h.plugin.syncService.isBusy()).toBe(false); // an open preview holds nothing
	});
	test('while a Sync runs, Migrate opens nothing, and Move in a preview that was already open moves nothing and keeps the preview', async () => {
		const h = await makeSyncHarness();
		seedLegacyTree(h.vault, 25);
		await h.plugin.migrateCompendium();
		const before = treeOf(h.vault);
		const token = h.plugin.syncService.beginOperation('sync')!;
		Notice.notices.length = 0;
		await h.plugin.migrateCompendium();
		control('migration.preview.move').click();
		await settle();
		expect(windowTitles()).toEqual([MIGRATION_PREVIEW]);
		expect(Notice.notices).toEqual([SYNC_BUSY_NOTICE, SYNC_BUSY_NOTICE]);
		expect(treeOf(h.vault)).toEqual(before);
		h.plugin.syncService.endOperation(token);
		control('migration.preview.move').click();
		await until(() => h.fileManager.renamed.length === 25, 'the run to finish');
		await until(() => windowTitles().includes('Compendium moved'), 'the summary');
	});
	test('"Sync the compendium now" on the summary while another operation runs: nothing is reconciled or synced', async () => {
		const h = await makeSyncHarness();
		seedLegacyTree(h.vault, 25);
		await h.plugin.migrateCompendium();
		control('migration.preview.move').click();
		await until(() => windowTitles().includes('Compendium moved'), 'the summary');
		const reconcile = jest.spyOn(h.plugin.migrationService, 'reconcile');
		const sync = jest.spyOn(h.plugin.syncService, 'sync');
		const token = h.plugin.syncService.beginOperation('sync')!;
		control('migration.summary.sync-now').click();
		await settle();
		expect(reconcile).not.toHaveBeenCalled();
		expect(sync).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(SYNC_BUSY_NOTICE);
		h.plugin.syncService.endOperation(token);
	});

	test('a run that throws releases the lock', async () => {
		const h = await makeSyncHarness();
		seedLegacyTree(h.vault, 25);
		await h.plugin.migrateCompendium();
		jest.spyOn(h.plugin.migrationService, 'execute').mockRejectedValue(new Error('vault write refused'));
		control('migration.preview.move').click();
		await until(() => windowTitles().includes('Migration could not finish'), 'the error screen');
		expect(h.plugin.syncService.isBusy()).toBe(false);
	});
	test('"Finish moving the remaining" after a Stop checks the layout again and opens a fresh preview', async () => {
		const { h, release } = await heldRun();
		control('migration.running.stop').click();
		release();
		await until(() => windowTitles().includes('Migration stopped'), 'the stopped summary');
		const service = h.plugin.migrationService;
		const plan = service.plan.bind(service);
		const heldBy: Array<string | null> = [];
		jest.spyOn(service, 'plan').mockImplementation((...args) => {
			heldBy.push(h.plugin.syncService.currentBusy());
			return plan(...args);
		});
		control('migration.stopped.finish').click();
		await until(() => windowTitles().includes(MIGRATION_PREVIEW), 'the fresh preview');
		expect(heldBy).toEqual(['migrate']);
		await until(() => !h.plugin.syncService.isBusy(), 'the lock to be released');
	});

	test('"Finish moving the remaining" while another operation runs: refused, and a Notice says how many are still to go', async () => {
		const { h, release } = await heldRun();
		control('migration.running.stop').click();
		release();
		await until(() => windowTitles().includes('Migration stopped'), 'the stopped summary');
		const token = h.plugin.syncService.beginOperation('sync')!;
		Notice.notices.length = 0;
		control('migration.stopped.finish').click();
		await settle();
		expect(windowTitles()).toEqual([]);
		expect(Notice.notices).toEqual([SYNC_BUSY_NOTICE, expect.stringMatching(/23 still to go\. Run "Migrate compendium/)]);
		h.plugin.syncService.endOperation(token);
	});
});

// ---------- SC-696 / #269 (Low) — fixed
// Escape (or the X, or a click outside) in the middle of a run used to say the compendium was "left as it is, and NOT synced" and record a decline,
// while files were being moved; the run's own "stopped after moving N" Notice followed. Now it acts like Stop: only that last Notice, no decline.
describe('SC-696 / #269 dismissing the migration window mid-run acts like Stop', () => {
	async function arrange(leave: (h: Awaited<ReturnType<typeof makeSyncHarness>>) => void) {
		const h = await makeSyncHarness();
		seedLegacyTree(h.vault, 25);
		await h.plugin.migrateCompendium();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		let moves = 0;
		h.fileManager.beforeRename = async () => { if (moves++ === 2) await gate; };
		control('migration.preview.move').click();
		await until(() => moves === 3, 'the 3rd move to be held');
		Notice.notices.length = 0;
		const declined = jest.spyOn(h.plugin.migrationService, 'markDeclined');
		leave(h);
		await settle();
		expect(Notice.notices).toEqual([]); // the file in flight is still held: nothing to report yet
		release();
		await until(() => notices().includes('stopped after moving'), 'the run to report');
		await settle();
		expect(declined).not.toHaveBeenCalled();
		return h;
	}
	test.each([
		['Escape', () => pressEscape(windows.migration[0])],
		['the X / a click outside', () => windows.migration[0].close()],
		['turning the plugin off (#270)', (h: Awaited<ReturnType<typeof makeSyncHarness>>) => h.plugin.unload()],
	])('%s: the file in flight finishes, the rest stay, one Notice says how many moved, no decline is recorded, and the move is still owed', async (_name, leave) => {
		const h = await arrange(leave);
		expect(h.fileManager.renamed).toHaveLength(3);
		expect(Notice.notices).toHaveLength(1);
		expect(Notice.notices[0]).toContain('stopped after moving 3 file(s); 22 still to go');
		expect(windowTitles()).toEqual([]);
		expect(await h.plugin.migrationService.isPending()).toBe(true);
	});
});

// ---------- SC-697 / #270 (Low) — fixed
// Neither window used to close when the plugin was turned off: it stayed on screen and its buttons still ran a sync / a migration.
describe('SC-697 / #270 the windows close with the plugin', () => {
	test('the existing-folder window: gone, and nothing was requested or written', async () => {
		const h = await makeSyncHarness();
		h.vault.setText(`${ROOT}/old.md`, 'old');
		h.server.publish('v1', { 'class/a.md': 'A1' });
		await h.plugin.syncCompendium();
		expect(windowTitles()).toEqual([FILES_WINDOW]);
		const before = treeOf(h.vault);
		h.plugin.unload();
		await settle();
		expect(windowTitles()).toEqual([]);
		expect(treeOf(h.vault)).toEqual(before);
		expect(h.server.calls).toEqual([]);
	});
	test('the migration window at its preview: gone, "Not now" is recorded with its Notice, no file moved, and the move is still owed', async () => {
		const h = await makeSyncHarness();
		seedLegacyTree(h.vault, 25);
		await h.plugin.syncCompendium();
		expect(windowTitles()).toEqual([MIGRATION_PREVIEW]);
		const declined = jest.spyOn(h.plugin.migrationService, 'markDeclined');
		h.plugin.unload();
		await settle();
		expect(windowTitles()).toEqual([]);
		expect(declined.mock.calls).toEqual([[ROOT]]);
		expect(notices()).toContain('compendium left as it is, and NOT synced');
		expect(h.fileManager.renamed).toEqual([]);
		expect(await h.plugin.migrationService.isPending()).toBe(true);
	});
	test('turned off while the layout check runs: no window opens afterwards', async () => {
		const h = await makeSyncHarness();
		seedLegacyTree(h.vault, 25);
		const plan = h.plugin.migrationService.plan.bind(h.plugin.migrationService);
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const planning = jest.spyOn(h.plugin.migrationService, 'plan').mockImplementation(async (...args) => { await gate; return plan(...args); });
		const syncing = h.plugin.syncCompendium();
		await until(() => planning.mock.calls.length === 1, 'the layout check to start');
		h.plugin.unload();
		release();
		await syncing;
		await settle();
		expect(windowTitles()).toEqual([]);
		expect([windows.migration, windows.legacy]).toEqual([[], []]); // not opened and closed again either
	});
});

// ---------- SC-698 / #271 (Medium) — fixed
// With 20+ files at pre-7.0.0 paths whose 7.0.0 paths are ALL already taken (a new-layout copy dropped into the folder by hand, a restored
// backup), the migration plan is empty. Sync used to say "nothing to migrate — no pre-7.0.0 compendium files found." and return WITHOUT
// syncing, every time. Now the Notice says the old files stay because their new paths are taken, and the Sync carries on: into the window
// any first sync into a folder that already holds a compendium gets, or straight into the sync when this folder has a manifest.
describe('SC-698 / #271 Sync carries on when every legacy file is blocked', () => {
	const COUNT = 25;
	const BLOCKED = `nothing to migrate — ${COUNT} pre-7.0.0 compendium files stay where they are, because their 7.0.0 paths are already taken.`;
	const legacyAndNew = (count = COUNT) => Object.entries(migrationMap().paths).slice(0, count).map(([oldPath, entry]) => [oldPath, entry[0]] as const);
	function seedBlocked(h: Awaited<ReturnType<typeof makeSyncHarness>>, count = COUNT): void {
		for (const [oldPath, newPath] of legacyAndNew(count)) {
			h.vault.setText(`${ROOT}/${oldPath}`, `legacy ${oldPath}`);
			h.vault.setText(`${ROOT}/${newPath}`, `already here ${newPath}`);
		}
	}
	function expectNothingMoved(h: Awaited<ReturnType<typeof makeSyncHarness>>, count = COUNT): void {
		for (const [oldPath, newPath] of legacyAndNew(count)) {
			expect(h.vault.text(`${ROOT}/${oldPath}`)).toBe(`legacy ${oldPath}`);
			expect(h.vault.text(`${ROOT}/${newPath}`)).toBe(`already here ${newPath}`);
		}
	}
	async function arrange() {
		const h = await makeSyncHarness();
		seedBlocked(h);
		h.server.publish('v1', { 'class/a.md': 'A1' });
		await h.plugin.syncCompendium();
		await settle();
		return h;
	}
	test('the Notice names what is in the way, not "no pre-7.0.0 compendium files found"', async () => {
		await arrange();
		expect(notices()).not.toContain('no pre-7.0.0 compendium files found');
		expect(notices()).toContain(BLOCKED);
	});
	test('the Sync does something the user can see: the existing-folder window opens, and no file has moved', async () => {
		const h = await arrange();
		expect(windowTitles()).toEqual([LEGACY_WINDOW]);
		expect(h.server.calls).toEqual([]);
		expectNothingMoved(h);
	});
	test('"Keep everything" in that window syncs, and the next Sync installs the next release without stopping at the migration', async () => {
		const h = await arrange();
		control('sync.legacy.keep').click();
		await until(() => notices().includes('compendium v1 synced'), 'the sync');
		expect(h.vault.text(`${ROOT}/class/a.md`)).toBe('A1');
		Notice.notices.length = 0;
		h.server.publish('v2', { 'class/a.md': 'A2' });
		await h.plugin.syncCompendium();
		await settle();
		expect(notices()).not.toContain('nothing to migrate');
		expect(notices()).toContain('compendium v2 synced');
		expect(h.vault.text(`${ROOT}/class/a.md`)).toBe('A2');
		expect(windowTitles()).toEqual([]);
		expectNothingMoved(h);
	});
	async function declinedWithManifest() {
		const h = await makeSyncHarness();
		h.server.publish('v1', { 'class/a.md': 'A1' });
		await h.plugin.syncCompendium(); // the manifest for ROOT
		seedBlocked(h);
		await h.plugin.migrationService.markDeclined(ROOT);
		Notice.notices.length = 0;
		h.server.publish('v2', { 'class/a.md': 'A2' });
		await h.plugin.syncCompendium();
		await settle();
		return h;
	}
	test('a declined migration in a folder that has a manifest: the Notice, then the sync, with no window and no file moved', async () => {
		const h = await declinedWithManifest();
		const blockedAt = Notice.notices.findIndex((n) => n.includes(BLOCKED));
		const syncedAt = Notice.notices.findIndex((n) => n.includes('compendium v2 synced'));
		expect(blockedAt).toBeGreaterThanOrEqual(0);
		expect(syncedAt).toBeGreaterThan(blockedAt);
		expect(windowTitles()).toEqual([]);
		expectNothingMoved(h);
	});
	test('the declined migration stays owed: once a blocking file is gone, the next Sync offers the move and does not sync', async () => {
		const h = await declinedWithManifest();
		expect(await h.plugin.migrationService.isPending()).toBe(true);
		await h.vault.delete({ path: `${ROOT}/${legacyAndNew()[0][1]}` });
		h.server.calls.length = 0;
		await h.plugin.syncCompendium();
		await settle();
		expect(windowTitles()).toEqual([MIGRATION_PREVIEW]);
		expect(h.server.calls).toEqual([]);
	});
	test('one file can move and the rest are blocked: the migration window opens and nothing syncs, as before', async () => {
		const h = await makeSyncHarness();
		seedBlocked(h);
		await h.vault.delete({ path: `${ROOT}/${legacyAndNew()[0][1]}` });
		h.server.publish('v1', { 'class/a.md': 'A1' });
		await h.plugin.syncCompendium();
		await settle();
		expect(windowTitles()).toEqual([MIGRATION_PREVIEW]);
		expect(h.server.calls).toEqual([]);
		expect(notices()).not.toContain('nothing to migrate');
	});
	test('the Migrate command with one blocked file says so in the singular, and stops there', async () => {
		const h = await makeSyncHarness();
		seedBlocked(h, 1);
		h.server.publish('v1', { 'class/a.md': 'A1' });
		await h.plugin.migrateCompendium();
		await settle();
		expect(notices()).toContain('nothing to migrate — one pre-7.0.0 compendium file stays where it is, because its 7.0.0 path is already taken.');
		expect(windowTitles()).toEqual([]);
		expect(h.server.calls).toEqual([]);
	});
});

// ---------- SC-699 / GH #272 (Low) — fixed
// A Sync that failed part-way (a refused write) had already written files, and the manifest was only saved at the end. So the next Sync asked about the
// plugin's OWN half-written folder, and a later release never updated those files. Now a failed Sync records what it installed.
describe('SC-699 / GH #272 a failed Sync records the files it installed', () => {
	const A = `${ROOT}/class/a.md`;
	const B = `${ROOT}/rule/b.md`;
	type Harness = Awaited<ReturnType<typeof makeSyncHarness>>;
	const manifest = (h: Harness) => JSON.parse(h.vault.adapter.store.get(MANIFEST_PATH) ?? 'null') as { releaseTag: string; root: string; files: Record<string, string> } | null;
	/** Publishes `files` as `tag` and syncs while the write of `refused` fails. */
	async function failSync(h: Harness, tag: string, files: Record<string, string>, refused = B) {
		h.server.publish(tag, files);
		h.vault.failWrites.add(refused);
		await expect(h.plugin.syncCompendium()).rejects.toThrow('EACCES');
		h.vault.failWrites.clear();
		Notice.notices.length = 0;
	}

	test('retrying a failed first Sync asks nothing and finishes the install', async () => {
		const h = await makeSyncHarness();
		await failSync(h, 'v1', { 'class/a.md': 'A1', 'rule/b.md': 'B1' });
		await h.plugin.syncCompendium();
		expect(windowTitles()).toEqual([]);
		expect(h.vault.text(B)).toBe('B1');
		expect(manifest(h)).toMatchObject({ releaseTag: 'v1', files: { 'class/a.md': expect.any(String), 'rule/b.md': expect.any(String) } });
	});

	test('the record lists only the files that were written, and the release is still offered as an update', async () => {
		const h = await makeSyncHarness();
		await failSync(h, 'v1', { 'class/a.md': 'A1', 'rule/b.md': 'B1' });
		expect(Object.keys(manifest(h)!.files)).toEqual(['class/a.md']);
		expect(await h.plugin.syncService.checkForUpdates()).toEqual({ installedTag: 'incomplete:v1', latestTag: 'v1', upToDate: false });
	});

	test('a write still running when another one fails is recorded too', async () => {
		const h = await makeSyncHarness();
		const create = h.vault.createBinary.bind(h.vault);
		jest.spyOn(h.vault, 'createBinary').mockImplementation(async (path, data) => {
			if (path === A) await new Promise((resolve) => setTimeout(resolve, 30));
			return create(path, data);
		});
		await failSync(h, 'v1', { 'class/a.md': 'A1', 'rule/b.md': 'B1' });
		expect(h.vault.text(A)).toBe('A1');
		expect(Object.keys(manifest(h)!.files)).toEqual(['class/a.md']);
	});

	test('a file a failed update wrote is updated by the next release, not kept as an edit of the user\'s', async () => {
		const h = await makeSyncHarness();
		h.server.publish('v1', { 'class/a.md': 'A1', 'rule/b.md': 'B1' });
		await h.plugin.syncCompendium();
		await failSync(h, 'v2', { 'class/a.md': 'A2', 'rule/b.md': 'B2' });
		expect(h.vault.text(A)).toBe('A2');
		expect(manifest(h)!.releaseTag).toBe('v1');
		h.server.publish('v3', { 'class/a.md': 'A3', 'rule/b.md': 'B3' });
		await h.plugin.syncCompendium();
		expect([h.vault.text(A), h.vault.text(B)]).toEqual(['A3', 'B3']);
		expect(notices()).toContain('compendium v3 synced \u2014 0 new, 2 updated, 0 removed.');
	});

	test('the user\'s edit is still kept after a failed update', async () => {
		const h = await makeSyncHarness();
		h.server.publish('v1', { 'class/a.md': 'A1', 'rule/b.md': 'B1' });
		await h.plugin.syncCompendium();
		h.vault.setText(A, 'A1 mine');
		await failSync(h, 'v2', { 'class/a.md': 'A2', 'rule/b.md': 'B2' });
		await h.plugin.syncCompendium();
		expect([h.vault.text(A), h.vault.text(B)]).toEqual(['A1 mine', 'B2']);
		expect(notices()).toContain('1 kept (you edited it)');
	});

	test('the user\'s own file at a release path is not recorded, and not touched by the retry', async () => {
		const h = await makeSyncHarness();
		h.vault.setText(A, 'my own note');
		h.server.publish('v1', { 'class/a.md': 'A1', 'rule/b.md': 'B1', 'rule/c.md': 'C1' });
		h.vault.failWrites.add(B);
		await h.plugin.syncCompendium();
		control('sync.legacy.sync-into').click();
		await until(() => notices().includes('compendium sync failed'), 'the failed sync');
		await until(() => !h.plugin.syncService.isBusy(), 'the lock');
		expect(Object.keys(manifest(h)!.files)).toEqual(['rule/c.md']);
		h.vault.failWrites.clear();
		await h.plugin.syncCompendium();
		expect([h.vault.text(A), h.vault.text(B)]).toEqual(['my own note', 'B1']);
	});

	test('after a Destination change the old folder\'s record stays as it was', async () => {
		const h = await makeSyncHarness();
		h.server.publish('v1', { 'class/a.md': 'A1', 'rule/b.md': 'B1' });
		await h.plugin.syncCompendium();
		const before = h.vault.adapter.store.get(MANIFEST_PATH);
		h.plugin.settings.compendiumDestinationDirectory = 'Elsewhere';
		await failSync(h, 'v2', { 'class/a.md': 'A2', 'rule/b.md': 'B2' }, 'Elsewhere/rule/b.md');
		expect(h.vault.text('Elsewhere/class/a.md')).toBe('A2');
		expect(h.vault.adapter.store.get(MANIFEST_PATH)).toBe(before);
	});

	test('when the record can\'t be saved either, the Sync\'s own error is the one reported', async () => {
		const h = await makeSyncHarness();
		jest.spyOn(h.vault.adapter, 'write').mockRejectedValue(new Error('disk full'));
		h.server.publish('v1', { 'class/a.md': 'A1', 'rule/b.md': 'B1' });
		h.vault.failWrites.add(B);
		await expect(h.plugin.syncCompendium()).rejects.toThrow('EACCES');
		expect(notices()).toContain('compendium sync failed — EACCES');
		expect(notices()).not.toContain('disk full');
	});
});

// ---------- SC-700 / #273 (Low) — fixed
// The Destination folder could be the vault's configuration folder or its trash. (Model-based: the jest vault indexes dot-folders; the real
// Obsidian does not index them, so there the first-sync check could not even see an existing one.) Any folder whose name starts with a dot is
// refused now; the full matrix is in syncCompendiumMatrix.test.ts.
describe('SC-700 / #273 a Destination of .obsidian or .trash is refused', () => {
	test.each([['.obsidian'], ['.trash']])('%s is refused with the Destination Notice and nothing is written', async (dest) => {
		const h = await makeSyncHarness(dest);
		h.server.publish('v1', { 'class/a.md': 'A1' });
		const before = treeOf(h.vault);
		await h.plugin.syncCompendium();
		expect(Notice.notices).toEqual([DESTINATION_REFUSED_NOTICE]);
		expect(Object.keys(treeOf(h.vault)).sort()).toEqual(Object.keys(before).sort());
	});
});

// ---------- SC-653 (High) — fixed
// "Move old compendium to trash" used to be offered for ANY non-empty Destination folder (the user's own notes included) and, under Obsidian's "Deleted
// files: Permanently delete", deleted the folder for good. Now the trash is offered only for a folder that looks like a compendium (at least 20 compendium
// files), any other folder with files gets a window without it, and the folder always goes to the vault's own `.trash` (`vault.trash(folder, false)`).
describe('SC-653 the trash button is offered only for a compendium-like folder, and never deletes for good', () => {
	async function arrange(permanent: boolean) {
		const h = await makeSyncHarness();
		h.fileManager.trashMode = permanent ? 'permanent' : 'local';
		seedCompendiumLikeTree(h.vault, 20);
		h.vault.setText(`${ROOT}/old.md`, 'old');
		h.server.publish('v1', { 'class/a.md': 'A1' });
		await h.plugin.syncCompendium();
		return h;
	}
	test('under "Permanently delete" the trash choice still moves the folder into .trash (every file, bytes intact), and the Notice says where it went', async () => {
		const h = await arrange(true);
		expect(windowTitles()).toEqual([LEGACY_WINDOW]);
		control('sync.legacy.trash').click();
		await until(() => notices().includes('compendium v1 synced'), 'the sync');
		expect(h.vault.trashCalls).toEqual([{ path: ROOT, system: false }]);
		expect(h.fileManager.trashed).not.toContain(ROOT);
		expect(h.vault.text('.trash/DS Compendium/old.md')).toBe('old');
		expect([...h.vault.files.keys()].filter((p) => p.startsWith('.trash/DS Compendium/'))).toHaveLength(21);
		expect(h.vault.text(`${ROOT}/class/a.md`)).toBe('A1');
		expect(notices()).toContain('moved "DS Compendium" to the ".trash" folder at the top of your vault');
	});
	test('the window states the file count and how many are not compendium files', async () => {
		await arrange(false);
		const text = document.querySelector('.modal-container')!.textContent ?? '';
		expect(text).toContain('already holds 21 files');
		expect(text).toContain('20 of them look like compendium files and 1 does not');
	});
	test('a folder holding only the user\'s own notes is not offered the trash at all', async () => {
		const h = await makeSyncHarness();
		h.vault.setText(`${ROOT}/Session 1.md`, 'my session notes');
		h.vault.setText(`${ROOT}/NPCs/Innkeeper.md`, 'my innkeeper');
		await h.plugin.syncCompendium();
		expect(windowTitles()).toEqual([FILES_WINDOW]);
		expect(document.querySelector('[data-dse-control="sync.legacy.trash"]')).toBeNull();
		expect(document.querySelector('.modal-container')!.textContent).not.toMatch(/trash/i);
	});
});

// ---------- SC-706 (High) — fixed
// After one sync, changing the Destination folder and syncing again used to write the compendium into the new folder with no window and overwrite any
// note of the user's at a release path there. Now (a) `applySync` counts a differing file as "installed by us" only when the old manifest's root is
// the new root, and (b) `syncCompendium` treats a manifest for another root as no manifest for the first-sync check of the new folder.
describe('SC-706 a Sync into a changed Destination never overwrites the user\'s own file there', () => {
	const MINE = 'MY OWN notes about the shadow class, written by the user';
	async function arrange() {
		const h = await makeSyncHarness();
		h.server.publish('v1', { 'class/shadow.md': 'shadow A', 'rule/b.md': 'B1' });
		await h.plugin.syncCompendium();
		h.vault.setText('Notes/class/shadow.md', MINE);
		h.vault.setText('Notes/Session 1.md', 'my session notes');
		h.plugin.settings.compendiumDestinationDirectory = 'Notes';
		Notice.notices.length = 0;
		await h.plugin.syncCompendium();
		await settle();
		return h;
	}
	test('the user\'s note survives somewhere, and a sync that writes into the folder asked first', async () => {
		const h = await arrange();
		expect(everyFileHolds(treeOf(h.vault), MINE)).toBe(true);
		if (windowTitles().length === 0) expect(h.vault.paths().some((p) => p.startsWith('Notes/rule/'))).toBe(false);
	});
	test('the window opens before anything is written into the folder of the user\'s files', async () => {
		const h = await arrange();
		expect(windowTitles()).toEqual([FILES_WINDOW]);
		expect(h.vault.text('Notes/class/shadow.md')).toBe(MINE);
		expect(h.vault.paths().some((p) => p.startsWith('Notes/rule/'))).toBe(false);
	});
	test('"Sync into" syncs into the folder and the colliding note keeps its bytes (reported as skipped)', async () => {
		const h = await arrange();
		Notice.notices.length = 0;
		control('sync.legacy.sync-into').click();
		await until(() => notices().includes('compendium v1 synced'), 'the sync');
		expect(h.vault.text('Notes/class/shadow.md')).toBe(MINE);
		expect(h.vault.text('Notes/Session 1.md')).toBe('my session notes');
		expect(h.vault.text('Notes/rule/b.md')).toBe('B1');
		expect(notices()).toContain('skipped to protect your changes');
		expect(notices()).not.toContain('1 updated');
	});
});

// ---------- SC-701 (Low) — fixed
// A folder that holds only EMPTY subfolders (every file deleted, the folders left behind) used to count as "already contains files": the first Sync asked
// a question about a folder with no file in it. Now the question is about files, so such a folder syncs without a window.
describe('SC-701 empty subfolders make an empty compendium folder "contain files"', () => {
	test('a folder with no file in it syncs without a window', async () => {
		const h = await makeSyncHarness();
		for (const folder of [ROOT, `${ROOT}/class`, `${ROOT}/rule`, `${ROOT}/rule/old`]) h.vault.folders.add(folder);
		h.server.publish('v1', { 'class/a.md': 'A1' });
		await h.plugin.syncCompendium();
		await settle();
		expect(windowTitles()).toEqual([]);
		expect(h.vault.text(`${ROOT}/class/a.md`)).toBe('A1');
	});
});
