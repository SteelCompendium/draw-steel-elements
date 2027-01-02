// SC-710 — a note you edited is never trashed by Sync, on the second Sync or any later one, in a vault that ran the
// 7.0.0 migration. The REAL plugin (onload over the harness vault, fixture release server). Every scenario runs twice
// where it can: in a vault that ran the migration ("migrated") and in a vault that never did ("never", the control).
// Owner ruling D1: after the first real Sync the two behave the same. D2: a user's own note at a path a real Sync
// stopped managing is never adopted by the sync-start reconcile either.
import { Notice } from '../../mocks/obsidian';
import {
	MANIFEST_PATH, STATE_PATH, captureWindows, control, makeSyncHarness, seedLegacyTree, settle, until, windowTitles,
} from '../../fakes/syncHarness';
import type { SyncHarness } from '../../fakes/syncHarness';
import { migrationMap } from '@/data/CompendiumMigration';
import { sha256Hex } from '@/data/manifest';

const ROOT = 'DS Compendium';
const MIGRATION_PREVIEW = 'Move your compendium to the 7.0.0 layout';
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

type Kind = 'migrated' | 'never';
interface World { h: SyncHarness; a: string; b: string; c: string; pairs: Array<{ oldRelative: string; newRelative: string }> }
const at = (rel: string): string => `${ROOT}/${rel}`;
const stateOf = (h: SyncHarness): { migrated: string[]; incomplete: boolean; declined: boolean } | null => {
	const raw = h.vault.adapter.store.get(STATE_PATH);
	return raw === undefined ? null : JSON.parse(raw);
};
const manifestOf = (h: SyncHarness): { releaseTag: string; files: Record<string, string> } | null => {
	const raw = h.vault.adapter.store.get(MANIFEST_PATH);
	return raw === undefined ? null : JSON.parse(raw);
};

/** Three compendium notes a, b, c. "migrated": moved from their legacy paths by the real migration engine (no Sync yet).
 *  "never": nothing yet — the first Sync creates them. */
async function world(kind: Kind): Promise<World> {
	const h = await makeSyncHarness();
	const pairs = kind === 'migrated'
		? seedLegacyTree(h.vault, 3)
		: Object.entries(migrationMap().paths).slice(0, 3).map(([oldRelative, entry]) => ({ oldRelative, newRelative: entry[0] }));
	const [a, b, c] = pairs.map((p) => p.newRelative);
	if (kind === 'migrated') {
		const plan = await h.plugin.migrationService.plan(ROOT);
		await h.plugin.migrationService.execute(plan, { writeReportNote: false });
		expect(h.vault.files.has(at(b))).toBe(true);
	}
	return { h, a, b, c, pairs };
}
let tagN = 0;
/** Publish a release and run the user's Sync command (main.syncCompendium: reconcile, then sync). */
async function syncCmd(w: Pick<World, 'h'>, files: Record<string, string>, tag?: string): Promise<void> {
	const t = tag ?? `v${100 + tagN++}`;
	w.h.server.publish(t, files);
	await w.h.plugin.syncCompendium();
	await settle(2);
}
/** The bare `syncService.sync` the migration window's "Sync the compendium now" calls (no reconcile first). */
async function syncBare(w: World, files: Record<string, string>): Promise<void> {
	w.h.server.publish(`v${100 + tagN++}`, files);
	await w.h.plugin.syncService.sync({ root: ROOT, locale: w.h.plugin.settings.compendiumLocale });
}
const rel = (w: World, which: { a?: string; b?: string; c?: string }): Record<string, string> => {
	const out: Record<string, string> = {};
	if (which.a !== undefined) out[w.a] = which.a;
	if (which.b !== undefined) out[w.b] = which.b;
	if (which.c !== undefined) out[w.c] = which.c;
	return out;
};
const outcomeB = (w: World) => ({
	bText: w.h.vault.text(at(w.b)),
	bTrashed: w.h.fileManager.trashed.filter((p) => p === at(w.b)).length,
});

const KINDS: Kind[] = ['migrated', 'never'];

