// D8 Task 2 — DseSidebarView: the ItemView shell owning N SidebarPanel children. Uses the
// Task 1 mocks (test/mocks/obsidian-core.ts's App/Plugin/ItemView/WorkspaceLeaf — the ones
// with real registerView/getRightLeaf/setViewState/detachLeavesOfType lifecycle), and
// drives ds-counter (the simplest persisted element, no schema) through the REAL
// ElementPipeline/ElementRegistry — mirrors test/dom/elements/counter.test.ts's harness
// style, proving the sidebar mounts an unmodified F1 element (mode-blind views, F1 §2.1).
import { App, Plugin, flushAsync } from '../../mocks/obsidian';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { initializeElementFrameworkV2, registerFrameworkElementDefinitions } from 'main';
import { DseSidebarView, VIEW_TYPE_DSE_SIDEBAR } from '@/framework/sidebar/DseSidebarView';
import type { DseSidebarServices, SidebarPanelState } from '@/framework/sidebar/DseSidebarView';
import { sendToSidebar } from '@/framework/sidebar/registration';
import { ElementView, PERSIST_DEBOUNCE_MS } from '@/framework/view';
import { createPreferenceStore } from '@/framework/seams/prefs';
import { DSE_PREF_DESCRIPTORS } from '@/prefs/catalog';

const ANCHOR_A = 'aaa111';
const ANCHOR_B = 'bbb222';

function counterBlock(anchorId: string, value = 3): string {
	return ['```ds-counter', `current_value: ${value}`, `_dse_anchor: ${anchorId}`, '```'].join('\n');
}

function setup() {
	const app = new App();
	const plugin = new Plugin(app);
	// `as any`: initializeElementFrameworkV2's `app`/`plugin` params type-check against
	// the REAL ambient obsidian types (main.ts imports 'obsidian' bare); the mock
	// instances don't structurally satisfy those in full — same cast plugin-wiring.test.ts
	// already uses for this exact call.
	const frameworkV2 = initializeElementFrameworkV2(app as any, plugin as any, DEFAULT_SETTINGS);
	registerFrameworkElementDefinitions(frameworkV2.registry);
	// `as unknown as DseSidebarServices` / `leaf as any`: same real-ambient-vs-mock
	// structural mismatch as above — DseSidebarView.ts (production code) types its
	// constructor against the REAL obsidian.d.ts App/Plugin/WorkspaceLeaf; nothing here
	// calls back into leaf/app/plugin members DseSidebarView doesn't itself use, so the
	// runtime behavior is unaffected by the cast.
	const services = { app, plugin, pipeline: frameworkV2.pipeline, registry: frameworkV2.registry } as unknown as DseSidebarServices;
	plugin.registerView(VIEW_TYPE_DSE_SIDEBAR, ((leaf: any) => new DseSidebarView(leaf, services)) as any);
	return { app, plugin, services };
}

async function openView(app: App) {
	const leaf = app.workspace.getRightLeaf(false)!;
	await leaf.setViewState({ type: VIEW_TYPE_DSE_SIDEBAR, active: true });
	return { leaf, view: leaf.view as unknown as DseSidebarView };
}

