// GH #251 — an outside edit to a pinned block's `prefs:` map or its collapse keys (`collapsed:` / `collapsible:` / `collapse_default:`) updates
// the open sidebar card. The card is refreshed in place (SC-662), and the reserved keys used to stay the ones the block had at the first draw.
// The rules:
//   - `prefs:`: the card's `data-dse-*` attributes are what a fresh draw of the block would have (a removed override follows the global value
//     again);
//   - collapse keys that CHANGED resolve again down the ladder a fresh draw uses (the reader's own toggle > the block's keys > the preference);
//   - collapse keys that did not change keep the live fold, whatever else in the block or the note changed.
// Harness: the real stack (sendToSidebar -> DseSidebarView -> SidebarPanel -> SidebarBlockHost -> ElementPipeline), as sidebarPendingSave.test.ts.
import { App, Notice, Plugin, TFile, parseYaml } from '../../mocks/obsidian';
import { initializeElementFrameworkV2, registerFrameworkElementDefinitions } from 'main';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { DseSidebarView, VIEW_TYPE_DSE_SIDEBAR } from '@/framework/sidebar/DseSidebarView';
import type { DseSidebarServices } from '@/framework/sidebar/DseSidebarView';
import { sendToSidebar } from '@/framework/sidebar/registration';
import { resetDroppedWriteNotices } from '@/framework/host/droppedWriteNotice';
import type { PreferenceStore } from '@/framework/seams/prefs';

const NOT_SAVED = 'Draw Steel Elements: a change to a block in Session was not saved — the block changed on disk first.';

/** Real "modify" delivery on this test's own vault (the shared mock's `on` is a no-op); see sidebarInitiative.test.ts. */
function withRealModifyEvents(app: App): { fireModify: (file: TFile) => void } {
	const listeners: Array<(file: TFile) => void> = [];
	const vault = app.vault as unknown as {
		on: (name: string, cb: (...args: any[]) => any) => any;
		process: (file: TFile, fn: (data: string) => string) => Promise<string>;
	};
	vault.on = (name: string, cb: (...args: any[]) => any) => {
		if (name === 'modify') listeners.push(cb);
		return { unsubscribe: () => {} };
	};
	const originalProcess = vault.process.bind(vault);
	vault.process = async (file: TFile, fn: (data: string) => string) => {
		const result = await originalProcess(file, fn);
		for (const cb of listeners.slice()) cb(file);
		return result;
	};
	return { fireModify: (file: TFile) => { for (const cb of listeners.slice()) cb(file); } };
}

interface Env {
	app: App;
	services: DseSidebarServices;
	prefs: PreferenceStore;
	fireModify: (file: TFile) => void;
}
function setup(): Env {
	const app = new App();
	const plugin = new Plugin(app);
	const frameworkV2 = initializeElementFrameworkV2(app as any, plugin as any, DEFAULT_SETTINGS);
	registerFrameworkElementDefinitions(frameworkV2.registry);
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
	const { fireModify } = withRealModifyEvents(app);
	return { app, services, prefs: frameworkV2.services.prefs, fireModify };
}

/** Await `p` while the fake clock ticks 1 ms at a time: the mock vault's reads take a `setTimeout(0)` hop each. */
async function pump<T>(p: Promise<T>): Promise<T> {
	let done = false;
	const finished = p.finally(() => {
		done = true;
	});
	while (!done) await jest.advanceTimersByTimeAsync(1);
	return finished;
}
const later = (ms: number): Promise<void> => jest.advanceTimersByTimeAsync(ms);

const q = <T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string): T => {
	const el = root.querySelector<T>(sel);
	if (!el) throw new Error(`no ${sel}`);
	return el;
};
const control = <T extends HTMLElement = HTMLElement>(root: ParentNode, id: string): T => q<T>(root, `[data-dse-control="${id}"]`);

