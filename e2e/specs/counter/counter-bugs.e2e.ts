// SC-442: the counter's wrong-value and out-of-range behaviour in real Obsidian. CTR-U01 (a write keeps the keys the counter does not know; SC-671, fixed),
// CTR-W01 / CTR-W02 (a block that is not a map keeps the user's text; an empty block never shows a raw JavaScript error; SC-672, fixed) and CTR-Q01 (a
// quoted number steps as a number; SC-674 / #258, fixed) are plain tests, and so are
// CTR-V01 / CTR-V02 (leaving the untouched box writes nothing; GH #257, fixed), and CTR-N01 / CTR-N02 (the mouse wheel over the number box changes
// nothing; GH #262 = SC-680, fixed).
// CTR-W01 / CTR-W02 stay beside SC-672's own CTR-W03.. (counter-wrong-block.e2e.ts): they pin the ruled outcome any fix must give, with the raw-JS-error check.
import { $, browser, expect } from '@wdio/globals';
import type { ChainablePromiseElement } from 'webdriverio';
import { dse } from '../../driver/dse';

const COUNTER = 'ds-counter';
const away = () => $('.workspace-leaf.mod-active .markdown-reading-view h1');

/** What a raw JavaScript failure looks like in an error card (the engine's own message, not words the product wrote). */
const RAW_JS_ERROR = /Cannot (read|set) propert|Cannot destructure|is not a function|is not iterable|is not an object|TypeError|ReferenceError|\b(of|on) (null|undefined)\b|\b(null|undefined) \(reading/;
/**
 * SC-672 (CTR-W01 / CTR-W02): a friendly error card or a fresh counter passes; a card that shows the engine's own error does NOT, so a change that only
 * moves the crash somewhere else turns the tests red.
 */
async function expectNoRawJsError(): Promise<void> {
	const shown = await dse.page<string>(`Array.from(document.querySelectorAll('.markdown-reading-view [data-dse-element="counter"] .dse-error-card')).map((c) => c.textContent ?? '').join(' | ')`);
	if (RAW_JS_ERROR.test(shown)) throw new Error(`the card shows a raw JS error: ${shown}`);
}

describe('counter: a value a hand edit left past its limit (Counter/out-of-range.md: Health 25, min 0, max 20)', () => {
	const NOTE = 'Counter/out-of-range.md';

	it('[CTR-V03] the card shows the value as stored (25) with "+" disabled, and "-" steps ONE toward the range: 24, written once', async () => {
		await dse.openNote(NOTE);
		const root = dse.block(COUNTER);
		await expect(root.control('counter.input')).toHaveValue('25');
		await expect(root.control('counter.inc')).toBeDisabled();
		await expect(root.control('counter.dec')).toBeEnabled();
		const w = await dse.waitForWrite(NOTE, () => dse.click(root.control('counter.dec')));
		expect(w.count).toBe(1);
		await dse.expectNoteBlock(NOTE, COUNTER).toMatchObject({ current_value: 24, max_value: 20, min_value: 0 });
		await dse.settle();
		await expect(root.control('counter.input')).toHaveValue('24');
		await expect(root.control('counter.inc')).toBeDisabled();
	});

	it('[CTR-V01] focusing the number box and clicking away leaves the note alone: 25 stays 25', async () => {
		await dse.openNote(NOTE);
		const root = dse.block(COUNTER);
		const input = root.control('counter.input');
		await dse.type(input, '', { replace: true }); // a real click into the box and select-all: the draft stays the stored 25
		await dse.expectNoWrite(NOTE, () => dse.blur(input, away()));
		await dse.expectNoteBlock(NOTE, COUNTER).toMatchObject({ current_value: 25 });
		await expect(input).toHaveValue('25');
	});

	it('[CTR-V02] Enter in the untouched number box leaves the note alone: 25 stays 25', async () => {
		await dse.openNote(NOTE);
		const root = dse.block(COUNTER);
		const input = root.control('counter.input');
		await dse.type(input, '', { replace: true }); // a real click into the box and select-all: the draft stays the stored 25
		await dse.expectNoWrite(NOTE, () => dse.press('Enter', input));
		await dse.expectNoteBlock(NOTE, COUNTER).toMatchObject({ current_value: 25 });
		await expect(input).toHaveValue('25');
	});
});

describe('counter: blocks the product cannot read as a counter, and keys it does not know', () => {
	it('[CTR-U01] a "+" keeps the keys the counter does not know: note_to_self and extra are still in the block', async () => {
		const note = 'Counter/unknown-keys.md';
		await dse.openNote(note);
		await dse.waitForWrite(note, () => dse.click(dse.block(COUNTER).control('counter.inc')));
		await dse.expectNoteBlock(note, COUNTER).toMatchObject({ current_value: 2, note_to_self: 'keep me', extra: { a: 1 } });
	});

	it('[CTR-W01] a block that is just the text `hello` still holds that text after the user tries a press (a card with no button passes)', async () => {
		const note = 'Counter/wrong-block.md';
		await dse.openNote(note, { errorCard: true });
		await expectNoRawJsError(); // a card that crashes on `hello` fails
		const buttons = await dse.page<number>(`document.querySelectorAll('.markdown-reading-view [data-dse-element="counter"] [data-dse-control="counter.inc"]').length`);
		if (buttons > 0) {
			const inc = dse.block(COUNTER).control('counter.inc');
			await dse.click(inc);
			await dse.settle();
		}
		expect(await dse.noteText(note)).toMatch(/^```ds-counter\nhello\n```$/m);
	});

	it('[CTR-W02] an empty block never shows a raw JavaScript error (a fresh counter or a friendly error card both pass)', async () => {
		await dse.openNote('Counter/empty-block.md', { errorCard: true });
		await expectNoRawJsError();
	});

	it('[CTR-Q01] a "+" on current_value: "5" (max 20) writes 6: the box reads 6 and the note holds 6 (a number or the text "6")', async () => {
		const note = 'Counter/quoted-value.md';
		await dse.openNote(note);
		const root = dse.block(COUNTER);
		await dse.waitForWrite(note, () => dse.click(root.control('counter.inc')));
		await dse.settle();
		await expect(root.control('counter.input')).toHaveValue('6');
		const block = (await dse.expectNoteBlock(note, COUNTER).value()) as { current_value: unknown };
		expect(String(block.current_value)).toBe('6');
	});
});

/** A real wheel notch over `box` (not a synthetic WheelEvent), then two frames for the page to act on it. */
async function wheelOver(box: ChainablePromiseElement, deltaY: number): Promise<void> {
	await browser.action('wheel').scroll({ origin: await box, deltaX: 0, deltaY, duration: 0 }).perform();
	await dse.page('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
}

describe('counter: the mouse wheel over the number box (Counter/unbounded.md and Counter/scroll.md: Torches 5)', () => {
	// Chromium steps a FOCUSED number field on the wheel through its spin button, when the page has nowhere to scroll, and the click away commits that
	// draft. The plugin removes the spin button (GH #262). The wheel records no manifest pair: it must do nothing (see manifest/counter.ts).
	it('[CTR-N01] a wheel notch over the focused number box, down or up, changes nothing: the click away after it writes nothing and the note keeps 5', async () => {
		const note = 'Counter/unbounded.md';
		await dse.openNote(note);
		const input = dse.block(COUNTER).control('counter.input');
		await dse.type(input, '', { replace: true }); // a real click into the box and select-all: the draft stays the stored 5
		await dse.expectNoWrite(note, async () => {
			await wheelOver(input, 300);
			await expect(input).toHaveValue('5');
			await wheelOver(input, -300);
			await expect(input).toHaveValue('5');
			expect(await dse.focusedControl()).toBe('counter.input');
			await dse.blur(input, away());
		});
		await dse.expectNoteBlock(note, COUNTER).toEqual({ name: 'Torches', current_value: 5 });
		await expect(input).toHaveValue('5');
	});

	it('[CTR-N02] over a half-typed 7 the wheel scrolls the note both ways, and at the top does nothing: the box keeps 7 and focus, and clicking away writes 7 once', async () => {
		const note = 'Counter/scroll.md';
		await dse.openNote(note);
		const input = dse.block(COUNTER).control('counter.input');
		await dse.type(input, '7', { replace: true }); // no Enter: the draft is not saved yet
		const scroller = `document.querySelector('.workspace-leaf.mod-active .markdown-reading-view .markdown-preview-view')`;
		const scrollTop = (): Promise<number> => dse.page<number>(`${scroller}.scrollTop`);
		const expectUntouched = async (): Promise<void> => {
			await expect(input).toHaveValue('7');
			expect(await dse.focusedControl()).toBe('counter.input');
		};
		expect(await scrollTop()).toBe(0);
		await dse.expectNoWrite(note, async () => {
			await wheelOver(input, 120);
			await browser.waitUntil(async () => (await scrollTop()) > 0, { timeoutMsg: 'the note did not scroll down under the wheel' });
			await expectUntouched();
			await wheelOver(input, -120);
			await browser.waitUntil(async () => (await scrollTop()) === 0, { timeoutMsg: 'the note did not scroll back up under the wheel' });
			await expectUntouched();
			await wheelOver(input, -120); // nothing left to scroll: the notch the box used to take
			await expectUntouched();
		});
		const w = await dse.waitForWrite(note, () => dse.blur(input, away()));
		expect(w.count).toBe(1);
		await dse.expectNoteBlock(note, COUNTER).toEqual({ name: 'Torches', current_value: 7 });
		await expect(input).toHaveValue('7');
	});
});