describe('D8 Task 2: DseSidebarView (spec §1.3)', () => {
	test('addPanel mounts a real F1 element (counter) unchanged, into a .dse-sidebar__panel', async () => {
		const { app } = setup();
		app.vault.setFile('Note.md', counterBlock(ANCHOR_A));
		const { view } = await openView(app);

		const state: SidebarPanelState = { filePath: 'Note.md', alias: 'ds-counter', anchorId: ANCHOR_A };
		view.addPanel(state);
		await flushAsync();

		const panelEl = view.contentEl.querySelector('.dse-sidebar__panel');
		expect(panelEl).not.toBeNull();
		const el = panelEl!.querySelector('[data-dse-element="counter"] .dse-counter');
		expect(el).not.toBeNull();
	});

	test('getState returns the panel list', async () => {
		const { app } = setup();
		app.vault.setFile('Note.md', counterBlock(ANCHOR_A));
		const { view } = await openView(app);

		const state: SidebarPanelState = { filePath: 'Note.md', alias: 'ds-counter', anchorId: ANCHOR_A };
		view.addPanel(state);
		await flushAsync();

		expect(view.getState()).toEqual({ panels: [state] });
	});

	test('a fresh view setState(saved) re-mounts the same panels (restart survival)', async () => {
		const { app } = setup();
		app.vault.setFile('Note.md', counterBlock(ANCHOR_A, 7));
		const { view } = await openView(app);
		view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: ANCHOR_A });
		await flushAsync();
		const saved = view.getState();

		// A brand new leaf + view — onOpen alone starts with zero panels; setState is the
		// workspace-restore path that repopulates them.
		const { view: freshView } = await openView(app);
		expect(freshView.contentEl.querySelector('.dse-sidebar__panel')).toBeNull();

		await freshView.setState(saved);
		await flushAsync();

		const el = freshView.contentEl.querySelector('[data-dse-element="counter"] .dse-counter__value');
		expect(el).not.toBeNull();
	});

	test('removePanel tears the panel + host down (DOM removed, Component cascade unloads the mounted view)', async () => {
		const { app } = setup();
		app.vault.setFile('Note.md', counterBlock(ANCHOR_A));
		const { view } = await openView(app);
		const panel = view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: ANCHOR_A });
		await flushAsync();
		expect(view.contentEl.querySelector('.dse-sidebar__panel')).not.toBeNull();

		view.removePanel(panel);

		expect(view.contentEl.querySelector('.dse-sidebar__panel')).toBeNull();
	});

	test('onClose cascades teardown of all panels', async () => {
		const { app } = setup();
		app.vault.setFile('NoteA.md', counterBlock(ANCHOR_A));
		app.vault.setFile('NoteB.md', counterBlock(ANCHOR_B));
		const { leaf, view } = await openView(app);
		view.addPanel({ filePath: 'NoteA.md', alias: 'ds-counter', anchorId: ANCHOR_A });
		view.addPanel({ filePath: 'NoteB.md', alias: 'ds-counter', anchorId: ANCHOR_B });
		await flushAsync();
		expect(view.contentEl.querySelectorAll('.dse-sidebar__panel')).toHaveLength(2);

		leaf.detach(); // real Obsidian: leaf close -> onClose -> Component cascade

		expect(view.contentEl.querySelectorAll('.dse-sidebar__panel')).toHaveLength(0);
	});

	test('an unresolvable panel (unknown alias) renders a read-only "unavailable" card instead of throwing', async () => {
		const { app } = setup();
		app.vault.setFile('Note.md', counterBlock(ANCHOR_A));
		const { view } = await openView(app);

		view.addPanel({ filePath: 'Note.md', alias: 'ds-does-not-exist', anchorId: ANCHOR_A });
		await flushAsync();

		const panelEl = view.contentEl.querySelector('.dse-sidebar__panel');
		expect(panelEl?.getAttribute('data-dse-sidebar-unavailable')).toBe('true');
	});

	// D8 Task 2 review fix round 1 (finding #1, HIGH) originally reproduced end-to-end here:
	// Counter.serialize() dropped `_dse_anchor` (the passthrough-field gap
	// SidebarBlockHost.ts's header used to document), so the FIRST real persist() through
	// the sidebar silently lost the anchor line and nothing told the user. FOLLOWUPS #26
	// fixed the root cause — Counter (and NegotiationData/StaminaBar) now carry an
	// `_dse_anchor` passthrough field, so a real persist through the sidebar keeps the
	// anchor and the panel stays live. (SidebarBlockHost.ts's own onAnchorLost safety net —
	// kept as defense in depth for any future persisted element that forgets the
	// passthrough — is unit-tested directly against a synthetic anchor-dropping write in
	// test/dom/framework/sidebarBlockHost.test.ts's "review fix round 1, finding #1" suite,
	// independent of any real element's serialize().)
	test('FOLLOWUPS #26 (fixed): a real persist through the sidebar preserves `_dse_anchor` — the panel stays mounted and interactive', async () => {
		const { app } = setup();
		app.vault.setFile('Note.md', counterBlock(ANCHOR_A, 3));
		const { view } = await openView(app);

		view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: ANCHOR_A });
		await flushAsync(); // real timers for the initial mount's vault.cachedRead

		// Fake timers only from here — replaceSource rides Vault.process (no macrotask
		// delay in the fake), so only the persist debounce itself needs advancing.
		jest.useFakeTimers();

		const panelEl = () => view.contentEl.querySelector('.dse-sidebar__panel') as HTMLElement;
		const plusBtn = () => panelEl().querySelector<HTMLButtonElement>('.dse-stepper__btn[aria-label^="Increase"]');
		expect(plusBtn()).not.toBeNull();
		expect(panelEl().getAttribute('data-dse-sidebar-unavailable')).not.toBe('true');

		plusBtn()!.click(); // mutates the model + schedules the debounced persist()
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS); // flush -> replaceSource

		// The panel is still live — no degrade card, no dropped anchor.
		expect(panelEl().getAttribute('data-dse-sidebar-unavailable')).not.toBe('true');
		expect(panelEl().querySelector('.dse-error-card-message')).toBeNull();
		expect(app.vault.getContent('Note.md')).toContain(`_dse_anchor: ${ANCHOR_A}`);

		// The panel remains interactive: a second edit still works (proves the anchor
		// survived the first persist and getBlockInfo can still locate the block).
		const valueEl = () => panelEl().querySelector<HTMLInputElement>('input.dse-counter__value')!;
		expect(valueEl().value).toBe('4');
		plusBtn()!.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(panelEl().getAttribute('data-dse-sidebar-unavailable')).not.toBe('true');
		expect(valueEl().value).toBe('5');

		jest.useRealTimers();
	});

	// —— SC-153: addPanel is idempotent on block identity ——
	//
	// Nothing checked whether a block was already pinned, so every entry point that funnels
	// through sendToSidebar (the generic command, the initiative command, the encounter
	// builder's button) stacked a second panel for the same block on a second press. The
	// encounter builder surfaced it because its button is the one users press repeatedly,
	// but the duplicate belongs to the sidebar to prevent.
	test('pinning the SAME anchored block twice keeps one panel and returns the existing one', async () => {
		const { app } = setup();
		app.vault.setFile('Note.md', counterBlock(ANCHOR_A));
		const { view } = await openView(app);

		const first = view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: ANCHOR_A });
		await flushAsync();
		const second = view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: ANCHOR_A });
		await flushAsync();

		expect(view.contentEl.querySelectorAll('.dse-sidebar__panel')).toHaveLength(1);
		// The caller gets the live panel back, not a discarded duplicate.
		expect(second).toBe(first);
	});

	test('two genuinely different blocks still get their own panels', async () => {
		const { app } = setup();
		app.vault.setFile('NoteA.md', counterBlock(ANCHOR_A));
		app.vault.setFile('NoteB.md', counterBlock(ANCHOR_B));
		const { view } = await openView(app);

		// Different anchor in the same note, different note with the same anchor, and the
		// same note+anchor under a different alias are all DIFFERENT blocks.
		view.addPanel({ filePath: 'NoteA.md', alias: 'ds-counter', anchorId: ANCHOR_A });
		view.addPanel({ filePath: 'NoteA.md', alias: 'ds-counter', anchorId: ANCHOR_B });
		view.addPanel({ filePath: 'NoteB.md', alias: 'ds-counter', anchorId: ANCHOR_A });
		await flushAsync();
		expect(view.contentEl.querySelectorAll('.dse-sidebar__panel')).toHaveLength(3);
	});

	// SC-158's strict-body blocks carry no anchor at all — their identity IS the body, so
	// the dedupe has to compare that instead or it would collapse two different pinned
	// `ds-scc` codes into one panel.
	test('strict-body panels dedupe on BODY, and two different bodies stay two panels', async () => {
		const { app } = setup();
		app.vault.setFile('Note.md', counterBlock(ANCHOR_A));
		const { view } = await openView(app);

		const a1 = view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: null, body: 'one' });
		const a2 = view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: null, body: 'one' });
		view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: null, body: 'two' });
		await flushAsync();

		expect(a2).toBe(a1);
		expect(view.contentEl.querySelectorAll('.dse-sidebar__panel')).toHaveLength(2);
	});

	// SC-153 FIX ROUND 2 — the orphan sweep (`evictOrphanedSiblings`, added in fix round 1)
	// must never reach a BODY-ADDRESSED panel. Those are SC-158 `strictBody` blocks (`ds-scc`
	// in production, modelled here the same way the dedupe test above models them): they carry
	// no `_dse_anchor`, so "I can't locate my block" means "the body text changed", which is an
	// EDIT, not a deletion — and the panel it would close is the "re-link this panel" card that
	// is the user's only notice the binding broke. Re-review probe P-N caught it: two blocks in
	// one note, edit the pinned one's body, pin the other, and the first panel vanished.
	test('the orphan sweep never closes a BODY-ADDRESSED panel — its degrade card survives', async () => {
		const { app } = setup();
		// TWO fences of this alias, so SidebarBlockHost.findUnanchoredBlock's "a note with a
		// single block of this alias re-binds to it" softening cannot fire and a body that
		// isn't present really does resolve to nothing.
		app.vault.setFile(
			'Note.md',
			['```ds-counter', 'current_value: 1', '```', '', '```ds-counter', 'current_value: 2', '```'].join('\n'),
		);
		const { view } = await openView(app);

		// A panel whose bound body is no longer in the note — exactly what a user editing a
		// pinned strict-body block leaves behind. It degrades to the read-only card.
		view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: null, body: 'current_value: 9' });
		await flushAsync();
		const stale = view.contentEl.querySelector('.dse-sidebar__panel') as HTMLElement;
		expect(stale.getAttribute('data-dse-sidebar-unavailable')).toBe('true');

		// Now pin a DIFFERENT, perfectly healthy block in the SAME note under the SAME alias —
		// the one thing that triggers the sweep against the panel above.
		view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: null, body: 'current_value: 2' });
		await flushAsync();
		await flushAsync(); // the sweep is fire-and-forget and re-reads the note

		const panels = [...view.contentEl.querySelectorAll('.dse-sidebar__panel')];
		expect(panels).toHaveLength(2);
		// The degraded panel is still MOUNTED (`isConnected` is useless here — the whole leaf
		// subtree is detached from `document` in jsdom), and still saying what it says: the
		// sweep did not silently close the user's only notice that the binding broke.
		expect(panels).toContain(stale);
		expect(stale.getAttribute('data-dse-sidebar-unavailable')).toBe('true');
		expect(stale.querySelector('.dse-error-card-message')?.textContent).toContain('re-link this panel');
	});
});

