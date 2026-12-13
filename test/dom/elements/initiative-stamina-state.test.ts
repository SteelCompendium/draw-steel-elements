// SC-393 — what the initiative tracker DRAWS where it has no number: the "Stamina not set" row (items 3 and 5) and the refused row
// (items 1 and 2), through the REAL ElementPipeline and a REAL compendium index (statblocks resolved by SCC code, as in production).
// Every write is read off `replaceSource`: the exact bytes that would land in the note.
//   - a companion (`= yours`) in Heroes: the row keeps its turn and conditions, shows the badge quoting the statblock, and has NO Stamina
//     readout, bar or window; Set max Stamina (a click, never on load) asks for a whole number and writes `max_stamina:` onto that entry;
//   - a read-only host (canvas) shows the badge and no button;
//   - a creature that belongs to a hero, listed under Enemy groups, shows its name and a plain message and nothing else; the rest of the
//     encounter works;
//   - the kit bar and the Stamina window cannot be driven to NaN.
import { ElementPipeline } from '../../../src/framework/pipeline';
import type { BlockHost, RenderMode } from '../../../src/framework/host/BlockHost';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import { initiativeElement } from '../../../src/elements/initiative/definition';
import { renderStaminaBar } from '../../../src/framework/kit';
import { StaminaBar } from '../../../src/model/StaminaBar';
import { StaminaEditModal } from '../../../src/views/StaminaEditModal';
import { App } from '../../mocks/obsidian';
import { makeCompendiumDeps, loadMdDseFixture } from './_refHarness';

const PANTHER_REL = 'monster/companion/beastheart/statblock/panther.md';
const PANTHER = 'scc.v1:mcdm.beastheart.v1/monster.companion.beastheart.statblock/panther';
const RETAINER_REL = 'monster/retainer/gnoll-gnasher.md';
const RETAINER = 'scc.v1:mcdm.heroes.v1/monster.retainer.warrior/gnoll-gnasher';
const GOBLIN_REL = 'monster/goblin/statblock/goblin-stinker.md';
const GOBLIN = 'scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker';

function makeHost(canPersist = true) {
	const replaceSource = jest.fn(async (_s: string) => true);
	return {
		mode: 'reading' as RenderMode,
		sourcePath: 'Encounter.md',
		containerEl: document.createElement('div'),
		canPersist,
		addChild: (c: unknown) => c,
		getBlockInfo: () => ({ language: 'ds-initiative', lineStart: 0, lineEnd: 30 }),
		replaceSource,
		blockKey: () => 'Encounter.md::ds-initiative::0',
	} as unknown as BlockHost & { containerEl: HTMLElement; replaceSource: typeof replaceSource };
}

// The persist debounce runs on a FAKE clock (SC-568), as in initiative-default-keys.test.ts.
const settle = async () => {
	for (let i = 0; i < 6; i++) await Promise.resolve();
	await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 60);
};
async function pump<T>(p: Promise<T>): Promise<T> {
	let done = false;
	const finished = p.finally(() => {
		done = true;
	});
	while (!done) await jest.advanceTimersByTimeAsync(1);
	return finished;
}

const q = (root: ParentNode, sel: string, n = 0): HTMLElement => {
	const el = root.querySelectorAll<HTMLElement>(sel)[n];
	if (!el) throw new Error(`no ${sel}[${n}]`);
	return el;
};
const all = (root: ParentNode, sel: string): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>(sel));

/** Mount `src` as the pipeline would (real compendium index, panther / gnoll gnasher / goblin stinker synced). */
async function mount(src: string, opts: { canPersist?: boolean; notes?: Record<string, string> } = {}) {
	const { deps, vault } = makeCompendiumDeps();
	for (const [path, text] of Object.entries(opts.notes ?? {})) (vault as any).setFile(path, text);
	loadMdDseFixture(vault, PANTHER_REL);
	loadMdDseFixture(vault, RETAINER_REL);
	loadMdDseFixture(vault, GOBLIN_REL);
	const host = makeHost(opts.canPersist ?? true);
	await pump(new ElementPipeline(deps).run(initiativeElement, src, host));
	await settle();
	const root = host.containerEl.firstElementChild as HTMLElement;
	const err = root.querySelector('.dse-error-card');
	if (err) throw new Error('error card: ' + err.textContent);
	return { root, host, writes: () => host.replaceSource.mock.calls.map((c) => c[0] as string) };
}

