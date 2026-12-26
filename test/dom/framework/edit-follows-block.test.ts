// GH #367 -- an edit follows its block. Another card's save (or this block's own earlier one) makes Obsidian draw a block again from a note that does
// not hold the card's unsaved edit yet; the next card must start from that edit, and it must never reach another block or undo an outside edit.
//
// The harness is a small stand-in for Obsidian's renderer (as in twin-reuse.test.ts): a "section" is a plain fenced block or a whole callout, and a
// rebuild decides which elements are reused, which get the processor, and which are thrown away. `lp` draws like Live Preview: each widget has its own
// docId, lives in `.cm-content`, and the old one is destroyed BEFORE the new one is drawn. `hold()` keeps every write from landing until `release()`.
import { registerFrameworkElements } from '../../../src/framework/registerFrameworkElements';
import { ElementPipeline } from '../../../src/framework/pipeline';
import { createElementRegistry } from '../../../src/framework/registry';
import { ReadingModeBlockHost } from '../../../src/framework/host/ReadingModeBlockHost';
import { counterElement } from '../../../src/elements/counter/definition';
import { staminaBarElement } from '../../../src/elements/stamina-bar/definition';
import { initiativeElement } from '../../../src/elements/initiative/definition';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import * as FormModal from '../../../src/authoring/FormModal';
import { resetDroppedWriteNotices } from '../../../src/framework/host/droppedWriteNotice';
import { App, Notice, Plugin, makeFakeContext } from '../../mocks/obsidian';
import { FRAMEWORK_V2_DEPENDENCY_SCHEMAS } from 'main';
import { makeEnv } from './_adoptionEnv';

const PATH = 'Note.md';
const counter = (value: number, name = 'Twin'): string => `\`\`\`ds-counter\nname: ${name}\ncurrent_value: ${value}\nmax_value: 20\nmin_value: 0\n\`\`\``;
const stamina = (): string => '```ds-stamina\nmax_stamina: 20\ncurrent_stamina: 10\nrecoveries: 5\nrecoveries_max: 8\n```';
const initiative = (): string =>
	'```ds-initiative\nname: Fight\nheroes:\n  - name: Frodo\n    max_stamina: 20\nenemy_groups:\n  - name: G\n    creatures:\n      - name: Orc\n        max_stamina: 10\n        amount: 1\nmalice:\n  value: 5\n```';
const noteOf = (...blocks: string[]): string => `# N\n\n${blocks.join('\n\n')}\n`;
/** One callout holding `blocks`. */
const calloutOf = (...blocks: string[]): string =>
	['[!note] Camp', ...blocks.join('\n\n').split('\n')].map((l) => (l === '' ? '>' : `> ${l}`)).join('\n');

/** The note's sections: a plain fenced block, or a whole callout with the blocks inside it. */
interface Section {
	lineStart: number;
	lineEnd: number;
	callout: boolean;
	blocks: Array<{ alias: string; body: string }>;
}
function sectionsOf(text: string): Section[] {
	const lines = text.split('\n');
	const out: Section[] = [];
	for (let i = 0; i < lines.length; i++) {
		const callout = lines[i].startsWith('>');
		if (!callout && !lines[i].startsWith('```ds-')) continue;
		let end = i;
		if (callout) while (end + 1 < lines.length && lines[end + 1].startsWith('>')) end++;
		else while (lines[end + 1] !== '```') end++;
		if (!callout) end++;
		const own = lines.slice(i, end + 1).map((l) => (callout ? l.replace(/^> ?/, '') : l));
		const blocks: Section['blocks'] = [];
		for (let n = 0; n < own.length; n++) {
			const open = /^```(ds-[\w-]+)$/.exec(own[n]);
			if (!open) continue;
			const close = own.indexOf('```', n + 1);
			blocks.push({ alias: open[1], body: own.slice(n + 1, close).join('\n') });
			n = close;
		}
		out.push({ lineStart: i, lineEnd: end, callout, blocks });
		i = end;
	}
	return out;
}

type Ctx = ReturnType<typeof makeFakeContext>;
/** A drawn section: its element (`box`) and the processor context of each of its blocks. */
interface Unit {
	box: HTMLElement;
	ctxs: Ctx[];
	els: HTMLElement[];
}

interface Options {
	lp?: boolean;
	embed?: boolean;
	adoption?: boolean;
	pencil?: boolean;
}

