// GH #366 — folders that differ only in letter case. The REAL plugin (onload over the harness vault, fixture release
// server), real entries of the shipped migration map, on a disk that tells `Movement` from `movement` and on one that
// does not. One rule for both engines: the exact folder wins, else an existing folder under the same parent that
// differs only in case (the first in plain string order), else the exact spelling is created. Manifest keys and the
// migration record stay the release's own paths.
import { Notice } from '../../mocks/obsidian';
import { MANIFEST_PATH, STATE_PATH, makeSyncHarness } from '../../fakes/syncHarness';
import type { SyncHarness } from '../../fakes/syncHarness';
import { describePlan, migrationMap } from '@/data/CompendiumMigration';
import type { MigrationPlan } from '@/data/CompendiumMigration';
import type { SyncReport } from '@/data/CompendiumSyncService';

const ROOT = 'DS Compendium';
const at = (rel: string): string => `${ROOT}/${rel}`;

beforeEach(() => {
	Notice.notices.length = 0;
	jest.spyOn(console, 'error').mockImplementation(() => {});
	jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

// real entries of the shipped map
const OLD_CLIMB = 'Movement/Climb Or Swim.md';
const OLD_HIGH = 'Movement/High Ground.md';
const OLD_GREED = 'Negotiation/Motivations and Pitfalls/Greed.md';
const RULES_CLIMB = 'Rules/Movement/Climb or Swim.md'; // a second old path of `movement/climb-or-swim.md`
const CLIMB = 'movement/climb-or-swim.md';
const HIGH = 'movement/high-ground.md';
const GREED = 'negotiation/greed.md';

const RELEASE = { [CLIMB]: 'NEW climb', [HIGH]: 'NEW high', [GREED]: 'NEW greed' };

async function harness(caseInsensitive = false): Promise<SyncHarness> {
	const h = await makeSyncHarness(ROOT);
	h.vault.caseInsensitive = caseInsensitive;
	return h;
}
function seedTicket(h: SyncHarness): void {
	h.vault.setText(at(OLD_CLIMB), 'old climb');
	h.vault.setText(at(OLD_HIGH), 'old high');
	h.vault.setText(at(OLD_GREED), 'old greed');
}
const plan = (h: SyncHarness): Promise<MigrationPlan> => h.plugin.migrationService.plan(ROOT);
const migrate = async (h: SyncHarness, options = {}) =>
	h.plugin.migrationService.execute(await plan(h), { writeReportNote: false, ...options });
let tagN = 0;
/** What the user's Sync command does: adopt what the migration moved, then sync a release. */
async function sync(h: SyncHarness, files: Record<string, string>): Promise<SyncReport> {
	h.server.publish(`v${++tagN}`, files);
	await h.plugin.migrationService.reconcile(ROOT);
	return (await h.plugin.syncService.sync({ root: ROOT, locale: 'en' })) as SyncReport;
}
const manifestKeys = (h: SyncHarness): string[] =>
	Object.keys((JSON.parse(h.vault.adapter.store.get(MANIFEST_PATH) ?? '{"files":{}}') as { files: object }).files).sort();
const state = (h: SyncHarness): { migrated: string[]; landed?: unknown; incomplete: boolean } =>
	JSON.parse(h.vault.adapter.store.get(STATE_PATH) as string) as never;
const inRoot = (h: SyncHarness): string[] => h.vault.paths().filter((p) => p.startsWith(`${ROOT}/`)).map((p) => p.slice(ROOT.length + 1));
const textsAt = (h: SyncHarness, rels: string[]): Array<string | undefined> => rels.map((rel) => h.vault.text(at(rel)));

const LANDED = ['Movement/climb-or-swim.md', 'Movement/high-ground.md', 'Negotiation/greed.md'];

/** Disk and vault state at one moment, to play a process death (nothing after it happened). */
function frozen(h: SyncHarness): () => void {
	const files = new Map(h.vault.files);
	const folders = new Set(h.vault.folders);
	const adapter = new Map(h.vault.adapter.store);
	return () => {
		h.vault.files = files;
		h.vault.folders = folders;
		h.vault.adapter.store = adapter;
	};
}

describe.each([false, true])('the ticket, caseInsensitive=%s', (caseInsensitive) => {
	test('migrate, sync, sync again: one copy of each page, the new text, the release path as the manifest key', async () => {
		const h = await harness(caseInsensitive);
		seedTicket(h);
		expect(describePlan(await plan(h))).toContain(`${OLD_CLIMB}  →  ${LANDED[0]}`);
		const report = await migrate(h);
		expect(report.migrated.map((r) => r.toPath).sort()).toEqual(LANDED.map(at));
		expect(report.failed).toEqual([]);
		expect(state(h).landed).toEqual({ [CLIMB]: LANDED[0], [HIGH]: LANDED[1], [GREED]: LANDED[2] });
		expect(state(h).migrated.sort()).toEqual([CLIMB, HIGH, GREED]);
		expect(manifestKeys(h)).toEqual([CLIMB, HIGH, GREED]);

		const first = await sync(h, { ...RELEASE, 'movement/burrow.md': 'NEW burrow' });
		expect(first.updated.sort()).toEqual([CLIMB, HIGH, GREED]);
		expect(first.created).toEqual(['movement/burrow.md']);
		expect(first.skippedConflicts).toEqual([]);
		// the page the migration never knew goes into the folder that exists, too
		expect(inRoot(h)).toEqual(['Movement/burrow.md', ...LANDED]);
		expect(textsAt(h, LANDED)).toEqual(['NEW climb', 'NEW high', 'NEW greed']);
		expect(manifestKeys(h)).toEqual(['movement/burrow.md', CLIMB, HIGH, GREED]);
		expect(state(h).landed).toBeUndefined(); // a real Sync forgets the record with the list

		const second = await sync(h, { ...RELEASE, 'movement/burrow.md': 'NEW burrow' });
		expect(second.unchanged).toHaveLength(4);
		expect([...second.created, ...second.updated, ...second.trashed, ...second.skippedConflicts]).toEqual([]);
		expect(inRoot(h)).toEqual(['Movement/burrow.md', ...LANDED]);
	});

	test('a stopped run, resumed: the second run adds to the record and Sync updates every page in place', async () => {
		const h = await harness(caseInsensitive);
		seedTicket(h);
		const first = await migrate(h, { shouldAbort: () => h.fileManager.renamed.length === 1 });
		expect(first.migrated).toHaveLength(1);
		expect(first.aborted).toBe(true);
		expect(state(h).incomplete).toBe(true);
		const second = await migrate(h);
		expect(second.migrated).toHaveLength(2);
		expect(state(h).migrated.sort()).toEqual([CLIMB, HIGH, GREED]); // the first run's move stays on record
		const report = await sync(h, RELEASE);
		expect(report.updated.sort()).toEqual([CLIMB, HIGH, GREED]);
		expect(inRoot(h)).toEqual(LANDED);
	});

	test('the process dies between the record and the move: the next run moves and adopts the file', async () => {
		const h = await harness(caseInsensitive);
		seedTicket(h);
		let die: (() => void) | null = null;
		h.fileManager.beforeRename = () => { die ??= frozen(h); };
		await migrate(h);
		die!();
		h.fileManager.beforeRename = null;
		expect(state(h).landed).toMatchObject({ [CLIMB]: LANDED[0] });
		expect(h.vault.files.has(at(OLD_CLIMB))).toBe(true);

		await migrate(h);
		const report = await sync(h, RELEASE);
		expect(report.updated.sort()).toEqual([CLIMB, HIGH, GREED]);
		expect(inRoot(h)).toEqual(LANDED);
	});

	test('the process dies between the move and the adoption: the sync-start reconcile adopts from the record', async () => {
		const h = await harness(caseInsensitive);
		seedTicket(h);
		let die: (() => void) | null = null;
		const rename = h.fileManager.renameFile.bind(h.fileManager);
		h.fileManager.renameFile = async (file, to) => {
			await rename(file, to);
			die ??= frozen(h);
		};
		await migrate(h);
		die!();
		expect(manifestKeys(h)).toEqual([]);
		expect(h.vault.text(at(LANDED[0]))).toBe('old climb');

		expect(await h.plugin.migrationService.reconcile(ROOT)).toBe(1);
		expect(manifestKeys(h)).toEqual([CLIMB]);
		await migrate(h);
		const report = await sync(h, RELEASE);
		expect(report.updated.sort()).toEqual([CLIMB, HIGH, GREED]);
		expect(inRoot(h)).toEqual(LANDED);
	});

	test('an edited moved page is kept and reported by Sync under its real path, and no second copy appears', async () => {
		const h = await harness(caseInsensitive);
		seedTicket(h);
		await migrate(h);
		await sync(h, RELEASE);
		h.vault.setText(at(LANDED[0]), 'NEW climb + mine');
		const report = await sync(h, { ...RELEASE, [CLIMB]: 'NEWER climb' });
		expect(report.keptEdited).toEqual([LANDED[0]]);
		expect(h.vault.text(at(LANDED[0]))).toBe('NEW climb + mine');
		expect(inRoot(h)).toEqual(LANDED);
		expect(manifestKeys(h)).toEqual([CLIMB, HIGH, GREED]);
	});

	test('a page the release removed is trashed from Movement/', async () => {
		const h = await harness(caseInsensitive);
		seedTicket(h);
		await migrate(h);
		await sync(h, RELEASE);
		const report = await sync(h, { [HIGH]: 'NEW high', [GREED]: 'NEW greed' });
		expect(report.trashed).toEqual([CLIMB]);
		expect(h.fileManager.trashed).toEqual([at(LANDED[0])]);
		expect(inRoot(h)).toEqual(LANDED.slice(1));
	});

	test('a release that only changes a folder\'s capitals updates the file it installed and never trashes it', async () => {
		const h = await harness(caseInsensitive);
		await sync(h, { [CLIMB]: 'one', [HIGH]: 'same' });
		const report = await sync(h, { 'Movement/climb-or-swim.md': 'two', 'Movement/high-ground.md': 'same' });
		expect(report.updated).toEqual(['Movement/climb-or-swim.md']);
		expect(report.unchanged).toEqual(['Movement/high-ground.md']);
		expect([...report.trashed, ...report.keptModified, ...report.skippedConflicts]).toEqual([]);
		expect(h.fileManager.trashed).toEqual([]);
		expect(inRoot(h)).toEqual([CLIMB, HIGH]);
		expect(textsAt(h, [CLIMB, HIGH])).toEqual(['two', 'same']);
		expect(manifestKeys(h)).toEqual(['Movement/climb-or-swim.md', 'Movement/high-ground.md']);
		const back = await sync(h, { [CLIMB]: 'three', [HIGH]: 'same' });
		expect(back.updated).toEqual([CLIMB]);
		expect(h.fileManager.trashed).toEqual([]);
		expect(inRoot(h)).toEqual([CLIMB, HIGH]);
	});

	test('the user\'s own file at the landing path blocks the move, and is never adopted or written', async () => {
		const h = await harness(caseInsensitive);
		seedTicket(h);
		h.vault.setText(at(LANDED[0]), 'mine');
		const planned = await plan(h);
		expect(planned.blocked).toEqual([{ fromPath: at(OLD_CLIMB), toPath: at(LANDED[0]) }]);
		const report = await h.plugin.migrationService.execute(planned);
		expect(report.blocked).toEqual(planned.blocked);
		expect(h.vault.text(report.reportNotePath as string)).toContain(`${at(OLD_CLIMB)}  →  ${at(LANDED[0])}`);
		expect(manifestKeys(h)).toEqual([HIGH, GREED]);
		const synced = await sync(h, RELEASE);
		expect(synced.skippedConflicts).toEqual([LANDED[0]]);
		expect(h.vault.text(at(LANDED[0]))).toBe('mine');
		expect(h.vault.text(at(OLD_CLIMB))).toBe('old climb');
		expect(h.vault.paths().filter((p) => p.toLowerCase() === at(CLIMB).toLowerCase() && p !== at(OLD_CLIMB))).toEqual([at(LANDED[0])]);
	});

	test.each([['the landing path', LANDED[0]], ['the exact path, no odd folder', CLIMB]])(
		'a file that appears at %s after the preview blocks the move at move time and is never adopted', async (_name, where) => {
			const h = await harness(caseInsensitive);
			if (where === CLIMB) h.vault.setText(at('Rules/x.md'), 'no mapping');
			h.vault.setText(at(where === CLIMB ? 'Old/a.md' : 'Movement/a.md'), 'no mapping');
			h.vault.setText(at(where === CLIMB ? 'Rules/Movement/Climb Or Swim.md' : OLD_CLIMB), 'old climb');
			if (where === CLIMB) {
				(h.plugin.migrationService as unknown as { mapOverride: unknown }).mapOverride = {
					...migrationMap(), paths: { 'Rules/Movement/Climb Or Swim.md': [CLIMB] },
				};
			}
			const planned = await plan(h);
			expect(planned.renames).toHaveLength(1);
			h.vault.setText(at(where), 'mine');
			const report = await h.plugin.migrationService.execute(planned, { writeReportNote: false });
			expect(report.blocked).toEqual([{ fromPath: planned.renames[0].fromPath, toPath: at(where) }]);
			expect(report.migrated).toEqual([]);
			expect(state(h).migrated).toEqual([]);
			expect(state(h).landed).toBeUndefined();
			expect(manifestKeys(h)).toEqual([]);
			await sync(h, RELEASE);
			expect(h.vault.text(at(where))).toBe('mine');
		});

	test('an old state file without the new field adopts nothing at a differently spelled path', async () => {
		const h = await harness(caseInsensitive);
		h.vault.setText(at(LANDED[0]), 'mine');
		h.vault.adapter.store.set(STATE_PATH, JSON.stringify({ schemaVersion: 1, root: ROOT, migrated: [CLIMB], declined: false, incomplete: false, updatedAt: 'x' }));
		const report = await sync(h, RELEASE);
		expect(report.skippedConflicts).toEqual([LANDED[0]]);
		expect(h.vault.text(at(LANDED[0]))).toBe('mine');
		expect(manifestKeys(h)).toEqual([HIGH, GREED]);
		expect(inRoot(h)).toEqual([LANDED[0], LANDED[1], GREED]); // no Negotiation/ here
	});

	test.each([
		['a string', 'Movement/climb-or-swim.md'], ['null', null], ['a number value', { [CLIMB]: 5 }],
		['another file name', { [CLIMB]: 'Movement/mine.md' }], ['a path out of the folder', { [CLIMB]: '../mine.md' }],
	])('a malformed landing record (%s) reads as none', async (_name, landed) => {
		const h = await harness(caseInsensitive);
		h.vault.setText(at('Movement/climb-or-swim.md'), 'mine');
		h.vault.setText(at('Movement/mine.md'), 'also mine');
		h.vault.setText('mine.md', 'outside');
		h.vault.adapter.store.set(STATE_PATH, JSON.stringify({ schemaVersion: 1, root: ROOT, migrated: [CLIMB], landed, declined: false, incomplete: false, updatedAt: 'x' }));
		expect(await h.plugin.migrationService.reconcile(ROOT)).toBe(0);
		expect(manifestKeys(h)).toEqual([]);
	});

	test('an empty Career/ is used by both engines', async () => {
		const [oldRelative, newRelative] = Object.entries(migrationMap().paths)
			.map(([key, entry]) => [key, entry[0]] as const).find(([, to]) => to.startsWith('career/')) as readonly [string, string];
		const landed = newRelative.replace('career/', 'Career/');
		const migrated = await harness(caseInsensitive);
		await migrated.vault.createFolder(ROOT);
		await migrated.vault.createFolder(at('Career'));
		migrated.vault.setText(at(oldRelative), 'old');
		await migrate(migrated);
		await sync(migrated, { [newRelative]: 'NEW' });
		expect(inRoot(migrated)).toEqual([landed]);

		const fresh = await harness(caseInsensitive);
		await fresh.vault.createFolder(ROOT);
		await fresh.vault.createFolder(at('Career'));
		const report = await sync(fresh, { [newRelative]: 'NEW' });
		expect(report.created).toEqual([newRelative]);
		expect(inRoot(fresh)).toEqual([landed]);
		expect(fresh.vault.folders.has(at('career'))).toBe(false);
	});
});

describe('folders that only a case-sensitive disk can hold side by side', () => {
	test('DS Compendium/ and ds compendium/: nothing is moved or synced into the other one', async () => {
		const h = await harness();
		// seeded first: the other folder's spellings are listed before this one's
		h.vault.setText('ds compendium/movement/mine.md', 'mine');
		h.vault.setText('ds compendium/negotiation/mine.md', 'mine');
		seedTicket(h);
		await migrate(h);
		await sync(h, { ...RELEASE, 'movement/burrow.md': 'NEW burrow' });
		expect(h.vault.paths().filter((p) => p.startsWith('ds compendium/'))).toEqual(
			['ds compendium/movement/mine.md', 'ds compendium/negotiation/mine.md']);
		expect(inRoot(h)).toEqual(['Movement/burrow.md', ...LANDED]);
	});

	test('Movement/ and movement/: the exact spelling wins in both engines', async () => {
		const h = await harness();
		h.vault.setText(at('movement/mine.md'), 'mine');
		seedTicket(h);
		await migrate(h);
		const report = await sync(h, { ...RELEASE, 'movement/burrow.md': 'NEW burrow' });
		expect(report.updated.sort()).toEqual([CLIMB, HIGH, GREED]);
		expect(inRoot(h)).toEqual(['Negotiation/greed.md', 'movement/burrow.md', CLIMB, HIGH, 'movement/mine.md'].sort());
	});

	test('two odd spellings and no exact one: both engines take the first in plain string order', async () => {
		const h = await harness();
		h.vault.setText(at('MoveMent/mine.md'), 'mine');
		h.vault.setText(at('MOVEMENT/mine.md'), 'mine');
		h.vault.setText(at(OLD_CLIMB.replace('Movement/', 'Rules/Movement/')), 'no mapping');
		h.vault.setText(at(OLD_CLIMB), 'old climb');
		await migrate(h);
		await sync(h, { [CLIMB]: 'NEW climb', 'movement/burrow.md': 'NEW burrow' });
		expect(inRoot(h).filter((p) => /\/(climb-or-swim|burrow)\.md$/.test(p))).toEqual(['MOVEMENT/burrow.md', 'MOVEMENT/climb-or-swim.md']);
	});
});

describe('a disk that ignores letter case: a file differing only in the case of its name', () => {
	test('Movement/Burrow.md: burrow.md is skipped and reported, the rest of the Sync goes on', async () => {
		const h = await harness(true);
		h.vault.setText(at('Movement/Burrow.md'), 'my burrow');
		const report = await sync(h, { 'movement/burrow.md': 'NEW burrow', ...RELEASE });
		expect(report.skippedConflicts).toEqual(['Movement/burrow.md']);
		expect(report.created.sort()).toEqual([CLIMB, HIGH, GREED]);
		expect(h.vault.text(at('Movement/Burrow.md'))).toBe('my burrow');
		expect(manifestKeys(h)).toEqual([CLIMB, HIGH, GREED]);
	});

	test('any other failed write still fails the Sync', async () => {
		const h = await harness(true);
		h.vault.failWrites.add(at('movement/burrow.md'));
		await expect(sync(h, { 'movement/burrow.md': 'NEW burrow' })).rejects.toThrow('EACCES');
		expect(h.vault.adapter.store.has(MANIFEST_PATH)).toBe(false);
	});
});

describe('a vault with no odd folder', () => {
	test('lands at the map\'s own paths and writes no landing record', async () => {
		const h = await harness();
		h.vault.setText(at('Rules/Movement/x.md'), 'no mapping');
		const [oldGreed] = Object.entries(migrationMap().paths).find(([key, entry]) => key.startsWith('Rules/') && entry[0] === GREED) as [string, unknown];
		h.vault.setText(at(oldGreed), 'old greed');
		const report = await migrate(h);
		expect(report.migrated.map((r) => r.toPath)).toEqual([at(GREED)]);
		expect(state(h)).not.toHaveProperty('landed');
		const synced = await sync(h, RELEASE);
		expect(synced.updated).toEqual([GREED]);
		expect(synced.created.sort()).toEqual([CLIMB, HIGH]);
		expect(inRoot(h)).toEqual(['Rules/Movement/x.md', CLIMB, HIGH, GREED].sort());
		expect(manifestKeys(h)).toEqual([CLIMB, HIGH, GREED]);
	});
});

// GH #366, review B1 — the migration claims a destination before it moves into it. A claim is only worth keeping for a
// file that really arrived: `reconcile` adopts whatever sits at a claimed path, and the next Sync overwrites it.
const CAREERS = Object.entries(migrationMap().paths)
	.filter(([key, entry]) => key.startsWith('Rules/Careers/') && entry[0].startsWith('career/'))
	.map(([key, entry]) => [key, entry[0]] as const)
	.sort(([a], [b]) => (a < b ? -1 : 1));

interface Claim {
	/** Two old paths in the order the plan moves them, their release paths and where each lands. */
	old: [string, string];
	dest: [string, string];
	landing: [string, string];
}
const SPELLINGS: Record<string, Claim> = {
	'a differently spelled folder': { old: [OLD_CLIMB, OLD_HIGH], dest: [CLIMB, HIGH], landing: [LANDED[0], LANDED[1]] },
	'the exact path': {
		old: [CAREERS[0][0], CAREERS[1][0]], dest: [CAREERS[0][1], CAREERS[1][1]], landing: [CAREERS[0][1], CAREERS[1][1]],
	},
};
const releaseOf = (c: Claim): Record<string, string> => ({ [c.dest[0]]: 'NEW one', [c.dest[1]]: 'NEW two' });

async function claimHarness(c: Claim, caseInsensitive: boolean): Promise<SyncHarness> {
	const h = await harness(caseInsensitive);
	h.vault.setText(at(c.old[0]), 'old one');
	h.vault.setText(at(c.old[1]), 'old two');
	// the odd folder is the user's: it is there whether or not anything moves into it
	if (c.landing[0] !== c.dest[0]) h.vault.setText(at('Movement/keep.md'), 'keep');
	return h;
}

/** However a run ends, the record holds only what really moved. */
function expectRecord(h: SyncHarness, moved: string[]): void {
	expect(state(h).migrated).toEqual(moved);
	expect((state(h) as { pending?: unknown }).pending).toEqual({}); // empty, not absent: this version wrote the record
}

/** The user's file at `rel` comes through a Sync byte for byte, and never becomes the plugin's. */
async function expectStaysTheirs(h: SyncHarness, c: Claim, i: 0 | 1, rel: string): Promise<void> {
	await sync(h, releaseOf(c));
	expect(h.vault.text(at(rel))).toBe('MINE');
	expect(manifestKeys(h)).not.toContain(c.dest[i]);
}

describe.each(Object.keys(SPELLINGS))('a claim that never moved is not adopted (%s)', (spelling) => {
	const c = SPELLINGS[spelling];

	describe.each([false, true])('caseInsensitive=%s', (ci) => {
		test('the file appears after the preview', async () => {
			const h = await claimHarness(c, ci);
			const planned = await plan(h);
			h.vault.setText(at(c.landing[0]), 'MINE');
			await h.plugin.migrationService.execute(planned, { writeReportNote: false });
			await expectStaysTheirs(h, c, 0, c.landing[0]);
		});

		test('the file appears between the check and the rename', async () => {
			const h = await claimHarness(c, ci);
			h.fileManager.beforeRename = (from) => { if (from === at(c.old[0])) h.vault.setText(at(c.landing[0]), 'MINE'); };
			const report = await migrate(h);
			h.fileManager.beforeRename = null;
			expect(report.failed.map((f) => f.fromPath)).toEqual([at(c.old[0])]);
			await expectStaysTheirs(h, c, 0, c.landing[0]);
		});

		test('the move fails, then the user renames the file by hand and adds notes', async () => {
			const h = await claimHarness(c, ci);
			h.fileManager.failRenames.add(at(c.old[0]));
			await migrate(h);
			h.vault.files.delete(at(c.old[0]));
			h.vault.setText(at(c.landing[0]), 'MINE');
			await expectStaysTheirs(h, c, 0, c.landing[0]);
		});

		test('the backup fails, then the user renames the file by hand', async () => {
			const h = await claimHarness(c, ci);
			const planned = await plan(h);
			h.vault.failWrites.add(`${planned.backupFolder}/${c.old[0]}`);
			await h.plugin.migrationService.execute(planned, { writeReportNote: false });
			h.vault.files.delete(at(c.old[0]));
			h.vault.setText(at(c.landing[0]), 'MINE');
			await expectStaysTheirs(h, c, 0, c.landing[0]);
		});

		test('the source vanishes before its move', async () => {
			const h = await claimHarness(c, ci);
			const planned = await plan(h);
			h.vault.files.delete(at(c.old[0]));
			await h.plugin.migrationService.execute(planned, { writeReportNote: false });
			h.vault.setText(at(c.landing[0]), 'MINE');
			await expectStaysTheirs(h, c, 0, c.landing[0]);
		});

		test('a stopped run, then the user writes the page themselves', async () => {
			const h = await claimHarness(c, ci);
			await migrate(h, { shouldAbort: () => h.fileManager.renamed.length === 1 });
			expectRecord(h, [c.dest[0]]);
			h.vault.setText(at(c.landing[1]), 'MINE');
			await expectStaysTheirs(h, c, 1, c.landing[1]);
			expect(h.vault.text(at(c.landing[0]))).toBe('NEW one'); // the file that did move
		});

		test.each(['move', 'backup'])('a run that throws during the %s phase', async (phase) => {
			const h = await claimHarness(c, ci);
			const planned = await plan(h);
			const onProgress = (_done: number, _total: number, at_?: string): void => { if (at_ === phase) throw new Error('boom'); };
			await expect(h.plugin.migrationService.execute(planned, { writeReportNote: false, onProgress })).rejects.toThrow('boom');
			// a run that threw before its first move still owes them all
			if (phase === 'backup') expect(state(h).incomplete).toBe(true);
			expectRecord(h, phase === 'backup' ? [] : [c.dest[0]]);
			h.vault.setText(at(c.landing[1]), 'MINE');
			await expectStaysTheirs(h, c, 1, c.landing[1]);
		});

		test('a manifest written for another folder does not vouch for a claim', async () => {
			const h = await claimHarness(c, ci);
			h.vault.adapter.store.set(MANIFEST_PATH, JSON.stringify({
				schemaVersion: 1, source: 's', releaseTag: 'v0', locale: 'en', format: 'md-dse', root: 'Other', syncedAt: 'x',
				files: { [c.dest[0]]: 'aa', [c.dest[1]]: 'bb' },
			}));
			h.fileManager.failRenames.add(at(c.old[0]));
			h.fileManager.failRenames.add(at(c.old[1]));
			await migrate(h);
			h.vault.files.delete(at(c.old[0]));
			h.vault.setText(at(c.landing[0]), 'MINE');
			await h.plugin.migrationService.reconcile(ROOT);
			expect(state(h).migrated).toEqual([]);
			await expectStaysTheirs(h, c, 0, c.landing[0]);
		});

		test('the process dies before the move and the user writes the page', async () => {
			const h = await claimHarness(c, ci);
			let die: (() => void) | null = null;
			h.fileManager.beforeRename = () => { die ??= frozen(h); };
			await migrate(h);
			die!();
			h.fileManager.beforeRename = null;
			h.vault.setText(at(c.landing[0]), 'MINE');
			await expectStaysTheirs(h, c, 0, c.landing[0]);
		});

		test('the process dies before the move, a Sync runs, and only then the old file is renamed by hand', async () => {
			const h = await claimHarness(c, ci);
			let die: (() => void) | null = null;
			h.fileManager.beforeRename = () => { die ??= frozen(h); };
			await migrate(h);
			die!();
			h.fileManager.beforeRename = null;
			expect(await h.plugin.migrationService.reconcile(ROOT)).toBe(0);
			expect(state(h).migrated).toEqual([]);
			h.vault.files.delete(at(c.old[0]));
			h.vault.setText(at(c.landing[0]), 'MINE');
			await expectStaysTheirs(h, c, 0, c.landing[0]);
		});

		test.each(['the landing path is taken', 'the source is gone', 'the backup failed'])(
			'the withdrawal is on disk at once (%s): a death at the next move keeps it', async (why) => {
				const h = await claimHarness(c, ci);
				const planned = await plan(h);
				if (why === 'the source is gone') h.vault.files.delete(at(c.old[0]));
				else if (why === 'the backup failed') h.vault.failWrites.add(`${planned.backupFolder}/${c.old[0]}`);
				else h.vault.setText(at(c.landing[0]), 'MINE');
				let die: (() => void) | null = null;
				h.fileManager.beforeRename = () => { die ??= frozen(h); };
				await h.plugin.migrationService.execute(planned, { writeReportNote: false });
				die!();
				h.fileManager.beforeRename = null;
				expect(state(h).migrated).toEqual([c.dest[1]]);
				h.vault.files.delete(at(c.old[0]));
				h.vault.setText(at(c.landing[0]), 'MINE');
				await expectStaysTheirs(h, c, 0, c.landing[0]);
			});

		test('a source that disappears during a run that then stops leaves no claim', async () => {
			const h = await claimHarness(c, ci);
			h.fileManager.beforeRename = () => { h.vault.files.delete(at(c.old[1])); };
			await migrate(h, { shouldAbort: () => h.fileManager.renamed.length === 1 });
			h.fileManager.beforeRename = null;
			h.vault.setText(at(c.landing[1]), 'MINE');
			await expectStaysTheirs(h, c, 1, c.landing[1]);
		});

		test('a claim an older version left for a file it never moved is off the record before anything moves', async () => {
			const h = await claimHarness(c, ci);
			h.vault.files.delete(at(c.old[1]));
			h.vault.adapter.store.set(STATE_PATH, JSON.stringify({
				schemaVersion: 1, root: ROOT, migrated: [c.dest[1]], declined: false, incomplete: true, updatedAt: 'x',
			}));
			let die: (() => void) | null = null;
			h.fileManager.beforeRename = () => { die ??= frozen(h); };
			await migrate(h);
			die!();
			h.fileManager.beforeRename = null;
			expect(state(h).migrated).toEqual([c.dest[0]]);
			h.vault.setText(at(c.landing[1]), 'MINE');
			await expectStaysTheirs(h, c, 1, c.landing[1]);
		});

		test('a run that moves nothing still writes its manifest', async () => {
			const h = await claimHarness(c, ci);
			h.fileManager.failRenames.add(at(c.old[0]));
			h.fileManager.failRenames.add(at(c.old[1]));
			await migrate(h);
			expectRecord(h, []);
			expect(h.vault.adapter.store.has(MANIFEST_PATH)).toBe(true);
			expect(manifestKeys(h)).toEqual([]);
		});

		test('a rename that throws after it moved the file keeps the claim', async () => {
			const h = await claimHarness(c, ci);
			const rename = h.fileManager.renameFile.bind(h.fileManager);
			h.fileManager.renameFile = async (file, to) => {
				await rename(file, to);
				throw new Error('could not update links');
			};
			const report = await migrate(h);
			expect(report.failed).toHaveLength(2);
			expect(manifestKeys(h)).toEqual([...c.dest].sort());
			await sync(h, releaseOf(c));
			expect([h.vault.text(at(c.landing[0])), h.vault.text(at(c.landing[1]))]).toEqual(['NEW one', 'NEW two']);
		});
	});

	test.each([['another spelling of the folder', false]])('the file appears at %s: it is not adopted either', async () => {
		if (c.landing[0] === c.dest[0]) return; // one spelling only
		const h = await claimHarness(c, false);
		h.fileManager.failRenames.add(at(c.old[0]));
		await migrate(h);
		h.vault.files.delete(at(c.old[0]));
		h.vault.setText(at(c.dest[0]), 'MINE');
		await expectStaysTheirs(h, c, 0, c.dest[0]);
	});
});

describe('a recorded landing path is the only place adopted from', () => {
	test('the moved page is gone from it and the user wrote a note at the release\'s own path', async () => {
		const h = await harness();
		h.vault.setText(at(OLD_CLIMB), 'old climb');
		let die: (() => void) | null = null;
		const rename = h.fileManager.renameFile.bind(h.fileManager);
		h.fileManager.renameFile = async (file, to) => {
			await rename(file, to);
			die ??= frozen(h);
		};
		await migrate(h);
		die!();
		h.vault.files.delete(at(LANDED[0]));
		h.vault.setText(at(CLIMB), 'MINE');
		expect(await h.plugin.migrationService.reconcile(ROOT)).toBe(0);
		await sync(h, { [CLIMB]: 'NEW climb' });
		expect(h.vault.text(at(CLIMB))).toBe('MINE');
		expect(manifestKeys(h)).toEqual([]);
	});
});

describe('a file that did move before the process died is still adopted', () => {
	const COUNT = 205; // across the 200-file window
	const number = (i: number): string => String(i).padStart(3, '0');
	test.each([0, 100, 199, 200, 204])('death right after move %i', async (last) => {
		const h = await harness();
		(h.plugin.migrationService as unknown as { mapOverride: unknown }).mapOverride = {
			...migrationMap(),
			paths: Object.fromEntries(Array.from({ length: COUNT }, (_, i) => [`Old/f${number(i)}.md`, [`new/f${number(i)}.md`]])),
		};
		for (let i = 0; i < COUNT; i++) h.vault.setText(at(`Old/f${number(i)}.md`), `old ${i}`);
		await h.vault.createFolder(at('New'));
		let die: (() => void) | null = null;
		const rename = h.fileManager.renameFile.bind(h.fileManager);
		h.fileManager.renameFile = async (file, to) => {
			await rename(file, to);
			if (h.fileManager.renamed.length === last + 1) die = frozen(h);
		};
		await migrate(h);
		die!();
		await h.plugin.migrationService.reconcile(ROOT);
		expect(manifestKeys(h)).toEqual(Array.from({ length: last + 1 }, (_, i) => `new/f${number(i)}.md`));
	}, 120000);
});

describe('the landing is decided when the file is moved', () => {
	test('the odd folder appears between the preview and the move', async () => {
		const h = await harness();
		h.vault.setText(at(OLD_GREED), 'old greed');
		h.vault.setText(at(RULES_CLIMB), 'old climb');
		const planned = await plan(h);
		expect(planned.renames.map((r) => r.toPath)).toContain(at(CLIMB));
		await h.vault.createFolder(at('MOVEMENT'));
		const report = await h.plugin.migrationService.execute(planned, { writeReportNote: false });
		expect(report.migrated.map((r) => r.toPath)).toContain(at('MOVEMENT/climb-or-swim.md'));
		const synced = await sync(h, RELEASE);
		expect(synced.updated.sort()).toEqual([CLIMB, GREED]);
		expect(h.vault.text(at('MOVEMENT/climb-or-swim.md'))).toBe('NEW climb');
		expect(h.vault.files.has(at(CLIMB))).toBe(false);
	});

	test('the odd folder disappears between the preview and the move', async () => {
		const h = await harness();
		h.vault.setText(at(RULES_CLIMB), 'old climb');
		await h.vault.createFolder(at('MOVEMENT'));
		const planned = await plan(h);
		expect(planned.renames.map((r) => r.toPath)).toEqual([at('MOVEMENT/climb-or-swim.md')]);
		h.vault.folders.delete(at('MOVEMENT'));
		const report = await h.plugin.migrationService.execute(planned, { writeReportNote: false });
		expect(report.migrated.map((r) => r.toPath)).toEqual([at(CLIMB)]);
		expect(manifestKeys(h)).toEqual([CLIMB]);
	});

	test('a landing record another writer added during the run is merged and adopted', async () => {
		const h = await harness();
		h.vault.setText(at(OLD_GREED), 'old greed');
		h.vault.setText(at('Movement/High Ground.md'), 'not in the plan');
		const planned = await plan(h);
		const only = { ...planned, renames: planned.renames.filter((r) => r.newRelative === GREED) };
		h.fileManager.beforeRename = () => {
			const onDisk = state(h) as { migrated: string[]; landed?: Record<string, string> };
			onDisk.migrated.push(HIGH);
			onDisk.landed = { ...onDisk.landed, [HIGH]: LANDED[1] };
			h.vault.adapter.store.set(STATE_PATH, JSON.stringify(onDisk));
			h.vault.setText(at(LANDED[1]), 'moved by the other writer');
		};
		await h.plugin.migrationService.execute(only, { writeReportNote: false });
		expect(manifestKeys(h)).toContain(HIGH);
	});
});

describe('guards of the Sync', () => {
	test('a write error while a file differing only in case exists still fails the Sync', async () => {
		const h = await harness(true);
		h.vault.setText(at('Movement/Burrow.md'), 'my burrow');
		h.vault.failWrites.add(at('Movement/burrow.md'));
		await expect(sync(h, { 'movement/burrow.md': 'NEW burrow' })).rejects.toThrow('EACCES');
		expect(h.vault.adapter.store.has(MANIFEST_PATH)).toBe(false);
	});

	test('"already exists" with only an unrelated file in the folder still fails the Sync', async () => {
		const h = await harness(true);
		h.vault.setText(at('Movement/mine.md'), 'mine');
		jest.spyOn(h.vault, 'createBinary').mockRejectedValue(new Error('File already exists.'));
		await expect(sync(h, { 'movement/burrow.md': 'NEW burrow' })).rejects.toThrow('already exists');
	});

	test('a first Sync into a missing DS Compendium/ creates it, whatever ds compendium/ holds', async () => {
		const h = await harness();
		h.vault.setText('ds compendium/movement/mine.md', 'mine');
		await sync(h, { [CLIMB]: 'NEW climb' });
		expect(inRoot(h)).toEqual([CLIMB]);
		expect(h.vault.paths()).toContain('ds compendium/movement/mine.md');
		expect(h.vault.paths()).not.toContain(`ds compendium/${CLIMB}`);
	});

	test('the hash of an old key speaks only for the file that key names', async () => {
		const h = await harness();
		await sync(h, { [CLIMB]: 'one' });
		h.vault.setText(at(LANDED[0]), 'MINE'); // a second folder, the exact spelling of the new key
		const report = await sync(h, { [LANDED[0]]: 'two' });
		expect(report.skippedConflicts).toEqual([LANDED[0]]);
		expect(report.trashed).toEqual([CLIMB]);
		expect(manifestKeys(h)).toEqual([]);
		expect(h.vault.text(at(LANDED[0]))).toBe('MINE');
	});

	test('an old manifest whose folder is "/" names a kept file in full', async () => {
		const h = await harness();
		h.vault.setText('Movement/x.md', 'edited');
		h.vault.adapter.store.set(MANIFEST_PATH, JSON.stringify({
			schemaVersion: 1, source: 's', releaseTag: 'v0', locale: 'en', format: 'md-dse', root: '/', syncedAt: 'x', files: { 'movement/x.md': 'aa' },
		}));
		const report = await sync(h, { [CLIMB]: 'NEW climb' });
		expect(report.keptModified).toEqual(['Movement/x.md']);
	});
});

// GH #366, review M1 — 7.0.7 wrote no `pending` and never took a claim back. Such a record is still on disk after the
// update: a claim in it is dropped while any old path of its page is still there.
const shaOf = async (text: string): Promise<string> =>
	Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))))
		.map((b) => b.toString(16).padStart(2, '0')).join('');

