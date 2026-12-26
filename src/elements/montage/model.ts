// D8 Task 6 (spec §4.2) — montage model.ts: parse + serialize for `ds-montage`, a BRAND
// NEW element with no legacy predecessor (unlike negotiation/counter) — so there is no
// external byte-compat oracle to transcribe; the contract is self-referential, the same
// convention D8 Task 4's encounter/model.ts established: parse builds a plain object in
// FIXED schema key order, materializing defaults ONLY for the brief's explicit list —
// never for a key the input already fixes, and never inventing a key the input omits.
//
// SC-191 (impl spec §B) extends the schema PURELY ADDITIVELY: two new optional keys,
// `description` (the Director's brief, read-only prose rendered above the board) and
// `entries` (the board's per-cell records, `MontageEntry[]`). Nothing existing is
// renamed, retyped, removed or reordered (§B.2). Fixed key order (§B.5): title,
// description, rounds, success_limit, failure_limit, successes, failures, participants,
// entries, current_round, _dse_anchor — produced by assigning fields onto `model` in
// exactly that order below, the technique the pre-SC-191 code already relied on for
// `stringifyYaml(model)` to emit schema order. Entry key order (§B.5): hero, round,
// result, skill, note. That is the whole backward-compatibility story (§B.4): an
// old-shape block parses into the same model with description/entries left `undefined`,
// and serializes back byte-identical because an absent optional key is never
// materialized — this makes serialize(parse(x)) reproduce x's own bytes whenever x
// already carries the full field set in schema order (montage-serialize.test.ts's
// oracle, extended by SC-191 to cover the two new keys the same way).
//
// success_limit/failure_limit are Director-set free-entry numbers (REF §7/AGENT 95) with
// NO textually-supported default — they fall back to 0 only so an incompletely-authored
// block still type-checks as a plain `number`, never silently promoted into a "real"
// limit (see montageOutcome's `> 0` guard below, which stops a 0 limit from reading as
// perpetually "reached").
//
// SC-482 contract (narrows the "serialize(parse(x)) reproduces x" story ONLY for keys absent
// from the source): the six materialized defaults (rounds 2, success_limit/failure_limit 0,
// successes/failures 0, current_round 1) used to leak into the user's note on the first write
// (a block with `title` + the two limits came back with `successes: 0`, `failures: 0`,
// `current_round: 1`). A key is now OMITTED from the written block iff it was ABSENT from the
// parsed source AND its value at write time still equals the default the parser filled in.
// Every key the source declared is written (even if equal to its default); an absent key whose
// value changed is written (Add round writes `rounds`); key ORDER is §B.5's fixed order,
// unchanged. The record lives in src/elements/shared/undeclaredDefaults.ts.
import { recordingDefaults, stringifyOmittingUntouched } from '../shared/undeclaredDefaults';

/** `skills_used` is OPTIONAL: a hand-written roster may only name its heroes. A hero with no
 *  key (or an empty `skills_used:`, which YAML parses to `null`) has used no skills, and a
 *  write that does not change the hero's skills must not add the key to the note — only the
 *  first skill actually logged for the hero creates it (see `addSkillOccurrence`). Read it
 *  through `skillsOf`, never `p.skills_used` directly. */
export interface MontageParticipant {
	name: string;
	skills_used?: string[];
}

/** True for an item that is a hero: an object with a non-empty string `name`. */
function isHero(item: unknown): item is MontageParticipant {
	if (item === null || typeof item !== 'object' || Array.isArray(item)) return false;
	const name = (item as Record<string, unknown>).name;
	return typeof name === 'string' && name.length > 0;
}

/** True for a hand-typed item that carries nothing at all: `- `, `- ''`, a list or a mapping holding
 *  only nulls (`- []`, `- [~]`, `- {}`, `- name:`, `- {name: }`, `- skills_used:`). `parse` does not
 *  keep it and a write therefore does not write it back (§B.5: never emit `null`). Anything holding
 *  a non-null value (`0`, `false`, `" "`, a nested list) is not empty and is always kept. */
function isEmptyItem(item: unknown): boolean {
	if (item === null || item === undefined || item === '') return true;
	const isNull = (v: unknown): boolean => v === null || v === undefined;
	if (Array.isArray(item)) return item.every(isNull);
	return typeof item === 'object' && Object.values(item).every(isNull);
}

/**
 * SC-610 — the heroes on the board, in roster order. `model.participants` is the list AS TYPED:
 * a hand-written block can hold an item that is not a hero (`- 7`, `- Ash`, `- nmae: Ash`,
 * `name: ''`, `name: 7`), and a write must give it back untouched, in its place (the same
 * no-churn rule as `MontageEntry`'s L-2), so `parse` cannot filter it out of the list. Every
 * place that READS a hero goes through this instead of `model.participants` — never `.name`
 * on a raw item. The returned objects are the list's own, so a write to one lands in the note.
 */
export function montageRoster(m: MontageModel): MontageParticipant[] {
	const list = m.participants;
	return Array.isArray(list) ? list.filter(isHero) : [];
}

/** The hero's skills used so far — empty for a missing or `null` list; a hand-typed scalar
 *  (`skills_used: Climb`) reads as a one-item list. A read only: callers must not mutate the
 *  result (it may be a shared frozen empty array, or a fresh one-item array). */
const NO_SKILLS: readonly string[] = Object.freeze([]);
function skillsOf(p: MontageParticipant): readonly string[] {
	const v: unknown = p.skills_used;
	if (Array.isArray(v)) return v as string[];
	return typeof v === 'string' && v !== '' ? [v] : NO_SKILLS;
}

/** Turns a hand-typed scalar into a real list in place. Only called on the way to a write
 *  that changes the hero's skills, so a write that changes nothing leaves the scalar as typed. */
function listifyScalarSkills(p: MontageParticipant): void {
	const v: unknown = p.skills_used;
	if (typeof v === 'string' && v !== '') p.skills_used = [v];
}

/** §B.2 — one logged test on the board. `skill`/`note` are omitted when empty, never
 *  serialized as `null` or `''` (§B.5). There is deliberately no `rider` field — the
 *  cheat sheet's "with a reward"/"with a consequence" vocabulary is rules text, never
 *  recorded on the board; a Director who wants to remember a consequence uses `note`. */
export type MontageResult = 'success' | 'failure' | 'assist';

/**
 * `result` is a bare `string`, NOT narrowed to `MontageResult` — a deliberate widening,
 * fix-round-1 L-2 (owner ruling, not the reviewer's own first-draft fix). A Director typo
 * (`result: sucess`) used to drop the WHOLE entry, note included, silently — the next
 * debounced write would then erase it from the note on disk with no trace. `readEntry`
 * only requires `result` to be a non-empty STRING. An action whose `result` is the wrong TYPE (a
 * number, `null`) is left off the board but stays in the note as typed (GH #244).
 * An entry whose `result` isn't one of the three known values
 * round-trips through parse→serialize byte-for-byte untouched (§B.5), and the view renders
 * it exactly like "nothing recorded" (`data-kind` `none`) — but its `note`, if any, is NOT
 * lost: the cell's note mark still shows and the text still lists in the outcome band,
 * because neither reads `result` to decide whether a note exists. Use
 * `isKnownMontageResult` to narrow to `MontageResult` before indexing anything keyed by it
 * (e.g. `Record<MontageResult, …>`).
 */
