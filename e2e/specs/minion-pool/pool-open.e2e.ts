// SC-435: opening and leaving the minion stamina pool modal. Reached from a minion squad's roster cell
// (double-click), the detail row's numeric control (keyboard) and its row bar (click); left by Apply, Reset,
// Cancel (the X, the backdrop) and Escape. Initiative/squad.md: five Goblins of 4 Stamina (pool 20);
// Initiative/squad-hurt.md: pool 10, Goblins #1 and #2 dead.
import { $, browser, expect } from '@wdio/globals';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { dse } from '../../driver/dse';
import { E2E } from '../../driver/env';
import { setWindowSize } from '../../driver/recorders';
import { expectPoolApply, HURT, INIT, openPoolModal, poolBoxes, SQUAD, TWO_SQUADS } from '../../driver/pool';

const title = (modal: Awaited<ReturnType<typeof dse.modal>>) => modal.control({ css: '.dse-modal__title-text' });

describe('minion pool: opening', () => {
	it('[POOL-E01] a real double-click on a roster cell opens the squad pool modal on the full pool, with focus on the damage box (SC-429)', async () => {
		// A save still waiting out its debounce (the group's turn toggle; the cell clicks write nothing, GH #200) lands with the modal open.
		await dse.openNote(SQUAD);
		const root = dse.block(INIT);
		await dse.click(root.control('init.group.turn'));
		await dse.dblclick(root.control('init.cell.stamina', { nth: 2 }));
		const modal = await dse.modal('minion-pool');
		await expect(title(modal)).toHaveText('Goblin Squad - Minion Stamina Pool', { ignoreCase: true });
		await expect(modal.control('pool.stamina.input')).toHaveValue('20');
		await expect(modal.control({ css: '.dse-sedit__max' })).toHaveText('/ 20');
		await expectPoolApply(modal, 'No Stamina Change');
		await expect(modal.control('pool.apply')).toBeDisabled();
		// SC-429 item 2: the first control is the Apply box, never "Decrease Stamina pool".
		expect(await dse.focusedControl()).toBe('pool.damage-amount');
		await dse.settle(); // the toggle's write has landed with the modal open; the modal survives it
		await expect(modal.root).toBeExisting();
		await dse.expectNoteBlock(SQUAD, INIT).toMatchObject({ enemy_groups: [{ has_taken_turn: true }] });
		await dse.expectNoWrite(SQUAD, () => dse.click(modal.control('modal.close')));
	});

	it('[POOL-E02] Space and Enter pressed right after opening change nothing (SC-429: they used to decrement the pool)', async () => {
		const { modal } = await openPoolModal(SQUAD, 'cell');
		await dse.press('Space');
		await dse.press('Enter');
		await expect(modal.control('pool.stamina.input')).toHaveValue('20');
		await expectPoolApply(modal, 'No Stamina Change');
		await dse.settle(); // write-idle before the no-write check starts
		await dse.expectNoWrite(SQUAD, () => dse.click(modal.control('modal.close')));
	});

	it('[POOL-E03] the detail row numeric control (keyboard: Tab + Enter) opens the pool modal', async () => {
		const { modal } = await openPoolModal(SQUAD, 'numeric');
		await expect(title(modal)).toHaveText('Goblin Squad - Minion Stamina Pool', { ignoreCase: true });
		await expect(modal.control('pool.stamina.input')).toHaveValue('20');
		await dse.expectNoWrite(SQUAD, () => dse.click(modal.control('modal.close')));
	});

	it('[POOL-E04] clicking the detail row bar opens the pool modal; a dead minion is not selected, so its row has no kill box', async () => {
		const { modal } = await openPoolModal(HURT, 'bar');
		await expect(modal.control('pool.stamina.input')).toHaveValue('10');
		await expect(modal.control({ css: '.dse-sedit__max' })).toHaveText('/ 20');
		expect(await poolBoxes()).toBe('---'); // #3, #4, #5 are alive; #1 and #2 have no row
		await expect(modal.control('pool.minion-count')).toHaveAttribute('max', '3'); // SC-429: living minions only
		await dse.expectNoWrite(HURT, () => dse.click(modal.control('modal.close')));
	});

	it('[POOL-E05] double-clicking a DEAD minion\'s cell opens the same squad pool modal', async () => {
		const { modal } = await openPoolModal(HURT, 'cell', 0);
		await expect(modal.control('pool.stamina.input')).toHaveValue('10');
		expect(await poolBoxes()).toBe('---');
		await dse.settle();
		await dse.expectNoWrite(HURT, () => dse.click(modal.control('modal.close')));
	});

	it('[POOL-E08] in a 420 px wide window every part of the Apply row, "Apply Damage" too, stays inside the window, with its words unbroken and no two parts overlapping (GH #239)', async () => {
		const NARROW = 420; // the outer width GH #239 was reported at (the title says it too)
		// The window's own (outer) size, as Electron's setSize takes it, read before the shrink and restored in the finally.
		const [width, height] = await dse.page<[number, number]>('[outerWidth, outerHeight]');
		let modal: Awaited<ReturnType<typeof openPoolModal>>['modal'] | undefined;
		let cleanupError: Error | undefined; // a failed close or restore, thrown after the block when the checks passed
		// the pool window, no other, found as dse.modal('minion-pool') finds it (by its Stamina field, not the Apply row a
		// failed check may be about): the measurement and the cleanup look at the same window
		const poolSelector = '.modal-container .dse-modal:has([data-dse-control="pool.stamina.input"])';
		const poolWindow = `document.querySelector('${poolSelector}')`;
		try {
			await setWindowSize(NARROW, 1100); // tall, so the pool window has room: only the width is under test (a short screen may clamp it)
			// setWindowSize waits only for a window to grow, so wait here until the shrink has landed.
			// `<=`, not `===`: NARROW is the window's outer width, and the page inside it is narrower by any frame. The
			// checks are made at this one width (a window narrower than the widest single part still overflows, see the
			// CSS rule).
			// Where the row breaks depends on the fonts: with some (as on the Linux CI) the amount phrase alone is wider than
			// the pool window here, so it breaks too. The checks are about what GH #239 is: nothing leaves the window.
			await browser.waitUntil(async () => (await dse.page<number>('innerWidth')) <= NARROW, {
				timeout: 5000, interval: 50, timeoutMsg: `the window never shrank to ${NARROW} px wide (a minimum window width above ${NARROW} px?)`,
			});
			({ modal } = await openPoolModal(SQUAD, 'cell'));
			const g = await dse.page<Record<string, number> | string>(`(() => {
				const d = ${poolWindow};
				const q = (id) => d && d.querySelector('[data-dse-control="' + id + '"]');
				const btn = q('pool.apply-damage'), damage = q('pool.damage-amount'), count = q('pool.minion-count');
				if (!d || !btn || !damage || !count) return 'missing: ' + (!d ? 'the pool window' : !btn ? 'pool.apply-damage' : !damage ? 'pool.damage-amount' : 'pool.minion-count');
				// the phrase's words: "Apply", "damage to", "minions" (the row's spans)
				const row = damage.closest('.dse-sedit__apply-row--wraps');
				if (!row) return 'the Apply row has no dse-sedit__apply-row--wraps class';
				const spans = Array.from(row.querySelectorAll(':scope > span'));
				if (spans.length !== 3) return 'expected 3 words (span children) in the Apply row, found ' + spans.length + ' (has the markup of the row changed?)';
				// one line each: a word broken inside its own span would be a word cut in two. A flex item is a block
				// with one box however its text wraps, so count the text's own lines (distinct tops of a Range's rects).
				// (tops within 1 px of a line's first top are that line: fractional layout can put a line's rects a sub-pixel apart)
				const lines = (el) => {
					const r = document.createRange();
					r.selectNodeContents(el);
					const firsts = [];
					for (const t of Array.from(r.getClientRects()).map((x) => x.top).sort((a, b) => a - b)) {
						if (firsts.length === 0 || t - firsts[firsts.length - 1] > 1) firsts.push(t);
					}
					return firsts.length;
				};
				const split = spans.find((s) => lines(s) !== 1);
				if (split) return lines(split) === 0 ? 'the word "' + split.textContent + '" has no rendered box'
					: 'the word "' + split.textContent + '" is on ' + lines(split) + ' lines, not 1';
				const parts = [['the word "Apply"', spans[0]], ['the words "damage to"', spans[1]], ['the word "minions"', spans[2]],
					['the damage amount', damage], ['the minion count', count], ['Apply Damage', btn]]
					.map(([name, el]) => [name, el.getBoundingClientRect()]);
				// no two parts on top of each other (0.5 px of slack for sub-pixel layout)
				for (let x = 0; x < parts.length; x++) {
					for (let y = x + 1; y < parts.length; y++) {
						const [an, a] = parts[x], [bn, b] = parts[y];
						const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
						if (w > 0.5 && h > 0.5) return an + ' overlaps ' + bn;
					}
				}
				// the window's outer box (.modal), which clips or scrolls what does not fit; the parts are checked against
				// where it and the inner .dse-modal box overlap, so a part cut off or scrolled out of view by either fails
				const modalEl = d.closest('.modal');
				if (!modalEl) return 'missing: the .modal around the pool window';
				const inner = d.getBoundingClientRect(), outer = modalEl.getBoundingClientRect();
				const m = { left: Math.max(inner.left, outer.left), right: Math.min(inner.right, outer.right),
					top: Math.max(inner.top, outer.top), bottom: Math.min(inner.bottom, outer.bottom) };
				return { rowLeft: Math.min(...parts.map(([, r]) => r.left)), rowRight: Math.max(...parts.map(([, r]) => r.right)),
					rowTop: Math.min(...parts.map(([, r]) => r.top)), rowBottom: Math.max(...parts.map(([, r]) => r.bottom)),
					modalLeft: m.left, modalRight: m.right, modalTop: m.top, modalBottom: m.bottom, viewportW: innerWidth };
			})()`);
			if (typeof g === 'string') throw new Error(g);
			console.log(`POOL-E08: measured at a page ${g.viewportW} px wide`); // in the CI log, should a check below fail
			// every part of the row, Apply Damage too, stays inside the window: inside both of its boxes and the page (half
			// a pixel of slack)
			expect(g.rowRight).toBeLessThanOrEqual(Math.min(g.modalRight, g.viewportW) + 0.5);
			expect(g.rowLeft).toBeGreaterThanOrEqual(Math.max(g.modalLeft, 0) - 0.5);
			// and below the phrase, where a wrapped Apply Damage goes, it is still inside the window (not bound by the page
			// height: a screen shorter than the window would fail that for a reason that is not GH #239)
			expect(g.rowBottom).toBeLessThanOrEqual(g.modalBottom + 0.5);
			expect(g.rowTop).toBeGreaterThanOrEqual(g.modalTop - 0.5);
			await dse.settle(); // write-idle before the no-write check starts (as in E02, E05)
			const opened = modal; // a const, so the closure below keeps the narrowed (assigned) type
			await dse.expectNoWrite(SQUAD, () => dse.click(opened.control('modal.close')));
			await expect(opened.root).not.toBeExisting(); // on this path it is gone before the finally probes, so the probe finds no window
		} catch (error) {
			// The driver's failure bundle is written after the cleanup below has closed the window and restored its size, so
			// keep a picture of the pool window as it failed (best effort, never hiding the failure).
			const dir = path.join(E2E.runDir, 'POOL-E08');
			const shoot = async (name: string, take: (file: string) => Promise<unknown>) => {
				try {
					fs.mkdirSync(dir, { recursive: true });
					await take(path.join(dir, name));
				} catch (shotError) {
					console.log(`POOL-E08: ${name} could not be taken: ${String(shotError)}`);
				}
			};
			// the pool window first, the more useful picture; each one on its own, so one failing does not skip the other
			await shoot('pool-window-at-failure.png', async (file) => {
				const pool = $(poolSelector);
				if (await pool.isExisting()) await pool.saveScreenshot(file);
			});
			await shoot('at-failure.png', (file) => browser.saveScreenshot(file));
			throw error;
		} finally {
			try {
				// A failed check leaves the pool window open: close it (best effort, never hiding the failure) so the next test starts clean.
				const poolOpen = `!!${poolWindow}`;
				if (await dse.page<boolean>(poolOpen)) {
					let closing = true; // false when nothing was clicked, so there is no close to wait for
					if (modal) {
						await dse.click(modal.control('modal.close'));
					} else {
						// The open failed after the window appeared, so there is no handle: click the window's X, found in the page.
						const clicked = await dse.page<boolean>(`(() => { const x = ${poolWindow}?.closest('.modal')?.querySelector('.modal-close-button'); x?.click(); return !!x; })()`);
						// logged as well as kept: on this path the open already failed, and that error is the one the test reports
						if (!clicked) {
							cleanupError ??= new Error('POOL-E08: the open pool window has no X to click');
							console.log(cleanupError.message);
						}
						closing = clicked;
					}
					if (closing) {
						await browser.waitUntil(async () => !(await dse.page<boolean>(poolOpen)), { timeout: 3000, interval: 50, timeoutMsg: 'the pool window did not close' });
					}
				}
			} catch (error) {
				cleanupError ??= error instanceof Error ? error : new Error(String(error));
				console.log(`POOL-E08: closing the pool window failed: ${String(error)}`); // the restore below still runs
			} finally {
				try {
					const restore = async () => {
						await setWindowSize(width, height);
						// both sides within 2 px (a window manager may round or clamp): the height may be a shrink from 1100,
						// which setWindowSize does not wait for
						await browser.waitUntil(async () => {
							const [w, h] = await dse.page<[number, number]>('[outerWidth, outerHeight]');
							return Math.abs(w - width) <= 2 && Math.abs(h - height) <= 2;
						}, { timeout: 5000, interval: 50, timeoutMsg: `the window did not return to ${width} x ${height}` });
					};
					// a second try before giving up: a window left at 420 px would carry into every later spec
					await restore().catch(async (error: unknown) => {
						console.log(`POOL-E08: restoring the window failed once, trying again: ${String(error)}`);
						await browser.pause(200); // let the window manager settle first
						await restore();
					});
				} catch (error) {
					// logged here, so a failed check above stays the error the run reports; thrown below when the
					// checks passed, so this test fails instead of passing over a window left open or at 420 px
					cleanupError ??= error instanceof Error ? error : new Error(String(error));
					console.log(`POOL-E08: restoring the ${width} x ${height} window failed: ${String(error)}`);
				}
			}
		}
		if (cleanupError) throw cleanupError;
	});
});

