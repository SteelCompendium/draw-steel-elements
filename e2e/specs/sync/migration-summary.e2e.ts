// SC-441: the migration window's SUMMARY after a complete run, its path lists, what Obsidian does to the user's links (both settings of "Automatically
// update internal links"), and the re-runs, in real Obsidian. The run is real (25 files at real pre-7.0.0 paths, each backed up, moved, reported); every
// scenario asserts the whole tree. A sync after the move installs the "official" text over the moved files in place (they are the plugin's now).
//   M the summary and its buttons · L links · R re-runs
import { expect } from '@wdio/globals';
import '../../driver/dse';
import { dse } from '../../driver/dse';
import { ev } from '../../driver/page';
import { COMPLETE, MANIFEST, STATE, answerUpdateLinks, dismiss, editNote, enterOn, fixtureRelease, hold, noWindows, noticeTexts, palette, startSyncTest, waitNotice, waitUpdateLinksPrompt, waitWindow, windows } from '../../driver/sync';
import { DC, N, USER_IN, USER_OUT, completeRun, legacyFixture, publishNewTree, reachPreview, reachSummary, stem } from '../../driver/syncMigration';
import type { Fixture } from '../../driver/syncMigration';
import type { SyncTest, Tree } from '../../driver/sync';

const clearNotices = (): Promise<unknown> => ev(`(document.querySelectorAll('.notice').forEach((n) => n.click()), true)`);
const MOVED_NOTICE = new RegExp(`${N} compendium file\\(s\\) moved to the 7\\.0\\.0 layout`);
/** GH #339: the report note the run wrote (one per scenario: each starts from the reset vault). */
async function reportNote(t: SyncTest): Promise<string> {
	const paths = await ev<string[]>(`app.vault.getMarkdownFiles().map((f) => f.path).filter((p) => p.startsWith('Draw Steel Elements migration report '))`);
	expect(paths).toHaveLength(1);
	return t.read(paths[0]);
}
const listed = (p: { oldRelative: string; newRelative: string }): string => `- \`${DC}/${p.oldRelative}  →  ${DC}/${p.newRelative}\``;
/** The note of a run started with the setting off: no claim, the fix, and the old and new path of every moved file. */
function expectLinksOffNote(note: string, ...linked: Array<{ oldRelative: string; newRelative: string }>): void {
	expect(note).not.toContain('Obsidian updated the links in your notes');
	expect(note).toContain('**Some links in your notes may need fixing.** "Automatically update internal links" was off when the move started');
	expect(note).toContain('Or it may open the copy in the backup folder instead of the moved file.'); // every fixture file is backed up
	expect(note).toContain('To fix a link, open the note it is in');
	expect(note).toContain('write the new path with `%20` for each space');
	expect(note).not.toContain('An earlier run stopped'); // one run only
	expect(note).toContain(`## Where each file went — ${N}`);
	for (const pair of linked) expect(note).toContain(listed(pair));
}
const MOVES_FILES = ['migration.preview.move', 'migration.preview.sync-anyway', 'migration.summary.sync-now', 'migration.stopped.finish', 'sync.legacy.trash'];

/** A complete run on screen as its summary, plus the tree at that moment. */
async function summary(opts: { updateLinks?: boolean } = {}): Promise<{ t: SyncTest; f: Fixture; afterRun: Tree }> {
	const t = await startSyncTest(opts);
	const f = await legacyFixture(t);
	await publishNewTree(f.pairs);
	await reachSummary();
	const afterRun = await t.settled();
	await clearNotices();
	return { t, f, afterRun };
}
// SC-710: the first real Sync after a run also rewrites the migration state file (it empties the list of moved paths): `[STATE]: null`.
const newPaths = (f: Fixture): Record<string, string> => Object.fromEntries(f.pairs.map((p) => [`${DC}/${p.newRelative}`, `official ${p.newRelative}`]));

