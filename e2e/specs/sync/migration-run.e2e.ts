// SC-441: the migration window while it RUNS, after a Stop, and on its error screen, in real Obsidian. A run of 25 files takes milliseconds, so a page-side
// hold parks the engine on the n-th move (or backup copy); the Stop, the Escape, the X and the click outside are REAL input, and the held file finishes
// when the hold is released (the engine stops "after the file in flight"). Every scenario asserts the whole tree: every source is at exactly one of its two
// paths with its bytes, every moved file has its backup (taken first), and nothing else changed.
//   M the window in its phases · R finishing the remainder and the re-run with nothing to do
import { browser, expect } from '@wdio/globals';
import '../../driver/dse';
import { dse } from '../../driver/dse';
import { ev, waitFor } from '../../driver/page';
import { allowPageErrors } from '../../driver/settingsDrive';
import {
	COMPLETE, PREVIEW, RUNNING, STATE, STOPPED, createNotes, dismiss, enterOn, fixtureRelease, hold, noWindows, noticeTexts, palette, startSyncTest, waitNotice, waitWindow, windows,
} from '../../driver/sync';
import { BACKUP, DC, N, USER_IN, USER_OUT, completeRun, legacyFixture, planOrder, reachError, reachPreview, reachRunning, reachStopped } from '../../driver/syncMigration';

const clearNotices = (): Promise<unknown> => ev(`(document.querySelectorAll('.notice').forEach((n) => n.click()), true)`);
const MANIFEST_KEY = '.obsidian/plugins/draw-steel-elements/compendium-manifest.json';
const windowText = (): Promise<string> => dse.page<string>(`document.querySelector('.modal-container .dse-modal__body').textContent`);
/** A destructive or moving button must never hold the focus when a window opens (ledger O15). */
const MOVES_FILES = ['migration.preview.move', 'migration.preview.sync-anyway', 'migration.summary.sync-now', 'migration.stopped.finish', 'sync.legacy.trash'];

