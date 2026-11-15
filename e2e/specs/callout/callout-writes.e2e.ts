// SC-455: a DSE block inside a callout / blockquote writes back through the `> ` prefix (before this
// it rendered and accepted clicks but never saved, and said nothing). Driven with a real pointer click
// on ds-stamina-bar's Catch Breath, in Reading view AND Live Preview, then asserted on the NOTE BYTES:
// the edit landed, every line the block wrote still carries its own prefix, both fence lines are
// byte-identical, and everything else in the note (callout header, the other quoted lines, the
// other block) is unchanged. A fence inside a list item stays unsupported - and now says so.
//   Callout/callout.md  [!note] with text above and below one block (12/30, 3 of 6)
//   Callout/nested.md   a [!tip] callout inside a [!note] callout, `> > ` on every block line
//   Callout/quote.md    a plain blockquote (Live Preview does not draw a block in one: Reading view only)
//   Callout/twins.md    two IDENTICAL blocks in one callout
//   Callout/montages.md two ds-montage blocks in one callout (round 1, nothing logged)
//   Callout/list.md     the block's fence indented inside a list item (unsupported shape); list-lp.md is the same
//                       note for the Live Preview test (the "not saved" Notice is rate-limited per note, 5 s)
import { browser, expect } from '@wdio/globals';
import { dse } from '../../driver/dse';
import { fencesOf, skeletonOf } from '../../driver/invariants';
import { readFixture } from '../../driver/state';

const BAR = 'ds-stamina-bar';
type Mode = 'reading' | 'live-preview';

/** The lines of the n-th fenced block of a note (fence lines included), prefix and all. */
const blockLines = (text: string, n = 0): string[] => fencesOf(text)[n].text.split('\n');

/**
 * Click Catch Breath on the `n`-th block of `note`, wait for the one write, and assert the bytes.
 * `prefix` is what every line of that block starts with in the fixture ("> ", "> > ").
 */
async function catchBreathThroughPrefix(note: string, mode: Mode, prefix: string, n = 0): Promise<void> {
	await dse.openNote(note, { mode });
	const bar = dse.block(BAR, n);
	const w = await dse.waitForWrite(note, () => dse.click(bar.control('recov.catch-breath')));
	expect(w.count).toBe(1);

	const before = readFixture(note);
	const after = await dse.noteText(note);
	const fixtureBlock = blockLines(before, n);
	const written = blockLines(after, n);
	// The edit landed, in the block's own prefix.
	expect(written).toContain(`${prefix}current_stamina: 22`);
	expect(written).toContain(`${prefix}recoveries: 2`);
	// Every line of the block - fences included - is still inside the quote, and both fence lines are exactly as they were.
	expect(written.every((l) => l.startsWith(prefix.trimEnd()))).toBe(true);
	expect(written[0]).toBe(fixtureBlock[0]);
	expect(written.at(-1)).toBe(fixtureBlock.at(-1));
	// Nothing else moved: the callout header, the other quoted lines, the text around (every fence
	// replaced by a placeholder), and every OTHER block byte for byte.
	expect(skeletonOf(after).text).toBe(skeletonOf(before).text);
	for (let i = 0; i < fencesOf(before).length; i++) if (i !== n) expect(blockLines(after, i)).toEqual(blockLines(before, i));
}

describe('a block inside a callout / blockquote saves its changes', () => {
	it('[CALL-R01] Reading view, callout with text above and below: the click lands and every block line keeps `> `', async () => {
		await catchBreathThroughPrefix('Callout/callout.md', 'reading', '> ');
	});

	it('[CALL-R02] Reading view, a callout nested in a callout: `> > ` on every written line', async () => {
		await catchBreathThroughPrefix('Callout/nested.md', 'reading', '> > ');
	});

	it('[CALL-R03] Reading view, a plain blockquote', async () => {
		await catchBreathThroughPrefix('Callout/quote.md', 'reading', '> ');
	});

	it('[CALL-R04] Reading view, two IDENTICAL blocks in one callout: a click on the second writes only the second', async () => {
		await catchBreathThroughPrefix('Callout/twins.md', 'reading', '> ', 1);
	});

	it('[CALL-L01] Live Preview, callout with text above and below: the click lands and every block line keeps `> `', async () => {
		await catchBreathThroughPrefix('Callout/callout.md', 'live-preview', '> ');
	});

	it('[CALL-L02] Live Preview, a callout nested in a callout: `> > ` on every written line', async () => {
		await catchBreathThroughPrefix('Callout/nested.md', 'live-preview', '> > ');
	});

	it('[CALL-L03] Live Preview, two IDENTICAL blocks in one callout: a click on the second writes only the second', async () => {
		await catchBreathThroughPrefix('Callout/twins.md', 'live-preview', '> ', 1);
	});
});

