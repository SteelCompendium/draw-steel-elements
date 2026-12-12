// SC-393 — the pure readers every Stamina consumer shares (src/model/StatblockStamina.ts, src/model/HeroSide.ts): what a statblock's
// `stamina` text means, what an author's `max_stamina:` means, and which statblocks belong to a hero.
import {
	finiteOrUndefined,
	mergeStatblockStamina,
	normalizeAuthoredMax,
	readAuthoredMax,
	readStatblockStamina,
	repairNonFinite,
	statblockStaminaNumber,
} from '@model/StatblockStamina';
import { heroSideKindOf, heroSideRefusal, heroSideRefusalKind } from '@model/HeroSide';

describe('SC-393: readStatblockStamina', () => {
	test.each([
		['40', 40],
		[40, 40],
		[' 8 ', 8],
		['6 | 6 | 6', 6], // one per-minion Stamina per minion a cost summons
		['17|17', 17],
		['5 | 5', 5],
	])('%p reads as the number %p', (raw, value) => {
		expect(readStatblockStamina(raw)).toEqual({ kind: 'number', value });
	});

	test.each([['= yours'], ['SPECIAL'], ['0'], [0], ['5 | 6'], ['5 | '], ['-3'], ['4 | 0'], ['12.5']])('%p is text, quoted as written', (raw) => {
		expect(readStatblockStamina(raw)).toEqual({ kind: 'text', text: String(raw).trim() });
	});

	test('nothing to read is null, and the number helper never invents one', () => {
		for (const raw of [undefined, null, '', '   ']) expect(readStatblockStamina(raw)).toBeNull();
		expect(statblockStaminaNumber('= yours')).toBeUndefined();
		expect(statblockStaminaNumber('3 | 3')).toBe(3);
	});
});

describe('SC-393: what an author wrote as max_stamina', () => {
	// Owner rule (r5): an authored max is usable iff it is a finite positive INTEGER, written as a number or as a string. Everything else
	// is "not set" (never an error card) and the badge quotes what was written; '' / null is absent.
	test.each<[unknown, string]>([
		[60, 'number 60'],
		['60', 'number 60'],
		[1e3, 'number 1000'],
		['1e3', 'number 1000'],
		[' 8 ', 'number 8'],
		[0, 'unset "0"'],
		['0', 'unset "0"'],
		[-3, 'unset "-3"'],
		['-3', 'unset "-3"'],
		[60.5, 'unset "60.5"'],
		['60.5', 'unset "60.5"'],
		['5 | 6', 'unset "5 | 6"'],
		['6 | 6', 'unset "6 | 6"'],
		['lots', 'unset "lots"'],
		['0x10', 'unset "0x10"'],
		[NaN, 'unset'],
		[Infinity, 'unset'],
		[-Infinity, 'unset'],
		['', 'absent'],
		['  ', 'absent'],
		[null, 'absent'],
		[undefined, 'absent'],
	])('authored max_stamina %p is %s', (raw, expected) => {
		const read = readAuthoredMax(raw);
		const label = read.kind === 'number' ? `number ${read.value}` : read.kind === 'unset' ? (read.text === undefined ? 'unset' : `unset "${read.text}"`) : 'absent';
		expect(label).toBe(expected);
		// The author's own words are written back as written; NaN and infinity never are.
		if (read.kind === 'unset') expect(read.keep).toBe(typeof raw !== 'number' || Number.isFinite(raw));
	});

	test('normalizeAuthoredMax rewrites the holder in place: "60" becomes 60, text, 0 and NaN become undefined, null and blank become absent', () => {
		const quoted = { max_stamina: '60' as unknown, name: 'a' };
		normalizeAuthoredMax(quoted);
		expect(quoted).toEqual({ max_stamina: 60, name: 'a' });
		for (const raw of [0, 'lots', NaN, '5 | 6', null, '']) {
			const holder = { max_stamina: raw as unknown };
			normalizeAuthoredMax(holder);
			expect(holder.max_stamina).toBeUndefined();
		}
	});

	test('a statblock whose stamina is the number 0 is "not set" quoting "0", like the text "0" (not an error)', () => {
		const holder = { max_stamina: undefined as number | undefined };
		expect(mergeStatblockStamina(holder, 0)).toEqual({ kind: 'text', text: '0' });
		expect(holder.max_stamina).toBeUndefined();
		expect(mergeStatblockStamina({ max_stamina: undefined }, '0')).toEqual({ kind: 'text', text: '0' });
		expect(mergeStatblockStamina({ max_stamina: undefined }, '')).toBeNull(); // nothing there at all
	});

	test('an entry with its own maximum keeps it (== null, not falsy); an unset one takes the statblock number, and its text is reported', () => {
		const own = { max_stamina: 5 as number | undefined };
		expect(mergeStatblockStamina(own, '40')).toBeNull();
		expect(own.max_stamina).toBe(5);
		const unset = { max_stamina: undefined as number | undefined };
		expect(mergeStatblockStamina(unset, '8 | 8')).toBeNull();
		expect(unset.max_stamina).toBe(8);
		const text = { max_stamina: undefined as number | undefined };
		expect(mergeStatblockStamina(text, '= yours')).toEqual({ kind: 'text', text: '= yours' });
		expect(text.max_stamina).toBeUndefined();
	});

	test('repairNonFinite clears only non-finite numbers, and only the named keys', () => {
		const obj = { current_stamina: NaN, temp_stamina: 3, other: NaN, name: 'x' };
		repairNonFinite(obj, ['current_stamina', 'temp_stamina']);
		expect(obj).toEqual({ current_stamina: undefined, temp_stamina: 3, other: NaN, name: 'x' });
		expect(finiteOrUndefined(NaN)).toBeUndefined();
		expect(finiteOrUndefined(4)).toBe(4);
	});
});