/** Pin the block of `alias` in `path` (the note is seeded first, `cursorLine` picks one of several) and hand back its panel. */
async function pin(env: Env, path: string, content: string, alias: string, cursorLine?: number): Promise<HTMLElement> {
	if (!env.app.vault.getAbstractFileByPath(path)) env.app.vault.setFile(path, content);
	await pump(sendToSidebar(env.services, path, alias, cursorLine));
	await later(100);
	const view = env.app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0].view as unknown as DseSidebarView;
	if (!view.contentEl.isConnected) document.body.appendChild(view.contentEl);
	const panels = view.contentEl.querySelectorAll<HTMLElement>('.dse-sidebar__panel');
	return panels[panels.length - 1];
}
const card = (panel: HTMLElement): HTMLElement => q(panel, '.dse-sidebar__panel-body > [data-dse-element]');

/** An edit by someone else: the note is rewritten and the vault says so. */
async function outsideEdit(env: Env, path: string, edit: (content: string) => string): Promise<void> {
	const file = env.app.vault.getAbstractFileByPath(path) as TFile;
	const before = env.app.vault.getContent(path)!;
	const after = edit(before);
	if (after === before) throw new Error('the outside edit changed nothing');
	env.app.vault.setFile(path, after);
	env.fireModify(file);
	await later(30);
}
const content = (env: Env, path: string): string => env.app.vault.getContent(path)!;
function blockBody(env: Env, path: string, lang: string): any {
	const lines = content(env, path).split('\n');
	const i = lines.indexOf('```' + lang);
	return parseYaml(lines.slice(i + 1, lines.indexOf('```', i + 1)).join('\n'));
}

/** Every `data-dse-*` attribute of an element root: what CSS reads off a card. */
const dataAttrs = (el: HTMLElement): Record<string, string> =>
	Object.fromEntries(Array.from(el.attributes).filter((a) => a.name.startsWith('data-dse-')).map((a) => [a.name, a.value]));

/** The card a FRESH draw of the note's text gives (a new plugin, a new session), for "the refresh equals a redraw". */
async function freshAttrs(noteText: string, alias: string): Promise<Record<string, string>> {
	const env = setup();
	const panel = await pin(env, 'Fresh.md', noteText, alias);
	return dataAttrs(card(panel));
}

const collapsed = (panel: HTMLElement): boolean => card(panel).getAttribute('data-dse-collapsed') === 'on';
const panels = (panel: HTMLElement): { chrome: number; summary: number } => ({
	chrome: card(panel).querySelectorAll('.dse-chrome').length,
	summary: card(panel).querySelectorAll('.dse-chrome-summary').length,
});
/** The reader's own press on the Collapse / Expand control. */
const toggle = (panel: HTMLElement, which: 'collapse' | 'expand'): void => control(panel, `chrome.${which}`).click();

const note = (alias: string, ...body: string[]): string => ['# Session', '', 'ABOVE', '', '```' + alias, ...body, '```', '', 'BELOW', ''].join('\n');

const STATBLOCK = [
	'type: statblock', 'name: Goblin Warrior', 'level: 1', 'role: Harrier', 'organization: Horde', 'keywords:', '  - Goblin', 'ev: "3"', 'stamina: "15"', 'speed: 5',
	'size: 1S', 'stability: 0', 'free_strike: 2', 'might: -2', 'agility: 2', 'reason: 0', 'intuition: 0', 'presence: -1', 'features:',
	'  - type: feature', '    feature_type: ability', '    name: Spear Charge', '    ability_type: Signature Ability', '    keywords:', '      - Melee',
	'    usage: Main action', '    distance: Melee 1', '    target: One creature', '    effects:', '      - effect: The goblin charges.',
];
const STATBLOCK_NOTE = note('ds-statblock', ...STATBLOCK);
const COUNTER_NOTE = note('ds-counter', 'name: Health', 'current_value: 1', 'max_value: 3', 'min_value: 0');
const STAMINA_NOTE = note('ds-stamina-bar', 'max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 5');
const MONTAGE_NOTE = note('ds-montage', 'title: Cross', 'rounds: 2', 'success_limit: 5', 'failure_limit: 3', 'participants:', '  - name: Kira', 'current_round: 1');
const INITIATIVE_NOTE = note(
	'ds-initiative', 'heroes:', '  - name: "Alice"', '    max_stamina: 30', 'enemy_groups:', '  - name: "Goblin Squad"', '    is_squad: true', '    creatures:',
	'      - { name: Goblin, max_stamina: 4, amount: 5, squad_role: minion }', 'malice:', '  value: 3',
);