type Left = 'a failed move' | 'a stopped run' | 'a crash';
/** The disk 7.0.7 leaves: one of the two pages moved, the other not, both claimed. */
async function leftBy707(c: Claim, ci: boolean, how: Left): Promise<{ h: SyncHarness; moved: 0 | 1; unmoved: 0 | 1 }> {
	const h = await claimHarness(c, ci);
	const [moved, unmoved]: [0 | 1, 0 | 1] = how === 'a failed move' ? [1, 0] : [0, 1];
	h.vault.files.delete(at(c.old[moved]));
	h.vault.setText(at(c.landing[moved]), 'old moved');
	if (how !== 'a crash') {
		// 7.0.7 looked at the release's own path, so it adopted nothing under a differently spelled folder
		const files = c.landing[moved] === c.dest[moved] ? { [c.dest[moved]]: await shaOf('old moved') } : {};
		h.vault.adapter.store.set(MANIFEST_PATH, JSON.stringify({
			schemaVersion: 1, source: 's', releaseTag: 'migrated:x', locale: 'en', format: 'md-dse', root: ROOT, syncedAt: 'x', files,
		}));
	}
	h.vault.adapter.store.set(STATE_PATH, JSON.stringify({
		schemaVersion: 1, root: ROOT, migrated: [...c.dest], declined: false, incomplete: how !== 'a failed move', updatedAt: 'x',
	}));
	return { h, moved, unmoved };
}

