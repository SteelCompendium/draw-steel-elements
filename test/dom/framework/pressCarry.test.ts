// GitHub #342: a mouse press whose card is redrawn between button down and up still counts, once, on the same control of the same block
// (host/pressCarry.ts); #368: so does Space. The real ViewRegistry and ReadingModeBlockHost; jsdom has no layout, so `elementFromPoint` and `getClientRects` are
// stubbed, and no PointerEvent, so a small one stands in. jsdom clicks nothing on a Space key up: `browserClick` stands in where the browser
// would. Real Obsidian: lifecycle G-S342.
import { registerFrameworkElements } from '../../../src/framework/registerFrameworkElements';
import { ElementPipeline } from '../../../src/framework/pipeline';
import { createElementRegistry } from '../../../src/framework/registry';
import { counterElement } from '../../../src/elements/counter/definition';
import { initiativeElement } from '../../../src/elements/initiative/definition';
import { negotiationElement } from '../../../src/elements/negotiation/definition';
import { partyElement } from '../../../src/elements/party/definition';
import { projectElement } from '../../../src/elements/project/definition';
import { ReadingModeBlockHost } from '../../../src/framework/host/ReadingModeBlockHost';
import { REDRAW_WAIT_MS } from '../../../src/framework/host/pressCarry';
import { CHROME_HOLD_ATTR, holdChromeReveal } from '../../../src/framework/host/adoptView';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import { App, makeFakeContext, Plugin } from '../../mocks/obsidian';
import { makeEnv } from './_adoptionEnv';

class TestPointerEvent extends MouseEvent {
	readonly pointerId: number;
	readonly pointerType: string;
	readonly isPrimary: boolean;
	constructor(type: string, init: PointerEventInit = {}) {
		super(type, init);
		this.pointerId = init.pointerId ?? 0;
		this.pointerType = init.pointerType ?? '';
		this.isPrimary = init.isPrimary ?? false;
	}
}

/** A click as the browser sends it (`isTrusted`, which only the browser can set): through jsdom's own dispatch. */
function browserClick(target: Element): void {
	const impl = (o: object): any => (o as any)[Object.getOwnPropertySymbols(o).find((s) => s.description === 'impl')!];
	const event = new MouseEvent('click', { bubbles: true, cancelable: true });
	impl(event).isTrusted = true;
	impl(target)._dispatch(impl(event));
}

const COUNTER = (name = 'Health', value = 10) =>
	['```ds-counter', `name: ${name}`, `current_value: ${value}`, 'max_value: 20', 'min_value: 0', '```'].join('\n');
const NOTE = (...blocks: string[]) => `# N\n\n${blocks.join('\n\nMID\n\n')}\n\nEND\n`;
const bodyOf = (text: string, index: number): string => [...text.matchAll(/^```ds-[\w-]+\n([\s\S]*?)\n```$/gm)][index][1];

/** What the release point hits: an element, or a look-up made when the tracker asks (a card drawn later), by the point's x. */
let under: Element | null | ((x: number) => Element | null) = null;
/** The clicks the tracker added (the only untrusted ones once a press has begun). */
let added: MouseEvent[] = [];
const logAdded = (e: Event): void => void (e.isTrusted || added.push(e as MouseEvent));

beforeEach(() => {
	jest.useFakeTimers();
	(window as any).PointerEvent = TestPointerEvent;
	(document as any).elementFromPoint = (x: number) => (typeof under === 'function' ? under(x) : under);
	jest.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
		return (this.isConnected && !this.closest('[data-hidden]') ? [{}] : []) as unknown as DOMRectList;
	});
	window.addEventListener('click', logAdded, true);
});
afterEach(() => {
	window.removeEventListener('click', logAdded, true);
	delete (window as any).PointerEvent;
	delete (document as any).elementFromPoint;
	document.body.innerHTML = '';
	under = null;
	added = [];
	jest.restoreAllMocks();
	jest.useRealTimers();
});

