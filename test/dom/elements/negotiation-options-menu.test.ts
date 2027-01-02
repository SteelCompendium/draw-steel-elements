// GH #249 — the negotiation card's options menu lives outside the card, and its items act on the view it was opened from. The view closes it when the
// card is unloaded, except when the redraw is the card's own save (Live Preview), and "Negotiation reset to initial state" is said only once the note has it.
//
// Harness: the real wiring (registerFrameworkElements, a real ViewRegistry and ReadingModeBlockHost over the mock vault). "Obsidian redraws the block" is
// the unload of its render child, which releases the view. Time is the FAKE clock.
import { ElementPipeline } from '../../../src/framework/pipeline';
import type { BlockHost } from '../../../src/framework/host/BlockHost';
import { CLAIM_WINDOW_MS } from '../../../src/framework/host/viewRegistry';
import { registerFrameworkElements } from '../../../src/framework/registerFrameworkElements';
import { createElementRegistry } from '../../../src/framework/registry';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import { negotiationElement } from '../../../src/elements/negotiation/definition';
import type { NegotiationView } from '../../../src/elements/negotiation/view';
import { NegotiationData } from '@model/NegotiationData';
import { makeEnv } from '../framework/_adoptionEnv';
import { Menu, Notice, makeFakeContext, parseYaml } from '../../mocks/obsidian';

const RESET = 'Negotiation reset to initial state';
const BODY = 'name: x\ninitial_interest: 3\ninitial_patience: 3\ncurrent_interest: 3\ncurrent_patience: 3\ni5: five\ni4: four\ni3: three\ni2: two\ni1: one\ni0: zero';
let notes = 0; // (a fresh note per test: the "not saved" Notice is rate limited per note)

const bodyOf = (text: string): string => /```ds-nt\n([\s\S]*?)\n```/.exec(text)![1];
const lost = (path: string): string =>
	`Draw Steel Elements: a change to a block in ${path.replace(/\.md$/, '')} was not saved — the block changed on disk first.`;
const flush = (): Promise<void> => jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 50);
const button = (root: HTMLElement): HTMLElement => root.querySelector<HTMLElement>('[data-dse-control="negotiation.menu"]')!;
const patience = (root: HTMLElement, value: number): HTMLElement =>
	root.querySelector<HTMLElement>(`[data-dse-control="negotiation.patience.seal"][data-value="${value}"]`)!;
const openMenu = (root: HTMLElement): Menu => {
	button(root).click();
	return Menu.lastMenu!;
};
const choose = (menu: Menu, item: 0 | 1 = 0): void => {
	menu.items[item].onClickCallback!();
};

/** The card of a note block, through the plugin's real registration. */
async function card() {
	const { deps, app, plugin } = makeEnv();
	const path = `Note-${++notes}.md`;
	app.vault.setFile(path, '# N\n\n```ds-nt\n' + BODY + '\n```\n');
	(plugin as any).load();
	const elements = createElementRegistry();
	elements.register(negotiationElement);
	registerFrameworkElements(plugin as any, { registry: elements, pipeline: new ElementPipeline(deps) }, { viewAdoption: true });
	const ctx = makeFakeContext(app as any, path, 0);
	document.body.appendChild(ctx.el);
	await (plugin as any).registeredProcessors.get('ds-nt')!(BODY, ctx.el, ctx as any);
	ctx.addedChildren.forEach((c: any) => c.load());
	const note = (): string => app.vault.getContent(path)!;
	return {
		root: ctx.el.firstElementChild as HTMLElement,
		app,
		path,
		note,
		/** Obsidian throws the block's section away (it was redrawn, or the note was closed). */
		unload: (): void => ctx.addedChildren.forEach((c: any) => c.unload()),
		/** Another pane / Sync changes the block. */
		outsideEdit: (): void => {
			app.vault.setFile(path, note().replace('initial_interest: 3', 'initial_interest: 2'));
		},
	};
}

/** A card on a host whose write result the test decides. */
async function fakeCard(replaceSource: () => Promise<boolean>) {
	const { deps } = makeEnv();
	const containerEl = document.body.appendChild(document.createElement('div'));
	const views: NegotiationView[] = [];
	const host = {
		mode: 'reading', sourcePath: 'Note.md', containerEl, canPersist: true,
		addChild: (child: any) => (child.load(), views.push(child), child),
		getBlockInfo: () => null,
		replaceSource: jest.fn(replaceSource),
		blockKey: () => 'Note.md::ds-nt::0',
	};
	await new ElementPipeline(deps).run(negotiationElement, BODY, host as unknown as BlockHost);
	return { root: containerEl.firstElementChild as HTMLElement, host, view: views[0] };
}