export interface MontageEntry {
	hero: string;
	round: number;
	result: string;
	skill?: string;
	note?: string;
}

/** True for one of the three values the board actually knows how to draw a seal for. */
export function isKnownMontageResult(result: string): result is MontageResult {
	return result === 'success' || result === 'failure' || result === 'assist';
}

/**
 * SC-625 — a key the montage does not read (a Director's own `table_notes:` at the top of the block, a `dc:` on a
 * logged action) is carried as an OWN property of the model / entry, after the known ones, and `serialize` writes it
 * back after the known keys in its original relative order. "Known" is every key the montage READS (there is no legacy
 * spelling or alias to account for: each key is read under exactly one name), including one it reads and then leaves
 * off because the value is empty (`skill: ''`) — that stays dropped as before.
 * The value is carried as it parsed (a nested map or list included); its formatting is whatever `stringifyYaml` does
 * today (SC-599's question, not this one).
 *
 * Placement: a logged action follows the top-level rule (the known keys in spec §B.5 order, then the unknown ones in
 * their original order). `participants` items are not covered here: they keep SC-610's as-typed contract (the raw typed
 * objects, nothing rebuilt) and already give their own extra keys back. The difference is deliberate.
 *
 * Two things to know. (1) A key that looks like an integer (`2024:`) is written FIRST, ahead of the known keys, and
 * comes back quoted: that is JavaScript's own object key order, not a choice, and a unit test pins it. (2) Never put a
 * non-schema own property on the model or on an entry (a cache, a flag): `serialize` writes every own key outside the
 * known sets back into the note.
 */
const KNOWN_MODEL_KEYS: ReadonlySet<string> = new Set([
	'title', 'description', 'rounds', 'success_limit', 'failure_limit', 'successes', 'failures',
	'participants', 'entries', 'current_round', '_dse_anchor',
]);
const KNOWN_ENTRY_KEYS: ReadonlySet<string> = new Set(['hero', 'round', 'result', 'skill', 'note']);

/** The own enumerable string keys of `source` that are not in `known`, as pairs in their original order; none for a
 *  value that is not a mapping (a string or a list would otherwise yield its indices). */
function unknownPairs(source: unknown, known: ReadonlySet<string>): [string, unknown][] {
	if (source === null || typeof source !== 'object' || Array.isArray(source)) return [];
	return Object.entries(source).filter(([key]) => !known.has(key));
}

/** Copies the pairs onto `target` as own data properties. `defineProperty`, never an assignment: a hand-written
 *  `__proto__:` key must become a plain own key, not set the prototype of the object it lands on. */
function carryUnknown(target: object, pairs: [string, unknown][]): void {
	for (const [key, value] of pairs) {
		Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
	}
}

export interface MontageModel {
	title?: string;
	description?: string;
	rounds: number;
	success_limit: number;
	failure_limit: number;
	successes: number;
	failures: number;
	/** The value as typed, so `unknown`: a list whose items may not be heroes, or even a non-list
	 *  (`participants: Kira`), both written back untouched. Read heroes only through `montageRoster`
	 *  (a `.name` on this does not compile, on purpose). */
	participants?: unknown;
	entries?: MontageEntry[];
	current_round: number;
	_dse_anchor?: string;
}

/**
 * GH #244 — what the Director typed for one logged action, where the board reads it as something else: a quoted round
 * (`round: "2"`), or a `skill` / `note` that is not text. `text` is how the value reads, `undefined` for a map or list, which
 * the board ignores. Keyed by the entry object (a copy of an entry loses it) and module-private, for the same reason as
 * `TypedValues` below. `orderEntry` writes the raw value back only while the entry still holds the value it was read as.
 */
interface TypedEntryValues {
	round?: { value: number; raw: unknown };
	skill?: { text: string | undefined; raw: unknown };
	note?: { text: string | undefined; raw: unknown };
}
const typedEntryValues = new WeakMap<MontageEntry, TypedEntryValues>();

/** Reads an action's optional `skill` / `note`. Empty values (`''`, `null`, `[]`) read as absent and are not written back
 *  (§B.5); a number or boolean reads as its text, like `title`; a map or list reads as absent but is remembered for the write. */
function readEntryText(key: 'skill' | 'note', raw: unknown, typed: TypedEntryValues): string | undefined {
	if (isEmptyItem(raw)) return undefined;
	if (typeof raw === 'string') return raw;
	const text = typeof raw === 'number' || typeof raw === 'boolean' ? String(raw) : undefined;
	typed[key] = { text, raw };
	return text;
}

/**
 * Reads one raw `entries[]` item, or returns `undefined` when the board cannot use it: `hero` must be non-empty text, `round` a
 * finite number (a quoted one reads as that number, SC-628's rule) and `result` non-empty text. The montage never makes up a
 * hero name or a round nobody typed; the caller keeps such an item as typed (GH #244). `hero: 5` is not read as the text "5":
 * a hero typed as `name: 5` is not on the board either (`isHero`). An unrecognised `result` text is still a
 * usable entry (fix-round-1 L-2 — see `MontageEntry`'s own doc comment).
 */
function readEntry(raw: unknown): MontageEntry | undefined {
	if (raw === null || typeof raw !== 'object') return undefined;
	const r = raw as Record<string, unknown>;
	const round = typeof r.round === 'string' ? numberFromText(r.round) : r.round;
	if (typeof r.hero !== 'string' || r.hero.length === 0) return undefined;
	if (typeof round !== 'number' || !Number.isFinite(round)) return undefined;
	if (typeof r.result !== 'string' || r.result.length === 0) return undefined;
	const entry: MontageEntry = { hero: r.hero, round, result: r.result };
	const typed: TypedEntryValues = {};
	if (round !== r.round) typed.round = { value: round, raw: r.round };
	const skill = readEntryText('skill', r.skill, typed);
	if (skill !== undefined) entry.skill = skill;
	const note = readEntryText('note', r.note, typed);
	if (note !== undefined) entry.note = note;
	if (Object.keys(typed).length > 0) typedEntryValues.set(entry, typed);
	carryUnknown(entry, unknownPairs(r, KNOWN_ENTRY_KEYS)); // SC-625
	return entry;
}

/**
 * GH #244 — the `entries` value as typed, remembered only when a list of the board's actions would not give it back. `list` is every item in
 * its typed order: an action the board reads, or the raw item it leaves off. `raw` is a whole value the board
 * cannot read (`entries: text`, a map of actions). `single` is the one action typed straight under `entries:` without its `- `.
 * `entriesToWrite` puts them back.
 */
type EntrySlot = { entry: MontageEntry } | { raw: unknown };
type TypedEntries = { list: EntrySlot[] } | { raw: unknown } | { single: MontageEntry };

/** Says so in the console when an action's `result` is text the board does not know (a Director's typo). */
function warnUnknownResult(entry: MontageEntry, raw: unknown): void {
	if (isKnownMontageResult(entry.result)) return;
	console.warn(
		`Draw Steel Elements: montage entry for "${entry.hero}" round ${entry.round} has an unrecognised result "${entry.result}" — preserved as-is, rendered as unrecorded`,
		raw,
	);
}

/** Reads the whole raw `entries` value. `undefined` when there is no action the board can use, so the caller never materializes an
 *  empty `[]` (§B.5). What the board cannot read is remembered on `typed`, so a write gives it back; an item with nothing in it
 *  (`isEmptyItem`) is not kept, as in `participants`. Each thing the board leaves off or does not recognise is `console.warn`ed. */