async function setup(note: string) {
	const { deps, app, plugin } = makeEnv();
	app.vault.setFile('Note.md', note);
	plugin.load();
	const elements = createElementRegistry();
	elements.register(counterElement);
	elements.register(initiativeElement);
	elements.register(negotiationElement);
	elements.register(partyElement);
	elements.register(projectElement);
	const alias = /^```(ds-[\w-]+)$/m.exec(note)![1];
	const registry = registerFrameworkElements(plugin as any, { registry: elements, pipeline: new ElementPipeline(deps) }, { viewAdoption: true });
	const newLeaf = (): HTMLElement => document.body.appendChild(Object.assign(document.createElement('div'), { className: 'workspace-leaf' }));
	const leaf = newLeaf();
	/** Draw the i-th block of Note.md as a fresh section: built detached, as Obsidian does, then put at the end of `into` (null: left out of the page).
	 *  A `docId` of its own never adopts (a Live Preview card is built anew). */
	async function draw(index = 0, into: HTMLElement | null = leaf, docId?: string) {
		const ctx = makeFakeContext(app, 'Note.md', index);
		if (docId) (ctx as any).docId = docId;
		await plugin.registeredProcessors.get(alias)!(bodyOf(app.vault.getContent('Note.md')!, index), ctx.el, ctx as any);
		ctx.addedChildren.forEach((c) => c.load());
		into?.appendChild(ctx.el);
		const root = ctx.el.firstElementChild as HTMLElement;
		return { ctx, root, plus: root.querySelector<HTMLButtonElement>('button[aria-label^="Increase"]')! };
	}
	type Card = Awaited<ReturnType<typeof draw>>;
	let generation = 0;
	/** The section is drawn anew with a new card in the old one's place (Live Preview; an outside edit in Reading view). */
	async function replace(old: Card, index = 0): Promise<Card> {
		const next = await draw(index, null, `lp-${++generation}`);
		old.ctx.el.replaceWith(next.ctx.el);
		old.ctx.addedChildren[0].unload();
		return next;
	}
	const values = (): number[] => [...app.vault.getContent('Note.md')!.matchAll(/^current_value: (\d+)$/gm)].map((m) => Number(m[1]));
	const edit = (from: string, to: string): void => {
		app.vault.setFile('Note.md', app.vault.getContent('Note.md')!.replace(from, to));
	};
	return { app, plugin, registry, leaf, newLeaf, draw, replace, values, edit };
}

const pointer = (target: EventTarget, type: string, init: PointerEventInit = {}): void => {
	target.dispatchEvent(
		new TestPointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerdown' ? 1 : 0, pointerId: 1, pointerType: 'mouse', ...init }),
	);
};
const press = (el: Element, init?: PointerEventInit): void => pointer(el, 'pointerdown', init);
const release = (init?: PointerEventInit): void => pointer(document.body, 'pointerup', init);
/** A key on whatever `target` is; the release goes to whatever has the focus, as the browser sends it. */
const key = (target: EventTarget, type: 'keydown' | 'keyup', init: KeyboardEventInit = {}): KeyboardEvent => {
	const event = new KeyboardEvent(type, { key: ' ', bubbles: true, cancelable: true, ...init });
	target.dispatchEvent(event);
	return event;
};
/** Space goes down on the focused `el`. */
const spaceDown = (el: HTMLElement, init?: KeyboardEventInit): void => {
	el.focus();
	key(el, 'keydown', init);
};
const spaceUp = (init?: KeyboardEventInit): void => void key(document.activeElement ?? document.body, 'keyup', init);
/** Let the release settle, and any wait for the card run out. */
const settle = (ms = 0): Promise<unknown> => jest.advanceTimersByTimeAsync(ms);
/** Let the save debounce run out, so a click that landed is in the note. */
const saved = (): Promise<unknown> => jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 50);

describe('#342: a press on a card that is redrawn before the button comes up', () => {
	test('Reading view, the card moved by its own save: one click on the same button, with `detail` 1', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		a.plus.click();
		await saved();
		added = [];
		press(a.plus);
		const b = await k.draw(); // the rebuild of the saved section: the card is moved into it
		a.ctx.addedChildren[0].unload();
		a.ctx.el.remove();
		expect(b.root).toBe(a.root);
		under = a.plus;
		release();
		await settle();
		await saved();
		expect(added).toHaveLength(1);
		expect(added[0].target).toBe(a.plus);
		expect(added[0].detail).toBe(1); // 0 would read as a keyboard press (focusHandoff.ts)
		expect(k.values()).toEqual([12]);
	});

	test('Live Preview, the card replaced: the same button of the new card is clicked once', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		const b = await k.replace(a);
		under = b.plus;
		release();
		await settle();
		await saved();
		expect(added.map((e) => e.target)).toEqual([b.plus]);
		expect(k.values()).toEqual([11]);
	});

	test('nothing redrawn: the tracker adds nothing', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		under = a.plus;
		press(a.plus);
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test("the browser's own click, on a card: nothing added (it comes after `pointerup`, in the same task)", async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		const b = await k.replace(a);
		under = b.plus;
		release();
		browserClick(b.plus);
		await settle(REDRAW_WAIT_MS);
		await saved();
		expect(added).toHaveLength(0);
		expect(k.values()).toEqual([11]);
	});

	test("the browser's click on a container outside every card is no click on the button", async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		const b = await k.replace(a);
		under = b.plus;
		release();
		browserClick(k.leaf);
		await settle();
		expect(added.map((e) => e.target)).toEqual([b.plus]);
	});

	test("a script's click in between is not the browser's: the press still counts", async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		const b = await k.replace(a);
		under = b.plus;
		release();
		b.root.querySelector<HTMLButtonElement>('button[aria-label^="Decrease"]')!.click();
		await settle();
		expect(added.map((e) => e.target)).toContain(b.plus);
	});

	test('released on another control: no click', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		const b = await k.replace(a);
		under = b.root.querySelector('button[aria-label^="Decrease"]');
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('released on the same control of another block: no click', async () => {
		const k = await setup(NOTE(COUNTER('Twin'), COUNTER('Twin')));
		const a = await k.draw(0);
		const other = await k.draw(1);
		press(a.plus);
		await k.replace(a, 0);
		under = other.plus;
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('the pressed node, still in the page, now draws an identical block: the click goes to the pressed block', async () => {
		const k = await setup(NOTE(COUNTER('Twin'), COUNTER('Twin'), COUNTER('Twin')));
		const cards = [await k.draw(0), await k.draw(1), await k.draw(2)];
		press(cards[1].plus);
		// Obsidian hands the pressed card's element to the third block and draws the second one anew.
		const third = makeFakeContext(k.app, 'Note.md', 2);
		cards[2].ctx.el.replaceWith(third.el);
		k.registry.liveEntries().find((e) => e.root === cards[1].root)!.host.rebind(third.el, third as any);
		third.el.appendChild(cards[1].root);
		const second = await k.draw(1, null, 'lp-twin');
		cards[1].ctx.el.replaceWith(second.ctx.el);
		under = second.plus;
		release();
		await settle();
		expect(added.map((e) => e.target)).toEqual([second.plus]);
	});

	test('two panes on one note: the click lands in the pane it was pressed in', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		await k.draw(0, k.newLeaf(), 'other-pane');
		press(a.plus);
		const b = await k.replace(a);
		under = b.plus;
		release();
		await settle();
		expect(added.map((e) => e.target)).toEqual([b.plus]);
	});

	test('a hidden card of the same block (the other view mode of the pane) does not count as a second one', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		const hidden = k.leaf.appendChild(Object.assign(document.createElement('div')));
		hidden.setAttribute('data-hidden', '');
		await k.draw(0, hidden, 'hidden-view');
		press(a.plus);
		const b = await k.replace(a);
		under = b.plus;
		release();
		await settle();
		expect(added.map((e) => e.target)).toEqual([b.plus]);
	});

	test('two visible cards of the block in one pane: which one is not known, no click', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		const b = await k.replace(a);
		await k.draw(0, k.leaf, 'a-second-one');
		under = b.plus;
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test.each([
		['the pressed block renamed', (t: string) => t.replace('name: Alpha', 'name: Omega')],
		['the pressed block deleted', (t: string) => t.replace(`${COUNTER('Alpha')}\n\nMID\n\n`, '')],
		['the two blocks swapped', (t: string) => t.replace('name: Alpha', 'name: X').replace('name: Beta', 'name: Alpha').replace('name: X', 'name: Beta')],
	])('an outside edit during the press, %s: no click', async (_what, change) => {
		const k = await setup(NOTE(COUNTER('Alpha'), COUNTER('Beta')));
		const a = await k.draw(0);
		press(a.plus);
		k.app.vault.setFile('Note.md', change(k.app.vault.getContent('Note.md')!));
		const b = await k.replace(a, 0);
		under = b.plus;
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('an outside edit during the press of only the value: one click', async () => {
		const k = await setup(NOTE(COUNTER('Alpha'), COUNTER('Beta')));
		const a = await k.draw(0);
		press(a.plus);
		k.edit('current_value: 10', 'current_value: 14');
		const b = await k.replace(a, 0);
		under = b.plus;
		release();
		await settle();
		await saved();
		expect(added).toHaveLength(1);
		expect(k.values()).toEqual([15, 10]);
	});

	test('the card under the release shows something else: no click', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		const b = await k.replace(a);
		b.root.appendChild(Object.assign(document.createElement('p'), { textContent: 'other words' }));
		under = b.plus;
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('the control there now says something else (a toggle someone else flipped): no click', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		const b = await k.replace(a);
		b.plus.setAttribute('aria-expanded', 'true');
		under = b.plus;
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('a card with an unsaved edit: the click waits for the redraw that shows the edit', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		a.plus.click(); // 11, not written yet
		added = [];
		press(a.plus);
		const stale = await k.replace(a); // releasing the old card writes its 11; this one is drawn from that
		k.edit('current_value: 11', 'current_value: 10');
		const staler = await k.replace(stale); // a redraw from before the edit
		under = () => k.leaf.querySelector('button[aria-label^="Increase"]'); // whichever card is there when asked
		release();
		await settle(100);
		expect(added).toHaveLength(0);
		k.edit('current_value: 10', 'current_value: 11');
		const fresh = await k.replace(staler);
		await settle(50);
		await saved();
		expect(added.map((e) => e.target)).toEqual([fresh.plus]);
		expect(k.values()).toEqual([12]);
	});

	test('no card yet at the release: it is waited for, and after 500 ms given up', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		a.ctx.el.remove();
		a.ctx.addedChildren[0].unload();
		under = () => k.leaf.querySelector('button[aria-label^="Increase"]');
		release();
		await settle(REDRAW_WAIT_MS - 100);
		const b = await k.draw(0, k.leaf, 'late');
		await settle(20);
		expect(added.map((e) => e.target)).toEqual([b.plus]);

		press(b.plus);
		b.ctx.el.remove();
		b.ctx.addedChildren[0].unload();
		release();
		await settle(REDRAW_WAIT_MS + 20);
		await k.draw(0, k.leaf, 'too-late');
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(1);
	});

	test('a second press while the first waits for its card: each press counts once', async () => {
		const k = await setup(NOTE(COUNTER('Alpha'), COUNTER('Beta')));
		const a = await k.draw(0);
		const other = await k.draw(1);
		under = (x) => k.leaf.querySelector(`button[aria-label="Increase ${x === 1 ? 'Alpha' : 'Beta'}"]`);
		press(a.plus);
		a.ctx.el.remove();
		a.ctx.addedChildren[0].unload();
		release({ clientX: 1 });
		await settle(50);
		press(other.plus);
		const otherNext = await k.replace(other, 1);
		release({ clientX: 2 });
		await settle();
		const aNext = await k.draw(0, k.leaf, 'late');
		await settle(20);
		expect(added.map((e) => e.target)).toEqual([otherNext.plus, aNext.plus]);
	});

	test.each([
		['a disabled button', (p: HTMLButtonElement) => (p.disabled = true), {}],
		['the right button', () => undefined, { button: 2 }],
		['a finger (the browser finds the tap’s target at its end: a click here would be a second one)', () => undefined, { pointerType: 'touch' }],
	])('not tracked: a press with %s', async (_what, arrange, init) => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		arrange(a.plus);
		press(a.plus, init);
		const b = await k.replace(a);
		under = b.plus;
		release(); // a primary release, which would deliver the click were the press tracked
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('the button there now is disabled: no click', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		const b = await k.replace(a);
		b.plus.disabled = true;
		under = b.plus;
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('the added click carries the modifier keys of the release', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		under = (await k.replace(a)).plus;
		release({ ctrlKey: true, shiftKey: true, altKey: true, metaKey: true });
		await settle();
		expect(added).toHaveLength(1);
		expect([added[0].ctrlKey, added[0].shiftKey, added[0].altKey, added[0].metaKey]).toEqual([true, true, true, true]);
	});

	test('a card of another note that reads the same, in the same pane, is not a second candidate', async () => {
		const k = await setup(NOTE(COUNTER()));
		k.app.vault.setFile('Other.md', NOTE(COUNTER()));
		const a = await k.draw();
		const other = makeFakeContext(k.app, 'Other.md', 0);
		await k.plugin.registeredProcessors.get('ds-counter')!(bodyOf(NOTE(COUNTER()), 0), other.el, other as any);
		other.addedChildren.forEach((c) => c.load());
		k.leaf.appendChild(other.el);
		press(a.plus);
		const b = await k.replace(a);
		under = b.plus;
		release();
		await settle();
		expect(added.map((e) => e.target)).toEqual([b.plus]);
	});

	test.each([
		['the same text: one click on it', '.dse-counter__name', 1],
		['other text of the card: no click', '.dse-counter', 0],
	])('a press on plain text, released on %s', async (_what, releasedOn, clicks) => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.root.querySelector('.dse-counter__name')!);
		const b = await k.replace(a);
		under = b.root.querySelector(releasedOn);
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(clicks);
	});

	test("the card's own write and a change elsewhere in the note, both before the redraw: the write is what makes it the same block", async () => {
		const k = await setup(NOTE(COUNTER(), COUNTER('Beta')));
		const a = await k.draw(0);
		a.plus.click(); // 11, not written yet
		added = [];
		press(a.plus);
		await saved(); // the pressed card writes 11
		k.edit('name: Beta\ncurrent_value: 10', 'name: Beta\ncurrent_value: 3');
		const b = await k.replace(a, 0);
		under = b.plus;
		release();
		await settle();
		await saved();
		expect(added).toHaveLength(1);
		expect(k.values()).toEqual([12, 3]);
	});

	test('the release of another button does not end the press', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		const b = await k.replace(a);
		under = b.plus;
		release({ button: 2 });
		await settle();
		expect(added).toHaveLength(0);
		release();
		await settle();
		expect(added).toHaveLength(1);
	});

	test.each([
		['and takes its own reveal away again', false],
		['and leaves a hold that is running (the card’s own save, GitHub #334) running', true],
	])('a control in the chrome panel of a card drawn anew (no hover yet, so click-through) is hit with the panel revealed, %s', async (_what, holding) => {
		const k = await setup(NOTE(COUNTER()));
		const pencil = (root: HTMLElement): HTMLElement => {
			const panel = root.appendChild(Object.assign(document.createElement('div'), { className: 'dse-chrome' }));
			const button = panel.appendChild(document.createElement('button'));
			button.setAttribute('aria-label', 'Edit');
			return button;
		};
		const a = await k.draw();
		const old = pencil(a.root);
		press(old);
		const b = await k.replace(a);
		const next = pencil(b.root);
		if (holding) holdChromeReveal(b.root, document);
		(document as any).elementFromPoint = () => (b.root.hasAttribute(CHROME_HOLD_ATTR) ? next : b.root);
		release();
		await settle();
		expect(added.map((e) => e.target)).toEqual([next]);
		expect(b.root.hasAttribute(CHROME_HOLD_ATTR)).toBe(holding);
		document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); // how a running hold ends
		expect(b.root.hasAttribute(CHROME_HOLD_ATTR)).toBe(false);
	});
});

describe('#342: nothing of a press outlives it', () => {
	/** The window capture listeners and the mutation observers a press has added and not taken away. */
	function leftovers() {
		const listeners = new Set<unknown>();
		const observing = new Set<unknown>();
		const add = window.addEventListener.bind(window);
		const remove = window.removeEventListener.bind(window);
		jest.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: any, options?: any) => {
			listeners.add(fn);
			add(type, fn, options);
		});
		jest.spyOn(window, 'removeEventListener').mockImplementation((type: string, fn: any, options?: any) => {
			listeners.delete(fn);
			remove(type, fn, options);
		});
		const Original = window.MutationObserver;
		window.MutationObserver = class extends Original {
			observe(target: Node, options?: MutationObserverInit): void {
				observing.add(this);
				super.observe(target, options);
			}
			disconnect(): void {
				observing.delete(this);
				super.disconnect();
			}
		};
		return {
			count: () => ({ listeners: listeners.size, observers: observing.size }),
			restore: () => (window.MutationObserver = Original),
		};
	}
	const NONE = { listeners: 0, observers: 0 };

	type Kit = Awaited<ReturnType<typeof setup>>;
	type Card = Awaited<ReturnType<Kit['draw']>>;
	const redrawn = async (k: Kit, a: Card): Promise<void> => {
		under = (await k.replace(a)).plus;
	};

	test.each<[string, (k: Kit, a: Card) => Promise<unknown>]>([
		["the browser's own click", async (_k, a) => (release(), browserClick(a.plus), settle())],
		['nothing redrawn', async (_k, a) => ((under = a.plus), release(), settle())],
		['the click delivered', async (k, a) => (await redrawn(k, a), release(), settle())],
		['released elsewhere', async (k, a) => (await redrawn(k, a), (under = document.body), release(), settle())],
		['the card never drawn again', async (_k, a) => (a.ctx.el.remove(), a.ctx.addedChildren[0].unload(), release(), settle(REDRAW_WAIT_MS + 20))],
		['`pointercancel`', async () => pointer(document.body, 'pointercancel')],
		['`contextmenu`', async () => pointer(document.body, 'contextmenu')],
		['a move with no button down (the release never reached the page)', async () => pointer(document.body, 'pointermove', { buttons: 0 })],
		['another press (the release never seen)', async () => press(document.body)],
		['the plugin turned off before the release', async (k) => k.plugin.unload()],
		['the plugin turned off between the release and the click', async (k, a) => (await redrawn(k, a), release(), k.plugin.unload())],
		[
			'a click handler that throws',
			async (k, a) => {
				const next = await k.replace(a);
				under = next.plus;
				next.plus.addEventListener('click', () => {
					throw new Error('handler');
				});
				const swallow = (e: Event): void => e.preventDefault();
				window.addEventListener('error', swallow);
				release();
				await settle();
				window.removeEventListener('error', swallow);
				expect(added).toHaveLength(1);
			},
		],
	])('%s', async (_what, end) => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		const left = leftovers();
		try {
			expect(left.count()).toEqual(NONE);
			press(a.plus);
			expect(left.count().observers).toBe(1);
			await end(k, a);
			expect(left.count()).toEqual(NONE);
		} finally {
			left.restore();
		}
	});

	test.each<[string, (k: Kit, a: Card) => Promise<unknown>]>([
		["the browser's own click", async (_k, a) => (spaceUp(), browserClick(a.plus), settle())],
		['nothing redrawn', async () => (spaceUp(), settle())],
		['the click delivered', async (k, a) => (await redrawn(k, a), spaceUp(), settle())],
		['the card never drawn again', async (_k, a) => (a.ctx.el.remove(), a.ctx.addedChildren[0].unload(), spaceUp(), settle(REDRAW_WAIT_MS + 20))],
		['a key handler of the control prevented the key down', async (_k, a) => (spaceUp(), void a)],
		['another key', async () => void key(document.body, 'keydown', { key: 'Tab' })],
		['a pointer press', async () => pointer(document.body, 'pointerdown', { pointerType: 'touch' })],
		['the window losing focus', async () => void window.dispatchEvent(new Event('blur'))],
		['focus on another control', async (_k, a) => a.root.querySelector<HTMLButtonElement>('button[aria-label^="Decrease"]')!.focus()],
		['the plugin turned off before the release', async (k) => k.plugin.unload()],
		['the plugin turned off between the release and the click', async (k, a) => (await redrawn(k, a), spaceUp(), k.plugin.unload())],
	])('#368, a Space press: %s', async (what, end) => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		if (what.includes('prevented')) a.plus.addEventListener('keydown', (e) => e.preventDefault());
		const left = leftovers();
		try {
			expect(left.count()).toEqual(NONE);
			spaceDown(a.plus);
			expect(left.count().observers).toBe(1);
			await end(k, a);
			expect(left.count()).toEqual(NONE);
		} finally {
			left.restore();
		}
	});

	test('#368: a second Space, or a key repeat, starts no second watch', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		const left = leftovers();
		try {
			spaceDown(a.plus);
			const one = left.count();
			spaceDown(a.plus, { repeat: true });
			expect(left.count()).toEqual(one);
			spaceDown(a.plus); // the key up was never seen: the press starts over
			expect(left.count()).toEqual(one);
		} finally {
			left.restore();
		}
	});

	test('#368: a card nested in a card is watched once, by the outer one; a released card not at all', async () => {
		const k = await setup(NOTE(COUNTER('Alpha'), COUNTER('Beta')));
		const outer = await k.draw(0);
		const inner = await k.draw(1, null);
		outer.root.appendChild(inner.ctx.el);
		const left = leftovers();
		try {
			spaceDown(inner.plus);
			expect(left.count().observers).toBe(1);
			key(document.body, 'keydown', { key: 'Escape' });
			outer.ctx.addedChildren[0].unload();
			spaceDown(outer.plus);
			expect(left.count().observers).toBe(0);
		} finally {
			left.restore();
		}
	});

	test('a move with the button still down ends nothing', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		pointer(document.body, 'pointermove', { buttons: 1, button: -1 });
		await redrawn(k, a);
		release();
		await settle();
		expect(added).toHaveLength(1);
	});

	test('no click is added for a press whose plugin was turned off after the release', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		press(a.plus);
		await redrawn(k, a);
		release();
		k.plugin.unload();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('a node taken out of its card before the press is looked at (a blur on the same `pointerdown` can rebuild it) is not tracked', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		const errors: unknown[] = [];
		const log = (e: ErrorEvent): void => (e.preventDefault(), void errors.push(e.error));
		window.addEventListener('error', log);
		const left = leftovers();
		window.addEventListener('pointerdown', () => a.plus.remove(), { capture: true, once: true });
		try {
			press(a.plus);
			expect(errors).toEqual([]);
			expect(left.count().observers).toBe(0);
		} finally {
			left.restore();
			window.removeEventListener('error', log);
		}
	});

	test('a released card no longer listens for presses', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		const pressed = jest.spyOn(k.registry.presses as any, 'press');
		press(a.plus);
		expect(pressed).toHaveBeenCalledTimes(1);
		a.ctx.addedChildren[0].unload();
		press(a.plus);
		expect(pressed).toHaveBeenCalledTimes(1);
	});
});

describe('#342: never the control of another row', () => {
	const hero = (name: string, more = ''): string => `  - name: ${name}\n    max_stamina: 30\n    conditions: [bleeding]\n${more}`;
	const ogre = (ids: number[]): string =>
		`      - name: Ogre\n        max_stamina: 60\n        amount: ${ids.length}\n        instances:\n${ids.map((id) => `          - id: ${id}\n            current_stamina: 60\n            conditions: [grabbed]\n`).join('')}`;
	/** `selected`: the roster cell the redrawn card opens (`<creature>-<instance id>`). It stands for another pane's pick, which the
	 *  redraw reads from the session (GH #200); here it is given as the block's `selectedInstanceKey`, which is still read. */
	const TRACKER = (creatures: string, heroes = hero('Hero 1') + hero('Hero 2'), selected?: string): string =>
		NOTE(
			`\`\`\`ds-initiative\nheroes:\n${heroes}enemy_groups:\n  - name: Ogres\n${selected ? `    selectedInstanceKey: ${selected}\n` : ''}    creatures:\n${creatures}malice:\n  value: 1\n\`\`\``,
		);
	const DETAIL = '.dse-init__detail [data-dse-control="init.cond.remove"]';
	const HERO_ADD = '.dse-init__row [data-dse-control="init.cond.add"]';

	/** Press `selector`, let the note become `after`, draw the card anew, release on the same control of the new card. */
	async function pressAcross(before: string, after: string, selector: string, arrange?: (k: Awaited<ReturnType<typeof setup>>, root: HTMLElement) => Promise<unknown>) {
		const k = await setup(before);
		const a = await k.draw();
		await arrange?.(k, a.root);
		added = [];
		press(a.root.querySelector(selector)!);
		if (arrange) await saved();
		k.app.vault.setFile('Note.md', after);
		const b = await k.replace(a);
		const next = b.root.querySelector(selector)!;
		under = next;
		release();
		await settle(REDRAW_WAIT_MS);
		return { a, b, next };
	}

	test('"Ogre #1" pressed, "Ogre #2" there now (another pane selected it): no click', async () => {
		const creatures = ogre([1, 2]);
		const { a, b } = await pressAcross(TRACKER(creatures), TRACKER(creatures, undefined, '0-2'), DETAIL);
		expect([a.root, b.root].map((r) => r.querySelector('.dse-init__detail .dse-init__name')!.textContent)).toEqual(['Ogre #1', 'Ogre #2']);
		expect(added).toHaveLength(0);
	});

	test.each([
		['Hero 1', 'Hero 2'],
		['🐉 1', '🐉 2'],
	])('"%s" pressed, "%s" there now (swapped from outside): no click', async (one, two) => {
		const creatures = ogre([1, 2]);
		const rows = (first: string, second: string): string => hero(`"${first}"`) + hero(`"${second}"`);
		const { a, b, next } = await pressAcross(TRACKER(creatures, rows(one, two)), TRACKER(creatures, rows(two, one)), HERO_ADD);
		expect([a.root, b.root].map((r) => r.querySelector('.dse-init__row .dse-init__name')!.textContent)).toEqual([one, two]);
		expect(a.root.querySelector(HERO_ADD)!.getAttribute('aria-label')).toBe(next.getAttribute('aria-label')); // the button itself cannot tell
		expect(added).toHaveLength(0);
	});

	test.each([
		['with nothing of its own pending', false],
		['with an edit of its own pending', true],
	])('two rows that read the same, keyed apart, on a card %s: no click', async (_what, pending) => {
		const creatures = ogre([1]) + ogre([1]); // two entries, both "Ogre #1"
		const malice = pending ? (t: string) => t.replace('value: 1', 'value: 2') : (t: string) => t;
		const arrange = pending ? async (_k: unknown, root: HTMLElement) => root.querySelector<HTMLElement>('button[aria-label="Increase Malice"]')!.click() : undefined;
		const { a, b } = await pressAcross(TRACKER(creatures), malice(TRACKER(creatures, undefined, '1-1')), DETAIL, arrange);
		expect(a.root.querySelector('.dse-init__detail')!.textContent).toBe(b.root.querySelector('.dse-init__detail')!.textContent);
		expect(added).toHaveLength(0);
	});

	test.each(['data-detail-key', 'data-instance-key', 'data-captain-for', 'data-hero', 'data-round', 'data-dse-focus-at'])(
		'a control under another `%s` than the one pressed: no click',
		async (key) => {
			const k = await setup(NOTE(COUNTER()));
			const a = await k.draw();
			a.plus.parentElement!.setAttribute(key, 'one');
			press(a.plus);
			const b = await k.replace(a);
			b.plus.parentElement!.setAttribute(key, 'two');
			under = b.plus;
			release();
			await settle(REDRAW_WAIT_MS);
			expect(added).toHaveLength(0);
		},
	);

	test('a number after a `#` alone in its text run is a name too: no click', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		const tag = (root: HTMLElement, text: string) => root.appendChild(Object.assign(document.createElement('span'), { textContent: text }));
		tag(a.root, '#1');
		press(a.plus);
		const b = await k.replace(a);
		tag(b.root, '#2');
		under = b.plus;
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('a plain value changed by another pane (no word, no `#` beside it) still counts', async () => {
		const creatures = ogre([1, 2]);
		const after = TRACKER(creatures, hero('Hero 1') + hero('Hero 2', '    current_stamina: 25\n'));
		const { a, b, next } = await pressAcross(TRACKER(creatures), after, HERO_ADD);
		expect(a.root.textContent).not.toBe(b.root.textContent); // the number is on screen
		expect(added.map((e) => e.target)).toEqual([next]);
	});
});

