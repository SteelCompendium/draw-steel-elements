// The montage drawn and written from a block whose values have the wrong TYPE (`title: 2024`, `rounds: "3"`), through the REAL
// ElementPipeline with real clicks, read back from the bytes the host is asked to write. The model-level rules are in
// test/unit/model/montage-wrong-types.test.ts; this file holds what only the drawn card shows: the title as text in the head and the
// folded summary, the board and tallies reading numbers, the bytes of a write that leaves a typed value alone, and the plain error
// card (no control, nothing written) for a map or list where the title belongs.
import { ElementPipeline } from '../../../src/framework/pipeline';
import type { ElementPipelineDeps } from '../../../src/framework/pipeline';
import type { BlockHost, RenderMode } from '../../../src/framework/host/BlockHost';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import { createThemeService } from '../../../src/framework/seams/theme';
import { createPreferenceStore } from '../../../src/framework/seams/prefs';
import type { PrefsStorage } from '../../../src/framework/seams/prefs';
import { createReferenceService } from '../../../src/framework/seams/refs';
import { createValidationService } from '../../../src/framework/validation';
import { createSessionStore } from '../../../src/framework/session';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { App, Plugin, Notice, parseYaml } from '../../mocks/obsidian';
import { montageElement } from '../../../src/elements/montage/definition';
import { parse } from '../../../src/elements/montage/model';

function makeHost() {
	const replaceSource = jest.fn(async (_s: string) => true);
	const containerEl = document.createElement('div');
	document.body.appendChild(containerEl);
	const host = {
		mode: 'reading' as RenderMode,
		sourcePath: 'Montage.md',
		containerEl,
		canPersist: true,
		addChild: (c: unknown) => c,
		getBlockInfo: () => ({ language: 'ds-montage', lineStart: 0, lineEnd: 40 }),
		replaceSource,
		blockKey: () => 'Montage.md::ds-montage::0',
	};
	return host as unknown as BlockHost & { containerEl: HTMLElement; replaceSource: jest.Mock };
}

function makeDeps(app: App = new App(), plugin: Plugin = new Plugin(app)): ElementPipelineDeps {
	const storage: PrefsStorage = { get: async () => undefined, set: async () => {} };
	const prefs = createPreferenceStore(storage);
	return {
		app: app as any,
		plugin: plugin as any,
		settings: DEFAULT_SETTINGS,
		theme: createThemeService(prefs, plugin as any),
		prefs,
		refs: createReferenceService(app as any, DEFAULT_SETTINGS),
		validation: createValidationService(),
		session: createSessionStore(),
		roll: { resolve: () => ({ total: 0, tier: 1 }) } as any,
	};
}

async function mount(src: string) {
	jest.useFakeTimers();
	const host = makeHost();
	await new ElementPipeline(makeDeps()).run(montageElement, src, host);
	const flush = (): Promise<void> => jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 50);
	const writes = (): string[] => host.replaceSource.mock.calls.map((c) => c[0] as string);
	const lastText = (): string => writes()[writes().length - 1];
	const last = (): Record<string, unknown> => parseYaml(lastText());
	const live = (): HTMLElement => host.containerEl.firstElementChild as HTMLElement;
	return { host, live, flush, writes, last, lastText };
}

const ctl = (root: Element, id: string, n = 0): HTMLElement => {
	const el = root.querySelectorAll<HTMLElement>(`[data-dse-control="${id}"]`)[n];
	if (!el) throw new Error(`no [data-dse-control="${id}"][${n}]`);
	return el;
};
const text = (root: Element, sel: string): string | undefined => root.querySelector(sel)?.textContent ?? undefined;

beforeEach(() => {
	jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
	jest.useRealTimers();
	jest.restoreAllMocks();
	document.body.innerHTML = '';
	Notice.notices.length = 0;
});

/** A full block around the line(s) under test. */
const block = (head: string, rest = 'rounds: 3\nsuccess_limit: 3\nfailure_limit: 2\nsuccesses: 0\nfailures: 0\ncurrent_round: 1'): string =>
	`${head}\n${rest}\nparticipants:\n  - name: Kira\n    skills_used: []\n  - name: Bram\n    skills_used: []`;