describe('migration window: the summary after a complete run', () => {
	it('[SYNC-M30] a click on Close reports the move in a Notice and changes nothing more; the run itself moved all 25, backed each up, wrote the report and updated the outside note\'s link', async () => {
		const t = await startSyncTest();
		const f = await legacyFixture(t);
		await publishNewTree(f.pairs);
		await reachSummary();
		const w = (await windows())[0];
		console.log(`SYNC-FOCUS summary: ${w.focus}`);
		expect(MOVES_FILES).not.toContain(w.focus);
		expect(w.buttons.map((b) => b.id)).toEqual(['migration.summary.close', 'migration.summary.sync-now']);
		const afterRun = await t.expectChange(completeRun(t, f));
		await dse.click(dse.control('migration.summary.close'));
		await waitNotice(MOVED_NOTICE);
		await noWindows();
		await t.expectSince(afterRun, {});
		expect(await fixtureRelease.calls()).toEqual([]);
		expect(JSON.parse(t.read('.obsidian/plugins/draw-steel-elements/compendium-migration-state.json'))).toMatchObject({ declined: false, incomplete: false });
		expect(t.read(USER_IN)).toContain('the user\'s own note');
	});

	it('[SYNC-M31] Enter on Close (Tab to it) does the same', async () => {
		const { t, afterRun } = await summary();
		await enterOn('migration.summary.close');
		await waitNotice(MOVED_NOTICE);
		await noWindows();
		await t.expectSince(afterRun, {});
		expect(await fixtureRelease.calls()).toEqual([]);
	});

	it('[SYNC-M32] a click on "Sync the compendium now" syncs the release: the 25 moved files are UPDATED in place to the official text (not skipped as the user\'s), the user\'s notes are untouched', async () => {
		const { t, f, afterRun } = await summary();
		await dse.click(dse.control('migration.summary.sync-now'));
		await waitNotice(new RegExp(`compendium v4 synced — 0 new, ${N} updated, 0 removed\\.`));
		await noWindows();
		await t.expectSince(afterRun, { modified: { ...newPaths(f), [MANIFEST]: null, [STATE]: null } });
		expect(JSON.parse(t.read(MANIFEST)).releaseTag).toBe('v4');
		expect(t.read(USER_IN)).toContain('the user\'s own note');
		expect((await noticeTexts()).join('\n')).toMatch(MOVED_NOTICE);
	});

	it('[SYNC-M33] Enter on "Sync the compendium now" (Tab to it) does the same sync', async () => {
		const { t, f, afterRun } = await summary();
		await enterOn('migration.summary.sync-now');
		await waitNotice(new RegExp(`compendium v4 synced — 0 new, ${N} updated`));
		await noWindows();
		await t.expectSince(afterRun, { modified: { ...newPaths(f), [MANIFEST]: null, [STATE]: null } });
	});

	/** The body shared by M34..M36: leaving the summary by a dismissal reports the move and changes nothing. */
	async function leave(way: 'escape' | 'x' | 'backdrop'): Promise<void> {
		const { t, afterRun } = await summary();
		await dismiss('summary', way);
		await waitNotice(MOVED_NOTICE);
		await noWindows();
		await t.expectSince(afterRun, {});
		expect(await fixtureRelease.calls()).toEqual([]);
	}
	it('[SYNC-M34] Escape at the summary reports the move and changes nothing (never a sync)', () => leave('escape'));
	it('[SYNC-M35] the X at the summary does the same', () => leave('x'));
	it('[SYNC-M36] a click outside the summary does the same', () => leave('backdrop'));

	it('[SYNC-M37] the five path lists (backed up, moved but different, not moved, failed, left in place) are collapsed disclosure buttons that open on a click and shut on Enter, and fire nothing', async () => {
		const t = await startSyncTest();
		const f = await legacyFixture(t, N, (pairs) => ({ [`${DC}/${pairs[3].newRelative}`]: 'the user\'s file parked on a 7.0.0 path' }));
		const blocked = f.pairs[3];
		const failed = f.pairs[5];
		await hold.failRename(failed.newRelative);
		await publishNewTree(f.pairs);
		await reachSummary();
		const moved = f.pairs.filter((p) => p !== blocked && p !== failed);
		const afterRun = await t.expectChange(completeRun(t, f, { moved, backedUp: f.pairs.filter((p) => p !== blocked), extraDirsFor: [`${DC}/${failed.newRelative}`] }));
		expect(t.read(`${DC}/${blocked.newRelative}`)).toBe('the user\'s file parked on a 7.0.0 path');
		expect(t.read(`${DC}/${blocked.oldRelative}`)).toBe(blocked.content);
		expect(t.read(`${DC}/${failed.oldRelative}`)).toBe(failed.content);
		for (const id of ['backed-up', 'moved-modified', 'blocked', 'failed', 'unmapped']) {
			const sel = `[data-dse-control="migration.list.${id}"]`;
			expect(await dse.page<boolean>(`!!document.querySelector('${sel}')`)).toBe(true);
			const open = (): Promise<string> => dse.page<string>(`document.querySelector('${sel}').getAttribute('aria-expanded')`);
			expect(await open()).toBe('false');
			await dse.click(dse.control(`migration.list.${id}`));
			expect(await open()).toBe('true');
			expect(await dse.page<boolean>(`!document.querySelector('${sel}').parentElement.querySelector('.dse-collapse__region').hidden`)).toBe(true);
			await dse.press('Enter', dse.control(`migration.list.${id}`));
			expect(await open()).toBe('false');
		}
		await t.expectSince(afterRun, {});
		expect((await windows())[0].title).toBe(COMPLETE);
		await dismiss('summary', 'x');
		await noWindows();
	});
});

