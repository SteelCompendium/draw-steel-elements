// D8 Task 6 (spec §4.2) — montage model: parse + byte-stable serialize + the three
// derived outcome bands (AGENT 96). ds-montage has NO legacy predecessor (unlike
// negotiation/counter), so there is no external byte-compat oracle to transcribe
// against — the contract is self-referential, the same convention D8 Task 4's
// encounter-serialize.test.ts established: parse only fills defaults, never reorders a
// present key, so serialize(parse(x)) reproduces x's own bytes whenever x already
// carries the full field set in schema order.
import { parseYaml, stringifyYaml } from '../../mocks/obsidian';
import { parse, serialize, montageOutcome, logMontageEntry, addMontageHero, correctMontageEntry, endMontageRound, setMontageLimits } from '../../../src/elements/montage/model';
import type { MontageModel } from '../../../src/elements/montage/model';
import montageExample from '../../../src/elements/montage/example.yaml';

/** The example plus an anchor line, as the sidebar would stamp it (#285: the example itself carries none). */
const withAnchor = (source: string): string => `${source.trimEnd()}\n_dse_anchor: 4c19ff`;
const parseLikePipeline = (source: string): MontageModel => parse(parseYaml(source), source);

describe('T-6: montage model parse (spec §4.2 schema)', () => {
	test('parses the shipped example.yaml into the full schema', () => {
		const model = parseLikePipeline(montageExample);
		expect(model.title).toBe('Cross the Ashfall Wastes');
		expect(model.rounds).toBe(2);
		expect(model.success_limit).toBe(5);
		expect(model.failure_limit).toBe(3);
		expect(model.successes).toBe(0);
		expect(model.failures).toBe(0);
		expect(model.participants).toEqual([{ name: 'Kira', skills_used: ['Nature', 'Endurance'] }]);
		expect(model.current_round).toBe(1);
		expect(model._dse_anchor).toBeUndefined(); // #285: the sidebar stamps its own anchor; an example carries none
	});

	test('a minimal block materializes defaults ONLY for rounds(2)/successes(0)/failures(0)/current_round(1) — title/participants/_dse_anchor stay OMITTED, never invented', () => {
		const model = parseLikePipeline('success_limit: 5\nfailure_limit: 2');
		expect(model.title).toBeUndefined();
		expect(model.participants).toBeUndefined();
		expect(model._dse_anchor).toBeUndefined();
		expect(model.rounds).toBe(2);
		expect(model.successes).toBe(0);
		expect(model.failures).toBe(0);
		expect(model.current_round).toBe(1);
		expect(model.success_limit).toBe(5);
		expect(model.failure_limit).toBe(2);

		const out = serialize(model);
		expect(out).not.toContain('title:');
		expect(out).not.toContain('participants:');
		expect(out).not.toContain('_dse_anchor:');
	});

	test('a present value is never overridden by a default (rounds: 3 stays 3, not re-defaulted to 2)', () => {
		const model = parseLikePipeline('rounds: 3\nsuccesses: 4\nfailures: 1\ncurrent_round: 2');
		expect(model.rounds).toBe(3);
		expect(model.successes).toBe(4);
		expect(model.failures).toBe(1);
		expect(model.current_round).toBe(2);
	});
});

describe('T-6: serialize is byte-stable', () => {
	test('parse -> serialize on the shipped example.yaml matches a fresh stringifyYaml of the same parsed data', () => {
		const model = parseLikePipeline(montageExample);
		expect(serialize(model)).toBe(stringifyYaml(parseYaml(montageExample)).trim());
	});

	test('top-level key order is the schema order (title, rounds, success_limit, failure_limit, successes, failures, participants, current_round, _dse_anchor)', () => {
		const out = serialize(parseLikePipeline(withAnchor(montageExample)));
		const topLevelKeys = out
			.split('\n')
			.filter((line) => /^\S/.test(line))
			.map((line) => line.split(':')[0]);
		expect(topLevelKeys).toEqual([
			'title',
			'rounds',
			'success_limit',
			'failure_limit',
			'successes',
			'failures',
			'participants',
			'current_round',
			'_dse_anchor',
		]);
	});

	test('_dse_anchor round-trips', () => {
		const model = parseLikePipeline(withAnchor(montageExample));
		expect(model._dse_anchor).toBe('4c19ff');
		expect(serialize(model)).toContain('_dse_anchor: 4c19ff');
	});

	test('output is trimmed (no trailing/leading whitespace), matching every other persisted element', () => {
		const out = serialize(parseLikePipeline(montageExample));
		expect(out).not.toMatch(/\n$/);
		expect(out).not.toMatch(/^\s/);
	});

	test('round-trip stability: parse(serialize(parse(x))) deep-equals parse(x); serialize is stable on pass 2', () => {
		const m1 = parseLikePipeline(montageExample);
		const s1 = serialize(m1);
		const m2 = parseLikePipeline(s1);
		expect(m2).toEqual(m1);
		expect(serialize(m2)).toBe(s1);
	});
});