describe('migration window: running and Stop', () => {
	it('[SYNC-M10] a click on Stop while the run is held at the 4th move: it reads "Stopping…" and is disabled (a second click does nothing), the file in flight finishes, the rest stays put, the summary offers "Finish moving the remaining 21"', async () => {
		const t = await startSyncTest();
		const f = await legacyFixture(t);
		await reachRunning(3);
		const [w] = await windows();
		console.log(`SYNC-FOCUS running: ${w.focus}`);
		expect(MOVES_FILES).not.toContain(w.focus);
		expect(w.buttons.map((b) => [b.id, b.disabled])).toEqual([['migration.running.stop', false]]);
		await dse.click(dse.control('migration.running.stop'));
		expect((await windows())[0].buttons).toEqual([{ id: 'migration.running.stop', label: 'Stopping…', disabled: true }]);
		await dse.click(dse.control('migration.running.stop')); // disabled: nothing happens (credits click-disabled)
		await hold.release();
		const w2 = await waitWindow(STOPPED);
		console.log(`SYNC-FOCUS stopped: ${w2.focus}`);
		expect(MOVES_FILES).not.toContain(w2.focus);
		expect(w2.buttons.map((b) => b.id)).toEqual(['migration.stopped.close', 'migration.stopped.finish']);
		expect(w2.buttons[1].label).toBe(`Finish moving the remaining ${N - 4}`);
		const moved = planOrder(f.pairs).slice(0, 4);
		await t.expectChange(completeRun(t, f, { moved, backedUp: f.pairs }));
		expect(JSON.parse(t.read(STATE))).toMatchObject({ incomplete: true });
		await dismiss('stopped', 'x');
		await noWindows();
	});

	it('[SYNC-M11] Enter on Stop (Tab to it) stops the run the same way', async () => {
		const t = await startSyncTest();
		const f = await legacyFixture(t);
		await reachRunning(5);
		await enterOn('migration.running.stop');
		await hold.release();
		await waitWindow(STOPPED);
		await t.expectChange(completeRun(t, f, { moved: planOrder(f.pairs).slice(0, 6), backedUp: f.pairs }));
		await dismiss('stopped', 'x');
		await noWindows();
	});

	it('[SYNC-M12] a Stop during the BACKUP phase moves nothing: the copies already taken stay, no file is renamed, the state says incomplete', async () => {
		const t = await startSyncTest();
		const f = await legacyFixture(t);
		await reachPreview();
		await hold.backups(3);
		await dse.click(dse.control('migration.preview.move'));
		await waitWindow(RUNNING);
		await hold.waitHeld();
		await dse.click(dse.control('migration.running.stop'));
		await hold.release();
		await waitWindow(STOPPED);
		const copied = planOrder(f.pairs).slice(0, 4); // the 4th copy was in flight
		await t.expectChange(completeRun(t, f, { moved: [], backedUp: copied }));
		expect(JSON.parse(t.read(STATE))).toMatchObject({ incomplete: true });
		await dismiss('stopped', 'x');
		await noWindows();
	});

	/** The body shared by M13..M15: a dismissal in the middle of a run stops it after the file in flight; nothing is synced. */
	async function dismissWhileRunning(way: 'escape' | 'x' | 'backdrop'): Promise<void> {
		const t = await startSyncTest();
		const f = await legacyFixture(t);
		await publishNothing();
		await reachRunning(2);
		await clearNotices();
		await dismiss('running', way);
		await noWindows();
		await hold.release();
		await waitNotice(/stopped after moving 3 file\(s\); 22 still to go/);
		const all = (await noticeTexts()).join(' | ');
		console.log(`SYNC-OBSERVED notices after a ${way} mid-run: ${all}`);
		await t.expectChange(completeRun(t, f, { moved: planOrder(f.pairs).slice(0, 3), backedUp: f.pairs }));
		expect(JSON.parse(t.read(STATE))).toMatchObject({ incomplete: true });
		expect(await fixtureRelease.calls()).toEqual([]);
	}
	const publishNothing = (): Promise<void> => fixtureRelease.publish('v4', { 'x.md': 'x' });
	it('[SYNC-M13] Escape in the middle of a run stops it after the file in flight, writes the report, syncs nothing', () => dismissWhileRunning('escape'));
	it('[SYNC-M14] the X in the middle of a run does the same', () => dismissWhileRunning('x'));
	it('[SYNC-M15] a click outside the window in the middle of a run does the same', () => dismissWhileRunning('backdrop'));
});

