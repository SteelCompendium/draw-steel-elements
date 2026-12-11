// SC-691 — the "Set limits…" window's Difficulty chips: three chips (Easy, Moderate, Hard) that show the two limits each would set for the
// heroes on the board now, a press that only fills the two fields, a pressed state (aria-pressed and a check) that follows what the fields
// hold, and Save writing what the fields hold. No chip writes anything by itself.
import fs from 'fs';
import path from 'path';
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
import type { RollService } from '../../../src/framework/roll/service';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { App, Plugin } from '../../mocks/obsidian';
import { montageElement } from '../../../src/elements/montage/definition';
import montageMidYaml from '../../../src/elements/montage/fixture-mid.yaml';

function makeDeps(): ElementPipelineDeps {
	const app = new App();
	const plugin = new Plugin(app);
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
		roll: { resolve: () => ({ total: 0, tier: 1 }) } as unknown as RollService,
	};
}

async function mount(source: string) {
	let view: any;
	const containerEl = document.body.appendChild(document.createElement('div'));
	const replaceSource = jest.fn(async (_body: string) => true);
	const host = {
		mode: 'reading' as RenderMode,
		sourcePath: 'Note.md',
		containerEl,
		canPersist: true,
		addChild: (child: unknown) => ((view = child), child),
		getBlockInfo: () => ({ language: 'ds-montage', lineStart: 0, lineEnd: 12 }),
		replaceSource,
		blockKey: () => 'Note.md::ds-montage::0',
	} as unknown as BlockHost;
	await new ElementPipeline(makeDeps()).run(montageElement, source, host);
	return { replaceSource, view, root: containerEl.firstElementChild as HTMLElement };
}

const windowEl = (): HTMLElement => document.querySelector('.modal-container') as HTMLElement;
const chip = (d: string): HTMLButtonElement => windowEl().querySelector(`[data-dse-control="montage.limits.difficulty.${d}"]`) as HTMLButtonElement;
const pressed = (): string[] => ['easy', 'moderate', 'hard'].filter((d) => chip(d).getAttribute('aria-pressed') === 'true');
const field = (label: string): HTMLInputElement => windowEl().querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
const type = (label: string, value: string): void => {
	field(label).value = value;
	field(label).dispatchEvent(new Event('input'));
};
const hint = (): string => windowEl().querySelector('.dse-mt__sheet-hint')?.textContent ?? '';
const heroes = (n: number): string => ['rounds: 3', 'success_limit: 6', 'failure_limit: 3', 'participants:', ...Array.from({ length: n }, (_, i) => `  - name: Hero${i + 1}`)].join('\n');

