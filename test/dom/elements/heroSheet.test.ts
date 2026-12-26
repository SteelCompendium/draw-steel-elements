// D7 Task 9 (spec §3.2/§3.3, OD-5/6/8, recon delta 1/5/7) — HeroSheetView through the
// REAL ElementPipeline: every region mounts, the stamina/conditions cross-refresh, the
// existing setCharacteristicProvider roll bridge (feature/view.ts) drives an ability
// card's roll (the sheet only supplies context and reacts — OD-6 — it never mutates
// state.surges: surges are spent only by explicit player choice via the SurgePanel's
// own stepper, spec §1.4), [respite] resets play state, "Edit definition" reuses D9's
// openFormEditor with the play surface hidden from the form, and read-only mounts
// real-disable every write affordance (F1 §4.4).
import { ElementPipeline } from '../../../src/framework/pipeline';
import type { ElementPipelineDeps } from '../../../src/framework/pipeline';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import type { BlockHost, RenderMode } from '../../../src/framework/host/BlockHost';
import { heroElement } from '../../../src/elements/hero/definition';
import { registerFrameworkElementDefinitions } from 'main';
import { createElementRegistry } from '../../../src/framework/registry';
import { makeCompendiumDeps, loadMdDseFixture } from './_refHarness';
import { stubService } from './rollTestHelpers';
import { flushAsync } from '../../mocks/obsidian';
// jest.mock hoists above these imports; the mocked binding is used by every test below
// that cares about the "Edit definition" wiring (OD-5's D9 reuse, recon delta 5).
import { openFormEditor } from '../../../src/authoring/FormModal';

jest.mock('../../../src/authoring/FormModal', () => ({ openFormEditor: jest.fn() }));

const HERO_SOURCE = `name: Torin Stonefist
level: 3
ancestry: scc.v1:mcdm.heroes.v1/ancestry/dwarf
class: scc.v1:mcdm.heroes.v1/class/fury
kits: [scc.v1:mcdm.heroes.v1/kit/mountain]
characteristics: { might: 2, agility: 2, reason: -1, intuition: 0, presence: 1 }
skills: [Endurance, Intimidate, Nature]
abilities:
  - name: Brute Strike
    ability_type: Main action
    usage: Main action
    effects:
      - name: Effect
        effect: Deal damage equal to might.
  - name: Into the Fray
    cost: 3 Ferocity
    ability_type: Main action
    usage: Main action
    effects:
      - roll: Power Roll + Might
        tier1: Tier one outcome.
        tier2: Tier two outcome.
        tier3: Tier three outcome.
state:
  stamina: { current: 31, temp: 0 }
  resource: 4
  surges: 1
  recoveries: 6
  victories: 2
  conditions:
    - { key: bleeding, effect: "save ends" }
`;

function makeHost(overrides: Partial<BlockHost> = {}) {
	const replaceSource = jest.fn(async (_newSource: string) => true);
	const containerEl = document.createElement('div');
	const host = {
		mode: 'reading' as RenderMode,
		sourcePath: 'Hero.md',
		containerEl,
		canPersist: true,
		addChild: (child: unknown) => child,
		getBlockInfo: () => ({ language: 'ds-hero', lineStart: 0, lineEnd: 20 }),
		replaceSource,
		blockKey: () => 'Hero.md::ds-hero::0',
		...overrides,
	};
	return host as BlockHost & { containerEl: HTMLElement; replaceSource: typeof replaceSource };
}

/** Real compendium (fury/mountain/dwarf, matching heroResolve.test.ts's fixture set) +
 *  a deterministic dice source ([5,6] -> natural 11 -> +2 Might = 13 -> tier 2, the same
 *  convention rollTestHelpers.ts / feature-roll.test.ts use). */
function makeDeps(): ElementPipelineDeps {
	const { deps, vault } = makeCompendiumDeps();
	loadMdDseFixture(vault, 'class/fury.md');
	loadMdDseFixture(vault, 'kit/mountain.md');
	loadMdDseFixture(vault, 'ancestry/dwarf.md');
	return { ...deps, roll: stubService([5, 6]) };
}

async function renderHero(
	source: string = HERO_SOURCE,
	hostOverrides: Partial<BlockHost> = {},
	deps: ElementPipelineDeps = makeDeps(),
) {
	const pipeline = new ElementPipeline(deps);
	const host = makeHost(hostOverrides);
	await pipeline.run(heroElement, source, host);
	const root = host.containerEl.firstElementChild as HTMLElement;
	return { host, root, deps };
}