describe('GH #144: a panel removed while it is still reading its note', () => {
	test('two overlapping setState calls register one vault "modify" listener and mount one panel', async () => {
		const { app } = setup();
		app.vault.setFile('Note.md', counterBlock(ANCHOR_A));
		const { view } = await openView(app);
		const on = jest.spyOn(app.vault, 'on');
		const state = { panels: [{ filePath: 'Note.md', alias: 'ds-counter', anchorId: ANCHOR_A }] };

		const first = view.setState(state);
		await Promise.all([first, view.setState(state)]);
		await flushAsync();

		// the first panel was unloaded before it had read the note, so a listener of its own would never be removed
		expect(on.mock.calls.filter(([name]) => name === 'modify')).toHaveLength(1);
		expect(view.contentEl.querySelectorAll('[data-dse-element="counter"]')).toHaveLength(1);
	});

	/** A mounted panel, and what tells it that its note changed. */
	async function mounted() {
		const { app, services } = setup();
		app.vault.setFile('Note.md', counterBlock(ANCHOR_A));
		const { view } = await openView(app);
		const on = jest.spyOn(app.vault, 'on');
		const panel = view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: ANCHOR_A });
		await flushAsync();
		const panelEl = view.contentEl.querySelector('.dse-sidebar__panel')!;
		const run = jest.spyOn(services.pipeline, 'run');
		const change = (content: string): void => {
			app.vault.setFile('Note.md', content);
			on.mock.calls.filter(([name]) => name === 'modify').forEach(([, changed]) => changed(app.vault.getAbstractFileByPath('Note.md')));
		};
		return { view, panel, panelEl, run, change };
	}

	test.each([
		['the block edited', counterBlock(ANCHOR_A, 9)],
		['the block deleted', 'no block'],
	])('a panel removed while it reads an outside change draws nothing more (%s)', async (_what, content) => {
		const { view, panel, panelEl, run, change } = await mounted();
		change(content);
		view.removePanel(panel);
		await flushAsync();
		expect(run).not.toHaveBeenCalled();
		expect(panelEl.querySelector('.dse-error-card')).toBeNull();
	});

	test('a panel removed while the view settles its own save before an outside change draws nothing more', async () => {
		const { view, panel, run, change } = await mounted();
		let settled!: (saved: boolean) => void;
		const settle = jest.spyOn(ElementView.prototype, 'settlePendingWrite').mockImplementationOnce(() => new Promise<boolean>((resolve) => { settled = resolve; }));
		change(counterBlock(ANCHOR_A, 9));
		await flushAsync();
		expect(settle).toHaveBeenCalled();
		view.removePanel(panel);
		settled(true);
		await flushAsync();
		expect(run).not.toHaveBeenCalled();
		settle.mockRestore();
	});
});

