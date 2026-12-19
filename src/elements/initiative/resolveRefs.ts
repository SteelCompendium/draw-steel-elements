// Plan 06 Task 2 — initiative resolveRefs: bare-path `statblock` resolution + the
// merge-dependent tail of the legacy parseEncounterData that Task 1's sync parse split off
// (src/drawSteelAdmonition/EncounterData.ts:110-128 hero merge, :211-228 creature merge,
// :130/:133/:230/:240 validations, and the max_stamina-derived fills).
//
// Task 4 wires this as the initiative ElementDefinition's `resolveRefs`, so these errors
// surface from pipeline stage `reference` (error card) instead of legacy's sync throw —
// deliberate per plan; the wording stays identical.
//
// THREE PHASES, IN LOAD-BEARING ORDER:
//   1. MERGE — for each hero/creature whose `statblock` is a string, resolve it as a BARE
//      path (refs.resolveBarePath: legacy 5-step findFile with sourcePath "", first ds-*
//      block, legacy @/[[...]] stripping) and copy name / max_stamina (legacy `+` coercion)
//      / image / with_captain (SC-195, additive) ONLY-IF-UNSET. The `statblock` string
//      STAYS on the model — legacy kept it
//      after merging, so it serializes back into the block byte-identically. Resolution
//      errors on a BARE-PATH ref — file not found, no ds-* block, malformed block YAML —
//      re-throw the legacy multi-line "Failed to resolve … multiple instances …" hint
//      verbatim (EncounterData.ts:119-127). SC-240: a `scc:`/`scc.vN:`-shaped ref (routed
//      through refs.resolve(), see resolveStatblockRef below) drops that hint — it names a
//      "file in your vault", which is nonsense for an SCC code — and keeps only the
//      lead-in + the failing provider's own message. A block that parses to NULL is the
//      one non-throwing miss (resolveBarePath → null): legacy truth-tested the parsed data
//      and silently skipped the merge, so phase 2 reports any genuinely missing field
//      instead.
//   2. VALIDATE — the four checks Task 1 deferred because legacy ran them only after the
//      merge, byte-identical messages, legacy per-entry order (name before max_stamina),
//      for ALL entries: a ref-FREE hero missing max_stamina must still fail here. Then the
//      squad captain checks (GH #129 / #297), which need the merged minion names.
//   3. RE-APPLY the max_stamina-dependent fills parse had to skip when max was
//      statblock-sourced. Every fill is `??`/`== null`-guarded, so for a ref-free
//      (explicit-max) model this function is a byte-identity on serialize — and the keys
//      being filled were already INSERTED at their legacy positions by parse (assigned
//      undefined), so refilling never reorders serialized keys.
//      (For ref-bearing entries, the MERGED name/max_stamina/image keys are appended after
//      parse's keys where legacy inserted them mid-object — a value-neutral key-order
//      divergence on the first write-back of a ref-bearing block, accepted by Plan 06.)
import type { ReferenceService, ResolvedRef } from '@/framework/seams/refs';
import type { Creature, EncounterData, Hero } from './model';
import {
	clearStaminaNotSet,
	initMinionPool,
	markRefused,
	markStaminaNotSet,
	minionPoolOf,
	reconcileOrphanedCaptainBonus,
	refusalOf,
	setStatblockFile,
	snapshotFilledDefaults,
	staminaNotSetOf,
	validateSquadCaptains,
} from './model';
import { mergeStatblockStamina } from '@model/StatblockStamina';
import { heroSideRefusal, heroSideRefusalKind } from '@model/HeroSide';

/** The fields the legacy merge reads off a resolved statblock payload. */
interface StatblockFields {
	name?: unknown;
	stamina?: unknown;
	image?: unknown;
	/** SC-195 — the raw "With Captain" benefit string (only-if-unset, symmetric with the
	 *  other three fields); parsed for a Stamina bonus by EncounterData's
	 *  `parseWithCaptainStamina`. Copied onto heroes too, purely to keep the hero/creature
	 *  merge blocks in the same shape — only a squad minion creature ever reads it back. */
	with_captain?: unknown;
	/** SC-393 — the compendium note's own `metadata.scc` (a bare-path ref into a synced note names no code in the ref string). */
	metadata?: { scc?: unknown };
}

