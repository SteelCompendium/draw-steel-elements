// GH #378 -- identical blocks in an embed or hover preview. When two of them come to read the same, Obsidian hands the element of the one that was written to
// the other, with the card in it and no processor call. A click there must change the block the card is drawn on, never the one it wrote before.
// The GH #381 tests at the end are about an Undo and a Stamina window, in a plain Reading view too: those change the block they were started on, wherever
// the card is by then.
//
// `open` is a small stand-in for that renderer: it cuts the embedded text into sections (runs of lines), and at a `redraw` matches the new sections to the
// old ones by their text, first unused old one first, exactly as Obsidian does. A reused section keeps its elements and gets no processor call; `hand` does
// the same for one card with no processor call anywhere, so a rule can be judged with no other redraw in the way.
import { registerFrameworkElements } from '../../../src/framework/registerFrameworkElements';
import { ElementPipeline } from '../../../src/framework/pipeline';
import { createElementRegistry } from '../../../src/framework/registry';
import { counterElement } from '../../../src/elements/counter/definition';
import { heroElement } from '../../../src/elements/hero/definition';
import { staminaBarElement } from '../../../src/elements/stamina-bar/definition';
import { surgesElement } from '../../../src/elements/surges/definition';
import { ReadingModeBlockHost } from '../../../src/framework/host/ReadingModeBlockHost';
import { OUTSIDE_CLOSE_NOTICE } from '../../../src/framework/chrome/windowHandoff';
import { FRAMEWORK_V2_DEPENDENCY_SCHEMAS } from '../../../src/framework/dependencySchemas';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import * as FormModal from '../../../src/authoring/FormModal';
import { noteHoverLink } from '../../../src/framework/host/hoverLinks';
import { resetDroppedWriteNotices } from '../../../src/framework/host/droppedWriteNotice';
import { Notice, makeFakeContext } from '../../mocks/obsidian';
import { makeEnv } from './_adoptionEnv';

// (the key order a save writes, so that a saved block and a hand-typed one of the same numbers are the same text)
const counter = (value: number): string[] => ['```ds-counter', 'max_value: 90', `current_value: ${value}`, 'min_value: 0', 'name: Twin', '```'];
const surges = (value: number): string[] => ['```ds-surges', `surges: ${value}`, '```'];
const quote = (...blocks: string[][]): string[] => blocks.flatMap((b, i) => [...(i ? ['>'] : []), ...b.map((l) => `> ${l}`)]);
const callout = (...blocks: string[][]): string[] => ['> [!note] Camp', ...quote(...blocks)];
/** The blocks under the heading `Camp`, a paragraph after each (M1, M2, ...), with text above the heading: a heading embed's lines are not the note's. */
const noteOf = (...units: string[][]): string => ['# N', '', 'intro', '', '## Camp', '', ...units.flatMap((u, i) => [...u, '', `M${i + 1}`, '']), '## Other', '', 'END'].join('\n');