function region(root: HTMLElement, id: string): HTMLElement | null {
	return root.querySelector(`[data-dse-hero-region="${id}"]`);
}

/** Everything before the top-level `state:` key, trailing-whitespace trimmed — the
 *  state-scoped splice's own byte-stability contract (Task 7 spec §3.4). */
function defnPortion(source: string): string {
	const idx = source.search(/^state:/m);
	return (idx === -1 ? source : source.slice(0, idx)).replace(/\s+$/u, '');
}

describe('D7 Task 9: ds-hero registration', () => {
	test('registered by the framework registry; the canonical alias resolves to it', () => {
		const registry = createElementRegistry();
		registerFrameworkElementDefinitions(registry);
		expect(registry.get('hero')?.id).toBe('hero');
		expect(registry.get('ds-hero')?.id).toBe('hero');
	});

	test('suppresses the pipeline\'s generic authoringControls pencil (its own header affordance instead)', () => {
		expect(heroElement.noAuthoringButton).toBe(true);
	});
});

describe('D7 Task 9: all seven regions mount', () => {
	test('characteristics, stamina, resource, surges, conditions, skills, abilities', async () => {
		const { root } = await renderHero();
		expect(root.getAttribute('data-dse-element')).toBe('hero');

		// SC-152 round 3: the region renders the statblock's shared chars row
		// (kit renderCharacteristicsRow), not the old element-private statgrid.
		expect(region(root, 'characteristics')?.querySelector('.dse-sb__chars')).not.toBeNull();
		expect(region(root, 'stamina')?.querySelector('.dse-stamina')).not.toBeNull();
		expect(region(root, 'resource')?.querySelector('.dse-res__stepper')).not.toBeNull();
		expect(region(root, 'surges')?.querySelector('.dse-surge__stepper')).not.toBeNull();
		expect(region(root, 'conditions')?.querySelector('.dse-cond-strip')).not.toBeNull();
		expect(region(root, 'skills')?.querySelectorAll('.dse-hero__skill-chip').length).toBe(3);
		expect(region(root, 'abilities')?.querySelectorAll('.dse-hero__ability-row').length).toBe(2);

		// resolved class/kit/ancestry feed the derived Stamina (RR §4: 21 + 9*2 + 9*1 = 48).
		expect(root.querySelector('.dse-stamina__num')?.textContent).toContain('31/48');
		expect(root.querySelectorAll('.dse-hero-ref-issue').length).toBe(0);
	});
});

describe('SC-498: the hero sheet stamina bar is operable from the keyboard', () => {
	test('it is a tab stop and Enter opens the Stamina modal (the sheet has no other write path to Stamina)', async () => {
		const { root } = await renderHero();
		const bar = region(root, 'stamina')!.querySelector<HTMLElement>('.dse-stamina')!;
		expect(bar.getAttribute('tabindex')).toBe('0');
		expect(bar.getAttribute('aria-label')).toMatch(/^Edit Stamina: 31 of 48/);

		bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

		expect(document.querySelector('.dse-modal .dse-sedit__apply-input')).not.toBeNull();
		document.body.innerHTML = '';
	});
});

describe('D7 Task 9: a stamina change re-derives winded + refreshes conditions + persists', () => {
	test('dropping stamina to <= 24 (windedThreshold) shows Winded and the persisted hero: region is byte-identical', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderHero();

		// SC-132: the sheet's `− 31 +` stepper row is gone (it duplicated the bar's own
		// readout — Scott's round-5 review), and the bar itself is now the write path:
		// it mounts canPersist, so a click opens the same StaminaEditModal the standalone
		// `ds-stamina` element uses. Same user act, one affordance instead of two.
		region(root, 'stamina')!.querySelector<HTMLElement>('.dse-stamina')!.click();
		const modal = document.querySelector<HTMLElement>('.dse-modal')!;
		expect(modal).not.toBeNull();
		(modal.querySelector('.dse-sedit__apply-input') as HTMLInputElement).value = '8';
		modal.querySelector<HTMLButtonElement>('button[aria-label="Damage"]')!.click();
		modal.querySelector<HTMLButtonElement>('.dse-modal__footer .dse-btn--accent')!.click(); // 31 -> 23

		expect(region(root, 'stamina')!.querySelector('.dse-stamina-rec__status')?.textContent).toBe('Winded');
		const badge = region(root, 'conditions')!.querySelector('.dse-hero__wound-badge')!;
		expect(badge.textContent).toBe('Winded');

		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		const written = host.replaceSource.mock.calls[0][0] as string;
		expect(written).toContain('current: 23');
		expect(defnPortion(written)).toBe(defnPortion(HERO_SOURCE));
		jest.useRealTimers();
	});
});

