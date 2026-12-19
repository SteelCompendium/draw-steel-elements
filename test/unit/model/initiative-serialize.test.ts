// Plan 06 Task 1: initiative element model — the SYNC parse (split from the former async
// parseEncounterData, deleted in #358) + BYTE-COMPAT serialize.
//
// RECORDED RESULTS (re-based by SC-485, recorded by #358). The former writer did exactly `stringifyYaml(data).trim()`
// on the WHOLE materialized EncounterData, so it wrote every key parse had filled in. serialize does not do that for a
// key the source left absent (SC-466 / SC-482 contract), so the byte-equality pin is split in two. The fixtures
// (quick-start.yaml, squad.yaml) and the mid-encounter source below are REF-FREE (no `statblock` strings):
//   - parse(src) must deep-equal the recorded materialization (unchanged model);
//   - FULLY AUTHORED: with L = the recorded writer bytes for src (every filled key now present),
//     serialize(parse(L)) === L, byte for byte;
//   - MINIMAL UNTOUCHED: parseYaml(serialize(parse(src))) deep-equals parseYaml(src) - an untouched
//     serialize adds nothing (SC-592: a condition written as a plain name stays a plain name; before it
//     came back as {key: grabbed}).
// The recorded results come from the former async parseEncounterData, deleted in #358
// (test/fixtures/initiative/recorded/README.md); the structural pins are hand-checked so the suite is not
// tautological.
//
// SPLIT PINS (the subtle part of Plan 06 T-1): parse() must NOT run the validations the former
// parser ran only AFTER its inline statblock merge — hero name / hero max_stamina / creature
// name / creature max_stamina — those move to Task 2's resolveRefs, which fills
// statblock-sourced values first. Everything
// merge-independent (shape errors, squad-role errors, amount, malice, condition format,
// instance ids) must still throw SYNCHRONOUSLY from parse.
import { parseYaml, stringifyYaml } from '../../mocks/obsidian';
import type { EncounterData } from '@drawSteelAdmonition/EncounterData';
import { recordedResults } from '../../_initiativeRecorded';
import recordedFile from '../../fixtures/initiative/recorded/serialize.json';
import { parse, serialize, resetEncounter, changeCaptain, minionPoolOf, promoteCaptain, relieveCaptain, squadsOfCaptain } from '../../../src/elements/initiative/model';
import quickStart from '../../fixtures/initiative/quick-start.yaml';
import squad from '../../fixtures/initiative/squad.yaml';

/** Runs the model exactly the way the pipeline does: def.parse(parseYaml(source), source). */
const parseLikePipeline = (source: string): EncounterData => parse(parseYaml(source), source);

const recorded = recordedResults(recordedFile);

/** The former async parser's materialization for this source, as recorded. */
const recordedMaterialize = recorded.materialize;

/** The exact bytes the former writer would have put back into the note for this source, as recorded. */
const recordedWriterBytes = recorded.bytes;

// Mid-encounter state: explicit hero stamina/turn/conditions + PRE-EXISTING creature
// instances (instances.length === amount), exercising the validate-existing-instances
// branch that the fresh fixtures never reach.
const midEncounter = [
	'heroes:',
	'  - name: Frodo',
	'    max_stamina: 80',
	'    current_stamina: 33',
	'    temp_stamina: 2',
	'    has_taken_turn: true',
	'    conditions:',
	'      - dazed',
	'enemy_groups:',
	'  - name: Pack',
	'    has_taken_turn: true',
	'    creatures:',
	'      - name: Wolf',
	'        max_stamina: 20',
	'        amount: 2',
	'        instances:',
	'          - id: 1',
	'            current_stamina: 7',
	'            conditions:',
	'              - bleeding',
	'          - id: 2',
	'malice:',
	'  value: 3',
].join('\n');

/** Recorded pin (1) + (2) for one ref-free source. `keyOrder: 'authored'` skips the key order check, for a source
 *  whose condition keys the live parser keeps in the order the author wrote them. */
async function expectRecorded(source: string, { keyOrder }: { keyOrder: 'recorded' | 'authored' } = { keyOrder: 'recorded' }): Promise<void> {
	const model = parseLikePipeline(source);
	expect(model).toEqual(await recordedMaterialize(source));
	// toEqual ignores key order, which is the written YAML's order: compare the bytes too.
	if (keyOrder === 'recorded') expect(stringifyYaml(model).trim()).toBe(recordedWriterBytes(source));
	// (1) fully authored: every key the former writer filled is present, so it is all written back.
	const authored = recordedWriterBytes(source);
	expect(serialize(parseLikePipeline(authored))).toBe(authored);
	// (2) minimal untouched: nothing the source never wrote comes back.
	expect(parseYaml(serialize(model))).toEqual(parseYaml(source));
}

