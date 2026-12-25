import { StaminaBar, catchBreathBlockedReason, zeroHealReason } from '@model/StaminaBar';
import { Hero } from '@drawSteelAdmonition/EncounterData';
import { App, parseYaml, stringifyYaml } from '../../mocks/obsidian';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { staminaBarElement } from '../../../src/elements/stamina-bar/definition';
import { prepareModel } from '../../../src/framework/pipeline';
import { FRAMEWORK_V2_DEPENDENCY_SCHEMAS } from '../../../src/framework/dependencySchemas';
import { createPreferenceStore } from '../../../src/framework/seams/prefs';
import { createReferenceService } from '../../../src/framework/seams/refs';
import { createValidationService } from '../../../src/framework/validation';
import type { ValidationResult } from '../../../src/framework/validation';
import basic from '../../fixtures/stamina/basic.yaml';

/** The model the pipeline builds for a `ds-stamina` block body: YAML, then the schema, then parse. */
async function load(source: string): Promise<StaminaBar> {
	const validation = createValidationService();
	for (const { id, schema } of FRAMEWORK_V2_DEPENDENCY_SCHEMAS) validation.addDependencySchema(id, schema);
	const prefs = createPreferenceStore({ get: async () => undefined, set: async () => {} });
	const refs = createReferenceService(new App() as any, DEFAULT_SETTINGS);
	return (await prepareModel(staminaBarElement, source, { prefs, refs, validation, sourcePath: 'Test.md' })).model;
}

/** The `path: message` lines the schema error card lists for a refused block. */
async function refusal(source: string): Promise<string> {
	try {
		await load(source);
	} catch (e) {
		return (e as ValidationResult).errors.map((error) => `${error.path}: ${error.message}`).join(', ');
	}
	throw new Error('the block was accepted');
}

/** The model alone, as the byte checks below read it. */
const fromText = (source: string): StaminaBar => StaminaBar.parse(parseYaml(source));

describe('T-6: a ds-stamina block, schema then model', () => {
	test('valid input parses with all fields', async () => {
		const bar = await load(basic);
		expect(bar.max_stamina).toBe(20);
		expect(bar.current_stamina).toBe(15);
		expect(bar.temp_stamina).toBe(5);
		expect(bar.height).toBe(1);
		expect(bar.style).toBe('default');
	});

	test('missing max_stamina is refused with the schema\'s own message', async () => {
		expect(await refusal('current_stamina: 5')).toMatch(/max_stamina is required/);
	});

	test('non-integer max_stamina is refused with its custom errorMessage', async () => {
		expect(await refusal('max_stamina: "a lot"')).toMatch(/max_stamina must be a whole, positive number/);
	});

	test('invalid style enum is rejected', async () => {
		expect(await refusal('max_stamina: 10\nstyle: neon')).toMatch(/^style: /);
	});

	// CB-15 (F3 §2.1, "suspected — verify intent"): a standalone bar with
	// current_stamina omitted defaults to 0 (an empty bar) — INCONSISTENT with
	// the initiative tracker's default-to-max (elements/initiative/model.ts). Pinned
	// here as today's behavior; if CB-15 is resolved as "default to max",
	// update this expectation in the same commit as the fix.
	test('CB-15 pinned: omitted current_stamina defaults to 0, not max', async () => {
		const bar = await load('max_stamina: 30');
		expect(bar.current_stamina).toBe(0);
		expect(bar.temp_stamina).toBe(0);
		expect(bar.height).toBe(1);
	});
});

// FOLLOWUPS #26: `_dse_anchor` passthrough (D8 spec §1.5) — StaminaBar is one of the
// three class-based persisted models (with Counter/NegotiationData) that previously
// dropped unknown top-level keys on parse -> serialize, so a sidebar-sent block's
// anchor line was lost the first time the block was persisted.
describe('FOLLOWUPS #26: _dse_anchor passthrough', () => {
	test('a block carrying the sidebar anchor is accepted and keeps it', async () => {
		expect((await load(basic + '\n_dse_anchor: 4c19ff'))._dse_anchor).toBe('4c19ff');
	});

	test('parse -> mutate -> serialize preserves an existing anchor byte-stable, emitted LAST', () => {
		const bar = fromText(basic + '\n_dse_anchor: 4c19ff');
		expect(bar._dse_anchor).toBe('4c19ff');

		bar.current_stamina = 20;
		const out = stringifyYaml(bar).trim();

		expect(out.endsWith('\n_dse_anchor: 4c19ff')).toBe(true);
	});

	test('no anchor in the source: serialize never materializes the key', () => {
		const bar = fromText(basic);
		expect(bar._dse_anchor).toBeUndefined();
		expect(stringifyYaml(bar).trim()).not.toMatch(/_dse_anchor/);
	});
});

describe('T-6: StaminaBar hero round-trip', () => {
	test('fromHero → mutate → updateHero writes back stamina fields', () => {
		const hero = {
			name: 'Frodo',
			max_stamina: 80,
			current_stamina: 42,
			temp_stamina: 3,
			isHero: true,
			conditions: [],
		} as unknown as Hero;
		const bar = StaminaBar.fromHero(hero);
		expect(bar.max_stamina).toBe(80);
		expect(bar.current_stamina).toBe(42);
		expect(bar.temp_stamina).toBe(3);
		bar.current_stamina = 50;
		bar.temp_stamina = 0;
		bar.updateHero(hero);
		expect(hero.current_stamina).toBe(50);
		expect(hero.temp_stamina).toBe(0);
		expect(hero.max_stamina).toBe(80);
	});
});

describe('SC-428: catchBreathBlockedReason (the one gate behind every Catch Breath / Spend Recovery surface)', () => {
	const ok = { remaining: 3, dying: false, recoveryValue: 16, current: 31, max: 48 };

	test('available -> null', () => {
		expect(catchBreathBlockedReason(ok)).toBeNull();
	});

	test.each([
		['none left', { remaining: 0 }, 'No Recoveries remaining'],
		['dying', { dying: true, current: 0 }, "Can't catch breath while dying"],
		['full Stamina', { current: 48 }, 'Already at maximum Stamina'],
		['recovery value 0', { recoveryValue: 0, max: 2, current: 1 }, 'Recovery value is 0'],
		['recovery value 0 even at max', { recoveryValue: 0, max: 2, current: 2 }, 'Recovery value is 0'],
		['unknown recovery value (unresolved max)', { recoveryValue: null }, 'Max Stamina unknown'],
		['unknown value still loses to none left', { recoveryValue: null, remaining: 0 }, 'No Recoveries remaining'],
		['unknown value still loses to dying', { recoveryValue: null, dying: true, current: 0 }, "Can't catch breath while dying"],
		['none left wins over dying', { remaining: 0, dying: true, current: 0 }, 'No Recoveries remaining'],
		['dying wins over a zero heal', { dying: true, current: 0, recoveryValue: 0, max: 2 }, "Can't catch breath while dying"],
	])('%s', (_name, patch, reason) => {
		expect(catchBreathBlockedReason({ ...ok, ...patch })).toBe(reason);
	});

	test('zeroHealReason: a NaN or non-positive recovery value reads as zero, not "at maximum"', () => {
		expect(zeroHealReason(10)).toBe('Already at maximum Stamina');
		expect(zeroHealReason(0)).toBe('Recovery value is 0');
		expect(zeroHealReason(NaN)).toBe('Recovery value is 0');
		expect(zeroHealReason(null)).toBe('Max Stamina unknown');
	});
});
