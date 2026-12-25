// GH #249: the options menu is Obsidian's own, outside the card, and stayed open when the card was redrawn under it; choosing Reset then said "reset"
// and changed nothing. The menu now closes with its card, except when the redraw is the card's own save (Live Preview), where both items still work; and
// the Notice waits for the write. Negotiation/basic.md: Interest 3 / Patience 3 (both initial).
import { expect } from '@wdio/globals';
import { dse } from '../../driver/dse';
import { BASIC, blockOf, interestOf, NEGO, openMenu, patienceOf, patienceSeal, resetFromKeyboard, TABS } from '../../driver/negotiation';
import { eventsSince, mark } from '../../driver/recorders';

const RESET = 'Negotiation reset to initial state';
/** An outside edit inside the block: the standing's Interest (the card is redrawn, and the change is visible on it). */
const SPEND_INTEREST = `c.replace('initial_interest: 3', 'initial_interest: 2')`;
const PANES = { reading: '.markdown-reading-view', 'live-preview': '.markdown-source-view' } as const;

const menus = (): Promise<number> => dse.page<number>(`document.querySelectorAll('.menu').length`);
const resetNotices = async (since: number): Promise<number> => (await eventsSince(since)).notices.filter((n) => n.text === RESET).length;
const waitInterest = (card: string, value: number): Promise<unknown> =>
	dse.waitFor(`!!document.querySelector('${card} [data-dse-control="negotiation.interest.seal"][data-value="${value}"][aria-checked="true"]')`, `the card to show Interest ${value}`);
const focused = () =>
	dse.page<{ ctl: string | null; connected: boolean }>(
		`(() => { const a = document.activeElement; return { ctl: a?.closest?.('[data-dse-control]')?.getAttribute('data-dse-control') ?? null, connected: !!a?.isConnected }; })()`,
	);

/** The menu opened from the keyboard, then an outside edit of the block. */
async function outsideEditUnderOpenMenu(mode: 'reading' | 'live-preview'): Promise<void> {
	await dse.openNote(BASIC, { mode });
	const root = dse.block(NEGO, 0);
	await dse.waitForWrite(BASIC, () => dse.click(patienceSeal(root, 1)));
	const button = root.control('negotiation.menu');
	if (mode === 'reading') await dse.tabTo(button, TABS);
	else await dse.focusByScript(button); // a real Tab from the editor would indent the note
	await dse.press('Enter', button);
	await dse.waitForMenu('the options menu to open');

	const m = await mark();
	await dse.externalEdit(BASIC, SPEND_INTEREST);
	await waitInterest(PANES[mode], 2);
	await dse.waitFor(`document.querySelectorAll('.menu').length === 0`, 'the menu to close with its card');
	await dse.waitFor(`document.activeElement?.closest('[data-dse-control="negotiation.menu"]') !== null`, 'focus to reach the redrawn options button');
	await dse.settle();
	expect(await focused()).toEqual({ ctl: 'negotiation.menu', connected: true });
	expect(await resetNotices(m)).toBe(0);
	const kept = await blockOf(BASIC);
	expect([patienceOf(kept), interestOf(kept)]).toEqual([1, 2]);

	// Enter there opens the redrawn card's menu, and its Reset resets.
	const after = await mark();
	await resetFromKeyboard(BASIC, dse.block(NEGO, 0));
	const b = await blockOf(BASIC);
	expect([patienceOf(b), interestOf(b)]).toEqual([3, 2]);
	expect(await resetNotices(after)).toBe(1);
}

describe('negotiation: the options menu when the card is redrawn under it (GH #249)', () => {
	it('[NEGO-O20] Reading view: an outside edit closes the open menu, says nothing, keeps the edit and Patience, and leaves focus on the redrawn card\'s options button', () =>
		outsideEditUnderOpenMenu('reading'));

	it('[NEGO-O21] Live Preview: the same', () => outsideEditUnderOpenMenu('live-preview'));

	it('[NEGO-L10] Live Preview: the menu opened before a seal\'s save lands stays open over the redraw that save makes, and its Reset resets the note', async () => {
		await dse.openNote(BASIC, { mode: 'live-preview' });
		const root = dse.block(NEGO, 0);
		await dse.click(root.control('negotiation.tab.argument')); // the open tab: writes nothing, declares the block the page script below edits
		const m = await mark();
		// Both presses in one page task, so the menu is up well inside the save's 400 ms debounce.
		await dse.waitForWrite(BASIC, () =>
			dse.page(`(() => {
				const c = document.querySelector('.markdown-source-view [data-dse-element="negotiation"]');
				window.__gh249card = c;
				c.querySelector('[data-dse-control="negotiation.patience.seal"][data-value="1"]').click();
				c.querySelector('[data-dse-control="negotiation.menu"]').click();
				return true;
			})()`),
		);
		await dse.waitFor(`!window.__gh249card.isConnected`, 'the save to redraw the card');
		await dse.settle();
		expect(await menus()).toBe(1);
		expect(patienceOf(await blockOf(BASIC))).toBe(1);
		await dse.waitForWrite(BASIC, () => dse.click(dse.control('negotiation.menu.reset')));
		expect(patienceOf(await blockOf(BASIC))).toBe(3);
		expect(await resetNotices(m)).toBe(1);
	});
});

