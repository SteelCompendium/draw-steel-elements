// SC-393 — the initiative tracker's model reads Stamina one way and never lets NaN in.
//
// parse + resolveInitiativeRefs are run exactly as the pipeline runs them, on a fake vault holding bare-path statblock notes shaped like the
// compendium's (`stamina: = yours`, `stamina: 6 | 6 | 6`, `metadata.scc`). What is pinned, per Scott's ruling (2026-12-10):
//   item 1  a creature that belongs to a hero is refused in an Enemy group (by SCC code), and nothing about it moves or is written;
//   item 3  a hero with text stamina is "Stamina not set" (no throw, no NaN), and Set max Stamina writes ONLY `max_stamina:`;
//   item 4  `N | N | N` is N per minion (a squad of three gets a pool of 3 x N);
//   item 5  a hand-typed `max_stamina: 0` is "not set", and the author's 0 is written back untouched;
//   item 6  `.nan` already in a note is repaired on load, rewriting only the corrupted keys;
//   and: an explicit max beats the statblock (== null, not falsy), a quoted "60" is accepted.
import { parseYaml, App } from '../../mocks/obsidian';
import { createReferenceService } from '../../../src/framework/seams/refs';
import type { ReferenceService } from '../../../src/framework/seams/refs';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { parse, serialize, setMaxStamina, staminaNotSetOf, refusalOf, liveCreatures, minionPoolOf } from '../../../src/elements/initiative/model';
import type { EncounterData } from '../../../src/elements/initiative/model';
import { resolveInitiativeRefs } from '../../../src/elements/initiative/resolveRefs';

const dsNote = (lines: string[]): string => ['```ds-statblock', ...lines, '```'].join('\n');

function makeEnv(): { app: App; refs: ReferenceService } {
	const app = new App();
	const refs = createReferenceService(app as any, DEFAULT_SETTINGS);
	// Shaped like the compendium's own notes: `stamina` is text, `metadata.scc` names the statblock's code.
	const sb = (name: string, stamina: string, scc?: string): string =>
		dsNote([`name: ${name}`, `stamina: ${stamina}`, ...(scc ? ['metadata:', `  scc: ${scc}`] : [])]);
	app.vault.setFile('Wolf.md', sb('Wolf', '= yours', 'mcdm.beastheart.v1/monster.companion.beastheart.statblock/wolf'));
	app.vault.setFile('Bear.md', sb('Bear', '= yours', 'mcdm.beastheart.v1/monster.companion.beastheart.statblock/bear'));
	app.vault.setFile('Aspect.md', sb('Demon Lords Aspect', 'SPECIAL', 'mcdm.summoner.v1/monster.champion.summoner.demon.statblock/aspect'));
	app.vault.setFile('Violent.md', sb('Violent', '"30"', 'mcdm.monsters.v1/monster.retainer.statblock/violent'));
	app.vault.setFile('Earth.md', sb('Source of Earth', '"22"', 'mcdm.heroes.v1/monster.summon.elementalist.statblock/source-of-earth'));
	app.vault.setFile('Gorrre.md', sb('Gorrre', '17 | 17', 'mcdm.summoner.v1/monster.minion.summoner.fey.statblock/gorrre'));
	app.vault.setFile('Mournling.md', sb('Ceaseless Mournling', '6 | 6 | 6', 'mcdm.summoner.v1/monster.rival.2nd-echelon.summoner.minion.statblock/ceaseless-mournling'));
	app.vault.setFile('Ogre.md', sb('Ogre', '"60"', 'mcdm.monsters.v1/monster.ogre.statblock/ogre'));
	app.vault.setFile('Homebrew.md', sb('Homebrew', 'lots'));
	return { app, refs };
}

const load = async (source: string, refs: ReferenceService): Promise<EncounterData> =>
	resolveInitiativeRefs(parse(parseYaml(source), source), refs);

