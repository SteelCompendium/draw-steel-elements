// SC-693 — the one decision a list pick makes about WHERE to write: the token the list was drawn for (its stored context) against the token the note
// holds at the moment of the pick (a fresh trigger at the editor's cursor). Pure: no editor, no DOM. The call sites (`DsElementSuggest`,
// `DsSchemaSuggest`) are tested through selectSuggestion in dsSuggestMatrix / schemaSuggestMatrix.
import { decideStalePick, markPicked, pickLeftover } from '../../../src/authoring/stalePick';
import { CmEditor } from './_cmEditor';

type Pos = { line: number; ch: number };
const at = (line: number, ch: number): Pos => ({ line, ch });
const range = (line: number, from: number, to: number, query: string) => ({ start: at(line, from), end: at(line, to), query });

describe('decideStalePick: the token as the list drew it against the token the note holds now', () => {
	const STORED = range(2, 0, 6, 'sta');

	test('the token did not change: the picked row is written over the stored range', () => {
		expect(decideStalePick(STORED, range(2, 0, 6, 'sta'), 'stamina', ['stamina', 'statblock'])).toEqual({ item: 'stamina', start: at(2, 0), end: at(2, 6), stale: false });
	});

	test('the token changed, the picked row still matches the new query: it is written over the NEW range', () => {
		expect(decideStalePick(STORED, range(2, 0, 7, 'stam'), 'stamina', ['stamina'])).toEqual({ item: 'stamina', start: at(2, 0), end: at(2, 7), stale: true });
	});

	test('the token changed, the picked row no longer matches: the first row for the new query is written over the new range', () => {
		expect(decideStalePick(range(2, 0, 3, ''), range(2, 0, 7, 'stam'), 'rule', ['stamina', 'other'])).toEqual({ item: 'stamina', start: at(2, 0), end: at(2, 7), stale: true });
	});

	test('the token moved to another line with the same query: the picked row is written over the range where the token is now', () => {
		expect(decideStalePick(STORED, range(1, 0, 6, 'sta'), 'stamina', ['stamina', 'statblock'])).toEqual({ item: 'stamina', start: at(1, 0), end: at(1, 6), stale: true });
	});

	test('the token moved to another line and the new query is different: the rule for a changed query applies', () => {
		expect(decideStalePick(STORED, range(3, 4, 9, 'bl'), 'stamina', ['statblock'])).toEqual({ item: 'statblock', start: at(3, 4), end: at(3, 9), stale: true });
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
		expect(decideStalePick(STORED, range(2, 0, 7, 'stam'), a, [other, b], byId)).toEqual({ item: a, start: at(2, 0), end: at(2, 7), stale: true });
		expect(decideStalePick(STORED, range(2, 0, 7, 'stam'), a, [other, b])).toEqual({ item: other, start: at(2, 0), end: at(2, 7), stale: true });
	});
});

// The trigger run the last typed letter left pending fires after the pick, on the note exactly as the pick left it. It must not open a list.
describe('markPicked / pickLeftover: a trigger on the note exactly as the pick left it is the pick\'s leftover, not new typing', () => {
	const picked = (): CmEditor => {
		const ed = new CmEditor('```ds-stam\n\n```\n');
		ed.setCursor(at(1, 0));
		markPicked(ed as never);
		return ed;
	};

	test('the same note and cursor: leftover, however many trigger runs ask', () => {
		const ed = picked();
		expect(pickLeftover(ed as never, at(1, 0))).toBe('exact');
		expect(pickLeftover(ed as never, at(1, 0))).toBe('exact');
	});

	test('typing changes the note: not a leftover, and the mark is gone for good (the note typed back to the same text is still not one)', () => {
		const ed = picked();
		ed.replaceRange('r', at(1, 0));
		ed.setCursor(at(1, 1));
		expect(pickLeftover(ed as never, at(1, 1))).not.toBe('exact');
		ed.replaceRange('', at(1, 0), at(1, 1));
		ed.setCursor(at(1, 0));
		expect(pickLeftover(ed as never, at(1, 0))).not.toBe('exact');
	});

	test('another cursor position: not a leftover', () => {
		const ed = picked();
		expect(pickLeftover(ed as never, at(0, 3))).not.toBe('exact');
	});

	test('an editor that never picked, and another editor: not a leftover', () => {
		const ed = picked();
		const other = new CmEditor('```ds-stam\n\n```\n');
		expect(pickLeftover(other as never, at(1, 0))).toBeNull();
		expect(pickLeftover(ed as never, at(1, 0))).toBe('exact');
	});
});

describe('pickLeftover: the moment after a pick (SC-693 r3)', () => {
	let now = 5000;
	let clock: jest.SpyInstance;
	beforeEach(() => {
		now = 5000;
		clock = jest.spyOn(performance, 'now').mockImplementation(() => now);
	});
	afterEach(() => clock.mockRestore());

	const changed = (): CmEditor => {
		const ed = new CmEditor('```ds-stam\n\n```\n');
		ed.setCursor(at(1, 0));
		markPicked(ed as never);
		ed.replaceRange('\n', at(1, 0)); // the second Enter of a burst
		ed.setCursor(at(2, 0));
		return ed;
	};

	test('the note changed less than 150 ms after the pick: early (a trigger with an empty query is the pick\'s leftover); the exact match is gone', () => {
		const ed = changed();
		now = 5100;
		expect(pickLeftover(ed as never, at(2, 0))).toBe('early');
		expect(pickLeftover(ed as never, at(2, 0))).toBe('early');
	});

	test('the same, 150 ms or more after the pick: nothing, and the mark is deleted', () => {
		const ed = changed();
		now = 5150;
		expect(pickLeftover(ed as never, at(2, 0))).toBeNull();
		now = 5160;
		expect(pickLeftover(ed as never, at(2, 0))).toBeNull();
	});

	test('the note and cursor as the pick left them stay exact however late the trigger comes', () => {
		const ed = new CmEditor('```ds-stam\n\n```\n');
		ed.setCursor(at(1, 0));
		markPicked(ed as never);
		now = 9000;
		expect(pickLeftover(ed as never, at(1, 0))).toBe('exact');
	});
});