describe('#342: never a button whose typed boxes the redraw has reset', () => {
	const PARTY = NOTE('```ds-party\nmembers:\n  - name: Kira\n    victories: 1\n  - name: Doran\n    victories: 1\n```');
	const PROJECT = NOTE('```ds-project\ngoal_name: Platform\ngoal_points: 1500\naccrued: 340\ncurrent_respite: 1\n```');
	const box = <T extends HTMLInputElement>(root: HTMLElement, label: string): T => root.querySelector<T>(`input[aria-label="${label}"]`)!;
	const button = (root: HTMLElement, label: string): HTMLButtonElement => root.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
	const AWARD = 'Award victories to the party';
	const ADD = 'Add project roll';

	/** Fill the boxes, press `label`, draw the card anew, release on the same button of the new card. */
	async function pressAcross(note: string, label: string, fill: (root: HTMLElement) => void) {
		const k = await setup(note);
		const a = await k.draw();
		fill(a.root);
		press(button(a.root, label));
		const b = await k.replace(a);
		under = button(b.root, label);
		release();
		await settle(REDRAW_WAIT_MS);
		await saved();
		return { k, b };
	}

	test.each<[string, string, string, (root: HTMLElement) => void, number]>([
		['the party, a typed award: no click', PARTY, AWARD, (r) => (box(r, 'Victories to award').value = '5'), 0],
		['the party, the award box as it was drawn: one click', PARTY, AWARD, () => undefined, 1],
		['the project, a typed roll and points: no click', PROJECT, ADD, (r) => ((box(r, 'Roll (natural 2d10 total)').value = '15'), (box(r, 'Points earned').value = '17')), 0],
		['the project, only the breakthrough box ticked: no click', PROJECT, ADD, (r) => (box(r, 'Breakthrough (natural 19-20)').checked = true), 0],
		['the project, untouched boxes: one click', PROJECT, ADD, () => undefined, 1],
	])('%s', async (_what, note, label, fill, clicks) => {
		const { k } = await pressAcross(note, label, fill);
		expect(added).toHaveLength(clicks);
		if (!clicks) expect(k.app.vault.getContent('Note.md')).toBe(note); // nothing written
	});

	test('a stepper’s box showing what another pane changed is no typed box: one click', async () => {
		const k = await setup(PARTY);
		const a = await k.draw();
		press(button(a.root, AWARD));
		k.edit('victories: 1', 'victories: 4');
		const b = await k.replace(a);
		under = button(b.root, AWARD);
		release();
		await settle();
		await saved();
		expect(added).toHaveLength(1);
		expect([...k.app.vault.getContent('Note.md')!.matchAll(/victories: (\d+)/g)].map((m) => Number(m[1]))).toEqual([5, 2]);
	});

	test.each([
		['a ticked box the redraw unticks: no click', true, 0],
		['no box ticked: one click', false, 1],
	])('a card with an edit of its own pending, %s', async (_what, tick, clicks) => {
		const k = await setup(PROJECT);
		const a = await k.draw();
		button(a.root, 'Log respite').click(); // not written yet
		await settle(); // the card rebuilds itself on the click
		added = [];
		box(a.root, 'Breakthrough (natural 19-20)').checked = tick;
		press(button(a.root, ADD));
		await saved(); // the pressed card writes its respite
		const b = await k.replace(a);
		under = button(b.root, ADD);
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(clicks);
	});

	test('#370: a typed award that the new card takes over (draftBoxes.ts): one click, awarding that number', async () => {
		const k = await setup(PARTY);
		const a = await k.draw();
		const award = box(a.root, 'Victories to award');
		award.value = '5';
		award.dispatchEvent(new Event('input'));
		press(button(a.root, AWARD));
		a.ctx.el.remove();
		a.ctx.getSectionInfo = () => null; // Reading view: the old section has no place any more when the new one is built
		const b = await k.draw();
		a.ctx.addedChildren[0].unload();
		under = button(b.root, AWARD);
		release();
		await settle();
		await saved();
		expect(added).toHaveLength(1);
		expect([...k.app.vault.getContent('Note.md')!.matchAll(/victories: (\d+)/g)].map((m) => Number(m[1]))).toEqual([6, 6]);
	});

	test('a textarea holds what was typed too', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		const area = (root: HTMLElement): HTMLTextAreaElement => root.appendChild(document.createElement('textarea'));
		area(a.root).value = 'typed';
		press(a.plus);
		const b = await k.replace(a);
		area(b.root);
		under = b.plus;
		release();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});
});

