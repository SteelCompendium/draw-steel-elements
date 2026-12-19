// SC-437 — the initiative tracker's combinatorial logic as tables (values x states x variants), driven through the REAL
// ElementPipeline with real clicks / key events on the controls' `data-dse-control` ids and read back from the bytes the
// host is asked to write. The e2e specs (e2e/specs/initiative/) then drive one plain scenario per manifest pair; this file
// holds the permutations that do not need a real browser. Scenario groups follow e2e/manifest/initiative.ts:
// T title edit, R round, M Malice, N turn, A action checklist, K captain, S selection, X reset.
import { ElementPipeline, prepareModel } from '../../../src/framework/pipeline';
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
import { App, Modal, Plugin, parseYaml } from '../../mocks/obsidian';
import { initiativeElement } from '../../../src/elements/initiative/definition';
import { ResetEncounterModal } from '../../../src/views/ResetEncounterModal';
import { DseModal } from '../../../src/framework/kit/managedModal';
import { attachObsidianKeymap, pressEscape } from '../_obsidianKeymap';

function makeHost(overrides: Partial<BlockHost> = {}) {
	const replaceSource = jest.fn(async (_s: string) => true);
	const containerEl = document.createElement('div');
	document.body.appendChild(containerEl);
	const host = {
		mode: 'reading' as RenderMode,
		sourcePath: 'Encounter.md',
		containerEl,
		canPersist: true,
		addChild: (c: unknown) => c,
		getBlockInfo: () => ({ language: 'ds-initiative', lineStart: 0, lineEnd: 40 }),
		replaceSource,
		blockKey: () => 'Encounter.md::ds-initiative::0',
		...overrides,
	};
	return host as unknown as BlockHost & { containerEl: HTMLElement; replaceSource: jest.Mock };
}

function makeDeps(vault: Record<string, string> = {}): ElementPipelineDeps {
	const app = new App();
	app.vault.setFile('Media/token_1.png', '');
	for (const [path, text] of Object.entries(vault)) app.vault.setFile(path, text);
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

/** Mount `src` and hand back the root plus readers for what was written. Fake timers: `flush()` lands the debounced write.
 *  A `vault` (notes the block's `statblock:` refs read) makes the mount use REAL timers instead: the vault read does not
 *  settle under fake ones, and `flush()` then waits the debounce out for real. */
async function mount(src: string, overrides: Partial<BlockHost> = {}, vault: Record<string, string> = {}) {
	const real = Object.keys(vault).length > 0;
	if (!real) jest.useFakeTimers();
	const host = makeHost(overrides);
	const deps = makeDeps(vault);
	await new ElementPipeline(deps).run(initiativeElement, src, host);
	const root = host.containerEl.firstElementChild as HTMLElement;
	const flush = async (): Promise<void> => {
		if (real) await new Promise((resolve) => setTimeout(resolve, PERSIST_DEBOUNCE_MS + 60));
		else await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 50);
	};
	const writes = (): string[] => host.replaceSource.mock.calls.map((c) => c[0] as string);
	const last = (): any => parseYaml(writes()[writes().length - 1]);
	return { host, root, flush, writes, last, deps };
}

/** The n-th node carrying a control id (throws when absent, so a missing control is a failure, not a silent no-op). */
const ctl = <T extends HTMLElement = HTMLElement>(root: Element, id: string, n = 0): T => {
	const el = root.querySelectorAll<T>(`[data-dse-control="${id}"]`)[n];
	if (!el) throw new Error(`no [data-dse-control="${id}"][${n}]`);
	return el;
};
const has = (root: Element, id: string): boolean => root.querySelector(`[data-dse-control="${id}"]`) !== null;
const press = (el: HTMLElement, key: string, init: KeyboardEventInit = {}): void => {
	el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
};

afterEach(() => {
	jest.useRealTimers();
	document.body.innerHTML = '';
});

const HEROES = ['heroes:', '  - name: "Alice"', '    max_stamina: 30', '  - name: "Bruno"', '    max_stamina: 40'];
const OGRES = ['enemy_groups:', '  - name: "Ogres"', '    creatures:', '      - name: "Ogre"', '        max_stamina: 60', '        amount: 3'];
const src = (...parts: string[][]): string => parts.map((p) => p.join('\n')).join('\n');
const TRACKER = src(HEROES, OGRES, ['malice:', '  value: 3']);

// ---------------------------------------------------------------------------------------------------- T. title edit

describe('[T] the title edit: open gesture x finish gesture x starting title x typed text', () => {
	const titled = (name: string): string => `name: "${name}"\n${TRACKER}`;
	const text = (root: Element): HTMLElement => root.querySelector('.dse-init__title-text') as HTMLElement;
	const field = (root: Element): HTMLTextAreaElement | null => root.querySelector('.dse-init__title-input');

	test.each([
		['click', (el: HTMLElement) => el.click(), true],
		['Enter', (el: HTMLElement) => press(el, 'Enter'), true],
		['Space', (el: HTMLElement) => press(el, ' '), true],
		['another key (a)', (el: HTMLElement) => press(el, 'a'), false],
		['Escape', (el: HTMLElement) => press(el, 'Escape'), false],
	])('[T01-T03] %s on the title text %s the editor', async (_gesture, act, opens) => {
		const { root } = await mount(titled('Old'));
		act(ctl(root, 'init.title'));
		expect(field(root) !== null).toBe(opens);
		expect(text(root).hidden).toBe(opens);
		if (opens) expect(ctl(root, 'init.title.input')).toBe(field(root));
	});

	test.each([
		// starting title, typed text, finish gesture, resulting title (undefined = no title key), writes
		['untitled', 'New', 'Enter', 'New', 1],
		['untitled', 'New', 'Shift+Enter', 'New', 1],
		['untitled', 'New', 'blur', 'New', 1],
		['untitled', 'New', 'Escape', undefined, 0],
		['untitled', '   ', 'blur', undefined, 0],
		['untitled', '   ', 'Enter', undefined, 0],
		['Old', 'New', 'Enter', 'New', 1],
		['Old', 'New', 'Shift+Enter', 'New', 1],
		['Old', 'New', 'blur', 'New', 1],
		['Old', 'New', 'Escape', 'Old', 0],
		['Old', '', 'Enter', undefined, 1],
		['Old', '   ', 'blur', undefined, 1],
		['Old', '  Old  ', 'Enter', 'Old', 0],
		['Old', 'Old', 'blur', 'Old', 0],
		['Old', 'two\nlines', 'Enter', 'two lines', 1],
	] as const)('[T04-T07] %s, typed %j, finished by %s -> title %j with %i write(s)', async (start, typed, finish, expected, writeCount) => {
		const { root, flush, writes, last } = await mount(start === 'untitled' ? TRACKER : titled(start));
		ctl(root, 'init.title').click();
		const input = ctl<HTMLTextAreaElement>(root, 'init.title.input');
		expect(input.value).toBe(start === 'untitled' ? '' : start);
		input.value = typed;
		if (finish === 'blur') input.dispatchEvent(new FocusEvent('blur'));
		else if (finish === 'Shift+Enter') press(input, 'Enter', { shiftKey: true });
		else press(input, finish);
		await flush();
		expect(field(root)).toBeNull(); // the editor is always gone afterwards
		expect(text(root).hidden).toBe(false);
		expect(text(root).textContent).toBe(expected ?? '');
		expect(root.querySelector('.dse-init__title')!.hasAttribute('data-empty')).toBe(expected === undefined);
		expect(writes()).toHaveLength(writeCount);
		if (writeCount) {
			if (expected === undefined) expect(last().name).toBeUndefined();
			else {
				expect(last().name).toBe(expected);
				expect(writes()[0].startsWith('name:')).toBe(true); // a title is written first, where an author puts it
			}
		}
	});

	test('[T04-T06] focus goes back to the text after Enter and Escape, and stays where the user put it after a blur', async () => {
		for (const finish of ['Enter', 'Escape', 'blur']) {
			const { root } = await mount(titled('Old'));
			ctl(root, 'init.title').click();
			const input = ctl<HTMLTextAreaElement>(root, 'init.title.input');
			input.value = 'Other';
			if (finish === 'blur') input.dispatchEvent(new FocusEvent('blur'));
			else press(input, finish);
			expect(document.activeElement === text(root)).toBe(finish !== 'blur');
			document.body.innerHTML = '';
		}
	});

	test.each(['Ambush: part 2', '# not a comment', '- dash first', 'true', 'null', '123', "it's", '"quoted"', 'a  b', '日本語'])(
		'[T04] the title %j survives a write and a re-parse unchanged',
		async (title) => {
			const { root, flush, last } = await mount(TRACKER);
			ctl(root, 'init.title').click();
			const input = ctl<HTMLTextAreaElement>(root, 'init.title.input');
			input.value = title;
			press(input, 'Enter');
			await flush();
			expect(last().name).toBe(title);
		},
	);
});

// ------------------------------------------------------------------------------------- R. round, N. turn taken

describe('[R] Advance round vs Reset turns: starting round x round_gain x what is marked', () => {
	const marked = (round: number | undefined, gain: number | undefined): string =>
		src(
			['heroes:', '  - name: "Alice"', '    max_stamina: 30', '    has_taken_turn: true', '    actions: { main: true, maneuver: false, move: true, triggered: true }',
				'  - name: "Bruno"', '    max_stamina: 40'],
			OGRES,
			['    has_taken_turn: true'],
			['malice:', '  value: 3', ...(gain === undefined ? [] : [`  round_gain: ${gain}`])],
			round === undefined ? [] : [`round: ${round}`],
		);
	const advance = (root: Element): void => ctl(root, 'init.round.advance').click();
	const resetTurns = (root: Element): void => ctl(root, 'init.reset-turns').click();

	test.each([
		// starting round, round_gain, resulting round, resulting Malice, log entries
		[undefined, undefined, 2, 3, 0],
		[1, undefined, 2, 3, 0],
		[4, undefined, 5, 3, 0],
		[1, 0, 2, 3, 0],
		[1, 2, 2, 5, 1],
		[4, 3, 5, 6, 1],
		[1, -2, 2, 1, 1], // a negative gain still applies...
		[1, -5, 2, 0, 1], // ...and stops at 0 (the log shows the -3 it applied, and the -5 asked for: SC-578)
	] as const)('[R01] Advance round from round %s with round_gain %s -> round %i, Malice %i, %i log entr(ies); every turn mark and checklist cleared', async (round, gain, nextRound, malice, logLen) => {
		const { root, flush, last, writes } = await mount(marked(round, gain));
		advance(root);
		await flush();
		expect(writes()).toHaveLength(1);
		const data = last();
		expect(data.round).toBe(nextRound);
		expect(data.malice.value).toBe(malice);
		expect(data.malice.log ?? []).toHaveLength(logLen);
		if (logLen) {
			// SC-578: `amount` is what the pool did (Malice went from 3 to `malice`); `requested` appears only when that differs from the gain.
			const applied = malice - 3;
			expect(data.malice.log[0]).toEqual({ round: nextRound, amount: applied, label: 'Round gain', ...(applied === gain ? {} : { requested: gain }) });
		}
		expect(data.heroes[0].has_taken_turn).toBe(false);
		expect(data.heroes[0].actions).toEqual({ main: false, maneuver: false, move: false, triggered: false });
		expect(data.heroes[1].actions).toBeUndefined(); // never toggled: nothing is fabricated
		expect(data.enemy_groups[0].has_taken_turn).toBe(false);
		expect(root.querySelector('.dse-init__round-value')!.textContent).toBe(`Round ${nextRound}`);
	});

	test.each([undefined, 1, 4])('[R02] Reset turns from round %s clears the same marks and leaves the round, Malice and log alone', async (round) => {
		const { root, flush, last, writes } = await mount(marked(round, 2));
		resetTurns(root);
		await flush();
		expect(writes()).toHaveLength(1);
		const data = last();
		expect(data.round).toBe(round);
		expect(data.malice).toEqual({ value: 3, round_gain: 2 });
		expect(data.heroes[0].has_taken_turn).toBe(false);
		expect(data.heroes[0].actions).toEqual({ main: false, maneuver: false, move: false, triggered: false });
		expect(data.enemy_groups[0].has_taken_turn).toBe(false);
		expect(root.querySelector('.dse-init__round-value')!.textContent).toBe(`Round ${round ?? 1}`);
	});

	test.each([
		[undefined, 'Advance round'],
		[0, 'Advance round'],
		[2, 'Advance round (+2 Malice)'],
		[-3, 'Advance round (-3 Malice)'],
	])('[R01] round_gain %s labels the Advance round button %j', async (gain, label) => {
		const { root } = await mount(marked(undefined, gain));
		expect(ctl(root, 'init.round.advance').getAttribute('aria-label')).toBe(label);
	});
});

