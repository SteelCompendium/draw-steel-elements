// SC-439 [R]: the options button and its menu (Obsidian's own Menu, with "Reset negotiation" and, GH #21, "Reset argument"). The table of
// every state a reset can start from is in the jsdom matrix; here a real click / Enter opens the native menu and a real click on an item
// resets the block. Negotiation/basic.md: Interest 3 / Patience 3 (both initial). Negotiation/ended.md: Patience 0 at Interest 3, both motivations spent.
import { expect } from '@wdio/globals';
import { dse } from '../../driver/dse';
import { argOf, BASIC, blockOf, chooseReset, chosenTiers, ENDED, expectMenuAtButton, focusState, interestOf, interestSeal, menuPlacement, mods, openMenu, openNego, patienceOf, patienceSeal, pressedOf, resetFromKeyboard, shown, TABS, tierTexts } from '../../driver/negotiation';

describe('negotiation: Reset negotiation', () => {
	it('[NEGO-R01] the options button opens the menu and Reset puts a moved negotiation back: standing, spent motivations and the argument, in one write, with a Notice', async () => {
		const root = await openNego(BASIC);
		await dse.waitForWrite(BASIC, () => dse.click(patienceSeal(root, 1)));
		await dse.waitForWrite(BASIC, () => dse.click(interestSeal(root, 4)));
		await dse.waitForWrite(BASIC, () => dse.click(root.control('negotiation.spent', { nth: 0 })));
		await dse.waitForWrite(BASIC, () => dse.click(root.control('negotiation.appeal.motivation', { nth: 1 })));
		expect(await shown()).toMatchObject({ patience: [1], interest: [4] });
		await openMenu(root);
		expect(await dse.page<string[]>(`[...document.querySelectorAll('.menu .menu-item')].map((i) => i.textContent.trim())`)).toEqual(['Reset negotiation', 'Reset argument']);
		expect(await chooseReset(BASIC)).toBe(1);
		await dse.waitFor(`[...document.querySelectorAll('.notice')].some((n) => n.textContent.includes('Negotiation reset to initial state'))`, 'the reset Notice');
		const b = await blockOf(BASIC);
		expect([patienceOf(b), interestOf(b)]).toEqual([3, 3]);
		expect(b.motivations!.map((m) => m.hasBeenAppealedTo ?? false)).toEqual([false, false]);
		expect(argOf(b).motivationsUsed).toEqual([]);
		expect(await shown()).toMatchObject({ patience: [3], interest: [3], ended: null });
		expect(await pressedOf('negotiation.spent')).toEqual(['false', 'false']);
		expect(await pressedOf('negotiation.appeal.motivation')).toEqual(['false', 'false']);
	});

	it('[NEGO-R02] Enter on the focused options button opens the menu; Escape closes it with nothing written and the moved negotiation untouched', async () => {
		const root = await openNego(BASIC);
		await dse.waitForWrite(BASIC, () => dse.click(patienceSeal(root, 1)));
		const menu = root.control('negotiation.menu');
		await dse.tabTo(menu, TABS);
		await dse.expectNoWrite(BASIC, async () => {
			await dse.press('Enter', menu);
			await dse.waitFor(`document.querySelectorAll('.menu').length === 1`, 'the menu to open from the keyboard');
			await expect(dse.control({ css: '.menu .menu-item' })).toHaveText('Reset negotiation');
			await dse.press('Escape');
			await dse.waitFor(`document.querySelectorAll('.menu').length === 0`, 'the menu to close');
		});
		expect((await shown()).patience).toEqual([1]);
		expect(patienceOf(await blockOf(BASIC))).toBe(1);
	});

	it('[NEGO-R03] Reset reopens an ended negotiation: the band goes, the four tiers come back, the standing is the initial one', async () => {
		const root = await openNego(ENDED);
		expect(await shown()).toMatchObject({ ended: 'final', band: 'Final offer' });
		expect(await tierTexts()).toEqual([]);
		await openMenu(root);
		await chooseReset(ENDED);
		expect(await shown()).toMatchObject({ patience: [3], interest: [3], ended: null, band: null });
		expect(await tierTexts()).toHaveLength(4);
		const b = await blockOf(ENDED);
		expect([patienceOf(b), interestOf(b)]).toEqual([3, 3]);
		expect(b.motivations!.map((m) => m.hasBeenAppealedTo ?? false)).toEqual([false, false]);
	});

	it('[NEGO-R04] Reset on a negotiation that is already in its initial state writes nothing', async () => {
		const root = await openNego(BASIC);
		await openMenu(root);
		await chooseReset(BASIC); // the first Reset rewrites the hand-formatted YAML in the tracker's own: that is a change
		await dse.hover(root.root);
		await openMenu(root);
		await dse.expectNoWrite(BASIC, async () => {
			await dse.click(dse.control('negotiation.menu.reset'));
			await dse.waitFor(`document.querySelectorAll('.menu').length === 0`, 'the menu to close');
		});
		expect(await shown()).toMatchObject({ patience: [3], interest: [3] });
	});

	it('[NEGO-R05] Reset chosen from the keyboard (Enter on the options button, ArrowDown, Enter on the Reset item) resets the moved negotiation in one write, with the Notice', async () => {
		const root = await openNego(BASIC);
		await dse.waitForWrite(BASIC, () => dse.click(patienceSeal(root, 1)));
		await dse.waitForWrite(BASIC, () => dse.click(root.control('negotiation.spent', { nth: 0 })));
		const menu = root.control('negotiation.menu');
		await dse.tabTo(menu, TABS);
		await dse.press('Enter', menu);
		await dse.waitFor(`document.querySelectorAll('.menu').length === 1`, 'the menu to open');
		await dse.press('ArrowDown'); // the menu's own Scope selects its first item
		const w = await dse.waitForWrite(BASIC, () => dse.press('Enter', dse.aimedAt('negotiation.menu.reset')));
		expect(w.count).toBe(1);
		await dse.waitFor(`document.querySelectorAll('.menu').length === 0`, 'the menu to close');
		await dse.waitFor(`[...document.querySelectorAll('.notice')].some((n) => n.textContent.includes('Negotiation reset to initial state'))`, 'the reset Notice');
		const b = await blockOf(BASIC);
		expect([patienceOf(b), interestOf(b)]).toEqual([3, 3]);
		expect(b.motivations!.map((m) => m.hasBeenAppealedTo ?? false)).toEqual([false, false]);
		expect(await shown()).toMatchObject({ patience: [3], interest: [3], ended: null });
		expect(await pressedOf('negotiation.spent')).toEqual(['false', 'false']);
	});

	it('[NEGO-R06] the options menu opened with Enter on the button appears beside the button, not in the window corner', async () => {
		const root = await openNego(BASIC);
		const menu = root.control('negotiation.menu');
		await dse.tabTo(menu, TABS);
		await dse.press('Enter', menu);
		try {
			await dse.waitFor(`document.querySelectorAll('.menu').length === 1`, 'the menu to open');
			expectMenuAtButton(await menuPlacement());
		} finally {
			await dse.press('Escape');
			await dse.waitFor(`document.querySelectorAll('.menu').length === 0`, 'the menu to close');
		}
	});

	it('[NEGO-R07] the options menu opened with Space on the button appears beside the button too', async () => {
		const root = await openNego(BASIC);
		const menu = root.control('negotiation.menu');
		await dse.tabTo(menu, TABS);
		await dse.press('Space', menu);
		try {
			await dse.waitFor(`document.querySelectorAll('.menu').length === 1`, 'the menu to open');
			expectMenuAtButton(await menuPlacement());
		} finally {
			// A menu opened with Space ignores the FIRST Escape about 4 times in 10 (measured the same on the base, before SC-648: not about
			// the position), so close it with up to three Escapes, each followed by a look.
			for (let i = 0; i < 3 && (await dse.page<number>(`document.querySelectorAll('.menu').length`)) > 0; i++) {
				await dse.press('Escape');
				await dse.page(`new Promise((r) => setTimeout(r, 400))`);
			}
			await dse.waitFor(`document.querySelectorAll('.menu').length === 0`, 'the menu to close');
		}
	});

	it('[NEGO-R08] the options menu opened with a mouse click still opens at the pointer, on the button', async () => {
		const root = await openNego(BASIC);
		await openMenu(root);
		try {
			const p = await menuPlacement();
			// the click lands on the button's centre: the menu's corner is there (the pointer), not in the window corner
			expect(Math.abs(p.menu.left - p.button.cx) <= 8 || Math.abs(p.menu.right - p.button.cx) <= 8).toBe(true);
			expect(Math.abs(p.menu.top - p.button.cy) <= 8 || Math.abs(p.menu.bottom - p.button.cy) <= 8).toBe(true);
		} finally {
			await dse.press('Escape');
			await dse.waitFor(`document.querySelectorAll('.menu').length === 0`, 'the menu to close');
		}
	});
});