describe('T-6: montageOutcome — the four derived bands (AGENT line 96 + SC-191 impl spec §I `pending`)', () => {
	const base: MontageModel = {
		rounds: 2,
		success_limit: 5,
		failure_limit: 3,
		successes: 0,
		failures: 0,
		current_round: 1,
	};

	test('total success: successes reach success_limit', () => {
		expect(montageOutcome({ ...base, successes: 5 })).toBe('total');
	});

	test('total success wins even with a round still to go', () => {
		expect(montageOutcome({ ...base, successes: 5, current_round: 1 })).toBe('total');
	});

	test('partial success: failures at the limit (time/failures exhausted) but successes exceed failures by 2+', () => {
		// success_limit 6 keeps this off the total branch; failures === failure_limit.
		expect(
			montageOutcome({ ...base, success_limit: 6, failure_limit: 3, successes: 5, failures: 3 }),
		).toBe('partial');
	});

	test('partial success: rounds exhausted (current_round > rounds) with a 2+ margin', () => {
		expect(
			montageOutcome({ ...base, success_limit: 6, failure_limit: 4, successes: 4, failures: 2, current_round: 3 }),
		).toBe('partial');
	});

	// Fix-round-1 H-1: `montageOutcome` used to additionally require `exhausted` (failures at
	// the limit, or past the last round) for `partial`, which made the band UNREACHABLE
	// while the montage was still live — review-1's finding, reproduced live on
	// fixture-mid.yaml (5/2, margin +3, round 3 of 3, not yet exhausted): the band printed
	// "Total Failure" directly over its own rule line "…lead failures by 2 — currently +3",
	// contradicting itself. The rule is the book's own margin rule (also the outcome band's
	// rule-line text) and does not care whether the montage has actually ended — `exhausted`
	// is now dropped entirely from this branch (impl spec's own `isExhausted` helper is
	// unaffected — `montageTallies.complete` still uses it for the SEPARATE "has the montage
	// ended" question). Boundary probe (review-1's own table, `sl 6 / fl 9 / rounds 3`):
	test.each([
		// [successes, failures, current_round, rounds, expected, description]
		[3, 3, 2, 3, 'failure', 'margin 0 (successes == failures), live'],
		[4, 3, 2, 3, 'failure', 'margin +1 (not enough), live'],
		[5, 3, 2, 3, 'partial', 'margin +2, live, mid-montage (round 2 of 3) — the exact H-1 regression case'],
		[5, 3, 3, 3, 'partial', 'margin +2, live, FINAL round with actions left (current_round === rounds)'],
		[5, 3, 4, 3, 'partial', 'margin +2, rounds exhausted (current_round > rounds)'],
		[4, 3, 4, 3, 'failure', 'margin +1, rounds exhausted — still short of the +2 threshold'],
		[3, 3, 4, 3, 'failure', 'margin 0, rounds exhausted'],
	])('successes=%i failures=%i current_round=%i rounds=%i -> %s (%s)', (successes, failures, current_round, rounds, expected) => {
		expect(
			montageOutcome({ ...base, success_limit: 6, failure_limit: 9, successes, failures, current_round, rounds }),
		).toBe(expected);
	});

	test('total failure: exhausted but the margin is under 2', () => {
		expect(montageOutcome({ ...base, successes: 3, failures: 3 })).toBe('failure');
	});

	test('can-fail invariant: the band word and the outcome band\'s own rule line never disagree — a `partial` band always has a margin >= 2, a `failure` band never does', () => {
		// This is the exact contradiction H-1 fixed: a band claiming Total Failure while its
		// own rule line ("Partial Success needs successes to lead failures by 2 — currently
		// +N") states a satisfied margin. Swept across every (successes, failures) pair
		// 0..6 (skipping 0/0, which is `pending` and prints no margin rule).
		for (let s = 0; s <= 6; s++) {
			for (let f = 0; f <= 6; f++) {
				if (s === 0 && f === 0) continue;
				const band = montageOutcome({ ...base, success_limit: 100, successes: s, failures: f });
				if (band === 'total' || band === 'pending') continue; // no margin rule printed
				const margin = s - f;
				if (band === 'partial') expect(margin).toBeGreaterThanOrEqual(2);
				else expect(margin).toBeLessThan(2);
			}
		}
	});

	test('an unset (0-default) limit never reads as instantly reached — nothing recorded either, so this is the `pending` band (SC-191 slice 2), not `failure`', () => {
		expect(montageOutcome({ ...base, success_limit: 0, successes: 0 })).toBe('pending');
	});

	test('SC-191 slice 2: `pending` at 0/0 regardless of whether limits are set — nothing recorded yet is not a verdict (while the montage is live)', () => {
		expect(montageOutcome({ ...base })).toBe('pending');
		expect(montageOutcome({ ...base, success_limit: 0, failure_limit: 0 })).toBe('pending');
		expect(montageOutcome({ ...base, current_round: 2 })).toBe('pending'); // the last round, still live
	});

	// SC-629: Draw Steel Heroes:21336 — "If the heroes hit the failure limit or time runs out, and if they
	// don't have at least two more successes than failures, they suffer total failure."
	test('SC-629: a montage whose rounds ran out with nothing recorded is `failure`, not `pending`', () => {
		expect(montageOutcome({ ...base, current_round: 3 })).toBe('failure');
	});

	test('SC-629: the same holds with both limits unset (0) — running out of rounds is what completes it', () => {
		expect(montageOutcome({ ...base, success_limit: 0, failure_limit: 0, current_round: 3 })).toBe('failure');
	});

	test('SC-629: `rounds: 0` — no round to play, so time is already out at round 1: `failure` at 0/0', () => {
		expect(montageOutcome({ ...base, rounds: 0, current_round: 1 })).toBe('failure');
	});

	test('SC-629: out of rounds, 1 success / 0 failures is `failure` (margin under 2); 2 / 0 is `partial`', () => {
		expect(montageOutcome({ ...base, successes: 1, current_round: 3 })).toBe('failure');
		expect(montageOutcome({ ...base, successes: 2, current_round: 3 })).toBe('partial');
	});

	test('SC-629: with both limits set, a live 0/0 stays `pending` — a positive limit is never reached at 0/0, so only the rounds can complete a 0/0 montage', () => {
		expect(montageOutcome({ ...base, success_limit: 1, failure_limit: 1, current_round: 2 })).toBe('pending');
	});
});