describe('migration window: after a Stop', () => {
	/** A stopped run on screen (4 files moved, 21 left) plus the tree at that moment. */
	async function stopped() {
		const t = await startSyncTest();
		const f = await legacyFixture(t);
		await reachStopped(3);
		const afterStop = await t.settled();
		await clearNotices();
		return { t, f, afterStop };
	}
	const STOPPED_NOTICE = /stopped after moving 4 file\(s\); 21 still to go/;

	it('[SYNC-M16] a click on Close reports the stop in a Notice and changes nothing more: no sync, the 21 are still owed', async () => {
		const { t, afterStop } = await stopped();
		await dse.click(dse.control('migration.stopped.close'));
		await waitNotice(STOPPED_NOTICE);
		await noWindows();
		await t.expectSince(afterStop, {});
		expect(await fixtureRelease.calls()).toEqual([]);
		expect(JSON.parse(t.read(STATE))).toMatchObject({ incomplete: true });
	});

	it('[SYNC-M17] Enter on Close (Tab to it) does the same', async () => {
		const { t, afterStop } = await stopped();
		await enterOn('migration.stopped.close');
		await waitNotice(STOPPED_NOTICE);
		await noWindows();
		await t.expectSince(afterStop, {});
	});

	it('[SYNC-M18] a click on "Finish moving the remaining 21" offers a fresh preview for exactly those 21; moving them completes the migration (21 more moves, a second backup folder, a second report), and nothing moved twice', async () => {
		const { t, f, afterStop } = await stopped();
		await dse.click(dse.control('migration.stopped.finish'));
		const preview = await waitWindow(PREVIEW);
		expect(preview.buttons[2].label).toBe(`Move ${N - 4} file(s)`);
		// GH #353: the 4 files the first run moved are counted as already in place, not as files with no counterpart (only the user's own note is)
		const previewText = await windowText();
		console.log(`SYNC-OBSERVED second preview: ${JSON.stringify(previewText)}`);
		expect(previewText).toContain('4 file(s) are already at their 7.0.0 path — nothing to do for them.');
		expect(previewText).toContain('1 file(s) have no 7.0.0 counterpart');
		await t.expectSince(afterStop, {});
		await dse.click(dse.control('migration.preview.move'));
		await waitWindow(COMPLETE);
		expect(await windowText()).toContain('4 file(s) were already at their 7.0.0 path before this run.');
		const leftInPlace = await dse.page<string[]>(`Array.from(document.querySelector('[data-dse-control="migration.list.unmapped"]').parentElement.querySelectorAll('.dse-migration__paths li'), (li) => li.textContent)`);
		expect(leftInPlace).toEqual([USER_IN]);
		const rest = planOrder(f.pairs).slice(4);
		const after = await t.expectSince(afterStop, {
			moved: Object.fromEntries(rest.map((p) => [`${DC}/${p.oldRelative}`, `${DC}/${p.newRelative}`])),
			created: Object.fromEntries(rest.map((p) => [`${BACKUP} (2)/${p.oldRelative}`, p.content])),
			// the note's name carries the MINUTE: ` (2)` is added only when the first run's note has the same minute, so a run that crosses a minute has none
			createdMatching: [/^Draw Steel Elements migration report \d{4}-\d{2}-\d{2} \d{4}( \(2\))?\.md$/],
			modified: { [STATE]: null, [MANIFEST_KEY]: null, ...(rest.some((p) => p.oldRelative === f.linked.oldRelative) ? { [USER_OUT]: null } : {}) },
			dirsCreated: t.dirsFor([...rest.map((p) => `${DC}/${p.newRelative}`), ...rest.map((p) => `${BACKUP} (2)/${p.oldRelative}`)]).filter((d) => !afterStop.dirs.includes(d)),
		});
		for (const p of f.pairs) {
			expect(`${DC}/${p.newRelative}` in after.files).toBe(true);
			expect(`${DC}/${p.oldRelative}` in after.files).toBe(false);
		}
		expect(JSON.parse(t.read(STATE))).toMatchObject({ incomplete: false });
		const notes = Object.keys(after.files).filter((p) => p.startsWith('Draw Steel Elements migration report ') && !(p in afterStop.files));
		expect(notes).toHaveLength(1);
		const note = t.read(notes[0]);
		console.log(`SYNC-OBSERVED second report note: ${JSON.stringify(note)}`);
		expect(note).toContain('**4** file(s) were already at their 7.0.0 path, so this run left them where they are.');
		expect(note).toContain(`## Left in place — no 7.0.0 counterpart — 1\n`);
		expect(note).toContain(`- \`${USER_IN}\``);
		for (const p of planOrder(f.pairs).slice(0, 4)) expect(note).not.toContain(`${DC}/${p.newRelative}`);
		await dismiss('summary', 'x');
		await noWindows();
	});

	it('[SYNC-M19] Enter on "Finish moving the remaining 21" (Tab to it) opens the same fresh preview, moves nothing by itself, and leaving that preview records the decline', async () => {
		const { t, afterStop } = await stopped();
		await enterOn('migration.stopped.finish');
		const preview = await waitWindow(PREVIEW);
		expect(preview.focus).toBe('migration.preview.not-now');
		await t.expectSince(afterStop, {});
		await dismiss('preview', 'escape');
		await noWindows();
		await t.expectSince(afterStop, { modified: { [STATE]: null } });
		expect(JSON.parse(t.read(STATE))).toMatchObject({ declined: true });
	});

	/** The body shared by M20..M22: leaving the stopped summary by a dismissal reports the stop and changes nothing. */
	async function leaveStopped(way: 'escape' | 'x' | 'backdrop'): Promise<void> {
		const { t, afterStop } = await stopped();
		await dismiss('stopped', way);
		await waitNotice(STOPPED_NOTICE);
		await noWindows();
		await t.expectSince(afterStop, {});
		expect(await fixtureRelease.calls()).toEqual([]);
	}
	it('[SYNC-M20] Escape at the stopped summary reports the stop and changes nothing', () => leaveStopped('escape'));
	it('[SYNC-M21] the X at the stopped summary does the same', () => leaveStopped('x'));
	it('[SYNC-M22] a click outside the stopped summary does the same', () => leaveStopped('backdrop'));

	it('[SYNC-R04] after the remainder is finished the Migrate command has nothing to do: a Notice, no window, no change', async () => {
		const { t } = await stopped();
		await dse.click(dse.control('migration.stopped.finish'));
		await waitWindow(PREVIEW);
		await dse.click(dse.control('migration.preview.move'));
		await waitWindow(COMPLETE);
		await dse.click(dse.control('migration.summary.close'));
		await noWindows();
		const done = await t.settled();
		await clearNotices();
		await palette.migrate();
		await waitNotice(/nothing to migrate — no pre-7\.0\.0 compendium files found\./);
		await noWindows();
		await t.expectSince(done, {});
	});
});

