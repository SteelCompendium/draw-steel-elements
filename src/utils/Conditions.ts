export interface ConditionConfig {
	key: string;
	displayName: string;
	iconName: string;
}

/** The longest slug this function will ever return (SC-186 fix-round LOW-2) — a
 *  generous cap on a condition NAME, not a real limit anyone should hit by typing. */
const MAX_SLUG_LENGTH = 64;

/** Typed custom-condition text -> a `Condition.key` slug (SettingsTab.ts's `slugify`
 *  convention, src/views/SettingsTab.ts, extended for SC-186 fix-round LOW-2):
 *  NFKD-normalizes first so an accented Latin letter degrades to its base letter rather
 *  than being dropped outright ("Ünholy" -> "unholy", not "nholy" — NFKD decomposes 'Ü'
 *  into 'U' + a combining diaeresis, which `foldAccents` then removes as a combining
 *  mark, leaving the base letter), then clamps length. Blank/
 *  punctuation-only input slugs to ''. */
export function slugConditionKey(text: string): string {
	// NFC after folding: NFKD also decomposes Hangul syllables into jamo, and
	// non-Latin combining marks we keep (e.g. Cyrillic breve) should recompose.
	const slug = slugWords(foldAccents(text).normalize('NFC'));
	if (slug.length <= MAX_SLUG_LENGTH) return slug;
	// Clamp by code point so the cut never splits a surrogate pair.
	return Array.from(slug).slice(0, MAX_SLUG_LENGTH).join('').replace(/-$/, '');
}

/** NFKD, then drop the Combining Diacritical Marks block (U+0300-U+036F) — what NFKD decomposes an accented letter INTO (e.g.
 *  'U+00DC Ü' -> 'U+0055 U' + 'U+0308 combining diaeresis'); stripping this range is what turns "Ünholy" into "Unholy" instead of
 *  dropping the accented letter's base character entirely. */
function foldAccents(text: string): string {
	// Only fold marks on Latin letters: a mark on a non-Latin letter is part of
	// that letter (Cyrillic 'й' must not fold to 'и', or 'бой'/'бои' collide).
	return text
		.normalize('NFKD')
		.replace(/(\p{Script=Latin})[\u0300-\u036f]+/gu, '$1')
		.replace(/^[\u0300-\u036f]+/, '');
}

/** Lower-case words joined by single hyphens, no length cap. Unicode letters,
 *  combining marks and numbers survive (#114: a non-Latin custom name must not
 *  slug to ''); marks are kept so e.g. Devanagari and Thai tone marks stay
 *  attached to their base letters instead of becoming separators. */
function slugWords(folded: string): string {
	return folded
		.toLowerCase()
		.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
		.replace(/^-|-$/g, '');
}

/** #231: the slug two keys are compared by, or `undefined` when the key is not plain words. Plain words are a-z and 0-9 (accents
 *  allowed: `Ünholy` is `unholy`) with spaces, hyphens, underscores or dots between them. Anything else would lose part of the
 *  key's name in a slug: `火傷 2` and `毒 2` would both be `2`, `C++` and `C#` both `c`, `™` would be `tm`, and `???` nothing at
 *  all, so those keep the case-insensitive compare. Unlike `slugConditionKey` it has no length cap, so two long keys that differ
 *  only after 64 characters differ. (What the Conditions window writes for a typed custom name is still `slugConditionKey`.) */
function comparableSlug(key: string): string | undefined {
	const folded = key.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	if (!/^[A-Za-z0-9\s._-]*$/.test(folded)) return undefined;
	return slugWords(folded) || undefined;
}

/** SC-583 / #231: THE condition-key equality rule. Capital letters don't matter, and a space, hyphen, underscore or dot between words
 *  counts the same, so a hand-written `key: Dazed` is the standard `dazed`, `High Ground` is `high-ground`, and a hand-written custom
 *  `Hex Mark` is the same condition as an added custom "hex mark" (written `hex-mark`). A key that is not plain words (see
 *  `comparableSlug`) keeps the SC-583 case-insensitive compare, so two different ones stay different.
 *  Every place that compares or looks up a condition key goes through this (the registry lookups below, the Conditions window's
 *  duplicate check). It is a comparison only: what the user wrote is never rewritten to match (SC-592 keeps their spelling on write). */