describe('SC-132: the sheet\'s stamina region is the cluster, and the cluster is editable', () => {
	test('the duplicative `- 31 +` stepper row is gone and the bar itself is the write path', async () => {
		const { root } = await renderHero();
		const stamina = region(root, 'stamina')!;
		// Scott, round 5: "All 3 layouts in the hero sheet show a counter editor… the
		// counter value is duplicative with the value-max display and thats wasting
		// screen real estate."
		expect(stamina.querySelector('.dse-hero__stamina-stepper')).toBeNull();
		expect(stamina.querySelector('button[aria-label="Decrease Stamina"]')).toBeNull();
		// Its replacement, and the reason deleting it is safe: the bar mounts canPersist,
		// so it opens the same StaminaEditModal the standalone element uses.
		expect(stamina.querySelector('.dse-stamina--clickable')).not.toBeNull();
	});

	test('the region renders the Steel cluster (crest, state word, readout, gauge) around the same numbers', async () => {
		const { root } = await renderHero();
		const cluster = region(root, 'stamina')!.querySelector<HTMLElement>('.dse-stamina__cluster')!;
		expect(cluster).not.toBeNull();
		expect(cluster.getAttribute('data-state')).toBe('healthy');
		expect(cluster.querySelector('.dse-stamina__ccur')!.textContent).toBe('31');
		expect(cluster.querySelector('.dse-stamina__cmax')!.textContent).toBe('48');
		expect(cluster.querySelector('.dse-stamina__gchannel')).not.toBeNull();
		// The crest's silhouette is the state's SECOND channel, so it must actually swap.
		expect(cluster.querySelector('.dse-stamina__crest-glyph')!.getAttribute('data-icon')).toBe('shield');
	});

	test('a recovery-marker click on the sheet sets the count and persists (Model M, same widget as the element)', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderHero();
		const pips = region(root, 'stamina')!.querySelectorAll<HTMLElement>('.dse-stamina-rec__pip');
		pips[5].click(); // the fixture starts at recoveries: 6 of 10 -> spend exactly one

		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		expect(host.replaceSource.mock.calls[0][0]).toContain('recoveries: 5');
		jest.useRealTimers();
	});

	test('GH #241: "Edit Recoveries with a popover" switched on reaches a sheet already on screen', async () => {
		const { root, deps } = await renderHero();
		const stamina = region(root, 'stamina')!;
		await deps.prefs.set('staminaRecoveryPopover', true);
		stamina.querySelectorAll<HTMLElement>('.dse-stamina-rec__pip')[5].click();
		expect(stamina.querySelector('.dse-stamina-rec__pop')).not.toBeNull();
		expect(stamina.querySelectorAll('.dse-stamina-rec__pip--filled')).toHaveLength(6); // the click changed nothing
	});
});

/*  SC-132 H1 (review fix). The sheet's bar now opens StaminaEditModal, and the FIRST cut
    of that bridge passed only {max, current, temp} on the reasoning that the modal's
    Spend Recovery would therefore "stay closed on the sheet". It does not: the button is
    rendered unconditionally and the modal's `recoveriesTracked` flag gates only the
    decrement and the ran-out disable. So the sheet shipped a control that healed to full
    and spent nothing, at the book rate instead of the derived one. These tests are that
    hole, nailed shut from both sides. */
