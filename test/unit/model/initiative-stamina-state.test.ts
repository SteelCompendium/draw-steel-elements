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
import { parse, serialize, setMaxStamina, staminaNotSetOf, refusalOf, liveCreatures, minionPoolOf, advanceRound, resetRound, resetEncounter } from '../../../src/elements/initiative/model';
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
	app.vault.setFile('ZeroNum.md', dsNote(['name: ZeroNum', 'stamina: 0']));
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
		[
			'Gorrre',
			"Gorrre is a summoner minion. It belongs to a hero, so it can't be an enemy. Summoner minions can't be tracked on the hero side yet. To use it as an enemy, give it its own max_stamina.",
		],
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

	test('only the refused creature is set aside, in a plain group and in a squad (the captain keeps running)', async () => {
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
		// Scott's item 1: "refuse just that row". The captain keeps running as it would alone.
		expect(liveCreatures(squad.enemy_groups[0]).map((c) => c.name)).toEqual(['Captain']);
	});

	test('a hero-side statblock listed under heroes is fine: it is the right place', async () => {
		const { refs } = makeEnv();
		const model = await load(`heroes:\n  - statblock: Violent\nenemy_groups: []\n`, refs);
		expect(model.heroes[0].max_stamina).toBe(30);
		expect(staminaNotSetOf(model.heroes[0])).toBeUndefined();
	});
});