/** The two views that keep their own window open over a refresh and then do not rebuild the card (SC-608 / SC-650): how to open that window, how to
 *  make it write, and what the write leaves in the block. */
const OWN_WINDOW = {
	montage: {
		alias: 'ds-montage',
		text: MONTAGE_NOTE,
		first: 'title: Cross',
		open: (panel: HTMLElement): void => control(panel, 'montage.bar.log').click(),
		save: (): void => control(document, 'montage.log.submit').click(),
		saved: { entries: [{ hero: 'Kira' }] },
	},
	initiative: {
		alias: 'ds-initiative',
		text: INITIATIVE_NOTE,
		first: 'heroes:',
		open: (panel: HTMLElement): void => control(panel, 'init.cond.add').click(),
		save: (): void => {
			control(document, 'cond.add').click();
			const input = control<HTMLInputElement>(document, 'cond.input');
			input.value = 'daz';
			input.dispatchEvent(new Event('input', { bubbles: true }));
			input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		},
		saved: { heroes: [{ name: 'Alice', conditions: [expect.anything()] }] },
	},
} as const;

/** How many chrome panels are put on the card from now on. */
function countChromeBuilds(panel: HTMLElement): () => number {
	let built = 0;
	const observer = new MutationObserver((records) => {
		for (const record of records) for (const node of Array.from(record.addedNodes)) if ((node as HTMLElement).classList?.contains('dse-chrome')) built++;
	});
	observer.observe(card(panel), { childList: true, subtree: true });
	return () => built;
}

/** Put `lines` at the top of the block that starts with `first`. */
const addAbove = (first: string, ...lines: string[]) => (c: string): string => c.replace(`${first}\n`, `${lines.join('\n')}\n${first}\n`);
const drop = (...lines: string[]) => (c: string): string => c.replace(`${lines.join('\n')}\n`, '');
const swap = (from: string, to: string) => (c: string): string => c.replace(from, to);

beforeEach(() => {
	jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
	Notice.notices.length = 0;
	resetDroppedWriteNotices();
});
afterEach(() => {
	jest.restoreAllMocks();
	jest.useRealTimers();
	document.body.innerHTML = '';
});