describe('SC-132 H1: the sheet\'s modal spends real Recoveries at the sheet\'s own rate', () => {
	function openStaminaModal(root: HTMLElement): HTMLElement {
		region(root, 'stamina')!.querySelector<HTMLElement>('.dse-stamina')!.click();
		const modal = document.querySelector<HTMLElement>('.dse-modal');
		expect(modal).not.toBeNull();
		return modal!;
	}
	const spendBtn = (modal: HTMLElement) =>
		modal.querySelector<HTMLButtonElement>('button:has([data-icon="syringe"])');
	const apply = (modal: HTMLElement) =>
		modal.querySelector<HTMLButtonElement>('.dse-modal__footer .dse-btn--accent')!.click();

	test('Spend Recovery actually DECREMENTS the pool and persists the spend', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderHero();
		const modal = openStaminaModal(root);

		spendBtn(modal)!.click();
		apply(modal);

		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const written = host.replaceSource.mock.calls[0][0] as string;
		expect(written).toContain('recoveries: 5'); // the fixture starts at 6 of 10
		jest.useRealTimers();
	});

	test('…and it heals at the SHEET\'s derived rate — the same amount its own Catch Breath does', async () => {
		// Pinned as an equality between the two paths rather than a hardcoded number: the
		// point is that the modal and the button two inches from it can never disagree,
		// whatever kits do to the derived recovery value.
		const viaButton = await renderHero();
		region(viaButton.root, 'stamina')!
			.querySelector<HTMLButtonElement>('button:has([data-icon="wind"])')!
			.click();
		const buttonResult = region(viaButton.root, 'stamina')!.querySelector('.dse-stamina__ccur')!.textContent;

		const viaModal = await renderHero();
		const modal = openStaminaModal(viaModal.root);
		spendBtn(modal)!.click();
		apply(modal);
		const modalResult = region(viaModal.root, 'stamina')!.querySelector('.dse-stamina__ccur')!.textContent;

		expect(modalResult).toBe(buttonResult);
		expect(modalResult).not.toBe('31'); // both really did heal
	});

	test('the modal also writes back the temp Stamina and the current value', async () => {
		const { root } = await renderHero();
		const modal = openStaminaModal(root);
		(modal.querySelector('.dse-sedit__apply-input') as HTMLInputElement).value = '5';
		modal.querySelector<HTMLButtonElement>('button[aria-label="Damage"]')!.click();
		apply(modal);
		expect(region(root, 'stamina')!.querySelector('.dse-stamina__ccur')!.textContent).toBe('26');
	});
});

describe('D7 Task 9: ability roll bridge (recon delta 1) — expand, roll, react', () => {
	// Real timers throughout: flushAsync (feature-roll.test.ts's own convention) drains
	// the click -> async roll() microtask chain via a real setTimeout(…,0), which a
	// jest.useFakeTimers() clock never advances on its own — the persist debounce below
	// is instead awaited with a real wait, not jest.advanceTimersByTimeAsync.
	test('expanding "Into the Fray" and rolling uses the hero\'s Might via the provider; surges are left untouched (player-spent only)', async () => {
		const deps = makeDeps();
		await deps.prefs.set('rollingEnabled', true);
		const { root, host } = await renderHero(HERO_SOURCE, {}, deps);

		const rows = region(root, 'abilities')!.querySelectorAll('.dse-hero__ability-row');
		const intoTheFrayRow = Array.from(rows).find((r) => r.textContent?.includes('Into the Fray'))!;
		intoTheFrayRow.querySelector<HTMLButtonElement>('.dse-hero__ability-toggle')!.click();
		await flushAsync(2);

		const rollBtn = intoTheFrayRow.querySelector<HTMLButtonElement>('button[aria-label^="Roll "]');
		expect(rollBtn).not.toBeNull();
		rollBtn!.click();
		await flushAsync(2);

		// [5,6] -> natural 11 + Might(+2) = 13 -> tier 2 (12-16).
		expect(intoTheFrayRow.querySelector('.dse-rollcard__headline')?.textContent).toBe('Tier 2 · 13');

		// Surges are spent only by explicit player choice (spec §1.4) — a tier-2 roll
		// result must not auto-decrement or persist state.surges.
		const surgeValue = region(root, 'surges')!.querySelector<HTMLInputElement>('.dse-surge__stepper .dse-stepper__input')!;
		expect(surgeValue.value).toBe('1'); // unchanged

		await new Promise((resolve) => setTimeout(resolve, PERSIST_DEBOUNCE_MS + 50));
		expect(host.replaceSource).not.toHaveBeenCalled();
	});
});

describe('FOLLOWUPS #28 LOW: sheet-level roll-disabled fallback (Task 9 coverage gap)', () => {
	test('cx.roll gated off (rollingEnabled default false) — ability rows render static full cards, no roll button, sheet stays fully usable', async () => {
		// makeDeps()'s prefs default (rollingEnabled unset -> false) — the same gate
		// featureRollHooks checks (`!cx.roll || !cx.prefs.get('rollingEnabled')`), so this
		// exercises the same undefined-hooks degrade path the roll-absent case would.
		const { root, host } = await renderHero();

		const rows = region(root, 'abilities')!.querySelectorAll('.dse-hero__ability-row');
		expect(rows.length).toBe(2);
		const intoTheFrayRow = Array.from(rows).find((r) => r.textContent?.includes('Into the Fray'))!;
		intoTheFrayRow.querySelector<HTMLButtonElement>('.dse-hero__ability-toggle')!.click();
		await flushAsync(2);

		// The card body still fully renders (static — no roll affordance, not a hole).
		expect(intoTheFrayRow.textContent).toContain('Tier one outcome.');
		expect(intoTheFrayRow.textContent).toContain('Tier two outcome.');
		expect(intoTheFrayRow.textContent).toContain('Tier three outcome.');
		expect(intoTheFrayRow.querySelector('button[aria-label^="Roll "]')).toBeNull();
		expect(intoTheFrayRow.querySelector('.dse-rollcard__headline')).toBeNull();

		// The rest of the sheet stays fully interactive — the degrade is scoped to the
		// roll affordance only, not the whole sheet.
		jest.useFakeTimers();
		const surgeValue = region(root, 'surges')!.querySelector<HTMLInputElement>('.dse-surge__stepper .dse-stepper__input')!;
		expect(surgeValue.value).toBe('1');
		region(root, 'surges')!.querySelector<HTMLButtonElement>('.dse-surge__stepper button[aria-label^="Increase"]')!.click();
		expect(surgeValue.value).toBe('2');
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(host.replaceSource).toHaveBeenCalled();
		jest.useRealTimers();
	});
});