describe('a title that is a number or a boolean', () => {
	test.each([
		['2024', '2024'],
		['true', 'true'],
		['false', 'false'],
		['3.5', '3.5'],
	])('title: %s draws the montage with "%s" as its name, no error card', async (typed, shownText) => {
		const { live } = await mount(block(`title: ${typed}`));
		expect(live().querySelector('.dse-error-card')).toBeNull();
		expect(live().querySelector('.dse-mt')).not.toBeNull();
		expect(text(live(), '.dse-head__primary--left')).toBe(shownText);
		expect(text(live(), '.dse-head__eyebrow--left')).toBe('Montage Test');
	});

	test('the folded summary line names the montage by its title text', async () => {
		const summary = montageElement.chrome!.summary!;
		const model = parse(parseYaml('title: 2024\nrounds: 3'), '');
		expect(summary({ model } as any)).toMatchObject({ label: 'Montage', name: '2024' });
	});

	test.each([
		['Add a round', (root: HTMLElement) => ctl(root, 'montage.chrome.add-round').click()],
		['End round', (root: HTMLElement) => ctl(root, 'montage.bar.end-round').click()],
		['a quick log', (root: HTMLElement) => ctl(root, 'montage.quick.success', 0).click()],
		['Reset progress', (root: HTMLElement) => ctl(root, 'montage.chrome.reset-progress').click()],
	])('%s keeps `title: 2024` as the number the user typed', async (_name, act) => {
		const { live, flush, lastText, last } = await mount(block('title: 2024'));
		act(live());
		await flush();
		expect(lastText()).toMatch(/^title: 2024$/m);
		expect(lastText()).not.toMatch(/"2024"|'2024'/);
		expect(last().title).toBe(2024);
	});

	test('`title: true` and `title: 3.5` come back as a boolean and a float', async () => {
		const a = await mount(block('title: true'));
		ctl(a.live(), 'montage.chrome.add-round').click();
		await a.flush();
		expect(a.last().title).toBe(true);
		document.body.innerHTML = '';
		const b = await mount(block('title: 3.5'));
		ctl(b.live(), 'montage.chrome.add-round').click();
		await b.flush();
		expect(b.last().title).toBe(3.5);
	});

	test('a quoted title stays quoted text', async () => {
		const { live, flush, last } = await mount(block('title: "2024"'));
		ctl(live(), 'montage.chrome.add-round').click();
		await flush();
		expect(last().title).toBe('2024');
		expect(text(live(), '.dse-head__primary--left')).toBe('2024');
	});
});

describe('a map or list where the title belongs', () => {
	test.each([
		['a map', 'title:\n  a: 1'],
		['a list', 'title:\n  - a\n  - b'],
		['an empty list', 'title: []'],
	])('%s: a plain error card names the key, there is no control, nothing is written', async (_name, head) => {
		const { live, flush, writes } = await mount(block(head));
		const card = live().querySelector('.dse-error-card')!;
		expect(card).not.toBeNull();
		expect(card.querySelector('.dse-error-card-title')!.textContent).toBe('Montage Test tracker: failed to render (render)');
		expect(card.textContent).toContain("Invalid data: 'title' must be text.");
		expect(card.textContent).not.toMatch(/is not a function|Cannot read properties|_a\./);
		expect(live().getAttribute('data-dse-error-stage')).toBe('render');
		expect(live().querySelector('[data-dse-control]')).toBeNull();
		expect(live().querySelector('.dse-mt')).toBeNull();
		await flush();
		expect(writes()).toEqual([]);
		expect(Notice.notices).toEqual([]);
	});

	test('a null or empty title is not an error', async () => {
		for (const head of ['title:', "title: ''"]) {
			document.body.innerHTML = '';
			const { live } = await mount(block(head));
			expect(live().querySelector('.dse-error-card')).toBeNull();
			expect(text(live(), '.dse-head__primary--left')).toBe('Montage Test');
		}
	});
});