describe('#342: `isDrawnFrom`, which card of the note as it is now answers for a press on block k of the note as it was', () => {
	/** `'H4'` is a counter named H holding 4 (no digits: 5). `spaced`: a line of text after each block; without it they are separated by a blank line only. */
	const note = (blocks: string[], spaced: boolean): string =>
		`# ident\n\nTOP\n\n${blocks.map((x, i) => `${COUNTER(x.replace(/\d+$/, ''), Number(/\d+$/.exec(x)?.[0] ?? 5))}\n\n${spaced ? `after ${'x'.repeat(i + 1)}\n\n` : ''}`).join('')}BOTTOM\n`;

	// The pairs measured on live cards in Obsidian 1.15.1 (Reading view and Live Preview gave the same answers). `yes[k]`: the cards that answer for block k.
	test.each<[string, string[], string[], boolean, number[][]]>([
		['same note', ['T', 'T', 'T'], ['T', 'T', 'T'], true, [[0], [1], [2]]],
		['named, one added above', ['A', 'B'], ['N', 'A', 'B'], true, [[], []]],
		['named, first removed', ['A', 'B', 'G'], ['B', 'G'], true, [[], [], []]],
		['named, first two swapped', ['A', 'B', 'G'], ['B', 'A', 'G'], true, [[], [], [2]]],
		['twins, own value changed on 0', ['T', 'T', 'T'], ['T6', 'T', 'T'], true, [[0], [1], [2]]],
		['twins, 0 saved then 1 saved', ['T6', 'T', 'T'], ['T6', 'T6', 'T'], true, [[0], [1], [2]]],
		['twins, one added above', ['T', 'T'], ['T', 'T', 'T'], true, [[], []]],
		['twins, one removed', ['T', 'T', 'T'], ['T', 'T'], true, [[], [], []]],
		['same name, other values, one added above', ['H4', 'H9'], ['H3', 'H4', 'H9'], true, [[], []]],
		['same name, other values, first removed', ['H4', 'H9', 'H2'], ['H9', 'H2'], true, [[], [], []]],
		['same name, other values, swapped', ['H4', 'H9', 'H2'], ['H9', 'H4', 'H2'], true, [[], [], [2]]],
		['unique, then an identical one added above', ['T', 'A'], ['T', 'T', 'A'], true, [[], []]],
		['value edited by another pane', ['H4', 'H9'], ['H4', 'H8'], true, [[0], [1]]],
		['tight twins, own value changed on 1', ['T', 'T', 'T'], ['T', 'T6', 'T'], false, [[0], [1], [2]]],
		['tight twins, one removed', ['T', 'T', 'T'], ['T', 'T'], false, [[], [], []]],
		['tight twins, 0 saved and one removed', ['T', 'T', 'T'], ['T6', 'T'], false, [[], [], []]],
		// A block replaced in place still answers yes; the press is refused by what the card shows.
		['tight twins, one replaced by a named one', ['T', 'T', 'T'], ['T', 'N', 'T'], false, [[0], [1], [2]]],
	])('%s', (_what, before, after, spaced, yes) => {
		const app = new App();
		const plugin = new Plugin(app);
		const then = note(before, spaced);
		app.vault.setFile('Note.md', note(after, spaced));
		const hosts = after.map((_x, i) => {
			const ctx = makeFakeContext(app, 'Note.md', i);
			return new ReadingModeBlockHost(plugin as any, ctx.el, ctx as any, 'ds-counter');
		});
		const lines = then.split('\n');
		const opens = lines.flatMap((l, i) => (l === '```ds-counter' ? [i] : []));
		const answers = opens.map((o) => {
			const position = { text: then, language: 'ds-counter', lineStart: o, lineEnd: o + 5, body: lines.slice(o + 1, o + 5).join('\n') };
			return hosts.flatMap((host, i) => (host.isDrawnFrom(position, null) ? [i] : []));
		});
		expect(answers).toEqual(yes);
	});
});