describe('migration window: what happens to the user\'s links', () => {
	it('[SYNC-L01] with "Automatically update internal links" ON, Obsidian rewrites the one link to a moved file and nothing else in the outside note changes', async () => {
		const t = await startSyncTest({ updateLinks: true });
		const f = await legacyFixture(t);
		await reachSummary();
		await t.expectChange(completeRun(t, f));
		const after = t.read(USER_OUT).split('\n');
		const before = f.journal.split('\n');
		console.log(`SYNC-OBSERVED links ON: ${JSON.stringify(after[1])}`);
		expect(after).toHaveLength(3);
		expect(after[0]).toBe(before[0]);
		expect(after[2]).toBe(before[2]);
		expect(after[1]).not.toBe(before[1]);
		expect(after[1]).toContain(stem(f.linked.newRelative));
		expect(after[1]).toMatch(/^See \[\[.+\]\] for the details\.$/);
		const resolved = await ev<string[]>(`Object.keys(app.metadataCache.resolvedLinks[${JSON.stringify(USER_OUT)}] ?? {})`);
		expect(resolved).toEqual([`${DC}/${f.linked.newRelative}`]);
		const note = await reportNote(t);
		expect(note).toContain('Obsidian updated the links in your notes. Nothing was deleted.');
		expect(note).not.toContain('may need fixing');
		expect(note).not.toContain('Where each file went');
		await dismiss('summary', 'x');
		await noWindows();
	});

	/** With the setting OFF Obsidian asks before moving the linked file; the run waits on that prompt (a second window over ours). */
	async function runWithPrompt(answer: 'Just once' | 'Do not update') {
		const t = await startSyncTest({ updateLinks: false });
		const f = await legacyFixture(t);
		await reachPreview();
		await dse.click(dse.control('migration.preview.move'));
		const prompt = await waitUpdateLinksPrompt();
		console.log(`SYNC-OBSERVED links OFF, Obsidian's prompt: ${JSON.stringify(prompt)}`);
		expect(await windows().then((ws) => ws.map((w) => w.title))).toContain('Moving your compendium…'); // our window is still running, waiting on it
		expect(t.read(USER_OUT)).toBe(f.journal);
		await answerUpdateLinks(answer);
		await waitWindow(COMPLETE);
		return { t, f };
	}

	it('[SYNC-L02] with "Automatically update internal links" OFF Obsidian asks before moving the linked file and the run waits on its prompt; answering "Do not update" leaves the note as it was (in this Obsidian build a link by name still resolves), and the summary says the setting was off instead of "links updated by Obsidian" (GH #274)', async () => {
		const { t, f } = await runWithPrompt('Do not update');
		const body = await dse.page<string>(`document.querySelector('.modal-container .dse-modal__body').textContent`);
		await t.expectChange(completeRun(t, f, { links: false }));
		const resolved = await ev<string[]>(`Object.keys(app.metadataCache.resolvedLinks[${JSON.stringify(USER_OUT)}] ?? {})`);
		const unresolved = await ev<string[]>(`Object.keys(app.metadataCache.unresolvedLinks[${JSON.stringify(USER_OUT)}] ?? {})`);
		console.log(`SYNC-OBSERVED links OFF, "Do not update": note ${JSON.stringify(t.read(USER_OUT))}; resolved ${JSON.stringify(resolved)}; unresolved ${JSON.stringify(unresolved)}; summary contains "links updated by Obsidian": ${/links updated by Obsidian/.test(body)}`);
		expect(t.read(USER_OUT)).toBe(f.journal);
		expect(resolved).toEqual([`${DC}/${f.linked.newRelative}`]); // a link BY NAME ([[Abyssal]]) still finds the moved file: only the folder changed
		expect(body).not.toMatch(/links updated by Obsidian/);
		expect(body).toMatch(/"Automatically update internal links" was off when the move started/);
		expectLinksOffNote(await reportNote(t), f.linked);
		await dismiss('summary', 'x');
		await noWindows();
	});

	it('[SYNC-L03] with the setting OFF, answering "Just once" rewrites the one link (the note changes in that line only), the run completes, and the user\'s setting stays OFF', async () => {
		const { t, f } = await runWithPrompt('Just once');
		await t.expectChange(completeRun(t, f));
		const after = t.read(USER_OUT).split('\n');
		const before = f.journal.split('\n');
		expect([after[0], after[2]]).toEqual([before[0], before[2]]);
		expect(after[1]).not.toBe(before[1]);
		expect(await ev<unknown>(`app.vault.getConfig('alwaysUpdateLinks')`)).toBe(false);
		expectLinksOffNote(await reportNote(t), f.linked);
		await dismiss('summary', 'x');
		await noWindows();
	});
});

