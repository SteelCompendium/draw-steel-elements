// SC-693: an Enter that follows an edit within about 60 ms. Obsidian refreshes the open `/ds` list's context (the token's start, end and query) 50-70 ms
// AFTER an edit, not with it, so a pick in that window used to write over the token as it was before the edit: a stray letter left below the block,
// the wrong block, 7 characters of the user's text deleted, or `RangeError: Invalid change range` with the list left on screen. A pick now writes over
// the token as it is in the note at the moment of the pick, or writes nothing (src/authoring/stalePick.ts).
// Every "at once" here is one W3C key action (`typeThenEnter`) or a script step and the Enter in two back-to-back commands: nothing waits between the edit and the Enter.
// The settled case (Enter 1.5 s after the last letter) is pinned too. The exact note text is asserted; the invariants fail a test on any page error.
import { browser, expect } from '@wdio/globals';
import { dse } from '../../driver/dse';
import {
	clearNotices, editorState, expectNoList, listRows, noticeTexts, openEditor, pressList, savedText, scaffoldOf, setCursor, spliced, typeKeys, typeThenEnter, waitList,
} from '../../driver/authoring';
import { ev, waitFor } from '../../driver/page';
import { recordDrive } from '../../driver/state';

const TRIGGER = 'authoring.ds.trigger';
const STAM = scaffoldOf('stamina-bar', 'ds-stam');
const BEFORE = 'Intro line above\n\n\nOutro line below\n';
const AT = { line: 2, ch: 0 };
const VIEW = `app.workspace.getMostRecentLeaf().view`;
/** The sampling window after a pick: Obsidian's deferred re-trigger and the key list that used to open over the new block (about 1.2-1.5 s later). */
const SETTLE_MS = 2000;

/** No Notice of ours is on screen (a pick that wrote, and a pick that wrote nothing, show none). */
const expectNoNotice = async (): Promise<void> => expect((await noticeTexts()).filter((t) => t.includes('nothing was inserted'))).toEqual([]);

type Mode = 'live-preview' | 'source';

/** `/dssta` with the list up, then `m` + Enter in one burst: the pick must use the token as it is now (`/dsstam`). */
async function oneLetter(mode: Mode, rel: string): Promise<void> {
	await openEditor(rel, BEFORE, mode, AT);
	await clearNotices();
	await typeKeys('/dssta', TRIGGER);
	expect((await waitList(2)).map((r) => r.text).join('|')).toContain('Stamina bar');
	await typeThenEnter('m');
	await dse.settle();
	await expectNoNotice();
	expect(await savedText(rel)).toBe(spliced(BEFORE, AT, undefined, STAM));
	expect((await editorState()).cursor).toEqual({ line: 3, ch: 0 });
	await expectNoList(SETTLE_MS);
}

/** `/ds` with the list up (the first row, Horizontal rule, is selected), then `stam` + Enter in one burst: the block for what was typed. */
async function wholeWord(mode: Mode, rel: string): Promise<void> {
	await openEditor(rel, BEFORE, mode, AT);
	await clearNotices();
	await typeKeys('/ds', TRIGGER);
	await waitList(13);
	await typeThenEnter('stam');
	await dse.settle();
	await expectNoNotice();
	expect(await savedText(rel)).toBe(spliced(BEFORE, AT, undefined, STAM));
	expect((await editorState()).cursor).toEqual({ line: 3, ch: 0 });
	await expectNoList(SETTLE_MS);
}

/** `/ds` with the list up, then `zzzq` + Enter in one burst: the query matches nothing, so nothing is written. */
async function noMatch(mode: Mode, rel: string): Promise<void> {
	await openEditor(rel, BEFORE, mode, AT);
	await clearNotices();
	await typeKeys('/ds', TRIGGER);
	await waitList(13);
	await typeThenEnter('zzzq');
	await dse.settle();
	await expectNoNotice();
	// The token as typed, nothing written over it. Under load the list can refresh to no rows before the Enter lands, and Obsidian's own Enter then adds ONE
	// new line below the token: that is accepted too (a block written over the token, or text lost, is not).
	const saved = await savedText(rel);
	const typed = spliced(BEFORE, AT, undefined, '/dszzzq');
	if (saved === typed) expect((await editorState()).cursor).toEqual({ line: 2, ch: 7 });
	else {
		expect(saved).toBe(spliced(BEFORE, AT, undefined, '/dszzzq\n'));
		expect((await editorState()).cursor).toEqual({ line: 3, ch: 0 });
	}
	await expectNoList(SETTLE_MS);
}

