// SC-509 -- the block edit form's Save must redraw the card with the saved content.
//
// Before the fix every host write got a view-adoption claim ticket (Reading view) or a self-echo
// record (sidebar), whoever made it. The form's `cx.host.replaceSource` is not the view's own
// write, yet Obsidian's rebuild of the section then ADOPTED the old view (old root, old model),
// and the sidebar swallowed the change as its own echo. Result: the note had the new text and the
// card kept the old one until the note was reopened.
//
// Everything here is the real path: the real pencil opens the real FormModal, Save goes through
// the real ReadingModeBlockHost / SidebarBlockHost.replaceSource -> vault.process, and the
// REGISTERED processor (claim / adopt) or the real SidebarPanel handles the change.
import type { TFile } from 'obsidian';
import { registerFrameworkElements } from '../../../src/framework/registerFrameworkElements';
import { ElementPipeline } from '../../../src/framework/pipeline';
import { createElementRegistry, type ElementDefinition } from '../../../src/framework/registry';
import { counterElement } from '../../../src/elements/counter/definition';
import { montageElement } from '../../../src/elements/montage/definition';
import { staminaBarElement } from '../../../src/elements/stamina-bar/definition';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import * as FormModal from '../../../src/authoring/FormModal';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { DseSidebarView, VIEW_TYPE_DSE_SIDEBAR } from '../../../src/framework/sidebar/DseSidebarView';
import type { DseSidebarServices } from '../../../src/framework/sidebar/DseSidebarView';
import { failedWriteMessage, resetDroppedWriteNotices } from '../../../src/framework/host/droppedWriteNotice';
import { sendToSidebar } from '../../../src/framework/sidebar/registration';
import { initializeElementFrameworkV2, registerFrameworkElementDefinitions, FRAMEWORK_V2_DEPENDENCY_SCHEMAS } from 'main';
import { App, Notice, Plugin, Setting, flushAsync, makeFakeContext } from '../../mocks/obsidian';
import { makeEnv } from './_adoptionEnv';
import heroExampleBody from '../../../src/elements/hero/example.yaml';

function bodyOf(text: string, index = 0): string {
	const blocks = [...text.matchAll(/^```(ds-[\w-]+)\n([\s\S]*?)\n```$/gm)];
	return blocks[index][2];
}

async function flush(): Promise<void> {
	for (let i = 0; i < 30; i++) await Promise.resolve();
}

type FormHandle = { save(): Promise<void>; canSave(): boolean; body: HTMLElement; close(): void };

async function setup(note: string, defs: ElementDefinition[]) {
	const { deps, app, plugin } = makeEnv();
	await deps.prefs.set('authoringControls', true); // the Edit pencil
	for (const { id, schema } of FRAMEWORK_V2_DEPENDENCY_SCHEMAS) deps.validation.addDependencySchema(id, schema);
	app.vault.setFile('Note.md', note);
	plugin.load();
	const elements = createElementRegistry();
	for (const d of defs) elements.register(d);
	const registry = registerFrameworkElements(plugin as any, { registry: elements, pipeline: new ElementPipeline(deps) }, { viewAdoption: true });
	/** Render the note's first block as a fresh section: what Obsidian does for a changed section. */
	async function render(alias: string, index = 0) {
		const ctx = makeFakeContext(app, 'Note.md', index);
		await plugin.registeredProcessors.get(alias)!(bodyOf(app.vault.getContent('Note.md')!, index), ctx.el, ctx as any);
		ctx.addedChildren.forEach((c) => c.load());
		return ctx;
	}
	return { app, registry, render };
}

/** Click the real pencil and hand back the real FormModal it opened. */
function clickPencil(root: HTMLElement): { modal: () => FormHandle } {
	let opened: FormHandle | undefined;
	const real = jest.requireActual('../../../src/authoring/FormModal').openFormEditor;
	jest.spyOn(FormModal, 'openFormEditor').mockImplementation((...a: any[]) => (opened = real(...a)));
	const pencil = root.querySelector<HTMLElement>('.dse-btn[aria-label^="Edit "]');
	if (!pencil) throw new Error('no Edit pencil on the card');
	pencil.click();
	return { modal: () => opened! };
}