type Where = 'whole embed' | 'heading embed' | 'whole hover';
/** The text Obsidian gives the preview: the note, or the lines of the `Camp` heading. */
function partOf(note: string, where: Where): string {
	if (where !== 'heading embed') return note;
	const lines = note.split('\n');
	const from = lines.indexOf('## Camp');
	const to = lines.findIndex((l, i) => i > from && /^#{1,2} /.test(l));
	return lines.slice(from, to < 0 ? lines.length : to).join('\n');
}
interface Sec {
	lineStart: number;
	lineEnd: number;
	key: string;
}
function sectionsOf(text: string): Sec[] {
	const lines = text.split('\n');
	const out: Sec[] = [];
	for (let i = 0; i < lines.length; i++) {
		if (lines[i] === '') continue;
		let end = i;
		while (end + 1 < lines.length && lines[end + 1] !== '') end++;
		out.push({ lineStart: i, lineEnd: end, key: lines.slice(i, end + 1).join('\n') });
		i = end;
	}
	return out;
}

type Ctx = ReturnType<typeof makeFakeContext>;
const INC = 'button[aria-label^="Increase"]';
/** One Notice, of a write that was not saved (which of its wordings is not what these tests judge). */
const REFUSED = expect.stringContaining('was not saved');

async function open(note: string, where: Where = 'whole embed') {
	const { deps, app, plugin } = makeEnv();
	app.vault.setFile('Note.md', note);
	jest.spyOn(app.metadataCache, 'getFileCache').mockImplementation(() => {
		const headings = app.vault.getContent('Note.md')!.split('\n').flatMap((l, line) => {
			const h = /^(#{1,6}) (.*)$/.exec(l);
			const at = { line, col: 0, offset: 0 };
			return h ? [{ heading: h[2], level: h[1].length, position: { start: at, end: at } }] : [];
		});
		return { headings } as never;
	});
	for (const { id, schema } of FRAMEWORK_V2_DEPENDENCY_SCHEMAS) deps.validation.addDependencySchema(id, schema);
	plugin.load();
	const elements = createElementRegistry();
	elements.register(counterElement);
	elements.register(surgesElement);
	elements.register(staminaBarElement);
	elements.register(heroElement);
	const registry = registerFrameworkElements(plugin as any, { registry: elements, pipeline: new ElementPipeline(deps) }, { viewAdoption: true });

	const container = document.body.createDiv();
	if (where === 'whole hover') {
		container.className = 'popover hover-popover';
		noteHoverLink(app as never, { linktext: 'Note', sourcePath: 'Host.md', hoverParent: { hoverPopover: { hoverEl: container } } } as never);
	}
	const embed = container.createDiv({ cls: where === 'whole hover' ? 'markdown-embed' : 'internal-embed markdown-embed' });
	if (where !== 'whole hover') embed.setAttribute('src', where === 'heading embed' ? 'Note#Camp' : 'Note');

	let drawn = '';
	const sections = new Map<HTMLElement, Sec>(); // section element -> where it is in `drawn`
	const contexts = new Map<HTMLElement, Ctx[]>();

	function ctxFor(el: HTMLElement): Ctx {
		const ctx = makeFakeContext(app, 'Note.md', 0);
		(ctx as { el: HTMLElement }).el = el;
		ctx.getSectionInfo = (asked) => {
			for (const [section, sec] of sections) if (section.contains(asked)) return { text: drawn, lineStart: sec.lineStart, lineEnd: sec.lineEnd };
			return null;
		};
		const addChild = ctx.addChild.bind(ctx);
		ctx.addChild = (child) => {
			addChild(child);
			child.load();
		};
		return ctx;
	}

	/** The renderer draws the note again. */
	async function redraw(): Promise<void> {
		drawn = partOf(app.vault.getContent('Note.md')!, where);
		const unused = Array.from(embed.children) as HTMLElement[];
		const keys = new Map(unused.map((el) => [el, sections.get(el)?.key]));
		const next = sectionsOf(drawn).map((sec) => {
			const i = unused.findIndex((el) => keys.get(el) === sec.key);
			const el = i < 0 ? document.createElement('div') : unused.splice(i, 1)[0];
			sections.set(el, sec);
			return { el, sec, fresh: i < 0 };
		});
		unused.forEach((el) => sections.delete(el));
		for (const { el, sec, fresh } of next) {
			if (!fresh) continue;
			const lines = sec.key.split('\n');
			const quoted = lines[0].startsWith('>');
			const box = !quoted ? el : el.appendChild(document.createElement(lines[0].startsWith('> [!') ? 'div' : 'blockquote'));
			if (quoted && box.tagName === 'DIV') box.className = 'callout';
			const own = lines.map((l) => (quoted ? l.replace(/^> ?/, '') : l));
			const blocks: Array<{ alias: string; body: string; host: HTMLElement }> = [];
			for (let n = 0; n < own.length; n++) {
				const alias = /^```(ds-\w+)$/.exec(own[n])?.[1];
				if (!alias) continue;
				const close = own.indexOf('```', n + 1);
				const host = box.appendChild(document.createElement('div'));
				host.className = `block-language-${alias}`;
				blocks.push({ alias, body: own.slice(n + 1, close).join('\n'), host });
				n = close;
			}
			const made: Ctx[] = [];
			contexts.set(el, made);
			for (const { alias, body, host } of blocks) {
				const ctx = ctxFor(host);
				made.push(ctx);
				await plugin.registeredProcessors.get(alias)!(body, host, ctx as any);
			}
		}
		embed.replaceChildren(...next.map(({ el }) => el));
		unused.forEach((el) => contexts.get(el)?.forEach((ctx) => ctx.addedChildren.forEach((c) => c.unload())));
		await jest.advanceTimersByTimeAsync(10);
	}

	const cards = (): HTMLElement[] => Array.from(embed.querySelectorAll<HTMLElement>('div[class^="block-language-ds-"]'));
	const note_ = (): string => app.vault.getContent('Note.md')!;
	const values = (): number[] => [...note_().matchAll(/(?:current_value|surges): (\d+)/g)].map((m) => Number(m[1]));
	const shown = (): number[] =>
		cards().map((card) => {
			const value = card.querySelector<HTMLInputElement>('.dse-counter__value, .dse-stepper__input')?.value;
			return Number(value ?? card.querySelector('.dse-stepper__value')?.textContent);
		});
	/** Click + on card `i` (or on the given element) and let the write land. */
	async function click(card: number | HTMLElement): Promise<void> {
		(typeof card === 'number' ? cards()[card] : card).querySelector<HTMLElement>(INC)!.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 10);
	}
	/** Hand the section element of card `from` to the section of card `to` and the other way round, with no processor call. */
	function hand(from: number, to: number): void {
		const [a, b] = [from, to].map((i) => cards()[i].closest<HTMLElement>('.internal-embed > div, .markdown-embed > div')!);
		const [sa, sb] = [sections.get(a)!, sections.get(b)!];
		sections.set(a, sb);
		sections.set(b, sa);
		const marker = document.createElement('div');
		a.replaceWith(marker);
		b.replaceWith(a);
		marker.replaceWith(b);
	}
	/** The renderer's text catches up with the note (same lines), without a redraw. */
	const catchUp = (): void => void (drawn = partOf(note_(), where));
	const host = (card: HTMLElement) => registry.liveEntries().find((e) => card.contains(e.root))!.host;
	/** Obsidian's redraw, then every card must show what the note holds. */
	async function redrawn(): Promise<void> {
		await redraw();
		expect(shown()).toEqual(values());
	}

	/** The note is closed: its cards go, and nothing says where they were drawn. */
	async function close(): Promise<void> {
		embed.remove();
		for (const el of sections.keys()) contexts.get(el)?.forEach((ctx) => ctx.addedChildren.forEach((c) => c.unload()));
		sections.clear();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 10);
	}

	await redraw();
	return { app, registry, deps, embed, close, redraw, redrawn, cards, values, shown, note: note_, click, hand, catchUp, host };
}