describe('[N] turn taken: control x starting state, and the controls agree', () => {
	test.each([
		['init.hero.turn', false, true],
		['init.hero.turn', true, false],
		['init.hero.turnbox', false, true],
		['init.hero.turnbox', true, false],
	] as const)('[N01-N02] %s on a hero who %s taken a turn flips has_taken_turn to %s, in both controls, in one write', async (id, startTaken, expected) => {
		const source = src(['heroes:', '  - name: "Alice"', '    max_stamina: 30', `    has_taken_turn: ${startTaken}`], OGRES);
		const { root, flush, last, writes } = await mount(source);
		ctl(root, id).click();
		await flush();
		expect(writes()).toHaveLength(1);
		expect(last().heroes[0].has_taken_turn).toBe(expected);
		for (const control of ['init.hero.turn', 'init.hero.turnbox']) expect(ctl(root, control).getAttribute('aria-pressed')).toBe(String(expected));
		expect(ctl(root, 'init.hero.turn').hasAttribute('data-taken')).toBe(expected);
	});

	test.each([false, true])('[N03] the enemy group header button with has_taken_turn: %s flips the group only', async (startTaken) => {
		const source = src(HEROES, OGRES, [`    has_taken_turn: ${startTaken}`]);
		const { root, flush, last } = await mount(source);
		ctl(root, 'init.group.turn').click();
		await flush();
		expect(last().enemy_groups[0].has_taken_turn).toBe(!startTaken);
		expect(last().heroes.map((h: any) => h.has_taken_turn)).toEqual([undefined, undefined]);
		expect(ctl(root, 'init.group.turn').getAttribute('aria-pressed')).toBe(String(!startTaken));
	});

	test('[N01] two heroes keep their own turn state; only the clicked one changes', async () => {
		const { root, flush, last } = await mount(TRACKER);
		ctl(root, 'init.hero.turn', 1).click();
		await flush();
		expect(last().heroes.map((h: any) => h.has_taken_turn)).toEqual([undefined, true]);
		expect(ctl(root, 'init.hero.turn', 0).getAttribute('aria-pressed')).toBe('false');
	});
});

// -------------------------------------------------------------------------------------------------- A. action pips

describe('[A] action checklists: which slots end up pressed after a sequence of presses', () => {
	const slotsOf = (root: Element, id: string): Record<string, boolean> =>
		Object.fromEntries(Array.from(root.querySelectorAll<HTMLElement>(`[data-dse-control="${id}"]`)).map((b) => [b.getAttribute('data-slot')!, b.getAttribute('aria-pressed') === 'true']));
	const pressed = (slots: Record<string, boolean>): string[] => Object.keys(slots).filter((k) => slots[k]);

	test.each([
		[['main'], ['main']],
		[['move', 'triggered'], ['move', 'triggered']],
		[['main', 'maneuver', 'move', 'triggered'], ['main', 'maneuver', 'move', 'triggered']],
		[['main', 'main'], []],
		[['triggered', 'move', 'triggered'], ['move']],
	])('[A01] a hero: pressing %j leaves %j pressed (slots are independent), written on the hero only', async (presses, expected) => {
		const { root, flush, last } = await mount(TRACKER);
		const order = ['main', 'maneuver', 'move', 'triggered'];
		for (const slot of presses) ctl(root, 'init.hero.action', order.indexOf(slot)).click();
		await flush();
		const alice = root.querySelector('.dse-init__group--heroes .dse-init__entry') as HTMLElement;
		expect(pressed(slotsOf(alice, 'init.hero.action'))).toEqual(order.filter((s) => expected.includes(s)));
		expect(Object.keys(last().heroes[0].actions).sort()).toEqual(['main', 'maneuver', 'move', 'triggered']);
		expect(last().heroes[1].actions).toBeUndefined();
	});

	test('[A02] a creature instance: the four slots are bound to the SELECTED instance only', async () => {
		const { root, flush, last } = await mount(TRACKER);
		ctl(root, 'init.detail.action', 3).click(); // Triggered on Ogre #1
		ctl(root, 'init.cell.stamina', 1).click(); // select Ogre #2
		await flush();
		expect(pressed(slotsOf(root, 'init.detail.action'))).toEqual([]);
		ctl(root, 'init.cell.stamina', 0).click(); // and back to #1
		expect(pressed(slotsOf(root, 'init.detail.action'))).toEqual(['triggered']);
		await flush();
		const ogre = last().enemy_groups[0].creatures[0];
		expect(ogre.instances[0].actions.triggered).toBe(true);
		expect(ogre.instances[1].actions).toBeUndefined();
	});

	const SQUAD = src(HEROES, ['enemy_groups:', '  - name: "Goblins"', '    is_squad: true', '    creatures:', '      - name: "Goblin"', '        max_stamina: 4', '        amount: 3', '        squad_role: minion']);
	test.each([
		[['main'], ['main']],
		[['main', 'maneuver'], ['maneuver']],
		[['maneuver', 'second_move'], ['second_move']],
		[['second_move', 'main'], ['main']],
		[['main', 'move'], ['main', 'move']],
		[['move', 'second_move'], ['move', 'second_move']],
		[['main', 'triggered', 'maneuver'], ['maneuver', 'triggered']],
		[['main', 'main'], []],
		[['move', 'move'], []],
		[['move', 'main', 'maneuver', 'second_move', 'triggered'], ['move', 'second_move', 'triggered']],
	])('[A03-A04] a minion squad: pressing %j leaves %j (Main, Maneuver and Second move exclude each other)', async (presses, expected) => {
		const { root, flush, last } = await mount(SQUAD);
		const order = ['move', 'main', 'maneuver', 'second_move', 'triggered'];
		for (const slot of presses) ctl(root, 'init.detail.squad-action', order.indexOf(slot)).click();
		await flush();
		expect(pressed(slotsOf(root, 'init.detail.squad-action'))).toEqual(order.filter((s) => expected.includes(s)));
		const written = last().enemy_groups[0].creatures[0].actions;
		expect(Object.keys(written).filter((k) => written[k]).sort()).toEqual([...expected].sort());
		expect(has(root, 'init.detail.action')).toBe(false); // a minion row carries the squad's checklist, not its own
	});

	test('[A03] every minion cell of the squad shows the SAME checklist state', async () => {
		const { root } = await mount(SQUAD);
		ctl(root, 'init.detail.squad-action', 0).click();
		ctl(root, 'init.cell.stamina', 2).click();
		expect(pressed(slotsOf(root, 'init.detail.squad-action'))).toEqual(['move']);
	});
});

// ------------------------------------------------------------------------------------------------------- M. Malice

describe('[M] Malice: the stepper, the quick-add row and the log disclosure', () => {
	const withMalice = (value: number, extra: string[] = []): string => src(HEROES, OGRES, ['malice:', `  value: ${value}`, ...extra]);
	const shown = (root: Element): string => root.querySelector('.dse-init__malice-value')!.textContent as string;
	const logLines = (root: Element): string[] => [...root.querySelectorAll('.dse-init__malice-log-entry')].map((e) => e.textContent as string);

	test.each([
		[3, ['inc'], 4],
		[3, ['dec'], 2],
		[3, ['inc', 'inc', 'dec'], 4],
		[0, ['inc'], 1],
		[10, ['dec', 'dec', 'dec'], 7],
	] as const)('[M01-M02] from %i, pressing %j gives Malice %i; one coalesced write and the display agrees', async (start, presses, expected) => {
		const { root, flush, last, writes } = await mount(withMalice(start));
		for (const p of presses) ctl(root, `init.malice.${p}`).click();
		expect(shown(root)).toBe(`Malice: ${expected}`);
		await flush();
		expect(writes()).toHaveLength(1);
		expect(last().malice.value).toBe(expected);
		expect(has(root, 'init.malice.value')).toBe(true);
	});

	test.each([
		// amount, label, starting Malice -> hint (rejected) | resulting Malice (accepted); the field that takes focus
		['', 'Gain', 3, 'Amount required', 'amount'],
		['1.5', 'Gain', 3, 'Whole numbers only', 'amount'],
		['1e2', 'Gain', 3, 'Whole numbers only', 'amount'],
		['0', 'Gain', 3, 'Not zero', 'amount'],
		['-0', 'Gain', 3, 'Not zero', 'amount'],
		['5', '', 3, 'Label required', 'label'],
		['5', '   ', 3, 'Label required', 'label'],
	] as const)('[M03-M05] a rejected quick-add (amount %j, label %j) says %j and writes nothing', async (amount, label, start, hint, focused) => {
		const { root, flush, writes } = await mount(withMalice(start));
		const amountEl = ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount');
		const labelEl = ctl<HTMLInputElement>(root, 'init.malice.quickadd.label');
		amountEl.value = amount;
		labelEl.value = label;
		ctl(root, 'init.malice.quickadd.add').click();
		await flush();
		expect(writes()).toHaveLength(0);
		expect(root.querySelector('.dse-init__malice-quickadd-hint')!.textContent).toBe(hint);
		expect(document.activeElement).toBe(focused === 'amount' ? amountEl : labelEl);
		expect((focused === 'amount' ? amountEl : labelEl).getAttribute('aria-invalid')).toBe('true');
	});

	test.each([
		['5', 'Gain', 3, 8],
		['007', 'Gain', 3, 10],
		['-2', 'Spend', 5, 3],
		['-5', 'Spend', 5, 0],
	] as const)('[M03-M05] a valid quick-add (amount %j, label %j) from Malice %i gives Malice %i and one log entry', async (amount, label, start, expected) => {
		const { root, flush, last, writes } = await mount(withMalice(start));
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount').value = amount;
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.label').value = label;
		ctl(root, 'init.malice.quickadd.add').click();
		await flush();
		expect(writes()).toHaveLength(1);
		expect(last().malice.value).toBe(expected);
		expect(last().malice.log).toEqual([{ round: 1, amount: Number(amount), label }]);
		expect(shown(root)).toBe(`Malice: ${expected}`);
	});

	test('[M03-M05] a quick-add the pool clamps (-9 from 2) still lands Malice at 0 with one entry that still names its label', async () => {
		const { root, flush, last, writes } = await mount(withMalice(2));
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount').value = '-9';
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.label').value = 'Spend';
		ctl(root, 'init.malice.quickadd.add').click();
		await flush();
		expect(writes()).toHaveLength(1);
		expect(last().malice.value).toBe(0);
		expect(last().malice.log).toHaveLength(1);
		expect(last().malice.log[0].label).toMatch(/Spend/i);
	});

	test.each(['amount', 'label'] as const)('[M04] Enter in the %s field submits the same way the Add button does', async (field) => {
		const { root, flush, last } = await mount(withMalice(3));
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount').value = '2';
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.label').value = 'Feytouched';
		press(ctl(root, `init.malice.quickadd.${field}`), 'Enter');
		await flush();
		expect(last().malice).toEqual({ value: 5, log: [{ round: 1, amount: 2, label: 'Feytouched' }] });
	});

	test('[M05] a rejected quick-add clears its flag on the next keystroke', async () => {
		const { root } = await mount(withMalice(3));
		ctl(root, 'init.malice.quickadd.add').click();
		const amountEl = ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount');
		expect(amountEl.getAttribute('aria-invalid')).toBe('true');
		amountEl.dispatchEvent(new Event('input'));
		expect(amountEl.hasAttribute('aria-invalid')).toBe(false);
		expect(root.querySelector('.dse-init__malice-quickadd-hint')!.textContent).toBe('');
	});

	test('[M09] a quick-add the pool clamps logs what it did: -5 from 2 is an entry of -2 that records the -5 asked for', async () => {
		const { root, flush, last } = await mount(withMalice(2));
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount').value = '-5';
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.label').value = 'Spend';
		ctl(root, 'init.malice.quickadd.add').click();
		await flush();
		expect(last().malice.value).toBe(0);
		expect(last().malice.log).toEqual([{ round: 1, amount: -2, requested: -5, label: 'Spend' }]);
		expect(logLines(root)).toEqual(['R1: -2 — Spend (-5, capped at 0)']);
	});

	test('[M09] a quick-add that applies nothing (-5 from 0) is still logged: amount 0 shows as "0", not "+0"', async () => {
		const { root, flush, last } = await mount(withMalice(0));
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount').value = '-5';
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.label').value = 'Spend';
		ctl(root, 'init.malice.quickadd.add').click();
		await flush();
		expect(last().malice.value).toBe(0);
		expect(last().malice.log).toEqual([{ round: 1, amount: 0, requested: -5, label: 'Spend' }]);
		expect(logLines(root)).toEqual(['R1: 0 — Spend (-5, capped at 0)']);
	});

	test('[M09] an uncapped spend and gain carry no `requested` key and read as before', async () => {
		const { root, flush, last } = await mount(withMalice(5));
		const add = async (amount: string, label: string): Promise<void> => {
			ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount').value = amount;
			ctl<HTMLInputElement>(root, 'init.malice.quickadd.label').value = label;
			ctl(root, 'init.malice.quickadd.add').click();
			await flush();
		};
		await add('-2', 'Spend');
		await add('3', 'Gain');
		const log = last().malice.log;
		expect(log).toEqual([
			{ round: 1, amount: -2, label: 'Spend' },
			{ round: 1, amount: 3, label: 'Gain' },
		]);
		log.forEach((entry: object) => expect('requested' in entry).toBe(false));
		expect(logLines(root)).toEqual(['R1: -2 — Spend', 'R1: +3 — Gain']);
	});

	test('[M09] a hand-edited entry whose `requested` equals its amount reads as an uncapped line, with no suffix', async () => {
		const { root } = await mount(withMalice(3, ['  log:', '    - { round: 1, amount: 1, label: "Same", requested: 1 }', '    - { round: 1, amount: -2, label: "Capped", requested: -5 }']));
		expect(logLines(root)).toEqual(['R1: +1 — Same', 'R1: -2 — Capped (-5, capped at 0)']);
	});

	test('[M09] a fractional gain the pool takes in full writes no `requested` key (0.2 + round_gain 0.1)', async () => {
		const { root, flush, last } = await mount(src(HEROES, OGRES, ['malice:', '  value: 0.2', '  round_gain: 0.1']));
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(last().malice.log).toHaveLength(1);
		expect('requested' in last().malice.log[0]).toBe(false);
		expect(logLines(root)[0]).not.toContain('capped');
	});

	test('[M09] Advance round with round_gain -3 from Malice 0 still logs the gain: amount 0, requested -3', async () => {
		const { root, flush, last } = await mount(src(HEROES, OGRES, ['malice:', '  value: 0', '  round_gain: -3'], ['round: 2']));
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(last().malice.value).toBe(0);
		expect(last().malice.log).toEqual([{ round: 3, amount: 0, requested: -3, label: 'Round gain' }]);
		expect(logLines(root)).toEqual(['R3: 0 — Round gain (-3, capped at 0)']);
	});

	test('[M09] Advance round with round_gain -3 from Malice 1 logs the -1 it applied and the -3 asked for', async () => {
		const { root, flush, last } = await mount(src(HEROES, OGRES, ['malice:', '  value: 1', '  round_gain: -3']));
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(last().malice.value).toBe(0);
		expect(last().malice.log).toEqual([{ round: 2, amount: -1, requested: -3, label: 'Round gain' }]);
		expect(logLines(root)).toEqual(['R2: -1 — Round gain (-3, capped at 0)']);
	});

	test('[M09] a positive round_gain logs as before: +2, no `requested` key', async () => {
		const { root, flush, last } = await mount(src(HEROES, OGRES, ['malice:', '  value: 1', '  round_gain: 2']));
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(last().malice.log).toEqual([{ round: 2, amount: 2, label: 'Round gain' }]);
		expect('requested' in last().malice.log[0]).toBe(false);
		expect(logLines(root)).toEqual(['R2: +2 — Round gain']);
	});

	const log = (n: number): string[] => Array.from({ length: n }, (_, i) => `    - { round: ${i + 1}, amount: 1, label: "Entry ${i + 1}" }`);
	test.each([
		[0, 'Malice log · no entries'],
		[1, 'Malice log · 1 entry'],
		[3, 'Malice log · 3 entries'],
	])('[M06] a log of %i entries is headed %j, closed at first, and the header toggles it', async (n, title) => {
		const { root } = await mount(withMalice(3, n ? ['  log:', ...log(n)] : []));
		const header = ctl(root, 'init.malice.log');
		expect(header.textContent).toBe(title);
		expect(header.getAttribute('aria-expanded')).toBe('false');
		header.click();
		expect(header.getAttribute('aria-expanded')).toBe('true');
		expect(root.querySelectorAll('.dse-init__malice-log-entry')).toHaveLength(n);
		header.click();
		expect(header.getAttribute('aria-expanded')).toBe('false');
	});

	test('[M06] the log stays open across the rebuild a quick-add causes (session state)', async () => {
		const { root, flush } = await mount(withMalice(3));
		ctl(root, 'init.malice.log').click();
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount').value = '1';
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.label').value = 'X';
		ctl(root, 'init.malice.quickadd.add').click();
		await flush();
		expect(ctl(root, 'init.malice.log').getAttribute('aria-expanded')).toBe('true');
		expect(ctl(root, 'init.malice.log').textContent).toBe('Malice log · 1 entry');
	});

	test('[M10] a half-typed quick-add survives Advance round', async () => {
		const { root, flush } = await mount(TRACKER);
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount').value = '2';
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.label').value = 'Feyt';
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount').value).toBe('2');
		expect(ctl<HTMLInputElement>(root, 'init.malice.quickadd.label').value).toBe('Feyt');
	});
});