describe('D7 Task 9: [respite] (OD-8)', () => {
	test('SC-324: the Respite button\'s aria-label (the hover tooltip) carries its explanation, not just its name', async () => {
		const { root } = await renderHero(HERO_SOURCE);
		const label = root.querySelector<HTMLButtonElement>('button[aria-label^="Respite"]')!.getAttribute('aria-label')!;
		expect(label).toBe(
			'Respite: Restore Stamina + Recoveries; clear Surges, temp Stamina, and end-of-encounter conditions',
		);
	});

	test('restores Stamina + Recoveries to derived max, clears Surges/temp/EoE conditions', async () => {
		jest.useFakeTimers();
		const source = HERO_SOURCE.replace(
			'conditions:\n    - { key: bleeding, effect: "save ends" }',
			'conditions:\n    - { key: bleeding, effect: "save ends" }\n    - { key: dazed, effect: "EoE" }',
		).replace('temp: 0', 'temp: 2');
		const { root, host } = await renderHero(source);

		root.querySelector<HTMLButtonElement>('button[aria-label^="Respite"]')!.click();

		expect(region(root, 'stamina')!.querySelector('.dse-stamina__num')?.textContent).toContain('48/48');
		const surgeValue = region(root, 'surges')!.querySelector<HTMLInputElement>('.dse-surge__stepper .dse-stepper__input')!;
		expect(surgeValue.value).toBe('0');
		const chipNames = Array.from(region(root, 'conditions')!.querySelectorAll('.dse-cond-chip__name')).map((n) => n.textContent);
		expect(chipNames).toEqual(['Bleeding']); // the EoE "Dazed" chip is cleared; save-ends "Bleeding" survives

		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const calls = host.replaceSource.mock.calls;
		const written = calls[calls.length - 1][0];
		expect(written).toContain('current: 48');
		expect(written).toContain('recoveries: 10');
		expect(written).toContain('surges: 0');
		expect(written).not.toContain('dazed');
		jest.useRealTimers();
	});
});

