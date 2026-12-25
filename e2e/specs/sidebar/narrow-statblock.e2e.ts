// GH #356: a statblock pinned to the sidebar at its normal width was cut off at the right edge (the fifth stat, Free
// Strike, mostly outside the card; Presence cut at the end of the characteristics row). The two rows now fold.
//   Sidebar/narrow-statblock.md   one ds-statblock block, fixed `_dse_anchor`, pinned by script (no note write)
import { expect } from '@wdio/globals';
import { dse } from '../../driver/dse';

const NOTE = 'Sidebar/narrow-statblock.md';
const CARD = `document.querySelector('.dse-sidebar .dse-sidebar__panel-body > [data-dse-element] .dse-sb')`;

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
	/** `<label>: <px>` for every cell (or its text) that leaves the card's content box, or text that leaves its cell. */
	cut: string[];
	cells: number;
	/** How many lines each row takes. */
	lines: Record<string, number>;
}

const layout = (selectors: string[]): Promise<Layout> =>
	dse.page<Layout>(`(() => {
		const card = ${CARD};
		const box = card.getBoundingClientRect();
		const style = getComputedStyle(card);
		const left = box.left + parseFloat(style.paddingLeft);
		const right = box.right - parseFloat(style.paddingRight);
		const out = { card: Math.round(box.width), cut: [], cells: 0, lines: {} };
		for (const selector of ${JSON.stringify(selectors)}) {
			const middles = new Set();
			for (const cell of card.querySelectorAll(selector)) {
				out.cells++;
				const c = cell.getBoundingClientRect();
				middles.add(Math.round((c.top + c.bottom) / 2));
				let past = Math.max(left - c.left, c.right - right);
				const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
				for (let node = texts.nextNode(); node; node = texts.nextNode()) {
					if (!node.textContent.trim()) continue;
					const range = document.createRange();
					range.selectNodeContents(node);
					for (const t of range.getClientRects()) past = Math.max(past, left - t.left, t.right - right, c.left - t.left, t.right - c.right);
				}
				if (past > 0.5) out.cut.push(cell.textContent + ': ' + Math.round(past) + 'px');
			}
			out.lines[selector] = middles.size;
		}
		return out;
	})()`);

const ROWS = ['.dse-sb__item', '.dse-sb__char'];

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

	it('[SBR-N01] all five stats and all five characteristics lie inside the card at a narrow sidebar, three to a line then two', async () => {
		await pinAt(300);
		const seen = await layout(ROWS);
		expect(seen.card).toBeLessThanOrEqual(300);
		expect(seen.cells).toBe(10);
		expect(seen.cut).toEqual([]);
		expect(seen.lines).toEqual({ '.dse-sb__item': 2, '.dse-sb__char': 2 });
	});

	it('[SBR-N02] in a wide sidebar both rows stay on one line', async () => {
		await pinAt(520);
		const seen = await layout(ROWS);
		expect(seen.card).toBeGreaterThanOrEqual(440);
		expect(seen.cut).toEqual([]);
		expect(seen.lines).toEqual({ '.dse-sb__item': 1, '.dse-sb__char': 1 });
	});

	it('[SBR-N03] with "Secondary stats: Ledger" the Immunity / Weakness / Movement cells are not cut off either', async () => {
		await dse.setPrefs({ sbStats: 'ledger' }, { experimental: true });
		await pinAt(300);
		const seen = await layout(['.dse-sb__kv']);
		expect(seen.cells).toBeGreaterThanOrEqual(3);
		expect(seen.cut).toEqual([]);
	});
});