async function setup(note: string, options: Options = {}) {
	const { deps, app, plugin } = makeEnv();
	for (const { id, schema } of FRAMEWORK_V2_DEPENDENCY_SCHEMAS) deps.validation.addDependencySchema(id, schema);
	if (options.pencil) await deps.prefs.set('authoringControls', true);
	app.vault.setFile(PATH, note);
	plugin.load();
	const elements = createElementRegistry();
	[counterElement, staminaBarElement, initiativeElement].forEach((e) => elements.register(e as never));
	const registry = registerFrameworkElements(plugin as any, { registry: elements, pipeline: new ElementPipeline(deps) }, { viewAdoption: options.adoption ?? true });

	// The write gate: while `holding`, a write waits before it reaches the note.
	const real = app.vault.process.bind(app.vault);
	let holding = false;
	const held: Array<(refused: boolean) => void> = [];
	app.vault.process = async (file, fn) => {
		if (holding && (await new Promise<boolean>((go) => held.push(go)))) {
			fn(app.vault.getContent(file.path)!); // the host has made its change to the text, and the disk then refuses it
			throw new Error('disk refused');
		}
		return real(file, fn);
	};

	const at = new Map<HTMLElement, number>(); // element -> the section index it sits on now
	let docs = 0;
	const pane = (parent: HTMLElement = document.body): HTMLElement => {
		const leaf = parent.createDiv({ cls: 'workspace-leaf' });
		if (options.lp) return leaf.createDiv({ cls: 'cm-content' });
		return options.embed ? leaf.createDiv({ cls: 'markdown-embed' }) : leaf;
	};
	const container = pane();

	function ctxAt(index: number, docId?: string): Ctx {
		const ctx = makeFakeContext(app, PATH, index);
		(ctx as { docId: string }).docId = docId ?? (options.lp ? `lp-${docs++}` : `doc-${PATH}`);
		ctx.getSectionInfo = (el) => {
			const i = at.get(el);
			if (i === undefined) return null;
			const text = app.vault.getContent(PATH)!;
			const section = sectionsOf(text)[i];
			return section ? { text, lineStart: section.lineStart, lineEnd: section.lineEnd } : null;
		};
		const addChild = ctx.addChild.bind(ctx);
		ctx.addChild = (child) => {
			addChild(child);
			child.load(); // the section is on screen, so a child added to it loads at once
		};
		at.set(ctx.el, index);
		return ctx;
	}

	/** Draw section `index`. Live Preview puts the widget in the editor before the processor runs; Reading view draws it detached. */
	async function draw(index: number, into: HTMLElement = container, docId?: string): Promise<Unit> {
		const section = sectionsOf(app.vault.getContent(PATH)!)[index];
		const box = document.createElement('div');
		if (section.callout) box.className = 'callout';
		if (options.lp) box.className = 'cm-embed-block';
		const ctxs: Ctx[] = [];
		const els: HTMLElement[] = [];
		if (options.lp) into.appendChild(box);
		for (const block of section.blocks) {
			const ctx = ctxAt(index, docId);
			ctx.el.classList.add(`block-language-${block.alias}`);
			box.appendChild(ctx.el);
			ctxs.push(ctx);
			els.push(ctx.el);
			await plugin.registeredProcessors.get(block.alias)!(block.body, ctx.el, ctx as any);
		}
		return { box, ctxs, els };
	}

	const settle = (): Promise<void> => jest.advanceTimersByTimeAsync(0) as unknown as Promise<void>;
	const tick = (): Promise<void> => jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS) as unknown as Promise<void>;

	async function paint(into: HTMLElement = container, docId?: string): Promise<Unit[]> {
		const units: Unit[] = [];
		for (let i = 0; i < sectionsOf(app.vault.getContent(PATH)!).length; i++) {
			const unit = await draw(i, into, docId);
			into.appendChild(unit.box);
			units.push(unit);
		}
		return units;
	}
	const unload = (unit: Unit): void => {
		unit.ctxs.forEach((c) => {
			at.delete(c.el);
			c.addedChildren.forEach((child) => child.unload());
		});
	};
	/** Reading view's rebuild: `plan[i]` says how section i is drawn now; `discarded` elements have no section any more. */
	async function rebuild(plan: Array<'fresh' | Unit>, discarded: Unit[] = []): Promise<Unit[]> {
		plan.forEach((slot, i) => slot !== 'fresh' && slot.ctxs.forEach((c) => at.set(c.el, i)));
		discarded.forEach((u) => u.ctxs.forEach((c) => at.delete(c.el)));
		const out: Unit[] = [];
		for (let i = 0; i < plan.length; i++) out.push(plan[i] === 'fresh' ? await draw(i) : (plan[i] as Unit));
		container.replaceChildren(...out.map((u) => u.box));
		discarded.forEach(unload);
		await settle();
		return out;
	}
	/** Live Preview's redraw: the given widgets are destroyed first, then drawn again from the note. */
	async function redrawLp(units: Unit[], indices: number[]): Promise<Unit[]> {
		units.forEach((u) => {
			u.box.remove();
			unload(u);
		});
		const out: Unit[] = [];
		for (const i of indices) out.push(await draw(i));
		await settle();
		return out;
	}

	const INC = 'button[aria-label^="Increase"]';
	const click = (el: HTMLElement, times = 1): void => {
		for (let i = 0; i < times; i++) el.querySelector<HTMLElement>(INC)!.click();
	};
	const press = (el: HTMLElement, label: string): void => el.querySelector<HTMLElement>(`button[aria-label="${label}"]`)!.click();
	const shown = (el: HTMLElement): string => (el.querySelector('.dse-counter__value') as HTMLInputElement | null)?.value ?? '';
	const malice = (el: HTMLElement): string => el.querySelector('.dse-init__malice-value')!.textContent ?? '';
	const numbers = (key: string): number[] => [...app.vault.getContent(PATH)!.matchAll(new RegExp(`\\b${key}: (\\d+)`, 'g'))].map((m) => Number(m[1]));
	const values = (): number[] => numbers('current_value');
	const edit = (from: string, to: string): void => void app.vault.setFile(PATH, app.vault.getContent(PATH)!.replace(from, to));
	const entryOf = (el: HTMLElement) => registry.liveEntries().find((e) => e.root === el.firstElementChild)!;
	return {
		app,
		plugin,
		registry,
		deps,
		container,
		pane,
		draw,
		paint,
		rebuild,
		redrawLp,
		unload,
		ctxAt,
		at,
		click,
		press,
		shown,
		malice,
		numbers,
		values,
		edit,
		entryOf,
		tick,
		settle,
		hold: (): void => void (holding = true),
		release: async (): Promise<void> => {
			holding = false;
			held.splice(0).forEach((go) => go(false));
			await settle();
		},
		/** The held writes fail: the disk refuses them. */
		fail: async (): Promise<void> => {
			holding = false;
			held.splice(0).forEach((go) => go(true));
			await settle();
		},
		writes: (): number => app.vault.modifyCalls.length,
		leaving: (): number => (registry as unknown as { leaving: Set<unknown> }).leaving.size,
	};
}

