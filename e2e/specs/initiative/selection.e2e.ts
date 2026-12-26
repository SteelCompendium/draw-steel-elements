// GH #200: which creature's details are open is view state. A click on a roster cell writes nothing; the choice is remembered in the
// plugin's session store, so it outlives the tracker's own save (Live Preview draws a new tracker for it), closing and reopening the note,
// and a line typed above the block before the save. Reset encounter forgets it. Initiative/tracker.md: three Ogres (cells 0-1..0-3).
import { browser, expect } from '@wdio/globals';
import { dse } from '../../driver/dse';

const NOTE = 'Initiative/tracker.md';
const INIT = 'ds-initiative';
type Mode = 'reading' | 'live-preview';
type Scope = ReturnType<typeof dse.block>;

const view = (mode: Mode): string => `.workspace-leaf.mod-active ${mode === 'reading' ? '.markdown-reading-view' : '.markdown-source-view'}`;
const tracker = (mode: Mode): string => `${view(mode)} [data-dse-element="initiative"]`;

/** Ogre #`n` is the one open: the detail row names it and its cell, alone, is pressed. */
async function expectOpen(root: Scope, n: number, pressed = true): Promise<void> {
	await expect(root.control({ css: '.dse-init__detail .dse-init__name' })).toHaveText(`Ogre #${n}`);
	const cell = root.control({ css: `.dse-init__cell[data-instance-key="0-${n}"]` });
	await expect(cell).toHaveAttribute('aria-pressed', String(pressed));
}
const pressedCells = (mode: Mode): Promise<number> => dse.page<number>(`document.querySelectorAll('${tracker(mode)} .dse-init__cell[aria-pressed="true"]').length`);

/** Mark every tracker on the page, so a later check can tell a newly drawn one from the one that was there. */
const markTrackers = () => dse.page(`(() => { document.querySelectorAll('[data-dse-element="initiative"]').forEach((r) => r.setAttribute('data-gh200-old', '')); return true; })()`);
const expectNewTracker = (mode: Mode) => dse.waitFor(`!!document.querySelector('${tracker(mode)}:not([data-gh200-old]) .dse-init__cell')`, 'a newly drawn tracker');

/** Close the note's tab and open it again, WITHOUT putting the fixtures back (`openNote` would, and forgets the session). */
async function reopen(mode: Mode): Promise<void> {
	await markTrackers();
	await dse.page(`(async () => {
		const old = app.workspace.getLeavesOfType('markdown').filter((l) => l.view.file?.path === ${JSON.stringify(NOTE)});
		const leaf = app.workspace.getLeaf('tab'); // before the old tabs go: closing the last one leaves no tab group to open in
		await leaf.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(NOTE)}, ${mode === 'reading' ? "mode: 'preview'" : "mode: 'source', source: false"} }, active: true });
		app.workspace.setActiveLeaf(leaf, { focus: true });
		old.forEach((l) => l.detach());
		return true;
	})()`);
	await expectNewTracker(mode);
	await dse.settle();
}

/** Click Ogre #3 (no write, the note byte for byte as it was), save with Malice +, close and reopen: Ogre #3 stays open. */
async function selectSaveReopen(mode: Mode): Promise<void> {
	await dse.openNote(NOTE, { mode });
	const root = dse.block(INIT);
	const before = await dse.noteText(NOTE);
	await dse.expectNoWrite(NOTE, () => dse.click(root.control('init.cell.stamina', { nth: 2 })));
	expect(await dse.noteText(NOTE)).toBe(before);
	await expectOpen(root, 3);

	await markTrackers();
	await dse.waitForWrite(NOTE, () => dse.click(root.control('init.malice.inc')));
	if (mode === 'live-preview') await expectNewTracker(mode); // the save drew a new tracker: the session, not the old view
	await dse.settle();
	await expectOpen(dse.block(INIT), 3);
	expect(await dse.noteText(NOTE)).not.toContain('selectedInstanceKey');

	await reopen(mode);
	await expectOpen(dse.block(INIT), 3);
	expect(await pressedCells(mode)).toBe(1);
}

/** One tab holds a Reading view tracker and a Live Preview tracker: pick Ogre #2 in `start`, toggle, pick Ogre #3, toggle back, save.
 *  Both show the newest pick each time, without a write for any pick or toggle. */
async function pickAcrossToggles(start: Mode): Promise<void> {
	await dse.openNote(NOTE, { mode: start });
	const before = await dse.noteText(NOTE);
	await dse.expectNoWrite(NOTE, () => dse.click(dse.block(INIT).control('init.cell.stamina', { nth: 1 })));
	await expectOpen(dse.block(INIT), 2);

	await dse.expectNoWrite(NOTE, () => dse.toggleMode(INIT));
	await expectOpen(dse.block(INIT), 2);
	await dse.expectNoWrite(NOTE, () => dse.click(dse.block(INIT).control('init.cell.stamina', { nth: 2 })));
	await expectOpen(dse.block(INIT), 3);

	await dse.expectNoWrite(NOTE, () => dse.toggleMode(INIT)); // back: this tracker was alive all along
	await expectOpen(dse.block(INIT), 3);
	expect(await dse.noteText(NOTE)).toBe(before);

	await dse.waitForWrite(NOTE, () => dse.click(dse.block(INIT).control('init.malice.inc')));
	await dse.settle();
	await expectOpen(dse.block(INIT), 3);
	await dse.toggleMode(INIT); // and the save has not put the older pick back
	await expectOpen(dse.block(INIT), 3);
}

