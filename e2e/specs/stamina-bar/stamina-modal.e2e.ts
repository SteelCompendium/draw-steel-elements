// SC-408 pilot: the StaminaEditModal opened from a standalone ds-stamina-bar, in real Obsidian
// (experimental OFF, the shipped product). This file: opening, Apply box / Damage / Healing,
// the quick actions, the temporary-Stamina stepper and the footer. The stamina stepper, Escape /
// close semantics and the needs-real-Obsidian scenarios are in stamina-modal-stepper.e2e.ts.
//
// Ids in titles (`[STAM-xx]`) are unique and drive `--only=`; the xNN in S1's inventory
// (sc408-s1-stamina-inventory.md) is noted per test. basic.md = 15/20 Stamina, 5 temp, hero rules
// (a standalone ds-stamina bar always opens as a hero: floor -10).
import { expect } from '@wdio/globals';
import { dse } from '../../driver/dse';
import { applyAmount, applyAndWrite, expectApplyLabel, openBarModal } from '../../driver/stamina';

const NOTE = 'Stamina/basic.md';
const BAR = 'ds-stamina-bar';

describe('stamina-edit-modal from ds-stamina-bar: open, Apply box, Damage, Healing', () => {
	it('[STAM-E01] clicking the bar opens the modal: titled, Apply box focused, Apply disabled, nothing written', async () => {
		const modal = await openBarModal(NOTE);
		await expect(modal.control({ css: '.dse-modal__title-text' })).toHaveText('Stamina', { ignoreCase: true }); // CSS upper-cases it
		expect(await dse.focusedControl()).toBe('sedit.apply-amount'); // M02
		await expect(modal.control('sedit.apply')).toBeDisabled(); // M07
		await expectApplyLabel(modal, 'No Stamina Change');
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('modal.close')));
		await expect(modal.root).not.toBeExisting();
	});

	it('[STAM-D01] Damage less than temp: temp absorbs it, Stamina unchanged, exactly one write', async () => {
		const modal = await openBarModal(NOTE);
		await applyAmount(modal, '3', 'sedit.damage');
		await expectApplyLabel(modal, 'Lose 3 Temp Stamina');
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ max_stamina: 20, current_stamina: 15, temp_stamina: 2 });
	});

	it('[STAM-D02] Damage more than temp: temp is spent first, the rest comes off Stamina', async () => {
		const modal = await openBarModal(NOTE);
		await applyAmount(modal, '8', 'sedit.damage');
		await expectApplyLabel(modal, 'Lose 3 Stamina and Lose 5 Temp Stamina');
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ current_stamina: 12, temp_stamina: 0 });
	});

	it('[STAM-D03] Damage accumulates: three presses of 3 spend the 5 temp, then 4 Stamina', async () => {
		const modal = await openBarModal(NOTE);
		await dse.type(modal.control('sedit.apply-amount'), '3', { replace: true });
		for (let i = 0; i < 3; i++) await dse.click(modal.control('sedit.damage'));
		await expectApplyLabel(modal, 'Lose 4 Stamina and Lose 5 Temp Stamina'); // A05
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ current_stamina: 11, temp_stamina: 0 });
	});

	it('[STAM-D07] Damage with an empty Apply box is a silent no-op', async () => {
		const modal = await openBarModal(NOTE);
		await dse.type(modal.control('sedit.apply-amount'), '5', { replace: true });
		await dse.press('Backspace');
		await dse.click(modal.control('sedit.damage')); // A07
		await expectApplyLabel(modal, 'No Stamina Change');
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('modal.close')));
	});

	it('[STAM-D08] a decimal amount is truncated: 2.9 damage is 2', async () => {
		const modal = await openBarModal(NOTE);
		await applyAmount(modal, '2.9', 'sedit.damage'); // A08
		await expectApplyLabel(modal, 'Lose 2 Temp Stamina');
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('modal.close')));
	});

	// A09 / S1 B9 (SC-427, fixed): the Apply box takes "1e3" (a valid number-input value); the modal
	// used to read it with parseInt and apply 1. It is 1000, capped at the death floor.
	it('[STAM-D09] an exponent amount is read as a number: 1e3 damage is capped at the death floor', async () => {
		const modal = await openBarModal(NOTE);
		await applyAmount(modal, '1e3', 'sedit.damage');
		await expectApplyLabel(modal, 'Lose 25 Stamina and Lose 5 Temp Stamina', {
			wait: 1500,
			message: 'an exponent amount (1e3) should be read as 1000 and capped at the death floor',
		});
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('modal.close')));
	});

	it('[STAM-H01] Healing is capped at max Stamina and leaves temp alone', async () => {
		const modal = await openBarModal(NOTE);
		await applyAmount(modal, '9', 'sedit.healing'); // A11, A12
		await expectApplyLabel(modal, 'Gain 5 Stamina');
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ current_stamina: 20, temp_stamina: 5 });
	});

	it('[STAM-A16] Enter in the Apply box applies nothing (current behaviour, not a bug ruling)', async () => {
		const modal = await openBarModal(NOTE);
		await dse.type(modal.control('sedit.apply-amount'), '5', { replace: true });
		await dse.expectNoWrite(NOTE, () => dse.press('Enter', modal.control('sedit.apply-amount')));
		await expectApplyLabel(modal, 'No Stamina Change');
		await expect(modal.root).toBeExisting();
		await dse.click(modal.control('modal.close'));
	});

	it('[STAM-A18] ArrowUp / ArrowDown step the Apply box and it never goes below 0', async () => {
		const modal = await openBarModal(NOTE);
		const box = modal.control('sedit.apply-amount');
		for (let i = 0; i < 3; i++) await dse.press('ArrowUp', box);
		await expect(box).toHaveValue('3');
		for (let i = 0; i < 5; i++) await dse.press('ArrowDown', box);
		await expect(box).toHaveValue('0');
		await dse.click(modal.control('modal.close'));
	});
});

