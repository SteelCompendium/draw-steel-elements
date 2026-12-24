// Plan 14 Task 1 (D5 §2.5/§8.4) — the lenient, pure roll-expression parser.
import { parseRollExpression } from '../../../src/framework/roll/parse';

test('"Power Roll + Reason" → power-roll + reason keyword', () => {
	expect(parseRollExpression('Power Roll + Reason')).toEqual({
		mode: 'power-roll', characteristic: 'reason', raw: 'Power Roll + Reason',
	});
});

test('"2d10 + 5" → power-roll, flatBonus 5, explicit dice', () => {
	expect(parseRollExpression('2d10 + 5')).toEqual({
		mode: 'power-roll', flatBonus: 5, dice: { count: 2, sides: 10 }, raw: '2d10 + 5',
	});
});

test('"Might test" → test mode + might', () => {
	expect(parseRollExpression('Might test')).toEqual({
		mode: 'test', characteristic: 'might', raw: 'Might test',
	});
});

test('"1d6 + 3" → dice {1,6} + flatBonus 3', () => {
	expect(parseRollExpression('1d6 + 3')).toEqual({
		mode: 'power-roll', flatBonus: 3, dice: { count: 1, sides: 6 }, raw: '1d6 + 3',
	});
});

test('a characteristic keyword is never read as a number; with two, the earlier in Might, Agility, Reason, Intuition, Presence wins', () => {
	// "Power Roll + Might" must NOT read "+ might" as a number, and "Power Roll + Might or Agility" yields Might, as does
	// "Agility or Might": the order is the list's, not the line's.
	expect(parseRollExpression('Power Roll + Might or Agility')).toEqual({
		mode: 'power-roll', characteristic: 'might', raw: 'Power Roll + Might or Agility',
	});
	expect(parseRollExpression('Power Roll + Agility or Might').characteristic).toBe('might');
});

test('case-insensitive keywords', () => {
	expect(parseRollExpression('power roll + INTUITION').characteristic).toBe('intuition');
});

test('garbage → { mode: "power-roll", raw } and never throws', () => {
	expect(parseRollExpression('¯\\_(ツ)_/¯')).toEqual({ mode: 'power-roll', raw: '¯\\_(ツ)_/¯' });
	expect(parseRollExpression('')).toEqual({ mode: 'power-roll', raw: '' });
});

test('#286: a trailing "+ N" after a characteristic is the flat bonus, not dropped', () => {
	expect(parseRollExpression('Power Roll + Reason + 2')).toEqual({
		mode: 'power-roll', characteristic: 'reason', flatBonus: 2, raw: 'Power Roll + Reason + 2',
	});
	expect(parseRollExpression('Might test +1')).toEqual({
		mode: 'test', characteristic: 'might', flatBonus: 1, raw: 'Might test +1',
	});
	// Only a number at the very end is a bonus.
	expect(parseRollExpression('Power Roll + 2 + Agility').flatBonus).toBeUndefined();
});

test('SC-740: every signed number in the run at the end of the line is added up', () => {
	const bonus = (line: string) => parseRollExpression(line).flatBonus;
	expect(bonus('Power Roll + Reason + 2 + 1')).toBe(3);
	expect(bonus('Power Roll + Reason - 1')).toBe(-1);
	expect(bonus('Power Roll + Reason + 2 - 1')).toBe(1);
	expect(bonus('Power Roll + Reason + 2 + -1')).toBe(1);
	expect(bonus('Power Roll + Reason + -1')).toBe(-1);
	expect(bonus('Power Roll+Reason+2+1')).toBe(3);
	expect(bonus('Power Roll + Reason-1')).toBe(-1);
	expect(bonus('Power Roll + Reason + 2 + 1  ')).toBe(3);
	expect(bonus('2d10 - 1')).toBe(-1);
	expect(bonus('Might test -1')).toBe(-1);
});

test('SC-740: the minus sign U+2212 and the en dash U+2013 subtract like a hyphen', () => {
	expect(parseRollExpression('Power Roll + Reason \u2212 1').flatBonus).toBe(-1);
	expect(parseRollExpression('Power Roll + Reason \u2013 1').flatBonus).toBe(-1);
	expect(parseRollExpression('Power Roll + Reason + 3 \u2212 1 \u2013 1').flatBonus).toBe(1);
	expect(parseRollExpression('Power Roll + Reason + \u22121').flatBonus).toBe(-1);
});

test('SC-740: "1d6-2" → dice {1,6} + flatBonus -2', () => {
	expect(parseRollExpression('1d6-2')).toEqual({
		mode: 'power-roll', flatBonus: -2, dice: { count: 1, sides: 6 }, raw: '1d6-2',
	});
});

test('SC-740: a number before the end run stays ignored, and a line ending in no number has no flatBonus', () => {
	expect(parseRollExpression('Power Roll - 1 + Agility')).not.toHaveProperty('flatBonus');
	expect(parseRollExpression('Power Roll + 2 + Agility')).not.toHaveProperty('flatBonus');
	expect(parseRollExpression('Power Roll + 5 + Agility - 1').flatBonus).toBe(-1);
});