// SC-134: matches the SAME shape the built-in "scc" provider slot and SccRefProvider
// claim (src/framework/seams/refs.ts's SCC_PREFIX_RE, src/refs/SccRefProvider.ts's
// SCC_PREFIX) — a local mirror, not an import, following this codebase's existing
// convention of a per-file copy of this exact regex (also duplicated in
// ReferenceResolver.ts and rewriteSccAnchors.ts) rather than a shared export.
const SCC_PREFIX_RE = /^scc(\.v\d+)?:/;

/** SC-240: the SAME scc:/scc.vN: shape predicate resolveStatblockRef dispatches on,
 *  reused (not re-implemented) by the hero/creature failure-message branches below so
 *  the error-text decision can never drift out of sync with the resolution routing. */
function isSccShapedRef(raw: string): boolean {
	return SCC_PREFIX_RE.test(raw.trim());
}

/**
 * SC-134 fix: the encounter builder emits `statblock: scc.v1:<code>` (encounter/view.ts
 * soloGroup + the squad minion/captain rows), but this function previously resolved
 * EVERY `statblock` string as a bare vault path (`refs.resolveBarePath`), which never
 * consults the registered `SccRefProvider` — so a builder-emitted ref was treated as a
 * literal filename, could never be found, and threw, aborting the whole tracker (SC-134
 * report, `docs/scc-log.md`-adjacent diagnosis in the SC-134 Linear thread).
 *
 * Route an `scc:`/`scc.vN:`-shaped ref through `refs.resolve()` — the SAME provider
 * chain `resolveDeep`/every other element uses, so the registered `SccRefProvider`
 * resolves it — and leave every other `statblock` string on `resolveBarePath`'s
 * existing bare-vault-path behavior, byte-identical to before this fix. `sourcePath` is
 * hardcoded `''` for the scc branch, matching `resolveBarePath`'s own hardcoded `''`:
 * `SccRefProvider.resolve` never consults `req.sourcePath` (an SCC code is vault-global
 * identity, not note-relative), so there is nothing to lose by not threading the real
 * note path through here.
 *
 * Mirrors `resolveBarePath`'s null contract: a resolved ds-* block that parses to
 * null/undefined returns null (skip the merge, no error) rather than `ResolvedRef`.
 *
 * Review round 1, M1: detect AND resolve against the SAME trimmed string. The
 * registered `SccRefProvider` itself trims (`SccRefProvider.canResolve`/`resolve` both
 * call `raw.trim()`), but the built-in RESERVED "scc" placeholder that stands in when no
 * real provider is registered does NOT (`createReservedSccProvider`'s `canResolve` tests
 * `raw` verbatim, `framework/seams/refs.ts:170`) — passing the untrimmed original there
 * would report the generic "no provider could resolve this" message instead of the
 * shape-aware SCC one for a padded ref in a provider-less context.
 */
async function resolveStatblockRef(refs: ReferenceService, raw: string): Promise<ResolvedRef | null> {
	const trimmed = raw.trim();
	if (isSccShapedRef(raw)) {
		const resolved = await refs.resolve(trimmed, '');
		return resolved.data == null ? null : resolved;
	}
	return refs.resolveBarePath(raw);
}

/** SC-393: the statblock merge for one entry. An entry with its own maximum keeps it (`== null`, not falsy: an explicit value always
 *  wins). Otherwise the statblock's number is used (`N | N` is N per minion), and its TEXT (`= yours`, `SPECIAL`) marks the entry
 *  "Stamina not set", quoting what the statblock said. */
