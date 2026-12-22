// GH #244: a logged action typed with a value of the wrong type is never deleted by a write. The rules under test:
//  - a quoted `round` reads as that number and a number or boolean `skill` / `note` as its text; each is written back as typed
//    until the montage changes it;
//  - an action the board cannot read is left off it and written back as typed, in place; so is an `entries:` that is not a list, except
//    a single action typed without its dash, which is on the board and stays a map until a second one is logged;
//  - only Reset progress / Clear all, which clear every logged action, take those away.
import { parseYaml } from '../../mocks/obsidian';
import {
	parse, serialize, addMontageRound, correctMontageEntry, logMontageEntry, removeMontageEntry, removeMontageHero, resetMontageProgress,
	undoLastMontageEntry,
} from '../../../src/elements/montage/model';
import type { MontageModel } from '../../../src/elements/montage/model';

const parseLikePipeline = (source: string): MontageModel => parse(parseYaml(source), source);
const writtenEntries = (model: MontageModel): unknown => (parseYaml(serialize(model)) as Record<string, unknown>).entries;

let warn: jest.SpyInstance;
beforeEach(() => {
	warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => warn.mockRestore());

const LIST = [
	'rounds: 3',
	'participants:',
	'  - name: Kira',
	'  - name: Bram',
	'entries:',
	'  - {hero: 5, round: 1, result: success, dc: 9}',
	'  - {hero: Kira, round: 1, result: success}',
	'  - {hero: Bram, round: banana, result: failure, note: Fell in.}',
	'  - {hero: Bram, round: "2", result: failure}',
	'  - just text',
].join('\n');
const UNREAD_FIRST = { hero: 5, round: 1, result: 'success', dc: 9 };
const UNREAD_MIDDLE = { hero: 'Bram', round: 'banana', result: 'failure', note: 'Fell in.' };
const KIRA = { hero: 'Kira', round: 1, result: 'success' };
const BRAM = { hero: 'Bram', round: '2', result: 'failure' };

describe('an action the board can read once its value is converted', () => {
	test('a quoted round reads as the number and is written back quoted', () => {
		const model = parseLikePipeline('entries:\n  - {hero: Kira, round: "2", result: success}');
		expect(model.entries).toEqual([{ hero: 'Kira', round: 2, result: 'success' }]);
		addMontageRound(model);
		expect(writtenEntries(model)).toEqual([{ hero: 'Kira', round: '2', result: 'success' }]);
		expect(warn).not.toHaveBeenCalled();
	});

	test.each([['5', '5', 5], ['true', 'true', true]])('skill: %s and note: %s read as text and are written back as typed', (typed, text, raw) => {
		const model = parseLikePipeline(`entries:\n  - {hero: Kira, round: 1, result: success, skill: ${typed}, note: ${typed}}`);
		expect(model.entries).toEqual([{ ...KIRA, skill: text, note: text }]);
		expect(writtenEntries(model)).toEqual([{ ...KIRA, skill: raw, note: raw }]);
	});

	test('a map or list as the skill or note is ignored and written back as typed', () => {
		const model = parseLikePipeline('entries:\n  - {hero: Kira, round: 1, result: success, skill: [Nature, Climb], note: {a: 1}}');
		expect(model.entries).toEqual([KIRA]);
		expect(writtenEntries(model)).toEqual([{ ...KIRA, skill: ['Nature', 'Climb'], note: { a: 1 } }]);
	});

	test('nothing typed is added to the entry itself (an own key would be written to the note)', () => {
		const model = parseLikePipeline('entries:\n  - {hero: Kira, round: "1", result: success, note: {a: 1}}');
		expect(Reflect.ownKeys(model.entries![0])).toEqual(['hero', 'round', 'result']);
	});
});

describe('a correction replaces only the typed values it changes', () => {
	const SRC = 'entries:\n  - {hero: Kira, round: "1", result: success, skill: 5, note: {a: 1}}';
	const typed = { hero: 'Kira', round: '1', result: 'success', skill: 5, note: { a: 1 } };

	test('only the result changes: round, skill and note stay as typed', () => {
		const model = parseLikePipeline(SRC);
		correctMontageEntry(model, model.entries![0], { hero: 'Kira', round: 1, result: 'failure', skill: '5' });
		expect(writtenEntries(model)).toEqual([{ ...typed, result: 'failure' }]);
	});

	test('a changed round, skill and note are written as the new values, and changing them back does not bring the old ones back', () => {
		const model = parseLikePipeline(SRC);
		const entry = model.entries![0];
		correctMontageEntry(model, entry, { hero: 'Kira', round: 2, result: 'success', skill: 'Nature', note: 'New.' });
		expect(writtenEntries(model)).toEqual([{ hero: 'Kira', round: 2, result: 'success', skill: 'Nature', note: 'New.' }]);
		correctMontageEntry(model, entry, { hero: 'Kira', round: 1, result: 'success', skill: '5' });
		expect(writtenEntries(model)).toEqual([{ hero: 'Kira', round: 1, result: 'success', skill: '5' }]);
	});

	test('a cleared skill is removed', () => {
		const model = parseLikePipeline(SRC);
		correctMontageEntry(model, model.entries![0], { hero: 'Kira', round: 1, result: 'success' });
		expect(writtenEntries(model)).toEqual([{ hero: 'Kira', round: '1', result: 'success', note: { a: 1 } }]);
	});
});

describe('actions the board cannot read', () => {
	test('they are left off the board and written back as typed, each in its place', () => {
		const model = parseLikePipeline(LIST);
		expect(model.entries).toEqual([KIRA, { ...BRAM, round: 2 }]);
		expect(warn).toHaveBeenCalledTimes(3);
		addMontageRound(model);
		expect(writtenEntries(model)).toEqual([UNREAD_FIRST, KIRA, UNREAD_MIDDLE, BRAM, 'just text']);
	});

	test.each([
		['a number', 'result: 5'],
		['a map', 'result: {kind: success}'],
		['missing', 'dc: 3'],
	])('a result that is %s keeps the action in the note', (_name, part) => {
		const item = `{hero: Kira, round: 1, ${part}}`;
		const model = parseLikePipeline(`entries:\n  - ${item}`);
		expect(model.entries).toBeUndefined();
		expect(writtenEntries(model)).toEqual([parseYaml(item)]);
	});

	test('logging, undoing and removing (a hero too) change only the actions on the board', () => {
		const model = parseLikePipeline(LIST);
		logMontageEntry(model, { hero: 'Kira', round: 2, result: 'assist' });
		expect(writtenEntries(model)).toEqual([UNREAD_FIRST, KIRA, UNREAD_MIDDLE, BRAM, 'just text', { hero: 'Kira', round: 2, result: 'assist' }]);
		undoLastMontageEntry(model);
		removeMontageEntry(model, model.entries![0]);
		expect(writtenEntries(model)).toEqual([UNREAD_FIRST, UNREAD_MIDDLE, BRAM, 'just text']);
		removeMontageHero(model, 'Bram');
		expect(model.entries).toBeUndefined();
		expect(writtenEntries(model)).toEqual([UNREAD_FIRST, UNREAD_MIDDLE, 'just text']);
	});

	test('Reset progress clears every logged action, the unread ones too', () => {
		const model = parseLikePipeline(LIST);
		resetMontageProgress(model);
		expect(writtenEntries(model)).toBeUndefined();
	});

	test.each(['- ', "- ''", '- {}', '- {hero: , round: }'])('an item with nothing in it (%s) is still not written back', (item) => {
		const model = parseLikePipeline(`rounds: 2\nentries:\n  ${item}`);
		expect(writtenEntries(model)).toBeUndefined();
		expect(warn).not.toHaveBeenCalled();
	});
});

describe('entries that is not a list', () => {
	const SRC = 'rounds: 2\nentries:\n  first: {hero: Kira, round: 1, result: success}';
	const raw = { first: KIRA };

	test('it is written back as typed, with no action on the board', () => {
		const model = parseLikePipeline(SRC);
		expect(model.entries).toBeUndefined();
		expect(warn).toHaveBeenCalledTimes(1);
		addMontageRound(model);
		expect(writtenEntries(model)).toEqual(raw);
	});

	test('the first logged action makes it a list with the typed value first; undoing that action gives the map back', () => {
		const model = parseLikePipeline(SRC);
		logMontageEntry(model, { hero: 'Kira', round: 2, result: 'failure' });
		expect(writtenEntries(model)).toEqual([raw, { hero: 'Kira', round: 2, result: 'failure' }]);
		undoLastMontageEntry(model);
		expect(writtenEntries(model)).toEqual(raw);
	});

	describe('one action typed without its dash', () => {
		const ONE = 'rounds: 2\nentries:\n  hero: Kira\n  round: "1"\n  result: success';
		const typed = { ...KIRA, round: '1' };

		test('it is on the board and is written back as the map it was typed as', () => {
			const model = parseLikePipeline(ONE);
			expect(model.entries).toEqual([KIRA]);
			addMontageRound(model);
			expect(writtenEntries(model)).toEqual(typed);
			expect(warn).not.toHaveBeenCalled();
		});

		test('logging a second action makes a list of both, and a re-read shows the same two', () => {
			const model = parseLikePipeline(ONE);
			const second = { hero: 'Kira', round: 2, result: 'failure' };
			logMontageEntry(model, second);
			expect(writtenEntries(model)).toEqual([typed, second]);
			expect(parseLikePipeline(serialize(model)).entries).toEqual([KIRA, second]);
		});

		test('a correction keeps it a map, with its other values as typed', () => {
			const model = parseLikePipeline(`${ONE}\n  dc: 9`);
			correctMontageEntry(model, model.entries![0], { hero: 'Kira', round: 1, result: 'failure' });
			expect(writtenEntries(model)).toEqual({ ...typed, result: 'failure', dc: 9 });
		});

		test('undoing it removes the key, and the next logged action is a plain list', () => {
			const model = parseLikePipeline(ONE);
			undoLastMontageEntry(model);
			expect(writtenEntries(model)).toBeUndefined();
			logMontageEntry(model, { ...KIRA });
			expect(writtenEntries(model)).toEqual([KIRA]);
		});

		test('a result the board does not know warns once, as in a list', () => {
			expect(parseLikePipeline(ONE.replace('success', 'sucess')).entries).toEqual([{ ...KIRA, result: 'sucess' }]);
			expect(warn).toHaveBeenCalledTimes(1);
		});

		test('one the board cannot read is left off it and written back as typed', () => {
			const model = parseLikePipeline('entries: {hero: 5, round: 1, result: success}');
			expect(model.entries).toBeUndefined();
			expect(writtenEntries(model)).toEqual({ hero: 5, round: 1, result: 'success' });
		});
	});

	test.each(['', '{}', '[]', '{a: }'])('entries: %s holds nothing and is not written back', (typed) => {
		expect(writtenEntries(parseLikePipeline(`rounds: 2\nentries: ${typed}`))).toBeUndefined();
	});
});

test('a second parse and write changes nothing', () => {
	const once = serialize(parseLikePipeline(LIST));
	expect(serialize(parseLikePipeline(once))).toBe(once);
});
