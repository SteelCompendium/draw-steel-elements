// Plan 14 Task 4 (D5 §3) — the feature roller. Fine-grained behavior drives
// attachRollControls directly (seeded RollService stub; full control over rows/
// crit); integration mounts the REAL pipeline over the known-good harness
// fixtures (visual-harness/entry FIXTURES — already validity-gated by
// fixtures.test.ts) and pins the fidelity bar: at catalog defaults the roller
// leaves NO trace in the DOM.
import { ElementPipeline } from '../../../src/framework/pipeline';
import { createElementRegistry } from '../../../src/framework/registry';
import { registerFrameworkElementDefinitions } from 'main';
import { createSessionStore } from '../../../src/framework/session';
import type { SessionStore } from '../../../src/framework/session';
import { attachRollControls } from '../../../src/elements/feature/rollController';
import type { FeatureRollHooks } from '../../../src/elements/feature/rollController';
import { powerRollPanel } from '../../../src/framework/kit';
import { FIXTURES } from '../../../visual-harness/entry';
// stubService/makeDeps/makeHost extracted to rollTestHelpers.ts (Plan 14 Task 5)
// so roll.test.ts shares them — same code, no test-behavior change.
import { stubService, makeDeps, makeHost } from './rollTestHelpers';
import { Component, flushAsync } from '../../mocks/obsidian';

// ---- controller harness (no pipeline; full row control) ----
function mountController(opts: {
	faces: number[];
	rollExpr?: string;
	mainActionDefault?: boolean;
	clickToRoll?: boolean;
	crit?: boolean;
	session?: SessionStore;
	blockKey?: string;
}) {
	// The mock Component is structurally sufficient; typed `any` at the obsidian
	// type boundary (the same convention as rollBar.test.ts).
	const owner: any = new Component();
	owner.load();
	const hostEl = document.createElement('div');
	const rows = [
		{ tier: 'low' as const, md: 'a' },
		{ tier: 'mid' as const, md: 'b' },
		{ tier: 'high' as const, md: 'c' },
		...(opts.crit ? [{ tier: 'crit' as const, md: 'd' }] : []),
	];
	const panel = powerRollPanel(hostEl, { rows, head: 'Power Roll + Might' }, owner);
	const session = opts.session ?? createSessionStore();
	const hooks: FeatureRollHooks = {
		service: stubService(opts.faces),
		clickToRoll: opts.clickToRoll ?? false,
		session,
		blockKey: opts.blockKey ?? 'k',
	};
	attachRollControls({
		hostEl,
		panel,
		rollExpr: opts.rollExpr ?? 'Power Roll + Might',
		mainActionDefault: opts.mainActionDefault ?? true,
		abilityName: 'Gouge',
		effectIndex: 0,
		hooks,
		owner,
	});
	const launch = hostEl.querySelector<HTMLButtonElement>('button[aria-label="Roll Gouge"]')!;
	return { hostEl, panel, launch, session, owner };
}