describe('#368: Space on a card that is redrawn before the key comes up', () => {
	test('Reading view, the card moved by its own save: one click on the same button, with `detail` 0', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		a.plus.click();
		await saved();
		added = [];
		spaceDown(a.plus);
		const b = await k.draw(); // the rebuild of the saved section: the card is moved into it
		a.ctx.addedChildren[0].unload();
		a.ctx.el.remove();
		expect(b.root).toBe(a.root);
		spaceUp();
		await settle();
		await saved();
		expect(added.map((e) => [e.target, e.detail])).toEqual([[a.plus, 0]]); // 0: a keyboard press (focusHandoff.ts), as the browser's own
		expect(k.values()).toEqual([12]);
	});

	test.each([
		['nothing has the focus (the redraw dropped it)', false],
		['the same button of the new card has it', true],
	])('Live Preview, the card replaced, %s: one click on the new button', async (_what, focusBack) => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		spaceDown(a.plus);
		const b = await k.replace(a);
		expect(document.activeElement).toBe(document.body);
		if (focusBack) b.plus.focus();
		spaceUp();
		await settle();
		await saved();
		expect(added.map((e) => e.target)).toEqual([b.plus]);
		expect(k.values()).toEqual([11]);
	});

	test("the key comes up before the card is back: it is waited for, and the click comes after the redraw's focus restore", async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		a.plus.click();
		await saved(); // the card's own write: the next section adopts it
		added = [];
		spaceDown(a.plus);
		const section = a.ctx.el;
		const b = await k.draw(0, null); // the saved section, built detached: the card is moved into it and remembers its focus
		expect(b.root).toBe(a.root);
		a.ctx.addedChildren[0].unload();
		section.remove();
		expect(document.activeElement).toBe(document.body);
		spaceUp();
		await settle(50);
		expect(added).toHaveLength(0);
		const focusAtClick: unknown[] = [];
		b.plus.addEventListener('click', () => focusAtClick.push(document.activeElement));
		k.leaf.appendChild(b.ctx.el);
		await settle(50);
		expect(added.map((e) => e.target)).toEqual([b.plus]);
		expect(focusAtClick).toEqual([b.plus]);
	});

	test('no card for 500 ms after the release: given up', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		spaceDown(a.plus);
		a.ctx.el.remove();
		a.ctx.addedChildren[0].unload();
		spaceUp();
		await settle(REDRAW_WAIT_MS + 20);
		await k.draw(0, k.leaf, 'too-late');
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test.each<[string, string]>([
		['a summary', 'summary'],
		['a checkbox', 'input[type="checkbox"]'],
		['a radio button', 'input[type="radio"]'],
	])('%s is clicked by the browser at key up too, and is carried', async (_what, selector) => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		const add = (root: HTMLElement): HTMLElement => {
			const box = root.appendChild(document.createElement('div'));
			box.innerHTML = '<details><summary tabindex="0">More</summary></details><input type="checkbox"><input type="radio">';
			return box.querySelector<HTMLElement>(selector)!;
		};
		spaceDown(add(a.root));
		const b = await k.replace(a);
		const next = add(b.root);
		spaceUp();
		await settle(REDRAW_WAIT_MS);
		expect(added.map((e) => e.target)).toEqual([next]);
	});

	test.each<[string, KeyboardEventInit, (plus: HTMLButtonElement) => HTMLElement]>([
		['a key repeat', { repeat: true }, (p) => p],
		['Ctrl', { ctrlKey: true }, (p) => p],
		['Alt', { altKey: true }, (p) => p],
		['Meta', { metaKey: true }, (p) => p],
		['Enter, which clicks at the key down', { key: 'Enter' }, (p) => p],
		['a disabled button', {}, (p) => ((p.disabled = true), p)],
		['a text box', {}, (p) => p.parentElement!.appendChild(Object.assign(document.createElement('input'), { type: 'text' }))],
		['a control with a role of its own, no button (it acts in its own key handler)', {}, (p) => {
			const bar = p.parentElement!.appendChild(document.createElement('div'));
			bar.setAttribute('role', 'button');
			bar.tabIndex = 0;
			return bar;
		}],
	])('not tracked: %s', async (_what, init, arrange) => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		const target = arrange(a.plus);
		target.focus();
		key(target, 'keydown', init);
		const b = await k.replace(a);
		if (target !== a.plus) b.plus.parentElement!.appendChild(target.cloneNode() as HTMLElement);
		spaceUp(); // the release that would deliver the click were the press tracked
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('Shift+Space is Space', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		spaceDown(a.plus, { shiftKey: true });
		const b = await k.replace(a);
		spaceUp({ shiftKey: true });
		await settle();
		expect(added.map((e) => e.target)).toEqual([b.plus]);
	});

	test('a key handler of the control that runs after the tracker prevented the key down (it acted then): no click', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		a.plus.addEventListener('keydown', (e) => e.preventDefault());
		spaceDown(a.plus);
		await k.replace(a);
		spaceUp();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test("the browser's own click, on the new button a key repeat armed: nothing added", async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		spaceDown(a.plus);
		const b = await k.replace(a);
		spaceDown(b.plus, { repeat: true });
		spaceUp();
		browserClick(b.plus);
		await settle(REDRAW_WAIT_MS);
		await saved();
		expect(added).toHaveLength(0);
		expect(k.values()).toEqual([11]);
	});

	test('a key repeat on the new button, with no click from the browser: still one click', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		spaceDown(a.plus);
		const b = await k.replace(a);
		spaceDown(b.plus, { repeat: true });
		spaceDown(b.plus, { repeat: true });
		spaceUp();
		await settle();
		expect(added.map((e) => e.target)).toEqual([b.plus]);
	});

	test('nothing redrawn: the tracker adds nothing', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		spaceDown(a.plus);
		spaceUp();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('a modifier key, the key up of another key, or a blur of the button ends nothing', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		spaceDown(a.plus);
		for (const name of ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock']) key(a.plus, 'keydown', { key: name });
		key(a.plus, 'keyup', { key: 'Shift' });
		a.plus.blur();
		const b = await k.replace(a);
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0); // Space is still down
		spaceUp();
		await settle();
		expect(added.map((e) => e.target)).toEqual([b.plus]);
	});

	test.each<[string, (b: HTMLElement) => void]>([
		['Tab', (p) => void key(p, 'keydown', { key: 'Tab' })],
		['a letter', (p) => void key(p, 'keydown', { key: 'a' })],
		['Escape', (p) => void key(p, 'keydown', { key: 'Escape' })],
		['another key held down', (p) => void key(p, 'keydown', { key: 'ArrowDown', repeat: true })],
		['a pointer press', () => pointer(document.body, 'pointerdown')],
		['the window losing focus', () => void window.dispatchEvent(new Event('blur'))],
	])('%s during the press: no click', async (_what, during) => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		spaceDown(a.plus);
		const b = await k.replace(a);
		during(b.plus);
		b.plus.focus();
		spaceUp();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test.each<[string, (k: Awaited<ReturnType<typeof setup>>, next: HTMLElement) => void]>([
		['on another button of the card', (_k, next) => next.parentElement!.parentElement!.querySelector<HTMLElement>('button[aria-label^="Decrease"]')!.focus()],
		['in an input outside the card', (k) => k.leaf.appendChild(document.createElement('input')).focus()],
		['on the same button of another block', (k) => k.leaf.querySelectorAll<HTMLElement>('button[aria-label^="Increase"]')[1].focus()],
		[
			'moved to the same button of another block and gone again',
			(k) => {
				const other = k.leaf.querySelectorAll<HTMLElement>('button[aria-label^="Increase"]')[1];
				other.focus();
				other.blur();
			},
		],
		[
			'moved to another button of the card that was then redrawn',
			(_k, next) => next.parentElement!.parentElement!.querySelector<HTMLElement>('button[aria-label^="Decrease"]')!.focus(),
		],
	])('the focus is %s: no click', async (what, move) => {
		const k = await setup(NOTE(COUNTER('Twin'), COUNTER('Twin')));
		const a = await k.draw(0);
		await k.draw(1);
		spaceDown(a.plus);
		// the pressed block is drawn anew above the other one
		const b = await k.replace(a, 0);
		move(k, b.plus);
		if (what.endsWith('then redrawn')) await k.replace(b, 0);
		spaceUp();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('the focus goes to an input after the key up, before the card is back: no click', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		spaceDown(a.plus);
		a.ctx.el.remove();
		spaceUp();
		await settle(50); // the card is still waited for
		k.leaf.appendChild(document.createElement('input')).focus();
		k.leaf.appendChild(a.ctx.el);
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test.each([
		['nothing has the focus: the click goes to the pressed block', false, 1],
		['the pressed node has the focus again, on the other block: no click', true, 0],
	])('the pressed node, still in the page, now draws an identical block, %s', async (_what, focusOld, clicks) => {
		const k = await setup(NOTE(COUNTER('Twin'), COUNTER('Twin'), COUNTER('Twin')));
		const cards = [await k.draw(0), await k.draw(1), await k.draw(2)];
		spaceDown(cards[1].plus);
		// Obsidian hands the pressed card's element to the third block and draws the second one anew.
		const third = makeFakeContext(k.app, 'Note.md', 2);
		cards[2].ctx.el.replaceWith(third.el);
		k.registry.liveEntries().find((e) => e.root === cards[1].root)!.host.rebind(third.el, third as any);
		third.el.appendChild(cards[1].root);
		const second = await k.draw(1, null, 'lp-twin');
		cards[1].ctx.el.replaceWith(second.ctx.el);
		if (focusOld) cards[1].plus.focus();
		spaceUp();
		await settle(REDRAW_WAIT_MS);
		expect(added.map((e) => e.target)).toEqual(clicks ? [second.plus] : []);
	});

	test.each<[string, (root: HTMLElement, plus: HTMLButtonElement) => void]>([
		['the button there now is disabled', (_r, p) => (p.disabled = true)],
		['the control there now says something else', (_r, p) => p.setAttribute('aria-expanded', 'true')],
		['the control is in another row', (_r, p) => p.parentElement!.setAttribute('data-hero', 'two')],
		['the card shows something else', (r) => void r.appendChild(Object.assign(document.createElement('p'), { textContent: 'other words' }))],
	])('%s: no click', async (_what, change) => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		spaceDown(a.plus);
		const b = await k.replace(a);
		change(b.root, b.plus);
		spaceUp();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});

	test('the focus restored to the pressed node, the card then drawn anew and nothing focused: one click', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		spaceDown(a.plus);
		a.plus.blur();
		a.plus.focus(); // a redraw's focus restore (adoptView.ts) on the pressed node
		const b = await k.replace(a);
		expect(document.activeElement).toBe(document.body);
		spaceUp();
		await settle();
		expect(added.map((e) => e.target)).toEqual([b.plus]);
	});

	test('the pressed block gone, an identical one left: no click', async () => {
		const k = await setup(NOTE(COUNTER('Twin'), COUNTER('Twin')));
		const a = await k.draw(0);
		const other = await k.draw(1);
		spaceDown(a.plus);
		k.app.vault.setFile('Note.md', NOTE(COUNTER('Twin')));
		a.ctx.el.remove();
		a.ctx.addedChildren[0].unload();
		spaceUp();
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
		expect(other.root.isConnected).toBe(true);
	});
});

