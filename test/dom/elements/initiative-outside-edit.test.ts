// SC-608 — an outside edit to the note while a tracker window (a modal the tracker opened) is open. Obsidian redraws the block, the old
// view unloads and its window closes with it (as it always did); what was missing was telling the user and focus: the control that
// opened the window is gone, so focus fell to <body>. The window now closes with a Notice ("closed without saving"), and focus lands
// on the redrawn tracker's replacement of the control that opened the window. The sidebar half (the window stays open and its Apply
// is silently lost) is in test/dom/framework/sidebarInitiative.test.ts.
//
// Harness: the real ElementPipeline mounts the tracker twice into one pane (the old section and the section Obsidian draws for the
// edit) with real, loaded views; "Obsidian redraws" is `old.view.unload()` before or after the second mount, the two orders measured
// in real Obsidian (Reading view draws the new section first, Live Preview closes first and the new widget arrives ~10 ms later).
import { ElementPipeline, prepareModel } from '../../../src/framework/pipeline';
import type { ElementPipelineDeps } from '../../../src/framework/pipeline';
import type { BlockHost, RenderMode } from '../../../src/framework/host/BlockHost';
import { createThemeService } from '../../../src/framework/seams/theme';
import { createPreferenceStore } from '../../../src/framework/seams/prefs';
import { DSE_PREF_DESCRIPTORS } from '../../../src/prefs/catalog';
import { createRollService } from '../../../src/framework/roll/service';
import type { PrefsStorage } from '../../../src/framework/seams/prefs';
import { createReferenceService } from '../../../src/framework/seams/refs';
import { createValidationService } from '../../../src/framework/validation';
import { createSessionStore } from '../../../src/framework/session';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { App, Component, Modal, Notice, Plugin } from '../../mocks/obsidian';
import { initiativeElement } from '../../../src/elements/initiative/definition';
import type { InitiativeView } from '../../../src/elements/initiative/view';
import type { EncounterData } from '../../../src/elements/initiative/model';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import { HANDOFF_SETTLE_MS } from '../../../src/framework/chrome/windowHandoff';

const HEROES = ['heroes:', '  - name: "Alice"', '    max_stamina: 30'];
const OGRES = ['enemy_groups:', '  - name: "Ogres"', '    creatures:', '      - name: "Ogre"', '        max_stamina: 60', '        amount: 3'];
const SQUAD_GROUP = [
	'enemy_groups:', '  - name: "Goblin Squad"', '    is_squad: true', '    creatures:',
	'      - { name: Goblin, max_stamina: 4, amount: 5, squad_role: minion }',
];
const src = (...parts: string[][]): string => parts.map((p) => p.join('\n')).join('\n');
const malice = (value: number): string[] => ['malice:', `  value: ${value}`];
const SQUAD = src(HEROES, SQUAD_GROUP, malice(3));
const SQUAD_EDITED = src(HEROES, SQUAD_GROUP, malice(9)); // Sync / another device changed the Malice: the block is different
const TRACKER = src(HEROES, OGRES, malice(3));
const TRACKER_EDITED = src(HEROES, OGRES, malice(9));
const NOTICE = 'The note changed outside, so this window closed without saving';

interface Mounted {
	view: InitiativeView;
	root: HTMLElement;
	pane: HTMLElement;
	plugin: Plugin;
	/** What the view asked its host to write (the debounced flush), oldest first. */
	writes: string[];
}

function makeDeps(): ElementPipelineDeps {
	const app = new App();
	app.vault.setFile('Media/token_1.png', '');
	const plugin = new Plugin(app);
	const storage: PrefsStorage = { get: async () => undefined, set: async () => {} };
	const prefs = createPreferenceStore(storage);
	prefs.describe(DSE_PREF_DESCRIPTORS);
	return {
		app: app as any,
		plugin: plugin as any,
		settings: DEFAULT_SETTINGS,
		theme: createThemeService(prefs, plugin as any),
		prefs,
		refs: createReferenceService(app as any, DEFAULT_SETTINGS),
		validation: createValidationService(),
		session: createSessionStore(),
		roll: createRollService(prefs),
	};
}

/** A pane like Obsidian's (`.workspace-leaf` > `.markdown-reading-view`), or the one handed in (a second section of the same pane). */
function newPane(): HTMLElement {
	const leaf = document.body.appendChild(document.createElement('div'));
	leaf.className = 'workspace-leaf';
	const pane = leaf.appendChild(document.createElement('div'));
	pane.className = 'markdown-reading-view';
	return pane;
}