describe('/ds suggest: Enter right after the last letter (SC-693)', () => {
	it('[AUTH-S18] Live Preview, `/dssta` with the list up, then `m` + Enter in one burst: the Stamina bar block is written over `/dsstam`, no stray `m` line, no list of any kind afterwards, no Notice', () => oneLetter('live-preview', 'Authoring/ds-fast-lp-1.md'));
	it('[AUTH-S19] Source mode, `/dssta` with the list up, then `m` + Enter in one burst: the Stamina bar block is written over `/dsstam`, no stray `m` line, no list, no Notice', () => oneLetter('source', 'Authoring/ds-fast-src-1.md'));
	it('[AUTH-S20] Live Preview, `/ds` with the list up, then `stam` + Enter in one burst: the Stamina bar (the block for what was typed, not the row selected before), no stray `stam` line, no list', () => wholeWord('live-preview', 'Authoring/ds-fast-lp-2.md'));
	it('[AUTH-S21] Source mode, `/ds` with the list up, then `stam` + Enter in one burst: the Stamina bar, no stray `stam` line, no list', () => wholeWord('source', 'Authoring/ds-fast-src-2.md'));
	it('[AUTH-S22] Live Preview, `/ds` with the list up, then `zzzq` + Enter in one burst (it matches no block): nothing is written, the token stays as typed, no list is left on screen, no Notice', () => noMatch('live-preview', 'Authoring/ds-fast-lp-3.md'));
	it('[AUTH-S23] Source mode, `/ds` with the list up, then `zzzq` + Enter in one burst: nothing is written, the token stays as typed, no list is left on screen, no Notice', () => noMatch('source', 'Authoring/ds-fast-src-3.md'));

	it('[AUTH-S24] the settled case: `/dssta`, `m`, a pause of 1.5 s, then Enter picks the Stamina bar over `/dsstam` (the list had refreshed to one row)', async () => {
		const rel = 'Authoring/ds-fast-settled.md';
		await openEditor(rel, BEFORE, 'live-preview', AT);
		await typeKeys('/dssta', TRIGGER);
		await waitList(2);
		await typeKeys('m', TRIGGER);
		await browser.pause(1500);
		expect((await waitList(1)).map((r) => r.text).join('|')).toContain('Stamina bar');
		await pressList('Enter');
		expect(await savedText(rel)).toBe(spliced(BEFORE, AT, undefined, STAM));
		expect((await editorState()).cursor).toEqual({ line: 3, ch: 0 });
		await expectNoList(SETTLE_MS);
	});
});

/** `/dssta`, then `m` + Enter + Enter in one burst: the pick, then a new line. The deferred trigger of the last letter must not open the key list over the new block. */
async function pickThenEnter(mode: Mode, rel: string): Promise<void> {
	await openEditor(rel, BEFORE, mode, AT);
	await clearNotices();
	await typeKeys('/dssta', TRIGGER);
	await waitList(2);
	await typeThenEnter('m', undefined, 2);
	await dse.settle();
	await expectNoNotice();
	expect(await savedText(rel)).toBe(spliced(BEFORE, AT, undefined, STAM).replace('```ds-stam\n', '```ds-stam\n\n'));
	expect((await editorState()).cursor).toEqual({ line: 4, ch: 0 });
	await expectNoList(SETTLE_MS);
}

describe('/ds suggest: a second Enter right behind the pick (SC-693)', () => {
	it('[AUTH-S29] Live Preview, `/dssta` with the list up, then `m` + Enter + Enter in one burst: the block, one new line, and no key list opens over the new block', () => pickThenEnter('live-preview', 'Authoring/ds-fast-lp-4.md'));
	it('[AUTH-S30] Source mode, `/dssta` with the list up, then `m` + Enter + Enter in one burst: the block, one new line, and no key list opens over the new block', () => pickThenEnter('source', 'Authoring/ds-fast-src-4.md'));
});