describe('ticket repro (P8c/P8d): an edited note a release removes is kept, and the next Sync keeps it too', () => {
	test.each(KINDS)('P8c (%s): v4, edit b, v5 changes b (kept), v6 removes b (kept), v6 again → b untouched, never trashed', async (kind) => {
		const w = await world(kind);
		await syncCmd(w, rel(w, { a: 'A4', b: 'B4', c: 'C4' }));
		w.h.vault.setText(at(w.b), 'B4 + mine');
		await syncCmd(w, rel(w, { a: 'A4', b: 'B5', c: 'C4' }));
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		expect(outcomeB(w)).toEqual({ bText: 'B4 + mine', bTrashed: 0 });
		Notice.notices.length = 0;
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		expect(outcomeB(w)).toEqual({ bText: 'B4 + mine', bTrashed: 0 });
		expect(Notice.notices.join('\n')).toContain('0 removed');
	});
	test.each(KINDS)('P8d (%s): v4, edit b, v6 removes b (kept), v6 again, v7 again → b untouched, never trashed', async (kind) => {
		const w = await world(kind);
		await syncCmd(w, rel(w, { a: 'A4', b: 'B4', c: 'C4' }));
		w.h.vault.setText(at(w.b), 'B4 + mine');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		await syncCmd(w, rel(w, { a: 'A7', c: 'C4' }));
		expect(outcomeB(w)).toEqual({ bText: 'B4 + mine', bTrashed: 0 });
	});
	test.each(KINDS)('P8e (%s): the FIRST Sync is the window\'s bare "Sync now" (no reconcile), then the P8d sequence', async (kind) => {
		const w = await world(kind);
		await syncBare(w, rel(w, { a: 'A4', b: 'B4', c: 'C4' }));
		expect(w.h.vault.text(at(w.b))).toBe('B4');
		w.h.vault.setText(at(w.b), 'B4 + mine');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		expect(outcomeB(w)).toEqual({ bText: 'B4 + mine', bTrashed: 0 });
	});
});

describe('D2: a user\'s own note at a path a real Sync stopped managing is never adopted', () => {
	test.each(KINDS)('D2a (%s): user deletes b, v6 removes b, user writes their own b, two Syncs → own b survives', async (kind) => {
		const w = await world(kind);
		await syncCmd(w, rel(w, { a: 'A4', b: 'B4', c: 'C4' }));
		w.h.vault.files.delete(at(w.b));
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		w.h.vault.setText(at(w.b), 'my own b');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		expect(outcomeB(w)).toEqual({ bText: 'my own b', bTrashed: 0 });
	});
	test.each(KINDS)('D2b (%s): as D2a, then v7 brings b back → own b is skipped as the user\'s, never overwritten', async (kind) => {
		const w = await world(kind);
		await syncCmd(w, rel(w, { a: 'A4', b: 'B4', c: 'C4' }));
		w.h.vault.files.delete(at(w.b));
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		w.h.vault.setText(at(w.b), 'my own b');
		await syncCmd(w, rel(w, { a: 'A4', b: 'B7', c: 'C4' }), 'v7');
		expect(outcomeB(w)).toEqual({ bText: 'my own b', bTrashed: 0 });
		expect(Notice.notices.join('\n')).toContain('skipped to protect your changes');
	});
	test.each(KINDS)('D2c (%s): unedited b trashed by v6 (correct), user writes their own b, two Syncs → own b survives (b trashed exactly once)', async (kind) => {
		const w = await world(kind);
		await syncCmd(w, rel(w, { a: 'A4', b: 'B4', c: 'C4' }));
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		expect(outcomeB(w)).toEqual({ bText: undefined, bTrashed: 1 });
		w.h.vault.setText(at(w.b), 'my own b');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		expect(outcomeB(w)).toEqual({ bText: 'my own b', bTrashed: 1 });
	});
});