function readEntries(raw: unknown, typed: TypedValues): MontageEntry[] | undefined {
	if (isEmptyItem(raw)) return undefined;
	if (!Array.isArray(raw)) {
		// One action typed without its dash. It must be read now: left unread, it would appear on the board by itself after the next
		// logged action turned `entries` into a list.
		const single = readEntry(raw);
		if (single !== undefined) {
			warnUnknownResult(single, raw);
			typed.entries = { single };
			return [single];
		}
		console.warn('Draw Steel Elements: montage entries is not a list — no logged actions on the board; left as typed in the note', raw);
		typed.entries = { raw };
		return undefined;
	}
	const entries: MontageEntry[] = [];
	const list: EntrySlot[] = [];
	for (const item of raw as unknown[]) {
		const entry = readEntry(item);
		if (!entry) {
			if (isEmptyItem(item)) continue;
			console.warn(
				'Draw Steel Elements: montage skipped an entries[] item it cannot read (missing/invalid hero, round or result) — left off the board; written back as typed',
				item,
			);
			list.push({ raw: item });
			continue;
		}
		warnUnknownResult(entry, item);
		entries.push(entry);
		list.push({ entry });
	}
	if (list.length > entries.length) typed.entries = { list };
	return entries.length > 0 ? entries : undefined;
}

/**
 * SC-610 — the `participants` list as typed, minus the items that carry nothing. An item that is
 * not a hero (no `name`, an empty or non-string `name`, a bare number or word) is KEPT here so a
 * write gives it back as typed and in place — it is `montageRoster` that leaves it off the board.
 * Only an item with nothing in it (`isEmptyItem`) is not kept, so it is not written back (§B.5
 * omit empty; it would otherwise come back as `- null`). A value that is not a list at all
 * (`participants: Kira`, a mapping, a number) is KEPT raw too and written back as typed — the
 * board shows no heroes for it, and "Add a hero" wraps it as the list's first item. One
 * `console.warn` per parse names what the board skips; an all-dropped list comes back `undefined`
 * so no bare `[]` is written (L-3).
 */
function sanitizeParticipants(raw: unknown): unknown {
	if (raw === undefined || isEmptyItem(raw)) return undefined;
	if (!Array.isArray(raw)) {
		console.warn('Draw Steel Elements: montage participants is not a list — no heroes on the board; left as typed in the note until a hero is added', raw);
		return raw;
	}
	const skipped = raw.filter((item) => !isHero(item));
	if (skipped.length > 0) {
		console.warn(
			'Draw Steel Elements: montage skipped participants[] item(s) that are not a hero with a name — left off the board; one with anything in it is written back as typed, an empty one is not',
			skipped,
		);
	}
	const kept = raw.filter((item) => !isEmptyItem(item));
	return kept.length > 0 ? kept : undefined;
}

/** The six number keys with the value an absent one gets. The same table drives `parseModel` and the SC-482 record. */
const NUMBER_DEFAULTS = {
	rounds: 2, success_limit: 0, failure_limit: 0, successes: 0, failures: 0, current_round: 1,
} as const;
type NumberKey = keyof typeof NUMBER_DEFAULTS;
/** The two top-level keys the montage shows as text. */
type TextKey = 'title' | 'description';

/**
 * SC-628 — a value typed with the wrong TYPE. The model always holds the value as the type the board needs (the title as text, a
 * number key as a number), and a write gives back what the user typed for every value the montage did not change.
 *
 * What was typed lives here, module-private and keyed by the parsed model: never an own property of the model (SC-625: `serialize`
 * writes every own key outside the known sets), the same way SC-482's record of absent defaults lives in `undeclaredDefaults.ts`.
 * `title` remembers the text it was read as; a number key remembers the raw value itself. `serialize` writes a raw value back only
 * while it still READS as what the model holds, so a value the montage changed (Add a round, End round, a tally) is written as the
 * plain number it now is. A number read as itself, an absent key and a `null` are remembered as nothing: they are written as they are.
 */
interface TypedValues {
	texts: Map<TextKey, { text: string; raw: unknown }>;
	numbers: Map<NumberKey, unknown>;
	entries?: TypedEntries;
}
const typedValues = new WeakMap<object, TypedValues>();

/** A decimal number as a person types it: no hex, no `Infinity`, no empty or blank string. */
const PLAIN_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** The number a quoted number key holds, or `undefined` when the text is not a plain finite number. */
function numberFromText(text: string): number | undefined {
	const trimmed = text.trim();
	if (!PLAIN_NUMBER.test(trimmed)) return undefined;
	const n = Number(trimmed);
	return Number.isFinite(n) ? n : undefined;
}

/** A top-level text key (`title`, `description`): a number or boolean reads as its text (the raw value is remembered for the write);
 *  a map or list is refused. A string, `null` (a bare `title:`) and absent come back as they are, for the caller's own rule. */
function readText(key: TextKey, raw: unknown, typed: TypedValues): string | undefined {
	if (typeof raw === 'number' || typeof raw === 'boolean') {
		const text = String(raw);
		typed.texts.set(key, { text, raw });
		return text;
	}
	if (typeof raw === 'object' && raw !== null) throw new Error(`Invalid data: '${key}' must be text.`);
	return raw as string | undefined;
}

/** What a typed (not absent) number key reads as: a finite number as that number, a quoted one likewise, anything else (`banana`, `''`,
 *  a boolean, a map, a list, and for all six keys `.inf` / `-.inf` / `.nan`, GH #377) as the default an absent key gets. GH #246:
 *  the two round keys are also held to what the board can draw. `rounds` is a whole number of 0 or more, `current_round` one from 1
 *  to `rounds` + 1 (`rounds` + 1 = the rounds have run out, what End round on the last round writes); a fraction is rounded down first. */
function readAs(key: NumberKey, raw: unknown, rounds: number): number {
	const read = typeof raw === 'string' ? numberFromText(raw) : raw;
	const n = typeof read === 'number' && Number.isFinite(read) ? read : NUMBER_DEFAULTS[key];
	if (key !== 'rounds' && key !== 'current_round') return n;
	const whole = Math.floor(n);
	return key === 'rounds' ? Math.max(0, whole) : Math.min(Math.max(1, whole), rounds + 1);
}

/** One number key off the parsed block. Absent and `null` are the default and remembered as nothing; a raw value that is not the
 *  number it reads as is remembered for the write. `rounds` is the montage's own, which only `current_round` needs. */
function readNumber(key: NumberKey, raw: unknown, typed: TypedValues, rounds = 0): number {
	if (raw === undefined || raw === null) return NUMBER_DEFAULTS[key];
	const value = readAs(key, raw, rounds);
	if (!Object.is(value, raw)) typed.numbers.set(key, raw);
	return value;
}