const dropped = (): string[] => (Notice.notices as unknown[]).map(String).filter((n) => n.includes('changed on disk'));

beforeEach(() => {
	jest.useFakeTimers();
	jest.spyOn(console, 'error').mockImplementation(() => undefined);
	(Notice.notices as unknown[]).length = 0;
	resetDroppedWriteNotices();
});
afterEach(() => {
	jest.useRealTimers();
	jest.restoreAllMocks();
	document.body.replaceChildren();
});

/** Writes one at a time. `slow` ones have changed the text (the host knows its new body) but reach the note only when let go: `step()` lets the oldest go. */
function gate(t: Awaited<ReturnType<typeof setup>>) {
	const app = t.app;
	let chain: Promise<unknown> = Promise.resolve();
	const held: Array<() => void> = [];
	const g = { slow: false, before: false, step: async (): Promise<void> => { held.shift()!(); await t.settle(); }, held };
	app.vault.process = ((file: any, fn: (s: string) => string) => {
		const run = async (): Promise<string> => {
			if (g.before) await new Promise<void>((go) => held.push(go)); // waits for its turn: the host does not know the new body yet
			const next = fn(app.vault.getContent(file.path)!);
			if (g.slow) await new Promise<void>((go) => held.push(go));
			app.vault.setFile(file.path, next);
			return next;
		};
		const p = chain.then(run, run);
		chain = p.catch(() => undefined);
		return p;
	}) as never;
	return g;
}

describe('GH #367 rule 9: an edit of a block deleted outside never reaches its identical twin', () => {
	test('three identical counters, B deleted outside before its write, its card now on C, one more click: nothing of B reaches C', async () => {
		const t = await setup(noteOf(counter(5), counter(5), counter(5)));
		const [a, b, c] = await t.paint();
		t.hold();
		t.click(b.els[0]);
		await t.tick(); // B's write is on its way
		t.edit(noteOf(counter(5), counter(5), counter(5)), noteOf(counter(5), counter(5))); // B is deleted outside
		// Obsidian: two identical sections left, the first two elements are reused; B's card now sits on C's block.
		await t.rebuild([a, b], [c]);
		t.click(b.els[0]); // one more click, on the card that was B's
		await t.tick();
		await t.release();
		await t.tick();

		expect(t.values()).toEqual([5, 5]);
		expect(dropped()).toHaveLength(1);
		expect(t.shown(b.els[0])).toBe('5'); // drawn again from C's own block
	});
});