function typeRaw(modal: FormHandle, from: string, to: string): void {
	const ta = modal.body.querySelector<HTMLTextAreaElement>('textarea.dse-form__raw')!;
	ta.value = ta.value.replace(from, to);
	ta.dispatchEvent(new Event('input'));
}

function findSetting(modal: FormHandle, name: string): Setting {
	const found = Setting.created.find((s) => s.name === name && s.settingEl && modal.body.contains(s.settingEl));
	if (!found) throw new Error(`no Setting row named "${name}"`);
	return found;
}

beforeEach(() => {
	Setting.created.length = 0;
	resetDroppedWriteNotices();
});

afterEach(() => {
	jest.restoreAllMocks();
	document.body.innerHTML = '';
});

interface Case {
	name: string;
	def: ElementDefinition<any>;
	alias: string;
	note: string;
	oldText: string;
	newText: string;
	edit(modal: FormHandle): void;
}

const CASES: Case[] = [
	{
		name: 'montage (raw box)',
		def: montageElement,
		alias: 'ds-montage',
		note: '# N\n\n```ds-montage\ntitle: The Heist\n```\n',
		oldText: 'The Heist',
		newText: 'Other Job',
		edit: (m) => typeRaw(m, 'The Heist', 'Other Job'),
	},
	{
		name: 'counter (raw box)',
		def: counterElement,
		alias: 'ds-counter',
		note: '# N\n\n```ds-counter\nname: Health\ncurrent_value: 3\nmax_value: 20\nmin_value: 0\n```\n',
		oldText: 'Health',
		newText: 'Wounds',
		edit: (m) => typeRaw(m, 'Health', 'Wounds'),
	},
	{
		name: 'stamina-bar (typed fields)',
		def: staminaBarElement,
		alias: 'ds-stamina',
		note: '# N\n\n```ds-stamina\nmax_stamina: 20\ncurrent_stamina: 15\n```\n',
		oldText: '15/20',
		newText: '7/20',
		edit: (m) => findSetting(m, 'Current stamina').texts[0].trigger('7'),
	},
];

describe('SC-509: Reading view -- a form Save is NOT the view\'s own write', () => {
	test.each(CASES)('$name: after Save the rebuilt section shows the saved content (fresh root, no claim, no ticket)', async (c) => {
		const { app, registry, render } = await setup(c.note, [c.def]);
		const ctx1 = await render(c.alias);
		const root1 = ctx1.el.firstElementChild as HTMLElement;
		expect(root1.textContent).toContain(c.oldText);

		const { modal } = clickPencil(root1);
		c.edit(modal());
		await modal().save();
		await flush();
		expect(app.vault.getContent('Note.md')).not.toContain(c.oldText); // the write landed
		const ticketsAfterSave = registry.liveEntries()[0].tickets.length;

		const ctx2 = await render(c.alias); // Obsidian's rebuild of the changed section
		ctx1.addedChildren.forEach((ch) => ch.unload());
		await flush();
		const root2 = ctx2.el.firstElementChild as HTMLElement;

		expect(root2.textContent).toContain(c.newText);
		expect(root2.textContent).not.toContain(c.oldText);
		expect(root2).not.toBe(root1);
		expect(registry.stats.claims).toBe(0);
		expect(ticketsAfterSave).toBe(0); // a non-view write leaves no claim ticket behind
	});

	test('control: an in-card click is still the view\'s own write and still adopts the same root', async () => {
		jest.useFakeTimers();
		try {
			const { app, registry, render } = await setup(CASES[1].note, [counterElement]);
			const ctx1 = await render('ds-counter');
			const root1 = ctx1.el.firstElementChild as HTMLElement;
			(root1.querySelector('button[aria-label^="Increase"]') as HTMLElement).click();
			await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
			expect(app.vault.getContent('Note.md')).toContain('current_value: 4');
			expect(registry.liveEntries()[0].tickets).toHaveLength(1);

			const ctx2 = await render('ds-counter');
			expect(ctx2.el.firstElementChild).toBe(root1);
			expect(registry.stats.claims).toBe(1);
		} finally {
			jest.useRealTimers();
		}
	});
});