function parseModel(data: unknown, _raw: string): MontageModel {
	// SC-628: a block whose body is text, a number or a list is not a montage: refuse it (a write would replace the body). An EMPTY block
	// (nothing, blank lines, only comments, a bare `null`) parses to null / undefined and is still a fresh default montage.
	if (data !== undefined && data !== null && (typeof data !== 'object' || Array.isArray(data))) {
		throw new Error('Invalid data: the block must be a map of keys.');
	}
	const d = (data ?? {}) as Partial<Record<keyof MontageModel, unknown>>;
	const model = {} as MontageModel;
	const typed: TypedValues = { texts: new Map(), numbers: new Map() };
	typedValues.set(model, typed);
	if (d.title !== undefined) model.title = readText('title', d.title, typed);
	const description = readText('description', d.description, typed);
	if (typeof description === 'string' && description.length > 0) model.description = description;
	model.rounds = readNumber('rounds', d.rounds, typed);
	model.success_limit = readNumber('success_limit', d.success_limit, typed);
	model.failure_limit = readNumber('failure_limit', d.failure_limit, typed);
	model.successes = readNumber('successes', d.successes, typed);
	model.failures = readNumber('failures', d.failures, typed);
	// Fix-round-1 L-3: an empty `participants: []` used to round-trip verbatim — §B.5 lists
	// `participants` among the omit-when-absent keys ("never emit `null`, `''` or `[]`"),
	// and the board already has its own `No heroes yet` fallback (BoardView.ts), so a bare
	// `[]` on disk carries no information an omitted key doesn't already carry.
	const participants = sanitizeParticipants(d.participants);
	if (participants !== undefined) model.participants = participants;
	const entries = readEntries(d.entries, typed);
	if (entries !== undefined) model.entries = entries;
	model.current_round = readNumber('current_round', d.current_round, typed, model.rounds);
	if (d._dse_anchor !== undefined) model._dse_anchor = d._dse_anchor as string;
	carryUnknown(model, unknownPairs(data, KNOWN_MODEL_KEYS)); // SC-625
	return model;
}

/** The keys parseModel fills a default into when the source did not declare them (SC-482). */
const PARSER_DEFAULT_KEYS = Object.keys(NUMBER_DEFAULTS) as NumberKey[];

export const parse = recordingDefaults(parseModel, PARSER_DEFAULT_KEYS);

/** The ONE way the montage assigns a number key after the parse. Whatever the user typed for that key is forgotten, so the
 *  value is written as the plain number it now is, even when it lands on the number the typed value was read as (Set limits
 *  saved over `failure_limit: banana` writes `0`; Undo clamped at 0 over `successes: banana` writes `0`). */
function setNumber(m: MontageModel, key: NumberKey, value: number): void {
	m[key] = value;
	typedValues.get(m)?.numbers.delete(key);
}

/** What `serialize` writes for `title` / `description`: the value the user typed while the model still holds the text it was read as
 *  (a number or boolean comes back a number or boolean, never `"2024"`), otherwise the model's own text. Typed `as string`: it is only
 *  ever handed to `stringifyYaml`. */
function typedText(model: MontageModel, key: TextKey, typed: TypedValues | undefined): string | undefined {
	const t = typed?.texts.get(key);
	return t !== undefined && model[key] === t.text ? (t.raw as string) : model[key];
}

/** What `serialize` writes for a number key: the typed raw value (`"3"`, `banana`, `2.5`, a map) while it still reads as the number
 *  the model holds, otherwise the number itself. Read again against the CURRENT `rounds` (GH #246): `current_round: 99` on 2 rounds
 *  is held as 3, and after Add a round that 99 would read as 4, so the 3 the card shows is written in its place. */
function typedNumber(model: MontageModel, key: NumberKey, typed: TypedValues | undefined): number {
	const raw = typed?.numbers.get(key);
	return raw !== undefined && Object.is(model[key], readAs(key, raw, model.rounds)) ? (raw as number) : model[key];
}

/** One entry in §B.5's fixed key order (hero, round, result, skill, note), then the keys the montage does not
 *  know in their original order (SC-625). A fresh object: a correction that sets `skill`/`note` on an entry that
 *  had none appends them to the entry itself, after its unknown keys, so the order is fixed here, not there.
 *  A value the montage did not change is written as it was typed (GH #244). */
function orderEntry(entry: MontageEntry): MontageEntry {
	const typed = typedEntryValues.get(entry);
	const ordered: Record<string, unknown> = {
		hero: entry.hero,
		round: typed?.round !== undefined && typed.round.value === entry.round ? typed.round.raw : entry.round,
		result: entry.result,
	};
	for (const key of ['skill', 'note'] as const) {
		const t = typed?.[key];
		const value = t !== undefined && t.text === entry[key] ? t.raw : entry[key];
		if (value !== undefined) ordered[key] = value;
	}
	carryUnknown(ordered, unknownPairs(entry, KNOWN_ENTRY_KEYS));
	return ordered as unknown as MontageEntry;
}

/** What `serialize` writes for `entries`, or `undefined` for no key. Items the board could not read go back where they were typed,
 *  among the actions still on the board; new actions follow. A value that was not a list (unread, or a single action) stays as typed
 *  while it is all there is, and becomes the list's first item once an action is logged (as `addMontageHero` does for `participants`). */
function entriesToWrite(model: MontageModel, typed: TypedEntries | undefined): unknown {
	const entries = model.entries ?? [];
	const written = entries.map(orderEntry);
	if (typed !== undefined && 'raw' in typed) return written.length > 0 ? [typed.raw, ...written] : typed.raw;
	if (typed !== undefined && 'single' in typed && entries.length === 1 && entries[0] === typed.single) return written[0];
	if (typed === undefined || 'single' in typed) return written.length > 0 ? written : undefined;
	const left = new Set(entries);
	const placed = typed.list.flatMap((slot): unknown[] => {
		if ('raw' in slot) return [slot.raw];
		return left.delete(slot.entry) ? [orderEntry(slot.entry)] : [];
	});
	return [...placed, ...[...left].map(orderEntry)]; // never empty: a list is only remembered with an unread item in it
}

/**
 * FIX ROUND 3 (review-2 M-2) — reassembles into §B.5's FIXED key order before
 * stringifying, rather than relying on `model`'s own insertion order. JS object key
 * order is insertion order, and `parse()` only ever assigns `entries`/`participants`
 * when the INPUT already carried them (§B.4's backward-compat story) — so
 * `logMontageEntry`/`addMontageHero` assigning them for the FIRST time on a
 * fresh/old-shape model inserted the key LAST (after `current_round`/`_dse_anchor`),
 * not in schema position, churning the user's file a second gratuitous time on the very
 * next parse→serialize round-trip. Reassembling here — the ONE place every write funnels
 * through — fixes every writer at once rather than auditing each mutation function for
 * "did you assign this key in the right position". Also closes the `entries: undefined`
 * key `resetMontageProgress()` used to leave enumerable-but-unset (an explicit `.length`
 * guard here, matching `parse()`'s own omit-when-empty convention, §B.5). */
