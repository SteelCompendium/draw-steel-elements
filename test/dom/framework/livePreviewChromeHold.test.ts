// GitHub #334 — in Live Preview a card's OWN save redraws its CodeMirror widget with a NEW root, which is not `:hover`, so the menu
// panel vanished from under a pointer resting on it. livePreviewChromeHold.ts captures "the pointer was on this card" while the old root
// is still in place (ViewRegistry.beforeRelease, or the editor update for an identical twin), armed by the own-write ticket, keyed by the
// written block and scoped to the pane; the pipeline's `takeChromeHold` puts #332's hold on the next root of that block before mount.
// jsdom has no pointer: `matches` and the `(hover: hover)` media query say what the browser would. The real redraw is lifecycle G-S83.
import { describe, test, expect, beforeEach, afterEach, jest } from '@jest/globals';
import {
	carryOwnSaveChromeHold,
	onEditorUpdateChromeHold,
	takeChromeHold,
	clearCarriedChromeHolds,
} from '@/framework/host/livePreviewChromeHold';
import { CHROME_HOLD_ATTR, CHROME_HOLD_BACKSTOP_MS, endAllChromeHolds, settleChromeHold } from '@/framework/host/adoptView';
import { CARRY_TTL_MS } from '@/framework/host/livePreviewStateCarry';
import { CLAIM_WINDOW_MS } from '@/framework/host/viewRegistry';
import type { ViewRegistry, ViewRegistryEntry } from '@/framework/host/viewRegistry';
import { ElementPipeline } from '@/framework/pipeline';
import { ElementView } from '@/framework/view';
import type { ElementDefinition } from '@/framework/registry';
import { ReadingModeBlockHost } from '@/framework/host/ReadingModeBlockHost';
import { makeCompendiumDeps } from '../elements/_refHarness';
import { App, Plugin, makeFakeContext } from '../../mocks/obsidian';

const KEY = 'Note.md::ds-counter::13';
const WRITTEN = 'Note.md::ds-counter::4';