describe('SC-733: a summoner minion with its own max_stamina is a converted enemy', () => {
	const group = (creatureLines: string, extra = ''): string =>
		`heroes: []\nenemy_groups:\n  - name: Squad\n    is_squad: true\n    creatures:\n${creatureLines}${extra}`;
	const GORRRE = (max: string): string => `      - statblock: Gorrre\n        max_stamina: ${max}\n        amount: 4\n        squad_role: minion\n`;

	test.each([['10'], ['"10"']])('max_stamina: %s is accepted: not refused, the squad pool is max x amount = 40, and the note is not touched', async (max) => {
		const { refs } = makeEnv();
		const source = group(GORRRE(max));
		const model = await load(source, refs);
		const squad = model.enemy_groups[0];
		const gorrre = squad.creatures[0];
		expect(refusalOf(gorrre)).toBeUndefined();
		expect(staminaNotSetOf(gorrre)).toBeUndefined();
		expect(gorrre.max_stamina).toBe(10); // the authored value wins over the statblock's 17
		expect(minionPoolOf(squad, gorrre)).toBe(40);
		expect(liveCreatures(squad)).toHaveLength(1);
	});

	test('a converted minion behaves as any enemy minion: the captain bonus is applied to the pool, even beside a second minion entry (deferred pool)', async () => {
		const { refs } = makeEnv();
		const source = group(
			`${GORRRE('10').replace('squad_role: minion', 'squad_role: minion\n        with_captain_stamina: 2')}      - statblock: Ogre\n        amount: 1\n        squad_role: minion\n      - name: Rival Summoner\n        max_stamina: 60\n        amount: 1\n        squad_role: captain\n`,
		);
		const model = await load(source, refs);
		const squad = model.enemy_groups[0];
		const [gorrre, ogre] = squad.creatures;
		expect([refusalOf(gorrre), refusalOf(ogre)]).toEqual([undefined, undefined]);
		expect(minionPoolOf(squad, gorrre)).toBe(48); // (10 + 2) x 4, a captain is attached
		expect(gorrre.captain_bonus_active).toBe(true);
		expect(minionPoolOf(squad, ogre)).toBe(60);
	});

	test('a retainer summoner minion (monster.retainer.summoner.minion.*) is a summoner-minion kind too, so it is lifted the same way', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('RetMinion.md', dsNote(['name: Ret Gorrre', 'stamina: 5 | 5', 'metadata:', '  scc: mcdm.summoner.v1/monster.retainer.summoner.minion.statblock/gorrre']));
		const mk = (max: string): string => group(`      - statblock: RetMinion\n${max}        amount: 2\n        squad_role: minion\n`);
		const lifted = await load(mk('        max_stamina: 8\n'), refs);
		expect(refusalOf(lifted.enemy_groups[0].creatures[0])).toBeUndefined();
		expect(minionPoolOf(lifted.enemy_groups[0], lifted.enemy_groups[0].creatures[0])).toBe(16);
		const refused = await load(mk(''), refs);
		expect(refusalOf(refused.enemy_groups[0].creatures[0])).toContain('is a summoner minion.');
	});

	test.each([['0'], ['-3'], ['60.5'], ['"60.5"'], ['= yours'], ['5 | 6'], ['.nan'], ['lots']])(
		'max_stamina: %s is "not set" to the reader, so the minion is still refused with the hint, and the note is byte-identical',
		async (max) => {
			const { refs } = makeEnv();
			const source = group(GORRRE(max)).replace(/\n$/, '');
			const model = await load(source, refs);
			const gorrre = model.enemy_groups[0].creatures[0];
			expect(refusalOf(gorrre)).toBe(
				"Gorrre is a summoner minion. It belongs to a hero, so it can't be an enemy. Summoner minions can't be tracked on the hero side yet. To use it as an enemy, give it its own max_stamina.",
			);
			expect(liveCreatures(model.enemy_groups[0])).toEqual([]);
			expect(serialize(model)).toBe(source);
		},
	);

	test.each([['Wolf', 'a beastheart companion'], ['Aspect', 'a summoner champion'], ['Violent', 'a retainer'], ['Earth', 'a summon']])(
		'%s with its own max_stamina is STILL refused: only summoner minions are lifted',
		async (note, kind) => {
			const { refs } = makeEnv();
			const source = `heroes: []\nenemy_groups:\n  - name: Pack\n    creatures:\n      - statblock: ${note}\n        max_stamina: 40\n        amount: 1`;
			const model = await load(source, refs);
			const creature = model.enemy_groups[0].creatures[0];
			expect(refusalOf(creature)).toContain(`is ${kind}.`);
			expect(refusalOf(creature)).not.toContain('max_stamina');
			expect(serialize(model)).toBe(source);
		},
	);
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
		expect(staminaNotSetOf(wolf)).toEqual({ text: '= yours', source: 'statblock' });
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
		expect(staminaNotSetOf(model.heroes[1])).toEqual({ text: '= yours', source: 'statblock' });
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
		expect(staminaNotSetOf(odd)).toEqual({ text: 'lots', source: 'statblock' });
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

	test('it is "not set" (quoting the 0), not a Dying hero at 0; the author\'s 0 is written back as it was', async () => {
		const { refs } = makeEnv();
		const model = await load(ZERO, refs);
		expect(model.heroes[0].max_stamina).toBeUndefined();
		expect(staminaNotSetOf(model.heroes[0])).toEqual({ text: '0', source: 'note' });
		model.heroes[0].has_taken_turn = true;
		expect(serialize(model)).toBe(ZERO.replace('    max_stamina: 0', '    max_stamina: 0\n    has_taken_turn: true'));
	});

	test('with a statblock that has a real number, the 0 no longer shadows it', async () => {
		const { refs } = makeEnv();
		const model = await load(`heroes:\n  - statblock: Ogre\n    max_stamina: 0\nenemy_groups: []\n`, refs);
		expect(model.heroes[0].max_stamina).toBe(60);
		expect(staminaNotSetOf(model.heroes[0])).toBeUndefined();
	});

	test('an explicit maximum beats the statblock, a quoted "60" is accepted as 60, text is "not set", and a missing one with no statblock still errors', async () => {
		const { refs } = makeEnv();
		const model = await load(`heroes:\n  - statblock: Ogre\n    max_stamina: 5\n  - name: Quoted\n    max_stamina: "60"\nenemy_groups: []\n`, refs);
		expect(model.heroes.map((h) => h.max_stamina)).toEqual([5, 60]);
		await expect(load(`heroes:\n  - name: Nobody\nenemy_groups: []\n`, refs)).rejects.toThrow("Hero 'Nobody' is missing or has an invalid 'max_stamina' field.");
		// Text is not an error card any more: it is "not set", with the author's words quoted.
		const odd = await load(`heroes:\n  - name: Odd\n    max_stamina: lots\nenemy_groups: []\n`, refs);
		expect(staminaNotSetOf(odd.heroes[0])).toEqual({ text: 'lots', source: 'note' });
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
		expect(staminaNotSetOf(model.heroes[1])).toEqual({}); // `.nan` is damage, not words: nothing to quote
		expect(serialize(model)).not.toMatch(/nan/i);
	});
});

