// GH #200 — which creature's details are open is view state: a roster click never writes the note. It is remembered on the
// view and in `cx.session` (block key, one slot), addressed by group name + ordinal among same-named groups and creature
// name + ordinal among same-named creatures. A `selectedInstanceKey` already in a note is still read, as the creature
// shown first, and every save writes it back as it was. Driven through the REAL ElementPipeline; a second `run` on the
// same deps is a fresh view of the same block (what Live Preview draws after the view's own save).
import { ElementPipeline } from '../../../src/framework/pipeline';
import type { ElementPipelineDeps } from '../../../src/framework/pipeline';
import type { BlockHost, RenderMode } from '../../../src/framework/host/BlockHost';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import { createThemeService } from '../../../src/framework/seams/theme';
import { createPreferenceStore } from '../../../src/framework/seams/prefs';
import { DSE_PREF_DESCRIPTORS } from '../../../src/prefs/catalog';
import { createRollService } from '../../../src/framework/roll/service';
import type { PrefsStorage } from '../../../src/framework/seams/prefs';
import { createReferenceService } from '../../../src/framework/seams/refs';
import { createValidationService } from '../../../src/framework/validation';
import { createSessionStore } from '../../../src/framework/session';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { App, Plugin, parseYaml } from '../../mocks/obsidian';
import { initiativeElement } from '../../../src/elements/initiative/definition';
import { InitiativeView } from '../../../src/elements/initiative/view';
import { parse } from '../../../src/elements/initiative/model';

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

/** Where the block sits: `line` is read by `blockKey()` when it is asked, as a real host's is. */
type Place = { line: number };

/** One drawn tracker: a fresh view on a fresh host, sharing `deps` (and so the session store) with the others. */
async function draw(deps: ElementPipelineDeps, source: string, place: Place = { line: 0 }) {
	const replaceSource = jest.fn(async (_s: string) => true);
	const containerEl = document.createElement('div');
	document.body.appendChild(containerEl);
	let view: InitiativeView | undefined;
	const host = {
		mode: 'reading' as RenderMode,
		sourcePath: 'Encounter.md',
		containerEl,
		canPersist: true,
		addChild: (c: InitiativeView) => {
			if (c instanceof InitiativeView) view = c;
			c.load();
			return c;
		},
		getBlockInfo: () => ({ language: 'ds-initiative', lineStart: place.line, lineEnd: place.line + 40 }),
		replaceSource,
		blockKey: () => `Encounter.md::ds-initiative::${place.line}`,
	};
	await new ElementPipeline(deps).run(initiativeElement, source, host as unknown as BlockHost);
	const root = containerEl.firstElementChild as HTMLElement;
	const writes = (): string[] => replaceSource.mock.calls.map((c) => c[0]);
	return { root, view: view!, writes, last: () => writes()[writes().length - 1] };
}
type Drawn = Awaited<ReturnType<typeof draw>>;

const flush = () => jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 50);

const ctl = (root: Element, id: string, n = 0): HTMLElement => {
	const el = root.querySelectorAll<HTMLElement>(`[data-dse-control="${id}"]`)[n];
	if (!el) throw new Error(`no [data-dse-control="${id}"][${n}]`);
	return el;
};
const groups = (root: Element): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('.dse-init__groupbody'));
const select = (root: Element, key: string, group = 0): void => groups(root)[group].querySelector<HTMLElement>(`.dse-init__cell[data-instance-key="${key}"]`)!.click();
/** Per group: the creature the detail row names, and the names of the cells drawn pressed. */
const shown = (root: Element): Array<[string, string[]]> =>
	groups(root).map((g) => [
		g.querySelector('.dse-init__detail .dse-init__name')!.textContent!,
		Array.from(g.querySelectorAll<HTMLElement>('.dse-init__cell[aria-pressed="true"]')).map((c) => c.getAttribute('data-instance-key')!),
	]);
const malicePlus = (root: Element): void => (root.querySelector('button[aria-label="Increase Malice"]') as HTMLElement).click();

const group = (name: string, creatures: Array<[string, number]>, extra = ''): string =>
	`  - name: ${name}\n${extra}    creatures:\n${creatures.map(([n, amount]) => `      - name: ${n}\n        max_stamina: 60\n        amount: ${amount}\n`).join('')}`;