describe('D7 Task 9: "Edit definition" (recon delta 5) — reuses D9\'s openFormEditor, gated on authoringControls', () => {
	afterEach(() => jest.mocked(openFormEditor).mockClear());

	test('authoringControls off: no affordance rendered', async () => {
		const { root } = await renderHero();
		expect(root.querySelector('[aria-label="Edit definition"]')).toBeNull();
	});

	test('authoringControls on: the button calls openFormEditor with heroElement + the full current source', async () => {
		const deps = makeDeps();
		await deps.prefs.set('authoringControls', true);
		const { root } = await renderHero(HERO_SOURCE, {}, deps);

		const btn = root.querySelector<HTMLButtonElement>('[aria-label="Edit definition"]');
		expect(btn).not.toBeNull();
		btn!.click();

		expect(openFormEditor).toHaveBeenCalledTimes(1);
		const call = jest.mocked(openFormEditor).mock.calls[0];
		expect(call[2]).toBe(heroElement);
		const source = call[3] as string;
		expect(source).toContain('name: Torin Stonefist');
		expect(source).toContain('state:');
		expect(call[4]).toBe(deps.validation);
	});

	test('SC-518: the form is handed the button that opened it, and whether the press came from the keyboard', async () => {
		const deps = makeDeps();
		await deps.prefs.set('authoringControls', true);
		const { root, host } = await renderHero(HERO_SOURCE, {}, deps);
		document.body.appendChild(host.containerEl); // focus needs the sheet in the document
		const btn = root.querySelector<HTMLButtonElement>('[aria-label="Edit definition"]')!;

		btn.focus(); // Tab stop: the button holds focus when Enter is pressed
		btn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
		btn.blur(); // a pointer press does not focus it
		btn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

		const calls = jest.mocked(openFormEditor).mock.calls;
		expect(calls[0][5]).toEqual({ pressed: btn, keyboard: true, hadFocus: true });
		expect(calls[1][5]).toEqual({ pressed: btn, keyboard: false, hadFocus: false });
		host.containerEl.remove();
	});

	test('SC-519: with an in-sheet edit still waiting out its debounce, the form opens after that write lands and starts from the sheet', async () => {
		jest.useFakeTimers();
		try {
			const deps = makeDeps();
			await deps.prefs.set('authoringControls', true);
			const { root, host } = await renderHero(HERO_SOURCE, {}, deps);
			region(root, 'surges')!.querySelector<HTMLButtonElement>('.dse-surge__stepper button[aria-label^="Increase"]')!.click();

			root.querySelector<HTMLButtonElement>('[aria-label="Edit definition"]')!.click();
			expect(host.replaceSource).toHaveBeenCalledTimes(1); // flushed now, not after the debounce
			await jest.advanceTimersByTimeAsync(0);

			expect(openFormEditor).toHaveBeenCalledTimes(1);
			expect(jest.mocked(openFormEditor).mock.calls[0][3]).toContain('surges: 2');
			await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
			expect(host.replaceSource).toHaveBeenCalledTimes(1);
		} finally {
			jest.useRealTimers();
		}
	});

	test('the schema hides `state` from the D9 form (definition.ts authoring.fields)', () => {
		expect(heroElement.authoring?.fields?.state?.hidden).toBe(true);
	});

	// SC-644: ds-hero draws its own button (the pipeline's pencil is suppressed for it), so the setting has to reach it by itself.
	describe('SC-644: the setting reaches a sheet that is already open', () => {
		const edit = (root: HTMLElement) => root.querySelectorAll<HTMLButtonElement>('[aria-label="Edit definition"]');

		test('flipped ON the button appears (once, beside Respite); flipped OFF it goes; ON again it is back and works', async () => {
			const deps = makeDeps();
			const { root } = await renderHero(HERO_SOURCE, {}, deps);
			expect(edit(root)).toHaveLength(0);

			await deps.prefs.set('authoringControls', true);
			expect(edit(root)).toHaveLength(1);
			expect(edit(root)[0].parentElement).toBe(root.querySelector('.dse-hero__actions'));

			await deps.prefs.set('authoringControls', false);
			expect(edit(root)).toHaveLength(0);

			await deps.prefs.set('authoringControls', true);
			expect(edit(root)).toHaveLength(1);
			edit(root)[0].click();
			expect(openFormEditor).toHaveBeenCalledTimes(1);
		});

		test('a sheet drawn with the setting ON loses the button when it is switched OFF', async () => {
			const deps = makeDeps();
			await deps.prefs.set('authoringControls', true);
			const { root } = await renderHero(HERO_SOURCE, {}, deps);
			expect(edit(root)).toHaveLength(1);
			await deps.prefs.set('authoringControls', false);
			expect(edit(root)).toHaveLength(0);
		});

		test('the sheet is not re-rendered: its regions are the same nodes', async () => {
			const deps = makeDeps();
			const { root } = await renderHero(HERO_SOURCE, {}, deps);
			const stamina = region(root, 'stamina');
			await deps.prefs.set('authoringControls', true);
			expect(region(root, 'stamina')).toBe(stamina);
			expect(root.querySelectorAll('.dse-hero__actions')).toHaveLength(1);
		});

		test('a read-only sheet (an embed) never gets the button', async () => {
			const deps = makeDeps();
			const { root } = await renderHero(HERO_SOURCE, { canPersist: false }, deps);
			await deps.prefs.set('authoringControls', true);
			expect(edit(root)).toHaveLength(0);
		});

		test('the sheet re-rendering itself (update) with the setting ON still has exactly one working button; flips leave no owners behind', async () => {
			const deps = makeDeps();
			await deps.prefs.set('authoringControls', true);
			let view: { load(): void; unload(): void; update(m: unknown): Promise<void>; currentModel(): unknown; _children: unknown[] } | undefined;
			const { root } = await renderHero(
				HERO_SOURCE,
				{
					addChild: ((child: NonNullable<typeof view>) => {
						view = child;
						child.load();
						return child;
					}) as never,
				},
				deps,
			);
			expect(edit(root)).toHaveLength(1);

			await view!.update(view!.currentModel()); // rebuilds the header: the old button went with its DOM
			expect(edit(root)).toHaveLength(1);
			edit(root)[0].click();
			expect(openFormEditor).toHaveBeenCalledTimes(1);

			// Each flip adds then removes one button owner (a child Component of the view): none may pile up.
			const children = view!._children.length;
			for (let i = 0; i < 10; i++) await deps.prefs.set('authoringControls', i % 2 === 1);
			expect(edit(root)).toHaveLength(1);
			expect(view!._children.length).toBe(children);
		});

		describe('keyboard focus', () => {
			const attached = async (deps: ReturnType<typeof makeDeps>) => {
				const r = await renderHero(HERO_SOURCE, {}, deps);
				document.body.appendChild(r.host.containerEl); // focus needs the sheet in the document
				return r;
			};
			afterEach(() => document.body.replaceChildren());

			test('the button the reader is on is removed: focus stays inside the sheet (not <body>); switched ON again nothing is focused for them', async () => {
				const deps = makeDeps();
				await deps.prefs.set('authoringControls', true);
				const { root } = await attached(deps);
				const btn = edit(root)[0];
				btn.focus();
				expect(document.activeElement).toBe(btn);

				await deps.prefs.set('authoringControls', false);
				expect(btn.isConnected).toBe(false);
				expect(document.activeElement).not.toBe(document.body);
				expect(root.contains(document.activeElement)).toBe(true);

				(document.activeElement as HTMLElement).blur();
				await deps.prefs.set('authoringControls', true);
				expect(edit(root)).toHaveLength(1);
				expect(document.activeElement).toBe(document.body); // the new button took nothing
			});

			test('focus the reader has elsewhere is left alone when the button goes or comes', async () => {
				const deps = makeDeps();
				await deps.prefs.set('authoringControls', true);
				const { root } = await attached(deps);
				const field = document.createElement('input');
				document.body.appendChild(field);
				field.focus();
				await deps.prefs.set('authoringControls', false);
				expect(document.activeElement).toBe(field);
				await deps.prefs.set('authoringControls', true);
				expect(document.activeElement).toBe(field);

				// Another control of the sheet itself is not taken back either.
				const respite = root.querySelector<HTMLButtonElement>('.dse-hero__actions button:not([aria-label="Edit definition"])')!;
				respite.focus();
				await deps.prefs.set('authoringControls', false);
				expect(document.activeElement).toBe(respite);
			});
		});

		test('after the sheet unloads a flip does nothing', async () => {
			const deps = makeDeps();
			let view: { load(): void; unload(): void } | undefined;
			const { root } = await renderHero(
				HERO_SOURCE,
				{
					addChild: ((child: { load(): void; unload(): void }) => {
						view = child;
						child.load();
						return child;
					}) as never,
				},
				deps,
			);
			await deps.prefs.set('authoringControls', true);
			expect(edit(root)).toHaveLength(1);
			view!.unload();
			await deps.prefs.set('authoringControls', false);
			expect(edit(root)).toHaveLength(1); // untouched: nobody is listening for a dead sheet
		});
	});
});