/** Press `el` with the mouse or Space; `up` releases it with `next` under the pointer, or (Space) wherever the focus is. */
const BOTH: Array<[string, (el: HTMLElement) => void, (next: HTMLElement) => void]> = [
	['the mouse', (el) => press(el), (next) => ((under = next), release())],
	['Space', (el) => spaceDown(el), () => spaceUp()],
];

describe.each(BOTH)('#368: a header or tab of a card drawn anew, with %s', (_input, down, up) => {
	// `aria-controls` names the region by an id that is new at every mount (kit/collapsible.ts, kit/tabs.ts)
	const INIT = NOTE('```ds-initiative\nheroes:\n  - name: Al\n    max_stamina: 30\nenemy_groups:\n  - name: Ogres\n    creatures:\n      - name: Ogre\n        max_stamina: 60\n        amount: 1\nmalice:\n  value: 1\n```');
	const TALK = NOTE('```ds-negotiation-tracker\nname: Talk\ninitial_patience: 3\ncurrent_patience: 3\ninitial_interest: 2\ncurrent_interest: 2\nmotivations:\n  - name: Peace\n    reason: life\npitfalls:\n  - name: Greed\n    reason: gold\n```');
	const HEADERS: Array<[string, string, string]> = [
		['the Malice log header', INIT, '[data-dse-control="init.malice.log"]'],
		['a negotiation tab', TALK, '[data-dse-control="negotiation.tab.learn-more"]'],
	];

	async function redrawn(note: string, selector: string) {
		const k = await setup(note);
		const a = await k.draw();
		const pressed = a.root.querySelector<HTMLElement>(selector)!;
		down(pressed);
		const b = await k.replace(a);
		const next = b.root.querySelector<HTMLElement>(selector)!;
		expect(next.getAttribute('aria-controls')).not.toBe(pressed.getAttribute('aria-controls'));
		return { b, next };
	}

	test.each(HEADERS)('%s: one click', async (_what, note, selector) => {
		const { next } = await redrawn(note, selector);
		up(next);
		await settle(REDRAW_WAIT_MS);
		expect(added.map((e) => e.target)).toEqual([next]);
	});

	test.each(HEADERS)('%s, another one in its place: no click', async (_what, note, selector) => {
		const { next } = await redrawn(note, selector);
		next.setAttribute('data-dse-control', 'another');
		up(next);
		await settle(REDRAW_WAIT_MS);
		expect(added).toHaveLength(0);
	});
});