describe('stamina-edit-modal: two blocks in one note', () => {
	it('[STAM-W10] editing the second of two ds-stamina bars writes only that block; the first stays byte-identical', async () => {
		const note = 'Stamina/two-blocks.md'; // 20/20 +5 temp, then 8/10
		await dse.openNote(note);
		await dse.click(dse.block(BAR, 1).control('stamina.bar'));
		const modal = await dse.modal('stamina-edit');
		await applyAmount(modal, '3', 'sedit.damage');
		await expectApplyLabel(modal, 'Lose 3 Stamina');
		expect(await applyAndWrite(modal, note)).toBe(1);
		await dse.expectNoteBlock(note, BAR, 1).toMatchObject({ max_stamina: 10, current_stamina: 5 });
		// (the invariant after every test also requires every fence this test did not declare to be byte-equal)
		await dse.expectNoteBlock(note, BAR, 0).toEqual({ max_stamina: 20, current_stamina: 15, temp_stamina: 5 });
	});
});

describe('stamina-edit-modal: a write adds no default keys the block never declared (SC-466)', () => {
	it('[STAM-W11] a legacy ds-stamina block with only the stamina fields: a Damage rewrites exactly those two keys', async () => {
		const note = 'Stamina/legacy-minimal.md'; // ```ds-stamina, max_stamina 20 + current_stamina 15, nothing else
		await dse.openNote(note);
		await dse.click(dse.block('ds-stamina').control('stamina.bar'));
		const modal = await dse.modal('stamina-edit');
		await applyAmount(modal, '3', 'sedit.damage');
		await expectApplyLabel(modal, 'Lose 3 Stamina');
		expect(await applyAndWrite(modal, note)).toBe(1);
		// toEqual, not toMatchObject: no collapsible / collapse_default / temp_stamina / height / style appeared.
		await dse.expectNoteBlock(note, 'ds-stamina').toEqual({ max_stamina: 20, current_stamina: 12 });
	});
});

describe('stamina-edit-modal: a write keeps the keys the bar does not read (#264)', () => {
	it('[STAM-W12] a Damage keeps a scalar, a nested map and a list, after the bar\'s own keys, in their order', async () => {
		const note = 'Stamina/own-keys.md';
		const modal = await openBarModal(note);
		const outside = (text: string): string[] => text.split(/```ds-stamina-bar\n[\s\S]*?\n```/);
		const around = outside(await dse.noteText(note));
		expect(around).toHaveLength(2);
		await applyAmount(modal, '3', 'sedit.damage');
		expect(await applyAndWrite(modal, note)).toBe(1);
		expect(outside(await dse.noteText(note))).toEqual(around);
		const written = (await dse.expectNoteBlock(note, BAR).value()) as Record<string, unknown>;
		expect(written).toEqual({ max_stamina: 20, current_stamina: 12, note_to_self: 'keep me', extra: { a: 1, deep: ['x', 'y'] }, tags: ['a', 'b'] });
		expect(Object.keys(written)).toEqual(['max_stamina', 'current_stamina', 'note_to_self', 'extra', 'tags']);
	});
});