describe.each(Object.keys(SPELLINGS))('a record 7.0.7 left (%s)', (spelling) => {
	const c = SPELLINGS[spelling];
	const odd = c.landing[0] !== c.dest[0];

	describe.each(['a failed move', 'a stopped run', 'a crash'] as Left[])('%s', (how) => {
		describe.each([false, true])('caseInsensitive=%s', (ci) => {
			// the release's own spelling is a second place only on a disk that tells the two apart
			const spots = odd && !ci ? ['landing', 'release'] : ['landing'];
			test.each(spots)('Sync straight away keeps the user\'s note at the %s path', async (spot) => {
				const { h, moved, unmoved } = await leftBy707(c, ci, how);
				const rel = spot === 'landing' ? c.landing[unmoved] : c.dest[unmoved];
				h.vault.setText(at(rel), 'MINE');
				await expectStaysTheirs(h, c, unmoved, rel);
				if (!odd) expect(h.vault.text(at(c.landing[moved]))).toBe(moved === 0 ? 'NEW one' : 'NEW two');
				else expect(h.vault.text(at(c.landing[moved]))).toBe('old moved'); // D5: never guessed by letter case
			});

			test('finishing the migration, then Sync, keeps it too', async () => {
				const { h, moved, unmoved } = await leftBy707(c, ci, how);
				h.vault.setText(at(c.landing[unmoved]), 'MINE');
				await migrate(h);
				await expectStaysTheirs(h, c, unmoved, c.landing[unmoved]);
				if (!odd) expect(h.vault.text(at(c.landing[moved]))).toBe(moved === 0 ? 'NEW one' : 'NEW two');
			});

			test.each(['markDeclined', 'markSettled'] as const)('it is still an older record after %s', async (writer) => {
				const { h, unmoved } = await leftBy707(c, ci, how);
				await h.plugin.migrationService[writer](ROOT);
				h.vault.setText(at(c.landing[unmoved]), 'MINE');
				await expectStaysTheirs(h, c, unmoved, c.landing[unmoved]);
			});
		});
	});

	test.each([['a text', 'x'], ['a list', ['a']], ['a number value', { [c.dest[1]]: 5 }]])(
		'a `pending` that is %s counts as absent', async (_name, pending) => {
			const { h, unmoved } = await leftBy707(c, false, 'a crash');
			h.vault.adapter.store.set(STATE_PATH, JSON.stringify({ ...state(h), pending }));
			h.vault.setText(at(c.landing[unmoved]), 'MINE');
			await expectStaysTheirs(h, c, unmoved, c.landing[unmoved]);
		});

	// the drop is written down: without that the claim counts again once the old page is gone
	test('a claim the adoption dropped stays dropped: the user then renames the old page by hand and edits it', async () => {
		const { h, unmoved } = await leftBy707(c, false, 'a crash');
		await h.plugin.migrationService.reconcile(ROOT);
		h.vault.files.delete(at(c.old[unmoved]));
		h.vault.setText(at(c.dest[unmoved]), 'MINE');
		await expectStaysTheirs(h, c, unmoved, c.dest[unmoved]);
	});
});

