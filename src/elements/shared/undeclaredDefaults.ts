// SC-482 — one mechanism for "a write adds no default keys the user never wrote", generalising
// SC-466's stamina-bar fix to every element whose OWN parser fills defaults into the model
// (counter, project, montage, party, encounter, negotiation, stamina-bar).
//
// The contract (SC-466, adopted by SC-482): a key is OMITTED from the written block iff it was
// ABSENT from the parsed source AND its value at write time still equals the default the parser
// filled in. Every key the source declared is written (even if equal to its default); an absent
// key whose value changed is written; key ORDER is unchanged; a model the plugin built itself
// (never parsed from a source) has no record and keeps today's whole output. A key present with
// the value `undefined` (FormModal's cleared field) counts as absent, as does a null/blank body
// (nothing declared).
//
// How it differs from SC-466's first cut (a constant default table per element):
//   1. It records the VALUE the parse filled in (a JSON snapshot), not a constant, so a derived
//      default (negotiation current_patience = initial_patience) and an object/array default
//      mutated in place later (`rolls.push`, `party.hero_count = 4`) are both compared by value.
//   2. Presence is read BEFORE the inner parse runs: party and encounter parse by mutating the
//      incoming `data` in place, so a check afterwards would see the filled value as "declared".
//   3. It records on any object, not only on a class instance, and omits from any DTO: montage
//      serializes an ordered DTO, and negotiation's nested Motivation / Pitfall are instances of
//      their own.
//
// Where the record lives: a module-private WeakMap keyed by the parsed instance — NOT an own
// property (stringifyYaml would write it, and a non-enumerable one is lost by any spread/clone),
// and per-instance, so two blocks in one note never share it. Every writer mutates the SAME parsed
// instance in place, so the entry survives them all; a re-parse (external edit, sidebar echo,
// FormModal) builds a new instance and records afresh from its new source.

import { stringifyYaml } from 'obsidian';

/** Parsed objects whose source body was null / blank (not a mapping): only these may be written back as an
 *  empty body. Negotiation, party and encounter cannot re-parse one, so a mapping source stays `{}`. (A counter
 *  and a montage can: an empty body is a fresh one.) */
const blankSource = new WeakSet<object>();

/** Per parsed object: for each key the source left absent, a JSON snapshot of the value parse filled in. */
const filled = new WeakMap<object, ReadonlyMap<string, string>>();

/** The keys of `data` as a lookup, or an empty one when the body was null / blank / not a mapping. */
function declaredOf(data: unknown): Record<string, unknown> {
	return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
}

/** Wrap a parse: reads which of `keys` the source left absent BEFORE `parse` runs, then records the
 *  values the parsed model holds for exactly those keys. */
export function recordingDefaults<M extends object>(
	parse: (data: unknown, raw: string) => M,
	keys: readonly string[],
): (data: unknown, raw: string) => M {
	return (data, raw) => {
		const declared = declaredOf(data);
		const absent = keys.filter((key) => declared[key] === undefined);
		const model = parse(data, raw);
		recordAbsentDefaults(model, absent);
		if (typeof data !== 'object' || data === null) blankSource.add(model);
		return model;
	};
}

/** Lower level, for an instance built during a parse (e.g. each negotiation Motivation): record the
 *  value `owner` holds NOW for each of `absentKeys` as "the default the parser filled in". */
export function recordAbsentDefaults(owner: object, absentKeys: readonly string[]): void {
	const snapshot = new Map<string, string>();
	for (const key of absentKeys) {
		const json = JSON.stringify((owner as Record<string, unknown>)[key]);
		if (json !== undefined) snapshot.set(key, json);
	}
	filled.set(owner, snapshot);
}

/** SC-393: after a fill that gave `keys` of `owner` a value the SOURCE never wrote (the Stamina a "Set max Stamina" click derives),
 *  record that value as "the default the parser filled in", so the key is still left out of the next write. Only the named keys are
 *  touched: every other key keeps the snapshot it had, so an edit the user made to them in between is still written. The caller names
 *  only keys it knows were absent from the source and still untouched. */
export function adoptAsDefault(owner: object, keys: readonly string[]): void {
	const snapshot = new Map(filled.get(owner) ?? []);
	for (const key of keys) {
		const json = JSON.stringify((owner as Record<string, unknown>)[key]);
		if (json !== undefined) snapshot.set(key, json);
	}
	filled.set(owner, snapshot);
}

/** True when writing `key` of `owner` would add nothing: its value is `undefined`, or it was recorded absent
 *  from the source and still JSON-equals its parse-time snapshot. SC-485: lets a caller ask the question
 *  per key (the initiative squad pool unit is written all-or-nothing). */
export function isUntouchedDefault(owner: object, key: string): boolean {
	const value = (owner as Record<string, unknown>)[key];
	if (value === undefined) return true;
	const record = filled.get(owner);
	return record !== undefined && record.has(key) && JSON.stringify(value) === record.get(key);
}

/** `dto` (default: `owner` itself) as a new object in the SAME key order, minus every key recorded
 *  absent for `owner` whose value still JSON-equals its parse-time snapshot. With no record (a model
 *  the plugin built itself) or nothing recorded, `dto` is returned unchanged. SC-485: a key in the
 *  optional `keep` set is written even when it is still an untouched default. */
export function omitUntouchedDefaults<T extends object>(
	owner: object,
	dto: T = owner as T,
	keep?: ReadonlySet<string>,
): Partial<T> {
	const record = filled.get(owner);
	if (!record || record.size === 0) return dto;
	return Object.fromEntries(
		Object.entries(dto).filter(
			([key, value]) => !(record.has(key) && JSON.stringify(value) === record.get(key) && !keep?.has(key)),
		),
	) as Partial<T>;
}

/** The serialize() tail every element shares: `omitUntouchedDefaults`, stringified and trimmed. When
 *  filtering left NO keys AND the source body was null / blank, the block is written with an empty body,
 *  so it goes back to the shape the user wrote. A mapping source (`{}`, or keys the element does not
 *  know) is written as `{}`: several elements cannot re-parse an empty body. A model with no record
 *  (built by the plugin) is stringified whole, as before. */
export function stringifyOmittingUntouched(owner: object, dto: object = owner): string {
	const kept = omitUntouchedDefaults(owner, dto);
	// yaml omits `undefined` values, so a key holding one (an unset optional field) is not content.
	if (blankSource.has(owner) && kept !== dto && Object.values(kept).every((value) => value === undefined)) return '';
	return stringifyYaml(kept).trim();
}