describe('SC-393 item 1: a creature that belongs to a hero is refused in an Enemy group', () => {
	test.each([
		['Wolf', "Wolf is a beastheart companion. It belongs to a hero, so it can't be an enemy. Move it under heroes."],
		['Aspect', "Demon Lords Aspect is a summoner champion. It belongs to a hero, so it can't be an enemy. Move it under heroes."],
		['Violent', "Violent is a retainer. It belongs to a hero, so it can't be an enemy. Move it under heroes."],
		['Earth', "Source of Earth is a summon. It belongs to a hero, so it can't be an enemy. Move it under heroes."],
		['Gorrre', "Gorrre is a summoner minion. It belongs to a hero, so it can't be an enemy. Summoner minions can't be tracked yet."],
	])('%s: refused with the plain message, and no error', async (note, message) => {
		const { refs } = makeEnv();
		const source = `heroes: []\nenemy_groups:\n  - name: Pack\n    creatures:\n      - statblock: ${note}\n        amount: 1\n`;
		const model = await load(source, refs);
		expect(refusalOf(model.enemy_groups[0].creatures[0])).toBe(message);
	});

	test('the Rival Summoner\'s summons (monster.rival.*), an ordinary monster and an inline creature run as enemies', async () => {
		const { refs } = makeEnv();
		const source = `heroes: []
enemy_groups:
  - name: Rival
    creatures:
      - statblock: Mournling
        amount: 1
      - statblock: Ogre
        amount: 1
      - name: Homebrew goblin
        max_stamina: 7
        amount: 1
`;
		const model = await load(source, refs);
		expect(model.enemy_groups[0].creatures.map((c) => refusalOf(c))).toEqual([undefined, undefined, undefined]);
	});

	test('a refused row is never written to or filled: the note round-trips byte-identical, and the numbers are untouched', async () => {
		const { refs } = makeEnv();
		const source = `heroes: []
enemy_groups:
  - name: Pack
    creatures:
      - statblock: Wolf
        amount: 2
      - statblock: Gorrre
        amount: 3`;
		const model = await load(source, refs);
		const [wolf, gorrre] = model.enemy_groups[0].creatures;
		expect([wolf.max_stamina, gorrre.max_stamina]).toEqual([undefined, undefined]);
		expect(wolf.instances?.map((i) => i.current_stamina)).toEqual([undefined, undefined]);
		expect(serialize(model)).toBe(source);
	});

	test('in a group that is not a squad only the refused creature is set aside; a squad with a refused creature runs none of its creatures', async () => {
		const { refs } = makeEnv();
		const mixed = await load(
			`heroes: []\nenemy_groups:\n  - name: Mixed\n    creatures:\n      - statblock: Wolf\n        amount: 1\n      - statblock: Ogre\n        amount: 2\n`,
			refs,
		);
		expect(liveCreatures(mixed.enemy_groups[0]).map((c) => c.name)).toEqual(['Ogre']);
		const squad = await load(
			`heroes: []\nenemy_groups:\n  - name: Squad\n    is_squad: true\n    creatures:\n      - statblock: Gorrre\n        amount: 2\n        squad_role: minion\n      - name: Captain\n        max_stamina: 40\n        amount: 1\n        squad_role: captain\n`,
			refs,
		);
		expect(liveCreatures(squad.enemy_groups[0])).toEqual([]);
	});

	test('a hero-side statblock listed under heroes is fine: it is the right place', async () => {
		const { refs } = makeEnv();
		const model = await load(`heroes:\n  - statblock: Violent\nenemy_groups: []\n`, refs);
		expect(model.heroes[0].max_stamina).toBe(30);
		expect(staminaNotSetOf(model.heroes[0])).toBeUndefined();
	});
});