describe('GH #367: an edit in its debounce, or on its way, survives the neighbour\'s redraw (rules 1 to 3)', () => {
	test.each([
		['two identical counters', {}],
		['two identical counters in an embed', { embed: true }],
	])('%s: B shows its unsaved number at once, and every click is in the note', async (_name, options) => {
		const t = await setup(noteOf(counter(5), counter(5)), options);
		const [a, b] = await t.paint();
		t.click(a.els[0]);
		await t.tick();
		expect(t.values()).toEqual([6, 5]);
		const card = b.els[0].firstElementChild;
		t.click(b.els[0], 3); // still waiting out its debounce
		// Obsidian: A's section is new, B's has A's old text, so it takes A's old element; B's element is dropped.
		const [top, bottom] = await t.rebuild(['fresh', a], [b]);

		expect([t.shown(top.els[0]), t.shown(bottom.els[0])]).toEqual(['6', '8']); // never 5
		expect(bottom.els[0].firstElementChild).toBe(card);
		await t.tick();
		t.click(bottom.els[0]);
		await t.tick();
		expect(t.values()).toEqual([6, 9]);
		expect(dropped()).toEqual([]);
	});

	test('two different counters in one callout: the callout is drawn again and Y keeps its unsaved clicks', async () => {
		const t = await setup(noteOf(calloutOf(counter(5, 'X'), counter(3, 'Y'))));
		const [camp] = await t.paint();
		t.click(camp.els[0]);
		await t.tick();
		t.click(camp.els[1], 2);
		const [next] = await t.rebuild(['fresh'], [camp]);

		expect(next.els.map(t.shown)).toEqual(['6', '5']);
		await t.tick();
		expect(t.values()).toEqual([6, 5]);
	});

	test('Live Preview, two identical counters: the old widget is destroyed first and the new card is built from the unsaved body', async () => {
		const t = await setup(noteOf(counter(5), counter(5)), { lp: true });
		const [a, b] = await t.paint();
		t.click(a.els[0]);
		await t.tick();
		t.click(b.els[0], 2);
		const [top, bottom] = await t.redrawLp([a, b], [0, 1]);

		expect([t.shown(top.els[0]), t.shown(bottom.els[0])]).toEqual(['6', '7']);
		t.click(bottom.els[0]);
		await t.tick();
		expect(t.values()).toEqual([6, 8]);
		expect(dropped()).toEqual([]);
	});

	test('Live Preview, one card alone: its own save redraws it while a later click waits out the debounce', async () => {
		const t = await setup(noteOf(counter(5)), { lp: true });
		const [a] = await t.paint();
		t.click(a.els[0]);
		await t.tick(); // the first click is written
		t.click(a.els[0]); // a second one, before Obsidian has drawn the block again
		const [next] = await t.redrawLp([a], [0]);

		expect(t.shown(next.els[0])).toBe('7');
		expect(t.values()).toEqual([7]);
	});

	test('a write that is running when the redraw comes: the new card shows the number on its way, and B is written once (rule 6)', async () => {
		const t = await setup(noteOf(counter(5), counter(5)), { lp: true });
		const [a, b] = await t.paint();
		t.click(a.els[0]);
		await t.tick();
		t.hold();
		t.click(b.els[0]);
		await t.tick(); // B's write has started and has not landed
		const [next] = await t.redrawLp([b], [1]);
		expect(t.values()).toEqual([6, 5]);
		expect(t.shown(next.els[0])).toBe('6');
		const before = t.writes();
		await t.release();
		await t.tick();

		expect(t.values()).toEqual([6, 6]);
		expect(t.writes() - before).toBe(1); // the old card writes it, the new one never does
	});

	test('a write that has landed but is not drawn yet: the next click goes to the card\'s own block, not to the twin that reads what it wrote', async () => {
		const t = await setup(noteOf(calloutOf(counter(6), counter(5))));
		const [camp] = await t.paint();
		const [, b] = camp.els;
		// Obsidian has not drawn the callout again yet: its section still reads as before the click.
		const info = camp.ctxs[1].getSectionInfo(b)!;
		t.click(b);
		await t.tick(); // 6, 6: B now reads as A does in the old section
		camp.ctxs[1].getSectionInfo = () => info;
		const lines = t.app.vault.getContent(PATH)!.split('\n');
		const second = lines.lastIndexOf('> ```ds-counter');
		expect(t.entryOf(b).host.getBlockInfo()!.lineStart).toBe(second); // not the twin's, the only block holding what B wrote
		t.click(b);
		await t.tick();

		expect(t.values()).toEqual([6, 7]);
		expect(dropped()).toEqual([]);
	});
});