describe('SC-691: the "Set limits…" Difficulty chips', () => {
	afterEach(() => {
		jest.useRealTimers();
		document.body.innerHTML = '';
	});
	const open = async (source = montageMidYaml) => {
		const m = await mount(source);
		(m.root.querySelector('[data-dse-chrome-item="montage-set-limits"]') as HTMLButtonElement).click();
		return m;
	};

	test('three chips above the two fields, named Easy, Moderate (not Medium) and Hard, each showing the limits for the heroes on the board', async () => {
		await open(heroes(4));
		const row = chip('easy').closest('.dse-mt__sheet-field') as HTMLElement;
		expect(row.querySelector('.dse-mt__sheet-label')?.textContent).toBe('Difficulty');
		expect(row.compareDocumentPosition(field('Success limit')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		expect(['easy', 'moderate', 'hard'].map((d) => chip(d).textContent)).toEqual(['Easy4 / 4', 'Moderate5 / 3', 'Hard6 / 2']);
		expect(chip('easy').getAttribute('aria-label')).toBe('Easy: success limit 4, failure limit 4');
		expect(chip('moderate').getAttribute('aria-label')).toBe('Moderate: success limit 5, failure limit 3');
		expect(chip('hard').getAttribute('aria-label')).toBe('Hard: success limit 6, failure limit 2');
		expect(hint()).toBe('For the 4 heroes on the board.');
	});

	test('the hint is singular for one hero and says the numbers are the book\'s five-hero ones when the board has none', async () => {
		await open(heroes(1));
		expect(hint()).toBe('For the 1 hero on the board.');
		expect(chip('hard').textContent).toBe('Hard3 / 2');
		document.body.innerHTML = '';
		await open('rounds: 2');
		expect(hint()).toBe("No heroes on the board yet, so these are the book's numbers for five heroes.");
		expect(['easy', 'moderate', 'hard'].map((d) => chip(d).textContent)).toEqual(['Easy5 / 5', 'Moderate6 / 4', 'Hard7 / 3']);
	});

	test('pressing a chip fills both fields and marks only that chip, with a check as well as aria-pressed; nothing is saved', async () => {
		const { replaceSource } = await open(); // five heroes, limits 6 / 3: no chip matches
		expect(pressed()).toEqual([]);
		chip('hard').click();
		expect([field('Success limit').value, field('Failure limit').value]).toEqual(['7', '3']);
		expect(pressed()).toEqual(['hard']);
		expect(chip('hard').hasAttribute('data-pressed')).toBe(true);
		expect(chip('hard').querySelector('.dse-mt__sheet-chipglyph')).not.toBeNull();
		chip('easy').click();
		expect([field('Success limit').value, field('Failure limit').value]).toEqual(['5', '5']);
		expect(pressed()).toEqual(['easy']);
		expect(replaceSource).not.toHaveBeenCalled();
	});

	test('a chip reads as pressed when the sheet opens on its numbers, and follows typing: a match presses it, a miss leaves none', async () => {
		await open(['rounds: 3', 'success_limit: 6', 'failure_limit: 4', 'participants:', '  - name: A', '  - name: B', '  - name: C', '  - name: D', '  - name: E'].join('\n'));
		expect(pressed()).toEqual(['moderate']);
		type('Failure limit', '3');
		expect(pressed()).toEqual([]);
		type('Success limit', '7');
		expect(pressed()).toEqual(['hard']);
		type('Failure limit', '');
		expect(pressed()).toEqual([]);
	});

	test('with one hero Easy and Moderate are both 2 / 2, so both read as pressed', async () => {
		await open(['rounds: 3', 'success_limit: 2', 'failure_limit: 2', 'participants:', '  - name: Kira'].join('\n'));
		expect(pressed()).toEqual(['easy', 'moderate']);
	});

	test('Save writes what the fields hold: a pressed chip\'s numbers, or the numbers typed after it', async () => {
		jest.useFakeTimers();
		const { replaceSource } = await open();
		chip('hard').click();
		type('Failure limit', '2');
		(windowEl().querySelector('[data-dse-control="montage.limits.save"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(replaceSource).toHaveBeenCalledTimes(1);
		const written = replaceSource.mock.calls[0][0] as string;
		expect(written).toContain('success_limit: 7');
		expect(written).toContain('failure_limit: 2');
	});

	test('Cancel after a press writes nothing', async () => {
		jest.useFakeTimers();
		const { replaceSource } = await open();
		chip('moderate').click();
		(windowEl().querySelector('[data-dse-control="montage.limits.cancel"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(replaceSource).not.toHaveBeenCalled();
	});

	test('the hero count is asked again on every press: a hero added from outside while the window is open redraws the chips, their names and the line, and the press fills the numbers now shown', async () => {
		const { view } = await open(heroes(3)); // Easy 3 / 3, Moderate 4 / 2, Hard 5 / 2
		expect(chip('moderate').textContent).toBe('Moderate4 / 2');
		view.model.participants.push({ name: 'Newcomer' }); // an outside edit, now 4 heroes: Easy 4 / 4, Moderate 5 / 3, Hard 6 / 2
		chip('moderate').click();
		expect(['easy', 'moderate', 'hard'].map((d) => chip(d).textContent)).toEqual(['Easy4 / 4', 'Moderate5 / 3', 'Hard6 / 2']);
		expect(chip('moderate').getAttribute('aria-label')).toBe('Moderate: success limit 5, failure limit 3');
		expect(hint()).toBe('For the 4 heroes on the board.');
		expect([field('Success limit').value, field('Failure limit').value]).toEqual(['5', '3']);
		expect(pressed()).toEqual(['moderate']);
	});

	test('a hero taken off from outside, down to none, redraws to the five-hero numbers and the line says so; with no change in the count a press leaves the chips alone', async () => {
		const { view } = await open(heroes(2));
		chip('easy').click();
		expect(hint()).toBe('For the 2 heroes on the board.');
		expect([field('Success limit').value, field('Failure limit').value]).toEqual(['2', '2']);
		view.model.participants.length = 0;
		chip('hard').click();
		expect(hint()).toBe("No heroes on the board yet, so these are the book's numbers for five heroes.");
		expect([field('Success limit').value, field('Failure limit').value]).toEqual(['7', '3']);
		expect(chip('hard').getAttribute('aria-label')).toBe('Hard: success limit 7, failure limit 3');
	});

	test('the three rows carry the shared-label-column modifier (so they line up) and the Log an action rows do not', async () => {
		await open();
		const rows = Array.from(windowEl().querySelectorAll('.dse-mt__sheet-field'));
		expect(rows).toHaveLength(3);
		expect(rows.every((r) => r.classList.contains('dse-mt__sheet-field--limits'))).toBe(true);
		// Source-text contract (jsdom has no layout): one label column wide enough for "Success limit" on one line, scoped by the modifier.
		const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
		expect(sheet).toMatch(/\.dse-mt__sheet-field--limits > \.dse-mt__sheet-label \{[^}]*flex:\s*0 0 9\.4em;[^}]*white-space:\s*nowrap;/);
		expect(sheet).not.toMatch(/\.dse-mt__sheet-field \{[^}]*9\.4em/);
	});

	test('the window opens with focus in the Success limit field, not on a button', async () => {
		await open();
		expect(document.activeElement).toBe(field('Success limit'));
		expect(['easy', 'moderate', 'hard'].some((d) => document.activeElement === chip(d))).toBe(false);
	});

	test('the check follows what Save would write: 2.5 reads as 2, a negative as 0, an empty field and a number no button has show none (decimal, negative, empty, 1e3)', async () => {
		jest.useFakeTimers();
		const { replaceSource } = await open(heroes(2)); // Easy 2 / 2, Moderate 3 / 2, Hard 4 / 2
		type('Success limit', '2.5');
		type('Failure limit', '2');
		expect(pressed()).toEqual(['easy']); // Save writes 2 / 2
		type('Success limit', '3.9');
		expect(pressed()).toEqual(['moderate']); // 3
		type('Success limit', '-3');
		expect(pressed()).toEqual([]); // Save writes 0
		type('Success limit', '');
		expect(pressed()).toEqual([]);
		type('Success limit', '1e3');
		expect(pressed()).toEqual([]); // 1000
		type('Success limit', '2.5');
		(windowEl().querySelector('[data-dse-control="montage.limits.save"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const written = replaceSource.mock.calls[0][0] as string;
		expect(written).toContain('success_limit: 2');
		expect(written).toContain('failure_limit: 2');
	});

	test('the hero count is the board\'s rows: a roster item with no name is not a hero, so the buttons and the line count two', async () => {
		const source = ['rounds: 3', 'success_limit: 6', 'failure_limit: 3', 'participants:', '  - name: Kira', '  - player: Sam', '  - name: Bram'].join('\n');
		const { root } = await open(source);
		expect(root.querySelectorAll('.dse-mt__board-who')).toHaveLength(2);
		expect(['easy', 'moderate', 'hard'].map((d) => chip(d).textContent)).toEqual(['Easy2 / 2', 'Moderate3 / 2', 'Hard4 / 2']);
		expect(hint()).toBe('For the 2 heroes on the board.');
	});

	test('the Difficulty group is described by the line under it (a unique id per window)', async () => {
		await open();
		const group = windowEl().querySelector('.dse-mt__sheet-difficulty') as HTMLElement;
		const id = group.getAttribute('aria-describedby')!;
		expect(id).toMatch(/^dse-mt-limits-hint-\d+$/);
		expect(windowEl().querySelector(`#${id}`)?.textContent).toBe('For the 5 heroes on the board.');
		document.body.innerHTML = '';
		await open();
		const next = (windowEl().querySelector('.dse-mt__sheet-difficulty') as HTMLElement).getAttribute('aria-describedby');
		expect(next).not.toBe(id);
	});
});
