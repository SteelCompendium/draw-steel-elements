import {
	captainOfSquad,
	minionCreatures,
	minionPoolOf,
	parseWithCaptainStamina,
	withCaptainStaminaN,
	isCaptainDown,
	captainStaminaBonus,
	minionPoolMaxOf,
	initMinionPool,
	applyCaptainBonusTransition,
	foldedCaptainStaminaBonus,
	reconcileOrphanedCaptainBonus,
	resetEncounter,
	setMinionPool,
	promoteCaptain,
	relieveCaptain,
	squadsOfCaptain,
} from '@drawSteelAdmonition/EncounterData';
import type { Creature, EnemyGroup, Hero } from '@drawSteelAdmonition/EncounterData';
import { parseLiveEncounter } from '../../_initiativeLive';
import quickStart from '../../fixtures/initiative/quick-start.yaml';
import squad from '../../fixtures/initiative/squad.yaml';

const parse = (source: string) => parseLiveEncounter(source);

describe('T-1: initiative parse — happy path', () => {
	test('heroes get defaults: current_stamina→max, temp→0, turn=false, isHero, [] conditions', async () => {
		const data = await parse(quickStart);
		const frodo = data.heroes[0];
		expect(frodo.name).toBe('Frodo Baggins');
		expect(frodo.max_stamina).toBe(80);
		expect(frodo.current_stamina).toBe(80);
		expect(frodo.temp_stamina).toBe(0);
		expect(frodo.has_taken_turn).toBe(false);
		expect(frodo.isHero).toBe(true);
		expect(frodo.conditions).toEqual([]);
	});

	test('string and object conditions normalize to Condition objects', async () => {
		const data = await parse(squad);
		expect(data.heroes[0].conditions).toEqual([
			{ key: 'grabbed', color: undefined, effect: undefined },
			{ key: 'bleeding', color: 'crimson', effect: undefined },
		]);
	});

	test('SC-186: a hand-authored duration field passes through the hero-condition normalizer', async () => {
		const src = [
			'heroes:',
			'  - name: Frodo',
			'    max_stamina: 80',
			'    conditions:',
			'      - key: bleeding',
			'        duration: save-ends',
			'enemy_groups: []',
			'malice:',
			'  value: 0',
		].join('\n');
		const data = await parse(src);
		expect(data.heroes[0].conditions).toEqual([
			{ key: 'bleeding', color: undefined, effect: undefined, duration: 'save-ends' },
		]);
	});

	test('creature instances auto-created with 1-based ids and full stamina', async () => {
		const data = await parse(quickStart);
		const orc = data.enemy_groups[0].creatures[0];
		expect(orc.isHero).toBe(false);
		expect(orc.instances).toHaveLength(4);
		expect(orc.instances!.map((i) => i.id)).toEqual([1, 2, 3, 4]);
		expect(orc.instances![0]).toMatchObject({ current_stamina: 40, temp_stamina: 0, conditions: [] });
		const troll = data.enemy_groups[0].creatures[1];
		expect(troll.instances).toHaveLength(1);
	});

	test('squad minion pool initializes to max_stamina × amount; minion instances carry no stamina', async () => {
		const data = await parse(squad);
		const group = data.enemy_groups[0];
		expect(group.is_squad).toBe(true);
		expect(group.minion_stamina_pool).toBe(20); // 4 stamina × 5 minions
		const minion = group.creatures[0];
		expect(minion.instances).toHaveLength(5);
		expect(minion.instances![0].current_stamina).toBeUndefined();
		expect(minion.instances![0].conditions).toEqual([]);
		const captain = group.creatures[1];
		expect(captain.instances![0].current_stamina).toBe(40);
	});

	test('missing malice defaults to { value: 0 }; provided malice is kept', async () => {
		expect((await parse(squad)).malice).toEqual({ value: 0 });
		expect((await parse(quickStart)).malice.value).toBe(5);
	});
});

