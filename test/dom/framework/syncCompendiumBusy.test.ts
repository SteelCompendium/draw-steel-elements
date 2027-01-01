// SC-243 — main.syncCompendium's own use of CompendiumSyncService's busy lock, driven
// through the REAL onload() plugin lifecycle (same makeLoadedPlugin() pattern
// test/dom/views/settings-tab.test.ts uses for its D4 suite) rather than a hand-built
// fake — this is the one place that proves the re-entrant token actually plumbs through
// main.ts and does not refuse itself (B3's no-self-deadlock requirement), not just that
// CompendiumSyncService's own API supports it in isolation (see
// test/unit/data/compendiumSyncBusy.test.ts for that half, and its network-controllable
// fakes for the "a genuinely concurrent run is refused" proof at the service level).
import DrawSteelAdmonitionPlugin from 'main';
import { App, Notice, requestUrl, flushAsync, type FakeVault } from '../../mocks/obsidian';
import { SYNC_BUSY_NOTICE, type CompendiumBusyKind } from '@/data/CompendiumSyncService';
import type { MigrationPlan } from '@/data/CompendiumMigration';
import { seedMockCompendiumFolder } from '../../fakes/compendiumLike';

// SC-243 fix round 1 (review L1): both legacy-flow modals are mocked so the ordering
// fix inside their callbacks (main.ts) can be exercised WITHOUT any real modal DOM —
// the constructor's captured arguments are all these tests need (the destructured
// `onChoice` callback / `callbacks.syncAnyway`), and `.open()` on the fake instance is
// a no-op. Explicit factory mocks (not bare `jest.mock(path)` automocking) so the
// returned instance's shape is exactly what `main.ts`'s `.open()` call needs, with no
// dependency on how far automock walks the real `DseModal` prototype chain.
jest.mock('@views/LegacyCompendiumModal', () => ({
	LegacyCompendiumModal: jest.fn().mockImplementation(() => ({ open: jest.fn() })),
}));
jest.mock('@views/CompendiumMigrationModal', () => ({
	CompendiumMigrationModal: jest.fn().mockImplementation(() => ({ open: jest.fn() })),
}));
import { LegacyCompendiumModal } from '@views/LegacyCompendiumModal';
import { CompendiumMigrationModal } from '@views/CompendiumMigrationModal';

async function makeLoadedPlugin(): Promise<DrawSteelAdmonitionPlugin> {
	const app = new App();
	// SC-243 fix round 1 (L1 tests): `offerMigration`'s `syncAnyway` calls `markSettled`
	// and the shared `App` mock (test/mocks/obsidian-core.ts) carries no `fileManager`
	// at all. SC-653: the folder trash is `vault.trash(folder, false)` (the mock vault
	// records it); `trashFile` stays stubbed so a test can assert it is NEVER used for
	// the folder (under "Permanently delete" it would delete for good).
	(app as unknown as { fileManager: { trashFile: jest.Mock } }).fileManager = {
		trashFile: jest.fn(async () => {}),
	};
	const plugin = new DrawSteelAdmonitionPlugin(
		app as never, { id: 'draw-steel-elements', version: 'test' } as never);
	await plugin.onload();
	return plugin;
}

/** Seeds the fake vault so `syncCompendium` reaches the "Existing compendium folder found" branch
 *  (manifest null, root folder holds files, NOT a detected legacy layout, no migration pending, and the
 *  folder LOOKS like a compendium: SC-653 only offers the trash for one — 20 files at 7.0.0 compendium
 *  paths, plus a note of the user's own). Returns the folder. */
async function seedLegacyModalTrigger(plugin: DrawSteelAdmonitionPlugin) {
	const root = plugin.settings.compendiumDestinationDirectory; // 'DS Compendium' default
	const vault = plugin.app.vault as unknown as FakeVault;
	const folder = await seedMockCompendiumFolder(vault, root);
	folder.children.push(vault.setFile(`${root}/homebrew.md`, 'not a compendium file'));
	return folder;
}

function stubMigrationPlan(plugin: DrawSteelAdmonitionPlugin, root: string): jest.SpyInstance {
	const plan: MigrationPlan = {
		root,
		detection: { root, filesInRoot: 1, legacyPaths: 1, newLayoutPaths: 0, isLegacyLayout: false },
		renames: [{
			fromPath: `${root}/old.md`, toPath: `${root}/new/path.md`,
			oldRelative: 'old.md', newRelative: 'new/path.md', modified: false,
		}],
		blocked: [], unmapped: [], alreadyInPlace: [], backupCount: 0, backupFolder: `${root}/.backup`,
	};
	return jest.spyOn(plugin.migrationService, 'plan').mockResolvedValue(plan);
}

