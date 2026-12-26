// GitHub #370: what is typed or ticked in a party or project card is kept when the card is drawn again, and reaches no other block, view or note
// (host/draftBoxes.ts). The real ViewRegistry and ReadingModeBlockHost. The mock vault fires no events, so `modify` is collected and fired here.
// The two orders Obsidian 1.15.1 draws in: Reading view builds the new card (detached, same document id) while the old view is still loaded;
// Live Preview releases the old view, then builds the new one (in the editor, a new document id) in the same task. Real Obsidian: lifecycle G-S370.
import { registerFrameworkElements } from '../../../src/framework/registerFrameworkElements';
import { ElementPipeline } from '../../../src/framework/pipeline';
import { createElementRegistry } from '../../../src/framework/registry';
import { partyElement } from '../../../src/elements/party/definition';
import { projectElement } from '../../../src/elements/project/definition';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import { App, Component, makeFakeContext } from '../../mocks/obsidian';
import { makeEnv } from './_adoptionEnv';

const PARTY = '```ds-party\nmembers:\n  - name: Kira\n    victories: 1\n```';
const PROJECT = (name = 'Platform'): string => `\`\`\`ds-project\ngoal_name: ${name}\ngoal_points: 1500\naccrued: 340\ncurrent_respite: 1\n\`\`\``;
const NOTE = (...blocks: string[]): string => `# N\n\n${blocks.join('\n\nMID\n\n')}\n\nEND\n`;
const bodyOf = (text: string, index: number): string => [...text.matchAll(/^```ds-[\w-]+\n([\s\S]*?)\n```$/gm)][index][1];

const ROLL = 'Roll (natural 2d10 total)';
const POINTS = 'Points earned';
const BREAKTHROUGH = 'Breakthrough (natural 19-20)';
const CHARACTERISTIC = 'Characteristic';
const SKILL = 'Applicable skill (+2)';
const AWARD = 'Victories to award';

const box = (root: HTMLElement, label: string): HTMLInputElement => root.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const type = (root: HTMLElement, label: string, value: string): void => {
	box(root, label).value = value;
	box(root, label).dispatchEvent(new Event('input', { bubbles: true }));
};
const tick = (root: HTMLElement, label: string): void => {
	box(root, label).checked = true;
	box(root, label).dispatchEvent(new Event('input', { bubbles: true }));
};
/** The project's five boxes, filled in and as the card is built. */
const FILLED = ['15', '17', true, '2', true];
const UNTOUCHED = ['', '', false, '0', false];
const fillIn = (root: HTMLElement): void => {
	type(root, ROLL, '15');
	type(root, POINTS, '17');
	tick(root, BREAKTHROUGH);
	type(root, CHARACTERISTIC, '2');
	tick(root, SKILL);
};
const shows = (root: HTMLElement): unknown[] => [
	box(root, ROLL).value,
	box(root, POINTS).value,
	box(root, BREAKTHROUGH).checked,
	box(root, CHARACTERISTIC).value,
	box(root, SKILL).checked,
];

let plugins: Component[] = [];
beforeEach(() => {
	jest.useFakeTimers();
	jest.spyOn(Component.prototype, 'registerEvent').mockImplementation(function (this: Component, ref: any) {
		if (ref?.off) this.register(ref.off);
	});
});
afterEach(async () => {
	plugins.forEach((p) => p.unload());
	plugins = [];
	await jest.advanceTimersByTimeAsync(0); // the released cards let their drafts go
	document.body.innerHTML = '';
	jest.restoreAllMocks();
	jest.useRealTimers();
});