describe('migration window: the error screen', () => {
	const FAILED = /the compendium migration stopped on an error — e2e: vault write refused/;
	async function errorScreen() {
		const t = await startSyncTest();
		allowPageErrors(/the compendium migration failed/); // the window's `failed` callback logs the error by design
		await legacyFixture(t);
		await reachError();
		const w = (await windows())[0];
		console.log(`SYNC-FOCUS error: ${w.focus}`);
		expect(MOVES_FILES).not.toContain(w.focus);
		expect(w.buttons.map((b) => b.id)).toEqual(['migration.error.close']);
		await waitNotice(FAILED);
		return t;
	}
	it('[SYNC-M23] a run that throws shows "Migration could not finish" with a Close button; Close closes it quietly: no sync, no decline, nothing changed', async () => {
		const t = await errorScreen();
		await dse.click(dse.control('migration.error.close'));
		await noWindows();
		await t.expectChange({});
		expect((await noticeTexts()).join('\n')).not.toMatch(/left as it is/);
		expect(await fixtureRelease.calls()).toEqual([]);
	});
	it('[SYNC-M24] Enter on Close (Tab to it) does the same', async () => {
		const t = await errorScreen();
		await enterOn('migration.error.close');
		await noWindows();
		await t.expectChange({});
	});
	/** The body shared by M25..M27: leaving the error screen by a dismissal is quiet too (the error was already reported). */
	async function leaveError(way: 'escape' | 'x' | 'backdrop'): Promise<void> {
		const t = await errorScreen();
		await dismiss('error', way);
		await noWindows();
		await t.expectChange({});
		expect((await noticeTexts()).join('\n')).not.toMatch(/left as it is|stopped after moving/);
	}
	it('[SYNC-M25] Escape at the error screen closes it quietly', () => leaveError('escape'));
	it('[SYNC-M26] the X at the error screen closes it quietly', () => leaveError('x'));
	it('[SYNC-M27] a click outside the error screen closes it quietly', () => leaveError('backdrop'));
});