describe.each(BOTH)('#368: a `summary` across a redraw, with %s', (_input, down, up) => {
	const details = (root: HTMLElement, open: boolean): HTMLElement => {
		const d = root.appendChild(document.createElement('details'));
		d.open = open;
		d.innerHTML = '<summary tabindex="0">More</summary>words';
		return d.querySelector('summary')!;
	};

	test.each([
		['open at the press, closed by the redraw: the click would open what was to be closed', true, false, 0],
		['closed at the press, open on the new card: the click would close what was to be opened', false, true, 0],
		['open at the press and on the new card: one click', true, true, 1],
		['closed at the press and on the new card: one click', false, false, 1],
	])('%s', async (_what, before, after, clicks) => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		down(details(a.root, before));
		const b = await k.replace(a);
		const next = details(b.root, after);
		up(next);
		await settle(REDRAW_WAIT_MS);
		expect(added.map((e) => e.target)).toEqual(clicks ? [next] : []);
	});

	test('another `<details>` of the card, closed by the redraw, has no say in a press on +', async () => {
		const k = await setup(NOTE(COUNTER()));
		const a = await k.draw();
		details(a.root, true);
		down(a.plus);
		const b = await k.replace(a);
		details(b.root, false);
		up(b.plus);
		await settle(REDRAW_WAIT_MS);
		expect(added.map((e) => e.target)).toEqual([b.plus]);
	});
});