describe('/ds suggest: the note changed from somewhere else while the list was open, Enter at once (SC-693)', () => {
	// The token is on line 2 of EXT. Each form moves it one line (up or down) a few milliseconds before the Enter, so the context the list holds is
	// still the old one; the block must land on the token's NEW line, with every character of the user's text kept.
	const EXT = 'Intro line above\n\n\nOutro line below\n';
	const TOKEN = '/dsstam';
	/**
	 * Run `body` (page-side, `editor` is the first pane's) and press Enter in the very next command. A page-side keydown hook cannot do it: Obsidian's
	 * key handling runs before any handler added later, so the edit would land after the pick. The edit and the Enter are two commands apart (a few
	 * milliseconds), well inside the 50-70 ms the list needs to refresh its context.
	 */
	const editThenEnter = async (body: string): Promise<void> => {
		const sel = (await listRows()).find((r) => r.selected);
		if (!sel?.id) throw new Error('editThenEnter: no open suggestion list with a selected, identified row');
		await ev(`(() => { const editor = ${VIEW}.editor; ${body} return true; })()`);
		await browser.keys('Enter');
		recordDrive(sel.id, 'press:Enter');
	};

	it('[AUTH-S25] Live Preview, a script removes the line above the token (token one line UP), Enter right after: the block is written on the token\'s new line and no text is deleted', async () => {
		const rel = 'Authoring/ds-ext-up.md';
		await openEditor(rel, EXT, 'live-preview', AT);
		await clearNotices();
		await typeKeys(TOKEN, TRIGGER);
		await waitList(1);
		await editThenEnter(`editor.replaceRange('', { line: 0, ch: 0 }, { line: 1, ch: 0 });`);
		await dse.settle();
		await expectNoNotice();
		expect(await savedText(rel)).toBe('\n' + STAM + '\nOutro line below\n');
		await expectNoList(SETTLE_MS);
	});

	it('[AUTH-S26] Source mode, a script adds a line above the token (token one line DOWN), Enter right after: the block is written on the token\'s new line and no text is lost', async () => {
		const rel = 'Authoring/ds-ext-down.md';
		await openEditor(rel, EXT, 'source', AT);
		await clearNotices();
		await typeKeys(TOKEN, TRIGGER);
		await waitList(1);
		await editThenEnter(`editor.replaceRange('SYNC LINE\\n', { line: 0, ch: 0 });`);
		await dse.settle();
		await expectNoNotice();
		expect(await savedText(rel)).toBe('SYNC LINE\nIntro line above\n\n' + STAM + '\nOutro line below\n');
		await expectNoList(SETTLE_MS);
	});

	it('[AUTH-S27] Live Preview, the note changes on disk (`vault.process` removes the line above the token), Enter right after: the block is written on the token\'s new line, no text lost, no list left up', async () => {
		const rel = 'Authoring/ds-ext-disk.md';
		await openEditor(rel, EXT, 'live-preview', AT);
		await clearNotices();
		await typeKeys(TOKEN, TRIGGER);
		await waitList(1);
		await savedText(rel); // the token is on disk now, so the outside edit starts from it
		await dse.externalEdit(rel, `c.replace('Intro line above\\n', '')`);
		await pressList('Enter');
		await dse.settle();
		await expectNoNotice();
		expect(await savedText(rel)).toBe('\n' + STAM + '\nOutro line below\n');
		await expectNoList(SETTLE_MS);
	});

	it('[AUTH-S28] Source mode, the same note open in a second pane: an edit there removes the line above the token, Enter in the first pane right after: the block is written on the token\'s new line, no text lost, no list left up', async () => {
		const rel = 'Authoring/ds-ext-pane.md';
		await openEditor(rel, EXT, 'source', AT);
		// the second pane is opened first (switching panes closes the list), then the first pane is the active one again
		await ev(`(async () => {
			const first = app.workspace.getMostRecentLeaf();
			const second = app.workspace.getLeaf('split');
			await second.openFile(first.view.file, { state: { mode: 'source', source: true } });
			window.__sc693Second = second;
			app.workspace.setActiveLeaf(first, { focus: true });
			return true;
		})()`);
		await setCursor(AT);
		await clearNotices();
		await typeKeys(TOKEN, TRIGGER);
		await waitList(1);
		await savedText(rel); // the token is on disk, so the second pane (opened before it was typed) takes it over before it edits
		await waitFor(`window.__sc693Second.view.editor.getValue().includes(${JSON.stringify(TOKEN)})`, 'the second pane to show the typed token');
		await ev(`(async () => {
			const second = window.__sc693Second;
			second.view.editor.replaceRange('', { line: 0, ch: 0 }, { line: 1, ch: 0 });
			await second.view.save();
			return true;
		})()`);
		await pressList('Enter');
		await dse.settle();
		await expectNoNotice();
		await expectNoList(SETTLE_MS);
		await waitFor(`app.workspace.getLeavesOfType('markdown').every((l) => l.view.editor.getValue() === app.workspace.getLeavesOfType('markdown')[0].view.editor.getValue())`, 'the two panes to hold the same text');
		expect(await savedText(rel)).toBe('\n' + STAM + '\nOutro line below\n');
	});
});
