// SC-691 [S08+]: the Difficulty buttons in the Set limits window, in real Obsidian. Each button shows the book's success / failure limit for the number of heroes
// on the board, pressing one fills the two fields (nothing is written until Save), a button reads as pressed whenever the two fields equal its numbers, and the
// numbers are a one-time fill: adding or removing a hero later never moves the stored limits. The book's table: Easy 5 / 5, Moderate 6 / 4, Hard 7 / 3 for five
// heroes, minus 1 from both per hero under five (each to a minimum of 2) and plus 1 per hero over five. The sums are pinned in jest (`montageLimitsForHeroes`);
// here the numbers are what is on screen and in the note.
//   Montage/empty.md (no heroes, limits 0 / 0), fresh.md (Kira, Bram: Easy 2 / 2, Moderate 3 / 2, Hard 4 / 2; limits 3 / 2 = Moderate), mid.md (four heroes: Easy 4 / 4,
//   Moderate 5 / 3, Hard 6 / 2; limits 4 / 3 = none), two-blocks.md (one hero in each block), unknown-keys.md (one hero; keys the product does not know).
import { $, browser, expect } from '@wdio/globals';
import { dse } from '../../driver/dse';
import { blockOf, clickChrome, dismiss, EMPTY, FRESH, MID, modalsOpen, MONTAGE, openLimits, TABS, TWO, UNKNOWN } from '../../driver/montage';

const NOTICE = 'The note changed outside, so this window closed without saving';
const DIFFICULTIES = ['easy', 'moderate', 'hard'] as const;
const chipId = (d: string) => `montage.limits.difficulty.${d}`;

interface ChipRead {
	id: string;
	text: string;
	label: string | null;
	pressed: string | null;
}
/** The three buttons as the window shows them, in order. */
const chips = () =>
	dse.page<ChipRead[]>(`Array.from(document.querySelectorAll('[data-dse-control^="montage.limits.difficulty."]')).map((e) => ({
		id: e.getAttribute('data-dse-control').split('.').pop(), text: e.textContent, label: e.getAttribute('aria-label'), pressed: e.getAttribute('aria-pressed') }))`);
/** The non-colour cues of each button, as the real stylesheet draws them: whether its check is shown, and the weight of its name. */
const cues = () =>
	dse.page<Array<{ id: string; glyph: string; weight: number }>>(`Array.from(document.querySelectorAll('[data-dse-control^="montage.limits.difficulty."]')).map((e) => ({
		id: e.getAttribute('data-dse-control').split('.').pop(),
		glyph: getComputedStyle(e.querySelector('.dse-mt__sheet-chipglyph')).visibility,
		weight: Number(getComputedStyle(e.querySelector('.dse-mt__sheet-diffname')).fontWeight) }))`);
const pressedChips = async (): Promise<string[]> => (await chips()).filter((c) => c.pressed === 'true').map((c) => c.id);
const hint = () => dse.page<string>(`document.querySelector('.modal-container .dse-mt__sheet-hint')?.textContent ?? ''`);
type Modal = Awaited<ReturnType<typeof openLimits>>['modal'];
const fields = async (modal: Modal): Promise<[string, string]> => [
	await modal.control('montage.limits.success').getValue(),
	await modal.control('montage.limits.failure').getValue(),
];
const pageLeft = (id: string) => dse.page<number>(`document.querySelector('[data-dse-control="${id}"]').getBoundingClientRect().left`);

