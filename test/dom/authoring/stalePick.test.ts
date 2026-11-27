// SC-693 — the one decision a list pick makes about WHERE to write: the token the list was drawn for (its stored context) against the token the note
// holds at the moment of the pick (a fresh trigger at the editor's cursor). Pure: no editor, no DOM. The call sites (`DsElementSuggest`,
// `DsSchemaSuggest`) are tested through selectSuggestion in dsSuggestMatrix / schemaSuggestMatrix.
import { decideStalePick } from '../../../src/authoring/stalePick';

type Pos = { line: number; ch: number };
const at = (line: number, ch: number): Pos => ({ line, ch });
const range = (line: number, from: number, to: number, query: string) => ({ start: at(line, from), end: at(line, to), query });

describe('decideStalePick: the token as the list drew it against the token the note holds now', () => {
	const STORED = range(2, 0, 6, 'sta');

	test('the token did not change: the picked row is written over the stored range', () => {
		expect(decideStalePick(STORED, range(2, 0, 6, 'sta'), 'stamina', ['stamina', 'statblock'])).toEqual({ item: 'stamina', start: at(2, 0), end: at(2, 6) });
	});

	test('the token changed, the picked row still matches the new query: it is written over the NEW range', () => {
		expect(decideStalePick(STORED, range(2, 0, 7, 'stam'), 'stamina', ['stamina'])).toEqual({ item: 'stamina', start: at(2, 0), end: at(2, 7) });
	});

	test('the token changed, the picked row no longer matches: the first row for the new query is written over the new range', () => {
		expect(decideStalePick(range(2, 0, 3, ''), range(2, 0, 7, 'stam'), 'rule', ['stamina', 'other'])).toEqual({ item: 'stamina', start: at(2, 0), end: at(2, 7) });
	});

	test('the token moved to another line with the same query: the picked row is written over the range where the token is now', () => {
		expect(decideStalePick(STORED, range(1, 0, 6, 'sta'), 'stamina', ['stamina', 'statblock'])).toEqual({ item: 'stamina', start: at(1, 0), end: at(1, 6) });
	});

	test('the token moved to another line and the new query is different: the rule for a changed query applies', () => {
		expect(decideStalePick(STORED, range(3, 4, 9, 'bl'), 'stamina', ['statblock'])).toEqual({ item: 'statblock', start: at(3, 4), end: at(3, 9) });
	});

	test('no token at the cursor any more: nothing is written', () => {
		expect(decideStalePick(STORED, null, 'stamina', [])).toBeNull();
	});

	test('the new query matches nothing: nothing is written', () => {
		expect(decideStalePick(range(2, 0, 3, ''), range(2, 0, 7, 'zzzq'), 'rule', [])).toBeNull();
	});

	test('rows are compared with the `same` function when one is given (two objects for one row), by identity otherwise', () => {
		const a = { id: 'x', n: 1 };
		const b = { id: 'x', n: 2 };
		const other = { id: 'y', n: 3 };
		const byId = (p: { id: string }, q: { id: string }) => p.id === q.id;
		expect(decideStalePick(STORED, range(2, 0, 7, 'stam'), a, [other, b], byId)).toEqual({ item: a, start: at(2, 0), end: at(2, 7) });
		expect(decideStalePick(STORED, range(2, 0, 7, 'stam'), a, [other, b])).toEqual({ item: other, start: at(2, 0), end: at(2, 7) });
	});
});