// The pinned sidebar. A change to the block refreshes its card in place (the view and its menu live on); a block that lost its anchor takes the view away.
describe('negotiation: the pinned card\'s options menu when the note changes (GH #249)', () => {
	const PINNED = 'Sidebar/negotiation-menu.md';
	const ANCHOR = 'gh249';
	const CARD = '.dse-sidebar [data-dse-element="negotiation"]';
	const closeSidebar = (): Promise<unknown> => dse.page(`(() => { app.workspace.detachLeavesOfType('dse-sidebar'); return true; })()`);
	before(() => dse.setPrefs({}, { experimental: true }));
	after(async () => {
		await closeSidebar();
		await dse.setPrefs({});
	});
	afterEach(closeSidebar);

	/** Pin a copy of basic.md (Patience 1, so a Reset shows) and open its card's options menu. */
	async function pinAndOpenMenu(): Promise<void> {
		await dse.openNote(BASIC); // resets the vault to fixture state first
		const text = (await dse.noteText(BASIC)).replace('```\n\nBELOW', `current_patience: 1\n_dse_anchor: ${ANCHOR}\n\`\`\`\n\nBELOW`);
		await dse.page(`(async () => {
			await app.vault.create(${JSON.stringify(PINNED)}, ${JSON.stringify(text)});
			document.querySelectorAll('.notice-container').forEach((n) => n.style.display = 'none');
			const leaf = app.workspace.getRightLeaf(false);
			await leaf.setViewState({ type: 'dse-sidebar', active: true });
			await app.workspace.revealLeaf(leaf);
			leaf.view.addPanel({ filePath: ${JSON.stringify(PINNED)}, alias: 'ds-negotiation', anchorId: ${JSON.stringify(ANCHOR)} });
			return true;
		})()`);
		await dse.waitFor(`!!document.querySelector('${CARD} [data-dse-control="negotiation.menu"]')`, 'the pinned negotiation to render in the sidebar');
		await dse.page(`(() => { document.querySelector('${CARD} [data-dse-control="negotiation.menu"]').click(); return true; })()`);
		await dse.waitForMenu('the pinned card\'s options menu to open');
	}

	it('[NEGO-O22] pinned sidebar, the card refreshed in place with the menu open: the menu stays, and its Reset resets the new standing', async () => {
		await pinAndOpenMenu();
		const m = await mark();
		await dse.externalEdit(PINNED, SPEND_INTEREST);
		await waitInterest(CARD, 2);
		expect(await menus()).toBe(1);
		await dse.waitForWrite(PINNED, () => dse.click(dse.control('negotiation.menu.reset')));
		const b = await blockOf(PINNED);
		expect([patienceOf(b), interestOf(b)]).toEqual([3, 2]);
		expect(await resetNotices(m)).toBe(1);
	});

	it('[NEGO-O23] pinned sidebar, the block loses its anchor with the menu open: the menu closes and no reset is announced', async () => {
		await pinAndOpenMenu();
		const m = await mark();
		await dse.externalEdit(PINNED, `c.replace('_dse_anchor: ${ANCHOR}\\n', '')`);
		await dse.waitFor(`!!document.querySelector('.dse-sidebar [data-dse-sidebar-unavailable]')`, 'the panel to say its block is gone');
		await dse.waitFor(`document.querySelectorAll('.menu').length === 0`, 'the menu to close with its card');
		await dse.settle();
		expect(await resetNotices(m)).toBe(0);
		expect(patienceOf(await blockOf(PINNED))).toBe(1);
	});
});