describe('GH #251: an outside edit of `prefs:` reaches the pinned card', () => {
	test('[RK01] overrides added by an outside edit are stamped on the card, exactly as a fresh draw stamps them', async () => {
		const env = setup();
		const panel = await pin(env, 'Session.md', STATBLOCK_NOTE, 'ds-statblock');
		const root = card(panel);
		expect(root.getAttribute('data-dse-density')).toBe('comfortable');

		await outsideEdit(env, 'Session.md', addAbove('type: statblock', 'prefs:', '  sbDensity: compact', '  sbStats: ledger', '  kwUsage: grid'));

		expect(card(panel)).toBe(root);
		expect(root.getAttribute('data-dse-density')).toBe('compact');
		expect(root.getAttribute('data-dse-sb-stats')).toBe('ledger');
		expect(root.getAttribute('data-dse-kwusage')).toBe('grid');
		expect(dataAttrs(root)).toEqual(await freshAttrs(content(env, 'Session.md'), 'ds-statblock'));
	});

	test('[RK02] a changed override shows its new value, and one removed override goes back to the global value while the others stay', async () => {
		const env = setup();
		const start = addAbove('type: statblock', 'prefs:', '  sbDensity: compact', '  sbStats: ledger')(STATBLOCK_NOTE);
		const panel = await pin(env, 'Session.md', start, 'ds-statblock');

		await outsideEdit(env, 'Session.md', swap('sbStats: ledger', 'sbStats: gridc'));
		expect(card(panel).getAttribute('data-dse-sb-stats')).toBe('gridc');
		expect(card(panel).getAttribute('data-dse-density')).toBe('compact');

		await outsideEdit(env, 'Session.md', drop('  sbStats: gridc'));
		expect(card(panel).getAttribute('data-dse-sb-stats')).toBe('grid');
		expect(card(panel).getAttribute('data-dse-density')).toBe('compact');
		expect(dataAttrs(card(panel))).toEqual(await freshAttrs(content(env, 'Session.md'), 'ds-statblock'));
	});

	test('[RK03] the whole map deleted: every attribute is the global one again, and the card then follows the global setting live', async () => {
		const env = setup();
		const start = addAbove('type: statblock', 'prefs:', '  sbDensity: compact', '  kwUsage: text')(STATBLOCK_NOTE);
		const panel = await pin(env, 'Session.md', start, 'ds-statblock');
		const root = card(panel);

		await env.prefs.set('sbDensity', 'comfortable');
		expect(root.getAttribute('data-dse-density')).toBe('compact'); // an override holds against the global setting

		await outsideEdit(env, 'Session.md', drop('prefs:', '  sbDensity: compact', '  kwUsage: text'));
		expect(root.getAttribute('data-dse-density')).toBe('comfortable');
		expect(root.getAttribute('data-dse-kwusage')).toBe('crest');

		await env.prefs.set('sbDensity', 'compact');
		await env.prefs.set('kwUsage', 'ledger');
		expect(root.getAttribute('data-dse-density')).toBe('compact');
		expect(root.getAttribute('data-dse-kwusage')).toBe('ledger');
		await env.prefs.set('sbDensity', 'comfortable');
		expect(root.getAttribute('data-dse-density')).toBe('comfortable');
	});

	test('[RK04] an override changed twice: only the newest value is pinned (no earlier read re-stamps an old one on a global change)', async () => {
		const env = setup();
		const start = addAbove('type: statblock', 'prefs:', '  sbStats: ledger')(STATBLOCK_NOTE);
		const panel = await pin(env, 'Session.md', start, 'ds-statblock');

		await outsideEdit(env, 'Session.md', swap('sbStats: ledger', 'sbStats: gridc'));
		await outsideEdit(env, 'Session.md', swap('sbStats: gridc', 'sbStats: grid'));
		await env.prefs.set('sbStats', 'ledger');
		expect(card(panel).getAttribute('data-dse-sb-stats')).toBe('grid');
		await env.prefs.set('sbStats', 'gridc');
		expect(card(panel).getAttribute('data-dse-sb-stats')).toBe('grid');
	});

	test('[RK05] a map that is rejected (not a map, or only unusable keys) falls back to the global values, warns, and the card is drawn', async () => {
		const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const env = setup();
		const start = addAbove('type: statblock', 'prefs:', '  sbDensity: compact')(STATBLOCK_NOTE);
		const panel = await pin(env, 'Session.md', start, 'ds-statblock');
		const root = card(panel);

		await outsideEdit(env, 'Session.md', swap('prefs:\n  sbDensity: compact\n', 'prefs: compact\n'));
		expect(card(panel)).toBe(root);
		expect(root.getAttribute('data-dse-density')).toBe('comfortable');
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('must be a map'));
		expect(panel.textContent).toContain('Goblin Warrior');

		await outsideEdit(env, 'Session.md', swap('prefs: compact\n', 'prefs:\n  sbDensity: compact\n'));
		expect(root.getAttribute('data-dse-density')).toBe('compact');
		await outsideEdit(env, 'Session.md', swap('sbDensity: compact', 'sbCharLine: one\n  nonsense: 1'));
		expect(root.getAttribute('data-dse-density')).toBe('comfortable');
		expect(root.getAttribute('data-dse-sb-charline')).toBe('two'); // a build-time key: never per block
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('unknown per-block pref "nonsense"'));
	});

	test('[RK06] a print under way while the block loses its `printPreview:` override: paper keeps the print scheme, and afterwards the card has the global value', async () => {
		const original = (window as unknown as { matchMedia?: unknown }).matchMedia;
		(window as unknown as { matchMedia: unknown }).matchMedia = (media: string) => ({ media, matches: false, addEventListener: () => undefined, removeEventListener: () => undefined });
		try {
			const env = setup();
			const start = addAbove('type: statblock', 'prefs:', '  printPreview: "on"')(STATBLOCK_NOTE);
			const panel = await pin(env, 'Session.md', start, 'ds-statblock');
			expect(card(panel).getAttribute('data-dse-print')).toBe('on');

			window.dispatchEvent(new Event('beforeprint'));
			await outsideEdit(env, 'Session.md', drop('prefs:', '  printPreview: "on"'));
			expect(card(panel).getAttribute('data-dse-print')).toBe('on'); // still printing
			window.dispatchEvent(new Event('afterprint'));
			expect(card(panel).getAttribute('data-dse-print')).toBe('off');
		} finally {
			(window as unknown as { matchMedia?: unknown }).matchMedia = original;
		}
	});
});