describe('stamina-edit-modal from ds-stamina-bar: quick actions and temporary Stamina', () => {
	it('[STAM-Q01] Kill drops a hero to the death floor and clears temp', async () => {
		const modal = await openBarModal(NOTE);
		await dse.click(modal.control('sedit.kill')); // hero floor ceil(-20/2) = -10
		await expectApplyLabel(modal, 'Lose 25 Stamina and Lose 5 Temp Stamina');
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ current_stamina: -10, temp_stamina: 0 });
	});

	it('[STAM-Q04] Full Heal restores max Stamina and discards temp (current behaviour)', async () => {
		const modal = await openBarModal(NOTE);
		await dse.click(modal.control('sedit.full-heal'));
		await expectApplyLabel(modal, 'Gain 5 Stamina and Lose 5 Temp Stamina');
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ current_stamina: 20, temp_stamina: 0 });
	});

	it('[STAM-T01] the temp "+" grants 1 temp Stamina', async () => {
		const modal = await openBarModal(NOTE);
		await dse.click(modal.control('sedit.temp.inc'));
		await expectApplyLabel(modal, 'Gain 1 Temp Stamina');
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ current_stamina: 15, temp_stamina: 6 });
	});

	it('[STAM-T02] a typed temp value higher than the current is granted once the field blurs', async () => {
		const modal = await openBarModal(NOTE);
		await dse.type(modal.control('sedit.temp.input'), '8', { replace: true });
		await dse.blur(modal.control('sedit.temp.input'));
		await expectApplyLabel(modal, 'Gain 3 Temp Stamina');
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ temp_stamina: 8 });
	});

	// T03 / S1 B6 (SC-433, ruled by Scott 2026-10-18): the temp field is a DIRECT edit like the Stamina
	// field, so a typed lower value is applied as typed ("keep the higher" belongs only to gaining temp
	// from an effect, and the modal has no such path).
	it('[STAM-T03] a typed temp value lower than the current is applied as typed: 3 over 5 is a loss of 2', async () => {
		const modal = await openBarModal(NOTE);
		await dse.type(modal.control('sedit.temp.input'), '3', { replace: true });
		await dse.blur(modal.control('sedit.temp.input'));
		await expectApplyLabel(modal, 'Lose 2 Temp Stamina');
		await expect(modal.control('sedit.temp.input')).toHaveValue('3');
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ temp_stamina: 3 });
	});

	// T04 / S1 B6 (SC-433): the temp "-" lowers temp by one (a direct edit), and stays enabled above 0.
	it('[STAM-T04] the temp "-" at temp 5 lowers it by one: Apply writes temp_stamina 4', async () => {
		const modal = await openBarModal(NOTE);
		await expect(modal.control('sedit.temp.dec')).toBeEnabled();
		await dse.click(modal.control('sedit.temp.dec'));
		await expectApplyLabel(modal, 'Lose 1 Temp Stamina');
		await expect(modal.control('sedit.temp.input')).toHaveValue('4');
		await expect(modal.control('sedit.temp.dec')).toBeEnabled();
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ temp_stamina: 4 });
	});

	// T11: the exact effect of one temp "-" on the field and the label, and that nothing is written
	// until Apply.
	it('[STAM-T11] one temp "-" at 5 shows exactly 4 and "Lose 1 Temp Stamina", and nothing is written until Apply', async () => {
		const modal = await openBarModal(NOTE);
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('sedit.temp.dec')));
		await expect(modal.control('sedit.temp.input')).toHaveValue('4');
		await expectApplyLabel(modal, 'Lose 1 Temp Stamina');
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('modal.close')));
	});

	// T13 / SC-433 ticket repro: "+" twice then "-" in one session lands on 6, and Apply writes 6.
	it('[STAM-T13] temp 5, "+" twice gives 7, "-" gives 6, and Apply writes temp_stamina 6', async () => {
		const modal = await openBarModal(NOTE);
		await dse.click(modal.control('sedit.temp.inc'));
		await dse.click(modal.control('sedit.temp.inc'));
		await expect(modal.control('sedit.temp.input')).toHaveValue('7');
		await dse.click(modal.control('sedit.temp.dec'));
		await expect(modal.control('sedit.temp.input')).toHaveValue('6');
		await expectApplyLabel(modal, 'Gain 1 Temp Stamina');
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ current_stamina: 15, temp_stamina: 6 });
	});

	// T14 / SC-433: a mistyped 50 can be fixed after Apply by reopening the modal and typing the right value.
	it('[STAM-T14] a mistyped 50 is fixable: Apply writes 50, reopen, type 5, Apply writes 5', async () => {
		const first = await openBarModal(NOTE);
		await dse.type(first.control('sedit.temp.input'), '50', { replace: true });
		await dse.blur(first.control('sedit.temp.input'));
		await expectApplyLabel(first, 'Gain 45 Temp Stamina');
		expect(await applyAndWrite(first, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ temp_stamina: 50 });
		// Reopen from the same open note (openNote would reset the fixture): click the bar again.
		await dse.click(dse.block('ds-stamina-bar').control('stamina.bar'));
		const second = await dse.modal('stamina-edit');
		await expect(second.control('sedit.temp.input')).toHaveValue('50');
		await dse.type(second.control('sedit.temp.input'), '5', { replace: true });
		await dse.blur(second.control('sedit.temp.input'));
		await expectApplyLabel(second, 'Lose 45 Temp Stamina');
		expect(await applyAndWrite(second, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ temp_stamina: 5 });
	});

	it('[STAM-T05] the temp "-" is really disabled at 0 temp and a click does nothing', async () => {
		const modal = await openBarModal('Stamina/recoveries.md'); // temp 0
		await expect(modal.control('sedit.temp.dec')).toBeDisabled();
		await dse.click(modal.control('sedit.temp.dec'));
		await expectApplyLabel(modal, 'No Stamina Change');
		await dse.click(modal.control('modal.close'));
	});

	it('[STAM-T09] a decimal temp value is truncated: 7.5 grants up to 7', async () => {
		const modal = await openBarModal(NOTE);
		await dse.type(modal.control('sedit.temp.input'), '7.5', { replace: true });
		await dse.blur(modal.control('sedit.temp.input'));
		await expectApplyLabel(modal, 'Gain 2 Temp Stamina');
		await dse.click(modal.control('modal.close'));
	});

	// T10 / SC-433: a typed negative temp clamps to 0 and, being a direct edit, is applied as 0 (a loss
	// of the whole 5).
	it('[STAM-T10] a negative typed temp value clamps to 0 and is applied as typed: temp goes to 0', async () => {
		const modal = await openBarModal(NOTE);
		await dse.type(modal.control('sedit.temp.input'), '-3', { replace: true });
		await dse.blur(modal.control('sedit.temp.input'));
		await expectApplyLabel(modal, 'Lose 5 Temp Stamina');
		await expect(modal.control('sedit.temp.input')).toHaveValue('0');
		await expect(modal.control('sedit.temp.dec')).toBeDisabled();
		expect(await applyAndWrite(modal, NOTE)).toBe(1);
		await dse.expectNoteBlock(NOTE, BAR).toMatchObject({ temp_stamina: 0 });
	});
});