describe('negotiation: Reset argument (GH #21)', () => {
	it('[NEGO-R09] Reset argument clears the chips, the modifier and the chosen tier in one write, and keeps the standing and the spent motivation', async () => {
		const root = await openNego(BASIC);
		await dse.waitForWrite(BASIC, () => dse.click(patienceSeal(root, 2)));
		await dse.waitForWrite(BASIC, () => dse.click(root.control('negotiation.spent', { nth: 1 })));
		await dse.waitForWrite(BASIC, () => dse.click(root.control('negotiation.appeal.motivation', { nth: 0 })));
		await dse.waitForWrite(BASIC, () => dse.click(root.control('negotiation.mod.lie')));
		await dse.click(root.control('negotiation.tier.row', { nth: 2 }));
		expect((await shown()).completeDisabled).toBe(false);
		await openMenu(root);
		const w = await dse.waitForWrite(BASIC, () => dse.click(dse.control('negotiation.menu.reset-argument')));
		expect(w.count).toBe(1);
		await dse.waitFor(`document.querySelectorAll('.menu').length === 0`, 'the menu to close');
		expect(await pressedOf('negotiation.appeal.motivation')).toEqual(['false', 'false']);
		expect((await mods()).lie.checked).toBe(false);
		expect(await chosenTiers()).toEqual(['false', 'false', 'false', 'false']);
		expect(await shown()).toMatchObject({ patience: [2], interest: [3], completeDisabled: true });
		expect(await pressedOf('negotiation.spent')).toEqual(['false', 'true']);
		const b = await blockOf(BASIC);
		expect([patienceOf(b), interestOf(b)]).toEqual([2, 3]);
		expect(b.motivations!.map((m) => m.hasBeenAppealedTo ?? false)).toEqual([false, true]);
		expect(argOf(b)).toMatchObject({ motivationsUsed: [], pitfallsUsed: [], lieUsed: false });
	});

	it('[NEGO-R10] Reset argument chosen from the keyboard (Enter on the options button, ArrowDown twice, Enter) clears only the argument; focus stays on the options button', async () => {
		const root = await openNego(BASIC);
		// State the menu's first item (Reset negotiation) would also clear, so a keyboard pick that landed there fails here.
		await dse.waitForWrite(BASIC, () => dse.click(patienceSeal(root, 2)));
		await dse.waitForWrite(BASIC, () => dse.click(root.control('negotiation.spent', { nth: 1 })));
		await dse.waitForWrite(BASIC, () => dse.click(root.control('negotiation.appeal.pitfall', { nth: 0 })));
		await dse.tabTo(root.control('negotiation.menu'), TABS);
		await resetFromKeyboard(BASIC, root, { item: 'negotiation.menu.reset-argument' });
		expect(await pressedOf('negotiation.appeal.pitfall')).toEqual(['false']);
		expect(await shown()).toMatchObject({ patience: [2], interest: [3] });
		expect(await pressedOf('negotiation.spent')).toEqual(['false', 'true']);
		const b = await blockOf(BASIC);
		expect(argOf(b).pitfallsUsed).toEqual([]);
		expect(patienceOf(b)).toBe(2);
		expect(b.motivations!.map((m) => m.hasBeenAppealedTo ?? false)).toEqual([false, true]);
		expect(await focusState()).toMatchObject({ ctl: 'negotiation.menu', inCard: true });
	});
});