describe('GH #251: an outside edit of the collapse keys reaches the pinned card', () => {
	test('[RK07] `collapsed: true` added folds the open card, removing it unfolds it, and `false` -> `true` folds it again', async () => {
		const env = setup();
		const panel = await pin(env, 'Session.md', COUNTER_NOTE, 'ds-counter');
		const root = card(panel);
		expect(collapsed(panel)).toBe(false);

		await outsideEdit(env, 'Session.md', addAbove('name: Health', 'collapsed: true'));
		expect(card(panel)).toBe(root);
		expect(collapsed(panel)).toBe(true);
		expect(panels(panel)).toEqual({ chrome: 1, summary: 1 });

		await outsideEdit(env, 'Session.md', drop('collapsed: true'));
		expect(collapsed(panel)).toBe(false);
		await outsideEdit(env, 'Session.md', addAbove('name: Health', 'collapsed: false'));
		expect(collapsed(panel)).toBe(false);
		await outsideEdit(env, 'Session.md', swap('collapsed: false', 'collapsed: true'));
		expect(collapsed(panel)).toBe(true);
		expect(panels(panel)).toEqual({ chrome: 1, summary: 1 });
	});

	test('[RK08] `collapsible: false` removes the control and expands (never stuck); removing it gives the control back, the card as a redraw would have it', async () => {
		const env = setup();
		const panel = await pin(env, 'Session.md', addAbove('name: Health', 'collapsed: true')(COUNTER_NOTE), 'ds-counter');
		expect(collapsed(panel)).toBe(true);

		await outsideEdit(env, 'Session.md', addAbove('name: Health', 'collapsible: false'));
		expect(collapsed(panel)).toBe(false);
		expect(card(panel).querySelector('[data-dse-control="chrome.collapse"], [data-dse-control="chrome.expand"]')).toBeNull();
		expect(card(panel).querySelector('.dse-chrome-summary')).toBeNull();

		await outsideEdit(env, 'Session.md', drop('collapsible: false'));
		expect(collapsed(panel)).toBe(true); // the note still says `collapsed: true`
		expect(panels(panel)).toEqual({ chrome: 1, summary: 1 });
	});

	test('[RK09] `collapse_default:` on ds-stamina (the element\'s own model holds that key) folds and unfolds the pinned card', async () => {
		const env = setup();
		const panel = await pin(env, 'Session.md', STAMINA_NOTE, 'ds-stamina-bar');
		await outsideEdit(env, 'Session.md', addAbove('max_stamina: 20', 'collapse_default: true'));
		expect(collapsed(panel)).toBe(true);
		await outsideEdit(env, 'Session.md', swap('collapse_default: true', 'collapse_default: false'));
		expect(collapsed(panel)).toBe(false);
		await outsideEdit(env, 'Session.md', swap('collapse_default: false', 'collapsible: false'));
		expect(collapsed(panel)).toBe(false);
		expect(card(panel).querySelector('[data-dse-control="chrome.collapse"]')).toBeNull();
	});

	test('[RK10] an outside edit to another line leaves the fold alone: the reader\'s fold, the note\'s fold, and an open card after "Start collapsed" was switched on', async () => {
		const env = setup();
		const reader = await pin(env, 'Session.md', COUNTER_NOTE, 'ds-counter');
		toggle(reader, 'collapse');
		await outsideEdit(env, 'Session.md', swap('current_value: 1', 'current_value: 2'));
		expect(collapsed(reader)).toBe(true);
		expect(control<HTMLInputElement>(reader, 'counter.input').value).toBe('2');

		const env2 = setup();
		const byNote = await pin(env2, 'Session.md', addAbove('name: Health', 'collapsed: true')(COUNTER_NOTE), 'ds-counter');
		await outsideEdit(env2, 'Session.md', swap('current_value: 1', 'current_value: 2'));
		expect(collapsed(byNote)).toBe(true);

		const env3 = setup();
		const open = await pin(env3, 'Session.md', COUNTER_NOTE, 'ds-counter');
		await env3.prefs.set('collapseDefault', true);
		await outsideEdit(env3, 'Session.md', swap('current_value: 1', 'current_value: 2'));
		expect(collapsed(open)).toBe(false); // SC-644: a flip never folds a block on screen, and neither does an edit elsewhere
		await env3.prefs.set('collapseDefault', false);
	});

	test('[RK11] the reader\'s own toggle wins over a changed `collapsed:` line, as it does on the card in the note', async () => {
		const env = setup();
		const panel = await pin(env, 'Session.md', COUNTER_NOTE, 'ds-counter');
		toggle(panel, 'collapse');
		toggle(panel, 'expand');
		await outsideEdit(env, 'Session.md', addAbove('name: Health', 'collapsed: true'));
		expect(collapsed(panel)).toBe(false);

		const env2 = setup();
		const folded = await pin(env2, 'Session.md', COUNTER_NOTE, 'ds-counter');
		toggle(folded, 'collapse');
		await outsideEdit(env2, 'Session.md', addAbove('name: Health', 'collapsed: false'));
		expect(collapsed(folded)).toBe(true);
		// `collapsible: false` removes the control and expands; with it gone again the reader's fold is back, as after a redraw of the note.
		await outsideEdit(env2, 'Session.md', addAbove('name: Health', 'collapsible: false'));
		expect(collapsed(folded)).toBe(false);
		await outsideEdit(env2, 'Session.md', drop('collapsible: false'));
		expect(collapsed(folded)).toBe(true);
	});

	test('[RK12] a whole-block reference card: a `collapsed: true` line written above the code folds the pinned card, and removing it unfolds it', async () => {
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const env = setup();
		const panel = await pin(env, 'Session.md', note('ds-scc', 'scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-warrior'), 'ds-scc');
		const root = card(panel);
		await outsideEdit(env, 'Session.md', addAbove('scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-warrior', 'collapsed: true'));
		expect(card(panel)).toBe(root);
		expect(collapsed(panel)).toBe(true);
		expect(panels(panel)).toEqual({ chrome: 1, summary: 1 });
		await outsideEdit(env, 'Session.md', drop('collapsed: true'));
		expect(collapsed(panel)).toBe(false);
	});
});