/** The next write of the note makes its change to the text, and the disk then refuses it. */
function failNextWrite(app: App): void {
	const vault = app.vault as unknown as { process: (file: TFile, fn: (data: string) => string) => Promise<string> };
	jest.spyOn(vault, 'process').mockImplementationOnce(async (_file, fn) => {
		fn(app.vault.getContent('Note.md')!);
		throw new Error('EACCES');
	});
	jest.spyOn(console, 'error').mockImplementation(() => {});
}

describe('GH #210: Reading view -- a form Save the disk refuses', () => {
	test('a Notice each time, the form stays open with what was typed, and Save again saves it', async () => {
		const c = CASES[1];
		const { app, render } = await setup(c.note, [c.def]);
		const { modal } = clickPencil((await render(c.alias)).el.firstElementChild as HTMLElement);
		c.edit(modal());
		Notice.notices.length = 0;
		failNextWrite(app);
		await modal().save();
		await flush();
		expect(Notice.notices).toEqual([failedWriteMessage('Note')]);
		expect(app.vault.getContent('Note.md')).toBe(c.note);
		failNextWrite(app);
		await modal().save();
		await flush();
		expect(Notice.notices).toEqual([failedWriteMessage('Note'), failedWriteMessage('Note')]); // SC-556: a form Save is not rate limited
		expect(document.querySelector('.dse-modal')).not.toBeNull();

		await modal().save();
		await flush();
		expect(app.vault.getContent('Note.md')).toBe(c.note.replace(c.oldText, c.newText));
		expect(document.querySelector('.dse-modal')).toBeNull();
		expect(Notice.notices).toHaveLength(2);
	});

	// The click was reported as not saved. A form that starts from the card would start from a body the note never held, and its Save would be refused.
	// It starts from the note, so that click is dropped.
	test('a form opened after a click the disk failed starts from what the note holds, not the card, and its Save is saved', async () => {
		const c = CASES[1];
		const { app, render } = await setup(c.note, [c.def]);
		const root = (await render(c.alias)).el.firstElementChild as HTMLElement;
		Notice.notices.length = 0;
		failNextWrite(app);
		root.querySelector<HTMLElement>('button[aria-label^="Increase"]')!.click();
		const { modal } = clickPencil(root); // saves the click first, which fails
		await flush();
		expect(Notice.notices).toEqual([failedWriteMessage('Note')]);
		expect(modal().body.querySelector<HTMLTextAreaElement>('textarea.dse-form__raw')!.value).toContain('current_value: 3'); // the card shows 4
		c.edit(modal());
		await modal().save();
		await flush();
		expect(app.vault.getContent('Note.md')).toBe(c.note.replace(c.oldText, c.newText));
		expect(Notice.notices).toHaveLength(1);
	});
});