describe('T-1: serialize(parse(src)) against the recorded results (SC-485)', () => {
	test('quick-start: parse deep-equals the recorded model; fully-authored bytes are stable; untouched adds nothing', async () => {
		await expectRecorded(quickStart);
	});

	test('squad: parse deep-equals the recorded model; fully-authored bytes are stable; untouched adds nothing', async () => {
		await expectRecorded(squad);
	});

	test('mid-encounter (pre-existing instances): same recorded pins', async () => {
		await expectRecorded(midEncounter);
		const model = parseLikePipeline(midEncounter);
		// Hand-checked pins for the validate-existing-instances branch:
		const wolf = model.enemy_groups[0].creatures[0];
		expect(wolf.instances![0]).toMatchObject({ id: 1, current_stamina: 7, temp_stamina: 0 });
		expect(wolf.instances![0].conditions).toEqual([
			{ key: 'bleeding', color: undefined, effect: undefined },
		]);
		expect(wolf.instances![1]).toMatchObject({ id: 2, current_stamina: 20, temp_stamina: 0 });
		expect(model.heroes[0].current_stamina).toBe(33); // explicit values kept, not reset
		expect(model.heroes[0].has_taken_turn).toBe(true);
	});

	test('SC-186: a hand-authored duration field round-trips through parse+serialize AND matches the recorded results', async () => {
		const src = [
			'heroes:',
			'  - name: Frodo',
			'    max_stamina: 80',
			'    conditions:',
			'      - key: bleeding',
			'        duration: save-ends',
			'        effect: glow',
			'enemy_groups: []',
			'malice:',
			'  value: 0',
		].join('\n');

		const model = parseLikePipeline(src);
		expect(model.heroes[0].conditions).toEqual([{ key: 'bleeding', duration: 'save-ends', effect: 'glow' }]);
		// SC-592 keeps the author's key order (`duration`, then `effect`); the former parser rebuilt the object with
		// `effect` first, so the recorded bytes differ in that order on purpose.
		await expectRecorded(src, { keyOrder: 'authored' });
	});

	test('output is trimmed (no trailing newline), matching legacy writer + replaceSource', () => {
		const out = serialize(parseLikePipeline(quickStart));
		expect(out).not.toMatch(/\n$/);
		expect(out).not.toMatch(/^\s/);
	});

	test('serialized shape pins (hand-checked, non-tautological)', async () => {
		const quickOut = serialize(parseLikePipeline(quickStart));
		// Top-level key order is the parsed-source insertion order.
		const topLevelKeys = quickOut
			.split('\n')
			.filter((line) => /^\S/.test(line))
			.map((line) => line.split(':')[0]);
		expect(topLevelKeys).toEqual(['heroes', 'enemy_groups', 'malice']);
		expect(quickOut).toContain('value: 5');
		// SC-485: the keys parse filled in are NOT written back when the source never had them...
		for (const filled of ['has_taken_turn', 'current_stamina', 'temp_stamina', 'isHero', 'conditions', 'instances']) {
			expect(quickOut).not.toContain(filled);
		}
		// ...but are, once the source has them (the legacy first-write bytes, now authored).
		const authored = recordedWriterBytes(quickStart);
		expect(authored).toContain('has_taken_turn: false');
		expect(authored).toContain('current_stamina: 80');
		expect(authored).toContain('temp_stamina: 0');
		expect(authored).toContain('isHero: true');
		expect(serialize(parseLikePipeline(authored))).toBe(authored);

		const squadOut = serialize(parseLikePipeline(squad));
		expect(squadOut).not.toContain('minion_stamina_pool');
		expect(squadOut).toContain('squad_role: minion');
		// Condition objects drop their undefined color/effect keys on disk; provided
		// values are kept (string 'grabbed' stays a string + {key: bleeding, color: crimson}, SC-592).
		expect(squadOut).toMatch(/conditions:\n\s+- grabbed\n\s+- key: bleeding\n\s+color: crimson/);
		expect(squadOut).not.toContain('effect:');
		expect(squadOut).not.toContain('color: null');
		expect(recordedWriterBytes(squad)).toContain('minion_stamina_pool: 20');
	});
});

