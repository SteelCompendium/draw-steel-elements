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

/** Where the block sits: `line` is read by `blockKey()` when it is asked, as a real host's is. `doc`: the note as this card's view
 *  holds it, with the fence on `line` (default: the block alone, under `line` empty lines). */
type Place = { line: number; doc?: string };

const fence = (source: string): string => `\`\`\`ds-initiative\n${source.trimEnd()}\n\`\`\``;

/** What `syncSameLeaf` reads of the plugin's view registry. */
type Entry = { view: InitiativeView; released: boolean };
const makeRegistry = () => {
	const entries: Entry[] = [];
	return { entries, liveEntries: (): Entry[] => [...entries] };
};

/** One drawn tracker: a fresh view on a fresh host, sharing `deps` (and so the session store) with the others. `parent` is where the
 *  card sits (null: out of the page); with `registry` the card is listed there, as a reading-mode card is in the plugin's. */
async function draw(
	deps: ElementPipelineDeps,
	source: string,
	place: Place = { line: 0 },
	{ parent = document.body, registry }: { parent?: Element | null; registry?: ReturnType<typeof makeRegistry> } = {},
) {
	const replaceSource = jest.fn(async (_s: string) => true);
	const containerEl = document.createElement('div');
	parent?.appendChild(containerEl);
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
		registry,
		drawnPosition: () => ({
			text: place.doc ?? `${'\n'.repeat(place.line)}${fence(source)}\n`,
			language: 'ds-initiative',
			lineStart: place.line,
			lineEnd: place.line + source.split('\n').length,
			body: source.trimEnd(),
		}),
	};
	await new ElementPipeline(deps).run(initiativeElement, source, host as unknown as BlockHost);
	const root = containerEl.firstElementChild as HTMLElement;
	const writes = (): string[] => replaceSource.mock.calls.map((c) => c[0]);
	const entry: Entry = { view: view!, released: false };
	registry?.entries.push(entry);
	return { root, containerEl, entry, view: view!, writes, last: () => writes()[writes().length - 1] };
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
			'two same-named creatures in a group are told apart',
			note(group('Mob', [['Ogre', 2], ['Ogre', 2]])),
			[[0, '1-2']],
			note(group('Mob', [['Ogre', 2], ['Ogre', 2]])),
			[['Ogre #2', ['1-2']]],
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

	test('a view that selects in another group does not drop the first view\'s selection', async () => {
		const deps = makeDeps();
		const both = note(OGRE_GROUP, RAT_GROUP);
		const [a, b] = [await draw(deps, both), await draw(deps, both)];
		select(a.root, '0-2');
		select(b.root, '0-3', 1);
		expect(shown((await draw(deps, both)).root)).toEqual([['Ogre #2', ['0-2']], ['Rat #3', ['0-3']]]);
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

describe('#200: the other trackers of the block in the same tab (Reading view and Live Preview each keep one)', () => {
	const leaf = (): HTMLElement => {
		const el = document.body.appendChild(document.createElement('div'));
		el.className = 'workspace-leaf';
		return el;
	};

	const SYNCED = [['Ogre #2', ['0-2']]];
	const UNTOUCHED = [['Ogre #1', []]];
	test.each([
		['in the same leaf', 'here', 'stays', SYNCED],
		['in another leaf', 'there', 'stays', UNTOUCHED],
		['out of the page, last seen in this leaf', 'here', 'leaves', SYNCED],
		['out of the page, last seen in another leaf', 'there', 'leaves', UNTOUCHED],
		['out of the page and never in a leaf', 'nowhere', 'stays', SYNCED],
		['in the page outside any leaf (a hover popover)', 'body', 'stays', UNTOUCHED],
	])('a pick reaches a tracker %s?', async (_what, where, then, expected) => {
		const [deps, registry, here, there] = [makeDeps(), makeRegistry(), leaf(), leaf()];
		const parent = { here, there, body: document.body, nowhere: null }[where as 'here'];
		const a = await draw(deps, OGRES, { line: 0 }, { parent: here, registry });
		const b = await draw(deps, OGRES, { line: 0 }, { parent, registry });
		if (then === 'leaves') b.containerEl.remove();
		select(a.root, '0-2');
		expect(shown(b.root)).toEqual(expected);
	});

	// Which block the other card is drawn from, in one leaf. `a` picks; each place is the note as that card's view holds it.
	const block = fence(OGRES);
	const quoted = block.split('\n').map((l) => `> ${l}`).join('\n');
	const lines = block.split('\n').length;
	const [one, later] = [{ line: 0, doc: `${block}\n` }, { line: 2, doc: `typed\n\n${block}\n` }];
	const twins = `${block}\n\n${block}\n`;
	const callouts = `${quoted}\n\n${quoted}\n`;
	const OTHER = OGRES.replace('value: 3', 'value: 4');
	test.each([
		['the same block, its view holding the note from before text was typed above', later, one, OGRES, SYNCED],
		['an identical twin further down', { line: 0, doc: twins }, { line: lines + 1, doc: twins }, OGRES, UNTOUCHED],
		['an identical twin in another callout', { line: 0, doc: callouts }, { line: lines + 1, doc: callouts }, OGRES, UNTOUCHED],
		['the same place, its view holding the note from before a second tracker was added', { line: 0, doc: twins }, one, OGRES, UNTOUCHED],
		['the same place holding a block that reads differently', one, one, OTHER, UNTOUCHED],
	] as Array<[string, Place, Place, string, typeof SYNCED]>)('a pick reaches %s?', async (_what, picker, other, source, expected) => {
		const [deps, registry, here] = [makeDeps(), makeRegistry(), leaf()];
		const a = await draw(deps, OGRES, picker, { parent: here, registry });
		const b = await draw(deps, source, other, { parent: here, registry });
		select(a.root, '0-2');
		expect(shown(b.root)).toEqual(expected);
	});

	test('it follows each pick, and only its open creature is redrawn: no write, no focus, the typed quick-add stays', async () => {
		const [deps, registry, here] = [makeDeps(), makeRegistry(), leaf()];
		const a = await draw(deps, OGRES, { line: 0 }, { parent: here, registry });
		const b = await draw(deps, OGRES, { line: 0 }, { parent: here, registry });
		const box = b.root.querySelector<HTMLInputElement>('.dse-init__malice-quickadd-label')!;
		box.value = 'Feyt';
		for (const key of ['0-2', '0-3']) {
			select(a.root, key);
			expect(shown(b.root)).toEqual([[`Ogre #${key.slice(2)}`, [key]]]);
		}
		select(b.root, '0-1');
		expect(shown(a.root)).toEqual([['Ogre #1', ['0-1']]]);
		expect(b.root.querySelector('.dse-init__malice-quickadd-label')).toBe(box); // the same box: nothing else was rebuilt
		expect(box.value).toBe('Feyt');
		expect(document.activeElement).toBe(document.body);
		await flush();
		expect([...a.writes(), ...b.writes()]).toEqual([]);
		malicePlus(b.root);
		await flush();
		expect(shown((await draw(deps, b.last())).root)).toEqual([['Ogre #1', ['0-1']]]); // its save re-stores the newest pick, not an old one
	});

	test('a tracker unloaded meanwhile is left alone, and the pick does not throw', async () => {
		const [deps, registry, here] = [makeDeps(), makeRegistry(), leaf()];
		const a = await draw(deps, OGRES, { line: 0 }, { parent: here, registry });
		const b = await draw(deps, OGRES, { line: 0 }, { parent: here, registry });
		b.entry.released = true;
		b.view.unload();
		b.containerEl.remove();
		expect(() => select(a.root, '0-2')).not.toThrow();
		expect(shown(b.root)).toEqual(UNTOUCHED);
	});

	test('a pick in a tracker outside any leaf does not throw and reaches no other', async () => {
		const [deps, registry, here] = [makeDeps(), makeRegistry(), leaf()];
		const a = await draw(deps, OGRES, { line: 0 }, { registry });
		const b = await draw(deps, OGRES, { line: 0 }, { parent: here, registry });
		expect(() => select(a.root, '0-2')).not.toThrow();
		expect(shown(b.root)).toEqual(UNTOUCHED);
	});

	test('Reset encounter in one leaves the other without the old pick', async () => {
		const [deps, registry, here] = [makeDeps(), makeRegistry(), leaf()];
		const a = await draw(deps, OGRES, { line: 0 }, { parent: here, registry });
		const b = await draw(deps, OGRES, { line: 0 }, { parent: here, registry });
		select(b.root, '0-3'); // the other one holds the pick itself
		expect(shown(b.root)).toEqual([['Ogre #3', ['0-3']]]);
		ctl(a.root, 'init.reset-encounter').click();
		ctl(document.body.lastElementChild as HTMLElement, 'init.reset-encounter.confirm').click();
		await flush();
		expect(shown(b.root)).toEqual(UNTOUCHED);
		expect(b.writes()).toEqual([]);
	});
});