describe('SC-509: sidebar -- a form Save from the panel\'s pencil reaches the panel', () => {
	/** Real modify delivery on the mock vault (its `on` is a no-op stub): `process` fires after writing. */
	function withRealModifyEvents(app: App): void {
		const listeners: Array<(file: TFile) => void> = [];
		const vault = app.vault as unknown as {
			on: (name: string, cb: (...args: any[]) => any) => any;
			process: (file: TFile, fn: (data: string) => string) => Promise<string>;
		};
		vault.on = (name, cb) => {
			if (name === 'modify') listeners.push(cb);
			return { unsubscribe: () => {} };
		};
		const originalProcess = vault.process.bind(vault);
		vault.process = async (file, fn) => {
			const result = await originalProcess(file, fn);
			for (const cb of listeners.slice()) cb(file);
			return result;
		};
	}

	async function sidebarSetup() {
		const app = new App();
		const plugin = new Plugin(app);
		const frameworkV2 = initializeElementFrameworkV2(app as any, plugin as any, DEFAULT_SETTINGS);
		registerFrameworkElementDefinitions(frameworkV2.registry);
		await frameworkV2.services.prefs.set('authoringControls', true);
		const services = {
			app,
			plugin,
			pipeline: frameworkV2.pipeline,
			registry: frameworkV2.registry,
			refs: frameworkV2.services.refs,
			validation: frameworkV2.services.validation,
			prefs: frameworkV2.services.prefs,
		} as unknown as DseSidebarServices;
		plugin.registerView(VIEW_TYPE_DSE_SIDEBAR, ((leaf: any) => new DseSidebarView(leaf, services)) as any);
		withRealModifyEvents(app);
		return { app, services };
	}

	async function waitUntil(cond: () => boolean, what: string, capMs = 25000): Promise<void> { // SC-568: below jest's 30 s per-test limit, so this message still wins
		const t0 = Date.now();
		while (!cond()) {
			if (Date.now() - t0 > capMs) throw new Error(`timed out after ${capMs}ms waiting for ${what}`);
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
	}

	test('Save from the panel\'s pencil redraws the panel in place; the view\'s own write is still swallowed as its echo', async () => {
		const { app, services } = await sidebarSetup();
		app.vault.setFile('Note.md', '# N\n\n```ds-counter\nname: Health\ncurrent_value: 3\nmax_value: 20\nmin_value: 0\n```\n');
		await sendToSidebar(services, 'Note.md', 'ds-counter');
		await flushAsync();
		const view = app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0].view as unknown as DseSidebarView;
		const panelEl = view.contentEl.querySelector('.dse-sidebar__panel') as HTMLElement;
		const root1 = panelEl.querySelector('[data-dse-element="counter"]') as HTMLElement;
		expect(root1.textContent).toContain('Health');

		const { modal } = clickPencil(root1);
		typeRaw(modal(), 'Health', 'Wounds');
		await modal().save();
		await flushAsync();

		expect(app.vault.getContent('Note.md')).toContain('name: Wounds');
		expect(panelEl.textContent).toContain('Wounds'); // handleExternalChange ran
		expect(panelEl.textContent).not.toContain('Health');

		// The view's own write (in-card click) must still be swallowed: no external-change redraw,
		// so the mounted root is the same node.
		const root2 = panelEl.querySelector('[data-dse-element="counter"]') as HTMLElement;
		const before = app.vault.getContent('Note.md');
		(root2.querySelector('button[aria-label^="Increase"]') as HTMLElement).click();
		await waitUntil(() => app.vault.getContent('Note.md') !== before, 'the debounced persist to write the note');
		await flushAsync();
		expect(app.vault.getContent('Note.md')).toContain('current_value: 4');
		expect(panelEl.querySelector('[data-dse-element="counter"]')).toBe(root2);
		expect(panelEl.textContent).toContain('Wounds');
	});
	// SC-662: Reading view's Save is strict (`pinOnly`): a block edited since the form opened is refused, the outside edit stays and the form
	// stays open. The sidebar form has no pin; it passes the body it opened from (`expectBody`) and the host refuses a different block.
	async function openSidebarForm() {
		const { app, services } = await sidebarSetup();
		app.vault.setFile('Note.md', '# N\n\nABOVE\n\n```ds-counter\nname: Health\ncurrent_value: 3\nmax_value: 9\nmin_value: 0\n```\n\nBELOW\n');
		await sendToSidebar(services, 'Note.md', 'ds-counter');
		await flushAsync();
		const view = app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0].view as unknown as DseSidebarView;
		const panelEl = view.contentEl.querySelector('.dse-sidebar__panel') as HTMLElement;
		const { modal } = clickPencil(panelEl.querySelector('[data-dse-element="counter"]') as HTMLElement);
		typeRaw(modal(), 'Health', 'Healed');
		return { app, modal, panelEl };
	}

	test('[SF01] the block is edited from outside after the form opened: Save is refused with the dropped-write Notice, the outside edit stays, the form stays open', async () => {
		Notice.notices.length = 0;
		const { app, modal } = await openSidebarForm();
		app.vault.setFile('Note.md', app.vault.getContent('Note.md')!.replace('max_value: 9', 'max_value: 7')); // an outside edit to the same block
		await modal().save();
		await flushAsync();
		expect(app.vault.getContent('Note.md')).toContain('max_value: 7');
		expect(app.vault.getContent('Note.md')).toContain('name: Health');
		expect(app.vault.getContent('Note.md')).not.toContain('Healed');
		expect(Notice.notices.filter((n) => n.includes('not saved'))).toHaveLength(1);
		expect(document.querySelector('.dse-modal')).not.toBeNull();
	});

	test('[SF02] an outside edit elsewhere in the note after the form opened: Save lands and the outside edit stays', async () => {
		Notice.notices.length = 0;
		const { app, modal } = await openSidebarForm();
		app.vault.setFile('Note.md', app.vault.getContent('Note.md')!.replace('BELOW', 'BELOW and more'));
		await modal().save();
		await flushAsync();
		expect(app.vault.getContent('Note.md')).toContain('name: Healed');
		expect(app.vault.getContent('Note.md')).toContain('BELOW and more');
		expect(Notice.notices.filter((n) => n.includes('not saved'))).toEqual([]);
	});

	test('[SF06] GH #210: the disk refuses the Save twice: a Notice each time, the form stays open, and Save again saves it and redraws the card', async () => {
		const { app, modal, panelEl } = await openSidebarForm();
		Notice.notices.length = 0;
		failNextWrite(app);
		await modal().save();
		await flushAsync();
		expect(Notice.notices).toEqual([failedWriteMessage('Note')]);
		expect(app.vault.getContent('Note.md')).toContain('name: Health');
		failNextWrite(app);
		await modal().save();
		await flushAsync();
		expect(Notice.notices).toEqual([failedWriteMessage('Note'), failedWriteMessage('Note')]); // SC-556: a form Save is not rate limited
		expect(document.querySelector('.dse-modal')).not.toBeNull();

		await modal().save();
		await flushAsync();
		expect(app.vault.getContent('Note.md')).toContain('name: Healed');
		expect(panelEl.textContent).toContain('Healed');
		expect(document.querySelector('.dse-modal')).toBeNull();
		expect(Notice.notices).toHaveLength(2);
	});

	test('[SF07] GH #210: a form opened after a click the disk refused starts from what the note holds, and its Save is saved', async () => {
		const { app, services } = await sidebarSetup();
		app.vault.setFile('Note.md', '# N\n\n```ds-counter\nname: Health\ncurrent_value: 3\nmax_value: 9\nmin_value: 0\n```\n');
		await sendToSidebar(services, 'Note.md', 'ds-counter');
		await flushAsync();
		const view = app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0].view as unknown as DseSidebarView;
		const card = view.contentEl.querySelector('.dse-sidebar__panel [data-dse-element="counter"]') as HTMLElement;
		Notice.notices.length = 0;
		failNextWrite(app);
		card.querySelector<HTMLElement>('button[aria-label^="Increase"]')!.click();
		const { modal } = clickPencil(card); // saves the click first, which fails
		await flushAsync();
		expect(modal().body.querySelector<HTMLTextAreaElement>('textarea.dse-form__raw')!.value).toContain('current_value: 3'); // the card shows 4
		typeRaw(modal(), 'Health', 'Healed');
		await modal().save();
		await flushAsync();
		expect(app.vault.getContent('Note.md')).toMatch(/name: Healed\ncurrent_value: 3/);
		expect(Notice.notices).toEqual([failedWriteMessage('Note')]);
		expect(document.querySelector('.dse-modal')).toBeNull();
	});

	// SC-662 (LOW-5): the hero's "Edit definition" is seeded with its own normalising `serializeStateSplice()`, which a hand-written block
	// (flow-style `stamina: { current: 31, temp: 0 }`, a comment in `state:`) never equals. The strict Save compares with the block as it is on
	// disk when the form opens, so it is not refused for a change nobody made, and still is when the block really changed.
	async function openHeroDefinitionForm(beforeOpen?: (app: App, host: { refresh(): Promise<void> }) => Promise<void>) {
		const { app, services } = await sidebarSetup();
		app.vault.setFile('Note.md', ['# N', '', 'ABOVE', '', '```ds-hero', ...heroExampleBody.trim().split('\n'), '```', '', 'BELOW', ''].join('\n'));
		await sendToSidebar(services, 'Note.md', 'ds-hero');
		await flushAsync();
		const view = app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0].view as unknown as DseSidebarView;
		const panelEl = view.contentEl.querySelector('.dse-sidebar__panel') as HTMLElement;
		if (beforeOpen) await beforeOpen(app, (view as unknown as { panels: Array<{ host: { refresh(): Promise<void> } }> }).panels[0].host);
		const { modal } = clickPencil(panelEl.querySelector('[data-dse-element="hero"]') as HTMLElement);
		return { app, modal, panelEl };
	}

	test('[SF03] a hand-written hero (flow style, a comment in state) saves from its Edit definition form in the sidebar: no refusal, the anchor kept, the card still live', async () => {
		Notice.notices.length = 0;
		const { app, modal, panelEl } = await openHeroDefinitionForm();
		expect(modal().canSave()).toBe(true); // the anchor line is not the schema's business (OOS-4)
		await modal().save();
		await flushAsync();
		expect(Notice.notices.filter((n) => n.includes('not saved'))).toEqual([]);
		expect(document.querySelector('.dse-modal')).toBeNull();
		expect(app.vault.getContent('Note.md')).toMatch(/^_dse_anchor: /m);
		expect(panelEl.getAttribute('data-dse-sidebar-unavailable')).toBeNull();
		expect(panelEl.querySelector('[data-dse-element="hero"]')).not.toBeNull();
	});

	test('[SF04] the same form, the block edited from outside after it opened: Save is still refused, the outside edit stays', async () => {
		Notice.notices.length = 0;
		const { app, modal } = await openHeroDefinitionForm();
		app.vault.setFile('Note.md', app.vault.getContent('Note.md')!.replace('surges: 1', 'surges: 4'));
		await modal().save();
		await flushAsync();
		expect(app.vault.getContent('Note.md')).toContain('surges: 4');
		expect(Notice.notices.filter((n) => n.includes('not saved'))).toHaveLength(1);
		expect(document.querySelector('.dse-modal')).not.toBeNull();
	});

	test('[SF05] the form opens in the few ms after an outside edit reached the host cache and before the panel refreshed: the form is seeded from the old model, so its Save is refused and the outside edit stays', async () => {
		Notice.notices.length = 0;
		const { app, modal } = await openHeroDefinitionForm(async (a, host) => {
			a.vault.setFile('Note.md', a.vault.getContent('Note.md')!.replace('surges: 1', 'surges: 4')); // the outside edit...
			await host.refresh(); // ...is in the host's cache (what a vault read does), and the panel has not been told yet
		});
		await modal().save();
		await flushAsync();
		expect(app.vault.getContent('Note.md')).toContain('surges: 4');
		expect(Notice.notices.filter((n) => n.includes('not saved'))).toHaveLength(1);
		expect(document.querySelector('.dse-modal')).not.toBeNull();
	});
});