describe('SC-393 r5 LOW-1: Advance round, Reset turns and Reset encounter never change a refused entry', () => {
	// A note written before the refusal existed: a retainer (real numbers, it worked then) mid-fight in an Enemy group, beside live ones.
	const MIDFIGHT = `heroes:
  - name: Kaela
    max_stamina: 40
    has_taken_turn: true
enemy_groups:
  - name: Retainers
    has_taken_turn: true
    creatures:
      - statblock: Violent
        amount: 2
        max_stamina: 30
        instances:
          - id: 1
            current_stamina: 12
            temp_stamina: 0
            conditions:
              - grabbed
            actions:
              main: true
              maneuver: false
              move: false
              triggered: false
          - id: 2
            current_stamina: 30
            temp_stamina: 0
            conditions: []
  - name: Ogres
    has_taken_turn: true
    creatures:
      - name: Ogre
        max_stamina: 60
        amount: 1
        instances:
          - id: 1
            current_stamina: 20
            temp_stamina: 0
            conditions: []
malice:
  value: 3
round: 2`;

	const refusedGroupOf = (model: EncounterData): unknown => parseYaml(serialize(model)).enemy_groups[0];

	test.each([
		['Advance round', advanceRound],
		['Reset turns', resetRound],
		['Reset encounter', resetEncounter],
	])('%s leaves the refused entry exactly as the note had it, and still does its job on the rest', async (_name, action) => {
		const { refs } = makeEnv();
		const model = await load(MIDFIGHT, refs);
		expect(refusalOf(model.enemy_groups[0].creatures[0])).toBeDefined();
		const before = parseYaml(MIDFIGHT).enemy_groups[0];
		action(model);
		expect(refusedGroupOf(model)).toEqual(before);
		// The live entries did change (the action is not a no-op): the hero's turn is cleared and the Ogre's group turn too.
		const after = parseYaml(serialize(model));
		expect(after.heroes[0].has_taken_turn).toBeFalsy();
		expect(after.enemy_groups[1].has_taken_turn).toBeFalsy();
	});

	test('Reset encounter still resets a live creature next to a refused one in the same group', async () => {
		const { refs } = makeEnv();
		const source = `heroes: []
enemy_groups:
  - name: Mixed
    has_taken_turn: true
    creatures:
      - statblock: Violent
        amount: 1
        instances:
          - id: 1
            current_stamina: 12
      - name: Ogre
        max_stamina: 60
        amount: 1
        instances:
          - id: 1
            current_stamina: 20
malice:
  value: 0`;
		const model = await load(source, refs);
		resetEncounter(model);
		const out = parseYaml(serialize(model));
		expect(out.enemy_groups[0].creatures[0].instances).toEqual([{ id: 1, current_stamina: 12 }]);
		expect(out.enemy_groups[0].creatures[1].instances).toBeUndefined();
	});
});