describe('T-1: round-trip stability (parse -> serialize -> parse)', () => {
	test.each([
		['quick-start', quickStart],
		['squad', squad],
		['mid-encounter', midEncounter],
	])('%s: parse(serialize(m)) deep-equals m; serialize is stable on pass 2', (_name, source) => {
		const m1 = parseLikePipeline(source);
		const s1 = serialize(m1);
		const m2 = parseLikePipeline(s1);
		expect(m2).toEqual(m1);
		expect(serialize(m2)).toBe(s1);
	});
});

describe('T-1: instance materialization + defaults (hand-checked pins, mirror legacy T-1)', () => {
	test('heroes get defaults: current_stamina→max, temp→0, turn=false, isHero, [] conditions', () => {
		const frodo = parseLikePipeline(quickStart).heroes[0];
		expect(frodo).toMatchObject({
			name: 'Frodo Baggins',
			max_stamina: 80,
			current_stamina: 80,
			temp_stamina: 0,
			has_taken_turn: false,
			isHero: true,
			conditions: [],
		});
	});

	test('string and object conditions normalize to Condition objects', () => {
		expect(parseLikePipeline(squad).heroes[0].conditions).toEqual([
			{ key: 'grabbed', color: undefined, effect: undefined },
			{ key: 'bleeding', color: 'crimson', effect: undefined },
		]);
	});

	test('creature instances auto-created with 1-based ids and full stamina (pool = max × amount)', () => {
		const data = parseLikePipeline(quickStart);
		const orc = data.enemy_groups[0].creatures[0];
		expect(orc.isHero).toBe(false);
		expect(orc.instances).toHaveLength(4);
		expect(orc.instances!.map((i) => i.id)).toEqual([1, 2, 3, 4]);
		expect(orc.instances![0]).toMatchObject({ current_stamina: 40, temp_stamina: 0, conditions: [] });
		expect(data.enemy_groups[0].creatures[1].instances).toHaveLength(1);
	});

	test('squad minion pool = max_stamina × amount; minion instances carry no stamina', () => {
		const group = parseLikePipeline(squad).enemy_groups[0];
		expect(group.is_squad).toBe(true);
		expect(group.minion_stamina_pool).toBe(20); // 4 stamina × 5 minions
		const minion = group.creatures[0];
		expect(minion.instances).toHaveLength(5);
		expect(minion.instances![0].current_stamina).toBeUndefined();
		expect(minion.instances![0].conditions).toEqual([]);
		expect(group.creatures[1].instances![0].current_stamina).toBe(40);
	});

	test('missing malice defaults to { value: 0 }; provided malice is kept', () => {
		expect(parseLikePipeline(squad).malice).toEqual({ value: 0 });
		expect(parseLikePipeline(quickStart).malice.value).toBe(5);
	});
});

describe('T-1: split boundary — ref-dependent validation is DEFERRED to resolveRefs (Task 2)', () => {
	test('hero with only a statblock ref parses: string kept, name/max/current left unset', () => {
		const data = parseLikePipeline('heroes:\n  - statblock: "Heroes/Frodo.md"\nenemy_groups: []');
		const hero = data.heroes[0];
		expect(hero.statblock).toBe('Heroes/Frodo.md'); // NOT resolved here
		expect(hero.name).toBeUndefined(); // the name check is deferred
		expect(hero.max_stamina).toBeUndefined(); // the max_stamina check is deferred
		expect(hero.current_stamina).toBeUndefined(); // ?? max_stamina had nothing to fill
		expect(hero.temp_stamina).toBe(0);
		expect(hero.has_taken_turn).toBe(false);
		expect(hero.isHero).toBe(true);
		expect(hero.conditions).toEqual([]);
	});

	test('hero missing name / max_stamina does NOT throw in parse (fires from resolveRefs in Task 2)', () => {
		// Legacy threw "Hero at index 0 is missing the 'name' field." / "...'max_stamina'...".
		expect(() => parseLikePipeline('heroes:\n  - max_stamina: 10\nenemy_groups: []')).not.toThrow();
		expect(() => parseLikePipeline('heroes:\n  - name: Frodo\nenemy_groups: []')).not.toThrow();
	});

	test('creature with statblock ref: instances still materialize (ids), stamina left unset', () => {
		const yaml = [
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    creatures:',
			'      - statblock: "Monsters/Orc.md"',
			'        amount: 2',
		].join('\n');
		const creature = parseLikePipeline(yaml).enemy_groups[0].creatures[0];
		expect(creature.statblock).toBe('Monsters/Orc.md');
		expect(creature.name).toBeUndefined(); // the name check is deferred
		expect(creature.max_stamina).toBeUndefined(); // the max_stamina check is deferred
		expect(creature.isHero).toBe(false);
		expect(creature.instances!.map((i) => i.id)).toEqual([1, 2]);
		expect(creature.instances![0].current_stamina).toBeUndefined(); // Task 2 fills post-merge
		expect(creature.instances![0].temp_stamina).toBe(0);
	});

	test('squad minion with statblock ref: pool stays unset (never NaN) for Task 2 to initialize', () => {
		const yaml = [
			'heroes: []',
			'enemy_groups:',
			'  - name: S',
			'    is_squad: true',
			'    creatures:',
			'      - statblock: "Monsters/Goblin.md"',
			'        amount: 5',
			'        squad_role: minion',
		].join('\n');
		const group = parseLikePipeline(yaml).enemy_groups[0];
		expect(group.minion_stamina_pool).toBeUndefined();
		expect(Number.isNaN(group.minion_stamina_pool as any)).toBe(false);
		expect(group.creatures[0].instances).toHaveLength(5); // condition-only instances exist
	});

	test('creature missing name / max_stamina does NOT throw in parse (deferred)', () => {
		const noName = 'heroes: []\nenemy_groups:\n  - name: G\n    creatures:\n      - {max_stamina: 10, amount: 1}';
		const noMax = 'heroes: []\nenemy_groups:\n  - name: G\n    creatures:\n      - {name: Orc, amount: 1}';
		expect(() => parseLikePipeline(noName)).not.toThrow();
		expect(() => parseLikePipeline(noMax)).not.toThrow();
	});
});