// ----------------------------------------------------------------------------------------- S. selection, K. captain

describe('[S] roster selection across row kinds', () => {
	const MIXED = src(HEROES, [
		'enemy_groups:',
		'  - name: "Patrol"',
		'    is_squad: true',
		'    creatures:',
		'      - { name: Goblin, max_stamina: 4, amount: 2, squad_role: minion }',
		'      - { name: Captain, max_stamina: 20, amount: 1, squad_role: captain }',
		'      - { name: Rider, max_stamina: 30, amount: 1, squad_role: attached }',
		'  - name: "Ogres"',
		'    creatures:',
		'      - { name: Ogre, max_stamina: 60, amount: 2 }',
	]);
	const keys = ['0-1', '0-2', '1-1', '2-1'];

	test.each([
		// cell, detail name, squad checklist, captain control
		['0-2', 'Goblin #2', true, null],
		['1-1', 'Captain #1', false, 'init.captain.relieve'],
		['2-1', 'Rider #1', false, 'init.captain.make'],
	])('[S01] selecting cell %s opens %j (squad checklist %s, captain control %s) and writes nothing', async (key, name, squadChecklist, captainControl) => {
		const { root, flush, writes } = await mount(MIXED);
		const group = root.querySelectorAll<HTMLElement>('.dse-init__groupbody')[0];
		group.querySelector<HTMLElement>(`[data-instance-key="${key}"]`)!.click();
		const detail = group.querySelector('.dse-init__detail') as HTMLElement;
		expect(detail.querySelector('.dse-init__name')!.textContent!.startsWith(name)).toBe(true);
		expect(detail.getAttribute('data-detail-key')).toBe(key);
		expect(has(detail, 'init.detail.squad-action')).toBe(squadChecklist);
		for (const id of ['init.captain.make', 'init.captain.relieve']) expect(has(detail, id)).toBe(id === captainControl);
		// exactly one cell of the group is selected, in aria-pressed, data-selected and the label
		const cells = Array.from(group.querySelectorAll<HTMLElement>('[data-dse-control="init.cell.stamina"]'));
		expect(cells.filter((c) => c.getAttribute('aria-pressed') === 'true').map((c) => c.getAttribute('data-instance-key'))).toEqual([key]);
		expect(cells.filter((c) => c.hasAttribute('data-selected')).map((c) => c.getAttribute('data-instance-key'))).toEqual([key]);
		expect(cells.filter((c) => /^Selected — /.test(c.getAttribute('aria-label')!))).toHaveLength(1);
		await flush();
		expect(writes()).toEqual([]); // GH #200
	});

	test('[S01] a selection in one group does not touch the other group\'s selection', async () => {
		const { root, flush, writes } = await mount(MIXED);
		const groups = root.querySelectorAll<HTMLElement>('.dse-init__groupbody');
		groups[1].querySelector<HTMLElement>('[data-instance-key="0-2"]')!.click();
		await flush();
		expect(writes()).toEqual([]);
		expect(groups[1].querySelector('.dse-init__detail')!.getAttribute('data-detail-key')).toBe('0-2');
		expect(groups[0].querySelector('.dse-init__detail')!.getAttribute('data-detail-key')).toBe('0-1');
		expect(groups[0].querySelector('[aria-pressed="true"][data-instance-key]')).toBeNull();
	});

	test.each(keys)('[S01] the selection of cell %s survives the rebuild Advance round causes', async (key) => {
		const { root, flush } = await mount(MIXED);
		root.querySelector<HTMLElement>(`.dse-init__groupbody [data-instance-key="${key}"]`)!.click();
		ctl(root, 'init.round.advance').click();
		await flush();
		const group = root.querySelectorAll<HTMLElement>('.dse-init__groupbody')[0];
		expect(group.querySelector('.dse-init__detail')!.getAttribute('data-detail-key')).toBe(key);
		expect(group.querySelector(`[data-instance-key="${key}"]`)!.getAttribute('aria-pressed')).toBe('true');
	});

	test('[S01] a single creature (amount 1) has a detail row and no grid, so no cell to click', async () => {
		const { root } = await mount(src(HEROES, ['enemy_groups:', '  - name: "Boss"', '    creatures:', '      - { name: Troll, max_stamina: 100, amount: 1 }']));
		expect(has(root, 'init.detail.stamina')).toBe(true);
		expect(has(root, 'init.cell.stamina')).toBe(false);
	});
});