describe('Q2 a second migration run AFTER a real Sync', () => {
	test('run 2 adopts ITS OWN move (c, updated by the next Sync) and does not re-adopt the dropped b', async () => {
		const w = await world('migrated');
		await syncCmd(w, rel(w, { a: 'A4', b: 'B4' })); // c is not in the release: the moved (unedited) c is trashed, as designed
		expect(w.h.vault.files.has(at(w.c))).toBe(false);
		w.h.vault.setText(at(w.b), 'B4 + mine');
		await syncCmd(w, rel(w, { a: 'A4' }), 'v6');
		expect(manifestOf(w.h)!.files[w.b]).toBeUndefined();
		// c's legacy file reappears (restored from a backup) → the manual Migrate run moves it to the free path c
		const pc = w.pairs[2];
		w.h.vault.setText(at(pc.oldRelative), `legacy ${pc.oldRelative}`);
		const plan = await w.h.plugin.migrationService.plan(ROOT);
		expect(plan.renames.map((r) => r.newRelative)).toEqual([w.c]);
		await w.h.plugin.migrationService.execute(plan, { writeReportNote: false });
		const m = manifestOf(w.h)!;
		expect({ cAdopted: m.files[w.c] !== undefined, bAdopted: m.files[w.b] !== undefined }).toEqual({ cAdopted: true, bAdopted: false });
		Notice.notices.length = 0;
		await syncCmd(w, rel(w, { a: 'A4', c: 'C7' }), 'v7');
		expect(w.h.vault.text(at(w.c))).toBe('C7'); // updated: adopted by run 2, not skipped as the user's
		expect(Notice.notices.join('\n')).not.toContain('skipped to protect your changes');
		expect(outcomeB(w)).toEqual({ bText: 'B4 + mine', bTrashed: 0 });
		await syncCmd(w, rel(w, { a: 'A4', c: 'C7' }), 'v7');
		expect(outcomeB(w)).toEqual({ bText: 'B4 + mine', bTrashed: 0 });
	});
});

describe('Q3 an interrupted migration, then "Sync without moving", then the ticket sequence', () => {
	test('the moved files are adopted and updated by that Sync; an edited moved note later removed upstream survives two Syncs', async () => {
		const h = await makeSyncHarness();
		const pairs = seedLegacyTree(h.vault, 25);
		let moves = 0;
		h.fileManager.beforeRename = () => { moves++; };
		const plan = await h.plugin.migrationService.plan(ROOT);
		const report = await h.plugin.migrationService.execute(plan, { writeReportNote: false, shouldAbort: () => moves >= 2 });
		expect(report.aborted).toBe(true);
		expect(stateOf(h)).toMatchObject({ incomplete: true });
		const moved = report.migrated.map((r) => r.newRelative);
		expect(moved).toHaveLength(2);
		const all = Object.fromEntries(pairs.map((p) => [p.newRelative, `official ${p.newRelative}`]));
		h.server.publish('v4', all);
		await h.plugin.syncCompendium();
		await settle();
		expect(windowTitles()).toEqual([MIGRATION_PREVIEW]);
		control('migration.preview.sync-anyway').click();
		await until(() => Notice.notices.join('\n').includes('compendium v4 synced'), 'the sync without moving');
		for (const r of moved) expect(h.vault.text(at(r))).toBe(`official ${r}`);
		const [x] = moved;
		h.vault.setText(at(x), 'official + mine');
		const v6 = { ...all };
		delete v6[x];
		h.server.publish('v6', v6);
		await h.plugin.syncCompendium();
		await h.plugin.syncCompendium();
		await h.plugin.syncCompendium();
		expect(h.vault.text(at(x))).toBe('official + mine');
		expect(h.fileManager.trashed.filter((p) => p === at(x))).toEqual([]);
	});
});