describe('GH #351: two pins before the sidebar has opened', () => {
	/** `setViewState` held back, as on a slow device, until `release()`. */
	function holdOpening(app: App) {
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const getRightLeaf = app.workspace.getRightLeaf.bind(app.workspace);
		jest.spyOn(app.workspace, 'getRightLeaf').mockImplementation((split: boolean) => {
			const leaf = getRightLeaf(split)!;
			const setViewState = leaf.setViewState.bind(leaf);
			leaf.setViewState = async (state: Parameters<typeof setViewState>[0]) => { await gate; await setViewState(state); };
			return leaf;
		});
		return release;
	}
	const sidebars = (app: App) => app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR);
	const panelsOf = (app: App) => (sidebars(app)[0].view as unknown as DseSidebarView).getState().panels as SidebarPanelState[];

	test.each([
		['two blocks: one tab with both panels', 'B.md', 2],
		['the same block twice: one tab, one panel', 'A.md', 1],
	])('%s', async (_name, second, panels) => {
		const { app, services } = setup();
		app.vault.setFile('A.md', counterBlock(ANCHOR_A));
		app.vault.setFile('B.md', counterBlock(ANCHOR_B));
		const release = holdOpening(app);
		const pins = [sendToSidebar(services, 'A.md', 'ds-counter'), sendToSidebar(services, second, 'ds-counter')];
		await flushAsync();
		release();
		expect(await Promise.all(pins)).toEqual([true, true]);
		expect(sidebars(app)).toHaveLength(1);
		expect(panelsOf(app)).toHaveLength(panels);
	});

	test('after an opening that failed, the next pin opens the sidebar', async () => {
		const { app, services } = setup();
		app.vault.setFile('A.md', counterBlock(ANCHOR_A));
		const getRightLeaf = app.workspace.getRightLeaf.bind(app.workspace);
		jest.spyOn(app.workspace, 'getRightLeaf').mockImplementationOnce((split: boolean) => {
			const leaf = getRightLeaf(split)!;
			leaf.setViewState = () => Promise.reject(new Error('no view'));
			return leaf;
		});
		await expect(sendToSidebar(services, 'A.md', 'ds-counter')).rejects.toThrow('no view');
		await expect(sendToSidebar(services, 'A.md', 'ds-counter')).resolves.toBe(true);
		expect(sidebars(app)).toHaveLength(1);
	});
});