describe('GH #367 rules 4, 5 and 12: which card gets which block', () => {
	test('three identical counters: B\'s card returns to B, and C shows its own number', async () => {
		const t = await setup(noteOf(counter(5), counter(5), counter(5)));
		const [a, b, c] = await t.paint();
		t.click(a.els[0]);
		await t.tick();
		const card = b.els[0].firstElementChild;
		t.click(b.els[0], 2);
		// Obsidian: [A', A, A]: B's place takes A's old element, C's takes B's (with B's live card in it).
		const out = await t.rebuild(['fresh', a, b], [c]);

		expect(out.map((u) => t.shown(u.els[0]))).toEqual(['6', '7', '5']);
		expect(out[1].els[0].firstElementChild).toBe(card);
		expect(out.map((u) => u.els[0].children.length)).toEqual([1, 1, 1]);
		expect(t.values()).toEqual([6, 7, 5]); // and it was written at once
	});

	test('three identical counters, C\'s element off the page when B\'s card leaves it (a scrolled-away section): C still gets a card', async () => {
		const t = await setup(noteOf(counter(5), counter(5), counter(5)));
		const [a, b, c] = await t.paint();
		t.click(a.els[0]);
		await t.tick();
		t.click(b.els[0]);
		b.box.remove(); // Reading view takes a scrolled-away section off the page and puts it back later
		const out = await t.rebuild(['fresh', a, b], [c]);

		expect(out.map((u) => t.shown(u.els[0]))).toEqual(['6', '6', '5']);
	});

	test('three identical counters, B\'s card left on C by a redraw with no processor call for it: reconcile gives B\'s block a card with the edit', async () => {
		const t = await setup(noteOf(counter(5), counter(5), counter(5), counter(5, 'D')));
		const [a, b, c, d] = await t.paint();
		t.click(b.els[0], 2); // B's edit, not written yet
		// A card without edits (A's element) now sits on B's block, and B's card on C's: no processor runs for either; only D is drawn again.
		const out = await t.rebuild([c, a, b, 'fresh'], [d]);

		expect(out.map((u) => t.shown(u.els[0]))).toEqual(['5', '7', '5', '5']);
		await t.tick();
		expect(t.values()).toEqual([5, 7, 5, 5]);
	});

	test('two identical counters in one callout, both written to the same number: a click on B after the redraw never reaches A', async () => {
		const t = await setup(noteOf(calloutOf(counter(5), counter(5))));
		const [camp] = await t.paint();
		t.click(camp.els[0]);
		await t.tick();
		t.click(camp.els[1]);
		await t.tick(); // both written: 6, 6, and both cards still hold their claim ticket
		expect(t.values()).toEqual([6, 6]);
		t.click(camp.els[1]); // another edit of B before the callout is drawn again
		const [next] = await t.rebuild(['fresh'], [camp]);

		expect(next.els.map(t.shown)).toEqual(['6', '7']);
		await t.tick();
		t.click(next.els[1]);
		await t.tick();
		expect(t.values()).toEqual([6, 8]);
	});

	test('a twin inserted above in the same redraw: the writer\'s card is still claimed and the inserted block shows its own number', async () => {
		const t = await setup(noteOf(counter(5), counter(9, 'Other')));
		const [a, other] = await t.paint();
		const card = a.els[0].firstElementChild;
		t.click(a.els[0]);
		await t.tick(); // written: 6
		t.edit('# N\n\n', `# N\n\n${counter(5)}\n\n`); // an outside edit inserts a block above that reads as A did
		// Obsidian: the inserted block reads as A's old section, so it takes A's old element (no processor call); A's new text is drawn fresh.
		const [inserted, written] = await t.rebuild([a, 'fresh', other]);
		expect(written.els[0].firstElementChild).toBe(card);
		expect(t.registry.stats.claims).toBe(1);
		expect([t.shown(inserted.els[0]), t.shown(written.els[0])]).toEqual(['5', '6']);
	});
});

describe('GH #367: saves that are still on their way', () => {
	test('a card whose write is still on its way is not given the twin that reads the same: clicks on A stay in A', async () => {
		const t = await setup(noteOf(counter(5), counter(5)));
		const g = gate(t);
		const [a, b] = await t.paint();
		t.click(b.els[0]);
		await t.tick(); // B: 6
		t.click(a.els[0], 2);
		await t.tick(); // A: 7
		g.slow = true;
		t.click(b.els[0]);
		await t.tick(); // B: 7, on its way
		expect(t.values()).toEqual([7, 6]); // what Obsidian read before B's second write
		const [top] = await t.rebuild(['fresh', 'fresh'], [a, b]);
		t.click(top.els[0], 2); // the user clicks A
		await t.tick();
		g.slow = false;
		await g.step();
		await t.tick();
		await t.tick();
		expect(t.values()).toEqual([9, 7]);
	});

	test('Live Preview, every save slow: the second hand-over still starts from the latest edit', async () => {
		const t = await setup(noteOf(counter(5), counter(5, 'Other')), { lp: true });
		const g = gate(t);
		const [, b] = await t.paint();
		g.before = true;
		t.click(b.els[0]);
		await t.tick(); // 6 on its way
		t.click(b.els[0]);
		await t.tick(); // 7 waits for it
		t.click(b.els[0]); // 8, in its debounce
		await g.step(); // 6 lands
		const [v2] = await t.redrawLp([b], [1]);
		expect(t.shown(v2.els[0])).toBe('8');
		t.click(v2.els[0]); // 9
		await g.step(); // 7 lands
		expect(t.values()).toEqual([5, 7]);
		const [v3] = await t.redrawLp([v2], [1]);
		expect(t.shown(v3.els[0])).toBe('9');
	});
});