async function setup(note: string, compendium?: unknown) {
	const { deps, app, plugin } = makeEnv();
	(deps as any).compendium = compendium;
	app.vault.setFile('Note.md', note);
	const listeners = new Set<(file: unknown) => void>();
	jest.spyOn(app.vault, 'on').mockImplementation((name: string, callback: any) => {
		if (name === 'modify') listeners.add(callback);
		return { off: () => listeners.delete(callback) };
	});
	plugin.load();
	plugins.push(plugin as any);
	const elements = createElementRegistry();
	elements.register(partyElement);
	elements.register(projectElement);
	registerFrameworkElements(plugin as any, { registry: elements, pipeline: new ElementPipeline(deps) }, { viewAdoption: true });

	/** A place a card can be drawn in: a Reading view, or the editor of a Live Preview pane. */
	const surface = (cls: 'markdown-reading-view' | 'cm-content', parent: HTMLElement = document.body): HTMLElement =>
		parent.appendChild(Object.assign(document.createElement('div'), { className: cls }));
	const rv = surface('markdown-reading-view');
	const editor = surface('cm-content');

	interface Where {
		index?: number;
		path?: string;
		docId?: string;
		into?: HTMLElement | null;
		/** In the page before the card is built (Live Preview). */
		attached?: boolean;
	}
	/** Draw the `index`-th block of the note as a fresh section. `done` settles once the card is mounted. */
	function start({ index = 0, path = 'Note.md', docId, into = rv, attached = false }: Where = {}) {
		const ctx = makeFakeContext(app, path, index);
		if (docId) (ctx as any).docId = docId;
		const text = app.vault.getContent(path)!;
		const alias = [...text.matchAll(/^```(ds-[\w-]+)$/gm)][index][1];
		if (attached) into!.appendChild(ctx.el);
		const done = Promise.resolve(plugin.registeredProcessors.get(alias)!(bodyOf(text, index), ctx.el, ctx as any));
		ctx.addedChildren.forEach((c) => c.load());
		return { ctx, done, index, path, into, attached, release: () => ctx.addedChildren[0].unload() };
	}
	async function draw(where: Where = {}) {
		const card = start(where);
		await card.done;
		if (!card.attached) card.into?.appendChild(card.ctx.el); // Reading view builds the section off the page
		return { ...card, root: card.ctx.el.firstElementChild as HTMLElement };
	}
	type Card = Awaited<ReturnType<typeof draw>>;
	let generation = 0;
	const lp = (where: Where = {}): Where => ({ into: editor, attached: true, docId: `lp-${++generation}`, ...where });
	/** Live Preview draws `old`'s block again. */
	async function redrawLP(old: Card, where: Where = {}): Promise<Card> {
		old.release();
		const next = await draw(lp({ index: old.index, path: old.path, into: old.into, ...where }));
		old.ctx.el.remove();
		return next;
	}
	/** Reading view draws `old`'s block again: the old section is out of the page, its view still loaded. */
	async function redrawRV(old: Card, where: Where = {}): Promise<Card> {
		old.ctx.el.remove();
		old.ctx.getSectionInfo = () => null;
		return draw({ index: old.index, path: old.path, into: old.into, ...where });
	}
	const modify = (): void => listeners.forEach((l) => l(app.vault.getAbstractFileByPath('Note.md')));
	const change = (to: (text: string) => string): void => void app.vault.setFile('Note.md', to(app.vault.getContent('Note.md')!));
	/** A change of the note from outside. Obsidian reports it while the sections still show the note as it was. */
	const edit = (to: (text: string) => string): void => {
		modify();
		change(to);
	};
	return { listeners, app: app as App, rv, editor, surface, start, draw, lp, redrawLP, redrawRV, modify, change, edit };
}

describe('#370: the boxes are kept when the card is drawn again', () => {
	test('Reading view: the new card takes all five while the old view is still loaded; the old boxes go back to how they were built', async () => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw();
		fillIn(a.root);
		const b = await k.redrawRV(a);
		expect(shows(b.root)).toEqual(FILLED);
		expect(shows(a.root)).toEqual(UNTOUCHED);
	});

	test('Live Preview: the old view is released first, the new card is built in the same task', async () => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw(k.lp());
		fillIn(a.root);
		const b = await k.redrawLP(a);
		expect(shows(b.root)).toEqual(FILLED);
	});

	test('a card built after a timer has run since the old view was released takes nothing (a block deleted and typed again)', async () => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw(k.lp());
		fillIn(a.root);
		a.release();
		await jest.advanceTimersByTimeAsync(0);
		const b = await k.draw(k.lp());
		expect(shows(b.root)).toEqual(UNTOUCHED);
	});

	test('a card whose note left the pane hands nothing over, even while timers are held back', async () => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw();
		fillIn(a.root);
		a.ctx.el.remove();
		a.ctx.getSectionInfo = () => null;
		a.release();
		const b = await k.draw(); // no timer has run
		expect(shows(b.root)).toEqual(UNTOUCHED);
	});

	test('a card drawn after the plugin was turned off leaves no vault listener', async () => {
		const k = await setup(NOTE(PROJECT()));
		await k.draw();
		plugins.forEach((p) => p.unload());
		expect(k.listeners.size).toBe(0);
		await k.draw();
		expect(k.listeners.size).toBe(0);
	});

	test('a box emptied by hand stays empty', async () => {
		const k = await setup(NOTE(PARTY));
		const a = await k.draw(k.lp());
		type(a.root, AWARD, '');
		const b = await k.redrawLP(a);
		expect(box(b.root, AWARD).value).toBe('');
	});

	test('a second redraw before the first card is released hands over again', async () => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw();
		fillIn(a.root);
		const b = await k.redrawRV(a);
		const c = await k.redrawRV(b);
		expect(shows(c.root)).toEqual(FILLED);
	});

	test('a successor whose boxes are not built yet passes them on', async () => {
		let waiting = false;
		let answer: () => void = () => undefined;
		const compendium = {
			available: true,
			getEntity: () => (waiting ? new Promise<null>((resolve) => (answer = () => resolve(null))) : Promise.resolve(null)),
		};
		const k = await setup(NOTE(PROJECT().replace('goal_name', 'goal_code: mcdm.heroes.v1/project/x\ngoal_name')), compendium);
		const a = await k.draw(k.lp());
		fillIn(a.root);
		a.release();
		waiting = true;
		const b = k.start(k.lp());
		for (let i = 0; i < 50; i++) await Promise.resolve();
		expect(b.ctx.el.querySelector('input')).toBeNull();
		b.release();
		waiting = false;
		const c = await k.draw(k.lp());
		expect(shows(c.root)).toEqual(FILLED);
		answer();
	});
});

describe('#370: the same block, in the same view of the same note', () => {
	test('a card of another note with the same text takes nothing', async () => {
		const k = await setup(NOTE(PROJECT()));
		k.app.vault.setFile('Other.md', NOTE(PROJECT()));
		const a = await k.draw(k.lp({ docId: 'one' }));
		fillIn(a.root);
		a.release();
		const b = await k.draw(k.lp({ path: 'Other.md', docId: 'one' }));
		expect(shows(b.root)).toEqual(UNTOUCHED);
	});

	test.each<[string, (rv: HTMLElement, surface: (cls: 'markdown-reading-view' | 'cm-content') => HTMLElement) => HTMLElement]>([
		['another view of the note', (_rv, surface) => surface('markdown-reading-view')],
		['an embed inside the same view', (rv) => rv.appendChild(Object.assign(document.createElement('div'), { className: 'internal-embed' }))],
	])('a card in %s takes nothing, even with the same document id', async (_what, elsewhere) => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw({ attached: true });
		fillIn(a.root);
		a.release();
		const b = await k.draw({ into: elsewhere(k.rv, k.surface), attached: true });
		expect(shows(b.root)).toEqual(UNTOUCHED);
	});

	test.each([
		['the same document id: taken', undefined, FILLED],
		['another document id: nothing', 'another', UNTOUCHED],
	])('a card built off the page, %s', async (_what, docId, expected) => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw();
		fillIn(a.root);
		const b = await k.redrawRV(a, { docId });
		expect(shows(b.root)).toEqual(expected);
	});

	test('a second copy, while the old card still stands on the block, takes nothing', async () => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw();
		fillIn(a.root);
		const b = await k.draw();
		expect(shows(b.root)).toEqual(UNTOUCHED);
		expect(shows(a.root)).toEqual(FILLED);
	});

	test('two cards that both qualify: neither is taken', async () => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw(k.lp());
		const second = await k.draw(k.lp());
		fillIn(a.root);
		fillIn(second.root);
		a.release();
		second.release();
		const b = await k.draw(k.lp());
		expect(shows(b.root)).toEqual(UNTOUCHED);
	});

	test('two blocks swapped: the card of the block that took the line takes nothing, the moved one takes its own', async () => {
		const k = await setup(NOTE(PROJECT('Alpha'), PROJECT('Beta')));
		const a = await k.draw(k.lp());
		fillIn(a.root);
		k.edit((t) => t.replace('Alpha', 'X').replace('Beta', 'Alpha').replace('X', 'Beta'));
		a.release();
		const beta = await k.draw(k.lp({ index: 0 }));
		const alpha = await k.draw(k.lp({ index: 1 }));
		expect(shows(beta.root)).toEqual(UNTOUCHED);
		expect(shows(alpha.root)).toEqual(FILLED);
	});

	test('the block edited in place from outside: kept', async () => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw(k.lp());
		fillIn(a.root);
		k.edit((t) => t.replace('accrued: 340', 'accrued: 500'));
		const b = await k.redrawLP(a);
		expect(shows(b.root)).toEqual(FILLED);
	});

	test.each([
		['before the note is reported changed', false],
		['after it', true],
	])("the card's own write together with an edit outside the block, drawn anew %s: kept", async (_what, reported) => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw(k.lp());
		fillIn(a.root);
		a.root.querySelector<HTMLButtonElement>('button[aria-label="Log respite"]')!.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(k.app.vault.getContent('Note.md')).toContain('current_respite: 2');
		k.change((t) => t.replace('END', 'DONE')); // typed in the editor, not saved yet
		if (reported) k.modify();
		const b = await k.redrawLP(a);
		expect(shows(b.root)).toEqual(FILLED);
	});

	test('an identical block added: its card takes nothing', async () => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw(k.lp());
		fillIn(a.root);
		k.edit((t) => `${t}\n${PROJECT()}\n`);
		a.release();
		const added = await k.draw(k.lp({ index: 1 }));
		expect(shows(added.root)).toEqual(UNTOUCHED);
	});

	test('the upper of two identical blocks deleted: the survivor, drawn anew, takes nothing', async () => {
		const k = await setup(NOTE(PROJECT(), PROJECT()));
		const a = await k.draw(k.lp());
		fillIn(a.root);
		k.edit((t) => t.replace(`${PROJECT()}\n\nMID\n\n`, ''));
		const b = await k.redrawLP(a);
		expect(shows(b.root)).toEqual(UNTOUCHED);
	});

	test('an identical block added elsewhere, then the typed one deleted: nothing', async () => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw(k.lp());
		fillIn(a.root);
		k.edit((t) => `${t}\n${PROJECT()}\n`);
		k.edit((t) => t.replace(`${PROJECT()}\n\n`, ''));
		const b = await k.redrawLP(a);
		expect(shows(b.root)).toEqual(UNTOUCHED);
	});

	test('a card that may stand on another block hands nothing over until something is typed in it again', async () => {
		const k = await setup(NOTE(PROJECT()));
		const a = await k.draw(k.lp());
		fillIn(a.root);
		k.edit((t) => `${t}\n${PROJECT()}\n`); // an identical block: which one the card is of cannot be told ...
		k.edit((t) => t.replace(`\n${PROJECT()}\n`, '\n')); // ... and is not told by its going again
		expect(shows(a.root)).toEqual(FILLED); // on screen they stay
		type(a.root, ROLL, '9');
		const b = await k.redrawLP(a);
		expect(shows(b.root)).toEqual(['9', '17', true, '2', true]);
	});
});