describe('a quoted number in a number key, drawn and written', () => {
	test('rounds: "3" draws three round columns and Add a round writes 4, not "31"', async () => {
		const { live, flush, lastText, last } = await mount(block('title: T', 'rounds: "3"\nsuccess_limit: 3\nfailure_limit: 2'));
		expect(live().querySelectorAll('.dse-mt__board-rhead')).toHaveLength(3);
		ctl(live(), 'montage.chrome.add-round').click();
		await flush();
		expect(last().rounds).toBe(4);
		expect(lastText()).not.toContain('31');
		expect(live().querySelectorAll('.dse-mt__board-rhead')).toHaveLength(4);
		expect(text(live(), '.dse-head__eyebrow--right')).toBe('Round 1 / 4');
	});

	test('current_round: "1" then End round writes 2, not "11", and the chip reads Round 2', async () => {
		const { live, flush, lastText, last } = await mount(block('title: T', 'rounds: 3\nsuccess_limit: 3\nfailure_limit: 2\ncurrent_round: "1"'));
		expect(text(live(), '.dse-head__eyebrow--right')).toBe('Round 1 / 3');
		ctl(live(), 'montage.bar.end-round').click();
		await flush();
		expect(last().current_round).toBe(2);
		expect(lastText()).not.toContain('11');
		expect(text(live(), '.dse-head__eyebrow--right')).toBe('Round 2 / 3');
	});

	test('successes: "2" with a success limit of 3: one quick success writes 3 (a number) and reaches Total Success', async () => {
		const { live, flush, last } = await mount(block('title: T', 'rounds: 3\nsuccess_limit: "3"\nfailure_limit: 2\nsuccesses: "2"\nfailures: "0"'));
		expect(text(live(), '.dse-mt__verdict-word')).toBe('Partial Success');
		ctl(live(), 'montage.quick.success', 0).click();
		await flush();
		expect(last()).toMatchObject({ successes: 3, failures: '0', success_limit: '3' });
		expect(text(live(), '.dse-mt__verdict-word')).toBe('Total Success');
	});

	test('failures: "1" and a quick failure write 2', async () => {
		const { live, flush, last } = await mount(block('title: T', 'rounds: 3\nsuccess_limit: 3\nfailure_limit: 5\nsuccesses: 0\nfailures: "1"'));
		ctl(live(), 'montage.quick.failure', 0).click();
		await flush();
		expect(last().failures).toBe(2);
	});

	test('Set limits pre-fills the number a quoted limit reads as and writes both limits as numbers', async () => {
		const { live, flush, last } = await mount(block('title: T', 'rounds: 3\nsuccess_limit: "4"\nfailure_limit: banana'));
		ctl(live(), 'montage.chrome.set-limits').click();
		const success = document.body.querySelector<HTMLInputElement>('input[aria-label="Success limit"]')!;
		const failure = document.body.querySelector<HTMLInputElement>('input[aria-label="Failure limit"]')!;
		expect([success.value, failure.value]).toEqual(['4', '0']);
		success.value = '5';
		success.dispatchEvent(new Event('input', { bubbles: true }));
		ctl(document.body, 'montage.limits.save').click();
		await flush();
		expect(last()).toMatchObject({ success_limit: 5, failure_limit: 0 });
	});

	test('a string tally that is not a number reads as 0: the board is "Not started", the track has no filled slots', async () => {
		const { live } = await mount(block('title: T', 'rounds: 3\nsuccess_limit: 3\nfailure_limit: 2\nsuccesses: banana\nfailures: true'));
		expect(text(live(), '.dse-mt__verdict-word')).toBe('Not started');
		expect(live().querySelectorAll('.dse-mt__track-slot[data-filled="on"]')).toHaveLength(0);
	});

	test('rounds: banana draws the default two columns', async () => {
		const { live } = await mount(block('title: T', 'rounds: banana\nsuccess_limit: 3\nfailure_limit: 2'));
		expect(live().querySelectorAll('.dse-mt__board-rhead')).toHaveLength(2);
	});
});