beforeEach(() => {
	jest.useFakeTimers();
	Notice.notices.length = 0;
});
afterEach(() => {
	jest.restoreAllMocks();
	jest.useRealTimers();
	document.body.innerHTML = '';
	Menu.lastMenu = null;
});

describe('GH #249: the options menu does not outlive its card', () => {
	test('[OM01] an outside edit redraws the card: the menu closes', async () => {
		const c = await card();
		const menu = openMenu(c.root);
		c.outsideEdit();
		c.unload();
		expect(menu.hidden).toBe(true);
	});

	test('[OM02] the card\'s own save redraws it (Live Preview): the menu stays open, and its Reset still resets the note', async () => {
		const c = await card();
		patience(c.root, 1).click();
		const menu = openMenu(c.root);
		await flush(); // the save lands with the menu open...
		c.unload(); // ...and redraws the block
		expect(menu.hidden).toBe(false);
		choose(menu);
		await flush();
		expect(parseYaml(bodyOf(c.note())).current_patience).toBe(3);
		expect(Notice.notices).toEqual([RESET]);
	});

	test('[OM03] an edit still waiting to be saved, then an outside edit: the menu closes (the write made while unloading is not an own-save redraw)', async () => {
		const c = await card();
		patience(c.root, 1).click();
		const menu = openMenu(c.root);
		c.outsideEdit(); // inside the 400 ms debounce
		const outside = c.note();
		c.unload();
		expect(menu.hidden).toBe(true);
		await flush();
		expect(c.note()).toBe(outside);
		expect(Notice.notices).toEqual([lost(c.path)]);
	});

	test('[OM04] an own save older than the claim window does not keep the menu open over a later redraw', async () => {
		const c = await card();
		patience(c.root, 1).click();
		await flush();
		await jest.advanceTimersByTimeAsync(CLAIM_WINDOW_MS);
		const menu = openMenu(c.root);
		c.outsideEdit();
		c.unload();
		expect(menu.hidden).toBe(true);
	});

	test('[OM05] a save still on its way to the note is not yet the one being redrawn: the menu closes', async () => {
		const c = await card();
		jest.spyOn(c.app.vault, 'process').mockImplementation(() => new Promise<string>(() => {})); // the write never lands
		patience(c.root, 1).click();
		await flush();
		const menu = openMenu(c.root);
		c.unload();
		expect(menu.hidden).toBe(true);
	});

	test('[OM06] the note is closed with the menu open: the menu closes', async () => {
		const c = await card();
		const menu = openMenu(c.root);
		c.unload();
		expect(menu.hidden).toBe(true);
	});

	test('[OM07] a menu the user closed leaves nothing behind: unloading the card does not touch it again', async () => {
		const c = await card();
		const menu = openMenu(c.root);
		menu.hide();
		const hide = jest.spyOn(menu, 'hide');
		c.unload();
		expect(hide).not.toHaveBeenCalled();
	});

	test('[OM08] the late close of an older menu does not forget the one now open', async () => {
		const c = await card();
		const first = openMenu(c.root);
		const second = openMenu(c.root);
		first.hide();
		c.unload();
		expect(second.hidden).toBe(true);
	});
});