const realMatchMedia = window.matchMedia;
let canHover = true;
/** jsdom has no layout: what the hit test after the mount finds at the last pointer position. */
let under: Element | null = null;
const at = jest.fn((_x: number, _y: number) => under);
beforeEach(() => {
	clearCarriedChromeHolds();
	endAllChromeHolds();
	document.body.innerHTML = '';
	under = null;
	at.mockClear();
	document.elementFromPoint = at;
	canHover = true;
	window.matchMedia = ((media: string) => ({ matches: media === '(hover: hover)' && canHover, media, addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
	window.matchMedia = realMatchMedia;
	jest.useRealTimers();
});

/** A workspace pane; `.cm-content` inside it is Live Preview's editor. */
function makePane(cm = true): { leaf: HTMLElement; content: HTMLElement } {
	const leaf = document.body.appendChild(document.createElement('div'));
	leaf.className = 'workspace-leaf';
	const content = leaf.appendChild(document.createElement('div'));
	if (cm) content.className = 'cm-content';
	return { leaf, content };
}
/** A card root. `hovered` answers only the qualified selector: a popout's quirks-mode document never matches a bare `:hover` on a div. */
const makeRoot = (parent: HTMLElement | null, hovered = false): HTMLElement => {
	const root = document.createElement('div');
	root.setAttribute('data-dse-element', 'counter');
	const real = root.matches.bind(root);
	root.matches = (sel: string) => (sel === '[data-dse-element]:hover' ? hovered : sel === ':hover' ? false : real(sel));
	parent?.appendChild(root);
	return root;
};
/** The old widget's registry entry: only what the capture reads. */
function makeEntry(root: HTMLElement, opts: { key?: string; line?: number | null; ticketAge?: number | null } = {}): ViewRegistryEntry {
	const { key = KEY, line = null, ticketAge = 0 } = opts;
	return {
		root,
		host: { blockKey: () => key, lastWriteLineStart: line },
		tickets: ticketAge === null ? [] : [{ body: 'x', at: Date.now() - ticketAge }],
		released: false,
	} as unknown as ViewRegistryEntry;
}
/** Capture from a hovered card in `parent`. */
const arm = (parent: HTMLElement, opts?: Parameters<typeof makeEntry>[1]) => carryOwnSaveChromeHold(makeEntry(makeRoot(parent, true), opts));
/** The redrawn card: did it get the hold? */
const claim = (parent: HTMLElement | null, key = KEY): boolean => {
	const root = makeRoot(parent);
	const took = takeChromeHold(() => key, root);
	expect(root.hasAttribute(CHROME_HOLD_ATTR)).toBe(took);
	return took;
};
const fire = (type: string, x = 0, y = 0, target: EventTarget = document.body) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
const panel = (parent: HTMLElement) => parent.appendChild(document.createElement('div')).classList.add('dse-chrome');

describe('capture: only a Live Preview card under the pointer whose own save is being redrawn', () => {
	test('C01 a hovered card with a fresh ticket: the next root of the block in the same pane is held, once', () => {
		const pane = makePane();
		expect(arm(pane.content)).toBe(true);
		expect(claim(pane.content)).toBe(true);
		expect(claim(pane.content)).toBe(false);
	});

	test('C02 the pointer moved off before the redraw: no hold, and an older unclaimed one for the block is dropped', () => {
		const pane = makePane();
		arm(pane.content);
		expect(carryOwnSaveChromeHold(makeEntry(makeRoot(pane.content, false)))).toBe(false);
		expect(claim(pane.content)).toBe(false);
	});

	test('C03 no hold where the device does not hover (a tap leaves :hover on the card)', () => {
		canHover = false;
		expect(arm(makePane().content)).toBe(false);
	});

	test('C04 Reading view (no .cm-content), a detached root, no ticket, a ticket older than the claim window: nothing', () => {
		const pane = makePane();
		expect(arm(makePane(false).content)).toBe(false);
		expect(carryOwnSaveChromeHold(makeEntry(makeRoot(null, true)))).toBe(false);
		expect(arm(pane.content, { ticketAge: null })).toBe(false);
		expect(arm(pane.content, { ticketAge: CLAIM_WINDOW_MS + 1 })).toBe(false);
		expect(claim(pane.content)).toBe(false);
	});

	test('C05 one write is judged once: a later release of the same entry arms nothing, even if the pointer is on it by then', () => {
		const pane = makePane();
		let hovered = false;
		const root = makeRoot(pane.content);
		root.matches = () => hovered;
		const entry = makeEntry(root);
		expect(carryOwnSaveChromeHold(entry)).toBe(false);
		hovered = true;
		expect(carryOwnSaveChromeHold(entry)).toBe(false);
	});

	test('C06 a second write while the card is still held (no pointer event since the last redraw) holds the next root too', () => {
		const pane = makePane();
		arm(pane.content);
		const held = makeRoot(pane.content); // the redrawn card: held, not yet :hover
		takeChromeHold(() => KEY, held);
		expect(carryOwnSaveChromeHold(makeEntry(held))).toBe(true);
		expect(held.hasAttribute(CHROME_HOLD_ATTR)).toBe(false); // the old root's hold ended with it
		expect(claim(pane.content)).toBe(true);
	});
});

describe('claim: only the redrawn block, in the same pane, soon', () => {
	test('K01 identical twins: keyed by the block the write LANDED in, not the old widget\'s live line', () => {
		const pane = makePane();
		arm(pane.content, { line: 4 });
		expect(claim(pane.content, KEY)).toBe(false);
		expect(claim(pane.content, WRITTEN)).toBe(true);
	});

	test('K02 the same note in two panes: the other pane\'s copy is not held, the pane under the pointer still is', () => {
		const typed = makePane();
		const other = makePane();
		arm(typed.content);
		expect(claim(other.content)).toBe(false);
		expect(claim(typed.content)).toBe(true);
	});

	test('K03 a root outside the document or outside a CodeMirror editor takes nothing and leaves it armed', () => {
		const pane = makePane();
		arm(pane.content);
		expect(claim(null)).toBe(false);
		expect(claim(pane.leaf)).toBe(false);
		expect(claim(pane.content)).toBe(true);
	});

	test('K04 an unclaimed carry drops itself after CARRY_TTL_MS, listeners and timer with it', () => {
		jest.useFakeTimers();
		const removed = jest.spyOn(document, 'removeEventListener');
		const pane = makePane();
		arm(pane.content);
		jest.advanceTimersByTime(CARRY_TTL_MS - 1);
		expect(removed).not.toHaveBeenCalled();
		jest.advanceTimersByTime(1);
		expect(removed.mock.calls.map(([type]) => type).sort()).toEqual(['mousemove', 'mouseover', 'wheel']);
		expect(claim(pane.content)).toBe(false);
		removed.mockRestore();
	});

	test('K05 the wheel turns or the pointer leaves the window before the redraw mounts: no hold. Mouse movement does not drop it', () => {
		const pane = makePane();
		for (const [type, target] of [['wheel', document.body], ['mouseleave', document.documentElement]] as const) {
			arm(pane.content);
			fire(type, 0, 0, target);
			expect([type, claim(pane.content)]).toEqual([type, false]);
		}
		arm(pane.content);
		fire('mousemove');
		fire('mouseover');
		expect(claim(pane.content)).toBe(true);
	});

	test('K06 no listener and no timer stays behind after a claim or a clear', () => {
		jest.useFakeTimers();
		const live = new Set<unknown>();
		const add = jest.spyOn(document, 'addEventListener').mockImplementation(((type: string, fn: any, opts?: any) => {
			live.add(fn);
			EventTarget.prototype.addEventListener.call(document, type, fn, opts);
		}) as any);
		const remove = jest.spyOn(document, 'removeEventListener').mockImplementation(((type: string, fn: any, opts?: any) => {
			live.delete(fn);
			EventTarget.prototype.removeEventListener.call(document, type, fn, opts);
		}) as any);
		try {
			const pane = makePane();
			arm(pane.content);
			arm(pane.content, { key: 'Other.md::ds-counter::4' });
			const root = makeRoot(pane.content);
			takeChromeHold(() => KEY, root);
			clearCarriedChromeHolds();
			endAllChromeHolds(); // the running hold on `root`
			expect(root.hasAttribute(CHROME_HOLD_ATTR)).toBe(false);
			expect([live.size, jest.getTimerCount()]).toEqual([0, 0]);
		} finally {
			add.mockRestore();
			remove.mockRestore();
		}
	});
});

describe('the hold on the rebuilt card', () => {
	/** A claimed root; `move` happens between the capture and the claim. */
	const held = (move?: () => void) => {
		const pane = makePane();
		arm(pane.content);
		move?.();
		const root = makeRoot(pane.content);
		takeChromeHold(() => KEY, root);
		return { pane, root, is: () => root.hasAttribute(CHROME_HOLD_ATTR) };
	};

	test('H01 a mouse event before the card has its own panel does not end it (a nested card\'s panel is not its own); after, it does', () => {
		for (const type of ['mouseover', 'mousemove']) {
			const h = held();
			fire(type); // nothing reveals a panel that is not there
			expect([type, h.is()]).toEqual([type, true]);
			panel(makeRoot(h.root));
			fire(type);
			expect([type, h.is()]).toEqual([type, true]);
			panel(h.root.appendChild(document.createElement('div')));
			fire(type);
			expect([type, h.is()]).toEqual([type, false]);
		}
	});

	test('H02 mounted with its panel, the pointer last seen ON the card (it moved before the claim or before the panel): held', () => {
		for (const when of ['before the claim', 'before the panel']) {
			const move = () => fire('mousemove', 30, 40);
			const h = held(when === 'before the claim' ? move : undefined);
			if (when === 'before the panel') move();
			panel(h.root);
			under = h.root.querySelector('.dse-chrome');
			settleChromeHold(h.root);
			expect([when, h.is()]).toEqual([when, true]);
			expect(at).toHaveBeenLastCalledWith(30, 40);
		}
	});

	test('H03 mounted with its panel, the pointer last seen OFF the card (the card came back shorter): let go', () => {
		for (const type of ['mouseover', 'mousemove']) {
			const h = held();
			fire(type, 5, 600);
			panel(h.root);
			under = h.pane.content;
			settleChromeHold(h.root);
			expect([type, h.is()]).toEqual([type, false]);
			expect(at).toHaveBeenLastCalledWith(5, 600);
		}
		// Chromium's own mouseover can come before the claim (a card that reads other notes mounts late).
		const early = held(() => fire('mouseover', 7, 700));
		panel(early.root);
		under = early.pane.content;
		settleChromeHold(early.root);
		expect(at).toHaveBeenLastCalledWith(7, 700);
		expect(early.is()).toBe(false);
	});

	test('H04 the last position counts, not the first; nothing under it (outside the window) lets go', () => {
		const h = held(() => fire('mousemove', 1, 2));
		fire('mousemove', 3, 4);
		panel(h.root);
		settleChromeHold(h.root);
		expect(at.mock.calls).toEqual([[3, 4]]);
		expect(h.is()).toBe(false);
	});

	test('H05 no mouse event since the old card: held, and no hit test', () => {
		const h = held();
		panel(h.root);
		settleChromeHold(h.root);
		expect(h.is()).toBe(true);
		expect(at).not.toHaveBeenCalled();
	});

	test('H06 mounted with no panel (nothing to show, or an error card): let go, with its listeners and timer', () => {
		jest.useFakeTimers();
		const h = held();
		settleChromeHold(h.root);
		expect(h.is()).toBe(false);
		expect(jest.getTimerCount()).toBe(0);
	});

	test('H07 a second write before the card has its panel: the next one still knows the pointer had left', () => {
		const h = held();
		fire('mousemove', 5, 600);
		expect(carryOwnSaveChromeHold(makeEntry(h.root))).toBe(true);
		const next = makeRoot(h.pane.content);
		takeChromeHold(() => KEY, next);
		panel(next);
		under = h.pane.content;
		settleChromeHold(next);
		expect(at).toHaveBeenLastCalledWith(5, 600);
		expect(next.hasAttribute(CHROME_HOLD_ATTR)).toBe(false);
	});

	test('H08 a mount that never settles is let go by the backstop', () => {
		jest.useFakeTimers();
		const h = held();
		fire('mouseover');
		jest.advanceTimersByTime(CHROME_HOLD_BACKSTOP_MS - 1);
		expect(h.is()).toBe(true);
		jest.advanceTimersByTime(1);
		expect(h.is()).toBe(false);
	});

	test('H09 a hold that ended no longer counts as the pointer being on the card: the next save arms nothing', () => {
		const h = held();
		panel(h.root);
		fire('mousemove');
		expect(carryOwnSaveChromeHold(makeEntry(h.root))).toBe(false);
	});
});

describe('the editor update (identical-twin hand-off) and the pipeline claim', () => {
	const update = (dom: HTMLElement, set: boolean) => ({ docChanged: true, view: { dom }, transactions: [{ docChanged: true, isUserEvent: (e: string) => set && e === 'set' }] });
	const registryOf = (...entries: ViewRegistryEntry[]): ViewRegistry => ({ liveEntries: () => entries }) as unknown as ViewRegistry;

	test('U01 Obsidian\'s "set" transaction captures the hovered card of this editor only; typing in the note captures nothing', () => {
		const pane = makePane();
		const other = makePane();
		onEditorUpdateChromeHold(update(pane.content, false) as never, registryOf(makeEntry(makeRoot(pane.content, true))));
		onEditorUpdateChromeHold(update(pane.content, true) as never, registryOf(makeEntry(makeRoot(other.content, true))));
		expect(claim(other.content)).toBe(false); // the other editor's card, in its own pane
		expect(claim(pane.content)).toBe(false);
		onEditorUpdateChromeHold(update(pane.content, true) as never, registryOf(makeEntry(makeRoot(pane.content, true))));
		expect(claim(pane.content)).toBe(true);
	});

	/** A pipeline run of a minimal element whose `onMount` is `mount`, in a pane (Live Preview or not). */
	const pipelineOf = (mount: (root: HTMLElement) => void) => {
		class SeamView extends ElementView<{ n: number }> {
			protected onMount(root: HTMLElement): void {
				mount(root);
			}
		}
		const def: ElementDefinition<{ n: number }> = { id: 'seam', name: 'Seam', aliases: ['ds-counter'], shape: 'static', chrome: { summary: () => ({ label: 'Seam', name: 'Seam' }) }, parse: () => ({ n: 1 }), createView: (cx) => new SeamView(cx) };
		const hostIn = (parent: HTMLElement): ReadingModeBlockHost => {
			const app = new App();
			app.vault.setFile('Note.md', '```ds-counter\nname: A\n```');
			const ctx = makeFakeContext(app, 'Note.md');
			parent.appendChild(ctx.el);
			return new ReadingModeBlockHost(new Plugin(app) as any, ctx.el, ctx as any, 'ds-counter');
		};
		// The edit pencil on: a real menu panel, mounted by the pipeline itself.
		const run = async (host: ReadingModeBlockHost) => {
			const { deps } = makeCompendiumDeps();
			await deps.prefs.set('authoringControls', true);
			return new ElementPipeline(deps).run(def, 'n: 1', host);
		};
		return { hostIn, run };
	};

	test('P01 a Live Preview mount is held before onMount; a mount outside a CodeMirror editor is not', async () => {
		const seen: boolean[] = [];
		const { hostIn, run } = pipelineOf((root) => seen.push(root.hasAttribute(CHROME_HOLD_ATTR)));
		const pane = makePane();
		const host = hostIn(pane.content);
		arm(pane.content, { key: host.blockKey() });
		await run(hostIn(makePane(false).content));
		await run(host);
		expect(seen).toEqual([false, true]);
	});

	test('P02 once mounted the hold is judged: a panel and no sign the pointer left keeps it; an error card lets it go', async () => {
		for (const [fails, kept] of [[false, true], [true, false]]) {
			let mounted: HTMLElement | undefined;
			const { hostIn, run } = pipelineOf((root) => {
				mounted = root;
				if (fails) throw new Error('boom');
			});
			const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
			const pane = makePane();
			const host = hostIn(pane.content);
			arm(pane.content, { key: host.blockKey() });
			await run(host);
			errors.mockRestore();
			expect([fails, mounted!.querySelector('.dse-chrome') !== null, mounted!.hasAttribute(CHROME_HOLD_ATTR)]).toEqual([fails, kept, kept]);
		}
	});
});