// SC-422 — the panel header and the empty-state message read `--dse-fs-label` but sit outside
// every element root (a panel's element root is its body), so the Small text size never
// reached them. The `.dse-sidebar` container is a chrome root, owned by the view.
describe('SC-422: the sidebar container follows the text-size prefs', () => {
	function setupWithPrefs() {
		const { app, plugin, services } = setup();
		const prefs = createPreferenceStore({ get: async () => undefined, set: async () => {} });
		prefs.describe(DSE_PREF_DESCRIPTORS);
		const withPrefs = { ...services, prefs } as DseSidebarServices;
		// Re-registering the type replaces setup()'s prefs-less factory.
		plugin.registerView(VIEW_TYPE_DSE_SIDEBAR, ((leaf: any) => new DseSidebarView(leaf, withPrefs)) as any);
		return { app, prefs };
	}

	test('the container is a chrome root, and the empty message and a panel header sit inside it', async () => {
		const { app, prefs } = setupWithPrefs();
		const { view } = await openView(app);
		const root = view.contentEl.querySelector('.dse-sidebar') as HTMLElement;
		expect(root.classList.contains('dse-fs-root')).toBe(true);
		expect(root.querySelector('.dse-sidebar__empty-message')).not.toBeNull();
		await prefs.set('smallTextScale', 1.2);
		await prefs.set('controlTextScale', 0.8);
		expect(root.style.getPropertyValue('--dse-fs-small-scale')).toBe('1.2');
		expect(root.style.getPropertyValue('--dse-fs-control-scale')).toBe('0.8');

		app.vault.setFile('Note.md', counterBlock(ANCHOR_A));
		view.addPanel({ filePath: 'Note.md', alias: 'ds-counter', anchorId: ANCHOR_A });
		await flushAsync();
		expect(view.contentEl.querySelector('.dse-sidebar__panel-header')?.closest('.dse-fs-root')).toBe(root);
	});

	test('unloading the view releases the subscription: a later pref change no longer writes', async () => {
		const { app, prefs } = setupWithPrefs();
		const { view } = await openView(app);
		const root = view.contentEl.querySelector('.dse-sidebar') as HTMLElement;
		await prefs.set('smallTextScale', 1.2);
		view.unload();
		await prefs.set('smallTextScale', 0.8);
		expect(root.style.getPropertyValue('--dse-fs-small-scale')).toBe('1.2');
	});

	test('without a prefs service (a bare caller) the view still opens, with the class and no stamp', async () => {
		const { app } = setup();
		const { view } = await openView(app);
		const root = view.contentEl.querySelector('.dse-sidebar') as HTMLElement;
		expect(root.classList.contains('dse-fs-root')).toBe(true);
		expect(root.style.getPropertyValue('--dse-fs-small-scale')).toBe('');
	});
});