// GH #366: the old compendium has a folder that differs from the release's only in letter case (`Movement/` / `movement/`). This disk holds both.
describe('migration and Sync: folders that differ only in letter case', () => {
	it('[SYNC-M38] a legacy Movement/ folder: migrate, Sync, Sync again leaves one copy of each page, with the new text, in Movement/; a note\'s link opens it and the report note names the real path', async () => {
		const t = await startSyncTest();
		const linked = `${DC}/Movement/Climb Or Swim.md`;
		const legacy = { [linked]: 'legacy climb', [`${DC}/Rules/Movement/Burrow.md`]: 'legacy burrow' };
		await createNotes({ ...legacy, [USER_OUT]: 'See [[Climb Or Swim]].' });
		await waitFor(`!!(app.metadataCache.resolvedLinks[${JSON.stringify(USER_OUT)}] ?? {})[${JSON.stringify(linked)}]`, 'the note\'s link to resolve');
		await fixtureRelease.publish('v4', { 'movement/climb-or-swim.md': 'official climb', 'movement/burrow.md': 'official burrow', 'movement/walk.md': 'official walk' });
		await t.rebase();

		await reachPreview();
		expect(await windowText()).toContain('Movement/Climb Or Swim.md  →  Movement/climb-or-swim.md');
		await dse.click(dse.control('migration.preview.move'));
		await waitWindow(COMPLETE);
		await dse.click(dse.control('migration.summary.sync-now'));
		await waitNotice(/compendium v4 synced — 1 new, 2 updated, 0 removed\./);
		await noWindows();
		await t.settled();
		await clearNotices();
		await palette.sync();
		await waitNotice(/compendium v4 synced — 0 new, 0 updated, 0 removed\./);

		const pages = { [`${DC}/Movement/climb-or-swim.md`]: 'official climb', [`${DC}/Movement/burrow.md`]: 'official burrow', [`${DC}/Movement/walk.md`]: 'official walk' };
		// the old bytes live on only in the backup copies; the moved pages hold the release's text
		const backups = Object.fromEntries(Object.keys(legacy).map((p) => [p, p.replace(DC, BACKUP)]));
		const after = await t.expectChange({
			moved: backups,
			created: { ...pages, [STATE]: null, [MANIFEST_KEY]: null },
			createdMatching: [/^Draw Steel Elements migration report \d{4}-\d{2}-\d{2} \d{4}\.md$/],
			modified: { [USER_OUT]: null },
			dirsCreated: t.dirsFor(Object.values(backups)), // no `movement/` beside `Movement/`
		});
		expect(Object.keys((JSON.parse(t.read(MANIFEST_KEY)) as { files: object }).files).sort()).toEqual(['movement/burrow.md', 'movement/climb-or-swim.md', 'movement/walk.md']);
		const note = t.read(Object.keys(after.files).find((p) => p.startsWith('Draw Steel Elements migration report ')) as string);
		expect(note).toContain(`- \`${DC}/Movement/burrow.md\``);
		expect(note).not.toContain(`${DC}/movement/`);

		// the link in the user's note, clicked
		await ev(`app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath(${JSON.stringify(USER_OUT)}), { state: { mode: 'preview' } })`);
		const link = browser.$('.workspace-leaf.mod-active .markdown-reading-view a.internal-link');
		await link.waitForDisplayed({ timeout: 8000 });
		await link.click();
		await waitFor(`app.workspace.getActiveFile()?.path === ${JSON.stringify(`${DC}/Movement/climb-or-swim.md`)}`, 'the link to open the moved page');
		// what Obsidian does with a link a user writes in the release's spelling: it finds the page whatever the letters
		const written = await ev<string | null>(`app.metadataCache.getFirstLinkpathDest('movement/climb-or-swim', ${JSON.stringify(USER_OUT)})?.path ?? null`);
		console.log(`SYNC-OBSERVED the link movement/climb-or-swim resolves to ${JSON.stringify(written)}; the note reads ${JSON.stringify(t.read(USER_OUT))}`);
		expect(written).toBe(`${DC}/Movement/climb-or-swim.md`);
	});
});