// SC-569: a group holding several squads names the squad in each pool modal's title; a group with one keeps the plain title.
// Initiative/two-squads.md: "Wolves" (Wolf, Dire Wolf) and "River" (two squads of Flow of the River), two cells per squad.
describe('minion pool: titles in a group of several squads', () => {
	/** Open the pool modal from roster cell `nth` of the two-squads note and return its title; the modal is closed again. */
	async function titleOfSquadAt(nth: number): Promise<string> {
		const { modal } = await openPoolModal(TWO_SQUADS, 'cell', nth);
		const text = (await title(modal).getProperty('textContent')) as string; // the real text; the Steel theme upper-cases it on screen
		await dse.settle(); // write-idle with the modal open
		await dse.click(modal.control('modal.close'));
		await expect(modal.root).not.toBeExisting();
		return text;
	}

	it('[POOL-E06] two differently named squads in one group: each pool modal is titled with its creature, and the two titles differ', async () => {
		const first = await titleOfSquadAt(0);
		const second = await titleOfSquadAt(2);
		expect(first).toBe('Wolves - Wolf - Minion Stamina Pool');
		expect(second).toBe('Wolves - Dire Wolf - Minion Stamina Pool');
		expect(first).not.toBe(second);
	});

	it('[POOL-E07] two squads of the same creature in one group: the titles number them "(squad 1)" and "(squad 2)", top to bottom', async () => {
		const first = await titleOfSquadAt(4);
		const second = await titleOfSquadAt(6);
		expect(first).toBe('River - Flow of the River (squad 1) - Minion Stamina Pool');
		expect(second).toBe('River - Flow of the River (squad 2) - Minion Stamina Pool');
		expect(first).not.toBe(second);
	});
});