export function conditionKeysEqual(a: string, b: string): boolean {
	const slugA = comparableSlug(a);
	const slugB = comparableSlug(b);
	return slugA !== undefined && slugB !== undefined ? slugA === slugB : a.toLowerCase() === b.toLowerCase();
}

export class ConditionManager {
	private conditions: ConditionConfig[] = [
		{ key: 'bleeding', displayName: 'Bleeding', iconName: 'droplet' },
		{ key: 'dazed', displayName: 'Dazed', iconName: 'waves' },
		{ key: 'frightened', displayName: 'Frightened', iconName: 'ghost' },
		{ key: 'grabbed', displayName: 'Grabbed', iconName: 'hand' },
		{ key: 'prone', displayName: 'Prone', iconName: 'bed' },
		{ key: 'restrained', displayName: 'Restrained', iconName: 'navigation-off' },
		{ key: 'slowed', displayName: 'Slowed', iconName: 'snail' },
		// SC-197: taunted is one of the nine real Draw Steel rules conditions (Core Rules
		// p.28-ish "Conditions" list) — it belongs here, alphabetically before weakened,
		// not under pseudoConditions below. It was misfiled from the start; see
		// pseudoConditions' header comment for what actually distinguishes the two lists.
		{ key: 'taunted', displayName: 'Taunted', iconName: 'mouse-pointer-click' },
		{ key: 'weakened', displayName: 'Weakened', iconName: 'trending-down' },
	];

	// "Pseudo" conditions are everything the plugin renders through the same
	// condition-chip/icon UI that is NOT one of the game's rules-defined conditions:
	// combat states (marked, defending, flanking, high-ground, covered, concealed,
	// hidden, sneaking, invisible), stamina-derived states (dying, dead, unconscious,
	// winded, falling), and UI bookkeeping (used-triggered-action). None of these are
	// listed in the Core Rules' "Conditions" section, and none of them end via a saving
	// throw the way a real condition does — they're tracked here purely because the
	// same chip/icon affordance is the natural place to surface them on an actor.
	private pseudoConditions: ConditionConfig[] = [
		{ key: 'marked', displayName: 'Marked', iconName: 'locate-fixed' },
		{ key: 'used-triggered-action', displayName: 'Triggered Action Used', iconName: 'repeat' },
		{ key: 'covered', displayName: 'Covered', iconName: 'trees' },
		{ key: 'concealed', displayName: 'Concealed', iconName: 'cloud-fog' },
		{ key: 'dead', displayName: 'Dead', iconName: 'skull' },
		{ key: 'defending', displayName: 'Defending', iconName: 'shield' },
		{ key: 'dying', displayName: 'Dying', iconName: 'heart-crack' },
		{ key: 'falling', displayName: 'Falling', iconName: 'arrow-big-down-dash' },
		{ key: 'flanking', displayName: 'Flanking', iconName: 'minimize-2' },
		{ key: 'hidden', displayName: 'Hidden', iconName: 'locate-off' },
		{ key: 'high-ground', displayName: 'High Ground', iconName: 'layers' },
		{ key: 'invisible', displayName: 'Invisible', iconName: 'eye-off' },
		{ key: 'sneaking', displayName: 'Sneaking', iconName: 'more-horizontal' },
		{ key: 'unconscious', displayName: 'Unconscious', iconName: 'zap-off' },
		{ key: 'winded', displayName: 'Winded', iconName: 'wind' },
	];

	public getAnyConditionByKey(key: string): ConditionConfig | undefined {
		return this.getConditionByKey(key) || this.getPseudoConditionByKey(key);
	}

	public getConditions(): ConditionConfig[] {
		return this.conditions;
	}

	public getConditionByKey(key: string): ConditionConfig | undefined {
		return this.conditions.find(c => conditionKeysEqual(c.key, key));
	}

	public getPseudoConditions(): ConditionConfig[] {
		return this.pseudoConditions;
	}

	public getPseudoConditionByKey(key: string): ConditionConfig | undefined {
		return this.pseudoConditions.find(c => conditionKeysEqual(c.key, key));
	}
}
