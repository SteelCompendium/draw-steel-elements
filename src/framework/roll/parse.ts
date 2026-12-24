// Plan 14 Task 1 (D5 §2.5) — the lenient roll-expression parser. Ability YAML
// stores free text ("Power Roll + Reason", "2d10 + 5", "Might test"); this maps
// it to a partial roll shape. PURE, total (garbage → power-roll passthrough).
// A pure module export, NOT a RollService method (OD-D5-10).
import type { CharacteristicName, RollMode } from './types';

export interface ParsedRollExpression {
	/** "test" iff the word test appears; else "power-roll". */
	mode: RollMode;
	/** FIRST matched characteristic keyword — labels/binds the stepper, never a value. */
	characteristic?: CharacteristicName;
	/**
	 * Sum of the signed numbers in the unbroken run at the end of the line, with or without a characteristic
	 * keyword ("Power Roll + Reason + 2" → 2, #286; "+ 2 - 1" → 1). Absent when the line ends in no number.
	 */
	flatBonus?: number;
	/** Explicit "NdM" when present; tiered rolls default 2d10 without it. */
	dice?: { count: number; sides: number };
	raw: string;
}

const CHARACTERISTICS: readonly CharacteristicName[] = [
	'might',
	'agility',
	'reason',
	'intuition',
	'presence',
];

/** The last signed number of a line: "+ 2", "- 1", "+ -1". Minus is a hyphen, U+2212 or an en dash (U+2013). */
const LAST_SIGNED_NUMBER = /(\+|(?:\+\s*)?[-\u2212\u2013])\s*(\d+)\s*$/;

/** Parse an ability/`ds-roll` `roll:` string. Never throws. */
export function parseRollExpression(expr: string): ParsedRollExpression {
	const raw = expr;
	const lower = expr.toLowerCase();
	const out: ParsedRollExpression = {
		mode: /\btest\b/.test(lower) ? 'test' : 'power-roll',
		raw,
	};
	for (const ch of CHARACTERISTICS) {
		if (new RegExp(`\\b${ch}\\b`).test(lower)) {
			out.characteristic = ch;
			break; // first keyword wins ("Might or Agility" → might; the UI labels one stepper)
		}
	}
	const dice = lower.match(/\b(\d+)\s*d\s*(\d+)\b/);
	if (dice) out.dice = { count: parseInt(dice[1], 10), sides: parseInt(dice[2], 10) };
	// #286: the trailing numbers are read whether or not a characteristic is named, so
	// "Power Roll + Reason + 2" rolls with the +2. Only digits match, so "+ Might" is never a bonus.
	// They are taken off the end one at a time, so a number before a word is never reached.
	let rest = lower;
	for (let m = rest.match(LAST_SIGNED_NUMBER); m; m = rest.match(LAST_SIGNED_NUMBER)) {
		const value = parseInt(m[2], 10);
		out.flatBonus = (out.flatBonus ?? 0) + (m[1] === '+' ? value : -value);
		rest = rest.slice(0, m.index);
	}
	return out;
}