describe('minion pool: leaving without a write', () => {
	/** Stage damage and a kill tick, so there is something to throw away. */
	async function stage(modal: Awaited<ReturnType<typeof dse.modal>>): Promise<void> {
		await dse.type(modal.control('pool.stamina.input'), '12', { replace: true });
		await dse.press('Enter', modal.control('pool.stamina.input'));
		await dse.click(modal.control('pool.kill', { nth: 0 }));
		await expectPoolApply(modal, 'Deal 8 damage, kill 2 minion(s)');
	}

	it('[POOL-F04] the X and a click on the backdrop each discard the staged edit: no write, the modal closes', async () => {
		const first = await openPoolModal(SQUAD, 'bar');
		// Staging AND cancelling sit inside the no-write window: a tick or a typed value that saved early would show here.
		await dse.expectNoWrite(SQUAD, async () => {
			await stage(first.modal);
			await dse.click(first.modal.control('modal.close'));
		});
		await expect(first.modal.root).not.toBeExisting();
		const again = await openPoolModal(SQUAD, 'bar');
		await dse.expectNoWrite(SQUAD, async () => {
			await stage(again.modal);
			await dse.click(again.modal.control('modal.backdrop'), { inset: 5 });
		});
		await expect(again.modal.root).not.toBeExisting();
		expect(await dse.noteText(SQUAD)).toContain('amount: 5'); // the note still holds the fixture's squad, nothing staged landed
		await dse.expectNoteBlock(SQUAD, INIT).toMatchObject({ enemy_groups: [{ name: 'Goblin Squad' }] });
	});

	it('[POOL-F05] Escape closes the modal from the Apply box and writes nothing', async () => {
		const { modal } = await openPoolModal(SQUAD, 'bar');
		await dse.expectNoWrite(SQUAD, async () => {
			await stage(modal);
			await dse.type(modal.control('pool.damage-amount'), '0', { replace: true }); // focus moves to a field that holds no draft
			await dse.press('Escape', dse.aimedAt('modal.close'));
		});
		await expect(modal.root).not.toBeExisting();
	});
});