describe('GH #367 rules 7, 8, 11 and 17: a write that does not land', () => {
	test('refused because of an outside edit: a Notice, the outside text stays, and the new card shows the note', async () => {
		const t = await setup(noteOf(counter(5), counter(5)), { lp: true });
		const [, b] = await t.paint();
		t.hold();
		t.click(b.els[0]);
		await t.tick();
		const [next] = await t.redrawLp([b], [1]);
		expect(t.shown(next.els[0])).toBe('6');
		t.edit('current_value: 5\nmax_value: 20\nmin_value: 0\n```\n', 'current_value: 5\nmax_value: 20\nmin_value: 0\n```\n'); // unchanged A
		const note = t.app.vault.getContent(PATH)!;
		t.app.vault.setFile(PATH, note.replace(/current_value: 5(?![\s\S]*current_value: 5)/, 'current_value: 9'));
		await t.release();
		await t.tick();

		expect(t.values()).toEqual([5, 9]);
		expect(dropped()).toHaveLength(1);
		expect(t.shown(next.els[0])).toBe('9');
		expect(t.leaving()).toBe(0);
	});

	test('refused by the disk on a card that stays: the known body is unchanged, and the next click saves both edits (rules 17 and 8)', async () => {
		const t = await setup(noteOf(counter(5)));
		const [a] = await t.paint();
		const body = t.entryOf(a.els[0]).host.lastKnownBody;
		t.hold();
		t.click(a.els[0]);
		await t.tick();
		await t.fail();
		expect(t.entryOf(a.els[0]).host.lastKnownBody).toBe(body);
		t.click(a.els[0]);
		await t.tick();

		expect(t.values()).toEqual([7]);
		expect(dropped()).toEqual([]);
	});

	test('refused by the disk after the card was replaced: the new card\'s own click carries the lost one', async () => {
		const t = await setup(noteOf(counter(5), counter(5)), { lp: true });
		const [, b] = await t.paint();
		t.hold();
		t.click(b.els[0]);
		await t.tick();
		const [next] = await t.redrawLp([b], [1]);
		t.click(next.els[0]); // the new card has an edit of its own when the old write fails
		await t.fail();
		await t.tick();

		expect(t.values()).toEqual([5, 7]);
		expect(dropped()).toEqual([]);
	});

	test('refused by the disk after the card was replaced, with no later edit: the new card is drawn again from the note', async () => {
		const t = await setup(noteOf(counter(5), counter(5)), { lp: true });
		const [, b] = await t.paint();
		t.hold();
		t.click(b.els[0]);
		await t.tick();
		const [next] = await t.redrawLp([b], [1]);
		expect(t.shown(next.els[0])).toBe('6');
		await t.fail();
		await t.tick();

		expect(t.shown(next.els[0])).toBe('5');
		expect(t.values()).toEqual([5, 5]);
	});

	test('a card off the page when its taken-over write fails is left as it is, not released with nothing in its place', async () => {
		const t = await setup(noteOf(counter(5), counter(5)), { lp: true });
		const [, b] = await t.paint();
		t.hold();
		t.click(b.els[0]);
		await t.tick();
		const [next] = await t.redrawLp([b], [1]);
		next.box.remove(); // Live Preview takes the widget off the page
		await t.fail();
		await t.tick();

		const entry = t.entryOf(next.els[0]);
		expect(entry).toBeDefined();
		expect(entry.released).toBe(false);
	});

	test('a card refused and then moved onto a twin shows the twin\'s own number', async () => {
		const t = await setup(noteOf(counter(5), counter(5), counter(5), counter(5, 'D')));
		const [a, b, c, d] = await t.paint();
		t.hold();
		t.click(b.els[0]);
		await t.tick();
		t.edit(noteOf(counter(5), counter(5), counter(5), counter(5, 'D')), noteOf(counter(5), counter(5), counter(5, 'D'))); // B deleted outside
		t.at.delete(b.els[0]); // not re-mapped yet
		await t.release();
		await t.tick();
		expect(dropped()).toHaveLength(1);
		// Now Obsidian hands B's element to the second block (C). Only D is drawn again, so only `reconcile` sees it.
		const out = await t.rebuild([a, b, 'fresh'], [c, d]);

		expect(out.map((u) => t.shown(u.els[0]))).toEqual(['5', '5', '5']);
		expect(t.values()).toEqual([5, 5, 5]);
	});
});

