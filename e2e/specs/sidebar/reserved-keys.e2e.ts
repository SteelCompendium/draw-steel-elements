// GH #251: an outside edit to a pinned block's `prefs:` map or its collapse keys updates the open sidebar card, the same way the card in the
// note is redrawn after that edit. The pinned card is refreshed in place (no remount), so the keys have to be re-applied to it.
//   Sidebar/reserved-statblock.md   one ds-statblock block, fixed `_dse_anchor`, pinned by script (no note write)
//   Sidebar/reserved-counter.md     one ds-counter block, fixed `_dse_anchor`, pinned by script (no note write)
//   Sidebar/pending-montage.md      one ds-montage block (SIDE-OE17): the montage keeps its own window open over a refresh and does not
//                                   rebuild the card for it, so a changed collapse key has to reach the chrome another way
import { browser, expect } from '@wdio/globals';
import { dse } from '../../driver/dse';

const SIDEBAR = '.dse-sidebar';
const STATBLOCK = 'Sidebar/reserved-statblock.md';
const COUNTER = 'Sidebar/reserved-counter.md';
const MONTAGE = 'Sidebar/pending-montage.md';
const NOTICE = 'The note changed outside, so this window closed without saving';

const closeSidebar = (): Promise<unknown> => dse.page(`(() => { app.workspace.detachLeavesOfType('dse-sidebar'); return true; })()`);

/** Pin the block of `note` to the sidebar by script and wait until it is drawn. */
async function pin(note: string, alias: string, anchorId: string): Promise<void> {
	await dse.openNote(note);
	await dse.externalEdit(note, 'c'); // the test writes this note from the page itself, so the driver's fence checks stand aside
	await closeSidebar();
	await dse.page(`(async () => {
		const leaf = app.workspace.getRightLeaf(false);
		await leaf.setViewState({ type: 'dse-sidebar', active: true });
		await app.workspace.revealLeaf(leaf);
		leaf.view.addPanel({ filePath: ${JSON.stringify(note)}, alias: ${JSON.stringify(alias)}, anchorId: ${JSON.stringify(anchorId)} });
		return true;
	})()`);
	await dse.waitFor(`document.querySelector('${SIDEBAR} .dse-sidebar__panel-body > [data-dse-element] .dse-chrome') !== null`, `the pinned ${alias} to render in the sidebar`);
	await dse.page(`(() => { window.__gh251root = document.querySelector('${SIDEBAR} .dse-sidebar__panel-body > [data-dse-element]'); return true; })()`);
}

/** The `data-dse-*` attributes of the pinned card and of the card in the note (drawn, not one of Obsidian's hidden copies). */
const PINNED = `document.querySelector('${SIDEBAR} .dse-sidebar__panel-body > [data-dse-element]')`;
const IN_NOTE = `Array.from(document.querySelectorAll('.markdown-reading-view [data-dse-element]')).find((e) => e.isConnected && e.offsetParent !== null && !e.parentElement.closest('[data-dse-element]'))`;
const attrs = (card: string): Promise<Record<string, string>> =>
	dse.page(`Object.fromEntries(Array.from((${card}).attributes).filter((a) => a.name.startsWith('data-dse-')).map((a) => [a.name, a.value]))`);
const attr = (name: string): Promise<string | null> => dse.page(`(${PINNED}).getAttribute(${JSON.stringify(name)})`);
const waitForAttr = (card: string, name: string, value: string | null, what: string): Promise<unknown> =>
	dse.waitFor(`(${card})?.getAttribute(${JSON.stringify(name)}) === ${JSON.stringify(value)}`, what);
/** Still the node the panel was first drawn on, with one panel and one summary bar. */
const sameCard = (): Promise<{ same: boolean; chrome: number; summary: number }> =>
	dse.page(`(() => { const r = ${PINNED}; return { same: r === window.__gh251root, chrome: r.querySelectorAll('.dse-chrome').length, summary: r.querySelectorAll('.dse-chrome-summary').length }; })()`);
const press = (which: 'collapse' | 'expand'): Promise<unknown> =>
	dse.page(`(() => { document.querySelector('${SIDEBAR} [data-dse-control="chrome.${which}"]').click(); return true; })()`);

/** Add `lines` above the block's first key, `first`. */
const add = (note: string, first: string, ...lines: string[]): Promise<void> =>
	dse.externalEdit(note, `c.replace(${JSON.stringify(`${first}\n`)}, ${JSON.stringify(`${lines.join('\n')}\n${first}\n`)})`);
const drop = (note: string, ...lines: string[]): Promise<void> => dse.externalEdit(note, `c.replace(${JSON.stringify(`${lines.join('\n')}\n`)}, '')`);