describe('SC-243 — main.syncCompendium busy lock', () => {
	beforeEach(() => {
		Notice.notices.length = 0;
		(requestUrl as jest.Mock).mockClear();
	});

	test('a single call does not refuse itself: syncService.sync actually runs under the token syncCompendium already holds', async () => {
		const plugin = await makeLoadedPlugin();
		// The mocked requestUrl resolves 200 with an empty body — no matching release
		// asset, so this run fails DOWNSTREAM of the guard, not because of it. That
		// failure is exactly what proves the guard let it through: if syncCompendium's
		// own `sync(options, token)` call tried to re-acquire a lock it already held,
		// it would refuse (Notice + null) before ever reaching requestUrl at all.
		await expect(plugin.syncCompendium()).rejects.toThrow();
		expect(requestUrl).toHaveBeenCalled();
		expect(Notice.notices).not.toContain(SYNC_BUSY_NOTICE);
		// B4: busy cleared on the thrown error.
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test('a second call while the first is genuinely in flight IS refused — exact-wording Notice, no second prelude/sync run', async () => {
		const plugin = await makeLoadedPlugin();
		// syncCompendium acquires the lock SYNCHRONOUSLY (beginOperation runs before its
		// first await), so by the time this line returns, busy is already true.
		const first = plugin.syncCompendium();
		expect(plugin.syncService.isBusy()).toBe(true);
		expect(plugin.syncService.currentBusy()).toBe('sync');

		const callsBeforeSecond = (requestUrl as jest.Mock).mock.calls.length;
		await plugin.syncCompendium(); // refused — resolves normally, does not throw
		expect(Notice.notices).toContain(SYNC_BUSY_NOTICE);
		// The refused call never reached the network at all.
		expect((requestUrl as jest.Mock).mock.calls.length).toBe(callsBeforeSecond);

		// Let the surviving run finish (it fails downstream, same as the solo-call test).
		await expect(first).rejects.toThrow();
		expect(plugin.syncService.isBusy()).toBe(false);
	});
});

// SC-243 fix round 1 (review L1, owner FOLD, required): the legacy-modal choice and
// `syncAnyway` both used to do a real (if non-destructive-by-Obsidian's-trash, still
// irreversible-in-effect) action — trashing the configured root, or settling migration
// state — BEFORE the busy guard that sits inside `syncService.sync(...)`. A sync already
// in flight when the user answers the modal would have its OWN destination folder
// trashed out from under it. The fix takes the lock at the very top of each callback,
// before that side effect, so a refusal happens before anything runs — mirroring
// `syncCompendium`'s own lock-first shape.
describe('SC-243 fix round 1 (review L1) — legacy-flow callbacks are lock-first, not guard-last', () => {
	beforeEach(() => {
		Notice.notices.length = 0;
		(LegacyCompendiumModal as unknown as jest.Mock).mockClear();
		(CompendiumMigrationModal as unknown as jest.Mock).mockClear();
	});

	test('LegacyCompendiumModal onChoice(true): a sync already in flight refuses the choice BEFORE trashing the root — no vault.trash call, no second sync', async () => {
		const plugin = await makeLoadedPlugin();
		await seedLegacyModalTrigger(plugin);

		// Reach the LegacyCompendiumModal branch: manifest is null, the root folder has
		// children, and it is not a detected legacy layout — main.ts's own precondition.
		await plugin.syncCompendium();
		expect(LegacyCompendiumModal).toHaveBeenCalledTimes(1);
		const onChoice = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0][3] as
			(trashOldRoot: boolean) => void;
		// syncCompendium's own busy span is already released — hand-off to the modal
		// clears it (B4) — so the lock is free here, exactly like the real timing gap
		// between the modal opening and the user's eventual click.
		expect(plugin.syncService.isBusy()).toBe(false);

		// A second, genuinely concurrent sync starts while the modal sits open.
		const token = plugin.syncService.beginOperation('sync');
		expect(token).not.toBeNull();
		const trashFile = (plugin.app.fileManager as unknown as { trashFile: jest.Mock }).trashFile;
		const trash = jest.spyOn(plugin.app.vault, 'trash');
		const syncSpy = jest.spyOn(plugin.syncService, 'sync');

		onChoice(true); // fire-and-forget void IIFE inside main.ts
		await flushAsync(2);

		// The bug this fix closes: pre-fix, the trash ran unconditionally BEFORE the
		// guard, so this call would have already happened by the time the busy Notice
		// (also pre-fix, from the later bare sync() call) appeared.
		expect(trash).not.toHaveBeenCalled();
		expect(trashFile).not.toHaveBeenCalled();
		expect(syncSpy).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(SYNC_BUSY_NOTICE);

		plugin.syncService.endOperation(token!);
	});

	// SC-243 fix round 2 (review fix1 F1): the round-1 idle test stubbed `sync` out
	// entirely, so it could pass even if `onChoice` silently dropped the token before
	// calling `sync()` — a real bug the reviewer reproduced by deleting the token
	// argument at `main.ts:747`, which makes the callback refuse ITSELF every idle run
	// (a busy Notice fires, no sync happens) while this suite stayed green. Three
	// assertions close that hole: the token genuinely reaches `sync()` (not just "some
	// second argument"), the lock reads `'sync'` WHILE the trash is happening (not just
	// "eventually true"), and no busy Notice ever fires on this idle path.
	test('LegacyCompendiumModal onChoice(true): idle — syncs under its own lock with the real token reaching sync(), which trashes the root with vault.trash(folder, false) before it writes (#268), and no busy Notice', async () => {
		const plugin = await makeLoadedPlugin();
		const folder = await seedLegacyModalTrigger(plugin);
		await plugin.syncCompendium();
		const onChoice = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0][3] as
			(trashOldRoot: boolean) => void;

		const trashFile = (plugin.app.fileManager as unknown as { trashFile: jest.Mock }).trashFile;
		const trash = jest.spyOn(plugin.app.vault, 'trash');
		const syncSpy = jest.spyOn(plugin.syncService, 'sync').mockResolvedValue(null);
		const callOrder: string[] = [];
		let busyDuringTrash: CompendiumBusyKind | null | undefined;
		trash.mockImplementation(async () => {
			callOrder.push('trash');
			busyDuringTrash = plugin.syncService.currentBusy();
		});
		// #268: the trash is handed to sync(), which runs it once the release is downloaded and read.
		syncSpy.mockImplementation(async (_options, _token, beforeApply) => {
			callOrder.push('sync');
			await beforeApply?.();
			return null;
		});

		onChoice(true);
		await flushAsync(2);

		expect(callOrder).toEqual(['sync', 'trash']);
		// SC-653 (D2): the vault's own .trash folder (system = false), never fileManager.trashFile, which deletes for good under "Permanently delete"
		expect(trash).toHaveBeenCalledWith(folder, false);
		expect(trashFile).not.toHaveBeenCalled();
		expect(Notice.notices).toContain('Draw Steel Elements: moved "DS Compendium" to the ".trash" folder at the top of your vault.');
		expect(syncSpy).toHaveBeenCalledWith(expect.anything(), expect.any(Symbol), expect.any(Function));
		expect(busyDuringTrash).toBe('sync'); // the lock was genuinely held while trashing
		expect(Notice.notices).not.toContain(SYNC_BUSY_NOTICE);
		expect(plugin.syncService.isBusy()).toBe(false); // released after its own run
	});

	test("offerMigration's syncAnyway: a sync already in flight refuses the choice BEFORE markSettled — no state write, no second sync", async () => {
		const plugin = await makeLoadedPlugin();
		const root = plugin.settings.compendiumDestinationDirectory;
		stubMigrationPlan(plugin, root);

		await plugin.migrateCompendium();
		expect(CompendiumMigrationModal).toHaveBeenCalledTimes(1);
		const callbacks = (CompendiumMigrationModal as unknown as jest.Mock).mock.calls[0][2] as
			{ syncAnyway: () => void };

		const token = plugin.syncService.beginOperation('sync');
		expect(token).not.toBeNull();
		const markSettledSpy = jest.spyOn(plugin.migrationService, 'markSettled');
		const syncSpy = jest.spyOn(plugin.syncService, 'sync');

		callbacks.syncAnyway();
		await flushAsync(2);

		// Pre-fix, markSettled ran unconditionally before the guard — settling migration
		// state even though the sync it was clearing the way for was about to be refused.
		expect(markSettledSpy).not.toHaveBeenCalled();
		expect(syncSpy).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(SYNC_BUSY_NOTICE);

		plugin.syncService.endOperation(token!);
	});

	// SC-243 fix round 2 (review fix1 F1): the same idle-path proof as the
	// LegacyCompendiumModal test above, for `syncAnyway` — the reviewer reproduced the
	// same self-refusal bug by dropping the token at `main.ts:834`.
	test("offerMigration's syncAnyway: idle — settles migration state THEN syncs, under its own lock, with the real token reaching sync() and no busy Notice", async () => {
		const plugin = await makeLoadedPlugin();
		const root = plugin.settings.compendiumDestinationDirectory;
		stubMigrationPlan(plugin, root);

		await plugin.migrateCompendium();
		const callbacks = (CompendiumMigrationModal as unknown as jest.Mock).mock.calls[0][2] as
			{ syncAnyway: () => void };

		const markSettledSpy = jest.spyOn(plugin.migrationService, 'markSettled');
		const syncSpy = jest.spyOn(plugin.syncService, 'sync').mockResolvedValue(null);
		const callOrder: string[] = [];
		let busyDuringSettle: CompendiumBusyKind | null | undefined;
		markSettledSpy.mockImplementation(async () => {
			callOrder.push('settle');
			busyDuringSettle = plugin.syncService.currentBusy();
		});
		syncSpy.mockImplementation(async () => { callOrder.push('sync'); return null; });

		callbacks.syncAnyway();
		await flushAsync(2);

		expect(callOrder).toEqual(['settle', 'sync']);
		expect(syncSpy).toHaveBeenCalledWith(expect.anything(), expect.any(Symbol));
		expect(busyDuringSettle).toBe('sync'); // the lock was genuinely held while settling
		expect(Notice.notices).not.toContain(SYNC_BUSY_NOTICE);
		expect(plugin.syncService.isBusy()).toBe(false); // released after its own run
	});
});