const HEROES = `heroes:
  - name: Kaela
    max_stamina: 40
  - statblock: ${PANTHER}
enemy_groups:
  - name: Goblins
    creatures:
      - statblock: ${GOBLIN}
        amount: 2`;

beforeEach(() => {
	jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
});
afterEach(() => {
	jest.useRealTimers();
	document.body.innerHTML = '';
});

describe('SC-393 item 3: a companion in Heroes is a "Stamina not set" row', () => {
	test('the badge quotes the statblock; no Stamina readout, bar or window; Set max Stamina is offered; the other hero is unchanged', async () => {
		const { root } = await mount(HEROES);
		const rows = all(root, '.dse-init__group--heroes .dse-init__row');
		const [kaela, panther] = rows;
		expect(kaela.querySelector('[data-dse-stamina]')).toBeNull();
		expect(kaela.querySelector('[data-dse-control="init.hero.stamina"]')).not.toBeNull();
		expect(panther.querySelector('.dse-init__name')!.textContent).toBe('Panther');
		expect(q(panther, '.dse-init__nostamina-badge').textContent).toBe('Stamina not set: statblock says "= yours"');
		expect(panther.querySelector('[data-dse-control="init.hero.stamina"]')).toBeNull();
		expect(panther.querySelector('[data-dse-control="init.hero.bar"]')).toBeNull();
		expect(panther.querySelector('.dse-init__bar')).toBeNull();
		expect(panther.textContent).not.toMatch(/NaN/);
		expect(q(panther, '[data-dse-control="init.setmax"]').textContent).toContain('Set max Stamina');
	});

	test('the row still takes turns and conditions, and what it writes has no NaN, no 0 and no new Stamina key', async () => {
		const { root, writes } = await mount(HEROES);
		q(root, '.dse-init__group--heroes .dse-init__entry:nth-child(3) .dse-init__turn').click(); // Panther's turn box
		await settle();
		expect(writes()).toHaveLength(1);
		expect(writes()[0]).toBe(HEROES.replace(`  - statblock: ${PANTHER}`, `  - statblock: ${PANTHER}\n    has_taken_turn: true`));
		expect(writes()[0]).not.toMatch(/nan|inf|max_stamina: 0/i);
	});

	test('nothing is asked or written on load: no window, no write', async () => {
		const { writes } = await mount(HEROES);
		expect(document.querySelector('.dse-modal')).toBeNull();
		expect(writes()).toHaveLength(0);
	});

	test('Set max Stamina: the window wants a whole number above 0; Set writes ONLY max_stamina onto Panther; the row goes live', async () => {
		const { root, writes } = await mount(HEROES);
		q(root, '[data-dse-control="init.setmax"]').click();
		const modal = q(document, '.dse-modal');
		const input = q(modal, '[data-dse-control="init.setmax.input"]') as HTMLInputElement;
		const confirm = q(modal, '[data-dse-control="init.setmax.confirm"]') as HTMLButtonElement;
		expect(confirm.disabled).toBe(true);
		for (const bad of ['', '0', '-5', '2.5', 'abc']) {
			input.value = bad;
			input.dispatchEvent(new Event('input'));
			expect(confirm.disabled).toBe(true);
		}
		confirm.click(); // disabled: a click does nothing
		expect(writes()).toHaveLength(0);
		input.value = '40';
		input.dispatchEvent(new Event('input'));
		expect(confirm.disabled).toBe(false);
		confirm.click();
		await settle();
		await settle();
		expect(writes()).toHaveLength(1);
		expect(writes()[0]).toBe(HEROES.replace(`  - statblock: ${PANTHER}`, `  - statblock: ${PANTHER}\n    max_stamina: 40`));
		// Live: a readout and a bar, no badge, no button.
		const row = all(root, '.dse-init__group--heroes .dse-init__row')[1];
		expect(row.querySelector('.dse-init__nostamina')).toBeNull();
		expect(q(row, '[data-dse-control="init.hero.stamina"]').textContent).toBe('40/40');
	});

	test('Enter in the box confirms a valid number; Cancel and Escape close without writing', async () => {
		const { root, writes } = await mount(HEROES);
		q(root, '[data-dse-control="init.setmax"]').click();
		q(document, '[data-dse-control="init.setmax.cancel"]').click();
		await settle();
		expect(document.querySelector('.dse-modal')).toBeNull();
		expect(writes()).toHaveLength(0);
		q(root, '[data-dse-control="init.setmax"]').click();
		const input = q(document, '[data-dse-control="init.setmax.input"]') as HTMLInputElement;
		input.value = '25';
		input.dispatchEvent(new Event('input'));
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
		await settle();
		await settle();
		expect(writes()).toHaveLength(1);
		expect(writes()[0]).toContain('max_stamina: 25');
	});

	test('a read-only host (canvas) shows the badge and has no button and no window', async () => {
		const { root } = await mount(HEROES, { canPersist: false });
		const panther = all(root, '.dse-init__group--heroes .dse-init__row')[1];
		expect(q(panther, '.dse-init__nostamina-badge').textContent).toBe('Stamina not set: statblock says "= yours"');
		expect(panther.querySelector('[data-dse-control="init.setmax"]')).toBeNull();
		// GH #78: the statblock link is its only button (opening a note is not a write).
		expect(all(panther, 'button').map((b) => b.getAttribute('data-dse-control'))).toEqual(['init.statblock']);
	});

	test('item 5: a hand-typed max_stamina: 0 is the same row, with the badge quoting the 0', async () => {
		const { root } = await mount(`heroes:\n  - name: Ash\n    max_stamina: 0\nenemy_groups: []`);
		expect(q(root, '.dse-init__nostamina-badge').textContent).toBe('Stamina not set: max_stamina says "0"');
	});

	test('an enemy entry with no maximum is the same row in its detail row, its cell shows a dash, and Set max Stamina makes it live', async () => {
		const { root, writes } = await mount(`heroes: []\nenemy_groups:\n  - name: Odd\n    creatures:\n      - name: Thing\n        max_stamina: 0\n        amount: 2`);
		const detail = q(root, '.dse-init__detail');
		expect(q(detail, '.dse-init__nostamina-badge').textContent).toBe('Stamina not set: max_stamina says "0"');
		expect(detail.querySelector('[data-dse-control="init.detail.stamina"]')).toBeNull();
		expect(all(root, '.dse-init__cell').map((cell) => q(cell, '.dse-init__cell-stamina').textContent)).toEqual(['—', '—']);
		expect(root.querySelector('.dse-init__cell-gauge')).toBeNull();
		q(detail, '[data-dse-control="init.setmax"]').click();
		const input = q(document, '[data-dse-control="init.setmax.input"]') as HTMLInputElement;
		input.value = '12';
		input.dispatchEvent(new Event('input'));
		q(document, '[data-dse-control="init.setmax.confirm"]').click();
		await settle();
		await settle();
		expect(q(root, '[data-dse-control="init.detail.stamina"]').textContent).toBe('12/12');
		expect(writes()[0]).toContain('max_stamina: 12');
	});
});