describe('Q4 crash windows around the first real Sync after a migration', () => {
	test('X1 crash AFTER the prune: the prune succeeded, then every manifest write fails on the first Sync (the old manifest stays) → the next Sync still UPDATES the moved files (still managed), and the ticket sequence holds', async () => {
		const w = await world('migrated');
		const adapter = w.h.vault.adapter;
		const realWrite = adapter.write.bind(adapter);
		let fail = true;
		let failed = 0;
		jest.spyOn(adapter, 'write').mockImplementation(async (p: string, d: string) => {
			if (p === `${MANIFEST_PATH}.tmp` && fail) { failed++; throw new Error('EIO manifest'); }
			return realWrite(p, d);
		});
		const before = manifestOf(w.h);
		w.h.server.publish('v4', rel(w, { a: 'A4', b: 'B4', c: 'C4' }));
		await w.h.plugin.syncCompendium().catch(() => {});
		expect(failed).toBe(2); // the Sync's own save, then the record of the failed Sync (GH #272)
		expect(manifestOf(w.h)).toEqual(before);
		fail = false;
		await syncCmd(w, rel(w, { a: 'A4', b: 'B4', c: 'C4' }), 'v4');
		expect(Notice.notices.join('\n')).not.toContain('skipped to protect your changes');
		expect([w.h.vault.text(at(w.a)), w.h.vault.text(at(w.b))]).toEqual(['A4', 'B4']);
		w.h.vault.setText(at(w.b), 'B4 + mine');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v6');
		expect(outcomeB(w)).toEqual({ bText: 'B4 + mine', bTrashed: 0 });
	});
	test('X2r a LATER Sync whose prune fails (a second Migrate run made the list non-empty again) keeps every path in the manifest (GH #272 adds what it wrote); the next Syncs keep b and update c', async () => {
		const w = await world('migrated');
		await syncCmd(w, rel(w, { a: 'A4', b: 'B4' })); // c is not in the release: the moved, unedited c is trashed
		w.h.vault.setText(at(w.b), 'B4 + mine');
		const pc = w.pairs[2];
		w.h.vault.setText(at(pc.oldRelative), `legacy ${pc.oldRelative}`); // c's legacy file reappears
		await w.h.plugin.migrationService.execute(await w.h.plugin.migrationService.plan(ROOT), { writeReportNote: false });
		expect(stateOf(w.h)!.migrated).toEqual([w.c]); // the list is non-empty again on a LATER Sync
		const adapter = w.h.vault.adapter;
		const realWrite = adapter.write.bind(adapter);
		let fail = true;
		let failed = 0;
		jest.spyOn(adapter, 'write').mockImplementation(async (p: string, d: string) => {
			if (p === STATE_PATH && fail) { failed++; throw new Error('EIO state'); }
			return realWrite(p, d);
		});
		const before = manifestOf(w.h)!;
		w.h.server.publish('v6', rel(w, { a: 'A4', c: 'C6' })); // b removed upstream
		await w.h.plugin.syncCompendium().catch(() => {});
		expect(failed).toBeGreaterThan(0); // the injected failure FIRED: the prune was attempted and failed
		expect(manifestOf(w.h)).toEqual({ ...before, files: { ...before.files, [w.c]: await sha256Hex(new TextEncoder().encode('C6')) } }); // b is still listed, as installed
		fail = false;
		await syncCmd(w, rel(w, { a: 'A4', c: 'C6' }), 'v6');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C6' }), 'v6');
		expect(outcomeB(w)).toEqual({ bText: 'B4 + mine', bTrashed: 0 });
		expect(w.h.vault.text(at(w.c))).toBe('C6');
		expect(stateOf(w.h)!.migrated).toEqual([]);
	});
});

describe('Q4b the prune itself fails on the FIRST Sync after the migration (this pins the order: prune, then manifest save)', () => {
	test('X3 b edited after the move; the PRUNE fails on the first Sync (the state write throws, so the Sync fails and the manifest keeps every path) → two later Syncs keep b', async () => {
		const w = await world('migrated');
		w.h.vault.setText(at(w.b), 'legacy b + mine');
		const adapter = w.h.vault.adapter;
		const realWrite = adapter.write.bind(adapter);
		let fail = true;
		let failed = 0;
		jest.spyOn(adapter, 'write').mockImplementation(async (p: string, d: string) => {
			if (p === STATE_PATH && fail) { failed++; throw new Error('EIO state'); }
			return realWrite(p, d);
		});
		w.h.server.publish('v4', rel(w, { a: 'A4', c: 'C4' }));
		await w.h.plugin.syncCompendium().catch(() => {});
		expect(failed).toBeGreaterThan(0); // the prune was attempted on this Sync
		fail = false;
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v4');
		await syncCmd(w, rel(w, { a: 'A4', c: 'C4' }), 'v4');
		expect(outcomeB(w)).toEqual({ bText: 'legacy b + mine', bTrashed: 0 });
	});
});