describe('an untouched typed value is written back as typed', () => {
	test.each([
		['current_round: "1"', 'current_round', '1'],
		['rounds: banana', 'rounds', 'banana'],
		['rounds: "3"', 'rounds', '3'],
		['successes: true', 'successes', true],
		['failures: " 2 "', 'failures', ' 2 '],
	])('%s survives Add a hero', async (typedLine, key, typedValue) => {
		const rest = ['rounds: 3', 'success_limit: 3', 'failure_limit: 2', 'successes: 0', 'failures: 0', 'current_round: 1'].filter((l) => !l.startsWith(`${key}:`));
		const { live, flush, last } = await mount(block('title: T', [typedLine, ...rest].join('\n')));
		ctl(live(), 'montage.chrome.add-hero').click();
		const input = document.body.querySelector<HTMLInputElement>('input[aria-label="Hero\'s name"]')!;
		input.value = 'Ash';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		ctl(document.body, 'montage.add-hero.submit').click();
		await flush();
		expect(last()[key]).toBe(typedValue);
		expect(JSON.stringify(last().participants)).toContain('Ash');
	});

	test('a map and a list typed in number keys come back as maps and lists after a write that leaves them alone', async () => {
		const { live, flush, last } = await mount(block('title: T', 'rounds: 3\nsuccess_limit: [1, 2]\nfailure_limit:\n  a: 1\nsuccesses: 0'));
		ctl(live(), 'montage.chrome.add-round').click();
		await flush();
		expect(last()).toMatchObject({ rounds: 4, success_limit: [1, 2], failure_limit: { a: 1 } });
	});

	test('two typed values, one changed and one not, in one write', async () => {
		const { live, flush, last } = await mount(block('title: 2024', 'rounds: "3"\nsuccess_limit: "3"\nfailure_limit: 2\ncurrent_round: "1"'));
		ctl(live(), 'montage.chrome.add-round').click();
		await flush();
		expect(last()).toMatchObject({ title: 2024, rounds: 4, success_limit: '3', current_round: '1' });
	});
});

describe('the folded summary', () => {
	test('a block with quoted numbers reads them as numbers', () => {
		const summary = montageElement.chrome!.summary!;
		const model = parse(parseYaml('title: T\nrounds: "3"\ncurrent_round: "2"\nsuccesses: "1"\nsuccess_limit: "4"'), '');
		expect(summary({ model } as any)).toMatchObject({ detail: 'round 2 · 1/4' });
	});
});

describe('a description that is a number or a boolean', () => {
	test.each([
		['5', '5'],
		['true', 'true'],
		['3.5', '3.5'],
	])('description: %s is drawn as the brief text "%s", no error card', async (typed, shownText) => {
		const { live } = await mount(block(`title: T\ndescription: ${typed}`));
		expect(live().querySelector('.dse-error-card')).toBeNull();
		expect(text(live(), '.dse-mt__brief-text')).toContain(shownText);
	});

	test.each([
		['Add a round', (root: HTMLElement) => ctl(root, 'montage.chrome.add-round').click()],
		['End round', (root: HTMLElement) => ctl(root, 'montage.bar.end-round').click()],
		['a quick log', (root: HTMLElement) => ctl(root, 'montage.quick.success', 0).click()],
		['Reset progress', (root: HTMLElement) => ctl(root, 'montage.chrome.reset-progress').click()],
	])('%s keeps `description: 5` as the number the user typed, in its place after the title', async (_name, act) => {
		const { live, flush, lastText, last } = await mount(block('title: T\ndescription: 5'));
		act(live());
		await flush();
		expect(lastText().split('\n').slice(0, 2)).toEqual(['title: T', 'description: 5']);
		expect(last().description).toBe(5);
	});

	test('`description: true` comes back a boolean; a quoted one stays text; a title and description typed together both come back as typed', async () => {
		const a = await mount(block('description: true'));
		ctl(a.live(), 'montage.chrome.add-round').click();
		await a.flush();
		expect(a.last().description).toBe(true);
		document.body.innerHTML = '';
		const b = await mount(block('description: "5"'));
		ctl(b.live(), 'montage.chrome.add-round').click();
		await b.flush();
		expect(b.last().description).toBe('5');
		document.body.innerHTML = '';
		const c = await mount(block('title: 2024\ndescription: 5'));
		ctl(c.live(), 'montage.chrome.add-round').click();
		await c.flush();
		expect([c.last().title, c.last().description]).toEqual([2024, 5]);
	});
});