// SC-519 -- the form must start from what the card shows, not from the body before an in-card
// click whose debounced write has not landed yet (SC-509 r3 review INFO-1, probe P5c).
describe('SC-519: Reading view -- the form opened inside the write debounce starts from the card', () => {
	const COUNTER = '# N\n\nAbove the block.\n\n```ds-counter\nname: Health\ncurrent_value: 3\nmax_value: 20\nmin_value: 0\n```\n\nBelow the block.\n';
	const increase = (root: HTMLElement): void => (root.querySelector('button[aria-label^="Increase"]') as HTMLElement).click();
	const rawOf = (modal: FormHandle): string => modal.body.querySelector<HTMLTextAreaElement>('textarea.dse-form__raw')!.value;
	/** The note with every ds-counter block cut out (a counter re-emits its keys in its own order). */
	const outsideBlocks = (note: string): string => note.replace(/```ds-counter\n[\s\S]*?\n```/g, '<block>');

	beforeEach(() => jest.useFakeTimers());
	afterEach(() => jest.useRealTimers());

	test('Increase, pencil inside the debounce, Save unchanged: the note keeps the increment', async () => {
		const { app, render } = await setup(COUNTER, [counterElement]);
		const ctx = await render('ds-counter');
		const root = ctx.el.firstElementChild as HTMLElement;
		increase(root);
		expect(app.vault.getContent('Note.md')).toContain('current_value: 3'); // still inside the debounce

		const { modal } = clickPencil(root);
		await flush();
		expect(rawOf(modal())).toContain('current_value: 4'); // what the card shows
		await modal().save();
		await flush();

		const note = app.vault.getContent('Note.md')!;
		expect(bodyOf(note)).toContain('current_value: 4');
		expect(outsideBlocks(note)).toBe(outsideBlocks(COUNTER));
	});

	test('the flush is the view\'s own write: the card is kept; a later form Save still redraws it', async () => {
		const { app, registry, render } = await setup(COUNTER, [counterElement]);
		const ctx1 = await render('ds-counter');
		const root1 = ctx1.el.firstElementChild as HTMLElement;
		increase(root1);
		const { modal } = clickPencil(root1);
		await flush();
		expect(registry.liveEntries()[0].tickets).toHaveLength(1); // fromView: a claim ticket

		const ctx2 = await render('ds-counter'); // Obsidian rebuilds the section after the flush write
		expect(ctx2.el.firstElementChild).toBe(root1); // adopted
		expect(registry.stats.claims).toBe(1);

		typeRaw(modal(), 'Health', 'Wounds');
		await modal().save();
		await flush();
		const ctx3 = await render('ds-counter');
		ctx2.addedChildren.forEach((c) => c.unload());
		await flush();
		const root3 = ctx3.el.firstElementChild as HTMLElement;
		expect(root3.textContent).toContain('Wounds');
		expect(app.vault.getContent('Note.md')).toContain('current_value: 4');
		expect(registry.stats.claims).toBe(1); // the form's write was not adopted
	});

	test('no pending write: the form opens at once and nothing extra is written', async () => {
		const { app, render } = await setup(COUNTER, [counterElement]);
		const ctx = await render('ds-counter');
		const root = ctx.el.firstElementChild as HTMLElement;
		const processSpy = jest.spyOn(app.vault, 'process');
		const { modal } = clickPencil(root); // no await: the form must be open synchronously
		expect(modal()).toBeDefined();
		expect(rawOf(modal())).toContain('current_value: 3');
		expect(processSpy).not.toHaveBeenCalled();
	});

	test('two pencil clicks while the flush is in flight open one form', async () => {
		const { render } = await setup(COUNTER, [counterElement]);
		const ctx = await render('ds-counter');
		const root = ctx.el.firstElementChild as HTMLElement;
		increase(root);
		const { modal } = clickPencil(root);
		(root.querySelector('.dse-btn[aria-label^="Edit "]') as HTMLElement).click();
		await flush();
		expect(modal()).toBeDefined();
		expect((FormModal.openFormEditor as unknown as jest.Mock).mock.calls).toHaveLength(1);
	});

	test('text above and below the block survives', async () => {
		const { app, render } = await setup(COUNTER, [counterElement]);
		const ctx = await render('ds-counter');
		const root = ctx.el.firstElementChild as HTMLElement;
		increase(root);
		const { modal } = clickPencil(root);
		await flush();
		await modal().save();
		await flush();
		const note = app.vault.getContent('Note.md')!;
		expect(bodyOf(note)).toContain('current_value: 4');
		expect(outsideBlocks(note)).toBe('# N\n\nAbove the block.\n\n<block>\n\nBelow the block.\n');
	});

	test('two counters: a pending write on A, the form opened on B -- no cross-talk', async () => {
		const TWO =
			'# N\n\n```ds-counter\nname: A\ncurrent_value: 1\nmax_value: 20\nmin_value: 0\n```\n\n```ds-counter\nname: B\ncurrent_value: 7\nmax_value: 20\nmin_value: 0\n```\n';
		const { app, render } = await setup(TWO, [counterElement]);
		const rootA = (await render('ds-counter', 0)).el.firstElementChild as HTMLElement;
		const rootB = (await render('ds-counter', 1)).el.firstElementChild as HTMLElement;
		increase(rootA); // A's write is pending ...
		const { modal } = clickPencil(rootB); // ... B has none: its form opens at once, from B's own body
		expect(rawOf(modal())).toContain('name: B');
		expect(rawOf(modal())).toContain('current_value: 7');
		expect(app.vault.getContent('Note.md')).toBe(TWO); // opening B's form did not flush A
		await modal().save();
		await flush();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS); // A's own write lands on its own timer
		const note = app.vault.getContent('Note.md')!;
		expect(bodyOf(note, 0)).toContain('name: A');
		expect(bodyOf(note, 0)).toContain('current_value: 2');
		expect(bodyOf(note, 1)).toContain('name: B');
		expect(bodyOf(note, 1)).toContain('current_value: 7');
		expect(outsideBlocks(note)).toBe(outsideBlocks(TWO));
	});

	test('a hand edit elsewhere in the note while the write is pending survives', async () => {
		const { app, render } = await setup(COUNTER, [counterElement]);
		const ctx = await render('ds-counter');
		const root = ctx.el.firstElementChild as HTMLElement;
		increase(root);
		app.vault.setFile('Note.md', COUNTER.replace('Above the block.', 'Above the block, edited by hand.')); // an outside edit lands first
		const { modal } = clickPencil(root);
		await flush();
		await modal().save();
		await flush();
		const note = app.vault.getContent('Note.md')!;
		expect(bodyOf(note)).toContain('current_value: 4');
		expect(outsideBlocks(note)).toBe(outsideBlocks(COUNTER.replace('Above the block.', 'Above the block, edited by hand.')));
	});
});