function mergeStamina(actor: Hero | Creature, statblockStamina: unknown): void {
	const text = mergeStatblockStamina(actor, statblockStamina);
	if (text) markStaminaNotSet(actor, text.text);
	else if (actor.max_stamina != null) clearStaminaNotSet(actor);
}

export async function resolveInitiativeRefs(
	model: EncounterData,
	refs: ReferenceService,
): Promise<EncounterData> {
	// ---- Phase 1: merge statblock refs (EncounterData.ts:110-128 / :211-228) ----
	for (const [index, hero] of model.heroes.entries()) {
		if (typeof hero.statblock === 'string') {
			try {
				// Throws the legacy messages on a dangling ref (file/block absent) and on
				// malformed block YAML; null ONLY when the block parses to null. SC-134:
				// dispatches to the SCC provider chain for `scc:`/`scc.vN:` refs, bare-path
				// otherwise — see resolveStatblockRef.
				const resolved = await resolveStatblockRef(refs, hero.statblock);
				// GH #78: the note it resolved to (a bare path's file, or an SCC code's synced note), for the row's statblock link.
				setStatblockFile(hero, resolved?.file);
				// Legacy truth-tested the parsed DATA (`if (resolved)`): a block that
				// parses to null skips the merge without erroring.
				const data = resolved?.data as StatblockFields | null | undefined;
				if (data) {
					if (!hero.name && data.name) hero.name = data.name as string;
					mergeStamina(hero, data.stamina);
					if (!hero.image && data.image) hero.image = data.image as string;
					if (!hero.with_captain && data.with_captain) hero.with_captain = data.with_captain as string;
				}
			} catch (e) {
				// Legacy hint VERBATIM (EncounterData.ts:120-125), incl. the leading/trailing
				// newlines and the 4-space indent before the inner message — BARE-PATH refs
				// only. SC-240: a `scc:`/`scc.vN:`-shaped ref drops the "multiple instances"
				// hint (nonsense for an SCC code — there is no "file" to have duplicates of)
				// and keeps only the lead-in + the failing provider's own message (e.g.
				// SccRefProvider's "…is not available in this vault. Sync the compendium…").
				const message = isSccShapedRef(hero.statblock)
					? `
Failed to resolve hero statblock reference at index ${index} (${hero.statblock}):
    ${(e as Error).message}
`
					: `
Failed to resolve hero statblock reference at index ${index} (${hero.statblock}):
    ${(e as Error).message}

Are there multiple instances of the '${hero.statblock}' file in your vault? If so, please specify the full path.
`;
				throw new Error(message);
			}
		}
	}

	for (const group of model.enemy_groups) {
		for (const [creatureIndex, creature] of group.creatures.entries()) {
			if (typeof creature.statblock === 'string') {
				try {
					// SC-134: see resolveStatblockRef above.
					const resolved = await resolveStatblockRef(refs, creature.statblock);
					setStatblockFile(creature, resolved?.file); // GH #78: see the hero loop
					const data = resolved?.data as StatblockFields | null | undefined;
					if (data) {
						if (!creature.name && data.name) creature.name = data.name as string;
						// SC-393: a statblock that belongs to a hero is refused in an Enemy group; its Stamina is not read at all.
						// SC-733: except a summoner minion whose entry has its own `max_stamina` (parse left only a value the reader accepts).
						const kind = heroSideRefusalKind(resolved?.scc ?? data.metadata?.scc, creature.max_stamina);
						if (kind) markRefused(creature, heroSideRefusal(creature.name ?? '', kind));
						else mergeStamina(creature, data.stamina);
						if (!creature.image && data.image) creature.image = data.image as string;
						if (!creature.with_captain && data.with_captain) creature.with_captain = data.with_captain as string;
					}
				} catch (e) {
					// SC-240: see the hero loop's catch above — same predicate, same hint
					// suppression for scc:/scc.vN:-shaped refs.
					const message = isSccShapedRef(creature.statblock)
						? `
Failed to resolve creature statblock reference at index ${creatureIndex} (${creature.statblock}):
    ${(e as Error).message}
`
						: `
Failed to resolve creature statblock reference at index ${creatureIndex} (${creature.statblock}):
    ${(e as Error).message}

Are there multiple instances of the '${creature.statblock}' file in your vault? If so, please specify the full path.
`;
					throw new Error(message);
				}
			}
		}
	}

	// ---- Phase 2: deferred validations, ALL entries (legacy :130/:133/:230/:240) ----
	for (const [index, hero] of model.heroes.entries()) {
		if (!hero.name) {
			throw new Error(`Hero at index ${index} is missing the 'name' field.`);
		}
		if (typeof hero.max_stamina !== 'number' && !staminaNotSetOf(hero)) {
			throw new Error(`Hero '${hero.name}' is missing or has an invalid 'max_stamina' field.`);
		}
	}
	for (const group of model.enemy_groups) {
		for (const [creatureIndex, creature] of group.creatures.entries()) {
			if (!creature.name) {
				throw new Error(
					`Creature at index ${creatureIndex} in group '${group.name}' is missing the 'name' field.`,
				);
			}
			// SC-393: a refused creature never reaches the tracker's numbers, and "not set" is a state, not an error.
			if (typeof creature.max_stamina !== 'number' && !staminaNotSetOf(creature) && refusalOf(creature) === undefined) {
				throw new Error(
					`Creature '${creature.name}' in group '${group.name}' is missing or has an invalid 'max_stamina' field.`,
				);
			}
		}
		// GH #129 / #297: parse skipped the captain checks while a minion's name was still to come from its statblock.
		// They run again for every squad group: written names are never replaced by the merge, so for a group parse
		// already checked this gives the same result.
		if (group.is_squad) validateSquadCaptains(group);
	}

	// ---- Phase 3: re-apply the max_stamina-dependent fills parse skipped ----
	// (EncounterData.ts:158 hero current, :159 hero temp, :318-319 existing instances,
	// :305-306 fresh instances, :252-255 minion pool.) All guarded → no-ops when parse
	// already filled them from an explicit max_stamina.
	for (const hero of model.heroes) {
		hero.current_stamina = hero.current_stamina ?? hero.max_stamina;
		hero.temp_stamina = hero.temp_stamina ?? 0;
	}
	for (const group of model.enemy_groups) {
		for (const creature of group.creatures) {
			if (refusalOf(creature) !== undefined) continue; // SC-393: nothing about a refused creature is filled or moved
			if (group.is_squad && creature.squad_role === 'minion') {
				// parse's NaN-guard deliberately left the pool unset when max_stamina was
				// still statblock-sourced; with max merged + validated, apply the legacy
				// init. `== null` keeps an explicit or parse-initialized pool untouched.
				// SC-183 r3 / GH #67 — per SQUAD (see EncounterData's squad-helper note).
				if (minionPoolOf(group, creature) == null) {
					// SC-195: folds in the ACTIVE "With Captain" Stamina bonus if the squad is
					// born captained (the ref-bearing case — `with_captain` is only known now
					// that phase 1's merge has run).
					initMinionPool(group, creature);
				}
				// SC-195 fix round (MEDIUM-1) — same reconciliation as the sync parse split
				// (model.ts), for every squad: un-wind a persisted bonus flag orphaned by
				// the captain leaving the group through a non-badge route. No-op when the
				// flag is false or a captain is still bound (down or not).
				reconcileOrphanedCaptainBonus(group, creature);
				// Squad-minion instances carry no per-instance stamina (legacy :256-264).
			} else {
				for (const instance of creature.instances ?? []) {
					instance.current_stamina = instance.current_stamina ?? creature.max_stamina;
					instance.temp_stamina = instance.temp_stamina ?? 0;
				}
			}
		}
	}

	// SC-485: statblock merges and the stamina fills above landed AFTER parse's snapshot; re-take it so a
	// block that merely names a `statblock:` keeps following it instead of freezing the merged values.
	snapshotFilledDefaults(model);
	return model;
}