describe('stamina-edit-modal from ds-stamina-bar: footer', () => {
	it('[STAM-F03] clicking the disabled Apply does nothing: no write, modal stays open', async () => {
		const modal = await openBarModal(NOTE);
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('sedit.apply')));
		await expect(modal.root).toBeExisting();
		await dse.click(modal.control('modal.close'));
	});

	it('[STAM-F05] Reset clears every pending change and disables Apply again', async () => {
		const modal = await openBarModal(NOTE);
		await applyAmount(modal, '8', 'sedit.damage');
		await dse.click(modal.control('sedit.temp.inc'));
		await dse.click(modal.control('sedit.reset'));
		await expectApplyLabel(modal, 'No Stamina Change');
		await expect(modal.control('sedit.apply')).toBeDisabled();
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('modal.close')));
	});

	// F06 / S1 B10 (SC-427, fixed): like the pool modal's Reset, this Reset also clears the Apply
	// box (back to its opening 0); it used to leave the typed amount in place.
	it('[STAM-F06] Reset also clears the Apply box', async () => {
		const modal = await openBarModal(NOTE);
		await applyAmount(modal, '7', 'sedit.damage');
		await dse.click(modal.control('sedit.reset'));
		const value = await modal.control('sedit.apply-amount').getValue();
		if (value !== '0' && value !== '') throw new Error(`the Apply box should be cleared by Reset (it still holds "${value}")`);
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('modal.close')));
	});
});
