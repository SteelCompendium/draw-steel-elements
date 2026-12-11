// SC-393: the "Stamina not set" row and its Set max Stamina window, in a real Obsidian, with real pointer and key input, asserting the NOTE
// FILE. Initiative/unset-stamina.md: Aria and Brin are heroes with a hand-typed `max_stamina: 0` (Scott's item 5: "not set"), Cael has 30, one
// group of two Ogres; the lines ABOVE and BELOW the block must survive every write byte for byte. The compendium is not synced in the e2e
// vault, so the statblock-text badge (`= yours`) and the refused row are pinned in jsdom (test/dom/elements/initiative-stamina-state.test.ts).
import { browser, expect } from '@wdio/globals';
import { dse } from '../../driver/dse';

const NOTE = 'Initiative/unset-stamina.md';
const INIT = 'ds-initiative';

type Scope = ReturnType<typeof dse.block>;

async function openTracker(): Promise<Scope> {
	await dse.openNote(NOTE);
	return dse.block(INIT);
}

/** How many Set max Stamina buttons the open tracker shows (a count, so no index runs past the end). */
const setMaxButtons = (): Promise<number> =>
	browser.execute("return document.querySelectorAll('.markdown-reading-view [data-dse-control=\"init.setmax\"]').length;");

type HeroEntry = { name: string; max_stamina?: number; current_stamina?: number; image?: string };
const heroesOf = async (): Promise<HeroEntry[]> => ((await dse.expectNoteBlock(NOTE, INIT).value()) as { heroes: HeroEntry[] }).heroes;

describe('initiative: Stamina not set', () => {
	it('[INIT-U01] opening the note shows the badge on each hero with no maximum and Set max Stamina; nothing is asked and nothing is written', async () => {
		const root = await openTracker();
		await dse.expectNoWrite(NOTE, () => dse.settle());
		await expect(root.control({ css: '.dse-init__nostamina-badge' })).toHaveText('Stamina not set: max_stamina says "0"');
		await expect(root.control('init.setmax', { nth: 0 })).toBeDisplayed();
		await expect(root.control('init.setmax', { nth: 1 })).toBeDisplayed();
		// Cael has a number: his Stamina readout is the ordinary control, and he has no Set button (two rows have one, not three).
		await expect(root.control('init.hero.stamina')).toHaveElementProperty('textContent', '30/30');
		expect(await setMaxButtons()).toBe(2);
		await expect(dse.control({ css: '.modal-container .dse-modal' })).not.toBeExisting();
	});

	it('[INIT-U02] Set max Stamina: the window asks for a whole number above 0; Set writes max_stamina onto Aria only, and the note around the block is untouched', async () => {
		const before = await dse.noteText(NOTE);
		const root = await openTracker();
		await dse.click(root.control('init.setmax', { nth: 0 }));
		const modal = await dse.modal('set-max-stamina');
		await expect(modal.control('init.setmax.confirm')).toBeDisabled();
		await dse.type(modal.control('init.setmax.input'), '35');
		await expect(modal.control('init.setmax.confirm')).toBeEnabled();
		const w = await dse.waitForWrite(NOTE, () => dse.click(modal.control('init.setmax.confirm')));
		expect(w.count).toBe(1);
		await expect(modal.root).not.toBeExisting();
		const heroes = await heroesOf();
		expect(heroes[0]).toEqual({ name: 'Aria', max_stamina: 35, image: 'aria.png' });
		// Brin keeps the author's own `max_stamina: 0` and is still "not set"; Cael is unchanged.
		expect(heroes[1]).toEqual({ name: 'Brin', max_stamina: 0 });
		expect(heroes[2]).toEqual({ name: 'Cael', max_stamina: 30 });
		const after = await dse.noteText(NOTE);
		expect(after.split('```ds-initiative')[0]).toBe(before.split('```ds-initiative')[0]); // everything above the block
		expect(after.split('\n```\n').slice(1).join('\n```\n')).toBe(before.split('\n```\n').slice(1).join('\n```\n')); // everything below it
		expect(after).toContain('ABOVE');
		expect(after).toContain('BELOW');
		// The row is live now: a readout, no badge on Aria; Brin still has his.
		await expect(root.control('init.hero.stamina', { nth: 0 })).toHaveElementProperty('textContent', '35/35');
		await expect(root.control('init.setmax', { nth: 0 })).toBeDisplayed(); // Brin's, now the first one
		expect(await setMaxButtons()).toBe(1);
	});

	it('[INIT-U03] Cancel closes the window and writes nothing', async () => {
		const root = await openTracker();
		await dse.click(root.control('init.setmax', { nth: 1 }));
		const modal = await dse.modal('set-max-stamina');
		await dse.type(modal.control('init.setmax.input'), '12');
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('init.setmax.cancel')));
		await expect(modal.root).not.toBeExisting();
		expect((await heroesOf())[1]).toEqual({ name: 'Brin', max_stamina: 0 });
	});

	it('[INIT-U04] Enter in the box confirms a valid number: one write, max_stamina on Brin', async () => {
		const root = await openTracker();
		await dse.click(root.control('init.setmax', { nth: 1 }));
		const modal = await dse.modal('set-max-stamina');
		const input = modal.control('init.setmax.input');
		await dse.type(input, '18');
		const w = await dse.waitForWrite(NOTE, () => dse.press('Enter', input));
		expect(w.count).toBe(1);
		await expect(modal.root).not.toBeExisting();
		expect((await heroesOf())[1]).toEqual({ name: 'Brin', max_stamina: 18 });
	});

	it('[INIT-U05] the turn control still works on a "not set" row, and the write carries no NaN and keeps the author\'s 0', async () => {
		const root = await openTracker();
		const w = await dse.waitForWrite(NOTE, () => dse.click(root.control('init.hero.turn', { nth: 0 })));
		expect(w.count).toBe(1);
		const heroes = (await dse.expectNoteBlock(NOTE, INIT).value()) as { heroes: Array<Record<string, unknown>> };
		expect(heroes.heroes[0]).toEqual({ name: 'Aria', max_stamina: 0, image: 'aria.png', has_taken_turn: true });
		expect(await dse.noteText(NOTE)).not.toMatch(/nan/i);
	});
});