describe('a map or list where the description belongs', () => {
	test.each([
		['a map', 'description:\n  a: 1'],
		['a list', 'description:\n  - a\n  - b'],
		['an empty list', 'description: []'],
	])('%s: a plain error card names the key, there is no control, nothing is written', async (_name, head) => {
		const { live, flush, writes } = await mount(block(`title: T\n${head}`));
		const card = live().querySelector('.dse-error-card')!;
		expect(card).not.toBeNull();
		expect(card.textContent).toContain("Invalid data: 'description' must be text.");
		expect(card.textContent).not.toMatch(/is not a function|Cannot read properties|_a\./);
		expect(live().getAttribute('data-dse-error-stage')).toBe('render');
		expect(live().querySelector('[data-dse-control]')).toBeNull();
		await flush();
		expect(writes()).toEqual([]);
		expect(Notice.notices).toEqual([]);
	});

	test('a null or empty description is not an error and draws no brief', async () => {
		for (const head of ['description:', "description: ''"]) {
			document.body.innerHTML = '';
			const { live } = await mount(block(head));
			expect(live().querySelector('.dse-error-card')).toBeNull();
			expect(live().querySelector('.dse-mt__brief')).toBeNull();
		}
	});
});

describe('a block that is not a map of keys', () => {
	test.each([
		['text', 'hello'],
		['a quoted text', '"hello"'],
		['a number', '5'],
		['a boolean', 'true'],
		['a list', '- a\n- b'],
		['a flow list', '[1, 2]'],
	])('%s: a plain error card, there is no control, nothing is written', async (_name, source) => {
		const { live, flush, writes } = await mount(source);
		const card = live().querySelector('.dse-error-card')!;
		expect(card).not.toBeNull();
		expect(card.querySelector('.dse-error-card-title')!.textContent).toBe('Montage Test tracker: failed to render (render)');
		expect(card.textContent).toContain('Invalid data: the block must be a map of keys.');
		expect(card.textContent).not.toMatch(/is not a function|Cannot read properties|_a\./);
		expect(live().getAttribute('data-dse-error-stage')).toBe('render');
		expect(live().querySelector('[data-dse-control]')).toBeNull();
		expect(live().querySelector('.dse-mt')).toBeNull();
		await flush();
		expect(writes()).toEqual([]);
		expect(Notice.notices).toEqual([]);
	});

	test.each([
		['nothing', ''],
		['blank lines', '\n   \n\n'],
		['only comments', '# a note to self\n# and another'],
		['a bare null', 'null'],
	])('an empty block (%s) still draws a default montage with its controls, and Add a round writes `rounds: 3`', async (_name, source) => {
		const { live, flush, last } = await mount(source);
		expect(live().querySelector('.dse-error-card')).toBeNull();
		expect(live().querySelector('.dse-mt')).not.toBeNull();
		expect(text(live(), '.dse-head__primary--left')).toBe('Montage Test');
		expect(text(live(), '.dse-head__eyebrow--right')).toBe('Round 1 / 2');
		ctl(live(), 'montage.chrome.add-round').click();
		await flush();
		expect(last()).toEqual({ rounds: 3 });
	});
});