export function serialize(model: MontageModel): string {
	const ordered = {} as MontageModel;
	const typed = typedValues.get(model);
	if (model.title !== undefined) ordered.title = typedText(model, 'title', typed);
	if (model.description !== undefined) ordered.description = typedText(model, 'description', typed);
	ordered.rounds = typedNumber(model, 'rounds', typed);
	ordered.success_limit = typedNumber(model, 'success_limit', typed);
	ordered.failure_limit = typedNumber(model, 'failure_limit', typed);
	ordered.successes = typedNumber(model, 'successes', typed);
	ordered.failures = typedNumber(model, 'failures', typed);
	if (model.participants !== undefined && !(Array.isArray(model.participants) && model.participants.length === 0)) {
		ordered.participants = model.participants;
	}
	const entries = entriesToWrite(model, typed?.entries);
	if (entries !== undefined) ordered.entries = entries as MontageEntry[]; // only ever handed to `stringifyYaml`
	ordered.current_round = typedNumber(model, 'current_round', typed);
	if (model._dse_anchor !== undefined) ordered._dse_anchor = model._dse_anchor;
	carryUnknown(ordered, unknownPairs(model, KNOWN_MODEL_KEYS)); // SC-625: after the known keys, in their original order
	// SC-482: `ordered` is a new object, so the record (keyed on `model`) filters it by `model`.
	return stringifyOmittingUntouched(model, ordered);
}

export type MontageOutcome = 'pending' | 'total' | 'partial' | 'failure';

/**
 * The four outcome bands (AGENT line 96 + SC-191 impl spec §I), DERIVED live — never
 * stored (spec §4.2):
 *   - pending: nothing recorded yet (successes === 0 && failures === 0) AND the montage
 *              is still live. A montage that has not started is not a Total Failure —
 *              round 1's report flagged the old 3-band read as a bug every reader hit, and
 *              mock6.js's `derive()` keys the same band off "nothing recorded" (checked
 *              FIRST, ahead of the margin math below) — mirrored here. SC-629: ONLY while
 *              live. A montage whose rounds ran out with nothing recorded is over (a limit
 *              cannot end a 0/0 montage: a positive limit needs a tally, 0 means unset),
 *              and the book is explicit that running out of time without two more
 *              successes than failures is total failure (Draw Steel Heroes:21336), so a
 *              COMPLETE 0/0 falls through to `failure` — the same word the rule line
 *              printed under it already said.
 *   - total:   successes reach success_limit.
 *   - partial: successes exceed failures by 2 or more (the book's own margin rule — the
 *              same "Partial Success needs successes to lead failures by 2" the outcome
 *              band's own rule line states). Fix-round-1 H-1: this used to additionally
 *              require `exhausted` (failures at/over failure_limit, OR past the last
 *              round), which made `partial` UNREACHABLE while the montage is still live —
 *              the "if it ended now" framing IS the hypothetical in which the montage has
 *              already ended, so gating it on a SEPARATE exhaustion check made the band
 *              word contradict the rule line printed directly under it (e.g. 5/2 at round
 *              3 of 3, not yet exhausted, printed "Total Failure" over "currently +3" —
 *              the approved mock, mock6.js:632-635, has no `exhausted` gate here and
 *              renders Partial Success for the same numbers, `sc191-r5-tracks-mid-dark.png`).
 *              The guard was pre-existing (`69eb5f7`); SC-191 slice 2 only made the
 *              contradiction visible by printing the rule line beside the band word.
 *   - failure: otherwise — a margin under 2, live or complete.
 * The `> 0` guard on success_limit stops an unset (0-default) limit from reading as
 * instantly reached.
 */
export function montageOutcome(m: MontageModel): MontageOutcome {
	if (m.successes === 0 && m.failures === 0 && !montageTallies(m).complete) return 'pending';
	if (m.success_limit > 0 && m.successes >= m.success_limit) return 'total';
	if (m.successes - m.failures >= 2) return 'partial';
	return 'failure';
}

/** True once the montage can no longer continue: a limit was reached or the rounds ran
 *  out. Not a schema field (§B.2 has no `complete` key) — always re-derived from the
 *  stored scalars, the same way montageOutcome is. */
function isExhausted(m: MontageModel): boolean {
	return (m.failure_limit > 0 && m.failures >= m.failure_limit) || m.current_round > m.rounds;
}

/**
 * §B.3 "Tallies: stored, never recomputed" — read straight off the model's own scalars.
 * **Never** derived from `entries.length` or a filter over `entries`: successes/failures
 * stay whatever the last delta write left them, which is the entire point of "stored,
 * never recomputed" — an old-shape block (no `entries` at all) or a block whose
 * `entries` disagree with its scalars (a hand-edit) both come back with their true
 * stored totals, not a recount from the board (§B.3's testable invariant).
 */
export interface MontageTallies {
	successes: number;
	failures: number;
	successLimit: number;
	failureLimit: number;
	/** Successes still needed to reach success_limit; 0 once reached or with no limit set. */
	toTotal: number;
	/** Failures still available before failure_limit is reached. */
	failuresSpare: number;
	/** The montage has run its course: a limit was reached or the rounds ran out. */
	complete: boolean;
}

export function montageTallies(m: MontageModel): MontageTallies {
	return {
		successes: m.successes,
		failures: m.failures,
		successLimit: m.success_limit,
		failureLimit: m.failure_limit,
		toTotal: Math.max(0, m.success_limit - m.successes),
		failuresSpare: Math.max(0, m.failure_limit - m.failures),
		complete: (m.success_limit > 0 && m.successes >= m.success_limit) || isExhausted(m),
	};
}

const BAND_WORD: Record<MontageOutcome, string> = {
	pending: 'Not started',
	total: 'Total Success',
	partial: 'Partial Success',
	failure: 'Total Failure',
};

/**
 * §D "outcome band (verdict / tracks / rule line …)" — the at-a-glance tail phrasing for
 * the two tracks, quoted verbatim from the settled mock
 * (`visual-harness/sc191/mock6.js`'s `outcome()`, the `merged`/`pip` design the ledger
 * settled on — see the design freeze, spec §A). The tail is TENSED: while the montage is
 * still live it reads as a countdown ("1 from Total Success", "1 more ends it"); once
 * `complete` it reads as a verdict ("the success limit, reached", "1 under the failure
 * limit") — a finished montage is not "1 more ends it" away from anything, which round 3
 * printed and round 4 caught (mock6.js:944-948, "THE TAILS ARE TENSED").
 */
export interface MontageBandCopy {
	band: MontageOutcome;
	word: string;
	successTail: string;
	failureTail: string;
}

// ------------------------------------------------------------------------------------
// SC-191 SLICE 4 — the write path (spec §C/§D): every mutation below runs from a click
// handler (view/modal code), never from render. All of them are DELTA writes onto the
// model's own scalars (§B.3's testable invariant) — nothing here ever assigns
// `successes = entries.length` or otherwise recomputes a stored total from the board.

/** True for a result that moves a tally at all (`assist` and any unrecognised typo do
 *  not — §B.3, model.ts's own `isKnownMontageResult` convention). */
function tallyKeyFor(result: string): 'successes' | 'failures' | undefined {
	if (result === 'success') return 'successes';
	if (result === 'failure') return 'failures';
	return undefined;
}

/** `sign` +1 applies an entry's contribution, -1 undoes it — the one function both
 *  "log" and "correct"/"remove" (undo-then-reapply) share, so the delta math can only
 *  ever be written once. Clamped at 0: undoing a stale/hand-edited scalar must never
 *  drive it negative. */
function applyTallyDelta(m: MontageModel, result: string, sign: 1 | -1): void {
	const key = tallyKeyFor(result);
	if (!key) return;
	setNumber(m, key, Math.max(0, m[key] + sign));
}

function findParticipant(m: MontageModel, hero: string): MontageParticipant | undefined {
	return montageRoster(m).find((p) => p.name === hero);
}