describe('montage: the Difficulty buttons in the Set limits window', () => {
	it('[MONT-S08] four heroes: each button shows the limits for four heroes and its accessible name spells them out; the line names the four; the fields hold the note\'s 4 / 3 and no button is pressed', async () => {
		const { modal } = await openLimits(MID);
		expect(await chips()).toEqual([
			{ id: 'easy', text: 'Easy4 / 4', label: 'Easy: success limit 4, failure limit 4', pressed: 'false' },
			{ id: 'moderate', text: 'Moderate5 / 3', label: 'Moderate: success limit 5, failure limit 3', pressed: 'false' },
			{ id: 'hard', text: 'Hard6 / 2', label: 'Hard: success limit 6, failure limit 2', pressed: 'false' },
		]);
		expect(await hint()).toBe('For the 4 heroes on the board.');
		expect(await fields(modal)).toEqual(['4', '3']);
		await dismiss(modal);
	});

	it('[MONT-S09] no heroes: the buttons show the book\'s five-hero numbers and the line says so; pressing one fills the fields and Save writes them', async () => {
		const { modal } = await openLimits(EMPTY);
		expect((await chips()).map((c) => c.text)).toEqual(['Easy5 / 5', 'Moderate6 / 4', 'Hard7 / 3']);
		expect(await hint()).toBe("No heroes on the board yet, so these are the book's numbers for five heroes.");
		expect(await fields(modal)).toEqual(['0', '0']);
		await dse.click(modal.control(chipId('easy')));
		expect(await fields(modal)).toEqual(['5', '5']);
		const w = await dse.waitForWrite(EMPTY, () => dse.click(modal.control('montage.limits.save')));
		expect(w.count).toBe(1);
		const b = await blockOf(EMPTY);
		expect([b.success_limit, b.failure_limit]).toEqual([5, 5]);
		expect(b.participants).toBeUndefined(); // the board still has no hero: nothing was added to fill the numbers
	});

	it('[MONT-S10] the pressed state follows the fields: on open when the note\'s limits equal a button, after each press, after typing; typing numbers no button has presses none', async () => {
		const { modal } = await openLimits(FRESH); // limits 3 / 2 = Moderate for two heroes
		expect(await pressedChips()).toEqual(['moderate']);
		await dse.click(modal.control(chipId('hard')));
		expect(await fields(modal)).toEqual(['4', '2']);
		expect(await pressedChips()).toEqual(['hard']);
		// The pressed state does not rest on colour: the pressed button shows its check and a heavier name; the others hide the check.
		const c = await cues();
		expect(c.map((x) => [x.id, x.glyph])).toEqual([['easy', 'hidden'], ['moderate', 'hidden'], ['hard', 'visible']]);
		expect(c[2].weight).toBeGreaterThanOrEqual(600);
		expect(Math.max(c[0].weight, c[1].weight)).toBeLessThan(c[2].weight);
		await dse.click(modal.control(chipId('easy')));
		expect(await fields(modal)).toEqual(['2', '2']);
		expect(await pressedChips()).toEqual(['easy']);
		await dse.click(modal.control(chipId('moderate')));
		expect(await fields(modal)).toEqual(['3', '2']);
		expect(await pressedChips()).toEqual(['moderate']);
		await dse.type(modal.control('montage.limits.success'), '9', { replace: true });
		expect(await pressedChips()).toEqual([]);
		await dse.type(modal.control('montage.limits.success'), '4', { replace: true });
		expect(await pressedChips()).toEqual(['hard']); // 4 / 2 is Hard's
		await dse.type(modal.control('montage.limits.failure'), '0', { replace: true });
		expect(await pressedChips()).toEqual([]); // 4 / 0 is no button's
		await dismiss(modal);
	});

	it('[MONT-S11] press a button and Save: one write, and the note changes only success_limit and failure_limit', async () => {
		await dse.openNote(MID);
		const before = await blockOf(MID);
		const root = dse.block(MONTAGE);
		await clickChrome(root, 'montage.chrome.set-limits');
		const modal = await dse.modal('montage-limits');
		await dse.click(modal.control(chipId('hard')));
		expect(await dse.noteText(MID)).toContain('success_limit: 4'); // nothing is written by the press
		const w = await dse.waitForWrite(MID, () => dse.click(modal.control('montage.limits.save')));
		expect(w.count).toBe(1);
		await expect(modal.root).not.toBeExisting();
		const after = await blockOf(MID);
		expect([after.success_limit, after.failure_limit]).toEqual([6, 2]);
		expect({ ...after, success_limit: before.success_limit, failure_limit: before.failure_limit }).toEqual(before);
		expect(Object.keys(after)).toEqual(Object.keys(before));
	});

	it('[MONT-S12] press a button, then Cancel: the window closes and the note is not written', async () => {
		const { modal } = await openLimits(MID);
		await dse.click(modal.control(chipId('moderate')));
		await dse.expectNoWrite(MID, () => dse.click(modal.control('montage.limits.cancel')));
		await expect(modal.root).not.toBeExisting();
		const b = await blockOf(MID);
		expect([b.success_limit, b.failure_limit]).toEqual([4, 3]);
	});

	it('[MONT-S13] press a button, then Escape (and the X): the window closes and the note is not written', async () => {
		let { modal } = await openLimits(MID);
		await dse.click(modal.control(chipId('hard')));
		await dse.expectNoWrite(MID, () => dse.press('Escape', dse.aimedAt('modal.close')));
		await expect(modal.root).not.toBeExisting();
		({ modal } = await openLimits(MID));
		await dse.click(modal.control(chipId('easy')));
		await dse.expectNoWrite(MID, () => dse.click(modal.control('modal.close')));
		await expect(modal.root).not.toBeExisting();
		expect(await modalsOpen()).toBe(0);
		const b = await blockOf(MID);
		expect([b.success_limit, b.failure_limit]).toEqual([4, 3]);
	});

	it('[MONT-S14] the limits are a one-time fill: after Save, adding a hero and then removing one leave the stored limits as they were', async () => {
		await dse.openNote(MID);
		let root = dse.block(MONTAGE);
		await clickChrome(root, 'montage.chrome.set-limits');
		const limits = await dse.modal('montage-limits');
		await dse.click(limits.control(chipId('hard')));
		await dse.waitForWrite(MID, () => dse.click(limits.control('montage.limits.save')));
		await dse.settle();
		expect(await blockOf(MID)).toMatchObject({ success_limit: 6, failure_limit: 2 });

		root = dse.block(MONTAGE);
		await clickChrome(root, 'montage.chrome.add-hero');
		const add = await dse.modal('montage-add-hero');
		await dse.type(add.control('montage.add-hero.name'), 'Zed');
		await dse.waitForWrite(MID, () => dse.click(add.control('montage.add-hero.submit')));
		await dse.settle();
		let b = await blockOf(MID);
		expect(b.participants).toHaveLength(5);
		expect([b.success_limit, b.failure_limit]).toEqual([6, 2]);

		root = dse.block(MONTAGE);
		await clickChrome(root, 'montage.chrome.remove-hero');
		const remove = await dse.modal('montage-remove-hero');
		await dse.click(remove.control('montage.remove-hero.hero', { nth: 4 })); // Zed
		await dse.waitForWrite(MID, () => dse.click(remove.control('montage.remove-hero.submit')));
		await dse.settle();
		b = await blockOf(MID);
		expect(b.participants).toHaveLength(4);
		expect([b.success_limit, b.failure_limit]).toEqual([6, 2]);

		// Opening the window again shows the numbers for the heroes now on the board; Hard 6 / 2 still reads pressed because the note still holds 6 / 2.
		root = dse.block(MONTAGE);
		await clickChrome(root, 'montage.chrome.set-limits');
		const reopened = await dse.modal('montage-limits');
		expect(await pressedChips()).toEqual(['hard']);
		await dismiss(reopened);
	});

	it('[MONT-S15] numbers typed over a button\'s numbers win: press Hard, change the failure limit, Save writes what the fields hold', async () => {
		const { modal } = await openLimits(MID);
		await dse.click(modal.control(chipId('hard')));
		await dse.type(modal.control('montage.limits.failure'), '5', { replace: true });
		expect(await pressedChips()).toEqual([]);
		await dse.waitForWrite(MID, () => dse.click(modal.control('montage.limits.save')));
		const b = await blockOf(MID);
		expect([b.success_limit, b.failure_limit]).toEqual([6, 5]);
	});

	it('[MONT-S16] two blocks in one note: a button pressed in the second block\'s window changes that block only, and the text above, between and below the blocks is kept byte for byte', async () => {
		await dse.openNote(TWO);
		const text0 = await dse.noteText(TWO);
		const root = dse.block(MONTAGE, 1); // Bram alone: one hero, limits 4 / 4
		await clickChrome(root, 'montage.chrome.set-limits');
		const modal = await dse.modal('montage-limits');
		expect((await chips()).map((c) => c.text)).toEqual(['Easy2 / 2', 'Moderate2 / 2', 'Hard3 / 2']);
		expect(await hint()).toBe('For the 1 hero on the board.');
		await dse.click(modal.control(chipId('hard')));
		await dse.waitForWrite(TWO, () => dse.click(modal.control('montage.limits.save')));
		await dse.settle();
		expect(await blockOf(TWO, 1)).toMatchObject({ success_limit: 3, failure_limit: 2, title: 'Second Crossing', current_round: 2 });
		expect(await blockOf(TWO, 0)).toMatchObject({ success_limit: 3, failure_limit: 2, title: 'First Crossing' });
		const text1 = await dse.noteText(TWO);
		// Everything up to the second block (the first block and the prose above and between) and everything after its closing fence is untouched.
		const head = text0.slice(0, text0.indexOf('Second Crossing'));
		expect(text1.startsWith(head)).toBe(true);
		const tail = (t: string) => t.slice(t.lastIndexOf('```'));
		expect(tail(text1)).toBe(tail(text0));
		expect(text1).not.toBe(text0);
	});

	it('[MONT-S17] a key the product does not know survives a button press and Save, and the keys keep their order', async () => {
		const { modal } = await openLimits(UNKNOWN);
		const before = await blockOf(UNKNOWN);
		expect(await hint()).toBe('For the 1 hero on the board.');
		await dse.click(modal.control(chipId('hard')));
		await dse.waitForWrite(UNKNOWN, () => dse.click(modal.control('montage.limits.save')));
		const b = await blockOf(UNKNOWN);
		expect([b.success_limit, b.failure_limit]).toEqual([3, 2]);
		expect(b).toMatchObject({ table_notes: 'keep me' });
		expect(b.entries![0]).toMatchObject({ hero: 'Kira', round: 1, dc: 12 });
		expect(b.participants![0]).toMatchObject({ name: 'Kira', player: 'Sam' });
		// The montage's rule for a key it does not know: it is written back after the keys it does, every other key keeps its order.
		expect(Object.keys(b).at(-1)).toBe('table_notes');
		expect(Object.keys(b).filter((k) => k !== 'table_notes')).toEqual(Object.keys(before).filter((k) => k !== 'table_notes'));
	});

	it('[MONT-S18] a hero added to the note from outside while the window is open closes it with the Notice and writes nothing; the window opened again shows the numbers for three heroes', async () => {
		const { modal } = await openLimits(FRESH);
		await dse.click(modal.control(chipId('hard')));
		await dse.externalEdit(FRESH, `c.replace('    skills_used: []\\ncurrent_round: 1', '    skills_used: []\\n  - name: Osric\\ncurrent_round: 1')`);
		await expect(modal.root).not.toBeExisting();
		await dse.waitFor(`Array.from(document.querySelectorAll('.notice')).some((n) => n.textContent === ${JSON.stringify(NOTICE)})`, 'the "closed without saving" Notice');
		await dse.settle();
		const b = await blockOf(FRESH);
		expect(b.participants).toHaveLength(3);
		expect([b.success_limit, b.failure_limit]).toEqual([3, 2]); // the pressed Hard (4 / 2) was dropped, not written
		const root = dse.block(MONTAGE);
		await clickChrome(root, 'montage.chrome.set-limits');
		const again = await dse.modal('montage-limits');
		expect((await chips()).map((c) => c.text)).toEqual(['Easy3 / 3', 'Moderate4 / 2', 'Hard5 / 2']);
		expect(await hint()).toBe('For the 3 heroes on the board.');
		await dse.click(again.control(chipId('moderate')));
		await dse.waitForWrite(FRESH, () => dse.click(again.control('montage.limits.save')));
		const saved = await blockOf(FRESH);
		expect([saved.success_limit, saved.failure_limit]).toEqual([4, 2]);
	});

	it('[MONT-S19] from the keyboard: the window opens in the Success limit field, Tab goes to Failure limit, Cancel and Save, Shift+Tab from Success walks back through Hard, Moderate and Easy, Enter and Space press a button, Save by keyboard writes it and focus goes back to the menu item', async () => {
		await dse.openNote(FRESH);
		const root = dse.block(MONTAGE);
		const item = root.control('montage.chrome.set-limits');
		await dse.tabTo(item, TABS);
		await dse.press('Enter', item);
		const modal = await dse.modal('montage-limits');
		expect(await dse.focusedControl()).toBe('montage.limits.success'); // where typing starts, as before the buttons existed
		const forward: Array<string | null> = [];
		for (let i = 0; i < 3; i++) {
			await browser.keys('Tab');
			forward.push(await dse.focusedControl());
		}
		expect(forward).toEqual(['montage.limits.failure', 'montage.limits.cancel', 'montage.limits.save']);
		await dse.focusByScript(modal.control('montage.limits.success'));
		const back: Array<string | null> = [];
		for (let i = 0; i < 3; i++) {
			await browser.keys(['Shift', 'Tab']);
			back.push(await dse.focusedControl());
		}
		expect(back).toEqual([chipId('hard'), chipId('moderate'), chipId('easy')]);
		// Every button pressed with both keys (focus by script: the Tab order is proven above).
		for (const d of DIFFICULTIES) {
			await dse.focusByScript(modal.control(chipId(d)));
			await dse.press('Enter', modal.control(chipId(d)));
			expect(await pressedChips()).toContain(d);
		}
		await dse.focusByScript(modal.control(chipId('easy')));
		await dse.press('Space', modal.control(chipId('easy')));
		expect(await fields(modal)).toEqual(['2', '2']);
		await dse.focusByScript(modal.control(chipId('moderate')));
		await dse.press('Space', modal.control(chipId('moderate')));
		expect(await fields(modal)).toEqual(['3', '2']);
		await dse.focusByScript(modal.control(chipId('hard')));
		await dse.press('Space', modal.control(chipId('hard')));
		expect(await fields(modal)).toEqual(['4', '2']);
		expect(await pressedChips()).toEqual(['hard']);
		const save = modal.control('montage.limits.save');
		await dse.tabTo(save, 8);
		await dse.waitForWrite(FRESH, () => dse.press('Enter', save));
		await dse.settle();
		await expect(modal.root).not.toBeExisting();
		const b = await blockOf(FRESH);
		expect([b.success_limit, b.failure_limit]).toEqual([4, 2]);
		const f = await dse.page<{ ctl: string | null; ring: boolean }>(
			`({ ctl: document.activeElement?.closest('[data-dse-control]')?.getAttribute('data-dse-control') ?? null, ring: document.activeElement?.matches(':focus-visible') ?? false })`,
		);
		expect(f).toEqual({ ctl: 'montage.chrome.set-limits', ring: true });
	});

	it('[MONT-S20] the Difficulty buttons, the Success limit field and the Failure limit field start at the same left edge, and the labels stay on one line', async () => {
		const { modal } = await openLimits(MID);
		const x = [await pageLeft(chipId('easy')), await pageLeft('montage.limits.success'), await pageLeft('montage.limits.failure')];
		expect(Math.abs(x[0] - x[1])).toBeLessThan(1.5);
		expect(Math.abs(x[1] - x[2])).toBeLessThan(0.5);
		const rows = await dse.page<boolean[]>(
			`Array.from(document.querySelectorAll('.modal-container .dse-mt__sheet-field--limits > .dse-mt__sheet-label')).map((l) => l.getBoundingClientRect().height < parseFloat(getComputedStyle(l).fontSize) * 2)`,
		); // one line plus the label's small top padding is well under two lines
		expect(rows).toEqual([true, true, true]);
		await dismiss(modal);
	});

	it('[MONT-S21] opened with the mouse (click in the note text, hover the card, click Set limits…): focus is in the Success limit field, no Difficulty button draws a focus ring, and Enter presses none of them: in the field it does what Save does, with the numbers as they are (GH #236)', async () => {
		await dse.openNote(MID);
		await $('p=ABOVE').click(); // a mouse click in the note's text, as a Director would
		const root = dse.block(MONTAGE);
		await clickChrome(root, 'montage.chrome.set-limits');
		const modal = await dse.modal('montage-limits');
		expect(await dse.focusedControl()).toBe('montage.limits.success');
		expect(await dse.page<number>(`document.querySelectorAll('[data-dse-control^="montage.limits.difficulty."]:focus-visible').length`)).toBe(0);
		expect(await pressedChips()).toEqual([]);
		expect(await fields(modal)).toEqual(['4', '3']);
		// Even unchanged numbers write here: the note has `skills_used: [Nature]`, which a save puts on lines of its own.
		await dse.waitForWrite(MID, () => dse.press('Enter'));
		await expect(modal.root).not.toBeExisting();
		const b = await blockOf(MID);
		expect([b.success_limit, b.failure_limit]).toEqual([4, 3]);
	});
});