describe('correcting a logged action through the sheet keeps a typed tally it does not change', () => {
	const entryBlock = (tallies: string): string =>
		`title: T\nrounds: 3\nsuccess_limit: 9\nfailure_limit: 9\n${tallies}\ncurrent_round: 2\nparticipants:\n  - name: Kira\n    skills_used: [Nature]\nentries:\n  - hero: Kira\n    round: 1\n    result: success\n    skill: Nature`;
	const sheetOf = (): HTMLElement => ctl(document.body, 'montage.log.submit').closest('.modal-content') as HTMLElement;

	test('Save with a new note leaves successes: "1" and failures: "2" as typed', async () => {
		const { live, flush, last } = await mount(entryBlock('successes: "1"\nfailures: "2"'));
		ctl(live(), 'montage.cell', 0).click();
		const note = ctl(sheetOf(), 'montage.log.note') as HTMLTextAreaElement;
		note.value = 'Slipped.';
		note.dispatchEvent(new Event('input', { bubbles: true }));
		ctl(sheetOf(), 'montage.log.submit').click();
		await flush();
		expect(last()).toMatchObject({ successes: '1', failures: '2' });
		expect((last().entries as Array<Record<string, unknown>>)[0]).toMatchObject({ result: 'success', note: 'Slipped.' });
	});

	test('changing the result to a failure writes the two tallies it moves as numbers', async () => {
		const { live, flush, last } = await mount(entryBlock('successes: "1"\nfailures: "2"'));
		ctl(live(), 'montage.cell', 0).click();
		ctl(sheetOf(), 'montage.log.result.failure').click();
		ctl(sheetOf(), 'montage.log.submit').click();
		await flush();
		expect(last()).toMatchObject({ successes: 0, failures: 3 });
	});
});

describe('round values out of range (GH #246)', () => {
	const chip = (root: Element): string | undefined => text(root, '.dse-head__eyebrow--right');
	const roundsUsed = (root: Element): string | undefined => text(root, '.dse-mt__stat[data-kind="actions"]');
	const rounds = (head: string): string => block('title: T', head);

	test('Reopen on `rounds: 2` / `current_round: 99` gives a live round 3 of 3 and the note holds it', async () => {
		const { live, flush, last, lastText } = await mount(rounds('rounds: 2\ncurrent_round: 99'));
		expect(chip(live())).toBe('Complete');
		ctl(live(), 'montage.bar.reopen').click();
		await flush();
		expect(last()).toMatchObject({ rounds: 3, current_round: 3 });
		expect(chip(live())).toBe('Round 3 / 3');
		const redrawn = await mount(lastText());
		expect(chip(redrawn.live())).toBe('Round 3 / 3');
	});

	test('the rounds lowered in the note below the round in play: Reopen gives the new last round', async () => {
		const { live, flush, last } = await mount(rounds('rounds: 2\ncurrent_round: 4'));
		ctl(live(), 'montage.bar.reopen').click();
		await flush();
		expect(last()).toMatchObject({ rounds: 3, current_round: 3 });
		expect(chip(live())).toBe('Round 3 / 3');
	});

	test.each([
		['rounds: -1', '0rounds used'],
		['rounds: 2.5\ncurrent_round: 3', '2rounds used'],
	])('%j reads "%s"', async (head, expected) => {
		const { live, flush, writes } = await mount(rounds(head));
		expect(roundsUsed(live())).toBe(expected);
		await flush();
		expect(writes()).toEqual([]);
	});

	test('`rounds: 0` / `current_round: 0` is Complete, never "Round 0 / 0", and Reopen gives Round 1 / 1', async () => {
		const { live, flush, last } = await mount(rounds('rounds: 0\ncurrent_round: 0'));
		expect(chip(live())).toBe('Complete');
		expect(live().textContent).not.toContain('Round 0');
		ctl(live(), 'montage.bar.reopen').click();
		await flush();
		expect(last()).toMatchObject({ rounds: 1, current_round: 0 }); // the typed 0 still reads as round 1, so it stays typed
		expect(chip(live())).toBe('Round 1 / 1');
	});
});

