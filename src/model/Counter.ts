import {parseYaml} from "obsidian";

/** Raw YAML shape for a `ds-counter` block — every field optional, matching the
 *  pre-existing truthy-check/default pattern at each call site in `parse` below (no
 *  new runtime coercions introduced; the interface only documents what was
 *  already an implicit assumption under `any`. The one check is the block-shape one at the top of `parse`). */
interface RawCounterData {
	max_value?: number;
	current_value?: number;
	min_value?: number;
	name?: string;
	value_height?: number;
	name_height?: number;
	_dse_anchor?: string;
}

/** A decimal number as a person types it: no hex, no `Infinity`, no empty or blank string (montage's SC-628 rule). */
const PLAIN_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * #258: `current_value` as the number the ± buttons add to. A quoted number (`"5"`) is that number; anything else that is not a
 * finite number (`abc`, a map, a list, a boolean, `.nan`) is 0, the value an absent key gets, as montage does for its number keys
 * (SC-628). Before, the raw value reached the stepper, so + joined text: `"5"` became `"51"` and `{a: 1}` became `"[object Object]1"`.
 * What the user typed is not lost: elements/counter/model.ts remembers it and writes it back until the count changes (a collapse writes
 * the block without changing it). Only `current_value`, the key ± steps: `min_value` and `max_value` are left as they were, because the
 * write gives them back as typed (a counter-serialize test pins `max_value: ""`).
 */
function currentValue(value: unknown): number {
	if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
	if (typeof value === 'string' && PLAIN_NUMBER.test(value.trim())) {
		const n = Number(value.trim());
		return Number.isFinite(n) ? n : 0;
	}
	return 0;
}

export class Counter {
	max_value?: number;
	current_value: number;
	min_value: number;
	name: string;
	value_height: number;
	name_height: number;
	/** FOLLOWUPS #26 (D8 spec §1.5) — sidebar block anchor passthrough. Round-trips
	 *  untouched (assigned LAST so it serializes last, matching the other trackers'
	 *  convention); ignored by every piece of game logic in this element. `undefined`
	 *  when the block never declared `_dse_anchor:` — never coerced, so a block
	 *  without one round-trips through serialize() without the key materializing. */
	_dse_anchor?: string;

	public static parseYaml(source: string) {
		let data: unknown;
		try {
			data = parseYaml(source);
		} catch (error: unknown) {
			throw new Error("Invalid YAML format: " + (error instanceof Error ? error.message : String(error)));
		}
		return Counter.parse(data);
	}

	public static parse(data: unknown): Counter {
		// A block that is text, a number, a boolean, a list, or a value an explicit YAML tag turns into an object (`!!timestamp` a Date, `!!binary`
		// a Uint8Array, `!!set` a Set, `!!omap` a Map) is not a counter: refuse it, because a write would replace the user's text with
		// `current_value: 1`. Only a plain map is read; the tag test does not depend on which window's `Object` made the value. An EMPTY block
		// (nothing, blank lines, only comments, a bare `null`) parses to null / undefined and is a fresh counter, the one a `{}` block is. The
		// message is the one montage and negotiation use.
		if (data !== undefined && data !== null && Object.prototype.toString.call(data) !== "[object Object]") {
			throw new Error("Invalid data: the block must be a map of keys.");
		}
		const raw = (data ?? {}) as RawCounterData;
		return new Counter(
			raw.max_value,
			currentValue(raw.current_value),
			raw.min_value ? raw.min_value : 0,
			raw.name as string,
			raw.value_height ? raw.value_height : 3,
			raw.name_height ? raw.name_height : 1,
			// FOLLOWUPS #26: passed straight through, never coerced/defaulted — see the
			// field comment above.
			raw._dse_anchor);
	}

	constructor(
		max_value: number| undefined,
		current_value: number,
		min_value: number,
		name: string,
		value_height: number,
		name_height: number,
		// FOLLOWUPS #26: appended at the END of the parameter list (never inserted
		// before an existing param) so every existing positional call site keeps
		// passing its args unchanged. Assignment ORDER below controls serialized key
		// order — see the comment there.
		_dse_anchor?: string,
	) {
		this.max_value = max_value;
		this.current_value = current_value;
		this.min_value = min_value;
		this.name = name;
		this.value_height = value_height;
		this.name_height = name_height;
		// Assigned LAST so it serializes last when present; when absent it contributes
		// no key at all, a no-op for every existing byte-compat fixture.
		this._dse_anchor = _dse_anchor;
	}
}