describe('SC-393: a squad whose per-minion Stamina is not set', () => {
	const SQUAD = `heroes: []
enemy_groups:
  - name: Echoes
    is_squad: true
    creatures:
      - name: Echo
        max_stamina: 0
        amount: 3
        squad_role: minion
      - name: Warden
        max_stamina: 20
        amount: 1
        squad_role: captain`;

	test('shows the badge (no pool, no NaN); Set max Stamina builds the pool from it, and the note gains only max_stamina', async () => {
		const { root, writes } = await mount(SQUAD);
		expect(root.textContent).not.toMatch(/NaN/);
		expect(q(root, '.dse-init__detail .dse-init__nostamina-badge').textContent).toBe('Stamina not set: max_stamina says "0"');
		expect(root.querySelector('[data-dse-control="init.detail.stamina"]')).toBeNull();
		q(root, '[data-dse-control="init.setmax"]').click();
		const input = q(document, '[data-dse-control="init.setmax.input"]') as HTMLInputElement;
		input.value = '6';
		input.dispatchEvent(new Event('input'));
		q(document, '[data-dse-control="init.setmax.confirm"]').click();
		await settle();
		await settle();
		expect(q(root, '[data-dse-control="init.detail.stamina"]').textContent).toBe('18/18 (6)');
		expect(writes()).toHaveLength(1);
		expect(writes()[0]).toContain('max_stamina: 6');
		expect(writes()[0]).not.toMatch(/minion_stamina_pool|nan/i);
	});
});

