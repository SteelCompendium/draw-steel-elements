// SC-663: a montage pinned to the sidebar is drawn in the narrow ("one band per hero") layout, which hid the whole board corner, so the corner's
// "Add a hero" button was 0 px wide: Tab skipped it and it could not take focus even from a script (only a scripted click reached it). The corner
// stays as a header strip now. Needs the experimental switch (pinning to the sidebar does not exist without it, SC-406).
//   Sidebar/three-counters.md  is opened in the main pane so the pinned copy is the ONLY montage on screen;
//   Montage/fresh.md (Kira and Bram, round 1 of 3) is read, and the copy is pinned by script (no write to the shipped note).
import { expect } from '@wdio/globals';
import { dse } from '../../driver/dse';
import { FRESH } from '../../driver/montage';

const HOST = 'Sidebar/three-counters.md';
const PINNED = 'Sidebar/montage-pinned.md';
const ANCHOR = 'mtsb01';
const ADD = '.dse-sidebar [data-dse-control="montage.board.add-hero"]';

const closeSidebar = (): Promise<unknown> => dse.page(`(() => { app.workspace.detachLeavesOfType('dse-sidebar'); return true; })()`);

/** Pin a runtime copy of the fresh montage to the sidebar (by script) and wait for it to draw. */
async function pinMontage(): Promise<void> {
	await dse.openNote(HOST); // resets the vault to fixture state first, and puts no montage in the main pane
	const text = (await dse.noteText(FRESH)).replace('current_round: 1\n', `current_round: 1\n_dse_anchor: ${ANCHOR}\n`);
	await dse.page(`(async () => {
		await app.vault.create(${JSON.stringify(PINNED)}, ${JSON.stringify(text)});
		document.querySelectorAll('.notice-container').forEach((n) => n.style.display = 'none'); // Obsidian's "Update Available" Notice sits over the panel
		const leaf = app.workspace.getRightLeaf(false);
		await leaf.setViewState({ type: 'dse-sidebar', active: true });
		await app.workspace.revealLeaf(leaf);
		leaf.view.addPanel({ filePath: ${JSON.stringify(PINNED)}, alias: 'ds-montage', anchorId: ${JSON.stringify(ANCHOR)} });
		return true;
	})()`);
	await dse.waitFor(`!!document.querySelector('${ADD}')`, 'the pinned montage to render in the sidebar');
}

describe('montage: the board corner "Add a hero" in the pinned sidebar', () => {
	before(() => dse.setPrefs({}, { experimental: true }));
	after(async () => {
		await closeSidebar();
		await dse.setPrefs({});
	});

	it('[MONT-B15] the corner button is drawn, Tab reaches it, and Enter opens Add a hero', async () => {
		await pinMontage();
		const add = dse.control('montage.board.add-hero');
		expect(await dse.page<number>(`document.querySelector('${ADD}').getBoundingClientRect().width`)).toBeGreaterThan(0);
		// A keyboard user starts inside the sidebar (the panel's note link) and Tabs on until the corner button holds focus.
		await dse.page(`(() => { document.querySelector('.dse-sidebar__panel-note').focus(); return true; })()`);
		await dse.tabTo(add, 12);
		expect(await dse.page<boolean>(`document.activeElement === document.querySelector('${ADD}')`)).toBe(true);
		await dse.press('Enter', add);
		const modal = await dse.modal('montage-add-hero');
		await expect(modal.control({ css: '.dse-modal__title-text' })).toHaveElementProperty('textContent', 'Add a hero');
		await dse.click(modal.control('modal.close'));
		await expect(modal.root).not.toBeExisting();
	});
});