describe('D7 Task 9: read-only mount (canPersist=false) disables every write affordance', () => {
	test('stamina stepper, Catch Breath, Respite, resource stepper are real-disabled; no writes occur', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderHero(HERO_SOURCE, { canPersist: false });

		const staminaRegion = region(root, 'stamina')!;
		// SC-132: the stepper row is gone. The bar is the write path now, so read-only
		// means the bar carries no click affordance at all (F1 §4.4 renders it visible
		// but inert rather than as a dead-end click) and the recovery markers are
		// aria-disabled with no listener.
		expect(staminaRegion.querySelector('.dse-stamina--clickable')).toBeNull();
		expect(staminaRegion.querySelector('.dse-stamina-rec__pips')!.getAttribute('aria-disabled')).toBe('true');
		expect(staminaRegion.querySelector('.dse-stamina-rec__pips')!.hasAttribute('tabindex')).toBe(false);
		staminaRegion.querySelectorAll<HTMLElement>('.dse-stamina-rec__pip').forEach((pip) => pip.click());
		// Catch Breath is found by its stable icon. SC-324: its read-only reason follows the
		// name in the ONE aria-label (hover + AT), it does not replace it.
		const catchBreath = staminaRegion.querySelector<HTMLButtonElement>('button:has([data-icon="wind"])')!;
		expect(catchBreath.disabled).toBe(true);
		expect(catchBreath.getAttribute('aria-label')).toBe('Catch Breath: Read-only in this context');

		const respite = root.querySelector<HTMLButtonElement>('button[aria-label^="Respite"]')!;
		expect(respite.disabled).toBe(true);
		// SC-324: the read-only reason is part of the one string hover and AT both read.
		expect(respite.getAttribute('aria-label')).toBe('Respite: Read-only in this context');

		const resourceRegion = region(root, 'resource')!;
		expect(resourceRegion.querySelector<HTMLButtonElement>('.dse-res__stepper button[aria-label^="Decrease"]')!.disabled).toBe(true);
		expect(resourceRegion.querySelector<HTMLButtonElement>('.dse-res__stepper button[aria-label^="Increase"]')!.disabled).toBe(true);

		const surgeRegion = region(root, 'surges')!;
		expect(surgeRegion.querySelector<HTMLButtonElement>('.dse-surge__stepper button[aria-label^="Decrease"]')!.disabled).toBe(true);

		// ConditionsPanel omits the "+ add condition" affordance entirely when read-only
		// (Task 2's own contract) rather than disabling a dead-end control.
		expect(region(root, 'conditions')!.querySelector('.dse-cond-strip__add')).toBeNull();

		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS * 2);
		expect(host.replaceSource).not.toHaveBeenCalled();
		jest.useRealTimers();
	});
});