// SC-191 impl spec §B — the schema grows two optional keys, `description` and `entries`
// (+ `MontageEntry`), purely additively (§B.2: "Nothing is renamed, retyped, removed or
// reordered"). §B.4 is the hard requirement under test in the first describe block below:
// an existing (pre-SC-191) block must parse, keep its tallies, and serialize back without
// losing or reordering anything the user wrote.
describe('SC-191 §B.4: backward compatibility — an old-shape block loses nothing', () => {
	const oldShapeYaml = [
		'title: Cross the Ashfall Wastes',
		'rounds: 2',
		'success_limit: 5',
		'failure_limit: 3',
		'successes: 3',
		'failures: 1',
		'participants:',
		'  - name: Kira',
		'    skills_used:',
		'      - Nature',
		'      - Endurance',
		'current_round: 2',
		'_dse_anchor: 4c19ff',
	].join('\n');

	test('parses into the same pre-SC-191 model, description/entries left undefined, tallies kept', () => {
		const model = parseLikePipeline(oldShapeYaml);
		expect(model.description).toBeUndefined();
		expect(model.entries).toBeUndefined();
		expect(model.successes).toBe(3);
		expect(model.failures).toBe(1);
		expect(model.participants).toEqual([{ name: 'Kira', skills_used: ['Nature', 'Endurance'] }]);
	});

	test('serializes back byte-identical — the compatibility proof (old-shape YAML in, same semantic YAML out)', () => {
		const model = parseLikePipeline(oldShapeYaml);
		expect(serialize(model)).toBe(stringifyYaml(parseYaml(oldShapeYaml)).trim());
		expect(serialize(model)).not.toContain('description:');
		expect(serialize(model)).not.toContain('entries:');
	});
});

