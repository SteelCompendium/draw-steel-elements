// #181: a max Stamina of 0, or one a hero sheet cannot work out, must never let a click write 0 over the current Stamina.
// ds-stamina (shipped): the window says why and offers no Damage. ds-hero (experimental gate on): the bar is read-only and says why.
import { $$, expect } from '@wdio/globals';
import { dse } from '../../driver/dse';

const ZERO = 'Stamina/zero-max.md';
const HERO = 'Stamina/hero-no-class.md';
const HERO_REASON = "Max Stamina is not set, so Stamina cannot be changed here. Fix the hero's class, or add max_stamina to the block.";

const openWindows = () => $$('.modal-container .dse-modal').length;

describe('ds-stamina-bar with max_stamina: 0', () => {
	it('[STAM-N01] clicking the bar opens a window that says max Stamina is not set, with no Damage button; closing it writes nothing', async () => {
		await dse.openNote(ZERO);
		await dse.click(dse.block('ds-stamina-bar').control('stamina.bar'));
		const win = dse.control({ css: '.modal-container .dse-modal' });
		await expect(win).toHaveText(expect.stringContaining('Max Stamina is not set, so Stamina cannot be edited here.'));
		await expect(dse.control('sedit.damage')).not.toBeExisting();
		await dse.expectNoWrite(ZERO, () => dse.click(dse.control('modal.close')));
		await expect(win).not.toBeExisting();
		await dse.expectNoteBlock(ZERO, 'ds-stamina-bar').toEqual({ max_stamina: 0, current_stamina: 31 });
	});
});

describe('ds-hero with a class that does not resolve (experimental gate on)', () => {
	before(async () => {
		await dse.setPrefs({}, { experimental: true });
	});
	after(async () => {
		await dse.setPrefs({});
	});

	// The sheet's bar carries no control id, so its clicks are raw wdio clicks (real pointer events that the coverage gate does not count).
	it('[STAM-N02] a real click on the bar opens no window and writes nothing, and the reason is visible; with max_stamina: 48 the same click opens the window', async () => {
		await dse.openNote(HERO);
		const region = '[data-dse-hero-region="stamina"]';
		const sheet = dse.block('ds-hero', 0);
		const bar = sheet.control({ css: `${region} .dse-stamina` });
		const reason = sheet.control({ css: `${region} .dse-hero__stamina-reason` });
		await expect(reason).toBeDisplayed();
		await expect(reason).toHaveText(HERO_REASON);
		await expect(sheet.control({ css: `${region} .dse-stamina__cmax` })).toHaveText('?');
		await dse.expectNoWrite(HERO, () => bar.click());
		expect(await openWindows()).toBe(0);

		// Control: the same raw click does open the window on a sheet that has a max.
		await dse.block('ds-hero', 1).control({ css: `${region} .dse-stamina` }).click();
		const modal = await dse.modal('stamina-edit');
		await dse.expectNoWrite(HERO, () => dse.click(modal.control('modal.close')));
	});
});