describe('GH #367 rules 10 and 16: when there is no hand-over', () => {
	test('the value was changed outside: the new card shows the outside value and the old write is refused', async () => {
		const t = await setup(noteOf(counter(5), counter(5)));
		const [a, b] = await t.paint();
		t.click(b.els[0]);
		const note = t.app.vault.getContent(PATH)!;
		t.app.vault.setFile(PATH, note.replace(/current_value: 5(?![\s\S]*current_value: 5)/, 'current_value: 9'));
		const [, bottom] = await t.rebuild([a, 'fresh'], [b]);
		await t.tick();

		expect(t.shown(bottom.els[0])).toBe('9');
		expect(t.values()).toEqual([5, 9]);
	});

	test('the two twins cannot be told apart (B deleted, C takes its place): C shows its own number', async () => {
		const t = await setup(noteOf(counter(5), counter(5), counter(5)));
		const [a, b, c] = await t.paint();
		t.click(b.els[0]);
		t.edit(noteOf(counter(5), counter(5), counter(5)), noteOf(counter(5), counter(5)));
		const [, second] = await t.rebuild([a, 'fresh'], [b, c]);
		await t.tick();

		expect(t.shown(second.els[0])).toBe('5');
		expect(t.values()).toEqual([5, 5]);
	});

	test('the new card is in another pane while the edited card is still on its block: the other pane shows the note', async () => {
		const t = await setup(noteOf(counter(5)));
		const [a] = await t.paint(t.container, 'doc-A');
		const other = t.pane();
		const [b] = await t.paint(other, 'doc-B');
		t.click(a.els[0]);
		const redrawn = await t.draw(0, other, 'doc-B');
		other.replaceChildren(redrawn.box);
		t.unload(b);
		await t.settle();

		expect([t.shown(a.els[0]), t.shown(redrawn.els[0])]).toEqual(['6', '5']);
		await t.tick();
		expect(t.values()).toEqual([6]);
	});

	test('the edited card is gone and the block is drawn in another pane: that pane shows the note', async () => {
		const t = await setup(noteOf(counter(5)));
		const [a] = await t.paint(t.container, 'doc-A');
		const other = t.pane();
		t.hold();
		t.click(a.els[0]);
		await t.tick(); // the write is on its way
		a.box.remove();
		t.unload(a); // pane A is closed
		const b = await t.draw(0, other, 'doc-B');
		other.appendChild(b.box);
		await t.settle();

		expect(t.shown(b.els[0])).toBe('5');
		await t.release();
		expect(t.values()).toEqual([6]);
	});

	test('a second copy of the block is drawn while the edited card is still on it: the card stays where it is', async () => {
		const t = await setup(noteOf(counter(5)));
		const [a] = await t.paint();
		const card = a.els[0].firstElementChild;
		t.click(a.els[0]);
		const copy = await t.draw(0);
		await t.settle();

		expect(a.els[0].firstElementChild).toBe(card);
		expect([t.shown(a.els[0]), t.shown(copy.els[0])]).toEqual(['6', '5']);
		await t.tick();
		expect(t.values()).toEqual([6]);
	});

	test('with view adoption off (data.json) there is no hand-over and no record of writes', async () => {
		const t = await setup(noteOf(counter(5), counter(5)), { adoption: false, lp: true });
		const [a, b] = await t.paint();
		t.click(a.els[0]);
		await t.tick();
		t.hold();
		t.click(b.els[0]);
		await t.tick();
		const [next] = await t.redrawLp([b], [1]);

		expect(t.shown(next.els[0])).toBe('5'); // the note as it is, as before
		const written = (t.entryOf(a.els[0]).host as unknown as { undrawn: unknown }).undrawn;
		expect(written).toBeNull();
		await t.release();
	});
});

describe('GH #367 rules 13 and 15: placement and forms', () => {
	test('a section that starts on the closing fence of the block above (a destroyed widget\'s old line numbers) does not take that line for the card\'s own fence', async () => {
		const app = new App();
		const drawn = noteOf(counter(5, 'A'), counter(7, 'B'));
		app.vault.setFile(PATH, drawn);
		const b = sectionsOf(drawn)[1];
		let section = { text: drawn, lineStart: b.lineStart, lineEnd: b.lineEnd };
		const el = document.createElement('div');
		const ctx = makeFakeContext(app, PATH);
		ctx.getSectionInfo = () => section;
		const host = new ReadingModeBlockHost(new Plugin(app) as never, el, ctx as never, 'ds-counter');
		host.setMountedBody(b.blocks[0].body);
		const moved = drawn.replace('# N\n\n', '# N\n\nadded\nlines\n');
		app.vault.setFile(PATH, moved);
		section = { ...section, text: moved }; // the old line numbers against the new text: lineStart is now A's closing fence
		expect(moved.split('\n')[section.lineStart]).toBe('```');
		host.notePersistIntent();

		expect(await host.replaceSource(b.blocks[0].body.replace('current_value: 7', 'current_value: 8'), { fromView: true })).toBe(true);
		expect([...app.vault.getContent(PATH)!.matchAll(/current_value: (\d+)/g)].map((m) => m[1])).toEqual(['5', '8']);
	});

	test('the edit form opened on a handed-over card starts from the new body and its Save lands', async () => {
		const t = await setup(noteOf(counter(5), counter(5)), { lp: true, pencil: true });
		const [, b] = await t.paint();
		t.hold();
		t.click(b.els[0]);
		await t.tick();
		const [next] = await t.redrawLp([b], [1]);
		let form: ReturnType<typeof FormModal.openFormEditor> | undefined;
		const open = jest.requireActual<typeof FormModal>('../../../src/authoring/FormModal').openFormEditor;
		jest.spyOn(FormModal, 'openFormEditor').mockImplementation((...args) => (form = open(...args)));
		next.els[0].querySelector<HTMLElement>('.dse-btn[aria-label^="Edit "]')!.click();
		const box = form!.body.querySelector<HTMLTextAreaElement>('textarea.dse-form__raw')!;
		expect(box.value).toContain('current_value: 6');

		box.value = box.value.replace('Twin', 'Renamed');
		box.dispatchEvent(new Event('input'));
		form!.body.parentElement!.querySelector<HTMLElement>('.dse-modal__footer .dse-btn--accent')!.click();
		await t.release(); // the old card's write lands, then the form's Save
		await t.tick();

		expect(t.app.vault.getContent(PATH)).toContain('name: Renamed');
		expect(t.values()).toEqual([5, 6]);
		expect(dropped()).toEqual([]);
	});
});