describe('GH #251: the refreshed card is the same card, saves keep the new lines', () => {
	test('[RK13] a press waiting out its debounce when the reserved keys change is refused with the dropped-write Notice; the next press writes and keeps the new lines', async () => {
		const env = setup();
		const panel = await pin(env, 'Session.md', COUNTER_NOTE, 'ds-counter');
		const root = card(panel);
		control(panel, 'counter.inc').click();
		await later(50);
		await outsideEdit(env, 'Session.md', addAbove('name: Health', 'prefs:', '  sbDensity: compact', 'collapsed: true'));
		await later(600);
		expect(blockBody(env, 'Session.md', 'ds-counter')).toMatchObject({ current_value: 1, collapsed: true, prefs: { sbDensity: 'compact' } });
		expect(Notice.notices.filter((n) => n === NOT_SAVED)).toHaveLength(1);
		expect(card(panel)).toBe(root);
		expect(collapsed(panel)).toBe(true);

		control(panel, 'counter.inc').click();
		await later(600);
		expect(blockBody(env, 'Session.md', 'ds-counter')).toMatchObject({ current_value: 2, collapsed: true, prefs: { sbDensity: 'compact' } });

		await outsideEdit(env, 'Session.md', drop('prefs:', '  sbDensity: compact'));
		control(panel, 'counter.inc').click();
		await later(600);
		const after = blockBody(env, 'Session.md', 'ds-counter');
		expect(after.current_value).toBe(3);
		expect(after.collapsed).toBe(true);
		expect(after.prefs).toBeUndefined();
	});

	test('[RK14] two pinned blocks in one note: editing one\'s keys leaves the other\'s look and fold alone', async () => {
		const env = setup();
		const two = ['# Session', '', '```ds-counter', 'name: Health', 'current_value: 1', 'max_value: 3', 'min_value: 0', '```', '', '```ds-counter', 'name: Other', 'current_value: 2', 'max_value: 5', 'min_value: 0', '```', ''].join('\n');
		const first = await pin(env, 'Session.md', two, 'ds-counter', 3);
		const second = await pin(env, 'Session.md', two, 'ds-counter', 11);
		const otherBefore = dataAttrs(card(second));

		await outsideEdit(env, 'Session.md', addAbove('name: Health', 'prefs:', '  sbDensity: compact', 'collapsed: true'));

		expect(collapsed(first)).toBe(true);
		expect(card(first).getAttribute('data-dse-density')).toBe('compact');
		expect(dataAttrs(card(second))).toEqual(otherBefore);
		expect(panels(first)).toEqual({ chrome: 1, summary: 1 });
		expect(panels(second)).toEqual({ chrome: 1, summary: 1 });
	});
});