describe('initiative: the creature that is open is remembered for the session, not written to the note', () => {
	it('[INIT-S02] Reading view: a click writes nothing; the same creature is open after Malice + and after closing and reopening the note', async () => {
		await selectSaveReopen('reading');
	});

	it('[INIT-S03] Live Preview: a click writes nothing; the tracker the save draws, and the reopened note, open the same creature', async () => {
		await selectSaveReopen('live-preview');
	});

	it('[INIT-S04] Live Preview: a line typed above the block, then Malice +: the newly drawn tracker still opens the creature', async () => {
		await dse.openNote(NOTE, { mode: 'live-preview' });
		await dse.expectNoWrite(NOTE, () => dse.click(dse.block(INIT).control('init.cell.stamina', { nth: 2 })));
		const fenceLine = async (): Promise<number> => (await dse.noteText(NOTE)).split('\n').indexOf('```ds-initiative');
		const line = await fenceLine();
		const typeAbove = (text: string, from: number, to: number) =>
			dse.waitForWrite(NOTE, () => dse.page(`(() => { app.workspace.activeEditor.editor.replaceRange(${JSON.stringify(text)}, { line: ${from}, ch: 0 }, { line: ${to}, ch: 0 }); return true; })()`));
		await typeAbove('typed above\n\n', line, line);
		expect(await fenceLine()).toBe(line + 2); // the block moved, and with it the key the selection is kept under
		await dse.settle();

		await markTrackers();
		await dse.waitForWrite(NOTE, () => dse.click(dse.block(INIT).control('init.malice.inc')));
		await expectNewTracker('live-preview');
		await dse.settle();
		await browser.pause(1000);
		await expectOpen(dse.block(INIT), 3);

		await typeAbove('', line, line + 2); // the note outside the block as it was, for the after-test check
	});

	it('[INIT-S06] Reading view, then the mode toggle: a pick in one mode shows in the other, before and after a save', async () => {
		await pickAcrossToggles('reading');
	});

	it('[INIT-S07] the same starting in Live Preview', async () => {
		await pickAcrossToggles('live-preview');
	});

	// The hidden Reading view tracker still holds the note from before the typing, so it places the block on another line.
	it('[INIT-S08] a line typed above the block while the Reading view tracker is hidden, then a pick: it shows after the toggle back', async () => {
		await dse.openNote(NOTE);
		await dse.toggleMode(INIT); // the Reading view tracker stays alive, hidden
		const fenceLine = async (): Promise<number> => (await dse.noteText(NOTE)).split('\n').indexOf('```ds-initiative');
		const line = await fenceLine();
		const typeAbove = (text: string, from: number, to: number) =>
			dse.waitForWrite(NOTE, () => dse.page(`(() => { app.workspace.activeEditor.editor.replaceRange(${JSON.stringify(text)}, { line: ${from}, ch: 0 }, { line: ${to}, ch: 0 }); return true; })()`));
		await typeAbove('typed above\n\n', line, line);
		expect(await fenceLine()).toBe(line + 2);
		await dse.settle();

		await dse.expectNoWrite(NOTE, () => dse.click(dse.block(INIT).control('init.cell.stamina', { nth: 1 })));
		await expectOpen(dse.block(INIT), 2);
		await dse.toggleMode(INIT);
		await expectOpen(dse.block(INIT), 2);

		await dse.toggleMode(INIT);
		await typeAbove('', line, line + 2); // the note outside the block as it was, for the after-test check
	});

	it('[INIT-S05] Reset encounter: the rebuilt tracker shows the first creature with no cell pressed, and so does the reopened note', async () => {
		await dse.openNote(NOTE);
		const root = dse.block(INIT);
		await dse.expectNoWrite(NOTE, () => dse.click(root.control('init.cell.stamina', { nth: 2 })));
		await expectOpen(root, 3);
		await dse.hover(root.root);
		await dse.click(root.control('init.reset-encounter'));
		const modal = await dse.modal('reset-encounter');
		await dse.waitForWrite(NOTE, () => dse.click(modal.control('init.reset-encounter.confirm')));
		await dse.settle();
		await expectOpen(dse.block(INIT), 1, false);
		expect(await pressedCells('reading')).toBe(0);

		await reopen('reading');
		await expectOpen(dse.block(INIT), 1, false);
		expect(await pressedCells('reading')).toBe(0);
	});
});