describe('[K] the captain badge: who it offers, what a click does', () => {
	const group = (...creatures: string[]): string =>
		src(HEROES, ['enemy_groups:', '  - name: "Patrol"', '    is_squad: true', '    creatures:', ...creatures.map((c) => `      - ${c}`)]);
	const roles = (data: any): Array<[string, string, string | undefined]> =>
		data.enemy_groups[0].creatures.map((c: any) => [c.name, c.squad_role, c.captain_of]);
	const select = (root: Element, key: string): void => (root.querySelector(`[data-instance-key="${key}"]`) as HTMLElement).click();
	const GOB = '{ name: Goblin, max_stamina: 4, amount: 2, squad_role: minion }';
	const CAP = '{ name: Cap, max_stamina: 20, amount: 1, squad_role: captain }';
	const RIDER = '{ name: Rider, max_stamina: 30, amount: 1, squad_role: attached }';

	test.each([
		// description, creatures, selected cell, expected control, label, word
		['no captain yet', [GOB, RIDER], '1-1', 'init.captain.make', 'Make Rider captain of Goblin', 'Make captain'],
		['a captain exists', [GOB, CAP, RIDER], '2-1', 'init.captain.make', 'Make Rider captain of Goblin', 'Make captain'],
		['the captain is open', [GOB, CAP, RIDER], '1-1', 'init.captain.relieve', 'Relieve Cap as captain', 'Captain'],
		['two squads', [GOB, '{ name: Wolf, max_stamina: 4, amount: 2, squad_role: minion }', RIDER], '2-1', 'init.captain.make', 'Make Rider captain of Goblin', 'Make captain: Goblin'],
	])('[K01-K02] %s: the badge is %s labelled %j reading %j', async (_d, creatures, key, id, label, word) => {
		const { root } = await mount(group(...creatures));
		select(root, key);
		const badge = ctl(root, id);
		expect(badge.getAttribute('aria-label')).toBe(label);
		expect(badge.textContent).toBe(word);
		expect(badge.getAttribute('aria-pressed')).toBe(id === 'init.captain.relieve' ? 'true' : 'false');
	});

	test.each([
		['promote with no captain: no captain_of when there is one squad', [GOB, RIDER], '1-1', [['Goblin', 'minion', undefined], ['Rider', 'captain', undefined]]],
		['promote over an existing captain: the old one is attached', [GOB, CAP, RIDER], '2-1', [['Goblin', 'minion', undefined], ['Cap', 'attached', undefined], ['Rider', 'captain', undefined]]],
		['relieve the captain: attached, the squad keeps them', [GOB, CAP, RIDER], '1-1', [['Goblin', 'minion', undefined], ['Cap', 'attached', undefined], ['Rider', 'attached', undefined]]],
	])('[K01-K02] %s', async (_d, creatures, key, expected) => {
		const { root, flush, last, writes } = await mount(group(...creatures));
		select(root, key);
		const button = root.querySelector('[data-dse-control="init.captain.make"], [data-dse-control="init.captain.relieve"]') as HTMLElement;
		const clicked = button.getAttribute('data-dse-control');
		button.click();
		await flush();
		expect(roles(last())).toEqual(expected);
		expect(writes().length).toBeGreaterThanOrEqual(1);
		// the whole tracker was rebuilt: the badge now offers the opposite change on the same creature (no re-select: the persisted selection is shown)
		expect(has(root, clicked === 'init.captain.make' ? 'init.captain.relieve' : 'init.captain.make')).toBe(true);
	});

	// GH #238: two squads with one name, and a captain whose note doesn't say which of them they lead
	const FLOW = '{ name: Flow, max_stamina: 3, amount: 2, squad_role: minion, with_captain_stamina: 2 }';
	const LEADS_BOTH = '{ name: Warden, max_stamina: 40, amount: 1, squad_role: captain, captain_of: Flow }';
	const picks = (root: Element): HTMLElement[] => Array.from(root.querySelectorAll('[data-dse-control="init.captain.pick"]'));

	test('[K03] a captain who leads two same-named squads: the badge says so, and neither loading nor another save settles it', async () => {
		const { root, flush, last, writes } = await mount(group(FLOW, FLOW, LEADS_BOTH));
		await flush();
		expect(writes()).toEqual([]);
		expect(root.querySelector('.dse-init__cell .dse-init__captain-word')!.textContent).toBe('Captain? 2 squads +2 Sta');
		select(root, '2-1');
		expect(ctl(root, 'init.captain.relieve').textContent).toBe('Captain? 2 squads +2 Sta');
		expect(picks(root).map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([
			['Lead only Flow (squad 1)', 'Lead only Flow (squad 1): make Warden captain of this squad alone'],
			['Lead only Flow (squad 2)', 'Lead only Flow (squad 2): make Warden captain of this squad alone'],
		]);
		await flush();
		expect(writes()).toEqual([]); // GH #200
		ctl(root, 'init.group.turn').click(); // any other save gives no squad an id
		await flush();
		expect(roles(last())).toEqual([['Flow', 'minion', undefined], ['Flow', 'minion', undefined], ['Warden', 'captain', 'Flow']]);
		expect((last() as any).enemy_groups[0].creatures.some((c: any) => 'squad_id' in c)).toBe(false);
	});

	test.each([['another bonus', ', with_captain_stamina: 4'], ['no bonus', '']])('[K03] two same-named squads, the second with %s: the badge names no bonus', async (_what, second) => {
		const { root } = await mount(group(FLOW, FLOW.replace(', with_captain_stamina: 2', second), LEADS_BOTH));
		expect(root.querySelector('.dse-init__cell .dse-init__captain-word')!.textContent).toBe('Captain? 2 squads');
	});

	test('[K03] Make captain passes over a same-named squad with no minions', async () => {
		const { root, flush, last } = await mount(group(FLOW.replace('amount: 2', 'amount: 0'), FLOW, RIDER));
		select(root, '2-1');
		ctl(root, 'init.captain.make').click();
		await flush();
		const { creatures } = (last() as any).enemy_groups[0];
		expect(creatures.map((c: any) => c.squad_id ?? null)).toEqual([null, 'flow-2', null]);
		expect(creatures[2].captain_of).toBe('flow-2');
	});

	test('[K03] three same-named squads: the badge counts them, one button each', async () => {
		const { root } = await mount(group(FLOW, FLOW, FLOW, LEADS_BOTH));
		select(root, '3-1');
		expect(ctl(root, 'init.captain.relieve').textContent).toBe('Captain? 3 squads +2 Sta');
		expect(picks(root).map((b) => b.textContent)).toEqual([1, 2, 3].map((n) => `Lead only Flow (squad ${n})`));
	});

	test.each([['the same bonus', FLOW], ['no bonus', FLOW.replace(', with_captain_stamina: 2', '')]])('[K03] a same-named squad with no minions (%s) is nothing to choose between: the badge says nothing of it', async (_what, empty) => {
		const { root } = await mount(group(FLOW, empty.replace('amount: 2', 'amount: 0'), LEADS_BOTH));
		select(root, '2-1');
		expect(ctl(root, 'init.captain.relieve').textContent).toBe('Captain +2 Sta');
		expect(picks(root)).toEqual([]);
	});

	test('[K03] a captain down who leads both: the badge still says so', async () => {
		const down = LEADS_BOTH.replace('captain_of', 'instances: [{ id: 1, current_stamina: 0 }], captain_of');
		const { root } = await mount(group(FLOW, FLOW, down));
		select(root, '2-1');
		expect(ctl(root, 'init.captain.relieve').textContent).toBe('Captain down? 2 squads');
		expect(picks(root)).toHaveLength(2);
	});

	test.each([0, 1])('[K03] picking the squad at index %i: only it has the id, the captain and the bonus; the count and the buttons go, and focus moves to the badge', async (index) => {
		const { root, flush, last } = await mount(group(FLOW, FLOW, LEADS_BOTH));
		select(root, '2-1');
		picks(root)[index].focus();
		picks(root)[index].click();
		await flush();
		const { creatures } = (last() as any).enemy_groups[0];
		expect(creatures.map((c: any) => c.squad_id ?? null)).toEqual(index === 0 ? ['flow-1', null, null] : [null, 'flow-2', null]);
		expect(creatures[2].captain_of).toBe(`flow-${index + 1}`);
		// the squad they left is written at its plain 6; the other's 10 is the untouched default, which is not written (SC-485)
		expect(creatures.slice(0, 2).map((c: any) => c.minion_stamina_pool ?? null)).toEqual(index === 0 ? [null, 6] : [6, null]);
		expect(picks(root)).toEqual([]);
		expect(ctl(root, 'init.captain.relieve').textContent).toBe('Captain +2 Sta');
		expect(document.activeElement).toBe(ctl(root, 'init.captain.relieve'));
	});

	test.each([0, 1])('[K03] two groups open: after a pick in the group at index %i, focus stays in that group', async (index) => {
		const one = group(FLOW, FLOW, LEADS_BOTH);
		const { root, flush } = await mount(`${one}\n${one.slice(one.indexOf('  - name: "Patrol"')).replace('Patrol', 'Reserve')}`);
		const bodies = () => Array.from(root.querySelectorAll<HTMLElement>('.dse-init__groupbody'));
		bodies().forEach((_b, i) => (bodies()[i].querySelector('[data-instance-key="2-1"]') as HTMLElement).click());
		expect(bodies().map((b) => picks(b).length)).toEqual([2, 2]);
		picks(bodies()[index])[1].focus();
		picks(bodies()[index])[1].click();
		await flush();
		expect(bodies().map((b) => picks(b).length)).toEqual(index === 0 ? [0, 2] : [2, 0]);
		expect(document.activeElement).toBe(ctl(bodies()[index], 'init.captain.relieve'));
	});

	test('[K03] a rebuild while a pick button has the focus keeps it on that button', async () => {
		const { root, flush } = await mount(group(FLOW, FLOW, LEADS_BOTH));
		select(root, '2-1');
		picks(root)[1].focus();
		ctl(root, 'init.round.advance').click(); // a whole-tracker rebuild that leaves the captain as they are
		await flush();
		expect(document.activeElement).toBe(picks(root)[1]);
	});

	test('[K03] a click on the badge itself relieves them from both squads, and its buttons go', async () => {
		const { root, flush, last } = await mount(group(FLOW, FLOW, LEADS_BOTH));
		select(root, '2-1');
		ctl(root, 'init.captain.relieve').focus();
		ctl(root, 'init.captain.relieve').click();
		await flush();
		expect(roles(last())).toEqual([['Flow', 'minion', undefined], ['Flow', 'minion', undefined], ['Warden', 'attached', undefined]]);
		expect((last() as any).enemy_groups[0].creatures.slice(0, 2).map((c: any) => c.minion_stamina_pool)).toEqual([6, 6]);
		expect(picks(root)).toEqual([]);
		expect(document.activeElement).toBe(ctl(root, 'init.captain.make'));
	});

	test('[K03] read-only: the badge still says so, with no buttons', async () => {
		const open = group(FLOW, FLOW, LEADS_BOTH).replace('is_squad: true', 'is_squad: true\n    selectedInstanceKey: "2-1"');
		const { root } = await mount(open, { canPersist: false });
		expect(root.querySelector('.dse-init__name .dse-init__captain-word')!.textContent).toBe('Captain? 2 squads +2 Sta');
		for (const id of ['pick', 'relieve', 'make']) expect(has(root, `init.captain.${id}`)).toBe(false);
	});

	test('[K01] Make captain names the squad by its place when another has the same name', async () => {
		const { root } = await mount(group(FLOW, FLOW, RIDER));
		select(root, '2-1');
		expect(ctl(root, 'init.captain.make').textContent).toBe('Make captain: Flow (squad 1)');
		expect(ctl(root, 'init.captain.make').getAttribute('aria-label')).toBe('Make Rider captain of Flow (squad 1)');
	});

	test('[K01] a minion\'s detail row offers no captain control, and nothing else does either once the host is read-only', async () => {
		const { root } = await mount(group(GOB, CAP, RIDER));
		select(root, '0-1');
		expect(has(root, 'init.captain.make') || has(root, 'init.captain.relieve')).toBe(false);
		const ro = await mount(group(GOB, CAP, RIDER), { canPersist: false });
		expect(has(ro.root, 'init.captain.make') || has(ro.root, 'init.captain.relieve')).toBe(false);
		expect(ro.root.querySelector('.dse-init__captain[data-role="captain"]')).not.toBeNull(); // the word is still shown
	});
});

// ------------------------------------------------------------------------------- F. focus after a whole-tracker rebuild (SC-588)

describe('[F] keyboard focus survives the actions that rebuild the whole tracker (SC-588)', () => {
	/** The control holding focus, by id (null when focus is on <body> or on a node with none). */
	const focused = (): string | null => document.activeElement?.getAttribute('data-dse-control') ?? null;
	const CAPTAINED = src(HEROES, [
		'enemy_groups:', '  - name: "Patrol"', '    is_squad: true', '    creatures:',
		'      - { name: Goblin, max_stamina: 4, amount: 2, squad_role: minion }',
		'      - { name: Cap, max_stamina: 20, amount: 1, squad_role: captain }',
		'      - { name: Rider, max_stamina: 30, amount: 1, squad_role: attached }',
	]);

	test('[F01] Advance round: the rebuilt Advance round button holds focus, not <body>', async () => {
		const { root, flush } = await mount(TRACKER);
		const before = ctl(root, 'init.round.advance');
		before.focus();
		before.click();
		await flush();
		const after = ctl(root, 'init.round.advance');
		expect(after).not.toBe(before); // the tracker really was rebuilt
		expect(document.activeElement).toBe(after);
	});

	test('[F02] Reset turns (a chrome item): the rebuilt chrome item holds focus', async () => {
		const { root, flush } = await mount(TRACKER);
		const before = ctl(root, 'init.reset-turns');
		before.focus();
		before.click();
		await flush();
		expect(ctl(root, 'init.reset-turns')).not.toBe(before);
		expect(focused()).toBe('init.reset-turns');
		expect(document.activeElement).toBe(ctl(root, 'init.reset-turns'));
	});

	test.each([
		['amount', 'init.malice.quickadd.amount'],
		['label', 'init.malice.quickadd.label'],
	])('[F03] Enter in the quick-add %s box: the rebuilt box holds focus (and, as before, comes back empty)', async (_which, id) => {
		const { root, flush } = await mount(TRACKER);
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount').value = '2';
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.label').value = 'Kbd';
		const field = ctl<HTMLInputElement>(root, id);
		field.focus();
		press(field, 'Enter');
		await flush();
		expect(ctl(root, 'init.malice.log').textContent).toBe('Malice log · 1 entry'); // the add happened
		expect(document.activeElement).toBe(ctl(root, id));
		expect(ctl<HTMLInputElement>(root, id).value).toBe('');
	});

	test.each([
		['Make captain', '2-1', 'init.captain.make', 'init.captain.relieve'],
		['Relieve captain', '1-1', 'init.captain.relieve', 'init.captain.make'],
	])('[F04] %s: focus moves to the badge that replaced it, on the same creature', async (_name, key, from, to) => {
		const { root, flush } = await mount(CAPTAINED);
		(root.querySelector(`[data-instance-key="${key}"]`) as HTMLElement).click();
		const before = ctl(root, from);
		before.focus();
		before.click();
		await flush();
		expect(has(root, from)).toBe(false);
		expect(focused()).toBe(to);
		expect(document.activeElement).toBe(ctl(root, to));
	});

	test('[F05] Reset encounter -> Yes, Reset: the confirm modal closes and the rebuilt Reset encounter item holds focus', async () => {
		const { root, flush } = await mount(TRACKER);
		const item = ctl(root, 'init.reset-encounter');
		item.focus();
		item.click();
		const modal = document.body.lastElementChild as HTMLElement;
		expect(root.contains(document.activeElement)).toBe(false); // the modal took focus
		ctl(modal, 'init.reset-encounter.confirm').click();
		await flush();
		expect(document.querySelector('.dse-modal')).toBeNull();
		expect(ctl(root, 'init.reset-encounter')).not.toBe(item);
		expect(document.activeElement).toBe(ctl(root, 'init.reset-encounter'));
	});

	test('[F05] Reset encounter -> Cancel rebuilds nothing and moves nothing', async () => {
		const { root, flush } = await mount(TRACKER);
		const item = ctl(root, 'init.reset-encounter');
		item.focus();
		item.click();
		ctl(document.body.lastElementChild as HTMLElement, 'init.reset-encounter.cancel').click();
		await flush();
		expect(ctl(root, 'init.reset-encounter')).toBe(item);
	});

	test('[F06] focus that was not inside the tracker is left where it is: a rebuild raised from elsewhere never steals it', async () => {
		const { root, flush } = await mount(TRACKER);
		const other = document.createElement('input');
		document.body.appendChild(other);
		other.focus();
		ctl(root, 'init.round.advance').click(); // a click with focus elsewhere (e.g. scripted, or another pane's input)
		await flush();
		expect(document.activeElement).toBe(other);
		other.blur();
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(document.activeElement).toBe(document.body);
	});

	test('[F07] a mouse press on Advance round restores focus WITHOUT forcing a keyboard ring', async () => {
		const { root, flush } = await mount(TRACKER);
		const before = ctl(root, 'init.round.advance');
		before.focus();
		const matches = jest.spyOn(Element.prototype, 'matches').mockReturnValue(false); // a pointer focus is not :focus-visible
		before.click();
		matches.mockRestore();
		const focusSpy = jest.spyOn(HTMLElement.prototype, 'focus');
		await flush();
		expect(document.activeElement).toBe(ctl(root, 'init.round.advance'));
		expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
		focusSpy.mockRestore();
	});

	// SC-609: pressing a roster cell swaps the detail row in place (the cell itself stays), so a control of the detail row that held
	// focus was thrown away and focus fell to <body>. The note's click shield keeps a mouse press from focusing the cell, so the
	// tracker gives it focus when focus was inside the tracker. A real pointer click has `detail >= 1` (jsdom's `.click()` has 0).
	const mouseClick = (el: HTMLElement): void => {
		el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
	};
	const detailKey = (root: HTMLElement): string | null => root.querySelector('.dse-init__detail')!.getAttribute('data-detail-key');

	test('[F19] focus on the detail row Stamina control, then a mouse press on another roster cell: the cell that was pressed holds focus', async () => {
		const { root, flush } = await mount(TRACKER);
		const opener = ctl(root, 'init.detail.stamina');
		opener.focus();
		const cell = ctl(root, 'init.cell.stamina', 2);
		mouseClick(cell);
		await flush();
		expect(detailKey(root)).toBe('0-3'); // the selection happened, and threw the old Stamina control away
		expect(opener.isConnected).toBe(false);
		expect(document.activeElement).toBe(cell);
	});

	test('[F20] the mouse press does not force the keyboard ring onto the cell (no focusVisible; Chromium may still draw it after a keyboard session)', async () => {
		const { root } = await mount(TRACKER);
		ctl(root, 'init.detail.stamina').focus();
		const focusSpy = jest.spyOn(HTMLElement.prototype, 'focus');
		mouseClick(ctl(root, 'init.cell.stamina', 1));
		expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
		expect(focusSpy).not.toHaveBeenCalledWith(expect.objectContaining({ focusVisible: true }));
		focusSpy.mockRestore();
	});

	test('[F21] focus that was not inside the tracker is not taken by a mouse press on a roster cell', async () => {
		const { root, flush } = await mount(TRACKER);
		const other = document.createElement('input');
		document.body.appendChild(other);
		other.focus();
		mouseClick(ctl(root, 'init.cell.stamina', 1));
		expect(detailKey(root)).toBe('0-2');
		expect(document.activeElement).toBe(other);
		other.blur();
		// SC-458 will flip this half (a press may then focus its cell from anywhere); until then nothing held focus, so nothing does
		mouseClick(ctl(root, 'init.cell.stamina', 2));
		await flush();
		expect(detailKey(root)).toBe('0-3');
		expect(document.activeElement).toBe(document.body);
	});

	test('[F22] focus on a control that the selection does not replace stays where it is', async () => {
		// SC-458 will flip this (a press may then move focus to its cell even from another tracker control).
		const { root } = await mount(TRACKER);
		const advance = ctl(root, 'init.round.advance');
		advance.focus();
		mouseClick(ctl(root, 'init.cell.stamina', 1));
		expect(detailKey(root)).toBe('0-2');
		expect(document.activeElement).toBe(advance);
	});

	// SC-615: the note's click shield blurs a focused text box on the press's pointerdown (so click-away saves a draft), so by the time the
	// cell's click runs focus is already on <body> and SC-609's check saw nothing. A real press is pointerdown + mousedown + click; the
	// pointerdown is what the shield blurs on, so these tests go through it (the `mouseClick` above skips it).
	describe('a mouse press on a roster cell while a text box of the tracker has focus (the click shield blurs it first)', () => {
		const AMOUNT = 'init.malice.quickadd.amount';
		const LABEL = 'init.malice.quickadd.label';
		const press = (el: HTMLElement): void => {
			for (const type of ['pointerdown', 'mousedown'])
				el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 }));
			mouseClick(el);
		};
		const typeInto = (root: Element, id: string, value: string): HTMLInputElement => {
			const el = ctl<HTMLInputElement>(root, id);
			el.focus();
			el.value = value;
			el.dispatchEvent(new Event('input', { bubbles: true }));
			return el;
		};

		test.each([
			['the Malice quick-add amount', AMOUNT, '2'],
			['the Malice quick-add label', LABEL, 'Feyt'],
		] as const)('[F30] focus in %s: the press selects the creature and the pressed cell holds focus; the typed text is kept', async (_name, id, text) => {
			const { root, flush } = await mount(TRACKER);
			const box = typeInto(root, id, text);
			expect(document.activeElement).toBe(box);
			const cell = ctl(root, 'init.cell.stamina', 2);
			press(cell);
			await flush();
			expect(detailKey(root)).toBe('0-3');
			expect(document.activeElement).toBe(cell);
			expect(ctl<HTMLInputElement>(root, id).value).toBe(text);
		});

		test('[F31] the title text box (open for editing): the press commits it by that blur, and the pressed cell holds focus', async () => {
			const { root, flush, last } = await mount(TRACKER);
			root.querySelector<HTMLElement>('.dse-init__title-text')!.click();
			const title = ctl<HTMLTextAreaElement>(root, 'init.title.input');
			expect(document.activeElement).toBe(title);
			title.value = 'Ambush';
			title.dispatchEvent(new Event('input', { bubbles: true }));
			const cell = ctl(root, 'init.cell.stamina', 1);
			press(cell);
			await flush();
			expect(detailKey(root)).toBe('0-2');
			expect(root.querySelector('[data-dse-control="init.title.input"]')).toBeNull();
			expect(last().name).toBe('Ambush');
			expect(document.activeElement).toBe(cell);
		});

		test('[F32] the shield\'s blur is unchanged: the box is blurred on the press, and focus is taken only after the click', async () => {
			const { root } = await mount(TRACKER);
			const box = typeInto(root, AMOUNT, '2');
			const cell = ctl(root, 'init.cell.stamina', 1);
			const blurred = jest.fn();
			box.addEventListener('blur', blurred);
			cell.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, detail: 1 }));
			expect(blurred).toHaveBeenCalledTimes(1);
			expect(document.activeElement).toBe(document.body); // the press alone moves nothing in
			mouseClick(cell);
			expect(document.activeElement).toBe(cell);
		});

		test('[F33] focus that was on <body> or in a field outside the tracker is not pulled in by the press', async () => {
			const { root, flush } = await mount(TRACKER);
			const other = document.createElement('input');
			document.body.appendChild(other);
			other.focus();
			press(ctl(root, 'init.cell.stamina', 1));
			expect(detailKey(root)).toBe('0-2');
			expect(document.activeElement).toBe(other);
			other.blur();
			press(ctl(root, 'init.cell.stamina', 2));
			await flush();
			expect(detailKey(root)).toBe('0-3');
			expect(document.activeElement).toBe(document.body);
		});

		test('[F34] the record is per press: a press that began with focus in a text box but never clicked the cell does not carry over to a later press from <body>', async () => {
			const { root, flush } = await mount(TRACKER);
			const box = typeInto(root, AMOUNT, '2');
			const cell = ctl(root, 'init.cell.stamina', 2);
			cell.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, detail: 1 })); // pressed ... released elsewhere: no click
			expect(document.activeElement).toBe(document.body);
			expect(box.isConnected).toBe(true);
			press(cell); // a fresh press, with nothing holding focus
			await flush();
			expect(detailKey(root)).toBe('0-3');
			expect(document.activeElement).toBe(document.body);
		});

		test('[F35] a click with no press (keyboard or script) never reads an earlier press\'s record', async () => {
			const { root, flush } = await mount(TRACKER);
			typeInto(root, AMOUNT, '2');
			const cell = ctl(root, 'init.cell.stamina', 2);
			cell.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, detail: 1 })); // focus was inside; no click follows
			cell.click(); // detail 0 with focus on <body>
			await flush();
			expect(detailKey(root)).toBe('0-3');
			expect(document.activeElement).toBe(document.body);
		});

		test('[F36] a press on one cell followed by a click on another reads nothing', async () => {
			const { root, flush } = await mount(TRACKER);
			typeInto(root, AMOUNT, '2');
			ctl(root, 'init.cell.stamina', 1).dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, detail: 1 }));
			mouseClick(ctl(root, 'init.cell.stamina', 2));
			await flush();
			expect(detailKey(root)).toBe('0-3');
			expect(document.activeElement).toBe(document.body);
		});
	});

	// SC-614: removing a condition redraws the conditions row (`conditionsEl.empty()` + rebuild), so the Add Condition button, or another
	// condition's remove button, that held focus is thrown away and focus fell to <body>. The note's click shield keeps the mouse press
	// from focusing the chip it presses, so focus is still where it was when the row is redrawn; it goes to the rebuilt control.
	describe('after a mouse press on a condition\'s remove button redraws the conditions row (SC-614)', () => {
		const CONDITIONED = TRACKER.replace('    max_stamina: 30', '    max_stamina: 30\n    conditions: [grabbed, slowed]');
		const OGRE_CONDITIONED = TRACKER.replace('        amount: 3', '        amount: 3\n        instances: [{ id: 1, conditions: [grabbed, slowed] }]');
		const remove = (root: Element, n: number): HTMLElement => ctl(root, 'init.cond.remove', n);
		const names = (root: Element): string[] => Array.from(root.querySelectorAll('[data-dse-control="init.cond.remove"]')).map((el) => el.getAttribute('aria-label') ?? '');

		test('[F23] focus on Add Condition: the rebuilt Add Condition button holds focus', async () => {
			const { root, flush } = await mount(CONDITIONED);
			const add = ctl(root, 'init.cond.add');
			add.focus();
			mouseClick(remove(root, 0));
			await flush();
			expect(names(root).slice(0, 1)).toEqual(['Remove condition: Slowed']); // the condition is gone, the row was redrawn
			expect(add.isConnected).toBe(false);
			expect(document.activeElement).toBe(ctl(root, 'init.cond.add'));
		});

		test('[F24] focus on another condition\'s remove button: that condition\'s rebuilt remove button holds focus', async () => {
			const { root, flush } = await mount(CONDITIONED);
			const slowed = remove(root, 1);
			expect(slowed.getAttribute('aria-label')).toBe('Remove condition: Slowed');
			slowed.focus();
			mouseClick(remove(root, 0)); // remove Grabbed: Slowed moves to the first place
			await flush();
			expect(names(root).slice(0, 1)).toEqual(['Remove condition: Slowed']);
			expect(slowed.isConnected).toBe(false);
			expect(document.activeElement).toBe(remove(root, 0));
			expect(document.activeElement!.getAttribute('aria-label')).toBe('Remove condition: Slowed');
		});

		test('[F25] the creature rows\' detail row: focus on its Add Condition button is handed to the rebuilt one', async () => {
			const { root, flush } = await mount(OGRE_CONDITIONED);
			const detail = root.querySelector<HTMLElement>('.dse-init__detail')!;
			const add = ctl(detail, 'init.cond.add');
			add.focus();
			mouseClick(ctl(detail, 'init.cond.remove', 0));
			await flush();
			expect(names(detail)).toEqual(['Remove condition: Slowed']);
			expect(document.activeElement).toBe(ctl(detail, 'init.cond.add'));
		});

		test('[F26] focus on the remove button that was pressed (a condition that no longer exists): focus goes to its successor, the Add Condition button for the last one', async () => {
			const { root, flush } = await mount(CONDITIONED);
			const last = remove(root, 1);
			last.focus();
			mouseClick(last);
			await flush();
			expect(names(root).slice(0, 2)).toEqual(['Remove condition: Grabbed']);
			expect(document.activeElement).toBe(ctl(root, 'init.cond.add'));
		});

		test('[F27] focus that was not inside the tracker (on <body>, or in another field) is not pulled in by the removal', async () => {
			const { root, flush } = await mount(CONDITIONED);
			expect(document.activeElement).toBe(document.body);
			mouseClick(remove(root, 0));
			await flush();
			expect(names(root).slice(0, 1)).toEqual(['Remove condition: Slowed']);
			expect(document.activeElement).toBe(document.body);
			const other = document.createElement('input');
			document.body.appendChild(other);
			other.focus();
			mouseClick(remove(root, 0));
			await flush();
			expect(names(root).slice(0, 1)).not.toEqual(['Remove condition: Slowed']);
			expect(document.activeElement).toBe(other);
		});

		test('[F28] focus on a tracker control outside the conditions row stays where it is', async () => {
			const { root, flush } = await mount(CONDITIONED);
			const advance = ctl(root, 'init.round.advance');
			advance.focus();
			mouseClick(remove(root, 0));
			await flush();
			expect(names(root).slice(0, 1)).toEqual(['Remove condition: Slowed']);
			expect(document.activeElement).toBe(advance);
		});

		test('[F29] a keyboard press on a remove button keeps focus in the row too (the successor control)', async () => {
			const { root, flush } = await mount(CONDITIONED);
			const grabbed = remove(root, 0);
			grabbed.focus();
			grabbed.click(); // detail 0: Enter / Space
			await flush();
			expect(names(root).slice(0, 1)).toEqual(['Remove condition: Slowed']);
			expect(document.activeElement).toBe(remove(root, 0));
		});
	});

	// SC-603: a modal takes focus when it opens and Obsidian hands it back to the opener on close, but a save that replaces the
	// opener (the pool modal's Apply rebuilds the whole tracker, a condition edit rebuilds the conditions row) leaves nothing to
	// hand it to. The tracker remembers the focused control when the modal opens and gives it to the rebuilt successor.
	describe('after a modal whose save replaces its opener (SC-603)', () => {
		const SQUAD = src(HEROES, [
			'enemy_groups:', '  - name: "Goblin Squad"', '    is_squad: true', '    creatures:',
			'      - { name: Goblin, max_stamina: 4, amount: 5, squad_role: minion }',
		]);
		// Real Obsidian hands focus back to the control that held it when the modal opened, synchronously inside `close()`, and only
		// when that control is still in the document (measured in 1.14.4: a detached opener gets no focus call, and focus ends on
		// <body>). The shared Modal mock does no such thing, so the two ends of it are stood in for here.
		const openers = new WeakMap<object, Element | null>();
		let spies: jest.SpyInstance[] = [];
		beforeEach(() => {
			const open = Modal.prototype.open;
			const close = Modal.prototype.close;
			spies = [
				jest.spyOn(Modal.prototype, 'open').mockImplementation(function (this: Modal) {
					openers.set(this, document.activeElement);
					open.call(this);
				}),
				jest.spyOn(Modal.prototype, 'close').mockImplementation(function (this: Modal) {
					close.call(this);
					const opener = openers.get(this) as HTMLElement | null | undefined;
					if (opener && opener !== document.body && opener.isConnected) opener.focus();
				}),
			];
		});
		afterEach(() => spies.forEach((spy) => spy.mockRestore()));
		const modalOf = (): HTMLElement => document.body.lastElementChild as HTMLElement;
		const cellKey = (): string | null => document.activeElement?.closest('.dse-init__cell')?.getAttribute('data-instance-key') ?? null;
		/** Stage 3 damage on one minion in the open pool modal and press Apply (a keyboard press: click() on a focused button). */
		const applyPool = (modal: HTMLElement): void => {
			ctl<HTMLInputElement>(modal, 'pool.damage-amount').value = '3';
			ctl<HTMLInputElement>(modal, 'pool.minion-count').value = '1';
			ctl(modal, 'pool.apply-damage').click();
			ctl(modal, 'pool.apply').click();
		};

		test('[F08] pool modal opened from the detail row control: Apply gives focus to the rebuilt detail row Stamina control', async () => {
			const { root, flush } = await mount(SQUAD);
			const opener = ctl(root, 'init.detail.stamina');
			opener.focus();
			opener.click();
			applyPool(modalOf());
			await flush();
			expect(document.querySelector('.dse-modal')).toBeNull();
			expect(ctl(root, 'init.detail.stamina')).not.toBe(opener); // the tracker really was rebuilt
			expect(document.activeElement).toBe(ctl(root, 'init.detail.stamina'));
		});

		test('[F09] pool modal opened by double-clicking a keyboard-focused roster cell: Apply gives focus to the rebuilt cell of the same minion', async () => {
			const { root, flush } = await mount(SQUAD);
			const opener = ctl(root, 'init.cell.stamina', 2);
			opener.focus();
			opener.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
			applyPool(modalOf());
			await flush();
			expect(ctl(root, 'init.cell.stamina', 2)).not.toBe(opener);
			expect(document.activeElement).toBe(ctl(root, 'init.cell.stamina', 2));
			expect(cellKey()).toBe('0-3');
		});

		/** Run `open` and hand back the modal it opened, so a test can close it the way Obsidian does. */
		function opening(open: () => void): DseModal {
			const opened: DseModal[] = [];
			const original = DseModal.prototype.open;
			const spy = jest.spyOn(DseModal.prototype, 'open').mockImplementation(function (this: DseModal) {
				opened.push(this);
				original.call(this);
			});
			try {
				open();
			} finally {
				spy.mockRestore();
			}
			return opened[0];
		}

		test.each([
			['the X (close())', (m: DseModal) => m.close()],
			['Escape through the modal Scope', (m: DseModal) => {
				const detach = attachObsidianKeymap(m);
				pressEscape(document.body);
				detach();
			}],
		])('[F10] pool modal closed with %s: no rebuild, and focus lands on the opener as before', async (_how, leave) => {
			const { root, flush } = await mount(SQUAD);
			const opener = ctl(root, 'init.detail.stamina');
			opener.focus();
			const modal = opening(() => opener.click());
			expect(document.querySelector('.dse-modal')).not.toBeNull();
			leave(modal);
			await flush();
			expect(document.querySelector('.dse-modal')).toBeNull();
			expect(ctl(root, 'init.detail.stamina')).toBe(opener);
			expect(document.activeElement).toBe(opener);
		});

		test.each([
			['the X (close())', (m: DseModal) => m.close()],
			['Escape through the modal Scope', (m: DseModal) => {
				const detach = attachObsidianKeymap(m);
				pressEscape(document.body);
				detach();
			}],
		])('[F17] removing a condition inside the open pool modal rebuilds the tracker behind it; closing with %s gives focus to the rebuilt Stamina control', async (_how, leave) => {
			const CONDITIONED = SQUAD.replace('squad_role: minion }', 'squad_role: minion, instances: [{ id: 1, conditions: [grabbed] }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }] }');
			const { root, flush } = await mount(CONDITIONED);
			const opener = ctl(root, 'init.detail.stamina');
			opener.focus();
			const modal = opening(() => opener.click());
			ctl(modalOf(), 'pool.condition').click(); // the pool modal's condition icon: the tracker is rebuilt while the window is open
			expect(ctl(root, 'init.detail.stamina')).not.toBe(opener);
			leave(modal);
			await flush();
			expect(document.querySelector('.dse-modal')).toBeNull();
			expect(document.activeElement).toBe(ctl(root, 'init.detail.stamina'));
		});

		test('[F18] focus on <body> when the pool modal opened (no control of the tracker held it): Apply leaves it on <body>, the tracker root is not focused', async () => {
			const { root, flush } = await mount(SQUAD);
			expect(document.activeElement).toBe(document.body);
			ctl(root, 'init.detail.stamina').click(); // a mouse open from the sidebar or a hover preview: nothing was focused
			applyPool(modalOf());
			await flush();
			expect(document.querySelector('.dse-modal')).toBeNull();
			expect(document.activeElement).toBe(document.body);
			expect(root.hasAttribute('tabindex')).toBe(false);
		});

		test('[F11] focus that was not inside the tracker when the pool modal opened is not taken by the rebuild', async () => {
			const { root, flush } = await mount(SQUAD);
			const other = document.createElement('input');
			document.body.appendChild(other);
			other.focus();
			ctl(root, 'init.detail.stamina').click(); // opened by a scripted / pointer click: the tracker never held focus
			applyPool(modalOf());
			await flush();
			expect(ctl(root, 'init.detail.stamina').isConnected).toBe(true);
			expect(root.contains(document.activeElement)).toBe(false);
			expect(document.activeElement).toBe(other); // Obsidian's own return, untouched
		});

		test('[F12] focus the user has already put somewhere else by the time the modal has closed is left alone', async () => {
			const { root, flush } = await mount(SQUAD);
			const other = document.createElement('input');
			document.body.appendChild(other);
			const opener = ctl(root, 'init.detail.stamina');
			opener.focus();
			opener.click();
			const modal = modalOf();
			applyPool(modal);
			other.focus(); // between the close and the hand-back
			await flush();
			expect(document.activeElement).toBe(other);
		});

		test('[F13] the Conditions window: closing it after an edit gives focus to the rebuilt Add Condition button', async () => {
			const { root, flush } = await mount(TRACKER);
			const opener = ctl(root, 'init.cond.add');
			opener.focus();
			const opened = opening(() => opener.click());
			const modal = modalOf();
			ctl(modal, 'cond.add').click();
			const input = ctl<HTMLInputElement>(modal, 'cond.input');
			input.value = 'daz';
			input.dispatchEvent(new Event('input', { bubbles: true }));
			press(input, 'Enter');
			expect(ctl(root, 'init.cond.add')).not.toBe(opener); // the conditions row was rebuilt behind the window
			opened.close();
			await flush();
			expect(document.querySelector('.dse-modal')).toBeNull();
			expect(document.activeElement).toBe(ctl(root, 'init.cond.add'));
		});

		test.each([
			['the hero Stamina control', 'init.hero.stamina'],
			['the detail row Stamina control of an Ogre', 'init.detail.stamina'],
		])('[F14] the Stamina modal opened from %s repaints in place: Apply leaves focus on the opener', async (_name, id) => {
			const { root, flush } = await mount(TRACKER);
			const opener = ctl(root, id);
			opener.focus();
			opener.click();
			const modal = modalOf();
			ctl<HTMLInputElement>(modal, 'sedit.apply-amount').value = '5';
			ctl(modal, 'sedit.damage').click();
			ctl(modal, 'sedit.apply').click();
			await flush();
			expect(document.querySelector('.dse-modal')).toBeNull();
			expect(ctl(root, id)).toBe(opener);
			expect(document.activeElement).toBe(opener);
		});

		test('[F15] the Stamina modal opened by double-clicking a keyboard-focused roster cell: Apply leaves focus on that cell', async () => {
			const { root, flush } = await mount(TRACKER);
			const opener = ctl(root, 'init.cell.stamina', 1);
			opener.focus();
			opener.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
			const modal = modalOf();
			ctl<HTMLInputElement>(modal, 'sedit.apply-amount').value = '5';
			ctl(modal, 'sedit.damage').click();
			ctl(modal, 'sedit.apply').click();
			await flush();
			expect(document.querySelector('.dse-modal')).toBeNull();
			expect(cellKey()).toBe('0-2');
			expect(document.activeElement).toBe(opener);
		});

		test('[F16] a captain\'s Stamina edit that flips its squad\'s bonus rebuilds the tracker: focus goes to the rebuilt detail row Stamina control', async () => {
			const { root, flush } = await mount(CAPTAINED.replace('squad_role: minion }', 'squad_role: minion, with_captain_stamina: 2 }'));
			(root.querySelector('[data-instance-key="1-1"]') as HTMLElement).click(); // select the Cap
			const opener = ctl(root, 'init.detail.stamina');
			opener.focus();
			opener.click();
			const modal = modalOf();
			ctl<HTMLInputElement>(modal, 'sedit.apply-amount').value = '20';
			ctl(modal, 'sedit.damage').click();
			ctl(modal, 'sedit.apply').click();
			await flush();
			expect(document.querySelector('.dse-modal')).toBeNull();
			expect(ctl(root, 'init.detail.stamina')).not.toBe(opener); // the coarse rebuild of the bonus crossing
			expect(document.activeElement).toBe(ctl(root, 'init.detail.stamina'));
		});
	});
});