describe('T-1: merge-independent error surface still fires SYNCHRONOUSLY from parse', () => {
	test('non-object input', () => {
		expect(() => parseLikePipeline('just a string')).toThrow('The input must be a YAML object.');
		expect(() => parseLikePipeline('')).toThrow('The input must be a YAML object.'); // parseYaml('') === null
	});

	test('missing heroes / enemy_groups lists', () => {
		expect(() => parseLikePipeline('enemy_groups: []')).toThrow(
			"Invalid data: 'heroes' field is missing or is not a list.",
		);
		expect(() => parseLikePipeline('heroes: []')).toThrow(
			"Invalid data: 'enemy_groups' field is missing or is not a list.",
		);
	});

	test('group shape errors', () => {
		expect(() => parseLikePipeline('heroes: []\nenemy_groups:\n  - creatures: []')).toThrow(
			"Enemy group at index 0 is missing the 'name' field.",
		);
		expect(() => parseLikePipeline('heroes: []\nenemy_groups:\n  - name: G')).toThrow(
			"Enemy group 'G' has an invalid or missing 'creatures' field.",
		);
	});

	test('invalid condition shape for a hero', () => {
		const yaml = ['heroes:', '  - name: Frodo', '    max_stamina: 10', '    conditions:', '      - 5', 'enemy_groups: []'].join('\n');
		expect(() => parseLikePipeline(yaml)).toThrow("Invalid condition format for hero 'Frodo'.");
	});

	const squadYaml = (creatures: string) =>
		['heroes: []', 'enemy_groups:', '  - name: Squad', '    is_squad: true', '    creatures:', creatures].join('\n');

	test('squad-role validation suite (post-#67: only the rules that still have meaning)', () => {
		// SC-183 r3 / GH #67 removed two of the five checks this suite used to assert,
		// because supporting multiple squads in one group IS the issue: the "at most two
		// creatures" and "only one minion creature type" caps are gone (their inversions
		// are pinned in encounter-data.test.ts). What is left is
		// what still has meaning, and it fires synchronously from the split exactly as it
		// always did.
		expect(() => parseLikePipeline(squadYaml('      - {name: A, max_stamina: 4, amount: 1}'))).toThrow(
			"Creature 'A' in squad 'Squad' must have a 'squad_role' of 'minion' or 'captain'.",
		);
		expect(() =>
			parseLikePipeline(squadYaml('      - {name: A, max_stamina: 4, amount: 1, squad_role: boss}')),
		).toThrow("Creature 'A' in squad 'Squad' has an invalid 'squad_role' value.");
		expect(() =>
			parseLikePipeline(squadYaml('      - {name: Cap, max_stamina: 40, amount: 1, squad_role: captain}')),
		).toThrow("Squad 'Squad' must have at least one minion creature.");
		expect(() =>
			parseLikePipeline(
				squadYaml(
					[
						'      - {name: A, max_stamina: 4, amount: 2, squad_role: minion}',
						'      - {name: C, max_stamina: 40, amount: 1, squad_role: captain}',
						'      - {name: D, max_stamina: 40, amount: 1, squad_role: captain}',
					].join('\n'),
				),
			),
		).toThrow("Squad 'Squad' can have at most one captain creature.");
	});

	test('creature amount validation stays in parse (amount is never statblock-sourced)', () => {
		const yaml = "heroes: []\nenemy_groups:\n  - name: G\n    creatures:\n      - {name: Orc, max_stamina: 10, amount: 'two'}";
		expect(() => parseLikePipeline(yaml)).toThrow("Creature 'Orc' in group 'G' has an invalid 'amount' field.");
	});

	// GH #27: a creature without `amount` is one creature, and the filled-in 1 is never written back.
	test('a missing amount defaults to 1 and stays out of the written block', async () => {
		const yaml = 'heroes: []\nenemy_groups:\n  - name: G\n    creatures:\n      - {name: Orc, max_stamina: 10}';
		const model = parseLikePipeline(yaml);
		expect(model.enemy_groups[0].creatures[0].amount).toBe(1);
		expect(model.enemy_groups[0].creatures[0].instances).toHaveLength(1);
		expect(parseYaml(serialize(model)).enemy_groups[0].creatures[0]).not.toHaveProperty('amount');
		await expectRecorded(yaml);
	});

	test('a missing amount on a squad minion defaults to 1 as well', async () => {
		const yaml = [
			'heroes: []',
			'enemy_groups:',
			'  - name: Squad',
			'    is_squad: true',
			'    creatures:',
			'      - {name: Rat, max_stamina: 4, squad_role: minion}',
		].join('\n');
		const model = parseLikePipeline(yaml);
		expect(model.enemy_groups[0].creatures[0].amount).toBe(1);
		expect(model.enemy_groups[0].minion_stamina_pool).toBe(4);
		await expectRecorded(yaml);
	});

	// A bare `amount:` is a declared key, so (like an empty `temp_stamina:`) it gets the default and is written
	// back filled in. expectRecorded's minimal-untouched pin does not apply: the source holds null, the write 1.
	test('a bare `amount:` (null) gets the default and is written back filled in', async () => {
		const yaml = 'heroes: []\nenemy_groups:\n  - name: G\n    creatures:\n      - name: Orc\n        max_stamina: 10\n        amount:';
		const model = parseLikePipeline(yaml);
		expect(model.enemy_groups[0].creatures[0].amount).toBe(1);
		expect(model).toEqual(await recordedMaterialize(yaml));
		expect(parseYaml(serialize(model)).enemy_groups[0].creatures[0].amount).toBe(1);
	});

	test('a missing amount with an instances list keeps every tracked creature', async () => {
		const yaml = [
			'heroes: []',
			'enemy_groups:',
			'  - name: Pack',
			'    creatures:',
			'      - name: Wolf',
			'        max_stamina: 20',
			'        instances:',
			'          - id: 1',
			'            current_stamina: 7',
			'          - id: 2',
			'            current_stamina: 12',
		].join('\n');
		const model = parseLikePipeline(yaml);
		const wolf = model.enemy_groups[0].creatures[0];
		expect(wolf.amount).toBe(2);
		expect(wolf.instances?.map((i) => i.current_stamina)).toEqual([7, 12]);
		await expectRecorded(yaml);
		// A real write (one wolf takes damage) still leaves the filled-in 2 out of the note.
		wolf.instances![0].current_stamina = 3;
		const written = parseYaml(serialize(model)).enemy_groups[0].creatures[0];
		expect(written).not.toHaveProperty('amount');
		expect(written.instances.map((i: { current_stamina: number }) => i.current_stamina)).toEqual([3, 12]);
	});

	test('a missing amount with an empty instances list is one creature, not zero', () => {
		const yaml = 'heroes: []\nenemy_groups:\n  - name: G\n    creatures:\n      - name: Orc\n        max_stamina: 10\n        instances: []';
		const model = parseLikePipeline(yaml);
		expect(model.enemy_groups[0].creatures[0].amount).toBe(1);
		expect(model.enemy_groups[0].creatures[0].instances).toHaveLength(1);
		expect(parseYaml(serialize(model)).enemy_groups[0].creatures[0]).not.toHaveProperty('amount');
	});

	test('a bare `amount:` next to an instances list is written back as the number of instances', () => {
		const yaml = [
			'heroes: []',
			'enemy_groups:',
			'  - name: Pack',
			'    creatures:',
			'      - name: Wolf',
			'        max_stamina: 20',
			'        amount:',
			'        instances:',
			'          - id: 1',
			'          - id: 2',
			'          - id: 3',
		].join('\n');
		const model = parseLikePipeline(yaml);
		expect(model.enemy_groups[0].creatures[0].instances).toHaveLength(3);
		expect(parseYaml(serialize(model)).enemy_groups[0].creatures[0].amount).toBe(3);
	});

	test('a missing amount next to a statblock reference defaults in parse', () => {
		const yaml = 'heroes: []\nenemy_groups:\n  - name: G\n    creatures:\n      - statblock: goblin-runner';
		expect(parseLikePipeline(yaml).enemy_groups[0].creatures[0].amount).toBe(1);
	});

	test('pre-existing instance with a non-numeric id', () => {
		const yaml = [
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    creatures:',
			'      - name: Orc',
			'        max_stamina: 10',
			'        amount: 1',
			'        instances:',
			'          - id: first',
		].join('\n');
		expect(() => parseLikePipeline(yaml)).toThrow(
			"Instance at index 0 of creature 'Orc' in group 'G' is missing or has an invalid 'id' field.",
		);
	});

	test('non-numeric malice value', () => {
		expect(() => parseLikePipeline('heroes: []\nenemy_groups: []\nmalice:\n  value: very high')).toThrow(
			"Invalid data: 'malice.value' must be a number.",
		);
	});
});