describe('SC-191 §B.5: new-shape schema — key order, round-trip identity, omit-when-default', () => {
	const newShapeYaml = [
		'title: Cross the Ashfall Wastes',
		'description: Forty miles of volcanic waste, no water anywhere.',
		'rounds: 3',
		'success_limit: 6',
		'failure_limit: 3',
		'successes: 4',
		'failures: 2',
		'participants:',
		'  - name: Kira',
		'    skills_used:',
		'      - Nature',
		'      - Alertness',
		'entries:',
		'  - hero: Kira',
		'    round: 1',
		'    result: success',
		'    skill: Nature',
		'    note: Turned an ankle',
		'current_round: 3',
		'_dse_anchor: 4c19ff',
	].join('\n');

	test('round-trip identity: serialize(parse(x)) matches a fresh stringifyYaml of the same parsed data', () => {
		const model = parseLikePipeline(newShapeYaml);
		expect(serialize(model)).toBe(stringifyYaml(parseYaml(newShapeYaml)).trim());
	});

	test('parse(serialize(parse(x))) deep-equals parse(x); serialize is stable on pass 2', () => {
		const m1 = parseLikePipeline(newShapeYaml);
		const s1 = serialize(m1);
		const m2 = parseLikePipeline(s1);
		expect(m2).toEqual(m1);
		expect(serialize(m2)).toBe(s1);
	});

	test('top-level key order incl. entries: title, description, rounds, success_limit, failure_limit, successes, failures, participants, entries, current_round, _dse_anchor', () => {
		const out = serialize(parseLikePipeline(newShapeYaml));
		const topLevelKeys = out
			.split('\n')
			.filter((line) => /^\S/.test(line))
			.map((line) => line.split(':')[0]);
		expect(topLevelKeys).toEqual([
			'title',
			'description',
			'rounds',
			'success_limit',
			'failure_limit',
			'successes',
			'failures',
			'participants',
			'entries',
			'current_round',
			'_dse_anchor',
		]);
	});

	test('entry key order: hero, round, result, skill, note', () => {
		const out = serialize(parseLikePipeline(newShapeYaml));
		const entriesSection = out.split(/^entries:$/m)[1].split(/^current_round:/m)[0];
		const entryKeys = entriesSection
			.split('\n')
			.filter((line) => /^\s*-?\s*\w+:/.test(line))
			.map((line) => line.replace(/^\s*-\s*/, '').split(':')[0].trim());
		expect(entryKeys).toEqual(['hero', 'round', 'result', 'skill', 'note']);
	});

	test('description is omitted when absent, and when authored as an empty string', () => {
		const withoutDesc = parseLikePipeline('rounds: 2');
		expect(withoutDesc.description).toBeUndefined();
		expect(serialize(withoutDesc)).not.toContain('description:');

		const emptyDesc = parseLikePipeline('description: ""\nrounds: 2');
		expect(emptyDesc.description).toBeUndefined();
		expect(serialize(emptyDesc)).not.toContain('description:');
	});

	test('entries is omitted when absent, and when authored as an empty array', () => {
		const withoutEntries = parseLikePipeline('rounds: 2');
		expect(withoutEntries.entries).toBeUndefined();
		expect(serialize(withoutEntries)).not.toContain('entries:');

		const emptyEntries = parseLikePipeline('entries: []\nrounds: 2');
		expect(emptyEntries.entries).toBeUndefined();
		expect(serialize(emptyEntries)).not.toContain('entries:');
	});

	// Fix-round-1 L-3 (folded into slice 3 per the owner ruling, sc191-decisions.md
	// 2026-09-02): the fix itself (`parse`'s `d.participants.length > 0` guard, ~model.ts:155)
	// landed in fix round 1; this test is the dedicated pin the follow-up flagged as missing —
	// same pattern as `entries`' own omit-when-empty test just above, mirrored for
	// `participants` specifically rather than left to coincide with an `entries` assertion.
	test('participants is omitted when absent, and when authored as an empty array (fix-round-1 L-3)', () => {
		const withoutParticipants = parseLikePipeline('rounds: 2');
		expect(withoutParticipants.participants).toBeUndefined();
		expect(serialize(withoutParticipants)).not.toContain('participants:');

		const emptyParticipants = parseLikePipeline('participants: []\nrounds: 2');
		expect(emptyParticipants.participants).toBeUndefined();
		expect(serialize(emptyParticipants)).not.toContain('participants:');
	});

	// FIX ROUND 3 (review-2 M-2): the key-order test above (line ~264) derives from a
	// model whose `entries`/`participants` were already present in the ORIGINAL YAML —
	// `parse()` assigns them in schema position when the input already carries them, so
	// even the pre-fix `serialize` (a bare `stringifyYaml(model)`) passed that test. The
	// bug only showed on the model-MUTATION path: `logMontageEntry`/`addMontageHero`
	// assign `model.entries`/`model.participants` for the FIRST TIME on a model that
	// never had them — landing LAST in JS object insertion order (after
	// `current_round`/`_dse_anchor`), which a bare `stringifyYaml` reproduces verbatim.
	// This is the write path a real Log/Save on a fresh block or `addMontageHero` on a
	// missing roster actually takes — reproduced here directly against model.ts's own
	// mutation functions, not simulated by authoring the fields in schema order by hand.
	test('fix round 3 (M-2): logMontageEntry on a fresh (entries-less) model still serialises entries in SCHEMA position, not appended after current_round/_dse_anchor', () => {
		const model = parseLikePipeline('rounds: 2\ncurrent_round: 1\n_dse_anchor: abc123');
		expect(model.entries).toBeUndefined();
		logMontageEntry(model, { hero: 'Kira', round: 1, result: 'success' });

		const out = serialize(model);
		const topLevelKeys = out
			.split('\n')
			.filter((line) => /^\S/.test(line))
			.map((line) => line.split(':')[0]);
		// SC-482: the source declared only rounds / current_round / _dse_anchor, so the undeclared
		// defaults the log did not touch (the limits, failures) are not written; `successes` is,
		// because logging a success changed it, and `entries` still lands in SCHEMA position.
		expect(topLevelKeys).toEqual(['rounds', 'successes', 'entries', 'current_round', '_dse_anchor']);

		// The round-trip stays byte-stable on pass 2 (§B.5's own oracle), which the
		// insertion-order bug could not have satisfied either, since re-parsing puts
		// entries back in schema position on the SECOND pass even with the bug present —
		// the bug is specifically a ONE-TIME churn on the write that first materialises
		// the key, invisible to a test that only round-trips an already-correct shape.
		const reparsed = parseLikePipeline(out);
		expect(serialize(reparsed)).toBe(out);
	});

	test('fix round 3 (M-2): addMontageHero on a fresh (participants-less) model still serialises participants in SCHEMA position, before entries/current_round', () => {
		const model = parseLikePipeline('rounds: 2\ncurrent_round: 1');
		expect(model.participants).toBeUndefined();
		addMontageHero(model, 'Osric');

		const out = serialize(model);
		const topLevelKeys = out
			.split('\n')
			.filter((line) => /^\S/.test(line))
			.map((line) => line.split(':')[0]);
		// SC-482: only rounds / current_round were declared; `participants` still lands in SCHEMA position.
		expect(topLevelKeys).toEqual(['rounds', 'participants', 'current_round']);
	});

	test('skill/note are omitted per entry when empty — never serialized as null or an empty string', () => {
		const model = parseLikePipeline(
			['entries:', '  - hero: Kira', '    round: 1', '    result: success', '    skill: ""', '    note: ""', 'rounds: 2'].join('\n'),
		);
		expect(model.entries).toEqual([{ hero: 'Kira', round: 1, result: 'success' }]);
		const out = serialize(model);
		expect(out).not.toContain('skill:');
		expect(out).not.toContain('note:');
	});

	test('an entry the board cannot read is left off it, never crashes; an unrecognised (but well-typed) result stays on it (fix-round-1 L-2)', () => {
		const model = parseLikePipeline(
			[
				'entries:',
				'  - hero: Kira', // valid entry, but with a null skill and a number as the note (read as its text, GH #244)
				'    round: 1',
				'    result: success',
				'    skill: null',
				'    note: 42',
				'  - hero: 7', // wrong-type hero -> left off the board
				'    round: 1',
				'    result: success',
				'  - hero: Bo', // unrecognised (but STRING) result -> a Director typo, preserved verbatim
				'    round: 1',
				'    result: heroics',
				'rounds: 2',
			].join('\n'),
		);
		expect(model.entries).toEqual([
			{ hero: 'Kira', round: 1, result: 'success', note: '42' },
			{ hero: 'Bo', round: 1, result: 'heroics' },
		]);
	});

	test('an entry with a wrong-TYPE result (not a string at all) is left off the board — only a STRING typo stays on it (fix-round-1 L-2)', () => {
		const model = parseLikePipeline(
			['entries:', '  - hero: Kira', '    round: 1', '    result: 42', 'rounds: 2'].join('\n'),
		);
		expect(model.entries).toBeUndefined();
	});

	test("fix-round-1 L-2: an entry's note round-trips byte-for-byte even when its result is a typo — parse(serialize(parse(x))) === parse(x)", () => {
		const x = ['entries:', '  - hero: Osric', '    round: 1', '    result: sucess', '    note: Turned an ankle.', 'rounds: 2'].join('\n');
		const once = parseLikePipeline(x);
		expect(once.entries).toEqual([{ hero: 'Osric', round: 1, result: 'sucess', note: 'Turned an ankle.' }]);
		const twice = parseLikePipeline(serialize(once));
		expect(twice).toEqual(once);
	});

	describe('fix-round-1 L-2: a skipped or unrecognised entry is never SILENT — console.warn fires', () => {
		let warn: jest.SpyInstance;
		beforeEach(() => {
			warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
		});
		afterEach(() => {
			warn.mockRestore();
		});

		test('an entry the board cannot read (wrong-type hero) warns once, naming the raw item', () => {
			parseLikePipeline(['entries:', '  - hero: 7', '    round: 1', '    result: success', 'rounds: 2'].join('\n'));
			expect(warn).toHaveBeenCalledTimes(1);
			expect(String(warn.mock.calls[0][0])).toContain('skipped an entries[] item');
		});

		test('a preserved-but-unrecognised result warns once, naming the hero/round/value — distinct wording from a skipped one', () => {
			parseLikePipeline(
				['entries:', '  - hero: Osric', '    round: 3', '    result: sucess', 'rounds: 3'].join('\n'),
			);
			expect(warn).toHaveBeenCalledTimes(1);
			const message = String(warn.mock.calls[0][0]);
			expect(message).toContain('Osric');
			expect(message).toContain('round 3');
			expect(message).toContain('sucess');
			expect(message).not.toContain('skipped an entries[] item');
		});

		test('a well-formed entry warns zero times', () => {
			parseLikePipeline(['entries:', '  - hero: Kira', '    round: 1', '    result: success', 'rounds: 2'].join('\n'));
			expect(warn).not.toHaveBeenCalled();
		});
	});
});