describe('GH #249: "Negotiation reset to initial state" is said only once the note has it', () => {
	test('[OM09] the Notice waits for the write and appears when it succeeds', async () => {
		let land!: (ok: boolean) => void;
		const c = await fakeCard(() => new Promise<boolean>((resolve) => (land = resolve)));
		choose(openMenu(c.root));
		await flush();
		expect(c.host.replaceSource).toHaveBeenCalledTimes(1);
		expect(Notice.notices).toEqual([]);
		land(true);
		await flush();
		expect(Notice.notices).toEqual([RESET]);
	});

	test('[OM10] the write reports failure: no reset Notice', async () => {
		const c = await fakeCard(async () => false);
		choose(openMenu(c.root));
		await flush();
		expect(c.host.replaceSource).toHaveBeenCalledTimes(1);
		expect(Notice.notices).toEqual([]);
	});

	test('[OM11] the write is rejected: no reset Notice', async () => {
		jest.spyOn(console, 'error').mockImplementation(() => {});
		const c = await fakeCard(async () => Promise.reject(new Error('disk full')));
		choose(openMenu(c.root));
		await flush();
		expect(c.host.replaceSource).toHaveBeenCalledTimes(1);
		expect(Notice.notices).toEqual([]);
	});

	test('[OM12] the host can no longer write (a sidebar panel whose block is gone): nothing is written and nothing is said', async () => {
		const c = await fakeCard(async () => true);
		const menu = openMenu(c.root);
		c.host.canPersist = false;
		choose(menu);
		await flush();
		expect(c.host.replaceSource).not.toHaveBeenCalled();
		expect(Notice.notices).toEqual([]);
	});

	test('[OM13] Reset chosen for a card that was already replaced (a menu that could not be closed): only the "not saved" Notice', async () => {
		const c = await card();
		const menu = openMenu(c.root);
		c.outsideEdit();
		const outside = c.note();
		c.unload();
		choose(menu);
		await flush();
		expect(c.note()).toBe(outside);
		expect(Notice.notices).toEqual([lost(c.path)]);
	});

	test('[OM14] Reset on a negotiation already at its initial state still says so', async () => {
		const c = await card();
		choose(openMenu(c.root));
		await flush();
		const reset = c.note();
		Notice.notices.length = 0;
		choose(openMenu(c.root));
		await flush();
		expect(c.note()).toBe(reset);
		expect(Notice.notices).toEqual([RESET]);
	});

	test('[OM15] the pinned sidebar replaces the model before the write reports success: "not saved", and no reset Notice', async () => {
		let land!: (ok: boolean) => void;
		const c = await fakeCard(() => new Promise<boolean>((resolve) => (land = resolve)));
		choose(openMenu(c.root));
		await flush();
		await c.view.refreshFromOutside(new NegotiationData(parseYaml(BODY.replace('initial_interest: 3', 'initial_interest: 2'))));
		land(true);
		await flush();
		expect(Notice.notices).toEqual([lost('Note.md')]);
	});
});

// GH #248: Obsidian's own focus move is played by the test (the mock menu moves no focus); real Obsidian: NEGO-L11 / L12.
describe('GH #248: closing a menu opened from the keyboard in Live Preview', () => {
	/** A card inside a note's editor, its menu opened from the focused button: with the keyboard (a click with no pointer), or with the mouse. */
	async function openInEditor(mouse = false) {
		const { root } = await card();
		const editor = document.body.appendChild(document.createElement('div')).appendChild(document.createElement('div'));
		editor.parentElement!.className = 'cm-editor';
		editor.className = 'cm-content';
		editor.tabIndex = -1;
		editor.appendChild(root);
		button(root).focus();
		if (mouse) button(root).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
		else button(root).click();
		return { root, editor, menu: Menu.lastMenu! };
	}

	test.each(['before', 'after'])('[OM16] Obsidian focuses the editor %s it reports the close: the button gets focus back', async (when) => {
		const { root, editor, menu } = await openInEditor();
		if (when === 'before') editor.focus();
		menu.hide();
		if (when === 'after') editor.focus();
		await jest.advanceTimersByTimeAsync(1);
		expect(document.activeElement).toBe(button(root));
	});

	test.each(['.cm-content', '.cm-editor'])('[OM17] closed by a press in the text or beside it (%s): focus stays in the editor', async (pressed) => {
		const { editor, menu } = await openInEditor();
		editor.closest(pressed)!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
		menu.hide();
		editor.focus();
		await jest.advanceTimersByTimeAsync(1);
		expect(document.activeElement).toBe(editor);
	});

	test('[OM18] an item chosen with the mouse: the button gets focus back', async () => {
		const { root, editor, menu } = await openInEditor();
		document.body.appendChild(document.createElement('div')).dispatchEvent(new Event('pointerdown', { bubbles: true })); // the menu is outside the editor
		choose(menu, 1); // Reset argument: the card is not rebuilt
		menu.hide();
		editor.focus();
		await jest.advanceTimersByTimeAsync(1);
		expect(document.activeElement).toBe(button(root));
	});

	test('[OM19] a menu opened with the mouse leaves focus where Obsidian put it', async () => {
		const { editor, menu } = await openInEditor(true);
		menu.hide();
		editor.focus();
		await jest.advanceTimersByTimeAsync(1);
		expect(document.activeElement).toBe(editor);
	});

	test('[OM20] focus that went anywhere but the editor is left alone', async () => {
		const { menu } = await openInEditor();
		const elsewhere = document.body.appendChild(document.createElement('input'));
		menu.hide();
		elsewhere.focus();
		await jest.advanceTimersByTimeAsync(1);
		expect(document.activeElement).toBe(elsewhere);
	});
});