describe('SC-519: sidebar -- the panel\'s pencil form starts from the card', () => {
	const NOTE = '# N\n\nAbove.\n\n```ds-counter\nname: Health\ncurrent_value: 3\nmax_value: 20\nmin_value: 0\n```\n\nBelow.\n';

	async function mountPanel() {
		const app = new App();
		const plugin = new Plugin(app);
		const frameworkV2 = initializeElementFrameworkV2(app as any, plugin as any, DEFAULT_SETTINGS);
		registerFrameworkElementDefinitions(frameworkV2.registry);
		await frameworkV2.services.prefs.set('authoringControls', true);
		const services = {
			app,
			plugin,
			pipeline: frameworkV2.pipeline,
			registry: frameworkV2.registry,
			refs: frameworkV2.services.refs,
			validation: frameworkV2.services.validation,
			prefs: frameworkV2.services.prefs,
		} as unknown as DseSidebarServices;
		plugin.registerView(VIEW_TYPE_DSE_SIDEBAR, ((leaf: any) => new DseSidebarView(leaf, services)) as any);
		app.vault.setFile('Note.md', NOTE);
		await sendToSidebar(services, 'Note.md', 'ds-counter');
		await flushAsync();
		const view = app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0].view as unknown as DseSidebarView;
		const root = view.contentEl.querySelector('[data-dse-element="counter"]') as HTMLElement;
		return { app, root };
	}
	const raw = (m: FormHandle): string => m.body.querySelector<HTMLTextAreaElement>('textarea.dse-form__raw')!.value;

	test('Increase, pencil inside the debounce, Save unchanged: the note keeps the increment', async () => {
		const { app, root } = await mountPanel();
		(root.querySelector('button[aria-label^="Increase"]') as HTMLElement).click();
		expect(app.vault.getContent('Note.md')).toContain('current_value: 3'); // still pending
		const { modal } = clickPencil(root);
		await new Promise((resolve) => setTimeout(resolve, PERSIST_DEBOUNCE_MS + 200));
		await flushAsync();
		expect(raw(modal())).toContain('current_value: 4');
		await modal().save();
		await flushAsync();
		const note = app.vault.getContent('Note.md')!;
		expect(bodyOf(note)).toContain('current_value: 4');
		expect(note.startsWith('# N\n\nAbove.\n\n```ds-counter\n')).toBe(true);
		expect(note.endsWith('```\n\nBelow.\n')).toBe(true);
	});

	test('the write has already landed (no debounce pending): the form still starts from the card', async () => {
		const { app, root } = await mountPanel();
		(root.querySelector('button[aria-label^="Increase"]') as HTMLElement).click();
		await new Promise((resolve) => setTimeout(resolve, PERSIST_DEBOUNCE_MS + 200));
		await flushAsync();
		expect(app.vault.getContent('Note.md')).toContain('current_value: 4');
		const { modal } = clickPencil(root);
		expect(raw(modal())).toContain('current_value: 4');
	});
});