describe('SC-393 item 3: text stamina is "Stamina not set", never NaN', () => {
	const WOLF = `heroes:
  - statblock: Wolf
  - name: Kaela
    max_stamina: 40
enemy_groups: []`;

	test('a companion in the Heroes list loads without an error, with no maximum, quoting the statblock', async () => {
		const { refs } = makeEnv();
		const model = await load(WOLF, refs);
		const wolf = model.heroes[0];
		expect(wolf.name).toBe('Wolf');
		expect(wolf.max_stamina).toBeUndefined();
		expect(wolf.current_stamina).toBeUndefined();
		expect(staminaNotSetOf(wolf)).toEqual({ text: '= yours' });
		expect(staminaNotSetOf(model.heroes[1])).toBeUndefined();
		// Nothing about "not set" reaches the note: a write after any other edit has no NaN, no 0, no new key.
		model.heroes[1].has_taken_turn = true;
		const written = serialize(model);
		expect(written).not.toMatch(/nan|inf/i);
		expect(written).toBe(WOLF.replace('    max_stamina: 40', '    max_stamina: 40\n    has_taken_turn: true'));
	});

	test('Set max Stamina writes ONLY max_stamina onto that entry; the other text-stamina entry stays unset (no cross-talk)', async () => {
		const { refs } = makeEnv();
		const source = `heroes:
  - statblock: Wolf
  - statblock: Bear
enemy_groups: []`;
		const model = await load(source, refs);
		setMaxStamina(model.heroes[0], 40);
		expect(model.heroes[0]).toMatchObject({ max_stamina: 40, current_stamina: 40 });
		expect(staminaNotSetOf(model.heroes[0])).toBeUndefined();
		expect(staminaNotSetOf(model.heroes[1])).toEqual({ text: '= yours' });
		expect(model.heroes[1].max_stamina).toBeUndefined();
		expect(serialize(model)).toBe(`heroes:\n  - statblock: Wolf\n    max_stamina: 40\n  - statblock: Bear\nenemy_groups: []`);
	});

	test('Set max Stamina keeps what the author already wrote on the entry (a hand-edited field, a condition, a current Stamina)', async () => {
		const { refs } = makeEnv();
		const source = `heroes:
  - statblock: Wolf
    image: wolf.png
    current_stamina: 12
    conditions:
      - grabbed
enemy_groups: []`;
		const model = await load(source, refs);
		setMaxStamina(model.heroes[0], 30);
		const out = serialize(model);
		// The key lands at the end of the entry, where the tracker appends every key a merge or a write adds.
		expect(out).toBe(source.replace('enemy_groups: []', '    max_stamina: 30\nenemy_groups: []'));
		expect(model.heroes[0].current_stamina).toBe(12);
	});

	test('Set max Stamina refuses anything but a whole number above 0', async () => {
		const { refs } = makeEnv();
		const model = await load(WOLF, refs);
		for (const bad of [0, -3, 2.5, NaN, Infinity]) expect(() => setMaxStamina(model.heroes[0], bad)).toThrow(RangeError);
		expect(staminaNotSetOf(model.heroes[0])).toBeDefined();
	});

	test('on an enemy: a statblock whose text is not N | N is "not set" too, and Set max Stamina writes onto that group entry only', async () => {
		const { refs } = makeEnv();
		const source = `heroes: []
enemy_groups:
  - name: Odd
    creatures:
      - statblock: Homebrew
        amount: 2
      - statblock: Ogre
        amount: 1`;
		const model = await load(source, refs);
		const [odd, ogre] = model.enemy_groups[0].creatures;
		expect(staminaNotSetOf(odd)).toEqual({ text: 'lots' });
		expect(staminaNotSetOf(ogre)).toBeUndefined();
		expect(ogre.max_stamina).toBe(60);
		setMaxStamina(odd, 25, model.enemy_groups[0]);
		expect(odd.instances?.map((i) => i.current_stamina)).toEqual([25, 25]);
		expect(serialize(model)).toBe(source.replace('        amount: 2\n', '        amount: 2\n        max_stamina: 25\n'));
	});
});

describe('SC-393 item 4: N | N | N is N per minion', () => {
	test('a squad of three Ceaseless Mournlings (6 | 6 | 6) has a pool of 18, per-minion 6, and is not "not set"', async () => {
		const { refs } = makeEnv();
		const model = await load(
			`heroes: []\nenemy_groups:\n  - name: Echoes\n    is_squad: true\n    creatures:\n      - statblock: Mournling\n        amount: 3\n        squad_role: minion\n`,
			refs,
		);
		const group = model.enemy_groups[0];
		const minion = group.creatures[0];
		expect(minion.max_stamina).toBe(6);
		expect(minionPoolOf(group, minion)).toBe(18);
		expect(staminaNotSetOf(minion)).toBeUndefined();
		expect(refusalOf(minion)).toBeUndefined();
	});
});