/** Removes ONE occurrence of `skill` from `hero`'s `skills_used` (§B.3: "removing an
 *  entry removes one occurrence") — a no-op when the hero or the skill isn't found. */
function removeSkillOccurrence(m: MontageModel, hero: string, skill: string | undefined): void {
	if (!skill) return;
	const p = findParticipant(m, hero);
	if (!p) return;
	// Nothing to remove (and no key to create, no scalar to rewrite) unless the hero has the skill.
	if (!skillsOf(p).includes(skill)) return;
	listifyScalarSkills(p);
	const list = p.skills_used as string[];
	list.splice(list.indexOf(skill), 1);
}

function addSkillOccurrence(m: MontageModel, hero: string, skill: string | undefined): void {
	if (!skill) return;
	const p = findParticipant(m, hero);
	if (!p) return;
	// The first skill logged for a hero with no list creates the key (SC-606).
	listifyScalarSkills(p);
	if (Array.isArray(p.skills_used)) p.skills_used.push(skill);
	else p.skills_used = [skill];
}

/** SC-627 / SC-631 — the comparison key for a typed name or skill: trimmed and case-insensitive
 *  (`" nature "` is "Nature"). `undefined` for anything that is not a non-blank string (a number
 *  or `null` in hand-typed YAML), so such items never match. */
function matchKey(v: unknown): string | undefined {
	if (typeof v !== 'string') return undefined;
	const key = v.trim().toLowerCase();
	return key === '' ? undefined : key;
}

/**
 * The skill-reuse rule (Draw Steel Heroes:21286 — "An individual character can't use
 * the same skill more than once in a montage test"), computed LIVE for the sheet's own
 * warning. Returns the board's spelling of the stored skill the typed one would reuse, or
 * `undefined` when it is free (surrounding spaces trimmed off the name). Matching is trimmed and case-insensitive (SC-631: `" nature "`
 * after "Nature" is a reuse); odd `skills_used` items (numbers, `null`, blanks) are skipped.
 * `excluding` is the entry currently being edited (if any) — its OWN contribution is
 * subtracted first (compared the same way), so correcting an entry back onto its own unchanged
 * skill never warns against itself (the same undo-then-check shape `correctMontageEntry`
 * performs for real, mirrored here as a pure read).
 */
export function reusedSkillSpelling(
	m: MontageModel,
	hero: string,
	skill: string,
	excluding?: MontageEntry,
): string | undefined {
	const key = matchKey(skill);
	if (key === undefined) return undefined;
	const p = findParticipant(m, hero);
	if (!p) return undefined;
	const used = skillsOf(p).slice();
	const ownSkill = excluding && excluding.hero === hero ? excluding.skill : undefined;
	const own = matchKey(ownSkill);
	if (ownSkill !== undefined && own !== undefined) {
		// The real write removes the exact item, so try it first; the fallback covers a stored
		// spelling that differs from the entry's own (padding, casing).
		let idx = used.indexOf(ownSkill);
		if (idx === -1) idx = used.findIndex((u) => matchKey(u) === own);
		if (idx !== -1) used.splice(idx, 1);
	}
	return used.find((u) => matchKey(u) === key)?.trim();
}

/** Boolean form of `reusedSkillSpelling`. */
export function wouldReuseSkill(
	m: MontageModel,
	hero: string,
	skill: string,
	excluding?: MontageEntry,
): boolean {
	return reusedSkillSpelling(m, hero, skill, excluding) !== undefined;
}

/** The next participant (roster order) who has not yet logged an action in the CURRENT
 *  round — what the sheet pre-fills when opened from the bottom "Log an action…" row
 *  (spec §D / round-4 report: "the current round, and the next hero who has not yet
 *  acted in it"). `undefined` when every roster hero has already acted (or the roster
 *  is empty). */
export function nextHeroToAct(m: MontageModel): string | undefined {
	const participants = montageRoster(m);
	const actedThisRound = new Set((m.entries ?? []).filter((e) => e.round === m.current_round).map((e) => e.hero));
	return participants.find((p) => !actedThisRound.has(p.name))?.name;
}

/** Logs a brand-new entry: appends to `entries[]` (materialising the array on its
 *  first write, §B.4), deltas the tally, and appends the skill occurrence. Never
 *  touches an existing entry — callers dedupe display, not the model (§B.5: "entries
 *  preserve their authored array order"). */
export function logMontageEntry(m: MontageModel, entry: MontageEntry): void {
	const entries = m.entries ?? [];
	entries.push(entry);
	m.entries = entries;
	applyTallyDelta(m, entry.result, 1);
	addSkillOccurrence(m, entry.hero, entry.skill);
}

/** Corrects an EXISTING entry (identity = object reference, as handed back by
 *  BoardView's own lookup) to a new shape in place — Scott's original ticket case
 *  ("that 13 was really a 17"). Undoes the old entry's tally/skill contribution, then
 *  applies the new one: the same "remove + log" shape §B.3 prescribes, never a
 *  recount. */
export function correctMontageEntry(m: MontageModel, existing: MontageEntry, next: MontageEntry): void {
	// An edit that leaves hero and skill as they were changes nobody's skills: skip the undo and
	// the re-apply, so a key-less hero gains no key and a keyed hero's list keeps its order.
	const sameSkill = existing.hero === next.hero && existing.skill === next.skill;
	// Likewise a correction that leaves the tally key as it was (success -> success, or assist -> a typo) moves no tally: skip both
	// deltas, so a typed `successes: "1"` is not re-typed as a number by an edit of the note, round or skill (SC-628, M3).
	const sameTally = tallyKeyFor(existing.result) === tallyKeyFor(next.result);
	if (!sameTally) applyTallyDelta(m, existing.result, -1);
	if (!sameSkill) removeSkillOccurrence(m, existing.hero, existing.skill);
	// Forget the typed value of what this changes, so changing it back later does not bring the typed one back (GH #244).
	const typed = typedEntryValues.get(existing);
	if (typed !== undefined) {
		if (existing.round !== next.round) delete typed.round;
		if (existing.skill !== (next.skill || undefined)) delete typed.skill;
		if (existing.note !== (next.note || undefined)) delete typed.note;
	}
	existing.hero = next.hero;
	existing.round = next.round;
	existing.result = next.result;
	if (next.skill) existing.skill = next.skill;
	else delete existing.skill;
	if (next.note) existing.note = next.note;
	else delete existing.note;
	if (!sameTally) applyTallyDelta(m, next.result, 1);
	if (!sameSkill) addSkillOccurrence(m, next.hero, next.skill);
}

/** Removes an entry entirely: undoes its tally/skill contribution and splices it out
 *  of `entries[]`, restoring `undefined` (never a bare `[]`, §B.5) once the list is
 *  empty again. */
export function removeMontageEntry(m: MontageModel, existing: MontageEntry): void {
	applyTallyDelta(m, existing.result, -1);
	removeSkillOccurrence(m, existing.hero, existing.skill);
	const entries = m.entries ?? [];
	const idx = entries.indexOf(existing);
	if (idx !== -1) entries.splice(idx, 1);
	m.entries = entries.length > 0 ? entries : undefined;
}

/** ⋯ "Add a round" — extends the montage's total round count by one. A Director-set
 *  config change (like `rounds:` itself), not a progress write. */
export function addMontageRound(m: MontageModel): void {
	setNumber(m, 'rounds', m.rounds + 1);
}