test('a record 7.0.7 left: any old path of the page speaks against the claim, not only the first in the map', async () => {
	const olds = Object.entries(migrationMap().paths).filter(([, entry]) => entry[0] === CLIMB).map(([old]) => old);
	expect(olds.length).toBeGreaterThan(1);
	const h = await harness();
	h.vault.setText(at(olds[1]), 'old climb');
	h.vault.setText(at(CLIMB), 'MINE');
	h.vault.adapter.store.set(STATE_PATH, JSON.stringify({ schemaVersion: 1, root: ROOT, migrated: [CLIMB], declined: false, incomplete: false, updatedAt: 'x' }));
	await sync(h, { [CLIMB]: 'NEW climb' });
	expect(h.vault.text(at(CLIMB))).toBe('MINE');
	expect(manifestKeys(h)).toEqual([]);
});

describe('a record this version wrote is not taken for an older one', () => {
	const two = (): unknown => ({ ...migrationMap(), paths: { 'Old/a.md': ['new/a.md'], 'Older/a.md': ['new/a.md'] } });

	test('a death just before the manifest is written: the moved page is adopted although another old path is there', async () => {
		const h = await harness();
		(h.plugin.migrationService as unknown as { mapOverride: unknown }).mapOverride = two();
		h.vault.setText(at('Old/a.md'), 'old');
		h.vault.setText(at('Older/a.md'), 'older');
		let die: (() => void) | null = null;
		const write = h.vault.adapter.write.bind(h.vault.adapter);
		h.vault.adapter.write = async (path: string, data: string): Promise<void> => {
			if (path.startsWith(MANIFEST_PATH)) die ??= frozen(h);
			await write(path, data);
		};
		await migrate(h);
		die!();
		h.vault.adapter.write = write;
		expect(manifestKeys(h)).toEqual([]);
		expect(await h.plugin.migrationService.reconcile(ROOT)).toBe(1);
		expect(manifestKeys(h)).toEqual(['new/a.md']);
	});

	test('a fresh record, and one a real Sync emptied, carry an empty `pending`', async () => {
		const h = await harness();
		await h.plugin.migrationService.markDeclined(ROOT);
		expect((state(h) as { pending?: unknown }).pending).toEqual({});
		h.vault.adapter.store.set(STATE_PATH, JSON.stringify({ schemaVersion: 1, root: ROOT, migrated: [CLIMB], declined: false, incomplete: false, updatedAt: 'x' }));
		await h.plugin.migrationService.forgetMovedPaths();
		expect(state(h)).toMatchObject({ migrated: [], pending: {} });
	});
});