const note = (...enemyGroups: string[]): string => `heroes:\n  - name: Alice\n    max_stamina: 30\nenemy_groups:\n${enemyGroups.join('')}malice:\n  value: 3\n`;

const OGRES = note(group('Ogres', [['Ogre', 3]]));
const SQUAD = note(
	'  - name: Goblins\n    is_squad: true\n    creatures:\n      - name: Goblin\n        max_stamina: 4\n        amount: 3\n        squad_role: minion\n      - name: Boss\n        max_stamina: 30\n        amount: 1\n        squad_role: captain\n',
);

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
	jest.useRealTimers();
	document.body.innerHTML = '';
});

describe('#200: selecting a creature does not write the note', () => {
	test('a click: no write, not after the debounce and not at unload', async () => {
		const d = await draw(makeDeps(), OGRES);
		select(d.root, '0-2');
		expect(shown(d.root)).toEqual([['Ogre #2', ['0-2']]]);
		await flush();
		d.view.unload();
		await flush();
		expect(d.writes()).toEqual([]);
	});

	test('the note after click + Malice + is byte for byte the note after Malice + alone', async () => {
		const [picked, plain] = [await draw(makeDeps(), OGRES), await draw(makeDeps(), OGRES)];
		select(picked.root, '0-2');
		malicePlus(picked.root);
		malicePlus(plain.root);
		await flush();
		expect(picked.writes()).toHaveLength(1);
		expect(picked.last()).toBe(plain.last());
		expect(picked.last()).not.toContain('selectedInstanceKey');
	});

	const pool = (root: Element): void => {
		ctl(root, 'init.detail.stamina').click();
		const modal = document.body.lastElementChild as HTMLElement;
		const inputs = modal.querySelectorAll<HTMLInputElement>('.dse-sedit__apply-input');
		inputs[0].value = '2';
		inputs[1].value = '1';
		(modal.querySelector('button[aria-label="Apply Damage"]') as HTMLElement).click();
	};
	test.each([
		['Malice +', OGRES, 'Ogre #2', (d: Drawn) => malicePlus(d.root)],
		['Advance round', OGRES, 'Ogre #2', (d: Drawn) => ctl(d.root, 'init.round.advance').click()],
		['a minion pool Apply', SQUAD, 'Goblin #2', (d: Drawn) => pool(d.root)],
		[
			'an outside update(model)',
			OGRES,
			'Ogre #2',
			(d: Drawn) => {
				const next = OGRES.replace('value: 3', 'value: 9');
				void d.view.update(parse(parseYaml(next), next));
			},
		],
	])('the selection survives %s', async (_what, source, name, act) => {
		const d = await draw(makeDeps(), source);
		select(d.root, '0-2');
		act(d);
		await flush();
		expect(shown(d.root)).toEqual([[name, ['0-2']]]);
	});
});

