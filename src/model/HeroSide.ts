// SC-393 — which side of the table a statblock belongs to, from its SCC code. A creature that belongs to a
// hero (a beastheart companion, a summoner champion, a retainer, a summon, a summoner's minion squad) is
// controlled by that hero's player, so it can never be an enemy in the initiative tracker's "Enemy groups" or
// in the encounter builder. Scott's rule (SC-393, 2026-12-10): the type segment of the code decides, and
// `monster.rival.` (the Rival Summoner's own summons) is Director side like every other `monster.*`.
//
// Inline and homebrew statblocks have no SCC code and are never checked. Pure: no imports.

export type HeroSideKind = 'companion' | 'champion' | 'retainer' | 'summon' | 'summoner-minion';

/** Longest prefix first: a retainer's summoner minions are `monster.retainer.summoner.minion.*`, which must not read as a plain retainer. */
const PREFIXES: ReadonlyArray<readonly [string, HeroSideKind]> = [
	['monster.retainer.summoner.minion.', 'summoner-minion'],
	['monster.minion.summoner.', 'summoner-minion'],
	['monster.champion.', 'champion'],
	['monster.companion.', 'companion'],
	['monster.retainer.', 'retainer'],
	['monster.summon.', 'summon'],
];

const KIND_LABEL: Record<HeroSideKind, string> = {
	companion: 'a beastheart companion',
	champion: 'a summoner champion',
	retainer: 'a retainer',
	summon: 'a summon',
	'summoner-minion': 'a summoner minion',
};

/** `scc.v1:source/type/item`, bare `source/type/item`, or nothing. */
export function heroSideKindOf(scc: unknown): HeroSideKind | null {
	if (typeof scc !== 'string') return null;
	const bare = scc.trim().replace(/^scc(?:\.v\d+)?:/, '');
	const type = bare.split('/')[1];
	if (!type) return null;
	const typeWithDot = `${type}.`;
	for (const [prefix, kind] of PREFIXES) if (typeWithDot.startsWith(prefix)) return kind;
	return null;
}

/** The plain message a refused row shows (and the builder's roster says): who it is, why it cannot be an enemy, what to do.
 *  A summoner minion adds that squads of them cannot be tracked yet (they need a hero-side home that does not exist: SC-715). */
export function heroSideRefusal(name: string, kind: HeroSideKind, where: 'tracker' | 'builder' = 'tracker'): string {
	const base = `${name} is ${KIND_LABEL[kind]}. It belongs to a hero, so it can't be an enemy.`;
	if (kind === 'summoner-minion') return `${base} Summoner minions can't be tracked yet.`;
	// The builder has no heroes section (it writes `heroes: []`): the fix is made in the tracker block it generates.
	return where === 'builder' ? `${base} Add it to the Heroes list of the generated tracker.` : `${base} Move it under heroes.`;
}