describe('claims and state writes', () => {
	test('a state write that fails inside the adoption does not stop the manifest: a later edit is kept', async () => {
		const c = SPELLINGS['the exact path'];
		const h = await claimHarness(c, false);
		const write = h.vault.adapter.write.bind(h.vault.adapter);
		let stateWrites = 0;
		h.vault.adapter.write = async (path: string, data: string): Promise<void> => {
			if (path === STATE_PATH && stateWrites++ > 0) throw new Error('ENOSPC');
			await write(path, data);
		};
		await migrate(h, { shouldAbort: () => h.fileManager.renamed.length === 1 });
		h.vault.adapter.write = write;
		expect(manifestKeys(h)).toEqual([c.dest[0]]);
		h.vault.setText(at(c.landing[0]), 'MINE');
		await sync(h, releaseOf(c));
		expect(h.vault.text(at(c.landing[0]))).toBe('MINE');
	});

	test.each(Object.keys(SPELLINGS))('a rename that throws and leaves a file at neither path takes its claim back (%s)', async (spelling) => {
		const c = SPELLINGS[spelling];
		const h = await claimHarness(c, false);
		const rename = h.fileManager.renameFile.bind(h.fileManager);
		h.fileManager.renameFile = async (file, to) => {
			if (file.path !== at(c.old[0])) return rename(file, to);
			h.vault.files.delete(file.path);
			throw new Error('gone');
		};
		await migrate(h);
		h.vault.setText(at(c.landing[0]), 'MINE');
		await expectStaysTheirs(h, c, 0, c.landing[0]);
	});

	test.each(Object.keys(SPELLINGS))('an old file already gone is not claimed: a death right after the record is written (%s)', async (spelling) => {
		const c = SPELLINGS[spelling];
		const h = await claimHarness(c, false);
		const planned = await plan(h);
		h.vault.files.delete(at(c.old[0]));
		let die: (() => void) | null = null;
		const write = h.vault.adapter.write.bind(h.vault.adapter);
		h.vault.adapter.write = async (path: string, data: string): Promise<void> => {
			await write(path, data);
			if (path === STATE_PATH) die ??= frozen(h);
		};
		await h.plugin.migrationService.execute(planned, { writeReportNote: false });
		die!();
		h.vault.adapter.write = write;
		expect(state(h).migrated).toEqual([c.dest[1]]);
		h.vault.setText(at(c.landing[0]), 'MINE');
		await expectStaysTheirs(h, c, 0, c.landing[0]);
	});

	test.each(Object.keys(SPELLINGS))('a file that is back by the time of its move is claimed first, then moved and adopted (%s)', async (spelling) => {
		const c = SPELLINGS[spelling];
		const h = await claimHarness(c, false);
		const planned = await plan(h);
		h.vault.files.delete(at(c.old[1]));
		let die: (() => void) | null = null;
		h.fileManager.beforeRename = (from) => { if (from === at(c.old[0])) h.vault.setText(at(c.old[1]), 'old two'); };
		const rename = h.fileManager.renameFile.bind(h.fileManager);
		h.fileManager.renameFile = async (file, to) => {
			const from = file.path;
			await rename(file, to);
			if (from === at(c.old[1])) die ??= frozen(h);
		};
		await h.plugin.migrationService.execute(planned, { writeReportNote: false });
		die!();
		await h.plugin.migrationService.reconcile(ROOT);
		expect(manifestKeys(h)).toEqual([...c.dest].sort());
	});

	test.each(Object.keys(SPELLINGS))('a death just before that late move: the user\'s note at its new path is kept (%s)', async (spelling) => {
		const c = SPELLINGS[spelling];
		const h = await claimHarness(c, false);
		const planned = await plan(h);
		h.vault.files.delete(at(c.old[1]));
		let die: (() => void) | null = null;
		h.fileManager.beforeRename = (from) => {
			if (from === at(c.old[0])) h.vault.setText(at(c.old[1]), 'old two');
			if (from === at(c.old[1])) die ??= frozen(h);
		};
		await h.plugin.migrationService.execute(planned, { writeReportNote: false });
		die!();
		h.fileManager.beforeRename = null;
		expect(h.vault.text(at(c.old[1]))).toBe('old two'); // it died with the move still to make
		h.vault.setText(at(c.landing[1]), 'MINE');
		await expectStaysTheirs(h, c, 1, c.landing[1]);
	});
});