describe('migration window: path-qualified links with the setting OFF', () => {
	it('[SYNC-L04] with the setting OFF, a link written WITH the folder path breaks when the user answers "Do not update", and the summary says such a link may no longer work (GH #274); a Markdown-style link fixed as the report note says resolves again (GH #339)', async () => {
		const t = await startSyncTest({ updateLinks: false });
		let pathy = '';
		let target!: Fixture['linked'];
		const markdown = (path: string): string => `Linked as Markdown: [the file](${path.replace(/ /g, '%20')}) and that is all.`;
		const f = await legacyFixture(t, N, (pairs) => {
			target = pairs[pairs.length - 1];
			pathy = `${DC}/${target.oldRelative.replace(/\.md$/, '')}`;
			return { 'Pathy.md': `Linked with its path: [[${pathy}]] and that is all.`, 'Markdown.md': markdown(`${DC}/${target.oldRelative}`) };
		});
		const links = (kind: 'resolvedLinks' | 'unresolvedLinks', note: string): Promise<string[]> =>
			ev<string[]>(`Object.keys(app.metadataCache.${kind}[${JSON.stringify(note)}] ?? {})`);
		const resolves = (note: string): Promise<unknown> =>
			ev(`new Promise((resolve) => { const t = setInterval(() => { const r = app.metadataCache.resolvedLinks[${JSON.stringify(note)}] ?? {}; if (Object.keys(r).length) { clearInterval(t); resolve(true); } }, 25); })`);
		await resolves('Pathy.md');
		await resolves('Markdown.md');
		await reachPreview();
		await dse.click(dse.control('migration.preview.move'));
		for (let i = 0; i < 2; i++) { // one prompt per moved file that has incoming links: the journal's target and this note's
			await waitUpdateLinksPrompt();
			await answerUpdateLinks('Do not update');
			if (i === 0) await new Promise((r) => setTimeout(r, 300));
			if ((await windows().then((ws) => ws.some((w) => w.title === COMPLETE)))) break;
		}
		await waitWindow(COMPLETE);
		const body = await dse.page<string>(`document.querySelector('.modal-container .dse-modal__body').textContent`);
		const unresolved = await ev<string[]>(`Object.keys(app.metadataCache.unresolvedLinks['Pathy.md'] ?? {})`);
		const resolved = await ev<string[]>(`Object.keys(app.metadataCache.resolvedLinks['Pathy.md'] ?? {})`);
		console.log(`SYNC-OBSERVED links OFF, path-qualified, "Do not update": note ${JSON.stringify(t.read('Pathy.md'))}; resolved ${JSON.stringify(resolved)}; unresolved ${JSON.stringify(unresolved)}; summary contains "links updated by Obsidian": ${/links updated by Obsidian/.test(body)}`);
		expect(t.read('Pathy.md')).toBe(`Linked with its path: [[${pathy}]] and that is all.`);
		expect(resolved).toEqual([]);
		expect(unresolved).toEqual([pathy]);
		expect(body).not.toMatch(/links updated by Obsidian/);
		expect(body).toMatch(/a link it did not update may no longer work/);
		const note = await reportNote(t);
		expectLinksOffNote(note, f.linked, target);
		// The Markdown-style link broke too. Fix it as the note says: look the old path up with ordinary spaces, write the
		// new one with %20 for each space.
		expect(t.read('Markdown.md')).toBe(markdown(`${DC}/${target.oldRelative}`));
		expect(await links('resolvedLinks', 'Markdown.md')).toEqual([]);
		const line = note.split('\n').find((l) => l.startsWith(`- \`${DC}/${target.oldRelative}  →  `)) as string;
		const newPath = line.slice(line.indexOf('→  ') + 3, -1);
		await editNote('Markdown.md', markdown(newPath));
		await resolves('Markdown.md');
		expect(await links('resolvedLinks', 'Markdown.md')).toEqual([`${DC}/${target.newRelative}`]);
		expect(await links('unresolvedLinks', 'Markdown.md')).toEqual([]);
		await dismiss('summary', 'x');
		await noWindows();
	});
});