describe('#200: a fresh view of the block', () => {
	test.each([
		['the same block key', 0, 0, 'Ogre #2', ['0-2']],
		["a different block's key", 0, 7, 'Ogre #1', []],
	])('with %s', async (_what, clickedAt, drawnAt, name, pressed) => {
		const deps = makeDeps();
		select((await draw(deps, OGRES, { line: clickedAt })).root, '0-2');
		expect(shown((await draw(deps, OGRES, { line: drawnAt })).root)).toEqual([[name, pressed]]);
	});

	test('after the block moved down and saved: the selection follows to the new key', async () => {
		const deps = makeDeps();
		const place = { line: 0 };
		const d = await draw(deps, OGRES, place);
		select(d.root, '0-2');
		place.line = 1; // a line typed above the block: the card is moved, not redrawn
		malicePlus(d.root);
		await flush();
		expect(shown((await draw(deps, d.last(), { line: 1 })).root)).toEqual([['Ogre #2', ['0-2']]]);
	});

	test('a view that never selected anything does not drop another view\'s selection when it saves', async () => {
		const deps = makeDeps();
		const [a, b] = [await draw(deps, OGRES), await draw(deps, OGRES)];
		select(a.root, '0-2');
		malicePlus(b.root);
		await flush();
		expect(shown((await draw(deps, b.last())).root)).toEqual([['Ogre #2', ['0-2']]]);
	});

	const OGRE_GROUP = group('Ogres', [['Ogre', 3]]);
	const RAT_GROUP = group('Rats', [['Rat', 3]]);
	const TWIN = group('Mob', [['Ogre', 3]]);
	test.each([
		[
			'two groups keep a selection each',
			note(OGRE_GROUP, RAT_GROUP),
			[[0, '0-2'], [1, '0-3']],
			note(OGRE_GROUP, RAT_GROUP),
			[['Ogre #2', ['0-2']], ['Rat #3', ['0-3']]],
		],
		[
			'two same-named groups are told apart',
			note(TWIN, TWIN),
			[[1, '0-3']],
			note(TWIN, TWIN),
			[['Ogre #1', []], ['Ogre #3', ['0-3']]],
		],
		[
			'a group inserted above does not take the selection',
			note(RAT_GROUP),
			[[0, '0-2']],
			note(OGRE_GROUP, RAT_GROUP),
			[['Ogre #1', []], ['Rat #2', ['0-2']]],
		],
	] as Array<[string, string, Array<[number, string]>, string, Array<[string, string[]]>]>)('%s', async (_what, before, clicks, after, expected) => {
		const deps = makeDeps();
		const d = await draw(deps, before);
		for (const [g, key] of clicks) select(d.root, key, g);
		expect(shown((await draw(deps, after)).root)).toEqual(expected);
	});

	const TWO_KINDS = note(group('Ogres', [['Ogre', 2], ['Troll', 2], ['Wolf', 2]]));
	test.each([
		['its creature was removed', '1-2', note(group('Ogres', [['Ogre', 2], ['Wolf', 2]])), ['Ogre #1', []]],
		['`amount` was lowered past it', '1-2', note(group('Ogres', [['Ogre', 2], ['Troll', 1], ['Wolf', 2]])), ['Ogre #1', []]],
		['its group is gone', '1-2', note(group('Rats', [['Rat', 2]])), ['Rat #1', []]],
		['a creature above it was removed (it keeps its own)', '1-2', note(group('Ogres', [['Troll', 2], ['Wolf', 2]])), ['Troll #2', ['0-2']]],
	] as Array<[string, string, string, [string, string[]]]>)('a selection when %s', async (_what, key, after, expected) => {
		const deps = makeDeps();
		select((await draw(deps, TWO_KINDS)).root, key);
		expect(shown((await draw(deps, after)).root)).toEqual([expected]);
	});
});

describe('#200: a `selectedInstanceKey` already in the note', () => {
	const KEYED = note(group('Ogres', [['Ogre', 3]], '    selectedInstanceKey: 0-2\n'));

	test('it is shown first, a click wins over it, and a save writes the note\'s key back unchanged', async () => {
		const deps = makeDeps();
		const d = await draw(deps, KEYED);
		expect(shown(d.root)).toEqual([['Ogre #2', ['0-2']]]);
		select(d.root, '0-3');
		expect(shown((await draw(deps, KEYED)).root)).toEqual([['Ogre #3', ['0-3']]]);
		malicePlus(d.root);
		await flush();
		expect(parseYaml(d.last()).enemy_groups[0].selectedInstanceKey).toBe('0-2');
		expect(shown(d.root)).toEqual([['Ogre #3', ['0-3']]]);
	});

	const reset = (d: Drawn, button: 'confirm' | 'cancel'): void => {
		ctl(d.root, 'init.reset-encounter').click();
		ctl(document.body.lastElementChild as HTMLElement, `init.reset-encounter.${button}`).click();
	};

	test('Reset encounter removes it and forgets the click: the first creature, also in a fresh view', async () => {
		const deps = makeDeps();
		const d = await draw(deps, KEYED);
		select(d.root, '0-3');
		reset(d, 'confirm');
		await flush();
		expect(d.last()).not.toContain('selectedInstanceKey');
		expect(shown(d.root)).toEqual([['Ogre #1', []]]);
		expect(shown((await draw(deps, d.last())).root)).toEqual([['Ogre #1', []]]);
	});

	test('Cancel keeps both', async () => {
		const deps = makeDeps();
		const d = await draw(deps, KEYED);
		select(d.root, '0-3');
		reset(d, 'cancel');
		await flush();
		expect(d.writes()).toEqual([]);
		expect(shown(d.root)).toEqual([['Ogre #3', ['0-3']]]);
		expect(shown((await draw(deps, KEYED)).root)).toEqual([['Ogre #3', ['0-3']]]);
	});
});