describe('T-2: initiative parse — error surface (user-facing message contract)', () => {
	test('non-object input', async () => {
		await expect(parse('just a string')).rejects.toThrow('The input must be a YAML object.');
	});

	test('missing heroes', async () => {
		await expect(parse('enemy_groups: []')).rejects.toThrow(
			"Invalid data: 'heroes' field is missing or is not a list.",
		);
	});

	test('missing enemy_groups', async () => {
		await expect(parse('heroes: []')).rejects.toThrow(
			"Invalid data: 'enemy_groups' field is missing or is not a list.",
		);
	});

	test('hero missing name', async () => {
		await expect(parse('heroes:\n  - max_stamina: 10\nenemy_groups: []')).rejects.toThrow(
			"Hero at index 0 is missing the 'name' field.",
		);
	});

	test('hero missing max_stamina', async () => {
		await expect(parse('heroes:\n  - name: Frodo\nenemy_groups: []')).rejects.toThrow(
			"Hero 'Frodo' is missing or has an invalid 'max_stamina' field.",
		);
	});

	test('invalid condition shape', async () => {
		const yaml = [
			'heroes:',
			'  - name: Frodo',
			'    max_stamina: 10',
			'    conditions:',
			'      - 5',
			'enemy_groups: []',
		].join('\n');
		await expect(parse(yaml)).rejects.toThrow("Invalid condition format for hero 'Frodo'.");
	});

	const squadYaml = (creatures: string) =>
		['heroes: []', 'enemy_groups:', '  - name: Squad', '    is_squad: true', '    creatures:', creatures].join('\n');

	// SC-183 r3 / GH #67 — this used to be "squad with more than two creatures" (a
	// rejection). Supporting several squads in one group IS the issue, so the same input
	// is now the feature: two squads plus a captain parse, and each squad gets its OWN
	// pool. The captain, naming no squad, leads the first (the pre-#67 meaning of an
	// unattached captain, preserved).
	test('GH #67: two minion squads plus a captain in one group parse, with a pool each', async () => {
		const creatures = [
			'      - {name: A, max_stamina: 4, amount: 1, squad_role: minion}',
			'      - {name: B, max_stamina: 4, amount: 3, squad_role: minion}',
			'      - {name: C, max_stamina: 40, amount: 1, squad_role: captain}',
		].join('\n');
		const data = await parse(squadYaml(creatures));
		const [a, b, c] = data.enemy_groups[0].creatures;
		expect(minionPoolOf(data.enemy_groups[0], a)).toBe(4);
		expect(minionPoolOf(data.enemy_groups[0], b)).toBe(12);
		// Neither squad's pool leaked onto the GROUP: with more than one squad the group
		// field stays unset, so nothing can silently share a pool.
		expect(data.enemy_groups[0].minion_stamina_pool).toBeUndefined();
		expect(captainOfSquad(data.enemy_groups[0], a)).toBe(c);
		expect(captainOfSquad(data.enemy_groups[0], b)).toBeUndefined();
	});

	test('squad creature missing squad_role', async () => {
		const creatures = '      - {name: A, max_stamina: 4, amount: 1}';
		await expect(parse(squadYaml(creatures))).rejects.toThrow(
			"Creature 'A' in squad 'Squad' must have a 'squad_role' of 'minion' or 'captain'.",
		);
	});

	test('squad creature with invalid squad_role value', async () => {
		const creatures = '      - {name: A, max_stamina: 4, amount: 1, squad_role: boss}';
		await expect(parse(squadYaml(creatures))).rejects.toThrow(
			"Creature 'A' in squad 'Squad' has an invalid 'squad_role' value.",
		);
	});

	// SC-183 r3 / GH #67 — also inverted: two minion creature types used to be rejected
	// ("can have only one minion creature type"); they are now two squads.
	test('GH #67: two minion creature types are two squads, not an error', async () => {
		const creatures = [
			'      - {name: A, max_stamina: 4, amount: 2, squad_role: minion}',
			'      - {name: B, max_stamina: 4, amount: 2, squad_role: minion}',
		].join('\n');
		const data = await parse(squadYaml(creatures));
		expect(minionCreatures(data.enemy_groups[0]).map((c) => c.name)).toEqual(['A', 'B']);
	});

	test('GH #67: a captain naming a squad that is not in the group is rejected', async () => {
		const creatures = [
			'      - {name: A, max_stamina: 4, amount: 2, squad_role: minion}',
			'      - {name: B, max_stamina: 4, amount: 2, squad_role: minion}',
			'      - {name: C, max_stamina: 40, amount: 1, squad_role: captain, captain_of: Nobody}',
		].join('\n');
		await expect(parse(squadYaml(creatures))).rejects.toThrow(
			"Captain 'C' in squad 'Squad' names a 'captain_of' minion ('Nobody') that is not in this group.",
		);
	});

	test('GH #67: two captains on the SAME squad are still rejected (the rules\u2019 own cap)', async () => {
		const creatures = [
			'      - {name: A, max_stamina: 4, amount: 2, squad_role: minion}',
			'      - {name: C, max_stamina: 40, amount: 1, squad_role: captain}',
			'      - {name: D, max_stamina: 40, amount: 1, squad_role: captain}',
		].join('\n');
		await expect(parse(squadYaml(creatures))).rejects.toThrow(
			"Squad 'Squad' can have at most one captain creature.",
		);
	});

	test("GH #67: 'attached' is a valid squad_role (what a relieved captain becomes)", async () => {
		const creatures = [
			'      - {name: A, max_stamina: 4, amount: 2, squad_role: minion}',
			'      - {name: D, max_stamina: 40, amount: 1, squad_role: attached}',
		].join('\n');
		const data = await parse(squadYaml(creatures));
		expect(data.enemy_groups[0].creatures[1].squad_role).toBe('attached');
	});

	test('squad without any minions', async () => {
		const creatures = '      - {name: Cap, max_stamina: 40, amount: 1, squad_role: captain}';
		await expect(parse(squadYaml(creatures))).rejects.toThrow(
			"Squad 'Squad' must have at least one minion creature.",
		);
	});

	test('non-numeric malice value', async () => {
		const yaml = ['heroes: []', 'enemy_groups: []', 'malice:', '  value: very high'].join('\n');
		await expect(parse(yaml)).rejects.toThrow("Invalid data: 'malice.value' must be a number.");
	});
});