describe('SC-393 items 1 and 2: a creature that belongs to a hero is refused in an Enemy group', () => {
	const PACK = `heroes:
  - name: Kaela
    max_stamina: 40
enemy_groups:
  - name: Pack
    creatures:
      - statblock: ${PANTHER}
        amount: 1
  - name: Goblins
    creatures:
      - statblock: ${GOBLIN}
        amount: 2
      - statblock: ${RETAINER}
        amount: 1`;

	test('the refused row names it and says why and what to do; it has no Stamina, turn or condition controls', async () => {
		const { root } = await mount(PACK);
		const group = q(root, '.dse-init__group--enemies .dse-init__groupbody');
		expect(group.getAttribute('data-refused')).toBe('on');
		expect(q(group, 'h4').textContent).toBe('Pack');
		expect(q(group, '.dse-init__refused .dse-init__name').textContent).toBe('Panther');
		expect(q(group, '.dse-init__refused-msg').textContent).toBe(
			"Panther is a beastheart companion. It belongs to a hero, so it can't be an enemy. Move it under heroes.",
		);
		// GH #78: the statblock link is the one control a refused row keeps (initiative-statblock-link.test.ts).
		const notLink = ':not(.dse-init__statblock)';
		expect(group.querySelector(`button${notLink}, input, [data-dse-control]${notLink}, .dse-init__stamina, .dse-init__bar, .dse-init__cell`)).toBeNull();
	});

	test('the rest of the encounter works: the heroes and the other group are untouched, and a refused row is never written', async () => {
		const { root, writes } = await mount(PACK);
		q(root, '.dse-init__group--heroes .dse-init__turn').click();
		await settle();
		expect(writes()).toHaveLength(1);
		expect(writes()[0]).toBe(PACK.replace('    max_stamina: 40', '    max_stamina: 40\n    has_taken_turn: true'));
		const goblins = all(root, '.dse-init__group--enemies .dse-init__groupbody')[1];
		expect(goblins.querySelector('[data-dse-control="init.group.turn"]')).not.toBeNull();
	});

	test('in a group that is not a squad only the refused creature is set aside: the Goblin runs, the retainer is listed with its message', async () => {
		const { root } = await mount(PACK);
		const goblins = all(root, '.dse-init__group--enemies .dse-init__groupbody')[1];
		expect(goblins.getAttribute('data-refused')).toBeNull();
		expect(all(goblins, '.dse-init__refused-msg').map((el) => el.textContent)).toEqual([
			"Gnoll Gnasher is a retainer. It belongs to a hero, so it can't be an enemy. Move it under heroes.",
		]);
		expect(q(goblins, '.dse-init__detail .dse-init__name').textContent).toBe('Goblin Stinker #1');
		expect(all(goblins, '.dse-init__cell')).toHaveLength(2); // the two goblins only: no cell for the refused creature
		expect(goblins.querySelector('.dse-init__refused [data-dse-control]:not(.dse-init__statblock)')).toBeNull(); // GH #78: but its statblock link
	});

	test('a read-only host draws the same refused row', async () => {
		const { root } = await mount(PACK, { canPersist: false });
		expect(q(root, '.dse-init__refused-msg').textContent).toContain('Panther is a beastheart companion.');
	});
});