describe('a participant with no skills_used key: no file churn (the note keeps what the Director wrote)', () => {
	const source = [
		'rounds: 2',
		'success_limit: 5',
		'failure_limit: 3',
		'successes: 0',
		'failures: 0',
		'participants:',
		'  - name: Kira',
		'  - name: Bram',
		'    skills_used: []',
		'current_round: 1',
	].join('\n');

	test('logging an action for ANOTHER hero leaves the key-less hero\'s entry byte-identical', () => {
		const m = parseLikePipeline(source);
		logMontageEntry(m, { hero: 'Bram', round: 1, result: 'success', skill: 'Climb' });
		const out = serialize(m);
		expect(out).toContain('  - name: Kira\n  - name: Bram\n    skills_used:\n      - Climb');
		expect(out).not.toMatch(/name: Kira\n\s+skills_used/);
	});

	test('an unrelated write with no skill change adds no skills_used key to anyone', () => {
		const m = parseLikePipeline(source);
		logMontageEntry(m, { hero: 'Kira', round: 1, result: 'failure' });
		const out = serialize(m);
		expect(out).toContain('  - name: Kira\n  - name: Bram\n    skills_used: []\nentries:');
	});

	test('a key-less hero who logs a skill gets the key right after `name`, with that skill', () => {
		const m = parseLikePipeline(source);
		logMontageEntry(m, { hero: 'Kira', round: 1, result: 'success', skill: 'Nature' });
		expect(serialize(m)).toContain('  - name: Kira\n    skills_used:\n      - Nature\n  - name: Bram');
	});
});