describe('T-3 (SC-195): the "With Captain" Stamina bonus — pure helpers', () => {
	/** A one-squad group: `minion` (with the given `with_captain`/`with_captain_stamina`)
	 *  plus one captain, alive unless `captainAlive` is false. Mirrors the shape
	 *  parse() materializes (instances present, isHero set). */
	function makeSquad(opts: {
		withCaptain?: string;
		withCaptainStamina?: number;
		captainAlive?: boolean;
		perMinion?: number;
		amount?: number;
		noCaptain?: boolean;
	} = {}): { group: EnemyGroup; minion: Creature; captain: Creature } {
		const amount = opts.amount ?? 5;
		const minion: Creature = {
			name: 'Goblin',
			max_stamina: opts.perMinion ?? 4,
			amount,
			isHero: false,
			squad_role: 'minion',
			with_captain: opts.withCaptain,
			with_captain_stamina: opts.withCaptainStamina,
			instances: Array.from({ length: amount }, (_, i) => ({ id: i + 1, conditions: [] })),
		};
		const captain: Creature = {
			name: 'Goblin Captain',
			max_stamina: 40,
			amount: 1,
			isHero: false,
			squad_role: 'captain',
			instances: [
				{ id: 1, current_stamina: opts.captainAlive === false ? 0 : 40, temp_stamina: 0, conditions: [] },
			],
		};
		const group: EnemyGroup = {
			name: 'Squad',
			is_squad: true,
			creatures: opts.noCaptain ? [minion] : [minion, captain],
		};
		return { group, minion, captain };
	}

	describe('parseWithCaptainStamina — the anchored corpus-shape parser', () => {
		test.each([
			['+2 bonus to Stamina', 2],
			['+3 bonus to Stamina', 3],
			['+4 bonus to Stamina', 4],
			['+6 bonus to Stamina', 6],
			// case/whitespace-insensitive, per the ticket's exact wording.
			['+4 BONUS TO STAMINA', 4],
			['  +4 bonus to Stamina  ', 4],
			['+4 bonus to stamina', 4],
		])('%s -> %i', (raw, n) => {
			expect(parseWithCaptainStamina(raw)).toBe(n);
		});

		// Every OTHER shape in the corpus (Monsters/Heroes/Summoner's non-Stamina With
		// Captain values) is a silent no-op — undefined, never a throw.
		test.each([
			'-',
			'Gain an edge on strikes',
			'+2 bonus to speed',
			'+5 bonus to ranged distance',
			'+1 damage bonus to strikes',
			'+2 damage bonus to strikes',
			'+3 bonus to speed',
			'+3 damage bonus to strikes',
			'+4 damage bonus to strikes',
			'+2 bonus to melee distance',
			'+4 bonus to speed',
			'+1 bonus to speed',
			'Lightning spread increases by 1 square',
			'Have a double edge on strikes',
			'+4 bonus to ranged distance',
			'+3 bonus to melee distance',
			'+2 bonus to forced movement distance',
			'+1 bonus to strikes',
			'Strike damage +2', // the statblock fixture's own example shape
			// SC-195 fix round (INFO / I-4): the shipped negative corpus had no case where
			// the Stamina shape is EMBEDDED in a longer string — an unanchored `.test()`
			// (a future unanchoring of WITH_CAPTAIN_STAMINA_RE) would have passed the suite
			// with this gap unfilled.
			'gains +2 bonus to Stamina and an edge',
		])('%s -> undefined (silent no-op)', (raw) => {
			expect(parseWithCaptainStamina(raw)).toBeUndefined();
		});

		test('undefined input -> undefined', () => {
			expect(parseWithCaptainStamina(undefined)).toBeUndefined();
		});

		test('a non-positive N never parses (defensive — not in the real corpus)', () => {
			expect(parseWithCaptainStamina('+0 bonus to Stamina')).toBeUndefined();
		});
	});

	describe('withCaptainStaminaN — explicit override wins over the parsed statblock string', () => {
		test('override present, no statblock string: uses the override', () => {
			const { minion } = makeSquad({ withCaptainStamina: 5 });
			expect(withCaptainStaminaN(minion)).toBe(5);
		});

		test('statblock string present, no override: parses it', () => {
			const { minion } = makeSquad({ withCaptain: '+4 bonus to Stamina' });
			expect(withCaptainStaminaN(minion)).toBe(4);
		});

		test('BOTH present: the explicit YAML override wins', () => {
			const { minion } = makeSquad({ withCaptain: '+4 bonus to Stamina', withCaptainStamina: 2 });
			expect(withCaptainStaminaN(minion)).toBe(2);
		});

		test('neither present, or an unparseable statblock string: undefined', () => {
			expect(withCaptainStaminaN(makeSquad().minion)).toBeUndefined();
			expect(withCaptainStaminaN(makeSquad({ withCaptain: 'Gain an edge on strikes' }).minion)).toBeUndefined();
		});
	});

	describe('isCaptainDown', () => {
		test('every instance at <= 0: down', () => {
			const { captain } = makeSquad({ captainAlive: false });
			expect(isCaptainDown(captain)).toBe(true);
		});

		test('at least one instance above 0: not down', () => {
			const { captain } = makeSquad({ captainAlive: true });
			expect(isCaptainDown(captain)).toBe(false);
		});

		test('no instances materialized yet (parse-time ordering window): treated as ALIVE, not down', () => {
			const captain: Creature = { name: 'Cap', max_stamina: 40, amount: 1, isHero: false, squad_role: 'captain' };
			expect(isCaptainDown(captain)).toBe(false);
		});

		test('an instance with current_stamina still undefined (unfilled mid-parse): treated as ALIVE', () => {
			const captain: Creature = {
				name: 'Cap',
				max_stamina: 40,
				amount: 1,
				isHero: false,
				squad_role: 'captain',
				instances: [{ id: 1, conditions: [] }], // current_stamina intentionally absent
			};
			expect(isCaptainDown(captain)).toBe(false);
		});
	});

	describe('captainStaminaBonus — the gate (no captain / down captain -> 0)', () => {
		test('no captain bound: 0', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, noCaptain: true });
			expect(captainStaminaBonus(group, minion)).toBe(0);
		});

		test('captain bound and alive: N', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: true });
			expect(captainStaminaBonus(group, minion)).toBe(4);
		});

		test('captain bound but down: 0 (down reads as "no captain", Monsters.md "While…")', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: false });
			expect(captainStaminaBonus(group, minion)).toBe(0);
		});

		test.each([2, 3, 4, 6])('N=%i from the corpus resolves through captainStaminaBonus', (n) => {
			const { group, minion } = makeSquad({ withCaptainStamina: n, captainAlive: true });
			expect(captainStaminaBonus(group, minion)).toBe(n);
		});
	});

	describe('minionPoolMaxOf — C1 (original count, never alive; the modal-vs-row divergence fix)', () => {
		test('no persisted max: derives from max_stamina x amount', () => {
			const { minion } = makeSquad({ perMinion: 4, amount: 5 });
			expect(minionPoolMaxOf(minion)).toBe(20);
		});

		test('a persisted max (post-transition) wins over the formula', () => {
			const { minion } = makeSquad({ perMinion: 4, amount: 5 });
			minion.minion_stamina_pool_max = 36;
			expect(minionPoolMaxOf(minion)).toBe(36);
		});

		test('never shrinks when minions die (the formula ignores instance.isDead entirely)', () => {
			const { minion } = makeSquad({ perMinion: 4, amount: 5 });
			minion.instances!.forEach((i) => (i.isDead = true));
			expect(minionPoolMaxOf(minion)).toBe(20); // still amount (5), not alive (0)
		});
	});

	describe('initMinionPool — squad-creation-time init', () => {
		test('no captain: plain max_stamina x amount, no bonus keys materialized', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, noCaptain: true, perMinion: 4, amount: 5 });
			initMinionPool(group, minion);
			expect(minionPoolOf(group, minion)).toBe(20);
			expect(minion.minion_stamina_pool_max).toBeUndefined();
			expect(minion.captain_bonus_active).toBeUndefined();
		});

		test('a live captain: bakes N into BOTH current and max, stamps the flag', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: true, perMinion: 4, amount: 5 });
			initMinionPool(group, minion);
			expect(minionPoolOf(group, minion)).toBe(40); // (4 + 4) x 5
			expect(minion.minion_stamina_pool_max).toBe(40);
			expect(minion.captain_bonus_active).toBe(true);
		});

		test('a DOWN captain at init: no bonus (same as no captain)', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: false, perMinion: 4, amount: 5 });
			initMinionPool(group, minion);
			expect(minionPoolOf(group, minion)).toBe(20);
			expect(minion.captain_bonus_active).toBeUndefined();
		});
	});

	describe('applyCaptainBonusTransition — edge-triggered, N x ALIVE count, clamped at 0', () => {
		test('promote (bonus turns ON): current and max both rise by N x alive', () => {
			// A live, bound captain (as `promoteCaptain` just produced), but the squad's
			// pool is still at its pre-promote (uncaptained) value/flag — exactly the
			// state view.ts's promote handler hands to this function.
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: true, perMinion: 9, amount: 6 });
			minion.minion_stamina_pool = 54; // 9 x 6, uncaptained
			minion.captain_bonus_active = false;

			const moved = applyCaptainBonusTransition(group, minion);
			expect(moved).toBe(true);
			expect(minionPoolOf(group, minion)).toBe(78); // 54 + (4 x 6 alive)
			expect(minionPoolMaxOf(minion)).toBe(78);
			expect(minion.captain_bonus_active).toBe(true);
		});

		test('relieve / captain-death (bonus turns OFF): current and max both fall by N x alive', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: false, perMinion: 9, amount: 6 });
			minion.captain_bonus_active = true;
			minion.minion_stamina_pool_max = 78;
			minion.minion_stamina_pool = 78;

			const moved = applyCaptainBonusTransition(group, minion);
			expect(moved).toBe(true);
			expect(minionPoolOf(group, minion)).toBe(54); // 78 - (4 x 6 alive)
			expect(minionPoolMaxOf(minion)).toBe(54);
			expect(minion.captain_bonus_active).toBe(false);
		});

		test('healed-captain re-application: a down captain healed back above 0 (still bound) turns the bonus back ON', () => {
			const { group, minion, captain } = makeSquad({ withCaptainStamina: 4, captainAlive: false, perMinion: 9, amount: 6 });
			minion.captain_bonus_active = true;
			minion.minion_stamina_pool_max = 78;
			minion.minion_stamina_pool = 78;
			applyCaptainBonusTransition(group, minion); // captain-death: down to 54/54, flag false

			captain.instances![0].current_stamina = 5; // healed back above 0, still bound
			const moved = applyCaptainBonusTransition(group, minion);
			expect(moved).toBe(true);
			expect(minionPoolOf(group, minion)).toBe(78); // fully re-applied — no deaths occurred
			expect(minionPoolMaxOf(minion)).toBe(78);
			expect(minion.captain_bonus_active).toBe(true);
		});

		test('promote-then-relieve with an unchanged alive count is a NO-OP net (B1)', () => {
			const { group, minion, captain } = makeSquad({
				withCaptainStamina: 4,
				captainAlive: true,
				perMinion: 9,
				amount: 6,
			});
			minion.minion_stamina_pool = 54; // pre-promote: plain, uncaptained value
			minion.captain_bonus_active = false;

			applyCaptainBonusTransition(group, minion); // "promote": bonus turns on
			expect(minionPoolOf(group, minion)).toBe(78);
			expect(minion.captain_bonus_active).toBe(true);

			// "relieve": the squad no longer has ANY captain bound.
			group.creatures = group.creatures.filter((c) => c !== captain);
			applyCaptainBonusTransition(group, minion);
			expect(minionPoolOf(group, minion)).toBe(54); // net zero — back to the pre-promote value
			expect(minionPoolMaxOf(minion)).toBe(54);
			expect(minion.captain_bonus_active).toBe(false);
		});

		test('clamps current at 0 rather than going negative; max is never clamped', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: false, perMinion: 9, amount: 6 });
			// 5 of 6 already dead, current nearly spent.
			minion.instances!.slice(0, 5).forEach((i) => (i.isDead = true));
			minion.captain_bonus_active = true;
			minion.minion_stamina_pool_max = 78;
			minion.minion_stamina_pool = 1;

			const moved = applyCaptainBonusTransition(group, minion);
			expect(moved).toBe(true);
			// 1 - (4 x 1 alive) would be -3; clamped to 0. Max moves the full -4.
			expect(minionPoolOf(group, minion)).toBe(0);
			expect(minionPoolMaxOf(minion)).toBe(74);
		});

		test('a flag that already matches the live state is a no-op (idempotent re-read)', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: true, perMinion: 9, amount: 6 });
			minion.captain_bonus_active = true;
			minion.minion_stamina_pool_max = 78;
			minion.minion_stamina_pool = 78;
			expect(applyCaptainBonusTransition(group, minion)).toBe(false);
			expect(minionPoolOf(group, minion)).toBe(78);
			expect(minionPoolMaxOf(minion)).toBe(78);
		});
	});

	describe('foldedCaptainStaminaBonus — fix round HIGH-1 (persisted flag, never the live gate)', () => {
		test('flag absent (pre-upgrade blob): 0, even with a bound ALIVE captain and a parseable N', () => {
			// PROBE A shape: the no-backfill ruling means a pre-upgrade save loads with the
			// flag absent even though the live gate would return N.
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: true });
			expect(minion.captain_bonus_active).toBeUndefined();
			expect(captainStaminaBonus(group, minion)).toBe(4); // the live gate DOES say 4…
			expect(foldedCaptainStaminaBonus(minion)).toBe(0); // …but the folded readout says 0
		});

		test('flag true + captain currently DOWN: keeps N (PROBE B — the live gate would say 0)', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: false });
			minion.captain_bonus_active = true;
			minion.captain_bonus_n = 4;
			expect(captainStaminaBonus(group, minion)).toBe(0); // live gate: captain is down
			expect(foldedCaptainStaminaBonus(minion)).toBe(4); // folded: still active
		});

		test('flag true with no persisted captain_bonus_n (defensive fallback): parses the live with_captain data', () => {
			const { minion } = makeSquad({ withCaptainStamina: 5 });
			minion.captain_bonus_active = true; // no captain_bonus_n stamped
			expect(foldedCaptainStaminaBonus(minion)).toBe(5);
		});

		test('flag false: 0 regardless of a bound, alive captain', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: true });
			minion.captain_bonus_active = false;
			expect(captainStaminaBonus(group, minion)).toBe(4);
			expect(foldedCaptainStaminaBonus(minion)).toBe(0);
		});
	});

	describe('reconcileOrphanedCaptainBonus — fix round MEDIUM-1 (owner ruling: un-wind a stranded bonus)', () => {
		test('flag true, captainOfSquad == null (captain deleted from the group): un-winds using the PERSISTED N, clears the flag', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 999, noCaptain: true, perMinion: 9, amount: 6 });
			// The persisted N (4) deliberately differs from the live with_captain_stamina
			// (999) to prove the un-wind uses the PERSISTED value, not a fresh parse.
			minion.captain_bonus_active = true;
			minion.captain_bonus_n = 4;
			minion.minion_stamina_pool_max = 78;
			minion.minion_stamina_pool = 78;

			const moved = reconcileOrphanedCaptainBonus(group, minion);
			expect(moved).toBe(true);
			expect(minionPoolOf(group, minion)).toBe(54); // 78 - (4 x 6 alive)
			expect(minionPoolMaxOf(minion)).toBe(54);
			expect(minion.captain_bonus_active).toBe(false);
			expect(minion.captain_bonus_n).toBeUndefined();
		});

		test('flag true, a captain IS bound (down or not): no-op — this case self-heals at the next real transition', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, captainAlive: false, perMinion: 9, amount: 6 });
			minion.captain_bonus_active = true;
			minion.captain_bonus_n = 4;
			minion.minion_stamina_pool_max = 78;
			minion.minion_stamina_pool = 78;
			expect(reconcileOrphanedCaptainBonus(group, minion)).toBe(false);
			expect(minionPoolOf(group, minion)).toBe(78);
			expect(minion.captain_bonus_active).toBe(true);
		});

		test('flag absent (pre-upgrade blob, no captain): no-op, untouched by this path', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, noCaptain: true });
			expect(reconcileOrphanedCaptainBonus(group, minion)).toBe(false);
			expect(minion.captain_bonus_active).toBeUndefined();
		});

		test('clamps current at 0 rather than going negative; max is never clamped', () => {
			const { group, minion } = makeSquad({ withCaptainStamina: 4, noCaptain: true, perMinion: 9, amount: 6 });
			minion.instances!.slice(0, 5).forEach((i) => (i.isDead = true));
			minion.captain_bonus_active = true;
			minion.captain_bonus_n = 4;
			minion.minion_stamina_pool_max = 78;
			minion.minion_stamina_pool = 1;

			const moved = reconcileOrphanedCaptainBonus(group, minion);
			expect(moved).toBe(true);
			expect(minionPoolOf(group, minion)).toBe(0); // 1 - (4 x 1 alive) = -3, clamped
			expect(minionPoolMaxOf(minion)).toBe(74);
		});
	});

	describe('resetEncounter — fix round HIGH-2 (clears ALL SC-195-persisted fields, not just the pool)', () => {
		test('review repro: captained 5x5 +2, damage to 21, relieve (15/29), reset -> fresh full pool; a later promote is NOT a no-op', () => {
			const { group, minion, captain } = makeSquad({
				withCaptainStamina: 2,
				captainAlive: true,
				perMinion: 5,
				amount: 5,
			});
			initMinionPool(group, minion); // born captained: 35/35
			expect(minionPoolOf(group, minion)).toBe(35);
			expect(minionPoolMaxOf(minion)).toBe(35);

			// Damage to 21 (2 of 5 minions dead).
			minion.instances!.slice(0, 2).forEach((i) => (i.isDead = true));
			setMinionPool(group, minion, 21);

			// Relieve: bonus turns OFF, N x 3 alive withdrawn -> 15/29.
			relieveCaptain(captain);
			expect(applyCaptainBonusTransition(group, minion)).toBe(true);
			expect(minionPoolOf(group, minion)).toBe(15);
			expect(minionPoolMaxOf(minion)).toBe(29);

			// "Reset Encounter State".
			const data = { heroes: [], enemy_groups: [group], malice: { value: 0 } };
			resetEncounter(data);
			expect(minion.minion_stamina_pool).toBeUndefined();
			expect(minion.minion_stamina_pool_max).toBeUndefined();
			expect(minion.captain_bonus_active).toBeUndefined();
			expect(minion.captain_bonus_n).toBeUndefined();
			expect(minion.instances).toBeUndefined(); // resetEncounter drops instances too

			// A real reload re-materializes fresh, all-alive instances before anything
			// else runs (parse()'s own job) — reproduce that here since this test calls
			// the pure helpers directly rather than the full parse().
			minion.instances = Array.from({ length: minion.amount }, (_, i) => ({ id: i + 1, conditions: [] }));

			// Re-init as a fresh squad (parse's own guard): captain is 'attached' now (no
			// captain bound), so the pool is the plain, un-folded formula.
			expect(minionPoolOf(group, minion) ?? undefined).toBeUndefined();
			initMinionPool(group, minion);
			expect(minionPoolOf(group, minion)).toBe(25); // 5 x 5, no bonus
			expect(minionPoolMaxOf(minion)).toBe(25);

			// The H-2 bug left a stale max/flag behind that made this permanently a no-op.
			expect(promoteCaptain(group, captain, minion)).toBe(true);
			expect(applyCaptainBonusTransition(group, minion)).toBe(true);
			expect(minionPoolOf(group, minion)).toBe(35); // 25 + (2 x 5 alive)
			expect(minionPoolMaxOf(minion)).toBe(35);
		});
	});

	describe('resetEncounter — SC-575 (a squad\'s shared action pips are runtime state too)', () => {
		const pressed = { move: true, main: true, maneuver: false, second_move: false, triggered: true };

		test('a minion squad\'s shared `actions` is cleared; authored squad fields survive', () => {
			const { group, minion, captain } = makeSquad({ withCaptainStamina: 2, perMinion: 5, amount: 4 });
			minion.actions = { ...pressed };
			captain.actions = undefined;
			const data = { heroes: [], enemy_groups: [group], malice: { value: 0 } };
			resetEncounter(data);
			expect(minion.actions).toBeUndefined();
			expect(minion).toMatchObject({ name: 'Goblin', max_stamina: 5, amount: 4, squad_role: 'minion', with_captain_stamina: 2 });
			expect(captain).toMatchObject({ name: 'Goblin Captain', max_stamina: 40, squad_role: 'captain' });
		});

		test('every squad in a multi-squad group is cleared, not just the first', () => {
			const a = makeSquad();
			const b = makeSquad();
			b.minion.name = 'Archer';
			a.minion.actions = { ...pressed };
			b.minion.actions = { ...pressed };
			const group: EnemyGroup = { name: 'Two squads', is_squad: true, creatures: [a.minion, b.minion] };
			resetEncounter({ heroes: [], enemy_groups: [group], malice: { value: 0 } });
			expect(a.minion.actions).toBeUndefined();
			expect(b.minion.actions).toBeUndefined();
		});

		test('a hero\'s actions and a plain (non-squad) creature are handled as before', () => {
			const hero: Hero = {
				name: 'Ash',
				max_stamina: 30,
				isHero: true,
				current_stamina: 12,
				actions: { main: true, maneuver: false, move: true, triggered: false },
				conditions: [],
			};
			const ogre: Creature = { name: 'Ogre', max_stamina: 60, amount: 1, isHero: false, instances: [{ id: 1, current_stamina: 3, conditions: [] }] };
			resetEncounter({ heroes: [hero], enemy_groups: [{ name: 'Ogres', creatures: [ogre] }], malice: { value: 3 } });
			expect(hero.actions).toBeUndefined();
			expect(hero.current_stamina).toBeUndefined();
			expect(ogre.instances).toBeUndefined();
			expect(ogre).toMatchObject({ name: 'Ogre', max_stamina: 60, amount: 1 });
			expect('actions' in ogre).toBe(false); // nothing is fabricated on a non-squad creature
		});
	});
});