/** `raw`: the host knows the note's own text of the block (`lastKnownBody`, as the Reading view and Live Preview hosts do). */
async function mount(source: string, pane: HTMLElement = newPane(), sourcePath = 'Encounter.md', raw = false): Promise<Mounted> {
	const deps = makeDeps();
	(deps.plugin as unknown as Plugin).load(); // the hand-off is owned by the plugin: a plugin that is not loaded starts none
	const containerEl = pane.appendChild(document.createElement('div'));
	const views: Component[] = [];
	const writes: string[] = [];
	const host = {
		mode: 'reading' as RenderMode,
		sourcePath,
		containerEl,
		canPersist: true,
		addChild: (child: Component) => {
			child.load(); // real Obsidian's BlockHost is a loaded Component: a loaded view is the faithful fixture
			views.push(child);
			return child;
		},
		getBlockInfo: () => ({ language: 'ds-initiative', lineStart: 0, lineEnd: 40 }),
		replaceSource: jest.fn(async (body: string) => (writes.push(body), true)),
		blockKey: () => `${sourcePath}::ds-initiative::0`,
		lastKnownBody: raw ? source : null,
	} as unknown as BlockHost;
	await new ElementPipeline(deps).run(initiativeElement, source, host);
	return { view: views[0] as unknown as InitiativeView, root: containerEl.firstElementChild as HTMLElement, pane, plugin: deps.plugin as unknown as Plugin, writes };
}

const ctl = <T extends HTMLElement = HTMLElement>(root: Element, id: string, n = 0): T => {
	const el = root.querySelectorAll<T>(`[data-dse-control="${id}"]`)[n];
	if (!el) throw new Error(`no [data-dse-control="${id}"][${n}]`);
	return el;
};
const modalEl = (): HTMLElement | null => document.querySelector('.dse-modal');
const focused = (): string | null => document.activeElement?.closest('[data-dse-control]')?.getAttribute('data-dse-control') ?? null;
/** SC-568: time passes on the FAKE clock (see the `beforeEach`), so the tests no longer depend on how long a slow host takes to get
 *  from one step to the next: `windowHandoff.ts`'s TTL (3 s) and SETTLE (1.5 s) windows close only when a test says time has passed. */
const later = async (ms = 30): Promise<void> => {
	await jest.advanceTimersByTimeAsync(ms);
};
const notices = (): string[] => Notice.notices.filter((n) => n === NOTICE);

/** Open the pool window from the keyboard-focused detail row Stamina control (what a keyboard user does). */
function openPool(root: HTMLElement): HTMLElement {
	const opener = ctl(root, 'init.detail.stamina');
	opener.focus();
	opener.click();
	expect(modalEl()).not.toBeNull();
	return opener;
}

let closeOriginal: () => void = () => undefined;
beforeEach(() => {
	jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
	Notice.notices.length = 0;
	// Real Obsidian hands focus back to the control that held it when a modal opened, synchronously inside `close()`, and only while
	// that control is still in the document. The shared Modal mock does not, so the two ends of it are stood in for.
	const openers = new WeakMap<object, Element | null>();
	const open = Modal.prototype.open;
	const close = Modal.prototype.close;
	closeOriginal = close;
	jest.spyOn(Modal.prototype, 'open').mockImplementation(function (this: Modal) {
		openers.set(this, document.activeElement);
		open.call(this);
	});
	jest.spyOn(Modal.prototype, 'close').mockImplementation(function (this: Modal) {
		close.call(this);
		const opener = openers.get(this) as HTMLElement | null | undefined;
		if (opener && opener !== document.body && opener.isConnected) opener.focus();
	});
});
afterEach(() => {
	jest.restoreAllMocks();
	jest.useRealTimers();
	document.body.innerHTML = '';
});