// ------------------------------------------------------------------------------------------ X. Reset encounter

describe('[X] Reset encounter state: what a confirm clears, what every other way out leaves', () => {
	const LIVE = src(
		['name: "Warren Ambush"', 'round: 3'],
		['heroes:', '  - name: "Alice"', '    max_stamina: 30', '    current_stamina: 11', '    has_taken_turn: true', '    conditions: [grabbed]'],
		OGRES,
		['    has_taken_turn: true'],
		['malice:', '  value: 7', '  round_gain: 2', '  log:', '    - { round: 2, amount: 2, label: "Round gain" }'],
	);
	const open = (root: Element) => {
		ctl(root, 'init.reset-encounter').click();
		return document.body.lastElementChild as HTMLElement;
	};

	test('[X01] Yes, Reset: the live state is cleared, the authored setup (title, max stamina, round_gain) stays, in one write', async () => {
		const { root, flush, writes, last } = await mount(LIVE);
		const modal = open(root);
		ctl(modal, 'init.reset-encounter.confirm').click();
		await flush();
		expect(writes()).toHaveLength(1);
		const data = last();
		expect(data.name).toBe('Warren Ambush');
		expect(data.round).toBeUndefined();
		expect(data.malice).toEqual({ value: 0, round_gain: 2 });
		expect(data.heroes[0]).toEqual({ name: 'Alice', max_stamina: 30, conditions: [] }); // `conditions` was authored, so it is written back, emptied
		expect(data.enemy_groups[0].has_taken_turn).toBeUndefined();
		expect(document.querySelector('.dse-modal')).toBeNull(); // the modal closed itself
		expect(root.querySelector('.dse-init__round-value')!.textContent).toBe('Round 1');
	});

	const confirmReset = (root: Element): void => {
		ctl(open(root), 'init.reset-encounter.confirm').click();
	};

	test('[X05] after Reset the tracker still shows the enemy roster and the heroes at full stamina, as a fresh parse of the written note would [SC-576]', async () => {
		const { root, flush, writes, last } = await mount(src(
			['heroes:', '  - name: "Alice"', '    max_stamina: 30', '    current_stamina: -4', '  - name: "Bruno"', '    max_stamina: 40', '    current_stamina: 12'],
			OGRES,
		));
		confirmReset(root);
		await flush();
		const view = document.querySelector('.dse-init') as HTMLElement;
		const cells = (): HTMLElement[] => Array.from(view.querySelectorAll<HTMLElement>('[data-dse-control="init.cell.stamina"]'));
		expect(cells()).toHaveLength(3);
		expect(ctl(view, 'init.detail.stamina', 0).textContent).toBe('60/60');
		expect(ctl(view, 'init.hero.stamina', 0).textContent).toBe('30/30');
		expect(ctl(view, 'init.hero.stamina', 1).textContent).toBe('40/40');
		expect(view.querySelector('.dse-init__stamina[data-state="dying"]')).toBeNull();
		expect(view.querySelector('.dse-init__state[data-state="dying"]')).toBeNull();
		expect(view.querySelector('.dse-init__state[data-state="dead"]')).toBeNull();
		// What was written is the reset model as it stood when Reset ran: no stamina, no instances.
		expect(last().heroes[0]).toEqual({ name: 'Alice', max_stamina: 30 });
		expect(last().enemy_groups[0].creatures[0].instances).toBeUndefined();
		// The rebuilt tracker is live: a click on a rebuilt cell selects it (no write), and the next save writes a full roster.
		cells()[1].click();
		await flush();
		expect(ctl(view, 'init.detail.stamina', 0).closest('.dse-init__detail')!.getAttribute('data-detail-key')).toBe('0-2');
		expect(writes()).toHaveLength(1); // the reset's own write
		ctl(view, 'init.group.turn').click();
		await flush();
		expect(writes()).toHaveLength(2);
		expect(last().enemy_groups[0].creatures[0].amount).toBe(3);
		expect(cells()).toHaveLength(3);
		expect(ctl(view, 'init.detail.stamina', 0).textContent).toBe('60/60');
	});

	test('[X05] after Reset a minion squad is back at its full shared pool, with all of its cells [SC-576]', async () => {
		const squad = src(HEROES, ['enemy_groups:', '  - name: "Goblins"', '    is_squad: true', '    minion_stamina_pool: 5', '    creatures:', '      - { name: Goblin, max_stamina: 4, amount: 3, squad_role: minion }']);
		const { root, flush } = await mount(squad);
		confirmReset(root);
		await flush();
		const view = document.querySelector('.dse-init') as HTMLElement;
		expect(view.querySelectorAll('[data-dse-control="init.cell.stamina"]')).toHaveLength(3);
		expect(ctl(view, 'init.detail.stamina', 0).textContent).toMatch(/^12\/12/); // "12/12 (4)": the pool, then the effective per-minion Stamina
	});

	// A tracker whose creatures and heroes come from `statblock:` notes (name and max Stamina are merged in on load).
	const dsNote = (...lines: string[]): string => ['```ds-statblock', ...lines, '```'].join('\n');
	const VAULT = {
		'Bestiary/Orc Warrior.md': dsNote('name: Orc Warrior', 'stamina: "40"'),
		'Frodo Baggins.md': dsNote('name: Frodo Baggins', 'stamina: "80"'),
	};
	const REFS = src(
		['heroes:', '  - statblock: "Frodo Baggins"', '    current_stamina: 33'],
		['enemy_groups:', '  - name: "Orcs"', '    creatures:', '      - statblock: "Orc Warrior"', '        amount: 2'],
	);
	const gateResolve = (deps: ElementPipelineDeps): (() => void) => {
		const refs = deps.refs as unknown as { resolveBarePath: (p: string) => Promise<unknown> };
		const original = refs.resolveBarePath.bind(refs);
		let release!: () => void;
		const gate = new Promise<void>((resolve) => (release = resolve));
		refs.resolveBarePath = async (p: string) => {
			await gate;
			return original(p);
		};
		return release;
	};

	test('[X05] after Reset a tracker built from statblock notes shows the merged names and full stamina, as a reload does [SC-576]', async () => {
		const { root, flush, last } = await mount(REFS, {}, VAULT);
		confirmReset(root);
		await flush();
		const view = document.querySelector('.dse-init') as HTMLElement;
		expect(view.querySelectorAll('[data-dse-control="init.cell.stamina"]')).toHaveLength(2);
		expect(ctl(view, 'init.hero.stamina', 0).textContent).toBe('80/80');
		expect(ctl(view, 'init.detail.stamina', 0).textContent).toBe('40/40');
		// the merged `name` / `max_stamina` are not authored keys, and Reset must not start writing them
		expect(last().heroes[0]).toEqual({ statblock: 'Frodo Baggins' });
	});

	test('[X05] if the statblock note stopped resolving before Reset, the card shows the error a reload would, not the empty tracker [SC-576]', async () => {
		const { root, flush, deps, writes } = await mount(REFS, {}, VAULT);
		(deps.app as unknown as App).vault.setFile('Bestiary/Orc Warrior.md', 'no statblock here any more');
		const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
		try {
			confirmReset(root);
			await flush();
		} finally {
			errors.mockRestore();
		}
		expect(writes()).toHaveLength(1); // the note was still reset
		const card = root.querySelector('.dse-error-card') as HTMLElement;
		expect(card).not.toBeNull();
		expect(root.getAttribute('data-dse-error-stage')).toBe('reference');
		expect(card.textContent).toContain('Orc Warrior');
		// never the screen this bug painted: no roster cells, no 0-Stamina Dying heroes, no controls that would edit a stale model
		expect(root.querySelector('[data-dse-control="init.cell.stamina"]')).toBeNull();
		expect(root.querySelector('[data-state="dying"]')).toBeNull();
		expect(has(root, 'init.hero.stamina')).toBe(false);
		expect(root.hasAttribute('inert')).toBe(false);
		// Reset acts on the model, and on the card's note the model is the stale one: neither reset action is offered
		expect(has(root, 'init.reset-encounter')).toBe(false);
		expect(has(root, 'init.reset-turns')).toBe(false);
	});

	/** Mount REFS, break the Orc note, Reset (so the error card is up), and hand back the same view for an outside update(). */
	async function brokenThenReset() {
		const created: Array<{ update(model: unknown): Promise<void>; currentModel(): unknown }> = [];
		const createView = initiativeElement.createView;
		const spy = jest.spyOn(initiativeElement, 'createView').mockImplementation((cx) => {
			const view = createView(cx);
			created.push(view);
			return view;
		});
		const env = await mount(REFS, {}, VAULT);
		spy.mockRestore();
		const vault = (env.deps.app as unknown as App).vault;
		vault.setFile('Bestiary/Orc Warrior.md', 'no statblock here any more');
		const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
		try {
			confirmReset(env.root);
			await env.flush();
		} finally {
			errors.mockRestore();
		}
		expect(env.root.querySelector('.dse-error-card')).not.toBeNull();
		const restore = (): void => {
			vault.setFile('Bestiary/Orc Warrior.md', VAULT['Bestiary/Orc Warrior.md']);
		};
		return { ...env, view: created[0], restore };
	}

	test('[X05] the error card after a failed re-parse ends when the same view is given a freshly prepared model (the sidebar refresh) [SC-576]', async () => {
		const { root, view, restore, deps } = await brokenThenReset();
		restore();
		const prepared = await prepareModel(initiativeElement, REFS, {
			prefs: deps.prefs,
			refs: deps.refs,
			validation: deps.validation,
			sourcePath: 'Encounter.md',
		});
		await view.update(prepared.model);
		expect(root.querySelector('.dse-error-card')).toBeNull();
		expect(root.hasAttribute('data-dse-error-stage')).toBe(false);
		expect(root.querySelectorAll('[data-dse-control="init.cell.stamina"]')).toHaveLength(2);
		expect(has(root, 'init.reset-encounter')).toBe(true);
		expect(has(root, 'init.reset-turns')).toBe(true);
	});

	test('[X05] an update with the model already on screen leaves the error card up [SC-576]', async () => {
		const { root, view } = await brokenThenReset();
		await view.update(view.currentModel());
		expect(root.querySelector('.dse-error-card')).not.toBeNull();
		expect(root.querySelector('[data-dse-control="init.cell.stamina"]')).toBeNull();
		expect(has(root, 'init.reset-encounter')).toBe(false);
	});

	test('[X05] while Reset re-reads the statblock notes the tracker is inert and busy, and is live again once it has rebuilt [SC-576]', async () => {
		const { root, flush, deps } = await mount(REFS, {}, VAULT);
		const release = gateResolve(deps);
		confirmReset(root);
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(root.hasAttribute('inert')).toBe(true);
		expect(root.getAttribute('aria-busy')).toBe('true');
		release();
		await flush();
		expect(root.hasAttribute('inert')).toBe(false);
		expect(root.hasAttribute('aria-busy')).toBe(false);
		expect(root.querySelectorAll('[data-dse-control="init.cell.stamina"]')).toHaveLength(2);
	});

	/** Open the modal through the tracker's chrome item and keep the instance, so a test can close it the way Obsidian does. */
	function openCapturing(root: Element): { modal: ResetEncounterModal; el: HTMLElement } {
		const opened: ResetEncounterModal[] = [];
		const original = ResetEncounterModal.prototype.open;
		const spy = jest.spyOn(ResetEncounterModal.prototype, 'open').mockImplementation(function (this: ResetEncounterModal) {
			opened.push(this);
			original.call(this);
		});
		try {
			const el = open(root);
			return { modal: opened[0], el };
		} finally {
			spy.mockRestore();
		}
	}

	test.each([
		['Cancel', (m: ResetEncounterModal, el: HTMLElement) => ctl(el, 'init.reset-encounter.cancel').click()],
		['the X (close())', (m: ResetEncounterModal) => m.close()],
		['Escape through the modal Scope', (m: ResetEncounterModal) => {
			const detach = attachObsidianKeymap(m);
			expect(pressEscape(document.body)).toBe(false); // Obsidian's Scope handled it: preventDefault + stop
			detach();
		}],
	])('[X02-X03] leaving through %s changes nothing and writes nothing', async (_way, leave) => {
		const { root, flush, writes } = await mount(LIVE);
		const { modal, el } = openCapturing(root);
		expect(has(el, 'init.reset-encounter.confirm')).toBe(true);
		leave(modal, el);
		await flush();
		expect(document.querySelector('.modal-container')).toBeNull(); // it closed
		expect(writes()).toHaveLength(0);
		expect(root.querySelector('.dse-init__round-value')!.textContent).toBe('Round 3');
		expect(ctl(root, 'init.hero.turn').getAttribute('aria-pressed')).toBe('true');
		expect(root.querySelector('.dse-init__malice-value')!.textContent).toBe('Malice: 7');
	});

	test('[X02] the modal\'s first control is Cancel (the safe default for a destructive confirm) and Yes, Reset is the danger button', () => {
		const modal = new ResetEncounterModal(new App() as any, jest.fn());
		modal.open();
		const buttons = Array.from(modal.contentEl.querySelectorAll<HTMLElement>('[data-dse-control]'));
		expect(buttons.map((b) => b.getAttribute('data-dse-control'))).toEqual(['init.reset-encounter.cancel', 'init.reset-encounter.confirm']);
		expect(buttons[1].classList.contains('dse-btn--danger')).toBe(true);
	});

	test('[X07] after Reset a minion squad\'s shared action pips are cleared', async () => {
		const squad = src(HEROES, ['enemy_groups:', '  - name: "Goblins"', '    is_squad: true', '    creatures:', '      - { name: Goblin, max_stamina: 4, amount: 3, squad_role: minion }']);
		const { root, flush, last } = await mount(squad);
		ctl(root, 'init.detail.squad-action', 0).click(); // Move
		await flush();
		confirmReset(root);
		await flush();
		const goblin = last().enemy_groups[0].creatures[0];
		expect(Object.values(goblin.actions ?? {}).some(Boolean)).toBe(false);
		expect(goblin).toMatchObject({ name: 'Goblin', max_stamina: 4, amount: 3, squad_role: 'minion' }); // authored setup survives
	});

	test('[X01] a read-only host offers neither chrome item', async () => {
		const { root } = await mount(LIVE, { canPersist: false });
		expect(has(root, 'init.reset-encounter') || has(root, 'init.reset-turns')).toBe(false);
	});
});