describe('a limit that is not finite (GH #377)', () => {
	// An infinite limit used to draw slots without end. This stops the drawing, so a regression is a red test and never a hang.
	const SLOT_CAP = 2000;
	beforeEach(() => {
		const createSpan = HTMLElement.prototype.createSpan;
		let drawn = 0;
		jest.spyOn(HTMLElement.prototype, 'createSpan').mockImplementation(function (this: HTMLElement, ...args: Parameters<typeof createSpan>) {
			const info = args[0];
			if (typeof info === 'object' && info.cls === 'dse-mt__track-slot' && ++drawn > SLOT_CAP) throw new Error(`more than ${SLOT_CAP} track slots`);
			return createSpan.apply(this, args);
		});
	});

	const limits = (success: string, failure: string): string =>
		block('title: T', `rounds: 3\nsuccess_limit: ${success}\nfailure_limit: ${failure}\nsuccesses: 1\nfailures: 1\ncurrent_round: 1`);
	const row = (root: Element, kind: 'success' | 'failure') => {
		const el = root.querySelector(`.dse-mt__prog[data-kind="${kind}"]`)!;
		return { empty: text(el, '.dse-mt__track-empty'), slots: el.querySelectorAll('.dse-mt__track-slot').length, tail: text(el, '.dse-mt__prog-tail') };
	};
	const unlimited = (kind: 'success' | 'failure') => ({ empty: 'no limit set', slots: 0, tail: `no ${kind} limit set` });

	test.each([
		['.inf', '3'],
		['3', '.inf'],
		['.inf', '.inf'],
		['-.inf', '-.inf'],
		['.nan', '.nan'],
	])('success_limit: %s / failure_limit: %s draws, says no limit is set and is not Complete', async (success, failure) => {
		const { live } = await mount(limits(success, failure));
		expect(live().querySelector('.dse-error-card')).toBeNull();
		if (success === '3') expect(row(live(), 'success')).toMatchObject({ empty: undefined, slots: 3 });
		else expect(row(live(), 'success')).toEqual(unlimited('success'));
		if (failure === '3') expect(row(live(), 'failure')).toMatchObject({ empty: undefined, slots: 3 });
		else expect(row(live(), 'failure')).toEqual(unlimited('failure'));
		expect(text(live(), '.dse-head__eyebrow--right')).toBe('Round 1 / 3');
		expect(live().querySelector('.dse-mt__actionrow')!.getAttribute('data-complete')).toBe('off');
	});

	test('a write that does not touch the limits keeps `.inf` as typed, and the redrawn card still says no limit', async () => {
		const { live, flush, lastText } = await mount(limits('.inf', '.inf'));
		ctl(live(), 'montage.chrome.add-round').click();
		await flush();
		expect(lastText()).toMatch(/^success_limit: \.inf$/m);
		expect(lastText()).toMatch(/^failure_limit: \.inf$/m);
		const redrawn = await mount(lastText());
		expect(row(redrawn.live(), 'success')).toEqual(unlimited('success'));
	});

	test('Set limits saved untouched writes plain numbers for both', async () => {
		const { live, flush, last } = await mount(limits('.inf', '.nan'));
		ctl(live(), 'montage.chrome.set-limits').click();
		expect((ctl(document.body, 'montage.limits.success') as HTMLInputElement).value).toBe('0');
		ctl(document.body, 'montage.limits.save').click();
		await flush();
		expect(last()).toMatchObject({ success_limit: 0, failure_limit: 0 });
	});

	test('a tally typed .inf becomes 1 on the first success', async () => {
		const { live, flush, last } = await mount(block('title: T', 'rounds: 3\nsuccess_limit: 3\nfailure_limit: 2\nsuccesses: .inf\ncurrent_round: 1'));
		expect(live().querySelectorAll('.dse-mt__track-slot[data-filled="on"]')).toHaveLength(0);
		ctl(live(), 'montage.quick.success', 0).click();
		await flush();
		expect(last().successes).toBe(1);
		expect(live().querySelectorAll('.dse-mt__track-slot[data-filled="on"]')).toHaveLength(1);
	});
});