describe('GH #251: a view that keeps its window open over the refresh, and so does not rebuild the card', () => {
	test.each([
		['RK15', 'montage', 'collapsed: true'],
		['RK16', 'montage', 'collapsible: false'],
		['RK17', 'initiative', 'collapsed: true'],
		['RK18', 'initiative', 'collapsible: false'],
	] as const)('[%s] %s window open, `%s` added: the card changes at once, the window stays open and still saves, the line is kept once', async (_id, kind, line) => {
		const { alias, text, first, open, save, saved } = OWN_WINDOW[kind];
		const env = setup();
		const panel = await pin(env, 'Session.md', line === 'collapsible: false' ? addAbove(first, 'collapsed: true')(text) : text, alias);
		open(panel);
		await later(20);
		const built = countChromeBuilds(panel);

		await outsideEdit(env, 'Session.md', addAbove(first, line));

		expect(document.querySelector('.dse-modal')).not.toBeNull();
		expect(Notice.notices).toEqual([]);
		expect(collapsed(panel)).toBe(line === 'collapsed: true');
		expect(panels(panel)).toEqual({ chrome: 1, summary: line === 'collapsed: true' ? 1 : 0 });
		expect(card(panel).querySelector('[data-dse-control="chrome.collapse"]') === null).toBe(line === 'collapsible: false');
		expect(built()).toBe(1);

		save();
		await later(600);
		expect(blockBody(env, 'Session.md', alias)).toMatchObject(saved);
		expect(content(env, 'Session.md').match(new RegExp(line, 'g'))).toHaveLength(1);
		expect(collapsed(panel)).toBe(line === 'collapsed: true');
	});

	test('[RK19] the chrome is built once per changed key when the view rebuilds itself, and not at all for a `prefs:` edit while a window keeps the card', async () => {
		const env = setup();
		const counter = await pin(env, 'Session.md', COUNTER_NOTE, 'ds-counter');
		const rebuilt = countChromeBuilds(counter);
		await outsideEdit(env, 'Session.md', addAbove('name: Health', 'collapsed: true'));
		expect(rebuilt()).toBe(1);

		const env2 = setup();
		const montage = await pin(env2, 'Session.md', MONTAGE_NOTE, 'ds-montage');
		control(montage, 'montage.bar.log').click();
		await later(20);
		const chrome = q(card(montage), '.dse-chrome');
		await outsideEdit(env2, 'Session.md', addAbove('title: Cross', 'prefs:', '  sbDensity: compact'));
		expect(card(montage).getAttribute('data-dse-density')).toBe('compact');
		expect(q(card(montage), '.dse-chrome')).toBe(chrome);
		expect(document.querySelector('.dse-modal')).not.toBeNull();
	});
});