describe('GH #378: a card handed to an identical twin in an embed or preview writes the block it is drawn on', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		resetDroppedWriteNotices();
		Notice.notices.length = 0;
		jest.spyOn(console, 'warn').mockImplementation(() => {});
	});
	afterEach(() => {
		jest.useRealTimers();
		document.body.replaceChildren();
		jest.restoreAllMocks();
	});

	const two = (unit: (...blocks: string[][]) => string[], block: (v: number) => string[] = counter): string => noteOf(unit(block(5)), unit(block(5)));

	/** The issue's order: lower, upper, upper, lower. `lower` is the first card of the second unit. */
	async function issueOrder(t: Awaited<ReturnType<typeof open>>, lower: number, plus: (v: number[], i: number) => number[]) {
		let want = t.values();
		let lowers: HTMLElement | undefined;
		for (const [step, i] of [lower, 0, 0, lower].entries()) {
			await t.click(i);
			want = plus(want, i);
			expect(t.values()).toEqual(want); // after EACH click: a wrong one followed by a right one can hide in a sum
			await t.redrawn();
			// the shape was reached: Obsidian handed the lower card's element up (to the upper block)
			if (step === 0) lowers = t.cards()[lower];
			if (step === 1) expect(t.cards()[0] === lowers).toBe(true);
		}
		expect(Notice.notices).toEqual([]);
	}
	const plusOne = (v: number[], i: number): number[] => v.map((n, k) => (k === i ? n + 1 : n));

	test('a line added from outside while the section is behind the card\'s write: its own write still counts', async () => {
		const t = await open(noteOf(callout(counter(5), counter(6))));
		t.cards()[0].querySelector<HTMLElement>(INC)!.click(); // the edit begins in the note without the line
		t.app.vault.setFile('Note.md', t.note().replace('intro', 'intro\n\nadded'));
		t.catchUp();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 10);
		expect(t.values()).toEqual([6, 6]);

		await t.click(0);

		expect(t.values()).toEqual([7, 6]);
	});

	test('outside an embed or preview, a card handed to a twin is not drawn again', async () => {
		const t = await open(two(callout));
		t.embed.className = 'markdown-preview-view'; // a plain Reading view: no embed around the cards, no link
		t.embed.removeAttribute('src');
		await t.click(1);
		await t.redrawn();
		const card = t.cards()[1].firstElementChild;
		await t.click(0);
		await t.redrawn();

		expect(t.cards()[0].firstElementChild === card).toBe(true);
	});

	test('a card handed to a twin with a click of its own not saved yet is not drawn again: it keeps showing the click', async () => {
		const t = await open(noteOf(callout(counter(5)), callout(counter(6)), callout(counter(6))), 'heading embed');
		const card = t.cards()[1].firstElementChild;
		t.cards()[1].querySelector<HTMLElement>(INC)!.click(); // not saved yet
		t.app.vault.setFile('Note.md', t.note().replace('current_value: 5', 'current_value: 6')); // the upper block reads the same now
		await t.redraw(); // its element goes to the upper block
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 10);

		// the card itself is on its own block again (GH #367), with its click: not thrown away for a new one that does not have it
		// (whether that click can then be saved is another rule: with an identical block and an outside edit it is refused here, as before #378)
		expect(t.cards()[1].firstElementChild === card).toBe(true);
		expect(t.shown()).toEqual([6, 7, 6]);
	});

	test.each([
		['two callouts, whole-note embed', 'whole embed', two(callout), 1],
		['two quotes, whole-note embed', 'whole embed', two(quote), 1],
		['two callouts, two counters each', 'whole embed', noteOf(callout(counter(5), counter(5)), callout(counter(5), counter(5))), 2],
		['two callouts, a surges block each', 'whole embed', two(callout, surges), 1],
		['two callouts, hover of the whole note', 'whole hover', two(callout), 1],
	] as const)('%s: every click lands in its own block, with no Notice', async (_name, where, note, lower) => {
		const t = await open(note, where);
		await issueOrder(t, lower, plusOne);
	});

	test('the block edit form of the card that was handed up: Save writes the block it is drawn on', async () => {
		const t = await open(two(callout));
		await t.deps.prefs.set('authoringControls', true); // the Edit pencil
		await t.redraw();
		await t.click(1);
		await t.redraw();
		await t.click(0);
		await t.redraw();
		let form: { body: HTMLElement; save(): Promise<void> } | undefined;
		const real = jest.requireActual('../../../src/authoring/FormModal').openFormEditor;
		jest.spyOn(FormModal, 'openFormEditor').mockImplementation((...a: unknown[]) => (form = real(...a)));
		t.cards()[0].querySelector<HTMLElement>('.dse-btn[aria-label^="Edit "]')!.click();
		const box = form!.body.querySelector<HTMLTextAreaElement>('textarea.dse-form__raw')!;
		box.value = box.value.replace('current_value: 6', 'current_value: 46');
		box.dispatchEvent(new Event('input'));
		const saving = form!.save();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		await saving;

		expect(t.values()).toEqual([46, 6]);
		expect(Notice.notices).toEqual([]);
	});

	test('the card\'s own write still counts while the section is behind it, also when a twin in that window holds the number it knows', async () => {
		const t = await open(noteOf(callout(counter(5), counter(6))));

		await t.click(0);
		expect(t.values()).toEqual([6, 6]);
		await t.click(0); // no redraw yet: the window still reads [5, 6]

		expect(t.values()).toEqual([7, 6]);
		expect(Notice.notices).toEqual([]);
	});

	test.each([
		['text added above the blocks', (note: string): string => note.replace('intro', 'intro\n\nadded')],
		['an identical callout added above', (note: string): string => note.replace('## Camp\n', `## Camp\n\n${callout(counter(6)).join('\n')}\n\nM0\n`)],
	])('the card moved and the outline changed (%s): the click is written into the block the card is on', async (_name, edit) => {
		const t = await open(two(callout));
		await t.click(1);
		await t.redraw();
		await t.click(0);
		t.app.vault.setFile('Note.md', edit(t.note())); // before the redraw of that write
		await t.redrawn();

		for (let i = 0; i < t.cards().length; i++) {
			const want = plusOne(t.values(), i);
			await t.click(i);
			expect(t.values()).toEqual(want);
			await t.redrawn();
		}
		expect(Notice.notices).toEqual([]);
	});

	test('the card was handed on while its section is behind its write: refused, never the block it wrote before', async () => {
		const t = await open(two(callout));
		await t.click(1);
		await t.redraw();
		const card = t.cards()[1];
		await t.click(0); // the upper now reads 6 too; its section still shows 5
		t.hand(1, 0); // ...and the lower card, which wrote 6, is on it
		const note = t.note();

		await t.click(card);

		expect(t.note()).toBe(note);
		expect(Notice.notices).toEqual([REFUSED]);
	});

	test('a form\'s Save leaves no place: once the section shows what it wrote, a later pin does not take its record', async () => {
		const t = await open(two(callout));
		await t.click(1); // an edit of the card's own, in the lower block
		await t.redraw();
		const card = t.cards()[1];
		await t.click(0);
		t.catchUp();
		t.hand(1, 0); // the lower card is now on the upper block
		const host = t.host(card);
		expect(await host.replaceSource(counter(46).slice(1, -1).join('\n'))).toBe(true); // a form's Save: no `fromView`
		expect(t.values()).toEqual([46, 6]);
		// ...and the lower block written the same way, so that it reads what the Save wrote
		const [upper, lower] = [...t.note().matchAll(/> ```ds-counter\n([\s\S]*?)\n> ```/g)].map((m) => m[1]);
		t.app.vault.setFile('Note.md', t.note().replace(lower, upper));
		t.catchUp();
		t.hand(0, 1); // back on the lower block, which now reads what the Save wrote

		const lines = t.note().split('\n');
		expect(host.pinPosition()?.lineStart).toBe(lines.lastIndexOf('> ```ds-counter'));
	});

	test('heading embed, the card moved and the link cannot be placed: refused, not the block it wrote before', async () => {
		const t = await open(noteOf(counter(5), counter(5)), 'heading embed');
		await t.click(1);
		await t.redraw();
		const card = t.cards()[1];
		await t.click(0);
		t.catchUp();
		t.hand(1, 0);
		t.app.vault.setFile('Note.md', t.note().replace('M1', 'M1, edited')); // the part drawn is no longer the note's
		const note = t.note();

		await t.click(card);

		expect(t.note()).toBe(note);
		expect(Notice.notices).toEqual([REFUSED]);
	});

	test.each([
		['callouts', two(callout), 1],
		['quotes', two(quote), 1],
		['plain counters (GH #376)', noteOf(counter(5), counter(5)), 1],
	] as const)('heading embed, %s: the card that was handed up is drawn again, so every click is saved in its own block', async (_name, note, lower) => {
		const t = await open(note, 'heading embed');
		await issueOrder(t, lower, plusOne);
	});

	test('heading embed: a card that never wrote, handed to a twin, is drawn again too', async () => {
		const t = await open(noteOf(counter(5), counter(5), counter(6)), 'heading embed');
		const third = t.cards()[2];
		await t.click(0);
		await t.redrawn();
		expect(t.cards()[0] === third).toBe(true); // the shape was reached

		await t.click(0);

		expect(t.values()).toEqual([7, 5, 6]);
		expect(Notice.notices).toEqual([]);
	});

	test('a card that was not handed on is not drawn again, also after the outline changed', async () => {
		const t = await open(noteOf(callout(counter(5)), callout(counter(9))), 'heading embed');
		t.app.vault.setFile('Note.md', t.note().replace('## Camp', '## Camp\n\nadded'));
		await t.redrawn();
		const lower = t.cards()[1].firstElementChild;

		await t.click(0);
		await t.redrawn();

		expect(t.cards()[1].firstElementChild === lower).toBe(true);
	});

	test('whole-note embed: the handed card is not drawn again, it needs no redraw to write the block it is on', async () => {
		const t = await open(two(callout));
		await t.click(1);
		await t.redrawn();
		const card = t.cards()[1].firstElementChild;
		await t.click(0);
		await t.redrawn();

		expect(t.cards()[0].firstElementChild === card).toBe(true);
	});

	test('a block edit form stays open when its card is drawn again for a twin, and Save writes the block it was opened on', async () => {
		const t = await open(two(callout), 'heading embed');
		await t.deps.prefs.set('authoringControls', true);
		await t.redraw();
		await t.click(1);
		await t.redraw();
		let form: { body: HTMLElement; containerEl: HTMLElement; save(): Promise<void> } | undefined;
		const real = jest.requireActual('../../../src/authoring/FormModal').openFormEditor;
		jest.spyOn(FormModal, 'openFormEditor').mockImplementation((...a: unknown[]) => (form = real(...a)));
		t.cards()[1].querySelector<HTMLElement>('.dse-btn[aria-label^="Edit "]')!.click();
		const box = form!.body.querySelector<HTMLTextAreaElement>('textarea.dse-form__raw')!;
		box.value = box.value.replace('current_value: 6', 'current_value: 46');
		box.dispatchEvent(new Event('input'));
		const [upper, lower] = [...t.note().matchAll(/> ```ds-counter\n([\s\S]*?)\n> ```/g)].map((m) => m[1]);
		t.app.vault.setFile('Note.md', t.note().replace(upper, lower)); // Sync brings the upper block to the same number
		const handed = t.cards()[1];
		await t.redrawn();
		expect(t.cards()[0] === handed).toBe(true); // the form's card went to the upper block

		expect(document.body.contains(form!.containerEl)).toBe(true);
		const saving = form!.save();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		await saving;
		expect(t.values()).toEqual([6, 46]);
		expect(Notice.notices).toEqual([]);
	});

	test('the accepted cost: heading embed, the upper of two identical blocks deleted from outside: a click on the one left is refused, not written wrong', async () => {
		// hand-typed blocks, as in the probe (without `movedToTwin` the old card can still be placed by where it was drawn, and saves here: the cost is its redraw)
		const typed = callout(['```ds-counter', 'name: Twin', 'current_value: 5', 'max_value: 90', 'min_value: 0', '```']);
		const t = await open(noteOf(typed, typed), 'heading embed');
		await t.click(1);
		await t.redrawn();
		await t.click(0);
		await t.redrawn();
		t.app.vault.setFile('Note.md', t.note().replace(/> \[!note\] Camp[\s\S]*?> ```\n\n/, '')); // the callout alone
		await t.redrawn();
		const note = t.note();

		await t.click(0);

		expect(t.values()).toEqual([6]);
		expect(t.note()).toBe(note);
		expect(Notice.notices).toEqual([REFUSED]);
	});
});

describe('GH #381: an Undo and an open Stamina window change the bar they were started on, also when an identical bar has taken its card', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		resetDroppedWriteNotices();
		Notice.notices.length = 0;
		jest.spyOn(console, 'warn').mockImplementation(() => {});
	});
	afterEach(() => {
		jest.useRealTimers();
		document.body.replaceChildren();
		jest.restoreAllMocks();
	});

	const bar = (stamina: number, recoveries: number): string[] => ['```ds-stamina', 'max_stamina: 21', `current_stamina: ${stamina}`, 'recoveries_max: 8', `recoveries: ${recoveries}`, '```'];
	const hero = (stamina: number, recoveries: number): string[] => [
		'```ds-hero', 'name: Twin', 'level: 1', 'characteristics: { might: 0, agility: 0, reason: 0, intuition: 0, presence: 0 }', 'max_stamina: 21', 'recoveries_max: 8', 'state:', `  stamina: { current: ${stamina}, temp: 0 }`, `  recoveries: ${recoveries}`, '```',
	];
	const plain = (block: string[]): string[] => block;
	const quoted = (block: string[]): string[] => callout(block);
	const BLOCK = /(?:> )?```ds-[\s\S]*?\n(?:> )?```/g;
	/** [Stamina, Recoveries] of every block of the note, in order. */
	const read = (note: string): number[][] =>
		note.match(BLOCK)!.map((b) => [/current(?:_stamina)?: (-?\d+)/, /recoveries: (\d+)/].map((re) => Number(re.exec(b)![1])));
	/** [Stamina, Recoveries] as every card shows them, in order. */
	const display = (t: { cards(): HTMLElement[] }): number[][] =>
		t.cards().map((card) => [card.querySelector('.dse-stamina__ccur')?.textContent, control(card, 'recov.markers').getAttribute('aria-valuenow')].map(Number));
	const settled = (): Promise<unknown> => jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 10);
	const control = (root: ParentNode, id: string): HTMLButtonElement => root.querySelector<HTMLButtonElement>(`[data-dse-control="${id}"]`)!;
	const addSurge = (card: ParentNode): HTMLButtonElement => card.querySelector<HTMLButtonElement>('.dse-surge__stepper button:last-of-type')!;
	const undo = (toast: Notice): void => control(toast.noticeEl!, 'undo.action').click();
	const refusals = (): string[] => Notice.notices.filter((n) => n.includes('was not saved') && !n.includes("couldn't be written")); // (not GH #210's Notice of a write the disk failed)

	type Rig = Awaited<ReturnType<typeof open>>;
	async function openTwo(block: (s: number, r: number) => string[], wrap: (b: string[]) => string[], where: Where | 'reading view'): Promise<Rig> {
		const t = await open(noteOf(wrap(block(3, 8)), wrap(block(5, 8))), where === 'reading view' ? 'whole embed' : where);
		if (where !== 'reading view') return t;
		t.embed.className = 'markdown-preview-view'; // no embed around the cards, no link
		t.embed.removeAttribute('src');
		await t.redraw();
		return t;
	}
	/** Something outside makes block `to` read exactly like block `from`. Obsidian then hands the element of a block to the first one that reads the same. */
	async function copyBlock(t: Rig, from: number, to: number): Promise<void> {
		const text = t.note().match(BLOCK)![from];
		let i = 0;
		t.app.vault.setFile('Note.md', t.note().replace(BLOCK, (b) => (i++ === to ? text : b)));
		await t.redraw();
	}
	async function catchBreath(t: Rig, card: number): Promise<Notice> {
		control(t.cards()[card], 'recov.catch-breath').click();
		const toast = Notice.last!;
		await settled();
		await t.redraw();
		return toast;
	}
	/** The Stamina window of card `card`, with 2 damage set and not applied. */
	function openWindow(t: Rig, card: number): HTMLElement {
		t.cards()[card].querySelector<HTMLElement>('.dse-stamina--clickable')!.click();
		const modal = document.querySelector<HTMLElement>('.dse-modal')!;
		const amount = modal.querySelector<HTMLInputElement>('[data-dse-control="sedit.apply-amount"]')!;
		amount.value = '2';
		amount.dispatchEvent(new Event('input'));
		control(modal, 'sedit.damage').click();
		return modal;
	}

	const PLACES = [
		['a bar, Reading view', bar, plain, 'reading view'],
		['a bar in a callout, Reading view', bar, quoted, 'reading view'],
		['a hero sheet, Reading view', hero, plain, 'reading view'],
		['a bar, embed of the whole note', bar, plain, 'whole embed'],
		['a bar in a callout, embed of the whole note', bar, quoted, 'whole embed'],
		['a bar, hover of the whole note', bar, plain, 'whole hover'],
	] as const;

	test.each([...PLACES, ['a bar, embed of a heading', bar, plain, 'heading embed'] as const])('%s: Undo changes the lower block, and both cards show what the note holds', async (_name, block, wrap, where) => {
		const t = await openTwo(block, wrap, where);
		const toast = await catchBreath(t, 1);
		expect(read(t.note())).toEqual([[3, 8], [12, 7]]);
		const lower = t.cards()[1];
		await copyBlock(t, 1, 0);
		expect(t.cards()[0] === lower).toBe(true); // the shape was reached: the lower card's element went up

		undo(toast);
		await settled();
		await t.redraw();

		expect(read(t.note())).toEqual([[12, 7], [5, 8]]);
		expect(display(t)).toEqual(read(t.note()));
		expect(refusals()).toEqual([]);
		// a second round: each card still saves into its own block
		await catchBreath(t, 0);
		expect(read(t.note())).toEqual([[19, 6], [5, 8]]);
		await catchBreath(t, 1);
		expect(read(t.note())).toEqual([[19, 6], [12, 7]]);
		expect(refusals()).toEqual([]);
	});

	test.each(PLACES)('%s: Apply in a Stamina window opened on the lower block changes the lower block', async (_name, block, wrap, where) => {
		const t = await openTwo(block, wrap, where);
		const lower = t.cards()[1];
		const modal = openWindow(t, 1);
		await copyBlock(t, 1, 0);
		expect(t.cards()[0] === lower).toBe(true);
		expect(document.body.contains(modal)).toBe(true);

		control(modal, 'sedit.apply').click();
		await settled();
		await t.redraw();

		expect(read(t.note())).toEqual([[5, 8], [3, 8]]);
		expect(display(t)).toEqual(read(t.note()));
		expect(refusals()).toEqual([]);
	});

	test('a window opened while Catch Breath is still being saved: Apply changes the lower block', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		control(t.cards()[1], 'recov.catch-breath').click();
		const modal = openWindow(t, 1);
		await settled();
		await t.redraw();
		await copyBlock(t, 1, 0);

		control(modal, 'sedit.apply').click();
		await settled();

		expect(read(t.note())).toEqual([[12, 7], [10, 7]]);
	});

	test('the lower block was removed after the swap: Undo writes nothing and says so', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const toast = await catchBreath(t, 1);
		await copyBlock(t, 1, 0);
		let i = 0;
		t.app.vault.setFile('Note.md', t.note().replace(BLOCK, (b) => (i++ === 1 ? 'gone' : b)));
		const note = t.note();
		t.catchUp();

		undo(toast);
		await settled();

		expect(t.note()).toBe(note);
		expect(refusals()).toHaveLength(1);
	});

	test.each(PLACES)('%s: a click on the moved card right after the Undo, before the note is drawn again, saves into the upper block', async (_name, block, wrap, where) => {
		const t = await openTwo(block, wrap, where);
		const toast = await catchBreath(t, 1);
		await copyBlock(t, 1, 0);

		undo(toast);
		await jest.advanceTimersByTimeAsync(5); // the Undo is on disk, the cards are still the old ones
		control(t.cards()[0], 'recov.catch-breath').click();
		await settled();
		await t.redraw();

		expect(read(t.note())).toEqual([[19, 6], [5, 8]]);
		expect(refusals()).toEqual([]);
	});

	test('the upper bar was used after the swap: Undo still changes the lower block, and copies nothing from the upper one', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const toast = await catchBreath(t, 1);
		await copyBlock(t, 1, 0);
		await catchBreath(t, 0);
		expect(read(t.note())).toEqual([[19, 6], [12, 7]]);

		undo(toast);
		await settled();

		expect(read(t.note())).toEqual([[19, 6], [5, 8]]);
		expect(refusals()).toEqual([]);
	});

	test('a swap, then the note is closed: Undo still changes the lower block', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const toast = await catchBreath(t, 1);
		await copyBlock(t, 1, 0);
		await t.close();

		undo(toast);
		await settled();

		expect(read(t.note())).toEqual([[12, 7], [5, 8]]);
		expect(refusals()).toEqual([]);
	});

	test('the upper bar was used after the swap, then the note is closed: Undo still changes the lower block', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const toast = await catchBreath(t, 1);
		await copyBlock(t, 1, 0);
		await catchBreath(t, 0);
		await t.close();

		undo(toast);
		await settled();

		expect(read(t.note())).toEqual([[19, 6], [5, 8]]);
		expect(refusals()).toEqual([]);
	});

	test('no swap, two Catch Breaths, then the note is closed: both Undos work, the newest first', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const first = await catchBreath(t, 1);
		const second = await catchBreath(t, 1);
		await t.close();

		undo(second);
		await settled();
		expect(read(t.note())).toEqual([[3, 8], [12, 7]]);
		undo(first);
		await settled();

		expect(read(t.note())).toEqual([[3, 8], [5, 8]]);
		expect(refusals()).toEqual([]);
	});

	test('the body of the Undo could not be made: after a swap the Undo writes nothing and says so', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const view = t.registry.liveEntries().find((e) => t.cards()[1].contains(e.root))!.view as unknown as { bodyAfter(): string };
		const failed = jest.spyOn(view, 'bodyAfter').mockImplementation(() => {
			throw new Error('cannot serialize');
		});
		jest.spyOn(console, 'error').mockImplementation(() => {});
		const toast = await catchBreath(t, 1);
		expect(failed).toHaveBeenCalledTimes(1);
		await copyBlock(t, 1, 0);
		const note = t.note();
		jest.spyOn(t.host(t.cards()[0]), 'lastWriteReported', 'get').mockReturnValue(true); // a refusal from before must not silence this one

		undo(toast);
		await settled();

		expect(t.note()).toBe(note);
		expect(Notice.notices.filter((n) => n.includes("couldn't save"))).toHaveLength(1);
	});

	test('the upper bar has a click that is not saved yet: it is saved into the upper block, and Undo changes the lower one', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const toast = await catchBreath(t, 1);
		await copyBlock(t, 1, 0);
		control(t.cards()[0], 'recov.catch-breath').click();
		undo(toast);
		await settled();
		await t.redraw();

		expect(read(t.note())).toEqual([[19, 6], [5, 8]]);
		expect(refusals()).toEqual([]);
	});

	test('a click on another part of the upper hero sheet that could not be saved: Undo does not copy it into the lower block', async () => {
		const t = await openTwo(hero, plain, 'reading view');
		const toast = await catchBreath(t, 1);
		await copyBlock(t, 1, 0);
		const processSpy = jest.spyOn(t.app.vault, 'process').mockRejectedValue(new Error('read-only'));
		jest.spyOn(console, 'error').mockImplementation(() => {});
		const surge = addSurge(t.cards()[0]);
		surge.click();
		await settled();
		expect(processSpy).toHaveBeenCalledTimes(1); // tried, and failed
		processSpy.mockRestore();

		undo(toast);
		await settled();

		expect(read(t.note())).toEqual([[12, 7], [5, 8]]);
		expect(t.note()).not.toMatch(/surges: 1/);
	});

	test('a surge made right after the Catch Breath is saved with it: Undo in the lower block takes back the Catch Breath only', async () => {
		const t = await openTwo(hero, plain, 'reading view');
		control(t.cards()[1], 'recov.catch-breath').click();
		const toast = Notice.last!;
		addSurge(t.cards()[1]).click();
		await settled();
		await t.redraw();
		expect(t.note().match(BLOCK)![1]).toMatch(/surges: 1/);
		await copyBlock(t, 1, 0);
		undo(toast);
		await settled();
		expect(read(t.note())).toEqual([[12, 7], [5, 8]]);
		expect(t.note().match(BLOCK)![1]).toMatch(/surges: 1/);
	});

	test('the upper bar was used, and the lower block was copied outside: Undo cannot tell the copies apart, writes nothing and says so', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const toast = await catchBreath(t, 1);
		await copyBlock(t, 1, 0);
		await catchBreath(t, 0);
		const copy = t.note().match(BLOCK)![1];
		t.app.vault.setFile('Note.md', t.note().replace(copy, `${copy}\n\n${copy}`)); // which of the two is the lower block?
		await t.redraw();
		const note = t.note();
		undo(toast);
		await settled();
		expect(t.note()).toBe(note);
		expect(refusals()).toHaveLength(1);
	});

	test('the lower block was changed outside after the swap: Undo writes nothing and says so', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const toast = await catchBreath(t, 1);
		await copyBlock(t, 1, 0);
		let i = 0;
		t.app.vault.setFile('Note.md', t.note().replace(BLOCK, (b) => (i++ === 1 ? b.replace('current_stamina: 12', 'current_stamina: 13') : b)));
		await t.redraw();
		const note = t.note();
		undo(toast);
		await settled();
		expect(t.note()).toBe(note);
		expect(refusals()).toHaveLength(1);
	});

	test('Undo while the window is open, then a swap, then Apply: refused, and the card keeps the numbers of its own block', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const toast = await catchBreath(t, 1);
		const modal = openWindow(t, 1);
		undo(toast);
		await settled();
		await t.redraw();
		await copyBlock(t, 1, 0);
		expect(read(t.note())).toEqual([[5, 8], [5, 8]]);
		control(modal, 'sedit.apply').click();
		await settled();
		await t.redraw();
		// the window's place is from before the Undo rewrote the block, so with a twin in the note Apply is refused
		expect(read(t.note())).toEqual([[5, 8], [5, 8]]);
		expect(refusals()).toHaveLength(1);
		await catchBreath(t, 0);
		expect(read(t.note())).toEqual([[12, 7], [5, 8]]);
	});

	test('a Catch Breath that could not be saved, then a swap: Undo writes the lower block, not the upper one', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const processSpy = jest.spyOn(t.app.vault, 'process').mockRejectedValue(new Error('read-only'));
		jest.spyOn(console, 'error').mockImplementation(() => {});
		const toast = await catchBreath(t, 1);
		processSpy.mockRestore();
		await copyBlock(t, 1, 0);
		const write = jest.spyOn(ReadingModeBlockHost.prototype, 'replaceSource');
		undo(toast);
		await settled();
		expect(write.mock.calls.map(([, options]) => !!options?.held)).toEqual([true]);
		expect(read(t.note())).toEqual([[5, 8], [5, 8]]);
	});

	test('two Catch Breaths, the first one saved and the second one not, then a swap: the second Undo still finds the lower block', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const vault = t.app.vault;
		const real = vault.process.bind(vault);
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		const processSpy = jest.spyOn(vault, 'process')
			.mockImplementationOnce(async (...args: Parameters<typeof real>) => {
				await gate;
				return real(...args);
			})
			.mockRejectedValueOnce(new Error('read-only'));
		jest.spyOn(console, 'error').mockImplementation(() => {});
		control(t.cards()[1], 'recov.catch-breath').click();
		await settled(); // on its way to the disk
		control(t.cards()[1], 'recov.catch-breath').click();
		const toast = Notice.last!;
		release();
		await settled();
		expect(processSpy).toHaveBeenCalledTimes(2);
		processSpy.mockRestore();
		expect(read(t.note())).toEqual([[3, 8], [12, 7]]);
		await t.redraw();
		await copyBlock(t, 1, 0);
		undo(toast);
		await settled();
		expect(read(t.note())).toEqual([[12, 7], [12, 7]]);
		expect(refusals()).toEqual([]);
	});

	test('no swap: Undo and Apply go through the card, which stays the same card', async () => {
		const t = await openTwo(bar, plain, 'reading view');
		const toast = await catchBreath(t, 1);
		const card = t.cards()[1].firstElementChild;
		undo(toast);
		await settled();
		await t.redraw();
		expect(read(t.note())).toEqual([[3, 8], [5, 8]]);
		const modal = openWindow(t, 1);
		control(modal, 'sedit.apply').click();
		await settled();
		await t.redraw();

		expect(read(t.note())).toEqual([[3, 8], [3, 8]]);
		expect(t.cards()[1].firstElementChild === card).toBe(true);
	});

	test('embed of a heading: the card is drawn again there, so its window closes, and says why', async () => {
		const t = await openTwo(bar, plain, 'heading embed');
		const modal = openWindow(t, 1);
		await copyBlock(t, 1, 0);

		expect(document.body.contains(modal)).toBe(false);
		expect(Notice.notices).toEqual([OUTSIDE_CLOSE_NOTICE]);
		expect(read(t.note())).toEqual([[5, 8], [5, 8]]);
	});
});