// ------------------------------------------------------------------------------- Malice never goes below 0 (SC-577)

describe('Malice never goes below 0 (SC-577)', () => {
	test('[M07] the Malice stepper stops at 0', async () => {
		const { root, flush, writes } = await mount(src(HEROES, OGRES, ['malice:', '  value: 0']));
		ctl(root, 'init.malice.dec').click();
		await flush();
		// Under a `min: 0` fix the button is disabled and no write lands, so assert the screen and "nothing negative is ever written".
		expect(root.querySelector('.dse-init__malice-value')!.textContent).toBe('Malice: 0');
		expect(writes().every((w) => parseYaml(w).malice.value >= 0)).toBe(true);
	});

	test('[R01] a negative round_gain never takes Malice below 0, and the Advance label reads "-3" not "+-3"', async () => {
		const { root, flush, last } = await mount(src(HEROES, OGRES, ['malice:', '  value: 1', '  round_gain: -3']));
		expect(ctl(root, 'init.round.advance').getAttribute('aria-label')).not.toContain('+-');
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(last().malice.value).toBeGreaterThanOrEqual(0);
	});

	test('[M07] a hand-edited negative value counts as 0: the read-only tracker shows "Malice: 0", like the stepper', async () => {
		const { root } = await mount(src(HEROES, OGRES, ['malice:', '  value: -2']), { canPersist: false });
		expect(root.querySelector('.dse-init__malice-value')!.textContent).toBe('Malice: 0');
		const writable = await mount(src(HEROES, OGRES, ['malice:', '  value: -2']));
		expect(writable.root.querySelector('.dse-init__malice-value')!.textContent).toBe('Malice: 0');
	});

	test('[R01] a hand-edited -2 with round_gain 3 writes 3 (the stored negative counts as 0), logging +3', async () => {
		const { root, flush, last } = await mount(src(HEROES, OGRES, ['malice:', '  value: -2', '  round_gain: 3']));
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(last().malice.value).toBe(3);
		expect(last().malice.log).toEqual([{ round: 2, amount: 3, label: 'Round gain' }]);
	});

	test('[M05] a hand-edited -2 with a quick-add of +3 writes 3, logging +3', async () => {
		const { root, flush, last } = await mount(src(HEROES, OGRES, ['malice:', '  value: -2']));
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.amount').value = '3';
		ctl<HTMLInputElement>(root, 'init.malice.quickadd.label').value = 'Gain';
		ctl(root, 'init.malice.quickadd.add').click();
		await flush();
		expect(last().malice.value).toBe(3);
		expect(last().malice.log).toEqual([{ round: 1, amount: 3, label: 'Gain' }]);
	});
});

