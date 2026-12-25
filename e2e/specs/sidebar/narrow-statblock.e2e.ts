// GH #356: a statblock pinned to the sidebar at its normal width was cut off at the right edge (the fifth stat, Free
// Strike, mostly outside the card; Presence cut at the end of the characteristics row). The two rows now fold.
//   Sidebar/narrow-statblock.md   one ds-statblock block, fixed `_dse_anchor`, pinned by script (no note write); links the next note
//   Sidebar/narrow-companion.md   a companion's statblock ("= yours", "1 + M"), shown in a hover preview of the default size
import { expect } from '@wdio/globals';
import { dse } from '../../driver/dse';

const NOTE = 'Sidebar/narrow-statblock.md';
const CARD = `document.querySelector('.dse-sidebar .dse-sidebar__panel-body > [data-dse-element] .dse-sb')`;
const PREVIEW_CARD = `document.querySelector('.hover-popover [data-dse-element="statblock"] .dse-sb')`;

const closeSidebar = (): Promise<unknown> => dse.page(`(() => { app.workspace.detachLeavesOfType('dse-sidebar'); return true; })()`);

/** Pin the statblock by script and give the right sidebar `width` px. */
async function pinAt(width: number): Promise<void> {
	await dse.openNote(NOTE);
	await closeSidebar();
	await dse.page(`(async () => {
		const leaf = app.workspace.getRightLeaf(false);
		await leaf.setViewState({ type: 'dse-sidebar', active: true });
		await app.workspace.revealLeaf(leaf);
		app.workspace.rightSplit.setSize(${width});
		leaf.view.addPanel({ filePath: ${JSON.stringify(NOTE)}, alias: 'ds-statblock', anchorId: 'snw356' });
		return true;
	})()`);
	await dse.waitFor(
		`(${CARD})?.querySelectorAll('.dse-sb__item, .dse-sb__char').length === 10 && Math.abs(app.workspace.rightSplit.containerEl.getBoundingClientRect().width - ${width}) < 2`,
		`the pinned statblock at a ${width}px sidebar`,
	);
}

interface Layout {
	card: number;
	/** `<text>: <px>` for every cell (or its text) that leaves its row's box, or text that leaves its cell. */
	cut: string[];
	/** Cells per line, top to bottom, for each row. */
	lines: Record<string, number[]>;
}

const layout = (cardJs: string, rows: Record<string, string>): Promise<Layout> =>
	dse.page<Layout>(`(() => {
		const card = ${cardJs};
		const out = { card: Math.round(card.getBoundingClientRect().width), cut: [], lines: {} };
		for (const [rowSelector, cellSelector] of Object.entries(${JSON.stringify(rows)})) {
			const row = card.querySelector(rowSelector);
			const r = row.getBoundingClientRect();
			const lines = [];
			for (const cell of row.querySelectorAll(cellSelector)) {
				const c = cell.getBoundingClientRect();
				const middle = (c.top + c.bottom) / 2;
				let line = lines.find((l) => middle > l.top && middle < l.bottom);
				if (!line) lines.push((line = { top: c.top, bottom: c.bottom, cells: 0 }));
				line.cells++;
				let past = Math.max(r.left - c.left, c.right - r.right);
				const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
				for (let node = texts.nextNode(); node; node = texts.nextNode()) {
					if (!node.textContent.trim()) continue;
					const range = document.createRange();
					range.selectNodeContents(node);
					for (const t of range.getClientRects()) past = Math.max(past, r.left - t.left, t.right - r.right, c.left - t.left, t.right - c.right);
				}
				if (past > 0.5) out.cut.push(cell.textContent + ': ' + Math.round(past) + 'px');
			}
			out.lines[rowSelector] = lines.map((l) => l.cells);
		}
		return out;
	})()`);

const ROWS = { '.dse-sb__items': '.dse-sb__item', '.dse-sb__chars': '.dse-sb__char' };

describe('sidebar: a pinned statblock is readable at sidebar width (GH #356)', () => {
	let normalWidth = 300;
	before(async () => {
		await dse.setPrefs({}, { experimental: true });
		normalWidth = await dse.page<number>(`app.workspace.rightSplit.size || 300`);
	});
	after(async () => {
		await dse.page(`(() => { app.workspace.rightSplit.setSize(${normalWidth}); return true; })()`);
		await closeSidebar();
		await dse.setPrefs({});
	});

	it('[SBR-N01] all five stats and all five characteristics lie inside their row at a narrow sidebar, three to a line then two', async () => {
		await pinAt(300);
		const seen = await layout(CARD, ROWS);
		expect(seen.card).toBeLessThanOrEqual(300);
		expect(seen.cut).toEqual([]);
		expect(seen.lines).toEqual({ '.dse-sb__items': [3, 2], '.dse-sb__chars': [3, 2] });
	});

	it('[SBR-N02] in a wide sidebar both rows stay on one line', async () => {
		await pinAt(520);
		const seen = await layout(CARD, ROWS);
		expect(seen.card).toBeGreaterThanOrEqual(440);
		expect(seen.cut).toEqual([]);
		expect(seen.lines).toEqual({ '.dse-sb__items': [5], '.dse-sb__chars': [5] });
	});

	it('[SBR-N03] with "Secondary stats: Ledger" the Immunity / Weakness / Movement cells are not cut off either', async () => {
		await dse.setPrefs({ sbStats: 'ledger' }, { experimental: true });
		await pinAt(300);
		const seen = await layout(CARD, { '.dse-sb__grid': '.dse-sb__kv' });
		expect(seen.lines['.dse-sb__grid']).not.toEqual([]);
		expect(seen.cut).toEqual([]);
	});

	// Five cells of a companion's text stats need more than five numbers do: no card may leave the fifth alone on a line.
	it('[SBR-N04] a companion ("= yours", "1 + M") in a hover preview of the default size folds three and two, never four and one', async () => {
		await dse.setPrefs({});
		await dse.openNote(NOTE);
		await dse.page(`(() => {
			const view = app.workspace.getMostRecentLeaf().view;
			const link = view.containerEl.querySelector('.markdown-reading-view a.internal-link');
			app.workspace.trigger('hover-link', { event: new MouseEvent('mouseover', { clientX: 400, clientY: 300 }), source: 'preview', hoverParent: view, targetEl: link, linktext: 'narrow-companion', sourcePath: ${JSON.stringify(NOTE)} });
			return true;
		})()`);
		await dse.waitFor(`(${PREVIEW_CARD})?.querySelectorAll('.dse-sb__item, .dse-sb__char').length === 10 && (${PREVIEW_CARD}).getBoundingClientRect().width > 0`, 'the companion in the hover preview');
		const seen = await layout(PREVIEW_CARD, ROWS);
		await dse.page(`(() => { app.workspace.getMostRecentLeaf().view.hoverPopover?.hide(); return true; })()`);
		// The band this guards: a default-size preview draws the card about 374px wide.
		expect(seen.card).toBeGreaterThanOrEqual(370);
		expect(seen.card).toBeLessThanOrEqual(386);
		expect(seen.cut).toEqual([]);
		expect(seen.lines).toEqual({ '.dse-sb__items': [3, 2], '.dse-sb__chars': [5] });
	});
});