describe('SC-393 r5 LOW-3: what an author wrote as max_stamina, through parse and resolveRefs', () => {
	// One rule: a finite positive integer, as a number or a string, is the maximum. Every other value is "not set" with its words quoted
	// (never the error card); '' and null are absent, so the statblock supplies it.
	test.each<[string, number | { text: string }]>([
		['60', 60],
		['"60"', 60],
		['1e3', 1000],
		['"1e3"', 1000],
		['0', { text: '0' }],
		['"0"', { text: '0' }],
		['-3', { text: '-3' }],
		['"-3"', { text: '-3' }],
		['60.5', { text: '60.5' }],
		['"60.5"', { text: '60.5' }],
		['"5 | 6"', { text: '5 | 6' }],
		['"lots"', { text: 'lots' }],
	])('max_stamina: %s', async (written, expected) => {
		const { refs } = makeEnv();
		const model = await load(`heroes:\n  - name: Ash\n    max_stamina: ${written}\nenemy_groups: []\n`, refs);
		const hero = model.heroes[0];
		if (typeof expected === 'number') {
			expect(hero.max_stamina).toBe(expected);
			expect(staminaNotSetOf(hero)).toBeUndefined();
		} else {
			expect(hero.max_stamina).toBeUndefined();
			expect(staminaNotSetOf(hero)).toEqual({ text: expected.text, source: 'note' });
			// the author's own words survive a write
			hero.has_taken_turn = true;
			expect(serialize(model).replace(/["']/g, '')).toContain(`max_stamina: ${written.replace(/"/g, '')}`);
		}
	});

	test.each(['.inf', '-.inf', '.nan'])('max_stamina: %s is "not set" with nothing to quote, and the damage is not written back', async (written) => {
		const { refs } = makeEnv();
		const model = await load(`heroes:\n  - name: Ash\n    max_stamina: ${written}\nenemy_groups: []\n`, refs);
		expect(staminaNotSetOf(model.heroes[0])).toEqual({});
		expect(serialize(model)).not.toMatch(/nan|inf/i);
	});

	test("'' and null are absent: the statblock supplies the maximum, and with no statblock it is the usual 'missing' error", async () => {
		const { refs } = makeEnv();
		for (const written of ['""', 'null', '']) {
			const model = await load(`heroes:\n  - statblock: Violent\n    max_stamina: ${written}\nenemy_groups: []\n`, refs);
			expect(model.heroes[0].max_stamina).toBe(30);
			await expect(load(`heroes:\n  - name: Nobody\n    max_stamina: ${written}\nenemy_groups: []\n`, refs)).rejects.toThrow(
				"Hero 'Nobody' is missing or has an invalid 'max_stamina' field.",
			);
		}
	});

	test('a statblock whose stamina is the number 0 is "not set" quoting "0", like the text "0" (it used to be an error card)', async () => {
		const { refs } = makeEnv();
		const model = await load(`heroes:\n  - statblock: ZeroNum\nenemy_groups: []\n`, refs);
		expect(model.heroes[0].max_stamina).toBeUndefined();
		expect(staminaNotSetOf(model.heroes[0])).toEqual({ text: '0', source: 'statblock' });
	});
});

describe('SC-393 r6: a refused entry is persisted exactly as the note had it, whatever else is written', () => {
	// A refused squad entry whose `instances` list is shorter than `amount` (a note edited by hand, or an older block): parse resizes the
	// live copy, but the entry that is written back is the authored one. Written in the tracker's own YAML style so the text can be compared.
	const REFUSED = `  - name: Gorrre pack
    is_squad: true
    creatures:
      - statblock: Gorrre
        amount: 4
        squad_role: minion
        instances:
          - id: 1
            conditions: []
          - id: 2
            conditions:
              - grabbed`;
	const SOURCE = `heroes:
  - name: Kaela
    max_stamina: 40
  - statblock: Wolf
enemy_groups:
${REFUSED}
  - name: Ogres
    creatures:
      - name: Ogre
        max_stamina: 60
        amount: 2
malice:
  value: 3`;

	test('Advance round, a condition edit elsewhere and Set max on another entry leave the refused entry byte-for-byte as authored', async () => {
		const { refs } = makeEnv();
		const model = await load(SOURCE, refs);
		const gorrre = model.enemy_groups[0].creatures[0];
		expect(refusalOf(gorrre)).toBeDefined();
		advanceRound(model);
		model.enemy_groups[1].creatures[0].instances![0].conditions = [{ key: 'dazed' }]; // a condition edit elsewhere
		setMaxStamina(model.heroes[1], 33); // Set max on another entry
		const out = serialize(model);
		// (the entry is followed at once by the next group: nothing was appended to its instances list)
		expect(out).toContain(`${REFUSED}\n  - name: Ogres`);
		// ...and the writes themselves did land.
		expect(out).toContain('max_stamina: 33');
		expect(out).toContain('dazed');
		expect(out).toContain('round: 2');
		// The in-memory copy may be resized; the persisted entry is not.
		expect(out.split('instances:').length - 1).toBeGreaterThanOrEqual(2);
	});

	test('a `.nan` the refused entry holds is not rewritten either', async () => {
		const { refs } = makeEnv();
		const source = `heroes: []\nenemy_groups:\n  - name: Pack\n    creatures:\n      - statblock: Gorrre\n        amount: 2\n        current_stamina: .nan`;
		const model = await load(source, refs);
		expect(serialize(model)).toBe(source);
	});
});

describe('SC-393 r8: a refused minion listed first does not break the live squad\'s captain bonus', () => {
	// Gorrre (a summoner minion, refused) first, then a live Goblin squad that has a captain bonus, then the Rival Summoner as its captain
	// (no `captain_of`: it binds to the first LIVE minion once the refusal is known, not to the refused Gorrre).
	const SQUAD = (first: string, goblinExtra = ''): string => `heroes:
  - name: Kaela
    max_stamina: 40
enemy_groups:
  - name: Squad
    is_squad: true
    creatures:
${first}      - name: Goblin
        max_stamina: 5
        amount: 4
        squad_role: minion
        with_captain_stamina: 2${goblinExtra}
      - name: Rival Summoner
        max_stamina: 60
        amount: 1
        squad_role: captain`;
	const GORRRE = `      - statblock: Gorrre
        amount: 4
        squad_role: minion
`;

	test('Q1: Gorrre first or second or absent, a fresh squad gets the same pool: (5 + 2) x 4 = 28, bonus on', async () => {
		const { refs } = makeEnv();
		const poolOf = async (source: string) => {
			const model = await load(source, refs);
			const group = model.enemy_groups[0];
			const goblin = group.creatures.find((c) => c.name === 'Goblin')!;
			return { pool: minionPoolOf(group, goblin), active: goblin.captain_bonus_active, max: goblin.minion_stamina_pool_max };
		};
		const expected = { pool: 28, active: true, max: 28 };
		expect(await poolOf(SQUAD(''))).toEqual(expected); // control: no refused minion, no ref in the group
		expect(await poolOf(SQUAD(GORRRE))).toEqual(expected); // refused minion first
		const second = SQUAD('').replace('      - name: Goblin', '      - name: Goblin'); // refused minion second: put it after the Goblin
		const afterGoblin = second.replace('      - name: Rival Summoner', `${GORRRE}      - name: Rival Summoner`);
		expect(await poolOf(afterGoblin)).toEqual(expected);
	});

	test('Q5: a bonus already in the note is kept on load, and an unrelated write saves the squad byte-for-byte', async () => {
		const { refs } = makeEnv();
		const persisted = `
        minion_stamina_pool: 28
        minion_stamina_pool_max: 28
        captain_bonus_active: true
        captain_bonus_n: 2`;
		const source = SQUAD(GORRRE, persisted);
		const model = await load(source, refs);
		const goblin = model.enemy_groups[0].creatures[1];
		expect(minionPoolOf(model.enemy_groups[0], goblin)).toBe(28);
		expect(goblin.captain_bonus_active).toBe(true);
		model.heroes[0].has_taken_turn = true; // an unrelated write
		expect(serialize(model)).toBe(source.replace('    max_stamina: 40', '    max_stamina: 40\n    has_taken_turn: true'));
	});

	test('r10: the builder shape (ONE minion entry with `statblock:` + `max_stamina:`, plus a captain) builds its pool in parse alone, as the Edit form preview needs', () => {
		const source = `heroes: []
enemy_groups:
  - name: Squad
    is_squad: true
    creatures:
      - statblock: Goblin
        max_stamina: 5
        amount: 4
        squad_role: minion
        with_captain_stamina: 2
      - name: Rival Summoner
        max_stamina: 60
        amount: 1
        squad_role: captain`;
		// parse only, no resolveRefs: the preview mounts exactly this
		const model = parse(parseYaml(source), source);
		const group = model.enemy_groups[0];
		expect(minionPoolOf(group, group.creatures[0])).toBe(28);
		expect(group.creatures[0].captain_bonus_active).toBe(true);
	});

	test('a squad with no `statblock:` ref still builds its pool and settles its bonus in parse, exactly as before', () => {
		const model = parse(parseYaml(SQUAD('')), SQUAD(''));
		const group = model.enemy_groups[0];
		expect(minionPoolOf(group, group.creatures[0])).toBe(28);
	});
});

describe('GH #27 with SC-393: a refused creature with no `amount` is written back without one', () => {
	// rememberAuthored runs before parse fills `amount` (and resizes `instances` to it), so the refused entry the note gets back is the
	// authored one. A live creature beside it is edited, so the block is really written.
	test.each([
		['no instances', ''],
		['an empty instances list', '\n        instances: []'],
		['an instances list', '\n        instances:\n          - id: 1\n            conditions: []\n          - id: 2\n            conditions: []'],
	])('%s', async (_name, instances) => {
		const { refs } = makeEnv();
		const refused = `  - name: Pack\n    creatures:\n      - statblock: Wolf${instances}\n  - name: Squad\n    is_squad: true\n    creatures:\n      - statblock: Gorrre\n        squad_role: minion${instances}`;
		const source = `heroes: []\nenemy_groups:\n${refused}\n  - name: Ogres\n    creatures:\n      - name: Ogre\n        max_stamina: 60\n        amount: 1`;
		const model = await load(source, refs);
		expect(model.enemy_groups.slice(0, 2).map((g) => refusalOf(g.creatures[0]))).toEqual([expect.any(String), expect.any(String)]);
		model.enemy_groups[2].creatures[0].instances![0].current_stamina = 41;
		const out = serialize(model);
		expect(out).toContain(`${refused}\n  - name: Ogres`);
		expect(out).toContain('current_stamina: 41');
	});

	test('a live statblock creature with no `amount` is one creature after resolveRefs, and `amount` stays out of the write', async () => {
		const { refs } = makeEnv();
		const model = await load('heroes: []\nenemy_groups:\n  - name: Ogres\n    creatures:\n      - statblock: Ogre', refs);
		const ogre = model.enemy_groups[0].creatures[0];
		expect(refusalOf(ogre)).toBeUndefined();
		expect([ogre.amount, ogre.max_stamina, ogre.instances?.length]).toEqual([1, 60, 1]);
		ogre.instances![0].current_stamina = 41;
		const written = parseYaml(serialize(model)).enemy_groups[0].creatures[0];
		expect(written).not.toHaveProperty('amount');
		expect(written.instances[0].current_stamina).toBe(41);
	});
});
