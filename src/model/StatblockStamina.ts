// SC-393 — the ONE reader of a Stamina value that is not already a clean number. The initiative tracker
// (`resolveRefs.ts`, `model.ts`), its legacy oracle (`EncounterData.ts`) and the encounter builder
// (`encounter/view.ts`) all read Stamina through this file, so the three cannot drift apart again.
//
// What the data holds (data-unified md-dse, 527 statblocks): a number (`"40"`), a minion squad's
// `N | N[ | N]` (one cell per minion a cost summons, every cell the same integer), a beastheart
// companion's `= yours` and a summoner champion's `SPECIAL`. The last two name another creature's
// number, so the statblock cannot supply one. Nothing here ever invents a number: anything that is not
// a clean positive number is TEXT, and the caller decides what "Stamina not set" looks like.
//
// Pure: no imports, no DOM, no obsidian.

/** What a statblock's `stamina` says. */
export type StatblockStamina =
	| { kind: 'number'; value: number }
	/** `text` is the statblock's own words, trimmed: what the "Stamina not set" badge quotes. */
	| { kind: 'text'; text: string };

/** A usable maximum Stamina: a finite number above zero. 0 has a rules meaning (dead or dying), NaN has none. */
export function isUsableStamina(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** `N | N[ | N]`: every cell the same positive integer. Anything else (mixed cells, a blank cell) is not read as a number. */
const PIPE_RE = /^\d+(?:\s*\|\s*\d+)+$/;
const INT_RE = /^\d+$/;

/**
 * Read a statblock's `stamina` field. `null` when there is nothing to read (absent, null, blank).
 * - a finite number above zero, or a string of digits above zero: that number;
 * - `N | N[ | N]` with every cell equal: N, the PER-MINION Stamina (a squad's pool is N x the number of minions);
 * - everything else (`= yours`, `SPECIAL`, `0`, `5 | 6`, `-3`, an object): text, quoted as the statblock wrote it.
 */
export function readStatblockStamina(raw: unknown): StatblockStamina | null {
	if (raw === undefined || raw === null) return null;
	if (typeof raw === 'number') return isUsableStamina(raw) ? { kind: 'number', value: raw } : { kind: 'text', text: String(raw) };
	const text = typeof raw === 'string' ? raw.trim() : (JSON.stringify(raw) ?? '');
	if (text === '') return null;
	if (typeof raw === 'string') {
		if (INT_RE.test(text)) {
			const value = Number(text);
			return value > 0 ? { kind: 'number', value } : { kind: 'text', text };
		}
		if (PIPE_RE.test(text)) {
			const cells = text.split('|').map((cell) => Number(cell.trim()));
			if (cells.every((cell) => cell === cells[0] && cell > 0)) return { kind: 'number', value: cells[0] };
		}
	}
	return { kind: 'text', text };
}

/** The Stamina a statblock gives one creature, or `undefined` when it gives none a tracker can use. */
export function statblockStaminaNumber(raw: unknown): number | undefined {
	const read = readStatblockStamina(raw);
	return read?.kind === 'number' ? read.value : undefined;
}

/** What an author typed as `max_stamina:` on a hero or creature entry. */
export type AuthoredMax =
	/** Nothing written (absent or null). */
	| { kind: 'absent' }
	/** A usable number (a quoted `"60"` included). */
	| { kind: 'number'; value: number }
	/** Written, but means "not set": 0, a negative, `.nan`/`.inf`. `keep` is true when the raw value is worth writing back (0, -3): it is
	 *  the author's own text. NaN and infinity are damage, not text, and are never kept. */
	| { kind: 'unset'; keep: boolean }
	/** Not a number at all (`max_stamina: lots`): the entry is invalid. */
	| { kind: 'invalid' };

export function readAuthoredMax(raw: unknown): AuthoredMax {
	if (raw === undefined || raw === null) return { kind: 'absent' };
	if (typeof raw === 'number') {
		if (!Number.isFinite(raw)) return { kind: 'unset', keep: false };
		return raw > 0 ? { kind: 'number', value: raw } : { kind: 'unset', keep: true };
	}
	if (typeof raw === 'string' && INT_RE.test(raw.trim())) {
		const value = Number(raw.trim());
		return value > 0 ? { kind: 'number', value } : { kind: 'unset', keep: true };
	}
	return { kind: 'invalid' };
}

/** A number that is not finite (`.nan`, `.inf`) is damage from the old bug, not a value: this is `undefined` for it, the number itself otherwise. */
export function finiteOrUndefined<T>(value: T): T | undefined {
	return typeof value === 'number' && !Number.isFinite(value) ? undefined : value;
}

/**
 * Normalise the `max_stamina` an author wrote on `holder`, in place, and say what it was.
 * A usable number stays (a quoted `"60"` becomes 60); 0, a negative and `.nan`/`.inf` become `undefined` (the entry's Stamina is "not set");
 * absent and invalid are left as they are (the caller's own "missing or invalid" check is the one that speaks).
 */
export function normalizeAuthoredMax(holder: { max_stamina?: unknown }): AuthoredMax {
	const read = readAuthoredMax(holder.max_stamina);
	if (read.kind === 'number') holder.max_stamina = read.value;
	else if (read.kind === 'unset') holder.max_stamina = undefined;
	return read;
}

/**
 * The statblock-merge step the tracker and its legacy oracle share (SC-393): an entry whose own `max_stamina` is unset (`== null`, not
 * falsy: an explicit value always wins) takes the statblock's. Returns what the statblock said when it said TEXT (`= yours`, `SPECIAL`,
 * `5 | 6`) so the caller can show "Stamina not set"; `null` when the entry kept its own number, or the statblock has no Stamina.
 */
export function mergeStatblockStamina(holder: { max_stamina?: number }, statblockStamina: unknown): { text: string } | null {
	if (holder.max_stamina != null || !statblockStamina) return null;
	const read = readStatblockStamina(statblockStamina);
	if (read?.kind === 'number') {
		holder.max_stamina = read.value;
		return null;
	}
	return read;
}

/** Repair notes the old bug wrote: each of `keys` on `obj` that holds a non-finite number (`.nan`) becomes `undefined`, so the fill that
 *  derives it (`current_stamina ?? max_stamina`, the squad pool) runs again. Touches nothing else. */
export function repairNonFinite(obj: object, keys: readonly string[]): void {
	const bag = obj as Record<string, unknown>;
	for (const key of keys) {
		if (typeof bag[key] === 'number' && !Number.isFinite(bag[key])) bag[key] = undefined;
	}
}