/** SC-627 — the board's spelling of the hero a typed name would duplicate, or `undefined` when the
 *  name is free. Matching is trimmed and case-insensitive (`" kira "` is "Kira"). Only hero items
 *  count (`montageRoster`): a bare or malformed item in `participants:` is no name. Read the LIVE
 *  model at every call; the board can change while the Add a hero window is open. */
export function montageHeroNamed(m: MontageModel, name: string): string | undefined {
	const key = matchKey(name);
	if (key === undefined) return undefined;
	return montageRoster(m).find((h) => matchKey(h.name) === key)?.name;
}

/** ⋯ "Add a hero" — appends a new roster entry with no skill history yet. Callers refuse a taken
 *  name first (`montageHeroNamed`); this stays a plain append. */
export function addMontageHero(m: MontageModel, name: string): void {
	const hero: MontageParticipant = { name, skills_used: [] };
	const list = m.participants;
	// A value that is not a list (`participants: Kira`) becomes the list's first item, so a typed
	// `{name: Kira}` turns into a real hero and a bare `Kira` stays as a skipped item.
	if (Array.isArray(list)) list.push(hero);
	else m.participants = list === undefined ? [hero] : [list, hero];
}

/** SC-690 — what "Remove a hero" does to the hero called `name`, as numbers a window can say before it is pressed. `actions` is how
 *  many logged actions go with the hero (all of them with that hero's name, the ones the board hides included: a second action for
 *  one hero and round counts in the stored tally, and would come back to life under a hero added later with the same name).
 *  `shared` is the same count when another hero of that name stays on the board: that name keeps its row, so nothing is removed. Both
 *  are 0 for a name that is not on the board. */
export interface MontageHeroRemoval {
	actions: number;
	shared: number;
}

export function montageHeroRemoval(m: MontageModel, name: string): MontageHeroRemoval {
	const rows = montageRoster(m).filter((h) => h.name === name).length;
	if (rows === 0) return { actions: 0, shared: 0 };
	const logged = (m.entries ?? []).filter((e) => e.hero === name).length;
	return rows > 1 ? { actions: 0, shared: logged } : { actions: logged, shared: 0 };
}

/** ⋯ "Remove a hero" (SC-690) — takes one hero called `name` off the board and returns true; false (nothing touched) when it cannot.
 *  `rosterIndex` is the hero's place among `montageRoster` (the chip the user pressed): with two heroes of one name it says which one
 *  goes, and the hero at that place must still be called `name` (a roster that changed under the window, SC-627, removes nothing).
 *  Without it, the FIRST hero with that name goes. The name is matched exactly, the way the board matches an action to a row
 *  (BoardView `entriesForHero`).
 *
 *  Only that one item leaves `participants` (a bare or malformed item the board skips stays as typed, in its place); when it was the
 *  last item the key goes, as an empty list does at parse (§B.5). Unless another hero of the same name is still on the board, the hero's
 *  logged actions go too, each through the delta `removeMontageEntry` applies, so a tally that no action moved is not re-typed
 *  (SC-628); the hero's `skills_used` left with the hero, so there is no skill to take back. `entries` goes back to absent once empty.
 *  Nothing else changes: rounds, the round in play, limits, title and description stay, so a montage that a limit had completed may be
 *  live again (as after Undo). */
export function removeMontageHero(m: MontageModel, name: string, rosterIndex?: number): boolean {
	const list = m.participants;
	if (!Array.isArray(list)) return false;
	const hero = rosterIndex === undefined ? montageRoster(m).find((h) => h.name === name) : montageRoster(m)[rosterIndex];
	// The re-check compares the NAME at that place. That is enough today because any outside edit closes the window before Remove can be
	// pressed (SC-650 / SC-662); a change that lets the window survive an outside edit must compare the roster item itself instead.
	if (hero === undefined || hero.name !== name) return false;
	const at = list.indexOf(hero);
	const { actions } = montageHeroRemoval(m, name);
	list.splice(at, 1);
	if (list.length === 0) delete m.participants;
	if (actions > 0) {
		const kept: MontageEntry[] = [];
		for (const entry of m.entries ?? []) {
			if (entry.hero === name) applyTallyDelta(m, entry.result, -1);
			else kept.push(entry);
		}
		m.entries = kept.length > 0 ? kept : undefined;
	}
	return true;
}

/** ⋯ "Set limits…" — the Director-set success/failure limits. Negative input is
 *  clamped to 0 (the schema's own "unset" convention, montageOutcome's `> 0` guard). */
export function setMontageLimits(m: MontageModel, successLimit: number, failureLimit: number): void {
	setNumber(m, 'success_limit', savedLimit(successLimit));
	setNumber(m, 'failure_limit', savedLimit(failureLimit));
}

/** The number a typed limit is stored as: a fraction is cut off and a negative is 0 ("no limit set"). The Set limits window shows which
 *  Difficulty button holds with this too, so its check is the number Save would write. */
export function savedLimit(typed: number): number {
	return Math.max(0, Math.trunc(typed));
}

/** SC-691 — the book's three Montage Test difficulties ("Montage Test Difficulty", Draw Steel Heroes). Moderate, not Medium: Medium is
 *  the word for a single test's difficulty, a different table. */
export type MontageDifficulty = 'easy' | 'moderate' | 'hard';
export interface MontageLimitPair {
	success: number;
	failure: number;
}

/** The book's limits for a group of FIVE heroes (success / failure). */
const FIVE_HERO_LIMITS: Readonly<Record<MontageDifficulty, MontageLimitPair>> = {
	easy: { success: 5, failure: 5 },
	moderate: { success: 6, failure: 4 },
	hard: { success: 7, failure: 3 },
};
/** "…decrease the success limit and failure limits by 1 (to a minimum of 2)…" */
const MIN_LIMIT = 2;
const BOOK_HERO_COUNT = 5;

/** SC-691 — the success / failure limit each difficulty sets for `heroCount` heroes: the five-hero numbers, minus 1 from both per hero
 *  under five (each limit floored at 2 on its own, so three heroes on Hard is 5 / 2) and plus 1 to both per hero over five. A count that
 *  is not a positive whole number (no heroes on the board, or nonsense) gets the five-hero numbers. Pure; nothing is written. */
export function montageLimitsForHeroes(heroCount: number): Record<MontageDifficulty, MontageLimitPair> {
	const count = Number.isInteger(heroCount) && heroCount > 0 ? heroCount : BOOK_HERO_COUNT;
	const shift = count - BOOK_HERO_COUNT;
	const at = (base: MontageLimitPair): MontageLimitPair => ({
		success: Math.max(MIN_LIMIT, base.success + shift),
		failure: Math.max(MIN_LIMIT, base.failure + shift),
	});
	return { easy: at(FIVE_HERO_LIMITS.easy), moderate: at(FIVE_HERO_LIMITS.moderate), hard: at(FIVE_HERO_LIMITS.hard) };
}

/** "Reset progress" (⋯ menu) / "Clear all" (the done-state bar, fix round 2) — zeroes
 *  PLAY STATE only (successes/failures/current_round/entries/each participant's
 *  skills_used); the Director-set config (title, description, rounds, limits,
 *  participant roster) survives. Extracted from the pre-slice-4
 *  MontageView.resetProgress() so both callers share one implementation rather than two
 *  hand-copies that could drift — fix round 2 (ledger 2026-09-03) removed "Clear all"
 *  from the ⋯ menu (it now lives only in the done-state bar, mirroring the mock), which
 *  is what makes "one action, two former menu labels" moot; the two callers now read as
 *  two different SURFACES for the same reset, not two menu items for it. */