describe('attachRollControls — the per-effect roller', () => {
	test('mounts the launch button; bar + result appear on first activation', async () => {
		const { hostEl, launch } = mountController({ faces: [5, 6] });
		expect(hostEl.querySelector('.dse-rollbar')).toBeNull(); // inert until engaged
		launch.click();
		await flushAsync(1);
		expect(hostEl.querySelector('.dse-rollbar')).not.toBeNull();
		expect(hostEl.querySelector('.dse-rollcard')).not.toBeNull();
	});

	test('seeded [5,6] (tier 1) highlights low, dims the rest', async () => {
		const { panel, launch } = mountController({ faces: [5, 6] });
		launch.click();
		await flushAsync(1);
		expect(panel.rowEls.low!.getAttribute('data-dse-roll-result')).toBe('active');
		expect(panel.rowEls.mid!.getAttribute('data-dse-roll-result')).toBe('dimmed');
		expect(panel.rowEls.high!.getAttribute('data-dse-roll-result')).toBe('dimmed');
	});

	test('nat 20 on a main action lights tier 3 AND the crit row', async () => {
		const { panel, launch } = mountController({ faces: [10, 10], crit: true, mainActionDefault: true });
		launch.click();
		await flushAsync(1);
		expect(panel.rowEls.high!.getAttribute('data-dse-roll-result')).toBe('active');
		expect(panel.rowEls.crit!.getAttribute('data-dse-roll-result')).toBe('active');
	});

	test('maneuver default (mainActionDefault false): nat 20 is tier 3 but NOT critical', async () => {
		const { hostEl, panel, launch } = mountController({ faces: [10, 10], crit: true, mainActionDefault: false });
		launch.click();
		await flushAsync(1);
		expect(panel.rowEls.crit!.getAttribute('data-dse-roll-result')).toBe('dimmed');
		expect(hostEl.querySelector('.dse-rollcard__headline')!.textContent).toBe('Tier 3 · 20');
	});

	test('#286: "Power Roll + Reason + 2" adds the 2 (10 on the dice is 12, tier 2)', async () => {
		const { hostEl, panel, launch } = mountController({ faces: [5, 5], rollExpr: 'Power Roll + Reason + 2' });
		launch.click();
		await flushAsync(1);
		expect(panel.rowEls.mid!.getAttribute('data-dse-roll-result')).toBe('active');
		expect(hostEl.querySelector('.dse-rollcard__headline')!.textContent).toBe('Tier 2 · 12');
		expect(hostEl.querySelector('.dse-rollcard__breakdown')!.textContent).toContain('+2 bonus');
	});

	test('SC-740: "Power Roll + Reason + 2 - 1" adds 1 (10 on the dice is 11, tier 1)', async () => {
		const { hostEl, panel, launch } = mountController({ faces: [5, 5], rollExpr: 'Power Roll + Reason + 2 - 1' });
		launch.click();
		await flushAsync(1);
		expect(panel.rowEls.low!.getAttribute('data-dse-roll-result')).toBe('active');
		expect(hostEl.querySelector('.dse-rollcard__headline')!.textContent).toBe('Tier 1 · 11');
		expect(hostEl.querySelector('.dse-rollcard__breakdown')!.textContent).toContain('+1 bonus');
	});

	test('SC-740: "Power Roll + Reason - 1" takes 1 off the total (12 on the dice is 11, tier 1)', async () => {
		const { hostEl, launch } = mountController({ faces: [6, 6], rollExpr: 'Power Roll + Reason - 1' });
		launch.click();
		await flushAsync(1);
		expect(hostEl.querySelector('.dse-rollcard__headline')!.textContent).toBe('Tier 1 · 11');
		expect(hostEl.querySelector('.dse-rollcard__breakdown')!.textContent).toContain('-1 bonus');
	});

	test('Clear removes highlight + card; the bar stays for the next roll', async () => {
		const { hostEl, panel, launch } = mountController({ faces: [5, 6] });
		launch.click();
		await flushAsync(1);
		hostEl.querySelector<HTMLButtonElement>('button[aria-label="Clear result"]')!.click();
		expect(panel.rowEls.low!.hasAttribute('data-dse-roll-result')).toBe(false);
		expect(hostEl.querySelector('.dse-rollcard')).toBeNull();
		expect(hostEl.querySelector('.dse-rollbar')).not.toBeNull();
	});

	test('Reroll replaces the card; history APPENDS and caps at 10 (OD-8)', async () => {
		const { hostEl, launch, session } = mountController({ faces: [5, 6], blockKey: 'hist' });
		launch.click();
		await flushAsync(1);
		for (let i = 0; i < 12; i++) {
			hostEl.querySelector<HTMLButtonElement>('button[aria-label="Reroll"]')!.click();
			await flushAsync(1);
		}
		expect(hostEl.querySelectorAll('.dse-rollcard')).toHaveLength(1);
		expect(session.get<unknown[]>('hist', 'roll.history.0')).toHaveLength(10);
	});

	test('last-used modifiers persist per block: a NEW controller on the same key restores them', async () => {
		const session = createSessionStore();
		const first = mountController({ faces: [5, 6], session, blockKey: 'same' });
		first.launch.click();
		await flushAsync(1);
		first.hostEl.querySelector<HTMLButtonElement>('button[aria-label="Increase Edges"]')!.click();
		first.hostEl.querySelector<HTMLButtonElement>('button[aria-label="Roll"]')!.click();
		await flushAsync(1);
		const second = mountController({ faces: [5, 6], session, blockKey: 'same' });
		second.launch.click();
		await flushAsync(1);
		// single edge: 11 + 2 = 13 → tier 2 on the restored state
		expect(second.panel.rowEls.mid!.getAttribute('data-dse-roll-result')).toBe('active');
	});

	test('SC-279: the strip a first click reveals is COLLAPSED (Roll + a worded summary)', async () => {
		const { hostEl, launch } = mountController({ faces: [5, 6] });
		launch.click();
		await flushAsync(1);
		const header = hostEl.querySelector<HTMLButtonElement>('.dse-rollbar__mods > .dse-collapse__header')!;
		expect(header.getAttribute('aria-expanded')).toBe('false');
		expect(hostEl.querySelector<HTMLElement>('.dse-rollbar__panel')!.hidden).toBe(true);
		expect(hostEl.querySelector('.dse-rollbar__summary')!.textContent).toBe('Might 0');
	});

	test('SC-279: expansion persists per effect in roll.modsOpen.<n> (session only) and restores on rebuild', async () => {
		const session = createSessionStore();
		const first = mountController({ faces: [5, 6], session, blockKey: 'open' });
		first.launch.click();
		await flushAsync(1);
		first.hostEl.querySelector<HTMLButtonElement>('.dse-rollbar__mods > .dse-collapse__header')!.click();
		expect(session.get('open', 'roll.modsOpen.0')).toBe(true);
		const second = mountController({ faces: [5, 6], session, blockKey: 'open' });
		second.launch.click();
		await flushAsync(1);
		expect(
			second.hostEl.querySelector('.dse-rollbar__mods > .dse-collapse__header')!.getAttribute('aria-expanded'),
		).toBe('true');
	});

	test('SC-279: Reset on a card returns to 0 / 0 / off and the INFERRED main-action default', async () => {
		const { hostEl, launch } = mountController({ faces: [5, 6], mainActionDefault: true });
		launch.click();
		await flushAsync(1);
		const reset = hostEl.querySelector<HTMLButtonElement>('button[aria-label="Reset modifiers"]')!;
		expect(reset.disabled).toBe(true); // the strip starts at its defaults
		hostEl.querySelector<HTMLButtonElement>('button[aria-label="Increase Edges"]')!.click();
		hostEl.querySelector<HTMLInputElement>('.dse-rollbar__check--main input')!.click(); // inferred ON → off
		expect(reset.disabled).toBe(false);
		reset.click();
		expect(hostEl.querySelector('.dse-rollbar__summary')!.textContent).toBe('Might 0');
		expect(hostEl.querySelector<HTMLInputElement>('.dse-rollbar__check--main input')!.checked).toBe(true);
	});

	test('click-to-roll: row click rolls when enabled, does nothing when disabled', async () => {
		const on = mountController({ faces: [5, 6], clickToRoll: true });
		on.panel.rowEls.mid!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		await flushAsync(1);
		expect(on.hostEl.querySelector('.dse-rollcard')).not.toBeNull();
		const off = mountController({ faces: [5, 6], clickToRoll: false });
		off.panel.rowEls.mid!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		await flushAsync(1);
		expect(off.hostEl.querySelector('.dse-rollcard')).toBeNull();
	});
});