// SC-646 — every place main.ts starts a sync or a migration without awaiting it leaves no
// unhandled promise rejection when it fails, and no failure that used to be visible goes silent.
// `CompendiumSyncService.sync` reports a failure itself (the "compendium sync failed" Notice +
// console.error) and rethrows by design, so the callers add nothing for it. A failure BEFORE `sync`
// (the `syncCompendium` prelude, the check at the trash click, settling migration state) has no other
// reporter: it is logged and gets the same Notice, exactly once (GH #147). A migration that cannot
// start or go on (the Migrate command, `finishRemaining`) is only logged. Jest fails a test on an
// unhandled rejection, so each test gives Node a few real macrotasks to report one (`settle`) and
// the test goes red if one slips out.
describe('SC-646 — fire-and-forget sync and migration starts leave no unhandled rejection', () => {
	let errorSpy: jest.SpyInstance;
	beforeEach(() => {
		Notice.notices.length = 0;
		(requestUrl as jest.Mock).mockClear();
		(LegacyCompendiumModal as unknown as jest.Mock).mockClear();
		(CompendiumMigrationModal as unknown as jest.Mock).mockClear();
		errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
	});
	afterEach(() => errorSpy.mockRestore());

	const settle = () => flushAsync(8);
	const logged = (needle: string) => errorSpy.mock.calls.filter((c) => String(c[0]).includes(needle));
	const failureNotices = () => Notice.notices.filter((n) => n.includes('compendium sync failed'));
	const command = (plugin: DrawSteelAdmonitionPlugin, id: string) =>
		(plugin as unknown as { commands: { id: string; callback: () => void }[] }).commands.find((c) => c.id === id)!;
	/** A plan with nothing to move: `offerMigration` goes straight to `markSettled`. */
	function stubEmptyPlan(plugin: DrawSteelAdmonitionPlugin): void {
		const root = plugin.settings.compendiumDestinationDirectory;
		jest.spyOn(plugin.migrationService, 'plan').mockResolvedValue({
			root, detection: { root, filesInRoot: 1, legacyPaths: 0, newLayoutPaths: 0, isLegacyLayout: false },
			renames: [], blocked: [], unmapped: [], alreadyInPlace: [], backupCount: 0, backupFolder: `${root}/.backup`,
		});
	}

	test('the "Sync compendium" command: a real failed sync shows the one Notice and logs the one console.error, and nothing is unhandled', async () => {
		const plugin = await makeLoadedPlugin();
		command(plugin, 'sync-compendium').callback();
		await settle();
		expect(failureNotices()).toHaveLength(1);
		expect(logged('compendium sync failed')).toHaveLength(1);
		expect(logged('could not start')).toHaveLength(0);
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test.each([
		['migrationService.reconcile', (p: DrawSteelAdmonitionPlugin) => jest.spyOn(p.migrationService, 'reconcile').mockRejectedValue(new Error('boom'))],
		['manifestStore.load', (p: DrawSteelAdmonitionPlugin) => jest.spyOn(p.manifestStore, 'load').mockRejectedValue(new Error('boom'))],
		['migrationService.isPending', (p: DrawSteelAdmonitionPlugin) => jest.spyOn(p.migrationService, 'isPending').mockRejectedValue(new Error('boom'))],
	])('the "Sync compendium" command: %s throwing in the prelude shows the one failure Notice and is logged once, nothing unhandled, lock released', async (_label, arrange) => {
		const plugin = await makeLoadedPlugin();
		arrange(plugin);
		command(plugin, 'sync-compendium').callback();
		await settle();
		expect(logged('compendium sync could not start')).toHaveLength(1);
		expect(errorSpy).toHaveBeenCalledTimes(1);
		expect(failureNotices()).toEqual(['Draw Steel Elements: compendium sync failed — boom']);
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test('syncCompendium: markSettled throwing in the prelude (nothing left to migrate, or inside offerMigration) is reported once each, and the promise still rejects', async () => {
		const plugin = await makeLoadedPlugin();
		await seedLegacyModalTrigger(plugin);
		jest.spyOn(plugin.migrationService, 'isPending').mockResolvedValue(true);
		jest.spyOn(plugin.migrationService, 'markSettled').mockRejectedValue(new Error('settle boom'));
		await expect(plugin.syncCompendium()).rejects.toThrow('settle boom'); // nothing to migrate: the prelude's own markSettled
		expect(logged('compendium sync could not start')).toHaveLength(1);
		expect(failureNotices()).toHaveLength(1);

		errorSpy.mockClear();
		jest.spyOn(plugin.migrationService, 'detect').mockReturnValue({
			root: 'r', filesInRoot: 1, legacyPaths: 5, newLayoutPaths: 0, isLegacyLayout: true });
		stubEmptyPlan(plugin);
		await expect(plugin.syncCompendium()).rejects.toThrow('settle boom'); // offerMigration's markSettled
		expect(logged('compendium sync could not start')).toHaveLength(1);
		expect(failureNotices()).toHaveLength(2);
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test('syncCompendium: a migration left pending with nothing to move settles it then syncs, and a failed sync is reported once (by the service), not logged again as "could not start"', async () => {
		const plugin = await makeLoadedPlugin();
		await seedLegacyModalTrigger(plugin);
		jest.spyOn(plugin.manifestStore, 'load').mockResolvedValue({ root: plugin.settings.compendiumDestinationDirectory } as never); // already synced once, into this Destination (SC-706: a manifest for another root counts as no manifest)
		jest.spyOn(plugin.migrationService, 'isPending').mockResolvedValue(true);
		const markSettled = jest.spyOn(plugin.migrationService, 'markSettled').mockResolvedValue(undefined);
		command(plugin, 'sync-compendium').callback(); // the real sync runs and fails (the mocked release has no asset)
		await settle();
		expect(markSettled).toHaveBeenCalledTimes(1);
		expect(failureNotices()).toHaveLength(1);
		expect(logged('compendium sync failed')).toHaveLength(1);
		expect(logged('could not start')).toHaveLength(0);
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test("offerMigration's syncAfter: a failed sync is not left unhandled", async () => {
		const plugin = await makeLoadedPlugin();
		stubMigrationPlan(plugin, plugin.settings.compendiumDestinationDirectory);
		await plugin.migrateCompendium();
		const callbacks = (CompendiumMigrationModal as unknown as jest.Mock).mock.calls[0][2] as
			{ syncAfter: (report: unknown) => void };
		const syncSpy = jest.spyOn(plugin.syncService, 'sync').mockRejectedValue(new Error('boom'));
		callbacks.syncAfter({ migrated: [], remaining: 0, aborted: false, reportNotePath: null });
		await settle();
		expect(syncSpy).toHaveBeenCalledTimes(1);
		expect(errorSpy).not.toHaveBeenCalled(); // no second log line from the caller
	});

	test("offerMigration's syncAnyway: a failed sync is not left unhandled and adds no log line; a failure BEFORE the sync (markSettled) is reported once", async () => {
		const plugin = await makeLoadedPlugin();
		stubMigrationPlan(plugin, plugin.settings.compendiumDestinationDirectory);
		await plugin.migrateCompendium();
		const callbacks = (CompendiumMigrationModal as unknown as jest.Mock).mock.calls[0][2] as
			{ syncAnyway: () => void };
		jest.spyOn(plugin.migrationService, 'markSettled').mockResolvedValue(undefined);
		const syncSpy = jest.spyOn(plugin.syncService, 'sync').mockRejectedValue(new Error('boom'));
		callbacks.syncAnyway();
		await settle();
		expect(syncSpy).toHaveBeenCalledTimes(1);
		expect(errorSpy).not.toHaveBeenCalled();

		jest.spyOn(plugin.migrationService, 'markSettled').mockRejectedValue(new Error('disk full'));
		callbacks.syncAnyway();
		await settle();
		expect(syncSpy).toHaveBeenCalledTimes(1); // never reached
		expect(logged('compendium sync could not start')).toHaveLength(1);
		expect(failureNotices()).toHaveLength(1);
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test('LegacyCompendiumModal onChoice: a failed sync is not left unhandled and adds no log line; a failure before the sync (the check at the trash click) is reported once and no sync runs', async () => {
		const plugin = await makeLoadedPlugin();
		await seedLegacyModalTrigger(plugin);
		await plugin.syncCompendium();
		const onChoice = (LegacyCompendiumModal as unknown as jest.Mock).mock.calls[0][3] as
			(trashOldRoot: boolean) => void;
		const syncSpy = jest.spyOn(plugin.syncService, 'sync').mockRejectedValue(new Error('boom'));
		onChoice(false);
		await settle();
		expect(syncSpy).toHaveBeenCalledTimes(1);
		expect(errorSpy).not.toHaveBeenCalled();

		// #268: the trash itself runs inside sync(), which reports its failure (syncCompendiumBugs.test.ts); what is left before it is the folder check.
		jest.spyOn(plugin.migrationService, 'assessFolder').mockImplementation(() => { throw new Error('cannot read the folder'); });
		onChoice(true);
		await settle();
		expect(syncSpy).toHaveBeenCalledTimes(1); // never reached
		expect(logged('compendium sync could not start')).toHaveLength(1);
		expect(failureNotices()).toHaveLength(1);
		expect(plugin.syncService.isBusy()).toBe(false);
	});

	test('the migration window\'s "Not now" and Escape (declined / dismissed(null)): a markDeclined failure is logged once each, nothing unhandled', async () => {
		const plugin = await makeLoadedPlugin();
		stubMigrationPlan(plugin, plugin.settings.compendiumDestinationDirectory);
		await plugin.migrateCompendium();
		const callbacks = (CompendiumMigrationModal as unknown as jest.Mock).mock.calls[0][2] as
			{ decline: () => void; dismissed: (report: unknown) => void };
		jest.spyOn(plugin.migrationService, 'markDeclined').mockRejectedValue(new Error('save failed'));
		callbacks.decline();
		await settle();
		expect(logged('could not record the declined compendium migration')).toHaveLength(1);
		callbacks.dismissed(null);
		await settle();
		expect(logged('could not record the declined compendium migration')).toHaveLength(2);
		expect(Notice.notices.some((n) => n.includes('compendium left as it is'))).toBe(false);
	});

	test('finishRemaining: a markSettled failure inside offerMigration is logged once, nothing unhandled', async () => {
		const plugin = await makeLoadedPlugin();
		stubMigrationPlan(plugin, plugin.settings.compendiumDestinationDirectory);
		await plugin.migrateCompendium();
		const callbacks = (CompendiumMigrationModal as unknown as jest.Mock).mock.calls[0][2] as
			{ finishRemaining: (report: unknown) => void };
		stubEmptyPlan(plugin);
		jest.spyOn(plugin.migrationService, 'markSettled').mockRejectedValue(new Error('settle boom'));
		callbacks.finishRemaining(null); // the report is only read when another operation holds the lock
		await settle();
		expect(logged('the compendium migration could not continue')).toHaveLength(1);
		expect(errorSpy).toHaveBeenCalledTimes(1);
		expect(failureNotices()).toHaveLength(0);
	});

	test('the "Migrate compendium" command: a markSettled failure inside offerMigration is logged once, nothing unhandled', async () => {
		const plugin = await makeLoadedPlugin();
		stubEmptyPlan(plugin);
		jest.spyOn(plugin.migrationService, 'markSettled').mockRejectedValue(new Error('settle boom'));
		command(plugin, 'migrate-compendium-layout').callback();
		await settle();
		expect(logged('the compendium migration could not continue')).toHaveLength(1);
		expect(errorSpy).toHaveBeenCalledTimes(1);
		expect(failureNotices()).toHaveLength(0);
	});
});
