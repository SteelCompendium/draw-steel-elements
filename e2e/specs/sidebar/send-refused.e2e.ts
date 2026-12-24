// #266: "Send block to sidebar" on a block that is plain text (or a reference) used to append a `_dse_anchor` line that left
// the block unreadable, in the note and in the sidebar. Such a block is now refused with one Notice and the note is not written.
//   Sidebar/send-refused-counter.md    one ds-counter whose whole block is `hello`
//   Sidebar/send-refused-montage.md    one ds-montage whose whole block is `hello`
//   Sidebar/send-refused-reference.md  one ds-feature that is `@Sidebar/send-refused-target`
//   Sidebar/send-counter.md            one normal ds-counter (still sent)
import { browser, expect } from '@wdio/globals';
import { clearNotices, noticeTexts, waitNotice } from '../../driver/authoring';
import { dse } from '../../driver/dse';

const NOTICE =
	'Draw Steel Elements: this block was not sent to the sidebar, and the note was not changed. The sidebar only works with a block written as `key: value` lines that start at the left edge.';
const COMMAND = 'Send block to sidebar';
const COUNTER_TEXT = 'Sidebar/send-refused-counter.md';
const MONTAGE_TEXT = 'Sidebar/send-refused-montage.md';
const REFERENCE = 'Sidebar/send-refused-reference.md';
const COUNTER_MAP = 'Sidebar/send-counter.md';
const FEATURE = '.markdown-reading-view [data-dse-element="feature"]';

const closeSidebar = (): Promise<unknown> => dse.page(`(() => { app.workspace.detachLeavesOfType('dse-sidebar'); return true; })()`);
const sidebarLeaves = (): Promise<number> => dse.page<number>(`app.workspace.getLeavesOfType('dse-sidebar').length`);

/** Open `note` in Live Preview, put the editor cursor on the first line that is `line`, and run "Send block to sidebar" from the
 *  command palette with real keys (Ctrl+P, the name, Enter). Returns the note's text as it was before the command. */
async function sendFromPalette(note: string, line: string, opts: { errorCard?: boolean } = {}): Promise<string> {
	await closeSidebar();
	await dse.openNote(note, { mode: 'live-preview', errorCard: opts.errorCard });
	await clearNotices();
	const before = await dse.noteText(note);
	await dse.page(`(() => {
		const editor = app.workspace.getMostRecentLeaf().view.editor;
		editor.setCursor({ line: editor.getValue().split('\\n').indexOf(${JSON.stringify(line)}), ch: 0 });
		editor.focus();
		return true;
	})()`);
	await browser.keys(['Control', 'p']);
	await dse.waitFor(`!!document.querySelector('.modal-container .prompt .prompt-input')`, 'the command palette to open');
	await browser.keys(COMMAND.split(''));
	await dse.waitFor(
		`(document.querySelector('.modal-container .prompt .suggestion-item.is-selected')?.textContent ?? '').endsWith(${JSON.stringify(COMMAND)})`,
		`the palette to select "${COMMAND}"`,
	);
	await browser.keys('Enter');
	await dse.waitFor(`!document.querySelector('.modal-container .prompt')`, 'the palette to close');
	return before;
}

/** The refusal: the Notice, then (1.5 s later, past any late write) the note byte-identical, that one Notice and no sidebar. */
async function expectRefused(note: string, before: string): Promise<void> {
	await waitNotice(NOTICE);
	await browser.pause(1500);
	expect(await dse.noteText(note)).toBe(before);
	expect(await noticeTexts()).toEqual([NOTICE]);
	expect(await sidebarLeaves()).toBe(0);
}

describe('sidebar: a block the anchor line would break is not sent (#266)', () => {
	before(() => dse.setPrefs({}, { experimental: true }));
	after(async () => {
		await closeSidebar();
		await dse.setPrefs({});
	});

	it('[SIDE-N01] a counter that is just `hello`: the command shows the Notice, writes nothing and opens no panel', async () => {
		const before = await sendFromPalette(COUNTER_TEXT, 'hello', { errorCard: true });
		expect(before).toContain('```ds-counter\nhello\n```');
		await expectRefused(COUNTER_TEXT, before);
	});

	it('[SIDE-N02] a montage that is just `hello`: the command shows the Notice, writes nothing and opens no panel', async () => {
		const before = await sendFromPalette(MONTAGE_TEXT, 'hello', { errorCard: true });
		expect(before).toContain('```ds-montage\nhello\n```');
		await expectRefused(MONTAGE_TEXT, before);
	});

	it('[SIDE-N03] a feature that is an `@` reference: Enter on its Pin button shows the Notice, writes nothing, and the card still renders', async () => {
		const drawn = `Array.from(document.querySelectorAll('${FEATURE}')).some((r) => r.textContent.includes('Brutal Slam') && !r.querySelector('.dse-error-card'))`;
		await closeSidebar();
		await dse.openNote(REFERENCE);
		await dse.waitFor(drawn, 'the referenced feature to render');
		await clearNotices();
		const before = await dse.noteText(REFERENCE);
		expect(before).toContain('```ds-feature\n@Sidebar/send-refused-target\n```');
		const pin = dse.block('ds-feature').control('chrome.pin');
		await dse.focusByScript(pin);
		await dse.press('Enter', pin);
		await expectRefused(REFERENCE, before);
		expect(await dse.page<boolean>(drawn)).toBe(true);
	});

	it('[SIDE-N04] a normal counter is still stamped and shows in the sidebar, with no Notice', async () => {
		await sendFromPalette(COUNTER_MAP, 'current_value: 1');
		dse.embeddedTarget(COUNTER_MAP, 'ds-counter'); // the command writes this block's anchor line
		await dse.waitFor(`!!document.querySelector('.dse-sidebar [data-dse-control="counter.inc"]')`, 'the pinned counter to render in the sidebar');
		expect(await dse.noteText(COUNTER_MAP)).toMatch(/min_value: 0\n_dse_anchor: [a-f0-9]{6}\n```\n\nBELOW\n$/);
		expect(await noticeTexts()).toEqual([]);
	});
});
