// SC-495 (found by the SC-465 survey): the kit stepper's "-" / "+" disable themselves at their bound. When
// the pressed button held focus, real Chromium dropped focus to <body> (Enter/Space then did nothing and
// the focus ring vanished). For a KEYBOARD press the stepper now hands focus to its own value node (the number field
// when editable); a pointer press moves nothing.
//   basic.md  15/20 Stamina, 5 Temporary Stamina
import { browser, expect } from '@wdio/globals';
import { dse } from '../../driver/dse';
import { openBarModal } from '../../driver/stamina';

const NOTE = 'Stamina/basic.md';

/** Does the focused element show its keyboard focus ring (:focus-visible)? */
const focusRing = (): Promise<boolean> => dse.page<boolean>(`document.activeElement?.matches(':focus-visible') === true`);
const focusedValue = (): Promise<string | null> =>
	dse.page<string | null>(`document.activeElement instanceof HTMLInputElement ? document.activeElement.value : null`);

describe('stamina-edit-modal: a stepper keeps keyboard focus when "-" / "+" disables itself (SC-495)', () => {
	it('[STAM-SF01] Temporary Stamina "-" pressed with Enter down to 0: focus moves to the number field (ring shown), the next Tab reaches "+", and Enter there changes nothing', async () => {
		const modal = await openBarModal(NOTE);
		const dec = modal.control('sedit.temp.dec');
		await dse.tabTo(dec, 16);
		for (let i = 0; i < 5; i++) await dse.press('Enter', dec); // 5 -> 0: the last press disables "-" while it holds focus
		await expect(dec).toBeDisabled();
		expect(await dse.focusedControl()).toBe('sedit.temp.input');
		expect(await focusedValue()).toBe('0');
		expect(await focusRing()).toBe(true); // a keyboard press keeps the keyboard ring on the new target
		// One more Enter must not walk the value back up (focus did not land on "+").
		await dse.press('Enter', modal.control('sedit.temp.input'));
		expect(await focusedValue()).toBe('0');
		expect(await dse.focusedControl()).toBe('sedit.temp.input');
		await dse.press('Tab');
		expect(await dse.focusedControl()).toBe('sedit.temp.inc'); // the opposite button is the next stop
		await dse.click(modal.control('modal.close'));
	});

	it('[STAM-SF02] Stamina "+" pressed with Enter up to max: focus moves to the number field instead of <body>, and Tab stays in the modal', async () => {
		const modal = await openBarModal(NOTE);
		const inc = modal.control('sedit.stamina.inc');
		await dse.tabTo(inc, 16);
		for (let i = 0; i < 5; i++) await dse.press('Enter', inc); // 15 -> 20
		await expect(inc).toBeDisabled();
		expect(await dse.focusedControl()).toBe('sedit.stamina.input');
		expect(await focusedValue()).toBe('20');
		expect(await focusRing()).toBe(true);
		await dse.press('Tab');
		expect(await dse.page<boolean>(`!!document.activeElement?.closest('.modal-container .dse-modal')`)).toBe(true);
		await dse.click(modal.control('modal.close'));
	});

	it('[STAM-SF03] a MOUSE press that takes Temporary Stamina to 0 moves nothing: focus does not land in the number field, so a wheel over it changes nothing', async () => {
		const modal = await openBarModal(NOTE);
		const dec = modal.control('sedit.temp.dec');
		for (let i = 0; i < 5; i++) await dse.click(dec);
		await expect(dec).toBeDisabled();
		const input = modal.control('sedit.temp.input');
		await expect(input).toHaveValue('0');
		// A pointer press never hands focus to the field (on a phone a focused field raises the soft keyboard).
		// The focus check is what carries this test: a wheel changes no number field of ours, focused or not (SF04).
		expect(await dse.focusedControl()).not.toBe('sedit.temp.input');
		const label = await modal.control('sedit.apply').getText();
		for (let i = 0; i < 3; i++) await browser.action('wheel').scroll({ deltaY: -120, origin: await input, duration: 0 }).perform();
		await expect(input).toHaveValue('0');
		await expect(modal.control('sedit.apply')).toHaveText(label);
		await dse.click(modal.control('modal.close'));
	});

	it('[STAM-SF04] a wheel over a focused number field in the window, down and up, changes nothing: Temporary Stamina stays 5, a typed Apply amount stays 3', async () => {
		const modal = await openBarModal(NOTE);
		const fields = [
			{ id: 'sedit.temp.input', typed: '', reads: '5' }, // click and select-all only: the stored value
			{ id: 'sedit.apply-amount', typed: '3', reads: '3' },
		];
		await dse.expectNoWrite(NOTE, async () => {
			for (const f of fields) {
				const input = modal.control(f.id);
				await dse.type(input, f.typed, { replace: true });
				const label = await modal.control('sedit.apply').getText();
				for (const deltaY of [120, -120]) {
					await browser.action('wheel').scroll({ deltaX: 0, deltaY, origin: await input, duration: 0 }).perform();
					await dse.page('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))');
					await expect(input).toHaveValue(f.reads);
				}
				expect(await dse.focusedControl()).toBe(f.id);
				await expect(modal.control('sedit.apply')).toHaveText(label);
			}
			await dse.click(modal.control('modal.close'));
		});
	});
});