describe('SC-195: byte-compat — the new fields never appear on an ordinary squad', () => {
	test('squad.yaml (no With Captain bonus anywhere) never grows minion_stamina_pool_max / captain_bonus_active / with_captain*', async () => {
		const out = serialize(parseLikePipeline(squad));
		expect(out).not.toContain('minion_stamina_pool_max');
		expect(out).not.toContain('captain_bonus_active');
		expect(out).not.toContain('captain_bonus_n'); // fix round: the persisted-N field
		expect(out).not.toContain('with_captain');
		// Fully authored (the legacy writer's bytes), SC-195 added nothing observable either.
		const authored = recordedWriterBytes(squad);
		expect(authored).not.toContain('captain_bonus');
		expect(serialize(parseLikePipeline(authored))).toBe(authored);
	});

	test('a captained squad WITH a Stamina bonus: an untouched serialize adds nothing; a pool write writes the pool unit and is a fixed point', () => {
		const src = [
			'heroes: []',
			'enemy_groups:',
			'  - name: Squad',
			'    is_squad: true',
			'    creatures:',
			'      - {name: Recruit, max_stamina: 9, amount: 6, squad_role: minion, with_captain_stamina: 4}',
			'      - {name: Cap, max_stamina: 30, amount: 1, squad_role: captain}',
			'malice:',
			'  value: 0',
		].join('\n');
		const m1 = parseLikePipeline(src);
		const group = m1.enemy_groups[0];
		const minion = group.creatures[0];
		// A single-squad group keeps the CURRENT pool on the group (the historical
		// back-compat home); the new max/flag fields are per-creature (no back-compat
		// constraint — they never existed before SC-195).
		expect(group.minion_stamina_pool).toBe(78); // (9 + 4) x 6
		expect(minion.minion_stamina_pool_max).toBe(78);
		expect(minion.captain_bonus_active).toBe(true);
		expect(minion.captain_bonus_n).toBe(4); // fix round (M-1): the persisted-N field

		// SC-485: untouched, none of the four derived keys is written; the reload re-derives all of them.
		const s0 = serialize(m1);
		for (const key of ['minion_stamina_pool', 'minion_stamina_pool_max', 'captain_bonus_active', 'captain_bonus_n']) {
			expect(s0).not.toContain(key);
		}
		expect(parseLikePipeline(s0)).toEqual(m1);

		// A pool write (SC-485 pool unit): pool AND the trio come out together, so reload never re-derives the bonus.
		group.minion_stamina_pool = 60;
		const s1 = serialize(m1);
		expect(s1).toContain('minion_stamina_pool: 60');
		expect(s1).toContain('minion_stamina_pool_max: 78');
		expect(s1).toContain('captain_bonus_active: true');
		expect(s1).toContain('captain_bonus_n: 4');
		const m2 = parseLikePipeline(s1);
		expect(m2).toEqual(m1); // reload does NOT re-derive/double-apply the bonus
		expect(serialize(m2)).toBe(s1); // stable second pass
	});
});