describe('SC-608: an outside edit redraws the tracker while a window is open (Reading view, Live Preview)', () => {
	test('[O01] Reading view order (the new section is drawn first): the window closes, one Notice, focus on the rebuilt Stamina control with the ring', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		const fresh = await mount(SQUAD_EDITED, old.pane);
		old.view.unload(); // Obsidian throws the old section away
		old.root.remove();
		await later();
		expect(modalEl()).toBeNull();
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.detail.stamina'));
		expect(document.activeElement?.matches(':focus-visible') ?? true).toBe(true);
	});

	test('[O02] Live Preview order (the window closes first, the new widget arrives later): focus lands once it is built', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		old.view.unload();
		old.root.remove();
		await later(45); // Live Preview's widget arrives 10-45 ms after the close (windowHandoff.ts); a literal, so a shortened TTL goes red
		expect(modalEl()).toBeNull();
		expect(document.activeElement).toBe(document.body); // nothing to hand it to yet
		const fresh = await mount(SQUAD_EDITED, old.pane);
		await later();
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.detail.stamina'));
	});

	test('[O27] Live Preview order, the new widget arrives 2.9 s after the close: the watch is still waiting for it (Notice and focus)', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		old.view.unload();
		old.root.remove();
		await later(2900);
		const fresh = await mount(SQUAD_EDITED, old.pane);
		await later();
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.detail.stamina'));
	});

	test('[O28] ...but one that arrives 3.1 s after the close finds the watch gone: no Notice, no focus', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		old.view.unload();
		old.root.remove();
		await later(3100);
		const fresh = await mount(SQUAD_EDITED, old.pane);
		await later();
		expect(notices()).toHaveLength(0);
		expect(document.activeElement).toBe(document.body);
		expect(fresh.root.contains(document.activeElement)).toBe(false);
	});

	test('[O03] the Conditions window: focus lands on the rebuilt Add Condition button, the same hero\'s', async () => {
		const old = await mount(TRACKER);
		const opener = ctl(old.root, 'init.cond.add');
		opener.focus();
		opener.click();
		const input = ctl<HTMLInputElement>(modalEl()!, 'cond.add');
		input.click();
		ctl<HTMLInputElement>(modalEl()!, 'cond.input').value = 'daz'; // half typed: dropped with the window
		const fresh = await mount(TRACKER_EDITED, old.pane);
		old.view.unload();
		old.root.remove();
		await later();
		expect(modalEl()).toBeNull();
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.cond.add', 0));
	});

	test('[O04] the hero Stamina window: focus lands on the rebuilt hero Stamina control', async () => {
		const old = await mount(TRACKER);
		const opener = ctl(old.root, 'init.hero.stamina');
		opener.focus();
		opener.click();
		const fresh = await mount(TRACKER_EDITED, old.pane);
		old.view.unload();
		old.root.remove();
		await later();
		expect(modalEl()).toBeNull();
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.hero.stamina'));
	});

	test('[O05] the creature Stamina window: focus lands on the rebuilt control of the same creature', async () => {
		const old = await mount(TRACKER);
		const cell = ctl(old.root, 'init.cell.stamina', 1); // Ogre #2
		cell.focus();
		cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		expect(modalEl()).not.toBeNull();
		const fresh = await mount(TRACKER_EDITED, old.pane);
		old.view.unload();
		old.root.remove();
		await later();
		expect(modalEl()).toBeNull();
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.cell.stamina', 1));
	});

	test('[O06] the Reset encounter confirm hands off its own token: focus lands on the rebuilt Reset encounter item', async () => {
		const old = await mount(TRACKER);
		const item = ctl(old.root, 'init.reset-encounter');
		item.focus();
		item.click();
		expect(modalEl()).not.toBeNull();
		const fresh = await mount(TRACKER_EDITED, old.pane);
		old.view.unload();
		old.root.remove();
		await later();
		expect(modalEl()).toBeNull();
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.reset-encounter'));
	});

	test('[O16] Live Preview order with the Reset encounter item: the hand-off waits for the chrome panel the pipeline adds after the root', async () => {
		const old = await mount(TRACKER);
		const item = ctl(old.root, 'init.reset-encounter');
		item.focus();
		item.click();
		old.view.unload();
		old.root.remove();
		await later(45); // Live Preview's widget arrives 10-45 ms after the close (windowHandoff.ts); a literal, so a shortened TTL goes red
		const fresh = await mount(TRACKER_EDITED, old.pane);
		await later();
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.reset-encounter')); // not the root: the item exists by then
	});

	test('[O07] opened with the mouse (focus was not inside the tracker): the Notice shows, nothing is focused', async () => {
		const old = await mount(SQUAD);
		ctl(old.root, 'init.detail.stamina').click(); // nothing held focus
		const fresh = await mount(SQUAD_EDITED, old.pane);
		old.view.unload();
		old.root.remove();
		await later();
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(document.body);
		expect(fresh.root.hasAttribute('tabindex')).toBe(false);
	});

	test('[O08] the control that held focus is gone from the redrawn tracker: its family\'s last control, else the tracker root, never <body>', async () => {
		const old = await mount(TRACKER);
		const opener = ctl(old.root, 'init.cell.stamina', 2); // Ogre #3
		opener.focus();
		opener.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		const shrunk = TRACKER_EDITED.replace('amount: 3', 'amount: 2'); // the edit removed an Ogre
		const fresh = await mount(shrunk, old.pane);
		old.view.unload();
		old.root.remove();
		await later();
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.cell.stamina', 1));
		// ...and with no control of that family at all (every creature gone), the root takes it
		const second = await mount(TRACKER);
		const cell = ctl(second.root, 'init.cell.stamina', 0);
		cell.focus();
		cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		const none = await mount(src(HEROES, ['enemy_groups: []'], malice(9)), second.pane);
		second.view.unload();
		second.root.remove();
		await later();
		expect(document.activeElement).toBe(none.root);
	});

	test('[O09] the redrawn block has the same disk content (the view\'s own save, a re-render): no Notice, and focus still comes back', async () => {
		const old = await mount(SQUAD, undefined, 'Encounter.md', true);
		openPool(old.root);
		const fresh = await mount(SQUAD, old.pane, 'Encounter.md', true);
		old.view.unload();
		old.root.remove();
		await later();
		expect(modalEl()).toBeNull();
		expect(notices()).toHaveLength(0);
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.detail.stamina')); // a Live Preview own save used to drop it on <body>
	});

	test('[O10] the tracker is gone (the note was closed, the edit deleted the block): nothing is shown or focused', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		old.view.unload();
		old.root.remove();
		await later(60);
		expect(modalEl()).toBeNull();
		expect(notices()).toHaveLength(0);
		expect(document.activeElement).toBe(document.body);
	});

	test('[O11] focus that the user has put elsewhere is not taken; the Notice still follows the redraw', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		const other = document.body.appendChild(document.createElement('input'));
		const fresh = await mount(SQUAD_EDITED, old.pane);
		old.view.unload();
		old.root.remove();
		other.focus(); // the user clicked into another field before the hand-off ran...
		other.blur(); // ...and out of it again: focus is free once more, but it is no longer ours to give
		await later();
		expect(document.activeElement).toBe(document.body);
		expect(notices()).toHaveLength(1);
		expect(fresh.root.contains(document.activeElement)).toBe(false);
	});

	test('[O12] focus sitting on the dying view\'s own control (Obsidian\'s focus return, Live Preview) counts as free', async () => {
		const old = await mount(SQUAD);
		const opener = openPool(old.root);
		old.view.unload(); // closes the window; the mock's focus return lands on the still-connected opener
		expect(document.activeElement).toBe(opener);
		const fresh = await mount(SQUAD_EDITED, old.pane); // the old root is still in the document, still holding focus, while the new one is built
		await later();
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.detail.stamina'));
	});

	test('[O13] only the tracker at the same slot takes it: another pane\'s copy of the note, and another note\'s tracker in this pane, do not', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		const otherPane = await mount(SQUAD_EDITED); // the same note in another leaf
		const embed = old.pane.appendChild(document.createElement('div'));
		embed.className = 'internal-embed';
		const otherNote = await mount(SQUAD_EDITED, embed, 'Other.md'); // another note's tracker, embedded in this pane
		old.view.unload();
		old.root.remove();
		await later();
		expect(document.activeElement).toBe(document.body);
		expect(notices()).toHaveLength(0);
		const mine = await mount(SQUAD_EDITED, old.pane);
		await later();
		expect(document.activeElement).toBe(ctl(mine.root, 'init.detail.stamina'));
		expect([otherPane.root, otherNote.root].some((r) => r.contains(document.activeElement))).toBe(false);
	});

	test('[O15] two trackers in one note: the window of the SECOND one hands focus to the second, not to the first', async () => {
		const first = await mount(TRACKER);
		const second = await mount(SQUAD, first.pane); // the same pane, below the first
		openPool(second.root);
		const fresh = await mount(SQUAD_EDITED, first.pane); // only the second block was edited: the first section is not redrawn
		second.view.unload();
		second.root.remove();
		await later();
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.detail.stamina'));
		expect(first.root.contains(document.activeElement)).toBe(false);
	});

	test('[O17] a pane that holds trackers of several notes (the sidebar): another note\'s tracker that lands at the same position is not the successor', async () => {
		const leaf = document.body.appendChild(document.createElement('div'));
		leaf.className = 'workspace-leaf'; // no reading / source view inside: the leaf is the scope, as in the sidebar
		await mount(TRACKER, leaf, 'Other.md');
		const mine = await mount(SQUAD, leaf, 'Encounter.md');
		openPool(mine.root);
		mine.view.unload(); // the panel was removed...
		mine.root.remove();
		const third = await mount(SQUAD_EDITED, leaf, 'Third.md'); // ...and another note's tracker took its place
		await later(60);
		expect(notices()).toHaveLength(0);
		expect(document.activeElement).toBe(document.body);
		expect(third.root.contains(document.activeElement)).toBe(false);
	});

	test('[O18] focus the window\'s own close puts outside the tracker is not taken (the focusin guard is installed only after the close)', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		const other = document.body.appendChild(document.createElement('input'));
		jest.spyOn(Modal.prototype, 'close').mockImplementation(function (this: Modal) {
			closeOriginal.call(this);
			other.focus(); // another component takes focus as the window goes
		});
		const fresh = await mount(SQUAD_EDITED, old.pane);
		old.view.unload();
		old.root.remove();
		await later();
		expect(document.activeElement).toBe(other);
		expect(notices()).toHaveLength(1);
		expect(fresh.root.contains(document.activeElement)).toBe(false);
	});

	test('[O19] an outside edit that changes only bytes the model drops (a YAML comment): Notice and focus, like any other outside edit', async () => {
		const old = await mount(SQUAD, undefined, 'Encounter.md', true);
		openPool(old.root);
		const fresh = await mount(SQUAD.replace('value: 3', 'value: 3 # synced from phone'), old.pane, 'Encounter.md', true);
		old.view.unload();
		old.root.remove();
		await later();
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.detail.stamina'));
	});

	test('[O20] a tracker inserted above the open one by the same edit: the Notice shows, focus is NOT moved to the wrong tracker', async () => {
		const first = await mount(TRACKER);
		const second = await mount(SQUAD, first.pane);
		openPool(second.root);
		const inserted = await mount(SQUAD_EDITED.replace('Alice', 'Newt'), first.pane); // the edit inserts a tracker between the two...
		const fresh = await mount(SQUAD_EDITED, first.pane); // ...and changes the second
		second.view.unload();
		second.root.remove();
		await later();
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(document.body);
		expect([first.root, inserted.root, fresh.root].some((r) => r.contains(document.activeElement))).toBe(false);
	});

	test('[O20b] one edit deletes the tracker ABOVE the open one and changes the open one: the slot points past the end, the Notice still shows, focus is not moved', async () => {
		const first = await mount(TRACKER);
		const second = await mount(SQUAD, first.pane);
		openPool(second.root);
		const fresh = await mount(SQUAD_EDITED, first.pane);
		first.view.unload();
		first.root.remove();
		second.view.unload();
		second.root.remove();
		await later(700);
		expect(modalEl()).toBeNull();
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(document.body);
		expect(fresh.root.contains(document.activeElement)).toBe(false);
	});

	test('[O20c] a callout rebuilt as a whole by the tracker\'s own save (the sibling gets a new root with the content it had, the open one\'s tracker arrives 700 ms later): no Notice', async () => {
		const first = await mount(TRACKER, undefined, 'Encounter.md', true);
		const second = await mount(SQUAD, first.pane, 'Encounter.md', true);
		openPool(second.root);
		first.view.unload();
		first.root.remove();
		second.view.unload();
		second.root.remove();
		await mount(TRACKER, first.pane, 'Encounter.md', true); // the sibling, rebuilt, unchanged
		await later(700);
		expect(notices()).toHaveLength(0);
		const fresh = await mount(SQUAD, first.pane, 'Encounter.md', true); // what the save wrote: the same content
		await later(700);
		expect(notices()).toHaveLength(0);
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.detail.stamina'));
	});

	test('[O20d] GH #252: a callout redrawn because the OTHER tracker was edited (the open one comes back unchanged): one Notice, focus lands on the open one', async () => {
		const callout = newPane().appendChild(document.createElement('div'));
		callout.className = 'callout';
		const first = await mount(TRACKER, callout, 'Encounter.md', true);
		const second = await mount(SQUAD, callout, 'Encounter.md', true);
		openPool(second.root);
		first.view.unload();
		first.root.remove();
		second.view.unload();
		second.root.remove();
		const redrawn = document.createElement('div'); // the callout comes into the page with both cards built
		await mount(`# edited elsewhere\n${TRACKER}`, redrawn, 'Encounter.md', true);
		const fresh = await mount(SQUAD, redrawn, 'Encounter.md', true);
		callout.append(...Array.from(redrawn.children));
		await later(700);
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.detail.stamina'));
	});

	test('[O21] the inserted tracker is invalid (an error card): the Notice shows at once, nothing is focused, nothing waits for the TTL', async () => {
		const first = await mount(TRACKER);
		const second = await mount(SQUAD, first.pane);
		openPool(second.root);
		await mount(src(HEROES, malice(5)), first.pane); // no enemy_groups: the pipeline draws an error card
		await mount(SQUAD_EDITED, first.pane);
		second.view.unload();
		second.root.remove();
		await later();
		expect(notices()).toHaveLength(1);
		expect(document.activeElement).toBe(document.body);
	});

	test('[O22] a burst of outside edits (Sync) redraws the block again and again: focus follows each redraw, one Notice', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		let current = await mount(SQUAD_EDITED, old.pane);
		old.view.unload();
		old.root.remove();
		await later();
		expect(document.activeElement).toBe(ctl(current.root, 'init.detail.stamina'));
		for (const value of [4, 5, 6]) {
			await later(1400); // the next redraw of the burst comes about 1.4 s after the last one (the watch stays armed 1.5 s); a literal, so a shortened SETTLE goes red
			const previous = current;
			current = await mount(SQUAD_EDITED.replace('value: 9', `value: ${value}`), old.pane); // the next edit of the burst
			previous.view.unload(); // discards the control that held focus
			previous.root.remove();
			await later();
			expect(document.activeElement).toBe(ctl(current.root, 'init.detail.stamina'));
		}
		expect(notices()).toHaveLength(1);
	});

	test('[O23] ...but once the user has moved focus, a later redraw of the burst does not take it back', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		const first = await mount(SQUAD_EDITED, old.pane);
		old.view.unload();
		old.root.remove();
		await later();
		const other = document.body.appendChild(document.createElement('input'));
		other.focus();
		other.blur();
		const next = await mount(SQUAD_EDITED.replace('value: 9', 'value: 4'), old.pane);
		first.view.unload();
		first.root.remove();
		await later();
		expect(document.activeElement).toBe(document.body);
		expect(next.root.contains(document.activeElement)).toBe(false);
	});

	test('[O24] unloading the plugin cancels a hand-off that is waiting: no Notice, no focus when the new tracker appears later', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		old.view.unload();
		old.root.remove();
		old.plugin.unload();
		const fresh = await mount(SQUAD_EDITED, old.pane);
		await later();
		expect(notices()).toHaveLength(0);
		expect(document.activeElement).toBe(document.body);
		expect(fresh.root.contains(document.activeElement)).toBe(false);
	});

	test('[O25] the view wrote while its window was open (a condition added), then Live Preview redraws it from that write: same disk content, no Notice, focus comes back', async () => {
		const old = await mount(TRACKER, undefined, 'Encounter.md', true);
		const opener = ctl(old.root, 'init.cond.add');
		opener.focus();
		opener.click();
		ctl(modalEl()!, 'cond.add').click();
		const input = ctl<HTMLInputElement>(modalEl()!, 'cond.input');
		input.value = 'daz';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		await later(500); // the 400 ms write
		expect(old.writes).toHaveLength(1);
		const fresh = await mount(old.writes[0], old.pane, 'Encounter.md', true); // the widget Live Preview draws for that write
		old.view.unload();
		old.root.remove();
		await later();
		expect(notices()).toHaveLength(0);
		expect(document.activeElement).toBe(ctl(fresh.root, 'init.cond.add', 0));
	});

	test('[O26] the watch does not outlive its settle period: a redraw long after the burst is not claimed', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		const first = await mount(SQUAD_EDITED, old.pane);
		old.view.unload();
		old.root.remove();
		await later(HANDOFF_SETTLE_MS + 300);
		expect(document.activeElement).toBe(ctl(first.root, 'init.detail.stamina'));
		const next = await mount(SQUAD_EDITED.replace('value: 9', 'value: 4'), old.pane);
		first.view.unload();
		first.root.remove();
		await later();
		expect(document.activeElement).toBe(document.body);
		expect(next.root.contains(document.activeElement)).toBe(false);
	});

	test('[O14] the tracker\'s own Apply shows no Notice and keeps its focus hand-back', async () => {
		const old = await mount(SQUAD);
		openPool(old.root);
		const modal = modalEl()!;
		ctl<HTMLInputElement>(modal, 'pool.damage-amount').value = '3';
		ctl<HTMLInputElement>(modal, 'pool.minion-count').value = '1';
		ctl(modal, 'pool.apply-damage').click();
		ctl(modal, 'pool.apply').click();
		await later();
		expect(modalEl()).toBeNull();
		expect(notices()).toHaveLength(0);
		expect(document.activeElement).toBe(ctl(old.root, 'init.detail.stamina'));
	});
});