// ------------------------------------------------------------------------------- Q. the quick-add draft across a rebuild (SC-589)

describe('[Q] a half-typed quick-add is a per-view draft: it survives every rebuild, and only a successful Add clears it (SC-589)', () => {
	const AMOUNT = 'init.malice.quickadd.amount';
	const LABEL = 'init.malice.quickadd.label';
	const CAPTAINED = src(HEROES, [
		'enemy_groups:', '  - name: "Patrol"', '    is_squad: true', '    creatures:',
		'      - { name: Goblin, max_stamina: 4, amount: 2, squad_role: minion }',
		'      - { name: Cap, max_stamina: 20, amount: 1, squad_role: captain }',
		'      - { name: Rider, max_stamina: 30, amount: 1, squad_role: attached }',
	]);
	const type = (root: Element, amount: string, label: string): void => {
		// Through the real `input` event, as typing does (the M10 case below sets .value alone, the way a script would).
		for (const [id, value] of [[AMOUNT, amount], [LABEL, label]] as const) {
			const el = ctl<HTMLInputElement>(root, id);
			el.value = value;
			el.dispatchEvent(new Event('input', { bubbles: true }));
		}
	};
	const draft = (root: Element): [string, string] => [ctl<HTMLInputElement>(root, AMOUNT).value, ctl<HTMLInputElement>(root, LABEL).value];

	test('[Q01] Advance round (the Malice pool changes too): both boxes still hold what was typed', async () => {
		const { root, flush } = await mount(TRACKER);
		const before = ctl(root, AMOUNT);
		type(root, '2', 'Feyt');
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(ctl(root, AMOUNT)).not.toBe(before); // the tracker really was rebuilt
		expect(draft(root)).toEqual(['2', 'Feyt']);
	});

	test('[Q02] Reset turns (a chrome item) keeps the draft', async () => {
		const { root, flush } = await mount(TRACKER);
		type(root, '-4', 'Spent');
		ctl(root, 'init.reset-turns').click();
		await flush();
		expect(draft(root)).toEqual(['-4', 'Spent']);
	});

	test.each([
		['Make captain', '2-1', 'init.captain.make'],
		['Relieve captain', '1-1', 'init.captain.relieve'],
	])('[Q03] %s keeps the draft', async (_name, key, control) => {
		const { root, flush } = await mount(CAPTAINED);
		(root.querySelector(`[data-instance-key="${key}"]`) as HTMLElement).click();
		type(root, '5', 'Captain');
		const before = ctl(root, AMOUNT);
		ctl(root, control).click();
		await flush();
		expect(ctl(root, AMOUNT)).not.toBe(before);
		expect(draft(root)).toEqual(['5', 'Captain']);
	});

	test('[Q04] Reset encounter -> Yes, Reset (the tracker is rebuilt from a re-parse of the written note) keeps the draft', async () => {
		const { root, flush } = await mount(TRACKER);
		type(root, '3', 'Pending');
		const before = ctl(root, AMOUNT);
		ctl(root, 'init.reset-encounter').click();
		ctl(document.body.lastElementChild as HTMLElement, 'init.reset-encounter.confirm').click();
		await flush();
		expect(ctl(root, AMOUNT)).not.toBe(before);
		expect(draft(root)).toEqual(['3', 'Pending']);
	});

	test('[Q05] Reset encounter -> Cancel changes nothing: the boxes are the very same nodes, still holding the draft', async () => {
		const { root, flush } = await mount(TRACKER);
		type(root, '3', 'Pending');
		const before = ctl(root, AMOUNT);
		ctl(root, 'init.reset-encounter').click();
		ctl(document.body.lastElementChild as HTMLElement, 'init.reset-encounter.cancel').click();
		await flush();
		expect(ctl(root, AMOUNT)).toBe(before);
		expect(draft(root)).toEqual(['3', 'Pending']);
	});

	test.each([
		['the - stepper', 'init.malice.dec'],
		['the + stepper', 'init.malice.inc'],
		['the Malice log disclosure (collapsed, then expanded)', 'init.malice.log'],
	])('[Q06] %s leaves the draft in the boxes (whether or not it rebuilds the tracker)', async (_name, control) => {
		const { root, flush } = await mount(TRACKER);
		type(root, '2', 'Feyt');
		ctl(root, control).click();
		ctl(root, control).click();
		await flush();
		expect(draft(root)).toEqual(['2', 'Feyt']);
	});

	test('[Q07] a rebuild from outside (update() called with another model, as the sidebar\'s refresh does) keeps the draft', async () => {
		const views: any[] = [];
		const { root } = await mount(TRACKER, { addChild: (c: unknown) => (views.push(c), c) } as Partial<BlockHost>);
		type(root, '7', 'Outside');
		const view = views.find((v) => typeof v.currentModel === 'function' && typeof v.chromeItems === 'function');
		const before = ctl(root, AMOUNT);
		await view.update({ ...view.currentModel(), round: 9 });
		expect(ctl(root, AMOUNT)).not.toBe(before);
		expect(root.querySelector('.dse-init__round-value')!.textContent).toBe('Round 9');
		expect(draft(root)).toEqual(['7', 'Outside']);
	});

	test('[Q08] two rebuilds in a row keep it (the restored boxes are captured again)', async () => {
		const { root, flush } = await mount(TRACKER);
		type(root, '2', 'Twice');
		ctl(root, 'init.round.advance').click();
		await flush();
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(draft(root)).toEqual(['2', 'Twice']);
	});

	test('[Q09] a rebuild that was not typed into leaves the boxes empty', async () => {
		const { root, flush } = await mount(TRACKER);
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(draft(root)).toEqual(['', '']);
	});

	test.each([
		['the Add button', (root: Element) => ctl(root, 'init.malice.quickadd.add').click()],
		['Enter in the amount box', (root: Element) => press(ctl(root, AMOUNT), 'Enter')],
		['Enter in the label box', (root: Element) => press(ctl(root, LABEL), 'Enter')],
	])('[Q10] a successful Add (%s) clears the draft, and it stays cleared across the next rebuild', async (_how, add) => {
		const { root, flush, last } = await mount(TRACKER);
		type(root, '2', 'Feyt');
		add(root);
		await flush();
		expect(last().malice.log).toEqual([{ round: 1, amount: 2, label: 'Feyt' }]);
		expect(draft(root)).toEqual(['', '']);
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(draft(root)).toEqual(['', '']);
	});

	test('[Q11] a rejected Add keeps the draft (nothing was committed), through the next rebuild too, and it is not written to the note', async () => {
		const { root, flush, writes } = await mount(TRACKER);
		type(root, '1.5', 'Feyt');
		ctl(root, 'init.malice.quickadd.add').click(); // "Whole numbers only"
		expect(root.querySelector('.dse-init__malice-quickadd-hint')!.textContent).toBe('Whole numbers only');
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(draft(root)).toEqual(['1.5', 'Feyt']);
		expect(writes().join('\n')).not.toContain('Feyt'); // a draft is view state, never note content
		// Everything derived from the boxes is what typing leaves: no stale flag, no reason text, the normal placeholders.
		const amount = ctl<HTMLInputElement>(root, AMOUNT);
		expect(amount.hasAttribute('aria-invalid')).toBe(false);
		expect(amount.getAttribute('placeholder')).toBe('Amount');
		expect(root.querySelector('.dse-init__malice-quickadd-hint')!.textContent).toBe('');
	});

	test('[Q12] the caret / selection of the focused box is restored with the focus', async () => {
		const { root, flush } = await mount(TRACKER);
		type(root, '2', 'Feytouched');
		const label = ctl<HTMLInputElement>(root, LABEL);
		label.focus();
		label.setSelectionRange(2, 5);
		ctl(root, 'init.round.advance').click();
		await flush();
		const after = ctl<HTMLInputElement>(root, LABEL);
		expect(after).not.toBe(label);
		expect(document.activeElement).toBe(after);
		expect([after.selectionStart, after.selectionEnd]).toEqual([2, 5]); // start and end only: Chromium does not restore the direction
	});

	/** The view and its tracker's model, for the outside path (`SidebarPanel` calls `previous.update(model)` on the same view). */
	const outside = async (src: string) => {
		const views: any[] = [];
		const m = await mount(src, { addChild: (c: unknown) => (views.push(c), c) } as Partial<BlockHost>);
		const view = views.find((v) => typeof v.currentModel === 'function' && typeof v.chromeItems === 'function');
		return { ...m, view, refresh: () => view.update({ ...view.currentModel(), round: 9 }) as Promise<void> };
	};

	test('[Q15] a rebuild from outside while the label box has focus: the rebuilt box holds focus, with the caret and the draft', async () => {
		const { root, refresh } = await outside(TRACKER);
		type(root, '7', 'Feytouched');
		const label = ctl<HTMLInputElement>(root, LABEL);
		label.focus();
		label.setSelectionRange(2, 5);
		await refresh();
		const after = ctl<HTMLInputElement>(root, LABEL);
		expect(after).not.toBe(label); // the tracker really was rebuilt
		expect(document.activeElement).toBe(after);
		expect([after.selectionStart, after.selectionEnd]).toEqual([2, 5]);
		expect(draft(root)).toEqual(['7', 'Feytouched']);
	});

	test('[Q15] a rebuild from outside while the Advance round button has focus hands focus to the rebuilt button', async () => {
		const { root, refresh } = await outside(TRACKER);
		ctl(root, 'init.round.advance').focus();
		await refresh();
		expect(document.activeElement).toBe(ctl(root, 'init.round.advance'));
	});

	test('[Q16] a rebuild from outside never takes focus: with focus elsewhere it stays there, and with none it stays on <body>', async () => {
		const { root, refresh } = await outside(TRACKER);
		type(root, '7', 'Feytouched');
		const other = document.createElement('input');
		document.body.appendChild(other);
		other.focus();
		await refresh();
		expect(document.activeElement).toBe(other);
		other.blur();
		await refresh();
		expect(document.activeElement).toBe(document.body);
		expect(draft(root)).toEqual(['7', 'Feytouched']);
	});

	test('[Q17] after a Reset encounter, an outside refresh still hands focus and caret back (the reset rebuild leaves no state behind)', async () => {
		const { root, flush, refresh } = await outside(TRACKER);
		ctl(root, 'init.reset-encounter').click();
		ctl(document.body.lastElementChild as HTMLElement, 'init.reset-encounter.confirm').click();
		await flush();
		type(root, '7', 'Feytouched');
		const label = ctl<HTMLInputElement>(root, LABEL);
		label.focus();
		label.setSelectionRange(2, 5);
		await refresh();
		const after = ctl<HTMLInputElement>(root, LABEL);
		expect(after).not.toBe(label); // the tracker really was rebuilt
		expect(document.activeElement).toBe(after);
		expect([after.selectionStart, after.selectionEnd]).toEqual([2, 5]);
		expect(draft(root)).toEqual(['7', 'Feytouched']);
	});

	test('[Q18] Reset encounter hands focus back itself: focus that landed on a quick-add box while it re-parses ends on the rebuilt Reset encounter item', async () => {
		const { root, flush } = await mount(TRACKER);
		const item = ctl(root, 'init.reset-encounter');
		item.focus();
		item.click();
		ctl(document.body.lastElementChild as HTMLElement, 'init.reset-encounter.confirm').click();
		ctl<HTMLInputElement>(root, LABEL).focus(); // the re-parse is still running (it is async); focus has moved into the old tracker
		await flush();
		expect(ctl(root, 'init.reset-encounter')).not.toBe(item);
		expect(document.activeElement).toBe(ctl(root, 'init.reset-encounter'));
	});

	test('[Q13] a draft in the amount box and an empty label box come back as typed (only the amount is restored)', async () => {
		const { root, flush } = await mount(TRACKER);
		type(root, '6', '');
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(draft(root)).toEqual(['6', '']);
	});

	test('[Q14] a new view instance (a remount) starts with empty boxes: the draft is not saved anywhere', async () => {
		const first = await mount(TRACKER);
		type(first.root, '2', 'Feyt');
		ctl(first.root, 'init.round.advance').click();
		await first.flush();
		expect(first.writes().join('\n')).not.toContain('Feyt');
		document.body.innerHTML = '';
		jest.useRealTimers();
		const second = await mount(TRACKER);
		expect(draft(second.root)).toEqual(['', '']);
	});

	// SC-605: the Live Preview hand-off seam (ElementView.carryState / receiveCarriedState). The pipeline calls `host.addChild(view)` just
	// before `view.mount`, so a host whose addChild hands the view a state stands for the pipeline's take-before-mount.
	type Seam = { carryState(): unknown; receiveCarriedState(s: unknown): void };
	const mountSeam = async (receive?: unknown) => {
		let view: Seam | undefined;
		const m = await mount(TRACKER, {
			addChild: (c: unknown) => {
				view = c as Seam;
				if (receive !== undefined) view.receiveCarriedState(receive);
				return c;
			},
		} as never);
		return { ...m, view: view! };
	};

	test('[Q19] carryState reads the boxes as they are now (amount and label, no caret without focus); empty boxes carry nothing', async () => {
		const { root, view } = await mountSeam();
		expect(view.carryState()).toBeUndefined();
		type(root, '2', 'Feyt');
		expect(view.carryState()).toEqual({ amount: '2', label: 'Feyt' });
		ctl<HTMLInputElement>(root, LABEL).value = 'FeytX'; // typed after a press, before the save lands: read at removal, not cached
		expect(view.carryState()).toEqual({ amount: '2', label: 'FeytX' });
		type(root, '', '6');
		expect(view.carryState()).toEqual({ amount: '', label: '6' });
	});

	test('[Q20] carryState keeps the caret of the box that holds focus', async () => {
		const { root, view } = await mountSeam();
		type(root, '2', 'Feytouched');
		const label = ctl<HTMLInputElement>(root, LABEL);
		label.focus();
		label.setSelectionRange(3, 5);
		expect(view.carryState()).toEqual({ amount: '2', label: 'Feytouched', caret: { field: 'label', start: 3, end: 5 } });
	});

	test('[Q21] a state received before mount is in the boxes; the hint, Add and the validation styling are the empty state\'s', async () => {
		const { root } = await mountSeam({ amount: '2', label: 'Feytouched', caret: { field: 'label', start: 3, end: 3 } });
		expect(draft(root)).toEqual(['2', 'Feytouched']);
		const label = ctl<HTMLInputElement>(root, LABEL);
		expect([label.selectionStart, label.selectionEnd]).toEqual([3, 3]);
		expect(root.querySelector('.dse-init__malice-quickadd-hint')?.textContent).toBe('');
		expect(root.querySelector('[aria-invalid]')).toBeNull();
		expect(ctl<HTMLButtonElement>(root, 'init.malice.quickadd.add').disabled).toBe(false);
	});

	test.each([
		['null', null],
		['a string', 'Feyt'],
		['a missing label', { amount: '2' }],
		['a number amount', { amount: 2, label: 'x' }],
		['a bad caret', { amount: '2', label: 'x', caret: { field: 'name', start: 0, end: 0 } }],
	])('[Q22] a received state of the wrong shape (%s) is ignored: empty boxes', async (_name, state) => {
		const { root } = await mountSeam(state);
		expect(draft(root)).toEqual(['', '']);
	});

	test('[Q23] a received draft is still cleared only by a successful Add, and never written to the note', async () => {
		const { root, flush, writes, last } = await mountSeam({ amount: '2', label: 'Feyt' });
		ctl(root, 'init.round.advance').click();
		await flush();
		expect(draft(root)).toEqual(['2', 'Feyt']);
		expect(writes().join('\n')).not.toContain('Feyt');
		ctl(root, 'init.malice.quickadd.add').click();
		await flush();
		expect(last().malice.log).toEqual([{ round: 2, amount: 2, label: 'Feyt' }]);
		expect(draft(root)).toEqual(['', '']);
	});
});