test('SC-277: hero, regular creature and minion icon overrides survive serialize and parse', async () => {
	for (const fixture of [midEncounter, squad]) {
		const model = parseLikePipeline(fixture);
		const customized = { key: 'hexed', icon: 'sparkles', duration: 'save-ends' as const };
		model.heroes[0].conditions = [customized];
		for (const group of model.enemy_groups) {
			for (const creature of group.creatures) {
				for (const instance of creature.instances ?? []) instance.conditions = [customized];
			}
		}
		const source = serialize(model);
		const restored = parseLikePipeline(source);
		expect(restored).toEqual(await recordedMaterialize(source));
		expect(restored.heroes[0].conditions?.[0]).toMatchObject(customized);
		for (const group of restored.enemy_groups) {
			for (const creature of group.creatures) {
				for (const instance of creature.instances ?? []) expect(instance.conditions?.[0]).toMatchObject(customized);
			}
		}
	}
});

describe('SC-377: the optional encounter title (`name`)', () => {
	const base = 'heroes:\n  - name: A\n    max_stamina: 10\nenemy_groups: []\nmalice:\n  value: 1\n';

	test('an authored name survives parse -> serialize, written FIRST, and re-parses to the same model', () => {
		const model = parseLikePipeline(`${base}name: "Ambush at the Ford"\n`);
		expect(model.name).toBe('Ambush at the Ford');
		const out = serialize(model);
		expect(out.startsWith('name: Ambush at the Ford\nheroes:')).toBe(true);
		expect(parseLikePipeline(out)).toEqual(model);
	});

	test('a title set after parse (the in-card editor) is also written first; clearing it restores the exact untitled bytes', () => {
		const untitled = serialize(parseLikePipeline(base));
		const model = parseLikePipeline(base);
		model.name = 'Late Title';
		expect(serialize(model).startsWith('name: Late Title\nheroes:')).toBe(true);
		delete model.name;
		expect(serialize(model)).toBe(untitled);
	});

	test('a bare `name:` (null) is "no title"; a list or mapping name is rejected from parse', () => {
		const nullName = parseLikePipeline(`name:\n${base}`);
		expect('name' in nullName).toBe(false);
		expect(() => parseLikePipeline(`name: [a]\n${base}`)).toThrow("Invalid data: 'name' must be text.");
		expect(() => parseLikePipeline(`name: {a: 1}\n${base}`)).toThrow("Invalid data: 'name' must be text.");
	});

	test.each([
		['1984', '1984'],
		['true', 'true'],
		['3.5', '3.5'],
	])('a hand-authored scalar `name: %s` is coerced to the text "%s" instead of breaking the tracker', (written, expected) => {
		const model = parseLikePipeline(`name: ${written}\n${base}`);
		expect(model.name).toBe(expected);
		// and it round-trips as text (the serializer quotes what YAML would otherwise re-read as a number)
		expect(parseLikePipeline(serialize(model)).name).toBe(expected);
	});

	test('Reset Encounter State leaves the title alone (authored text, not runtime state)', () => {
		const model = parseLikePipeline(`${base}name: Keep Me\n`);
		resetEncounter(model);
		expect(model.name).toBe('Keep Me');
	});
});