describe('migration window: re-runs', () => {
	it('[SYNC-R05] after a complete migration the Sync command is a plain sync (no window): the moved files are updated in place, and a Migrate command afterwards has nothing to do', async () => {
		const { t, f, afterRun } = await summary();
		await dse.click(dse.control('migration.summary.close'));
		await waitNotice(MOVED_NOTICE);
		await noWindows();
		await clearNotices();
		await palette.sync();
		await waitNotice(new RegExp(`compendium v4 synced — 0 new, ${N} updated, 0 removed\\.`));
		await noWindows();
		const synced = await t.expectSince(afterRun, { modified: { ...newPaths(f), [MANIFEST]: null, [STATE]: null } });
		expect(JSON.parse(t.read(MANIFEST)).releaseTag).toBe('v4');
		await clearNotices();
		await palette.migrate();
		await waitNotice(/nothing to migrate — no pre-7\.0\.0 compendium files found\./);
		await noWindows();
		await t.expectSince(synced, {});
	});

	it('[SYNC-R07] SC-710: a moved note you edited, then removed by a release, is kept by the first Sync AND by the second Sync of that release (the migration no longer claims it: nothing goes to the trash)', async () => {
		const { t, f } = await summary();
		await dse.click(dse.control('migration.summary.close'));
		await waitNotice(MOVED_NOTICE);
		await noWindows();
		await clearNotices();
		await palette.sync(); // v4: the first real Sync after the move; it ends the migration's claim on the moved paths
		await waitNotice(new RegExp(`compendium v4 synced — 0 new, ${N} updated, 0 removed\\.`));
		await noWindows();
		expect(JSON.parse(t.read(STATE))).toMatchObject({ migrated: [], declined: false, incomplete: false });
		const edited = f.pairs[4];
		const mine = `official ${edited.newRelative}\nmy own lines`;
		await editNote(`${DC}/${edited.newRelative}`, mine);
		const rest = f.pairs.filter((p) => p !== edited);
		await fixtureRelease.publish('v5', Object.fromEntries(rest.map((p) => [p.newRelative, `official ${p.newRelative}`])));
		await clearNotices();
		const before = await t.settled();
		await palette.sync(); // v5 removes the edited note: kept ("skipped to protect your changes")
		await waitNotice(/compendium v5 synced — 0 new, 0 updated, 0 removed\./);
		await waitNotice(/1 file\(s\) skipped to protect your changes/);
		const first = await t.expectSince(before, { modified: { [MANIFEST]: null } });
		expect(t.read(`${DC}/${edited.newRelative}`)).toBe(mine);
		await clearNotices();
		await palette.sync(); // the SAME release again: before SC-710 this moved the note to the trash ("1 removed")
		await waitNotice(/compendium v5 synced — 0 new, 0 updated, 0 removed\./);
		await noWindows();
		await t.expectSince(first, { modified: { [MANIFEST]: null } }); // no `.trash`, nothing moved, nothing but the manifest's timestamp
		expect(t.read(`${DC}/${edited.newRelative}`)).toBe(mine);
		expect(t.exists('.trash')).toBe(false);
		expect((await noticeTexts()).join('\n')).not.toMatch(/[1-9]\d* removed/);
		expect(JSON.parse(t.read(MANIFEST)).files[edited.newRelative]).toBeUndefined();
		expect(JSON.parse(t.read(STATE)).migrated).toEqual([]);
	});
});