describe('SC-393: which statblocks belong to a hero', () => {
	test.each([
		['mcdm.beastheart.v1/monster.companion.beastheart.statblock/wolf', 'companion'],
		['mcdm.summoner.v1/monster.champion.summoner.demon.statblock/demon-lords-aspect', 'champion'],
		['mcdm.monsters.v1/monster.retainer.statblock/violent', 'retainer'],
		['mcdm.summoner.v1/monster.minion.summoner.fey.statblock/sprite-olyender', 'summoner-minion'],
		['mcdm.summoner.v1/monster.retainer.summoner.minion.statblock/gorrre', 'summoner-minion'],
		['mcdm.heroes.v1/monster.summon.elementalist.statblock/source-of-earth', 'summon'],
		['scc.v1:mcdm.beastheart.v1/monster.companion.beastheart.statblock/wolf', 'companion'],
	])('%s is hero side (%s)', (code, kind) => {
		expect(heroSideKindOf(code)).toBe(kind);
	});

	test('the Rival Summoner and its summons, every ordinary monster, a code with no type and an inline statblock are enemy side', () => {
		expect(heroSideKindOf('mcdm.summoner.v1/monster.rival.2nd-echelon.summoner.minion.statblock/ceaseless-mournling')).toBeNull();
		expect(heroSideKindOf('mcdm.summoner.v1/monster.rival.1st-echelon.statblock/rival-summoner')).toBeNull();
		expect(heroSideKindOf('mcdm.monsters.v1/monster.goblin.statblock/goblin-spinecleaver')).toBeNull();
		expect(heroSideKindOf('mcdm.monsters.v1')).toBeNull();
		expect(heroSideKindOf(undefined)).toBeNull();
	});

	test('the refusal names the creature and its kind, and says what to do (a summoner minion cannot be tracked yet)', () => {
		expect(heroSideRefusal('Wolf', 'companion')).toBe("Wolf is a beastheart companion. It belongs to a hero, so it can't be an enemy. Move it under heroes.");
		expect(heroSideRefusal('Gorrre', 'summoner-minion')).toBe(
			"Gorrre is a summoner minion. It belongs to a hero, so it can't be an enemy. Summoner minions can't be tracked on the hero side yet. To use it as an enemy, give it its own max_stamina.",
		);
		expect(heroSideRefusal('Violent', 'retainer')).toContain('is a retainer.');
		// The builder has no heroes section: it says where the fix is made.
		expect(heroSideRefusal('Wolf', 'companion', 'builder')).toBe(
			"Wolf is a beastheart companion. It belongs to a hero, so it can't be an enemy. Add it to the Heroes list of the generated tracker.",
		);
		// SC-733: the builder never writes a max_stamina, so it gets no hint about one.
		expect(heroSideRefusal('Gorrre', 'summoner-minion', 'builder')).toBe(
			"Gorrre is a summoner minion. It belongs to a hero, so it can't be an enemy. Summoner minions can't be tracked yet.",
		);
		expect(heroSideRefusal('Earth', 'summon')).toContain('is a summon.');
		expect(heroSideRefusal('Aspect', 'champion')).toContain('is a summoner champion.');
	});
});

describe('SC-733: a summoner minion with an authored max_stamina the reader accepts is not refused', () => {
	const MINION = 'mcdm.summoner.v1/monster.minion.summoner.fey.statblock/gorrre';
	const RETAINER_MINION = 'mcdm.summoner.v1/monster.retainer.summoner.minion.statblock/gorrre';

	test.each([[10], ['10'], [' 10 ']])('a summoner minion with max_stamina %p is an enemy (null), both minion code shapes', (max) => {
		expect(heroSideRefusalKind(MINION, max)).toBeNull();
		expect(heroSideRefusalKind(`scc.v1:${MINION}`, max)).toBeNull();
		expect(heroSideRefusalKind(RETAINER_MINION, max)).toBeNull();
	});

	test.each([[undefined], [null], [''], [0], [-3], [60.5], ['60.5'], ['0'], ['= yours'], ['5 | 6'], [NaN], [Infinity]])(
		'a summoner minion with max_stamina %p is still refused: the reader says "not set" or nothing',
		(max) => {
			expect(heroSideRefusalKind(MINION, max)).toBe('summoner-minion');
		},
	);

	test.each([
		['mcdm.beastheart.v1/monster.companion.beastheart.statblock/wolf', 'companion'],
		['mcdm.summoner.v1/monster.champion.summoner.demon.statblock/aspect', 'champion'],
		['mcdm.monsters.v1/monster.retainer.statblock/violent', 'retainer'],
		['mcdm.heroes.v1/monster.summon.elementalist.statblock/source-of-earth', 'summon'],
	])('%s keeps its refusal whatever max_stamina it has (%s)', (code, kind) => {
		expect(heroSideRefusalKind(code, 40)).toBe(kind);
	});

	test('with no authored max (the builder), it is exactly heroSideKindOf; an enemy code stays null', () => {
		expect(heroSideRefusalKind(MINION)).toBe('summoner-minion');
		expect(heroSideRefusalKind('mcdm.monsters.v1/monster.goblin.statblock/goblin-spinecleaver', 40)).toBeNull();
		expect(heroSideRefusalKind(undefined, 40)).toBeNull();
	});
});