describe('sidebar: an outside edit of prefs: and the collapse keys updates the open card (GH #251)', () => {
	before(() => dse.setPrefs({}, { experimental: true }));
	after(async () => {
		await closeSidebar();
		await dse.setPrefs({});
	});

	it('[SIDE-OE13] a `prefs:` map added, changed and removed from outside shows on the pinned statblock, on the same card', async () => {
		await pin(STATBLOCK, 'ds-statblock', 'srs01');
		expect(await attr('data-dse-density')).toBe('comfortable');

		await add(STATBLOCK, 'type: statblock', 'prefs:', '  sbDensity: compact', '  sbStats: ledger');
		await waitForAttr(PINNED, 'data-dse-density', 'compact', 'the added override on the pinned card');
		expect(await attr('data-dse-sb-stats')).toBe('ledger');

		await dse.externalEdit(STATBLOCK, `c.replace('sbStats: ledger', 'sbStats: gridc')`);
		await waitForAttr(PINNED, 'data-dse-sb-stats', 'gridc', 'the changed override');

		await drop(STATBLOCK, 'prefs:', '  sbDensity: compact', '  sbStats: gridc');
		await waitForAttr(PINNED, 'data-dse-density', 'comfortable', 'the removed override to go back to the global value');
		expect(await attr('data-dse-sb-stats')).toBe('grid');
		expect(await sameCard()).toEqual({ same: true, chrome: 1, summary: 1 });
	});

	it('[SIDE-OE14] `collapsed: true` added from outside folds the pinned card, removing it unfolds it', async () => {
		await pin(COUNTER, 'ds-counter', 'srk01');
		await add(COUNTER, 'name: Health', 'collapsed: true');
		await waitForAttr(PINNED, 'data-dse-collapsed', 'on', 'the pinned card to fold');
		expect(await sameCard()).toEqual({ same: true, chrome: 1, summary: 1 });
		await drop(COUNTER, 'collapsed: true');
		await waitForAttr(PINNED, 'data-dse-collapsed', null, 'the pinned card to unfold');
		expect(await sameCard()).toEqual({ same: true, chrome: 1, summary: 1 });
	});

	it('[SIDE-OE15] a card the reader collapsed and expanded by hand stays expanded when `collapsed: true` is added from outside; an edit elsewhere keeps a hand fold', async () => {
		await pin(COUNTER, 'ds-counter', 'srk01');
		await press('collapse');
		await press('expand');
		await add(COUNTER, 'name: Health', 'collapsed: true', 'prefs:', '  sbDensity: compact');
		await waitForAttr(PINNED, 'data-dse-density', 'compact', 'the refresh');
		expect(await attr('data-dse-collapsed')).toBe(null);

		await press('collapse');
		await dse.externalEdit(COUNTER, `c.replace('current_value: 1', 'current_value: 2')`);
		await dse.waitFor(`(${PINNED}).querySelector('[data-dse-control="counter.input"]').value === '2'`, 'the outside value on the pinned card');
		expect(await attr('data-dse-collapsed')).toBe('on');
		expect(await sameCard()).toEqual({ same: true, chrome: 1, summary: 1 });
	});

	it('[SIDE-OE16] after the same outside edit, the pinned card has the same data-dse-* attributes and fold state as the card in the note', async () => {
		await pin(STATBLOCK, 'ds-statblock', 'srs01');
		await add(STATBLOCK, 'type: statblock', 'prefs:', '  sbDensity: compact', '  sbStats: ledger', '  kwUsage: grid', 'collapsed: true');
		await waitForAttr(PINNED, 'data-dse-collapsed', 'on', 'the pinned card to fold');
		await waitForAttr(IN_NOTE, 'data-dse-collapsed', 'on', 'the card in the note to fold');
		const pinned = await attrs(PINNED);
		expect(pinned).toEqual(await attrs(IN_NOTE));
		expect(pinned).toMatchObject({ 'data-dse-density': 'compact', 'data-dse-sb-stats': 'ledger', 'data-dse-kwusage': 'grid', 'data-dse-collapsed': 'on' });

		await drop(STATBLOCK, 'prefs:', '  sbDensity: compact', '  sbStats: ledger', '  kwUsage: grid', 'collapsed: true');
		await waitForAttr(PINNED, 'data-dse-collapsed', null, 'the pinned card to unfold');
		await waitForAttr(IN_NOTE, 'data-dse-collapsed', null, 'the card in the note to unfold');
		expect(await attrs(PINNED)).toEqual(await attrs(IN_NOTE));
	});

	it('[SIDE-OE17] a pinned montage with its Log window open when `collapsed: true` arrives folds at once; the window stays open and its Log still reaches the note', async () => {
		await pin(MONTAGE, 'ds-montage', 'spm01');
		await dse.page(`(() => { document.querySelector('${SIDEBAR} [data-dse-control="montage.bar.log"]').click(); return true; })()`);
		await dse.modal('montage-log');

		await add(MONTAGE, 'title: Cross the Gap', 'collapsed: true');
		await waitForAttr(PINNED, 'data-dse-collapsed', 'on', 'the pinned montage to fold while its window is open');
		expect(await sameCard()).toEqual({ same: true, chrome: 1, summary: 1 });
		expect(await dse.page<number>(`document.querySelectorAll('.modal-container').length`)).toBe(1);
		expect(await dse.page<number>(`Array.from(document.querySelectorAll('.notice')).filter((n) => n.textContent === ${JSON.stringify(NOTICE)}).length`)).toBe(0);

		await dse.page(`(() => { document.querySelector('.modal-container [data-dse-control="montage.log.submit"]').click(); return true; })()`);
		await dse.waitFor(`document.querySelectorAll('.modal-container').length === 0`, 'the window to close on submit');
		await browser.pause(1500); // a pinned card's write is not in the registry `settle` watches; it waits out its 400 ms debounce
		const text = await dse.noteText(MONTAGE);
		expect(text).toMatch(/entries:\n\s+- hero: Kira/);
		expect(text.match(/^collapsed: true$/gm)).toHaveLength(1);
		expect(await attr('data-dse-collapsed')).toBe('on');
	});
});