// ---- pipeline integration over the known-good harness fixtures ----
async function mountFixture(elementId: string, enableRolling: boolean, source?: string) {
	const registry = createElementRegistry();
	registerFrameworkElementDefinitions(registry);
	const { deps, prefs } = makeDeps();
	if (enableRolling) await prefs.set('rollingEnabled', true);
	const owner: any = new Component();
	owner.load();
	const containerEl = document.createElement('div');
	document.body.appendChild(containerEl);
	const pipeline = new ElementPipeline(deps);
	await pipeline.run(registry.get(elementId)!, source ?? FIXTURES[elementId].default, makeHost(containerEl, owner));
	await flushAsync(2);
	return { containerEl, prefs };
}

describe('pipeline integration — the fidelity bar and the opt-in', () => {
	test('FIDELITY: at catalog defaults a feature renders with ZERO roll affordances', async () => {
		const { containerEl } = await mountFixture('feature', false);
		expect(containerEl.querySelector('.dse-pr')).not.toBeNull(); // the fixture does roll…
		expect(containerEl.querySelector('.dse-roll-btn')).toBeNull(); // …but no roller leaks
		expect(containerEl.querySelector('.dse-rollbar')).toBeNull();
		expect(containerEl.querySelector('.dse-roll-area')).toBeNull();
	});

	test('rollingEnabled: every power-roll panel gains exactly one launch button', async () => {
		const { containerEl } = await mountFixture('feature', true);
		const panels = containerEl.querySelectorAll('.dse-pr');
		expect(panels.length).toBeGreaterThan(0);
		expect(containerEl.querySelectorAll('.dse-roll-btn')).toHaveLength(panels.length);
	});

	// SC-279 HIGH-1: every renderFeature call restarts its rolling-effect ordinal at 0, so a block's
	// abilities used to share roll.lastInput.0 / roll.history.0 / roll.modsOpen.0.
	// The featureblock source has three rolling abilities in THREE level runs (0, 1, 0), so the
	// per-run call into renderFeatureList must still key each ability by its place in the whole list.
	const ability = (name: string, level: number) => [
		'  - type: feature',
		'    feature_type: ability',
		`    name: ${name}`,
		...(level ? [`    level: ${level}`] : []),
		'    usage: Main action',
		'    effects:',
		'      - roll: Power Roll + Might',
		'        tier1: One.',
		'        tier2: Two.',
		'        tier3: Three.',
	];
	const featureblockSource = [
		'type: featureblock', 'featureblock_type: Malice Features', 'name: Three Strikes', 'features:',
		...ability('Strike A', 0), ...ability('Strike B', 1), ...ability('Strike C', 0),
	].join('\n');
	const cases: [string, string | undefined][] = [['statblock', undefined], ['featureblock', featureblockSource]];
	for (const [elementId, source] of cases) {
		test(`${elementId}: abilities do not share roll state (A's edge and open strip never reach B or C)`, async () => {
			const { containerEl } = await mountFixture(elementId, true, source);
			const launches = [...containerEl.querySelectorAll<HTMLButtonElement>('.dse-roll-btn')];
			expect(launches.length).toBeGreaterThan(1);
			const areaOf = (i: number) => launches[i].closest('.dse-feature')!.querySelector<HTMLElement>('.dse-roll-area')!;
			launches[0].click();
			await flushAsync(1);
			const a = areaOf(0);
			a.querySelector<HTMLButtonElement>('.dse-rollbar__mods > .dse-collapse__header')!.click(); // open A's strip
			a.querySelector<HTMLButtonElement>('button[aria-label="Increase Edges"]')!.click();
			a.querySelector<HTMLButtonElement>('button[aria-label="Roll"]')!.click();
			await flushAsync(1);
			expect(a.querySelector('.dse-rollcard__breakdown')!.textContent).toContain('edge');
			launches[1].click(); // B's first click
			await flushAsync(1);
			const b = areaOf(1);
			expect(b.querySelector('.dse-rollbar__mods > .dse-collapse__header')!.getAttribute('aria-expanded')).toBe('false');
			expect(b.querySelector('.dse-rollbar__summary')!.textContent).not.toContain('edge');
			expect(b.querySelector('.dse-rollcard__breakdown')!.textContent).not.toContain('edge');
			if (launches.length > 2) {
				launches[2].click();
				await flushAsync(1);
				const c = areaOf(2);
				expect(c.querySelector('.dse-rollbar__mods > .dse-collapse__header')!.getAttribute('aria-expanded')).toBe('false');
				expect(c.querySelector('.dse-rollbar__summary')!.textContent).not.toContain('edge');
			}
			// …and A kept its own state.
			expect(a.querySelector('.dse-rollbar__summary')!.textContent).toContain('1 edge');
		});
	}

	// SC-279 r5 LOW-1: `sbVillain` defaults to 'banded', so a villain statblock renders its list in TWO
	// renderFeatureList calls (the rest, then the villain band) that would both start at f0 without
	// `rollIndices`. Neither stock fixture has a rolling villain action, so this builds one.
	test('statblock villain band: a villain action does not share roll state with a regular ability', async () => {
		const ability = (name: string, extra: string[]) => [
			'  - type: feature', '    feature_type: ability', `    name: ${name}`, ...extra,
			'    effects:', '      - roll: Power Roll + 1', '        tier1: One.', '        tier2: Two.', '        tier3: Three.',
		];
		const head = FIXTURES.statblock.default.split('\nfeatures:\n')[0];
		const source = [
			head, 'features:',
			...ability('Rest A', ['    usage: Main action']),
			...ability('Villain V', ['    cost: Villain Action 1', '    usage: "-"']),
		].join('\n');
		const { containerEl } = await mountFixture('statblock', true, source);
		const launches = [...containerEl.querySelectorAll<HTMLButtonElement>('.dse-roll-btn')];
		expect(launches).toHaveLength(2);
		expect(launches[1].closest('.dse-sb__band--villain')).not.toBeNull(); // really in the band
		const areaOf = (i: number) => launches[i].closest('.dse-feature')!.querySelector<HTMLElement>('.dse-roll-area')!;
		launches[0].click();
		await flushAsync(1);
		const a = areaOf(0);
		a.querySelector<HTMLButtonElement>('.dse-rollbar__mods > .dse-collapse__header')!.click();
		a.querySelector<HTMLButtonElement>('button[aria-label="Increase Edges"]')!.click();
		a.querySelector<HTMLButtonElement>('button[aria-label="Roll"]')!.click();
		await flushAsync(1);
		launches[1].click();
		await flushAsync(1);
		const v = areaOf(1);
		expect(v.querySelector('.dse-rollbar__mods > .dse-collapse__header')!.getAttribute('aria-expanded')).toBe('false');
		expect(v.querySelector('.dse-rollbar__summary')!.textContent).not.toContain('edge');
		expect(v.querySelector('.dse-rollcard__breakdown')!.textContent).not.toContain('edge');
	});

	test('statblock abilities gain the roller too (shared grammar)', async () => {
		const { containerEl } = await mountFixture('statblock', true);
		const panels = containerEl.querySelectorAll('.dse-pr');
		expect(panels.length).toBeGreaterThan(0);
		expect(containerEl.querySelectorAll('.dse-roll-btn')).toHaveLength(panels.length);
	});

	test('nested abilities inherit the roller: a nested power roll gains its own launch button', async () => {
		// The stock fixture's nested feature has no power roll — this source pins
		// renderFeature's `roll: opts.roll` forward on the nested renderFeatureList
		// call (drop that forward and the nested panel silently loses its roller).
		const nestedRollSource = [
			'type: feature',
			'feature_type: ability',
			'name: Outer Strike',
			'usage: Main action',
			'effects:',
			'  - name: Effect',
			'    effect: Wrapper text.',
			'    features:',
			'      - type: feature',
			'        feature_type: ability',
			'        name: Nested Strike',
			'        usage: Main action',
			'        effects:',
			'          - roll: Power Roll + Might',
			'            tier1: Tier one outcome.',
			'            tier2: Tier two outcome.',
			'            tier3: Tier three outcome.',
		].join('\n');
		const { containerEl } = await mountFixture('feature', true, nestedRollSource);
		const nested = containerEl.querySelector('.dse-feature__nested .dse-feature');
		expect(nested).not.toBeNull();
		expect(nested!.querySelector('.dse-pr')).not.toBeNull(); // the nested panel renders…
		expect(nested!.querySelector('.dse-roll-btn')).not.toBeNull(); // …WITH its roll affordance
	});

	test('featureblock abilities gain the roller too', async () => {
		const { containerEl } = await mountFixture('featureblock', true);
		const panels = containerEl.querySelectorAll('.dse-pr');
		expect(panels.length).toBeGreaterThan(0);
		expect(containerEl.querySelectorAll('.dse-roll-btn')).toHaveLength(panels.length);
	});

	test('LIVE: toggling rollingEnabled re-mounts an already-rendered feature', async () => {
		const { containerEl, prefs } = await mountFixture('feature', false);
		expect(containerEl.querySelector('.dse-roll-btn')).toBeNull();
		await prefs.set('rollingEnabled', true);
		await flushAsync(2);
		expect(containerEl.querySelector('.dse-roll-btn')).not.toBeNull();
		await prefs.set('rollingEnabled', false);
		await flushAsync(2);
		expect(containerEl.querySelector('.dse-roll-btn')).toBeNull();
	});
});
