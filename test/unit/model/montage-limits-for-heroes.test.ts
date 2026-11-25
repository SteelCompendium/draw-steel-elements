// SC-691 — `montageLimitsForHeroes`: the book's "Montage Test Difficulty" table (Easy 5 / 5, Moderate 6 / 4, Hard 7 / 3 for five heroes),
// minus 1 from both limits per hero under five (each floored at 2 on its own) and plus 1 to both per hero over five.
import { montageLimitsForHeroes } from '../../../src/elements/montage/model';

const flat = (n: number): string[] => {
	const l = montageLimitsForHeroes(n);
	return [l.easy, l.moderate, l.hard].map((p) => `${p.success}/${p.failure}`);
};

describe('SC-691: montageLimitsForHeroes', () => {
	test.each([
		[1, ['2/2', '2/2', '3/2']],
		[2, ['2/2', '3/2', '4/2']],
		[3, ['3/3', '4/2', '5/2']],
		[4, ['4/4', '5/3', '6/2']],
		[5, ['5/5', '6/4', '7/3']],
		[6, ['6/6', '7/5', '8/4']],
		[8, ['8/8', '9/7', '10/6']],
	])('%i heroes: Easy, Moderate, Hard = %j', (heroes, expected) => {
		expect(flat(heroes)).toEqual(expected);
	});

	test('no heroes, and a count that is not a whole number, give the five-hero numbers', () => {
		for (const n of [0, -2, 2.5, NaN, Infinity]) expect(flat(n)).toEqual(['5/5', '6/4', '7/3']);
	});

	test('each limit is floored at 2 on its own: three heroes on Hard keep a success limit of 5 and a failure limit of 2', () => {
		expect(montageLimitsForHeroes(3).hard).toEqual({ success: 5, failure: 2 });
	});
});