// A press that opens a window leaves focus outside the callout widget, so Obsidian's callout click-to-edit arms a 10 / 150 ms timer; the window's Submit
// rebuilds the card in place inside that timer, which detaches the pressed node, and the timer then put the cursor in the callout (the callout drawn as source,
// no cards). Two scripted clicks in one task (Log, then Submit) land inside the timer every time; a real mouse needs 100 ms between them, hence the script.
describe('a write from a window opened inside a callout leaves the callout drawn (Live Preview)', () => {
	it('[CALL-L05] two montages in one callout: Log then Submit at once on the second card keeps focus on a montage control of that card, the callout drawn and the cursor out of it', async () => {
		const note = 'Callout/montages.md';
		await dse.openNote(note, { mode: 'live-preview' });
		dse.embeddedTarget(note, 'ds-montage', 1); // the script below presses inside the second block
		const CARDS = `Array.from(app.workspace.getMostRecentLeaf().view.containerEl.querySelectorAll('.markdown-source-view [data-dse-element="montage"]')).filter((r) => r.offsetParent !== null && !r.parentElement.closest('[data-dse-element]'))`;
		const w = await dse.waitForWrite(note, () =>
			dse.page(`(() => {
				const log = ${CARDS}[1].querySelector('[data-dse-control="montage.bar.log"]');
				log.focus({ focusVisible: true });
				log.click();
				document.querySelector('.modal-container [data-dse-control="montage.log.submit"]').click();
			})()`),
		);
		expect(w.count).toBe(1);
		await dse.settle();
		await browser.pause(1000); // the editor's move is deferred and the hand-back is one-shot: the end state must hold a second after write-idle
		expect(
			await dse.page<{ ctl: string | null; card: number; cards: number; callout: boolean; source: boolean; cursorLine: number }>(`(() => {
				const view = app.workspace.getMostRecentLeaf().view;
				const cards = ${CARDS};
				const a = document.activeElement;
				return {
					ctl: a?.closest('[data-dse-control]')?.getAttribute('data-dse-control') ?? null,
					card: cards.indexOf(a?.closest('[data-dse-element="montage"]')),
					cards: cards.length,
					callout: !!view.containerEl.querySelector('.markdown-source-view .cm-callout'),
					source: Array.from(view.containerEl.querySelectorAll('.markdown-source-view .cm-line')).some((l) => l.textContent.includes('ds-montage')),
					cursorLine: view.editor.getCursor().line,
				};
			})()`),
		).toEqual({ ctl: expect.stringMatching(/^montage\./), card: 1, cards: 2, callout: true, source: false, cursorLine: 0 });
		expect((await dse.expectNoteBlock(note, 'ds-montage', 1).value()) as { entries?: unknown[] }).toMatchObject({ entries: [expect.anything()] });
	});
});

describe('a block in a shape DSE cannot edit yet says so', () => {
	for (const mode of ['reading', 'live-preview'] as const) {
		it(`[CALL-N0${mode === 'reading' ? 1 : 2}] ${mode === 'reading' ? 'Reading view' : 'Live Preview'}, fence inside a list item: a click shows a "not saved" Notice and the note is untouched`, async () => {
			const note = mode === 'reading' ? 'Callout/list.md' : 'Callout/list-lp.md';
			await dse.openNote(note, { mode });
			const bar = dse.block(BAR);
			await dse.expectNoWrite(note, () => dse.click(bar.control('recov.catch-breath')));
			// The exact unsavable text (not the "changed on disk first" one), and exactly ONE Draw Steel Notice.
			const want = `Draw Steel Elements: a change to a block in ${note.slice('Callout/'.length, -'.md'.length)} was not saved — the plugin can't tell where this block sits in the note (blocks inside lists can't be edited yet).`;
			const dseNotices = `Array.from(document.querySelectorAll('.notice')).map((n) => n.textContent).filter((t) => t.startsWith('Draw Steel Elements:'))`;
			await dse.waitFor(`${dseNotices}.includes(${JSON.stringify(want)})`, 'the "not saved" Notice');
			await dse.settle();
			expect(await dse.page<string[]>(dseNotices)).toEqual([want]);
			expect(await dse.noteText(note)).toBe(readFixture(note));
		});
	}

	// SC-602: a block in a callout is redrawn on its own save in Live Preview too; the pressed control keeps keyboard focus (the SC-455 note bytes are CALL-L01).
	it('[CALL-L04] Live Preview, callout: Enter on Catch Breath keeps keyboard focus on Catch Breath (with the ring) after the save', async () => {
		await dse.openNote('Callout/callout.md', { mode: 'live-preview' });
		const bar = dse.block(BAR);
		await dse.focusByScript(bar.control('recov.catch-breath'));
		const w = await dse.waitForWrite('Callout/callout.md', () => dse.press('Enter', bar.control('recov.catch-breath')));
		expect(w.count).toBe(1);
		await dse.settle();
		await browser.pause(1000); // the carry is one-shot: the end state must hold a second after write-idle, not only at it
		expect(
			await dse.page<{ ctl: string | null; inBar: boolean; ring: boolean }>(`(() => {
				const a = document.activeElement;
				return { ctl: a?.closest('[data-dse-control]')?.getAttribute('data-dse-control') ?? null, inBar: !!a?.closest('.markdown-source-view [data-dse-element="stamina-bar"]'), ring: !!a && a.matches(':focus-visible') };
			})()`),
		).toEqual({ ctl: 'recov.catch-breath', inBar: true, ring: true });
	});
});