export function resetMontageProgress(m: MontageModel): void {
	setNumber(m, 'successes', 0);
	setNumber(m, 'failures', 0);
	setNumber(m, 'current_round', 1);
	m.entries = undefined;
	delete typedValues.get(m)?.entries; // a reset clears every logged action, the ones the board could not read too (GH #244)
	for (const participant of montageRoster(m)) {
		// A hero with no list stays without one: resetting changes nothing for them.
		if (skillsOf(participant).length > 0 || Array.isArray(participant.skills_used)) participant.skills_used = [];
	}
}

/** FIX ROUND 2 — "End round N" (the bottom action bar, mock6.js:1460): the ONLY control
 *  that advances `current_round`. Confirmed before writing this: `model.ts` touches
 *  `current_round` in exactly two places pre-fix-2 — `parse()` (`d.current_round ?? 1`)
 *  and `resetMontageProgress()` (`= 1`) — neither of which moves it forward, so a
 *  Director had no way to leave round 1 without hand-editing the YAML. A delta write
 *  (`+= 1`), same shape as `addMontageRound`: ending the last round (`current_round`
 *  reaches `rounds + 1`) is what makes `isExhausted`/`montageTallies(m).complete` true —
 *  no separate "mark complete" step, the outcome band re-derives it live as it always
 *  has (model.ts's own `isExhausted`). The sheet keeps logging into whatever
 *  `current_round` now is. Never past `rounds + 1` (GH #246), the highest round a re-read gives. */
export function endMontageRound(m: MontageModel): void {
	setNumber(m, 'current_round', Math.min(m.current_round + 1, m.rounds + 1));
}

/** SC-334 — the round "Back to round N" (the bottom action bar) would return to, or
 *  `undefined` when the bar offers no way back. Scott: "I cant find a way to go to the
 *  previous round … if I remove round results or hit the "undo" button enough, it should
 *  be a previous round, but I have no controls to mark that." `End round N` was the only
 *  control that ever moved `current_round`, and only forward; this is its inverse.
 *
 *  Offered while the montage is live and past round 1, AND on a montage completed by
 *  running out of ROUNDS alone (`montageReopenable` — ending the last round by mistake is
 *  exactly the case Undo cannot reach, because Undo only removes entries and never un-ends
 *  a round). NOT offered once a success or failure LIMIT is reached: a limit is a verdict,
 *  and stepping the round pointer back cannot un-reach it (montageReopenable's own rule).
 *
 *  The target is clamped to `rounds`, so a hand-edited `current_round` far past the last
 *  column still comes back to a round the board actually draws. Pure pointer movement:
 *  no entry is touched, so Back then End round is a round trip that loses nothing — an
 *  entry already logged in the round being left simply sits in a round "to come". */
export function montagePreviousRound(m: MontageModel): number | undefined {
	if (montageTallies(m).complete && !montageReopenable(m)) return undefined;
	const target = Math.min(m.current_round - 1, m.rounds);
	return target >= 1 ? target : undefined;
}

/** SC-334 — "Back to round N": moves `current_round` to `montagePreviousRound(m)`. A no-op
 *  when there is no way back (the caller does not render the button in that case). */
export function backMontageRound(m: MontageModel): void {
	const target = montagePreviousRound(m);
	if (target !== undefined) setNumber(m, 'current_round', target);
}

/** FIX ROUND 2 — "Undo" (the bottom action bar, mock6.js:1459): removes the MOST
 *  RECENTLY LOGGED entry. Tie-break: `entries[]` preserves LOG ORDER (§B.5 "entries
 *  preserve their authored array order"; `logMontageEntry` always `.push()`es), so "most
 *  recent" is unambiguously the last array element — never a sort by `round`/`hero`,
 *  which would disagree with log order whenever a Director logs out of board order (the
 *  sheet's Round field allows any round, spec §D). Delegates to the same
 *  `removeMontageEntry` the sheet's own Remove button uses — one undo path, not a
 *  second hand-rolled delta. No-op on an empty/absent `entries[]` (nothing to undo —
 *  the caller disables the button on that same condition). */
export function undoLastMontageEntry(m: MontageModel): void {
	const entries = m.entries;
	if (!entries || entries.length === 0) return;
	removeMontageEntry(m, entries[entries.length - 1]);
}

/** FIX ROUND 2 — is "Reopen" offered on a COMPLETE montage? The mock only draws the
 *  button (mock6.js:1424, a static screenshot); this is the behaviour the ledger's
 *  ruling specifies: reopenable ONLY when the montage ran out of ROUNDS with neither
 *  limit reached — extending `rounds` (`addMontageRound`) makes it live again. A limit
 *  reached (success OR failure) is a FINAL verdict — "Clear all"/"Reset progress" is the
 *  only way back, matching the book's own "hit the success limit → total success;
 *  otherwise, at the failure limit or out of rounds: partial/total failure" framing
 *  (docs/gm-trackers.md's own guide text) where a limit is a verdict and running out of
 *  rounds is just running out of clock. */
export function montageReopenable(m: MontageModel): boolean {
	const tallies = montageTallies(m);
	if (!tallies.complete) return false;
	const successLimitHit = m.success_limit > 0 && m.successes >= m.success_limit;
	const failureLimitHit = m.failure_limit > 0 && m.failures >= m.failure_limit;
	return !successLimitHit && !failureLimitHit;
}

export function montageBandCopy(m: MontageModel): MontageBandCopy {
	const band = montageOutcome(m);
	const { toTotal, failuresSpare, complete } = montageTallies(m);
	// Fix-round-1 L-1: an unset limit (0, the schema default — never a real Director-set
	// limit, model.ts's own `> 0` guard convention) used to fall into the `toTotal === 0` /
	// `failuresSpare === 0` branch below and print the LIVE "reached" copy ("Total Success
	// reached" / "the limit is reached") under a band that could not possibly mean that —
	// e.g. "Not started" is exactly the `pending` state a vacuous limit always coincides
	// with at 0/0. `success_limit > 0` (m.successes >= m.success_limit) is the only way
	// `toTotal` reaches 0 while NOT complete — proof: if it were 0 while success_limit > 0,
	// montageTallies.complete's own first clause would already be true — so once the
	// vacuous case is named explicitly up front, the untensed "…reached" branches below are
	// unreachable and are removed rather than kept as dead code. Same proof, mirrored, for
	// failuresSpare/failure_limit.
	const successTail =
		m.success_limit === 0
			? 'no success limit set'
			: complete
				? toTotal === 0
					? 'the success limit, reached'
					: `${toTotal} short of the success limit`
				: toTotal === 1
					? '1 from Total Success'
					: `${toTotal} from Total Success`;
	const failureTail =
		m.failure_limit === 0
			? 'no failure limit set'
			: complete
				? failuresSpare === 0
					? 'the failure limit, reached'
					: failuresSpare === 1
						? '1 under the failure limit'
						: `${failuresSpare} under the failure limit`
				: failuresSpare === 1
					? '1 more ends it'
					: `${failuresSpare} more end it`;
	return { band, word: BAND_WORD[band], successTail, failureTail };
}
