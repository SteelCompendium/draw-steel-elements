// #264 — one mechanism for "a write keeps the YAML keys the element does not read" (a user's own `note_to_self:`), for the elements whose
// `serialize` writes a parsed model (stamina-bar, project). `ds-counter` carries its own copy of this (SC-671, elements/counter/model.ts,
// which also writes a typed value back); negotiation and montage do it per nested item.
//
// The unknown top-level keys are written after the known ones, in their original relative order, each with the value as it parsed (its
// formatting is whatever `stringifyYaml` does). "Known" is every key the element's parse READS; a known key is never carried, whatever its
// value. The framework-reserved wrapper keys (`prefs`, `collapsed`, ...) never reach `parse`: the pipeline pops them and writes them back.
//
// Where they live: a module-private WeakMap keyed by the parsed instance, NOT own properties of the model, so no YAML key can shadow a model
// field or method (`constructor`, `__proto__`). A re-parse (outside edit, sidebar refresh) builds a new instance with its own source's keys.
// A key that looks like an integer (`2024:`) is written FIRST: that is JavaScript's own object key order, as in the counter.
import { stringifyOmittingUntouched } from './undeclaredDefaults';

const unknownKeys = new WeakMap<object, ReadonlyArray<readonly [string, unknown]>>();

/** Wrap a parse: remembers, for the model it returns, the pairs of the source whose key is not in `known`. */
export function recordingUnknownKeys<M extends object>(
	parse: (data: unknown, raw: string) => M,
	known: ReadonlySet<string>,
): (data: unknown, raw: string) => M {
	return (data, raw) => {
		// Read before `parse` runs, which may change `data` in place.
		const pairs = typeof data === 'object' && data !== null && !Array.isArray(data)
			? Object.entries(data).filter(([key]) => !known.has(key))
			: [];
		const model = parse(data, raw);
		if (pairs.length > 0) unknownKeys.set(model, pairs);
		return model;
	};
}

/** `stringifyOmittingUntouched` for a model parsed through `recordingUnknownKeys`: the model's own keys, then the unknown ones. */
export function stringifyWithUnknownKeys(model: object): string {
	const pairs = unknownKeys.get(model);
	if (!pairs) return stringifyOmittingUntouched(model);
	// A pair whose key the model owns is dropped: a field missing from the `known` list must not have its live value overwritten by the source's.
	const carried = pairs.filter(([key]) => !Object.prototype.hasOwnProperty.call(model, key));
	// `fromEntries`, never an assignment: a hand-written `__proto__:` key must become a plain own key, not set the prototype.
	return stringifyOmittingUntouched(model, Object.fromEntries([...Object.entries(model), ...carried]));
}