describe('SC-393 item 5: a hand-typed max_stamina: 0 is "not set"', () => {
	const ZERO = `heroes:
  - name: Ash
    max_stamina: 0
enemy_groups: []`;

	test('it is "not set" (no quote), not a Dying hero at 0; the author\'s 0 is written back as it was', async () => {
		const { refs } = makeEnv();
		const model = await load(ZERO, refs);
		expect(model.heroes[0].max_stamina).toBeUndefined();
		expect(staminaNotSetOf(model.heroes[0])).toEqual({});
		model.heroes[0].has_taken_turn = true;
		expect(serialize(model)).toBe(ZERO.replace('    max_stamina: 0', '    max_stamina: 0\n    has_taken_turn: true'));
	});

	test('with a statblock that has a real number, the 0 no longer shadows it', async () => {
		const { refs } = makeEnv();
		const model = await load(`heroes:\n  - statblock: Ogre\n    max_stamina: 0\nenemy_groups: []\n`, refs);
		expect(model.heroes[0].max_stamina).toBe(60);
		expect(staminaNotSetOf(model.heroes[0])).toBeUndefined();
	});

	test('an explicit maximum beats the statblock, a quoted "60" is accepted as 60, and a missing one with no statblock still errors', async () => {
		const { refs } = makeEnv();
		const model = await load(`heroes:\n  - statblock: Ogre\n    max_stamina: 5\n  - name: Quoted\n    max_stamina: "60"\nenemy_groups: []\n`, refs);
		expect(model.heroes.map((h) => h.max_stamina)).toEqual([5, 60]);
		await expect(load(`heroes:\n  - name: Nobody\nenemy_groups: []\n`, refs)).rejects.toThrow("Hero 'Nobody' is missing or has an invalid 'max_stamina' field.");
		await expect(load(`heroes:\n  - name: Odd\n    max_stamina: lots\nenemy_groups: []\n`, refs)).rejects.toThrow("Hero 'Odd' is missing or has an invalid 'max_stamina' field.");
	});
});

describe('SC-393 item 6: .nan already in a note is repaired on load, and only those keys are rewritten', () => {
	test('a block the old bug corrupted shows real numbers, and the next write changes only the corrupted keys', async () => {
		const { refs } = makeEnv();
		const source = `heroes:
  - name: Ash
    max_stamina: 20
    current_stamina: .nan
    image: ash.png
enemy_groups:
  - name: Ogres
    is_squad: true
    minion_stamina_pool: .nan
    creatures:
      - name: Ogre
        max_stamina: 10
        amount: 2
        squad_role: minion
        minion_stamina_pool_max: .nan
  - name: Solo
    creatures:
      - name: Boss
        max_stamina: 50
        amount: 1
        instances:
          - id: 1
            current_stamina: .nan
            note: keep me`;
		const model = await load(source, refs);
		expect(model.heroes[0].current_stamina).toBe(20);
		const squad = model.enemy_groups[0];
		expect(minionPoolOf(squad, squad.creatures[0])).toBe(20);
		expect(model.enemy_groups[1].creatures[0].instances?.[0].current_stamina).toBe(50);
		const out = serialize(model);
		expect(out).not.toMatch(/nan/i);
		// Every corrupted key is rewritten with its real number; every other line is exactly as the author wrote it.
		expect(out.split('\n')).toEqual(
			source
				.replace('current_stamina: .nan\n    image', 'current_stamina: 20\n    image')
				.replace('minion_stamina_pool: .nan', 'minion_stamina_pool: 20')
				.replace('        minion_stamina_pool_max: .nan\n', '')
				.replace('current_stamina: .nan\n            note', 'current_stamina: 50\n            note')
				.split('\n'),
		);
	});

	test('a corrupted max_stamina with a statblock that has a number is filled from it; with none, the entry is "not set", not NaN', async () => {
		const { refs } = makeEnv();
		const model = await load(`heroes:\n  - statblock: Ogre\n    max_stamina: .nan\n  - name: Bare\n    max_stamina: .nan\nenemy_groups: []\n`, refs);
		expect(model.heroes[0].max_stamina).toBe(60);
		expect(model.heroes[1].max_stamina).toBeUndefined();
		expect(staminaNotSetOf(model.heroes[1])).toEqual({});
		expect(serialize(model)).not.toMatch(/nan/i);
	});
});
