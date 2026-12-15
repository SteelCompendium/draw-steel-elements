// GH #78: the statblock link, in a real Obsidian with real pointer and key input. Initiative/statblock-links.md: Alice Alpha (no statblock),
// a hero Wolf, two Bandits and a squad of three Rats, each named by a vault path to a note in Initiative/statblocks/. A link opens its note
// in a NEW tab, so the tracker's tab stays open, and writes nothing; the Stamina windows' "Open statblock" also closes the window. The
// modifier chords (split, window), a middle click, an SCC code, a read-only host, a refused creature and a deleted note are pinned in jsdom
// (test/dom/elements/initiative-statblock-link.test.ts).
import { browser, expect } from '@wdio/globals';
import { dse } from '../../driver/dse';

const NOTE = 'Initiative/statblock-links.md';
const INIT = 'ds-initiative';

type Scope = ReturnType<typeof dse.block>;

async function openTracker(): Promise<Scope> {
	await dse.openNote(NOTE);
	return dse.block(INIT);
}

/** Wait until the active tab shows `rel` (opening is async), in a tab of its own: the tracker's note is still open in another tab. */
async function expectOpenedInNewTab(rel: string): Promise<void> {
	await browser.waitUntil(async () => (await browser.execute('return app.workspace.getActiveFile()?.path ?? null;')) === rel, {
		timeout: 8000,
		interval: 40,
		timeoutMsg: `${rel} did not open`,
	});
	const open: string[] = await browser.execute(
		"return app.workspace.getLeavesOfType('markdown').map((leaf) => leaf.view.file?.path ?? '');",
	);
	expect(open).toContain(NOTE);
	expect(open).toContain(rel);
}

/** How many statblock links the open tracker shows. */
const links = (): Promise<number> =>
	browser.execute("return document.querySelectorAll('.markdown-reading-view [data-dse-control=\"init.statblock\"]').length;");

describe('initiative: statblock link (GH #78)', () => {
	it('[INIT-SB01] Wolf and the open Bandit and Rat have a link, Alice has none; a click opens the Wolf note in a new tab (the tracker stays open) and writes nothing', async () => {
		const root = await openTracker();
		expect(await links()).toBe(3);
		await expect(root.control('init.statblock', { nth: 0 })).toHaveAttribute('aria-label', 'Open statblock: Wolf');
		await expect(root.control('init.statblock', { nth: 1 })).toHaveAttribute('aria-label', 'Open statblock: Bandit');
		await expect(root.control('init.statblock', { nth: 2 })).toHaveAttribute('aria-label', 'Open statblock: Rat');
		await dse.expectNoWrite(NOTE, () => dse.click(root.control('init.statblock', { nth: 0 })));
		await expectOpenedInNewTab('Initiative/statblocks/Wolf.md');
	});

	it('[INIT-SB02] Enter on the Bandit link opens the Bandit note in a new tab', async () => {
		const root = await openTracker();
		const link = root.control('init.statblock', { nth: 1 });
		await dse.focusByScript(link);
		await dse.expectNoWrite(NOTE, () => dse.press('Enter', link));
		await expectOpenedInNewTab('Initiative/statblocks/Bandit.md');
	});

	it('[INIT-SB03] a Bandit\'s Stamina window (double-click its cell): Open statblock closes the window, writes nothing and opens the note', async () => {
		const root = await openTracker();
		await dse.dblclick(root.control('init.cell.stamina', { nth: 1 }));
		const modal = await dse.modal('stamina-edit');
		await dse.settle(); // the double-click's selection write lands first (INIT-STAM-E20)
		await expect(modal.control('sedit.statblock')).toHaveAttribute('aria-label', 'Open statblock: Bandit');
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('sedit.statblock')));
		await expect(modal.root).not.toBeExisting();
		await expectOpenedInNewTab('Initiative/statblocks/Bandit.md');
	});

	it('[INIT-SB04] the Rat squad\'s pool window (double-click a cell): Open statblock closes the window, writes nothing and opens the note', async () => {
		const root = await openTracker();
		await dse.dblclick(root.control('init.cell.stamina', { nth: 2 }));
		const modal = await dse.modal('minion-pool');
		await dse.settle(); // the double-click's selection write lands first
		await expect(modal.control('pool.statblock')).toHaveAttribute('aria-label', 'Open statblock: Rat');
		await dse.expectNoWrite(NOTE, () => dse.click(modal.control('pool.statblock')));
		await expect(modal.root).not.toBeExisting();
		await expectOpenedInNewTab('Initiative/statblocks/Rat.md');
	});
});