describe('GH #251: the pins and the serializer of an earlier read', () => {
	const listeners = (env: Env): Map<string, Set<unknown>> => (env.prefs as unknown as { listeners: Map<string, Set<unknown>> }).listeners;
	const listenerCount = (env: Env): number => [...listeners(env).values()].reduce((n, set) => n + set.size, 0);

	test('[RK20] a press pending, keys added and reverted before its refresh runs: the press is written WITHOUT the reverted lines', async () => {
		const env = setup();
		const panel = await pin(env, 'Session.md', COUNTER_NOTE, 'ds-counter');
		const file = env.app.vault.getAbstractFileByPath('Session.md') as TFile;
		const original = content(env, 'Session.md');
		control(panel, 'counter.inc').click();
		await later(50);
		env.app.vault.setFile('Session.md', addAbove('name: Health', 'prefs:', '  sbDensity: compact', 'collapsed: true')(original));
		env.fireModify(file);
		env.app.vault.setFile('Session.md', original);
		env.fireModify(file);
		await later(1000);
		const body = blockBody(env, 'Session.md', 'ds-counter');
		expect(body.current_value).toBe(2);
		expect(body.prefs).toBeUndefined();
		expect(body.collapsed).toBeUndefined();
	});

	test('[RK21] an override holds against a global change after the view rebuilt itself by the default `update()` (ds-counter)', async () => {
		const env = setup();
		const panel = await pin(env, 'Session.md', addAbove('name: Health', 'prefs:', '  sbDensity: compact')(COUNTER_NOTE), 'ds-counter');
		await outsideEdit(env, 'Session.md', swap('current_value: 1', 'current_value: 2'));
		await env.prefs.set('sbDensity', 'compact');
		await env.prefs.set('sbDensity', 'comfortable');
		expect(card(panel).getAttribute('data-dse-density')).toBe('compact');
	});

	test('[RK22] an override changed then removed follows the global setting; no subscription piles up and none outlives the panel', async () => {
		const env = setup();
		const panel = await pin(env, 'Session.md', addAbove('type: statblock', 'prefs:', '  sbStats: ledger')(STATBLOCK_NOTE), 'ds-statblock');
		const mounted = listenerCount(env);
		await outsideEdit(env, 'Session.md', swap('sbStats: ledger', 'sbStats: gridc'));
		expect(listenerCount(env)).toBe(mounted);
		await outsideEdit(env, 'Session.md', drop('prefs:', '  sbStats: gridc'));
		expect(listenerCount(env)).toBe(mounted - 1);
		await env.prefs.set('sbStats', 'ledger');
		expect(card(panel).getAttribute('data-dse-sb-stats')).toBe('ledger');
		await outsideEdit(env, 'Session.md', addAbove('type: statblock', 'prefs:', '  sbStats: grid'));
		control(panel, 'chrome.unpin').click();
		await later(50);
		expect(listeners(env).get('sbStats')?.size ?? 0).toBe(0);
	});
});