describe('GH #367: the hand-over is general, not the counter\'s', () => {
	test('stamina bar: two identical bars, B\'s Catch Breath survives A\'s redraw, and Undo pressed after the card moved puts B back', async () => {
		const t = await setup(noteOf(stamina(), stamina()));
		const [a, b] = await t.paint();
		t.press(a.els[0], 'Catch Breath');
		await t.tick();
		t.press(b.els[0], 'Catch Breath');
		const undo = Notice.last!.noticeEl!.querySelector<HTMLElement>('.dse-undo-notice__action')!; // B's toast
		const card = b.els[0].firstElementChild;
		const [, bottom] = await t.rebuild(['fresh', a], [b]);
		expect(bottom.els[0].firstElementChild).toBe(card);
		await t.tick();
		expect(t.numbers('recoveries')).toEqual([4, 4]);
		undo.click();
		await t.tick();

		expect(t.numbers('recoveries')).toEqual([4, 5]);
		expect(t.numbers('current_stamina')).toEqual([16, 10]);
		expect(dropped()).toEqual([]);
	});

	test('initiative tracker: two identical trackers in Live Preview keep B\'s Malice across A\'s save', async () => {
		const t = await setup(noteOf(initiative(), initiative()), { lp: true });
		const [a, b] = await t.paint();
		t.press(a.els[0], 'Increase Malice');
		await t.tick();
		t.press(b.els[0], 'Increase Malice');
		t.press(b.els[0], 'Increase Malice');
		const [top, bottom] = await t.redrawLp([a, b], [0, 1]);

		expect([t.malice(top.els[0]), t.malice(bottom.els[0])]).toEqual(['Malice: 6', 'Malice: 7']);
		await t.tick();
		expect(t.numbers('value')).toEqual([6, 7]);
	});
});

describe('GH #367: what never gets an edit', () => {
	test('a card with no section of its own (a block nested in a card, a canvas) is given none while one is pending', async () => {
		const t = await setup(noteOf(counter(5)));
		const [a] = await t.paint();
		t.click(a.els[0]);
		const ctx = t.ctxAt(0);
		t.at.delete(ctx.el); // no section: it cannot be placed, and it cannot persist
		const nested = new ReadingModeBlockHost(t.plugin as never, ctx.el, ctx as never, 'ds-counter', null, t.registry);

		expect(t.registry.adoptEdit(nested)).toBe(false);
		expect(t.registry.takeOverEdit(nested)).toBeNull();
		await t.tick();
		expect(t.values()).toEqual([6]);
	});

	test('a block that no longer parses when it is drawn again shows its error card; the pending edit is refused', async () => {
		const t = await setup(noteOf(counter(5), counter(5)));
		const [a, b] = await t.paint();
		t.click(b.els[0]);
		t.app.vault.setFile(PATH, t.app.vault.getContent(PATH)!.replace(/current_value: 5(?![\s\S]*current_value: 5)/, 'current_value: ['));
		const [, bottom] = await t.rebuild([a, 'fresh'], [b]);
		await t.tick();

		expect(bottom.els[0].querySelector('.dse-counter')).toBeNull();
		expect(bottom.els[0].textContent).toContain('failed to');
		expect(t.app.vault.getContent(PATH)).toContain('current_value: [');
		expect(dropped()).toHaveLength(1);
	});
});

describe('GH #367: what the record costs', () => {
	test('a note of 50 cards with no unsaved edit reads no block position while it is drawn, and nothing is kept once writes settle', async () => {
		const t = await setup(noteOf(...Array.from({ length: 50 }, () => counter(5))));
		const reads = jest.spyOn(ReadingModeBlockHost.prototype, 'drawnPosition');
		const units = await t.paint();
		expect(reads).not.toHaveBeenCalled();

		t.hold();
		t.click(units[0].els[0]);
		await t.tick();
		await t.redrawLp([units[0]], [0]);
		expect(t.leaving()).toBe(1); // the released card's write is still on its way
		await t.release();
		expect(t.leaving()).toBe(0);
	});

	test('the note deleted while a write is held, then the plugin unloaded: nothing throws and nothing is left over', async () => {
		const t = await setup(noteOf(counter(5), counter(5)), { lp: true });
		const [, b] = await t.paint();
		t.hold();
		t.click(b.els[0]);
		await t.tick();
		await t.redrawLp([b], [1]);
		await t.app.vault.delete(t.app.vault.getAbstractFileByPath(PATH)!);
		t.plugin.unload();
		await t.release();
		await t.tick();

		expect(t.leaving()).toBe(0);
		expect(t.registry.size).toBe(0);
	});
});