// GH #238: two squads of the same minion in one group (Delian Tomb W1 group 3: two squads of "flows of the river"). A plain
// `captain_of` names both, so a captain promoted onto one of them is written with that squad's `squad_id` instead.
describe('GH #238: squad_id tells two squads with the same name apart', () => {
	const groupYaml = (...creatures: string[]) =>
		['heroes: []', 'enemy_groups:', '  - name: G', '    is_squad: true', '    creatures:', ...creatures].join('\n');
	const flow = (id?: string, name = 'Flow') =>
		`      - {name: ${name}, max_stamina: 3, amount: 4, squad_role: minion${id === undefined ? '' : `, squad_id: ${id}`}}`;
	const captain = (captainOf: string, name = 'Cap') =>
		`      - {name: ${name}, max_stamina: 40, amount: 1, squad_role: captain, captain_of: ${captainOf}}`;
	const attached = '      - {name: Cap, max_stamina: 40, amount: 1, squad_role: attached}';
	const groupOf = async (...creatures: string[]) => (await parse(groupYaml(...creatures))).enemy_groups[0];
	const led = (group: EnemyGroup, name = 'Cap') =>
		squadsOfCaptain(group, group.creatures.find((c) => c.name === name)!).map((s) => group.creatures.indexOf(s));

	test.each([[0, 'flow-1'], [1, 'flow-2']])('promoting onto same-named squad %i gives only that squad an id, and leads only it', async (index, id) => {
		const group = await groupOf(flow(), flow(), attached);
		expect(promoteCaptain(group, group.creatures[2], group.creatures[index])).toBe(true);
		expect(group.creatures.map((c) => c.squad_id)).toEqual(index === 0 ? [id, undefined, undefined] : [undefined, id, undefined]);
		expect(group.creatures[2].captain_of).toBe(id);
		expect(led(group)).toEqual([index]);
	});

	test('a squad that has an id keeps it, and a squad with a name of its own gets none', async () => {
		const group = await groupOf(flow(), flow('west'), flow(undefined, 'Wolf'), attached);
		promoteCaptain(group, group.creatures[3], group.creatures[1]);
		expect(group.creatures[3].captain_of).toBe('west');
		promoteCaptain(group, group.creatures[3], group.creatures[2]);
		expect(group.creatures[3].captain_of).toBe('Wolf');
		expect(group.creatures.map((c) => c.squad_id)).toEqual([undefined, 'west', undefined, undefined]);
	});

	test('the new id avoids every id and name in the group', async () => {
		const group = await groupOf(flow(), flow(), flow('flow-3', 'Wolf'), '      - {name: flow-2, max_stamina: 9, amount: 1, squad_role: attached}', attached);
		promoteCaptain(group, group.creatures[4], group.creatures[1]);
		expect(group.creatures[4].captain_of).toBe('flow-4');
		expect(led(group)).toEqual([1]);
	});

	test.each([['Flows of the River!', 'flows-of-the-river-2'], ['火傷', '火傷-2'], ['हिंदी', 'हिंदी-2'], ['"???"', 'squad-2'], ['1984', '1984-2']])('the id made from the name %s is %s', async (name, id) => {
		const group = await groupOf(flow(undefined, name), flow(undefined, name), attached);
		promoteCaptain(group, group.creatures[2], group.creatures[1]);
		expect(group.creatures[2].captain_of).toBe(id);
		expect(led(group)).toEqual([1]);
	});

	test('the captain follows the id, not the position: with the two squads swapped they lead the same one', async () => {
		expect(led(await groupOf(flow('east'), flow('west'), captain('west')))).toEqual([1]);
		expect(led(await groupOf(flow('west'), flow('east'), captain('west')))).toEqual([0]);
	});

	test('a number id matches captain_of whether or not either is quoted', async () => {
		expect(led(await groupOf(flow(), flow('2'), captain('"2"')))).toEqual([1]);
		expect(led(await groupOf(flow(), flow('"2"'), captain('2')))).toEqual([1]);
	});

	test('a plain name that several squads share leads them all, as released versions did, also when one of them has an id', async () => {
		expect(led(await groupOf(flow(), flow(), captain('Flow')))).toEqual([0, 1]);
		expect(led(await groupOf(flow(), flow('west'), captain('Flow')))).toEqual([0, 1]);
	});

	test.each([
		['two squads with one id', [flow('x'), flow('x')], "Squad 'G' has more than one minion squad with the 'squad_id' 'x'."],
		['one id written as a number and as text', [flow('2'), flow('"2"')], "Squad 'G' has more than one minion squad with the 'squad_id' '2'."],
		['an id that is another squad\'s name', [flow('Wolf'), flow(undefined, 'Wolf')], "Minion 'Flow' in squad 'G' has the 'squad_id' 'Wolf', which is the name of another minion squad in this group."],
		['an id that is its own name when another squad shares that name', [flow('Flow'), flow(), captain('Flow')], "Minion 'Flow' in squad 'G' has the 'squad_id' 'Flow', which is the name of another minion squad in this group."],
		['an id that is a list', [flow('[a]')], "Minion 'Flow' in squad 'G' has a 'squad_id' that is empty or not text."],
		['an empty id', [flow('""')], "Minion 'Flow' in squad 'G' has a 'squad_id' that is empty or not text."],
		['a captain_of that names nothing', [flow('x'), captain('y')], "Captain 'Cap' in squad 'G' names a 'captain_of' minion ('y') that is not in this group."],
		['a captain_of that is a list, even of a real id', [flow('x'), captain('[x]')], "Captain 'Cap' in squad 'G' names a 'captain_of' minion ('x') that is not in this group."],
		['the "(squad N)" of the pool window\'s title', [flow(), flow(), captain('Flow (squad 2)')], "('Flow (squad 2)') that is not in this group."],
		['two captains on one id', [flow('x'), flow('y'), captain('x', 'A'), captain('x', 'B')], "Squad 'G' can have at most one captain per minion squad ('x' has 2)."],
		['one captain by id and one by the shared name', [flow(), flow('y'), captain('Flow', 'A'), captain('y', 'B')], "Squad 'G' can have at most one captain per minion squad ('y' has 2)."],
	])('refused: %s', async (_what, creatures, message) => {
		await expect(parse(groupYaml(...creatures))).rejects.toThrow(message);
	});

	test('a squad_id on a captain is ignored', async () => {
		expect(led(await groupOf(flow('x'), flow(undefined, 'Wolf'), captain('Wolf, squad_id: x')))).toEqual([1]);
	});

	test('an id equal to the squad\'s own name is fine', async () => {
		expect(led(await groupOf(flow('Flow'), flow(undefined, 'Wolf'), captain('Flow')))).toEqual([0]);
	});
});