// SC-625 — a key the montage does not read is written back after the known ones, at the top of the block and on a logged action.
describe('keys the montage does not know survive a write (SC-625)', () => {
	const keysOf = (yaml: string): string[] => Object.keys(parseYaml(yaml));
	const source = [
		'table_notes: keep me',
		'title: Cross the Gap',
		'rounds: 3',
		'success_limit: 5',
		'failure_limit: 4',
		'gm_meta:',
		'  author: Sam',
		'  tags: [a, b]',
		'successes: 1',
		'failures: 0',
		'participants:',
		'  - name: Kira',
		'    skills_used: [Nature]',
		'entries:',
		'  - dc: 12',
		'    hero: Kira',
		'    round: 1',
		'    check:',
		'      roll: 17',
		'      edges: [high ground]',
		'    result: success',
		'    skill: Nature',
		'    seen_by: [Sam, Bo]',
		'current_round: 2',
		'zz_last: 9',
	].join('\n');

	test('top-level unknown keys (a scalar, a nested map, a list) come back by value after another action is logged', () => {
		const m = parseLikePipeline(source);
		logMontageEntry(m, { hero: 'Kira', round: 2, result: 'failure' });
		const out = parseYaml(serialize(m));
		expect(out.table_notes).toBe('keep me');
		expect(out.gm_meta).toEqual({ author: 'Sam', tags: ['a', 'b'] });
		expect(out.zz_last).toBe(9);
	});

	test('top-level order: the known keys in their fixed order, then the unknown ones in the order they were written', () => {
		const m = parseLikePipeline(source);
		endMontageRound(m);
		expect(keysOf(serialize(m))).toEqual([
			'title', 'rounds', 'success_limit', 'failure_limit', 'successes', 'failures', 'participants', 'entries', 'current_round',
			'table_notes', 'gm_meta', 'zz_last',
		]);
	});

	test('an action keeps its unknown keys (nested values too) while another action is logged, and they follow the five known keys in their original order', () => {
		const m = parseLikePipeline(source);
		logMontageEntry(m, { hero: 'Kira', round: 2, result: 'success', skill: 'Insight', note: 'Quick.' });
		const out = parseYaml(serialize(m));
		expect(out.entries[0]).toEqual({ hero: 'Kira', round: 1, result: 'success', skill: 'Nature', dc: 12, check: { roll: 17, edges: ['high ground'] }, seen_by: ['Sam', 'Bo'] });
		expect(Object.keys(out.entries[0])).toEqual(['hero', 'round', 'result', 'skill', 'dc', 'check', 'seen_by']);
		expect(out.entries[1]).toEqual({ hero: 'Kira', round: 2, result: 'success', skill: 'Insight', note: 'Quick.' }); // a new action has no extras
	});

	test('an action corrected to gain a note and a new skill keeps its unknown keys, still after the known ones', () => {
		const m = parseLikePipeline(source);
		correctMontageEntry(m, m.entries![0], { hero: 'Kira', round: 1, result: 'failure', skill: 'Insight', note: 'Slipped.' });
		const out = parseYaml(serialize(m));
		expect(Object.keys(out.entries[0])).toEqual(['hero', 'round', 'result', 'skill', 'note', 'dc', 'check', 'seen_by']);
		expect(out.entries[0]).toMatchObject({ result: 'failure', skill: 'Insight', note: 'Slipped.', dc: 12 });
	});

	test('Add a hero and Set limits keep the top-level unknown keys and the actions\' unknown keys', () => {
		const m = parseLikePipeline(source);
		addMontageHero(m, 'Bram');
		setMontageLimits(m, 6, 3);
		const out = parseYaml(serialize(m));
		expect(out.table_notes).toBe('keep me');
		expect(out.participants.map((p: { name: string }) => p.name)).toEqual(['Kira', 'Bram']);
		expect(out.success_limit).toBe(6);
		expect(out.entries[0].dc).toBe(12);
	});

	test('an unknown key sitting before the known ones moves behind them; serialize is stable on a second pass', () => {
		const once = serialize(parseLikePipeline(source));
		expect(serialize(parseLikePipeline(once))).toBe(once);
	});

	test('an action the board cannot read is written back with its unknown keys; the other action keeps its own (GH #244)', () => {
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const m = parseLikePipeline('entries:\n  - hero: Kira\n    result: success\n    dc: 9\n  - hero: Bram\n    round: 1\n    result: success\n    dc: 8');
		expect(m.entries).toEqual([{ hero: 'Bram', round: 1, result: 'success', dc: 8 }]);
		expect(parseYaml(serialize(m)).entries).toEqual([{ hero: 'Kira', result: 'success', dc: 9 }, { hero: 'Bram', round: 1, result: 'success', dc: 8 }]);
	});

	test('a `skill`/`note` the parser leaves off because it is empty is not resurrected as an unknown key', () => {
		const m = parseLikePipeline('entries:\n  - hero: Kira\n    round: 1\n    result: success\n    skill: ""\n    note: ~');
		expect(parseYaml(serialize(m)).entries).toEqual([{ hero: 'Kira', round: 1, result: 'success' }]);
	});

	test('a block with nothing the montage does not know serializes exactly as before (no extra keys appear)', () => {
		const known = 'rounds: 2\nsuccess_limit: 5\nfailure_limit: 3\nsuccesses: 0\nfailures: 0\ncurrent_round: 1';
		expect(keysOf(serialize(parseLikePipeline(known)))).toEqual(['rounds', 'success_limit', 'failure_limit', 'successes', 'failures', 'current_round']);
	});

	test('`__proto__`, `constructor`, `toString` and `hasOwnProperty` keys in hand-written YAML pollute nothing, do not crash and come back as plain keys, at the top level and on an action', () => {
		const text = 'rounds: 2\nsuccess_limit: 5\nfailure_limit: 3\nsuccesses: 0\nfailures: 0\nentries:\n  - hero: Kira\n    round: 1\n    result: success\n    __proto__:\n      polluted: yes\n    constructor: c-e\n    toString: s-e\n    hasOwnProperty: h-e\n__proto__:\n  polluted: yes\nconstructor: c-top\ntoString: s-top\nhasOwnProperty: h-top\ncurrent_round: 1';
		const m = parseLikePipeline(text);
		logMontageEntry(m, { hero: 'Kira', round: 2, result: 'failure' });
		const out = serialize(m);
		expect(({} as Record<string, unknown>).polluted).toBeUndefined();
		expect(Object.getPrototypeOf(m)).toBe(Object.prototype);
		expect(Object.getPrototypeOf(m.entries![0])).toBe(Object.prototype);
		expect(out).toContain('polluted');
		const back = parseYaml(out);
		expect(back.entries[1]).toEqual({ hero: 'Kira', round: 2, result: 'failure' });
		expect([back.constructor, back.toString, back.hasOwnProperty]).toEqual(['c-top', 's-top', 'h-top']);
		expect([back.entries[0].constructor, back.entries[0].toString, back.entries[0].hasOwnProperty]).toEqual(['c-e', 's-e', 'h-e']);
		expect(Object.keys(back).slice(-4)).toEqual(['__proto__', 'constructor', 'toString', 'hasOwnProperty']);
	});

	test('a key that looks like an integer is written FIRST, quoted (JavaScript key order, pinned so nobody "fixes" it by accident), at the top level and on an action', () => {
		const m = parseLikePipeline('title: T\nrounds: 2\nsuccess_limit: 1\nfailure_limit: 1\nsuccesses: 0\nfailures: 0\nnotes: a\n2024: year\nentries:\n  - hero: Kira\n    round: 1\n    result: success\n    7: seven\n    tag: x\ncurrent_round: 1');
		const out = serialize(m);
		expect(out.split('\n')[0]).toBe('"2024": year');
		expect(out.split('\n')[1]).toBe('title: T');
		expect(out).toContain('  - "7": seven\n    hero: Kira');
		expect(parseYaml(out).notes).toBe('a');
		expect(serialize(parseLikePipeline(out))).toBe(out); // and it is stable on the next pass
	});
});