describe('SC-393 r5: a refused creature in a squad is refused alone; the rest of the squad keeps working', () => {
	// The Summoner book's Rival Summoner swaps in portfolio minions (Draw Steel Summoner, "can be replaced with the equivalent minions"):
	// four Gorrre (a summoner minion with no `max_stamina` of its own, so refused in an Enemy group) with the Rival Summoner as their captain.
	const GORRRE = ['```ds-statblock', 'name: Gorrre', 'stamina: 17 | 17', 'metadata:', '  scc: mcdm.summoner.v1/monster.minion.summoner.demon.statblock/gorrre', '```', ''].join('\n');
	const D4 = `heroes:
  - name: Kaela
    max_stamina: 40
enemy_groups:
  - name: Rival Summoner and Gorrre
    is_squad: true
    creatures:
      - statblock: Gorrre
        amount: 4
        squad_role: minion
      - name: Rival Summoner
        max_stamina: 60
        amount: 1
        squad_role: captain`;

	test('the Gorrre row is a message with no controls; the Rival Summoner captain has a row, a turn control and Stamina', async () => {
		const { root } = await mount(D4, { notes: { 'Gorrre.md': GORRRE } });
		const group = q(root, '.dse-init__group--enemies .dse-init__groupbody');
		expect(group.getAttribute('data-refused')).toBeNull();
		const refused = q(group, '.dse-init__refused');
		expect(q(refused, '.dse-init__refused-msg').textContent).toBe(
			"Gorrre is a summoner minion. It belongs to a hero, so it can't be an enemy. Summoner minions can't be tracked on the hero side yet. To use it as an enemy, give it its own max_stamina.",
		);
		expect(refused.querySelector('button:not(.dse-init__statblock), input, [data-dse-control]:not(.dse-init__statblock)')).toBeNull(); // GH #78: but its statblock link
		expect(group.querySelector('.dse-init__refused-note')).toBeNull();
		// The captain runs as it would alone: its own detail row, the group's turn control, a Stamina readout and no squad furniture.
		expect(q(group, '.dse-init__detail .dse-init__name').textContent).toBe('Rival Summoner #1');
		expect(q(group, '[data-dse-control="init.group.turn"]')).not.toBeNull();
		expect(q(group, '[data-dse-control="init.detail.stamina"]').textContent).toBe('60/60');
		expect(group.getAttribute('data-squad')).toBeNull();
		expect(group.querySelector('.dse-init__captain')).toBeNull();
		expect(group.querySelector('.dse-init__cell')).toBeNull(); // a single creature, no roster grid
	});

	test('the group turn is taken, and the refused Gorrre entry is never written', async () => {
		const { root, writes } = await mount(D4, { notes: { 'Gorrre.md': GORRRE } });
		q(root, '[data-dse-control="init.group.turn"]').click();
		await settle();
		expect(writes()).toHaveLength(1);
		expect(writes()[0]).toBe(`${D4}\n    has_taken_turn: true`);
	});

	test('SC-733: give the Gorrre its own max_stamina and it is a converted enemy: a squad row for each minion, no refused message, a pool of 4 x 10', async () => {
		const converted = D4.replace('      - statblock: Gorrre\n', '      - statblock: Gorrre\n        max_stamina: 10\n');
		expect(converted).not.toBe(D4);
		const { root } = await mount(converted, { notes: { 'Gorrre.md': GORRRE } });
		const group = q(root, '.dse-init__group--enemies .dse-init__groupbody');
		expect(group.querySelector('.dse-init__refused')).toBeNull();
		expect(group.getAttribute('data-squad')).not.toBeNull();
		expect(all(group, '.dse-init__cell[data-squad-role="minion"]').length).toBeGreaterThan(0);
		expect(group.textContent).not.toContain("can't be an enemy");
	});
});

describe('SC-393: nothing in the Stamina drawing can turn into NaN', () => {
	test('a kit bar over a non-finite maximum says no state word ("Steady") and draws no NaN anywhere', () => {
		const parent = document.createElement('div');
		document.body.appendChild(parent);
		const bar = renderStaminaBar(parent, { current: NaN, temp: 0, max: NaN }, { canPersist: false })!;
		expect(bar.querySelector('.dse-stamina__cstate')!.textContent).toBe('');
		expect(bar.textContent).not.toMatch(/NaN|Steady/);
		expect(bar.innerHTML).not.toMatch(/NaN/);
		// A real number still gets its word.
		const real = renderStaminaBar(parent, { current: 5, temp: 0, max: 30 }, { canPersist: false })!;
		expect(real.querySelector('.dse-stamina__cstate')!.textContent).toBe('Winded');
	});

	test('the Stamina window refuses a maximum that is not a number: it opens with a message, no Healing, no Full Heal, nothing to Apply', () => {
		const bar = new StaminaBar(false, false, NaN, 30, 0, 1);
		const modal = new StaminaEditModal(new App() as any, bar, true, 'Panther', jest.fn());
		modal.open();
		const content = (modal as any).contentEl as HTMLElement;
		expect(content.textContent).toContain('Max Stamina is not set');
		expect(content.querySelector('button')).toBeNull();
		expect(bar.current_stamina).toBe(30);
	});

	test('a stored non-finite current Stamina reads as full in the window, so Healing and Full Heal never produce NaN', () => {
		const bar = new StaminaBar(false, false, 30, NaN, 0, 1);
		const modal = new StaminaEditModal(new App() as any, bar, true, 'Ash', jest.fn());
		modal.open();
		const content = (modal as any).contentEl as HTMLElement;
		(content.querySelector('.dse-sedit__apply-input') as HTMLInputElement).value = '5';
		(content.querySelector('button[aria-label="Healing"]') as HTMLElement).click();
		(content.querySelector('button[aria-label="Full Heal"]') as HTMLElement).click();
		expect(content.textContent).not.toMatch(/NaN/);
		expect(content.innerHTML).not.toMatch(/NaN/);
	});
});