// GH #238: two same-named squads in one group.
describe('GH #238: same-named squads through a write', () => {
	const source = (captain: string) => [
		'heroes: []',
		'enemy_groups:',
		'  - name: G',
		'    is_squad: true',
		'    creatures:',
		`      - {name: Flow, max_stamina: 3, amount: 4, squad_role: minion, with_captain_stamina: 2}`,
		`      - {name: Flow, max_stamina: 3, amount: 4, squad_role: minion, with_captain_stamina: 2}`,
		`      - {name: Cap, max_stamina: 40, amount: 1, ${captain}}`,
	].join('\n');

	// The live parse builds each captained pool with its bonus: (3 + 2) x 4 = 20, or 12 without a captain.
	const pools = (group: EncounterData['enemy_groups'][0]) => group.creatures.slice(0, 2).map((c) => minionPoolOf(group, c));

	test.each([0, 1])('a captain promoted onto squad %i reads back onto that squad only', (index) => {
		const model = parseLikePipeline(source('squad_role: attached'));
		const group = model.enemy_groups[0];
		changeCaptain(group, group.creatures[index], () => promoteCaptain(group, group.creatures[2], group.creatures[index]));
		const again = parseLikePipeline(serialize(model)).enemy_groups[0];
		expect(squadsOfCaptain(again, again.creatures[2])).toEqual([again.creatures[index]]);
		expect(again.creatures.filter((c) => c.squad_id !== undefined)).toEqual([again.creatures[index]]);
		expect(pools(again)).toEqual([0, 1].map((i) => (i === index ? 20 : 12))); // (3 + 2) x 4 with the captain, 3 x 4 without
	});

	test('a note saved by a released version (plain name, bonus on both squads) is written back byte for byte', () => {
		// what 7.0.6 writes for this tracker, copied from its output
		const saved = [
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    is_squad: true',
			'    creatures:',
			'      - name: Flow',
			'        max_stamina: 3',
			'        amount: 4',
			'        squad_role: minion',
			'        with_captain_stamina: 2',
			'        minion_stamina_pool: 17',
			'        minion_stamina_pool_max: 20',
			'        captain_bonus_active: true',
			'        captain_bonus_n: 2',
			'      - name: Flow',
			'        max_stamina: 3',
			'        amount: 4',
			'        squad_role: minion',
			'        with_captain_stamina: 2',
			'        minion_stamina_pool: 17',
			'        minion_stamina_pool_max: 20',
			'        captain_bonus_active: true',
			'        captain_bonus_n: 2',
			'      - name: Cap',
			'        max_stamina: 40',
			'        amount: 1',
			'        squad_role: captain',
			'        captain_of: Flow',
		].join('\n');
		const model = parseLikePipeline(saved);
		const group = model.enemy_groups[0];
		expect(squadsOfCaptain(group, group.creatures[2])).toEqual(group.creatures.slice(0, 2));
		expect(group.creatures.slice(0, 2).map((c) => [c.minion_stamina_pool, c.minion_stamina_pool_max])).toEqual([[17, 20], [17, 20]]);
		expect(serialize(model)).toBe(saved);
	});

	test('a captain who led both squads and is put on one: the other loses the bonus', () => {
		const group = parseLikePipeline(source('squad_role: captain, captain_of: Flow')).enemy_groups[0];
		const [, second, cap] = group.creatures;
		expect(pools(group)).toEqual([20, 20]);
		changeCaptain(group, second, () => promoteCaptain(group, cap, second));
		expect(squadsOfCaptain(group, cap)).toEqual([second]);
		expect(pools(group)).toEqual([12, 20]);
	});

	test('relieving a captain who led both squads takes the bonus from both', () => {
		const group = parseLikePipeline(source('squad_role: captain, captain_of: Flow')).enemy_groups[0];
		const [first, , cap] = group.creatures;
		changeCaptain(group, first, () => relieveCaptain(cap));
		expect(pools(group)).toEqual([12, 12]);
	});

	test('someone else made captain of one of the two: the old captain leaves both, and it reads back that way', () => {
		const model = parseLikePipeline(source('squad_role: captain, captain_of: Flow') + '\n      - {name: Second, max_stamina: 40, amount: 1, squad_role: attached}');
		const [, second, , other] = model.enemy_groups[0].creatures;
		changeCaptain(model.enemy_groups[0], second, () => promoteCaptain(model.enemy_groups[0], other, second));
		const again = parseLikePipeline(serialize(model)).enemy_groups[0];
		expect(again.creatures.slice(2).map((c) => [c.name, c.squad_role, c.captain_of])).toEqual([['Cap', 'attached', undefined], ['Second', 'captain', 'flow-2']]);
		expect(pools(again)).toEqual([12, 20]);
	});

	test.each([['raised', 3], ['removed', undefined]])('the bonus in the note was %s after it was added: leaving a squad takes off what was added', (_what, now) => {
		const group = parseLikePipeline(source('squad_role: captain, captain_of: Flow')).enemy_groups[0];
		const [first, second, cap] = group.creatures;
		first.with_captain_stamina = now;
		changeCaptain(group, second, () => promoteCaptain(group, cap, second));
		expect(pools(group)).toEqual([12, 20]);
	});

	test('a new captain for the second squad adds no bonus to the first, whose captain stays and whose pool was saved without one', () => {
		const text = source('squad_role: captain, captain_of: a')
			.replace('minion, with', 'minion, squad_id: a, minion_stamina_pool: 12, with') // the first squad, from before the bonus existed
			+ '\n      - {name: Second, max_stamina: 40, amount: 1, squad_role: attached}';
		const group = parseLikePipeline(text).enemy_groups[0];
		const [, second, , other] = group.creatures;
		expect(pools(group)).toEqual([12, 12]);
		changeCaptain(group, second, () => promoteCaptain(group, other, second));
		expect(squadsOfCaptain(group, group.creatures[2])).toEqual([group.creatures[0]]);
		expect(pools(group)).toEqual([12, 20]);
	});
});