describe('R: moves recorded but never adopted are adopted BEFORE the Sync that forgets them (the two bare Sync paths of the migration window)', () => {
	test('R1 process death mid-run, then the Migrate command, then "Sync without moving", then 2 Syncs → the moved files are updated', async () => {
		const h = await makeSyncHarness();
		const pairs = seedLegacyTree(h.vault, 25);
		let moves = 0;
		h.fileManager.beforeRename = () => (moves++ >= 2 ? new Promise<void>(() => {}) : undefined); // the process "dies" on the 3rd move
		const plan = await h.plugin.migrationService.plan(ROOT);
		void h.plugin.migrationService.execute(plan, { writeReportNote: false });
		await until(() => moves >= 3, 'the run to hang on move 3');
		h.fileManager.beforeRename = null;
		const moved = pairs.slice(0, 2).map((p) => p.newRelative);
		expect(stateOf(h)).toMatchObject({ incomplete: true });
		expect(manifestOf(h)).toBeNull(); // no checkpoint adoption below 200 moves
		const all = Object.fromEntries(pairs.map((p) => [p.newRelative, `official ${p.newRelative}`]));
		h.server.publish('v4', all);
		await h.plugin.migrateCompendium();
		await until(() => document.querySelector('[data-dse-control="migration.preview.sync-anyway"]') !== null, 'the preview');
		control('migration.preview.sync-anyway').click();
		await until(() => Notice.notices.join('\n').includes('compendium v4 synced'), 'the sync without moving');
		for (const r of moved) expect(h.vault.text(at(r))).toBe(`official ${r}`); // updated by THAT Sync, not skipped as the user's
		await syncCmd({ h }, all, 'v4');
		await syncCmd({ h }, all, 'v4');
		expect(moved.map((r) => h.vault.text(at(r)))).toEqual(moved.map((r) => `official ${r}`));
		expect(Object.keys(manifestOf(h)!.files)).toEqual(expect.arrayContaining(moved));
	});

	test('R2 the run\'s final manifest write fails (the run still reports success), "Sync the compendium now", then 2 Syncs → the moved files are updated', async () => {
		const h = await makeSyncHarness();
		const pairs = seedLegacyTree(h.vault, 3);
		const all = Object.fromEntries(pairs.map((p) => [p.newRelative, `official ${p.newRelative}`]));
		h.server.publish('v4', all);
		const adapter = h.vault.adapter;
		const realWrite = adapter.write.bind(adapter);
		let failManifest = true;
		jest.spyOn(adapter, 'write').mockImplementation(async (p: string, d: string) => {
			if (failManifest && p === `${MANIFEST_PATH}.tmp`) throw new Error('EIO manifest');
			return realWrite(p, d);
		});
		await h.plugin.migrateCompendium();
		control('migration.preview.move').click();
		await until(() => document.querySelector('[data-dse-control="migration.summary.sync-now"]') !== null, 'the summary');
		failManifest = false;
		expect(manifestOf(h)).toBeNull();
		control('migration.summary.sync-now').click();
		await until(() => Notice.notices.join('\n').includes('compendium v4 synced'), 'the sync after the move');
		for (const p of pairs) expect(h.vault.text(at(p.newRelative))).toBe(`official ${p.newRelative}`);
		await syncCmd({ h }, all, 'v4');
		await syncCmd({ h }, all, 'v4');
		expect(pairs.map((p) => h.vault.text(at(p.newRelative)))).toEqual(pairs.map((p) => `official ${p.newRelative}`));
		expect(Object.keys(manifestOf(h)!.files).sort()).toEqual(pairs.map((p) => p.newRelative).sort());
	});

	test.each([
		['Sync without moving', 'migration.preview.sync-anyway'],
		['Sync the compendium now', 'migration.summary.sync-now'],
	])('R3 "%s" with a failing reconcile: no Sync, the failure is logged (not swallowed), nothing stays busy', async (_name, ctl) => {
		const h = await makeSyncHarness();
		const pairs = seedLegacyTree(h.vault, 3);
		h.server.publish('v4', Object.fromEntries(pairs.map((p) => [p.newRelative, `official ${p.newRelative}`])));
		await h.plugin.migrateCompendium();
		if (ctl === 'migration.summary.sync-now') {
			control('migration.preview.move').click();
			await until(() => document.querySelector('[data-dse-control="migration.summary.sync-now"]') !== null, 'the summary');
		} else {
			await until(() => document.querySelector('[data-dse-control="migration.preview.sync-anyway"]') !== null, 'the preview');
		}
		const syncSpy = jest.spyOn(h.plugin.syncService, 'sync');
		jest.spyOn(h.plugin.migrationService, 'reconcile').mockRejectedValue(new Error('EIO reconcile'));
		control(ctl).click();
		await settle(5);
		expect(syncSpy).not.toHaveBeenCalled();
		expect(console.error).toHaveBeenCalledWith('Draw Steel Elements: compendium sync could not start:', expect.objectContaining({ message: 'EIO reconcile' }));
		expect(h.plugin.syncService.isBusy()).toBe(false);
	});
});