// SC-652 -- the pinned sidebar's "is the block unchanged?" check (`update()` of a refreshed model against what the view loaded or wrote).
// A tracker with a reserved `prefs:` / `collapsed:` line is written WITH that line in front, and the record kept that text where the check
// compares a model serialization (which has no such line), so a refresh with the block as the view just wrote it closed an open window with the
// "changed outside" Notice. SC-652 keeps unknown-only `prefs:` and `collapsed: yes` on a write, which widened it. Driven the way the sidebar
// drives it: `prepareModel` (which pops the reserved lines), then `update()` on the mounted view (no `lastKnownBody`: the sidebar's host cannot tell).
describe.each([
	['no reserved line', ''],
	['an unknown-only prefs map', 'prefs:\n  boardDensity: compact\n'],
	['collapsed: yes', 'collapsed: yes\n'],
	['collapsed: true', 'collapsed: true\n'],
	['an applied pref', 'prefs:\n  reduceMotion: true\n'],
])('SC-652: the pinned sidebar refreshes a tracker with %s while its window is open', (_label, reserved) => {
	const SOURCE = `${reserved}${TRACKER}`;
	async function refresh(view: InitiativeView, body: string): Promise<void> {
		const d = makeDeps();
		const { model } = await prepareModel(initiativeElement, body, { prefs: d.prefs, refs: d.refs, validation: d.validation, sourcePath: 'Encounter.md' });
		await view.update(model as EncounterData);
	}
	/** Open the Conditions window and add a condition in it: the tracker writes while the window stays open. */
	async function addCondition(old: Mounted): Promise<void> {
		const opener = ctl(old.root, 'init.cond.add');
		opener.focus();
		opener.click();
		ctl(modalEl()!, 'cond.add').click();
		const input = ctl<HTMLInputElement>(modalEl()!, 'cond.input');
		input.value = 'daz';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		await later(PERSIST_DEBOUNCE_MS + 50);
		expect(old.writes).toHaveLength(1);
	}
	const lineCount = (body: string, key: string): number => body.split('\n').filter((l) => new RegExp(`^${key}\\s*:`).test(l)).length;
	let warn: jest.SpyInstance;
	beforeEach(() => {
		warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
	});
	afterEach(() => warn.mockRestore());

	test('the block as the view just wrote it (an echo, or an edit elsewhere in the note): the window stays open, no Notice, the reserved line is written once', async () => {
		const old = await mount(SOURCE);
		await addCondition(old);
		expect(lineCount(old.writes[0], 'prefs')).toBe(reserved.startsWith('prefs') ? 1 : 0);
		expect(lineCount(old.writes[0], 'collapsed')).toBe(reserved.startsWith('collapsed') ? 1 : 0);
		await refresh(old.view, old.writes[0]);
		expect(modalEl()).not.toBeNull();
		expect(notices()).toHaveLength(0);
	});

	test('a genuine outside edit of the block still closes the window with one Notice', async () => {
		const old = await mount(SOURCE);
		await addCondition(old);
		await refresh(old.view, old.writes[0].replace(/value: \d+/, 'value: 9'));
		expect(modalEl()).toBeNull();
		expect(notices()).toHaveLength(1);
	});
});
