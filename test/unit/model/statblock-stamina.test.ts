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
import { heroSideKindOf, heroSideRefusal } from '@model/HeroSide';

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
	test('a quoted "60" is accepted; 0, a negative and NaN mean "not set"; text is invalid', () => {
		expect(readAuthoredMax('60')).toEqual({ kind: 'number', value: 60 });
		expect(readAuthoredMax(30)).toEqual({ kind: 'number', value: 30 });
		expect(readAuthoredMax(0)).toEqual({ kind: 'unset', keep: true });
		expect(readAuthoredMax(-4)).toEqual({ kind: 'unset', keep: true });
		expect(readAuthoredMax('0')).toEqual({ kind: 'unset', keep: true });
		expect(readAuthoredMax(NaN)).toEqual({ kind: 'unset', keep: false });
		expect(readAuthoredMax(Infinity)).toEqual({ kind: 'unset', keep: false });
		expect(readAuthoredMax('lots')).toEqual({ kind: 'invalid' });
		expect(readAuthoredMax(undefined)).toEqual({ kind: 'absent' });
		expect(readAuthoredMax(null)).toEqual({ kind: 'absent' });
	});

	test('normalizeAuthoredMax rewrites the holder in place: "60" becomes 60, 0 and NaN become undefined, nothing else is touched', () => {
		const quoted = { max_stamina: '60' as unknown, name: 'a' };
		normalizeAuthoredMax(quoted);
		expect(quoted).toEqual({ max_stamina: 60, name: 'a' });
		const zero = { max_stamina: 0 as unknown };
		normalizeAuthoredMax(zero);
		expect(zero.max_stamina).toBeUndefined();
		const bad = { max_stamina: 'lots' as unknown };
		normalizeAuthoredMax(bad);
		expect(bad.max_stamina).toBe('lots');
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
			"Gorrre is a summoner minion. It belongs to a hero, so it can't be an enemy. Summoner minions can't be tracked yet.",
		);
		expect(heroSideRefusal('Violent', 'retainer')).toContain('is a retainer.');
		expect(heroSideRefusal('Earth', 'summon')).toContain('is a summon.');
		expect(heroSideRefusal('Aspect', 'champion')).toContain('is a summoner champion.');
	});
});