describe('GH #379: a Recoveries pool that is not finite', () => {
	// An infinite pool used to draw markers without end. The cap stops the drawing, so a regression is a red test and never a hang.
	const PIP_CAP = 2000;
	let spy: jest.SpyInstance;
	beforeEach(() => {
		const createDiv = HTMLElement.prototype.createDiv;
		let drawn = 0;
		spy = jest.spyOn(HTMLElement.prototype, 'createDiv').mockImplementation(function (this: HTMLElement, ...args: Parameters<typeof createDiv>) {
			const info = args[0];
			if (typeof info === 'object' && info.cls === 'dse-stamina-rec__pip' && ++drawn > PIP_CAP) throw new Error(`more than ${PIP_CAP} recovery markers`);
			return createDiv.apply(this, args);
		});
	});
	afterEach(() => spy.mockRestore());

	const withPool = (typed: string): string => HERO_SOURCE.replace('level: 3\n', `level: 3\nrecoveries_max: ${typed}\n`);
	const markers = (root: HTMLElement): number => root.querySelectorAll('.dse-stamina-rec__pip').length;

	test.each(['.inf', '-.inf', '.nan', '1e999', '-3'])('recoveries_max: %s is a schema error card with no markers', async (typed) => {
		const { root } = await renderHero(withPool(typed));
		expect(root.getAttribute('data-dse-error-stage')).toBe('schema');
		expect(root.querySelector('.dse-error-card')!.textContent).toContain('recoveries_max must be a whole, non-negative number');
		expect(markers(root)).toBe(0);
	});

	test.each([
		['recoveries_max: 0', withPool('0'), 0],
		['recoveries_max: 10', withPool('10'), 10],
		['recoveries_max: 10.0', withPool('10.0'), 10],
		['no recoveries_max (the class gives 10)', HERO_SOURCE, 10],
		['state.recoveries: .inf', HERO_SOURCE.replace('  recoveries: 6', '  recoveries: .inf'), 10],
	])('%s: the sheet draws its markers', async (_label, source, count) => {
		const { root } = await renderHero(source);
		expect(root.querySelector('.dse-error-card')).toBeNull();
		expect(region(root, 'stamina')!.querySelector('.dse-stamina-rec')).not.toBeNull();
		expect(markers(root)).toBe(count);
	});

	// An inline `class:` object is not resolved (resolve.ts takes refs only), so only the class note reaches the pool.
	test.each([
		['an inline class', 'class: { name: Endless, recoveries: .inf }'],
		['a homebrew class note', 'class: homebrew.v1/class/endless'],
	])('%s with recoveries: .inf draws the sheet with no Recoveries strip', async (_label, classLine) => {
		const deps = makeDeps();
		(deps.app.vault as any).setFile(
			'Homebrew/Endless.md',
			'---\ntype: class\nscc: homebrew.v1/class/endless\nname: Endless\nrecoveries: .inf\n---\n',
		);
		const { root } = await renderHero(HERO_SOURCE.replace(/^class: .*$/m, classLine), {}, deps);
		expect(root.querySelector('.dse-error-card')).toBeNull();
		expect(region(root, 'stamina')).not.toBeNull();
		expect(root.querySelector('.dse-hero-ref-issue')).toBeNull();
		expect(root.querySelector('.dse-stamina-rec')).toBeNull();
	});
});
