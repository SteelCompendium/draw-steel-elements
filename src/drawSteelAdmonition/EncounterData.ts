import {isUsableStamina} from "@model/StatblockStamina";

/** Per-turn action checklist (D8 spec §7.2/§7.3, additive). "Triggered" is per ROUND
 *  (spec §7.1 — one triggered action per round, AGENT line 780), so it resets on round
 *  advance, not on turn end like the other three. ABSENT on a Hero/CreatureInstance means
 *  "nothing tracked yet" — the view reads `?? false` per slot and materializes this object
 *  onto the actor only on the first user toggle (never during parse). */
export interface ActorActions {
    main: boolean;
    maneuver: boolean;
    move: boolean;
    triggered: boolean;
}

/** SC-278 — the checklist a minion SQUAD shares. The rules give a minion a narrower
 *  turn than everyone else (Draw Steel Monsters, "Acting Together"): "each minion can
 *  take only a move action and a main action, a move action and a maneuver, or two move
 *  actions" — never main AND maneuver — and the squad acts in concert, so the tracker
 *  keeps ONE checklist per squad (on the `minion` creature entry, not on its instances):
 *  `move` + exactly one of `main` / `maneuver` / `second_move` (mutually exclusive, the
 *  view enforces it on toggle) + `triggered` (minions CAN make opportunity attacks). Same
 *  additive-optional contract as ActorActions: ABSENT until the first toggle. */
export interface SquadActions {
    move: boolean;
    main: boolean;
    maneuver: boolean;
    second_move: boolean;
    triggered: boolean;
}

export const EMPTY_SQUAD_ACTIONS = (): SquadActions => ({
    move: false,
    main: false,
    maneuver: false,
    second_move: false,
    triggered: false,
});

export interface Hero {
    name: string;
    /** SC-393: ABSENT means "Stamina not set" (the statblock says `= yours`/`SPECIAL`, or the note says `max_stamina: 0`). The tracker draws
     *  that row with a badge and no Stamina controls; nothing ever stores NaN here. A hero the tracker loaded always has this OR a "not set"
     *  record (`staminaNotSetOf`, initiative/model.ts). */
    max_stamina?: number;
    current_stamina?: number;
    temp_stamina?: number;
    image?: string;
    isHero: boolean;
    has_taken_turn?: boolean;
    /** Per-turn action checklist (D8 spec §7.2, additive). ABSENT → all-false render-time
     *  default; never fabricated during parse. */
    actions?: ActorActions;
    conditions: (string | Condition)[];
    /** SC-195 — merged only-if-unset from a referenced statblock, symmetric with
     *  Creature's field of the same name (resolveRefs.ts copies this onto BOTH heroes and
     *  creatures identically) — never read back out for a hero (a hero is never a squad
     *  minion), kept purely so the two merge blocks don't diverge in shape. */
    with_captain?: string;
    statblock?: unknown; // To allow property fallback
}

export interface CreatureInstance {
    id: number;
    current_stamina?: number;
    temp_stamina?: number;
    conditions?: (string | Condition)[];
    isDead?: boolean;
    /** Per-turn action checklist (D8 spec §7.2/§7.3, additive) — same contract as
     *  Hero.actions. Tracked per INSTANCE (not per creature type), matching the schema's
     *  `enemy_groups[].creatures[].instances[]` placement. */
    actions?: ActorActions;
}

export interface Creature {
    name: string;
    /** SC-393: ABSENT means "Stamina not set", exactly as on `Hero.max_stamina`. */
    max_stamina?: number;
    amount: number;
    instances?: CreatureInstance[];
    image?: string;
    isHero: boolean;
    /** SC-183 r3 / GH #67 — the creature's place in a squad group.
     *  - `minion`   — a minion SQUAD. Its Stamina is a shared pool (see
     *                 `minion_stamina_pool` below). A group may now hold SEVERAL of
     *                 these (issue #67: Delian Tomb W1 group 3 is two squads of
     *                 "flows of the river" in one group).
     *  - `captain`  — attached to one squad as its captain (`captain_of`).
     *  - `attached` — SC-183 r3, additive: a non-minion creature travelling with the
     *                 squad that is not (currently) a captain. This is what a relieved
     *                 captain becomes, and what a promotable candidate is; it behaves
     *                 exactly like an ordinary creature in every other respect. Old
     *                 encounter YAML never contains it. */
    squad_role?: "minion" | "captain" | "attached";
    /** SC-278 — the squad's shared per-turn checklist. Only ever read or written for a
     *  `minion` creature in a squad group; its instances' own `actions` are then ignored
     *  (never rendered, never fabricated, left byte-for-byte if an old block has them). */
    actions?: SquadActions;
    /** SC-183 r3 / GH #67 — WHICH squad this captain leads, by the minion creature's
     *  `squad_id` or `name` (GH #238, see `squadsNamedBy`). ABSENT (the only shape YAML from
     *  before #67 has) means "the group's first minion creature", which is what a one-squad group has
     *  always meant. Only written when a group holds more than one squad, so single-squad
     *  blocks keep their exact bytes. */
    captain_of?: string;
    /** GH #238 — on a `minion` creature: an id for this squad, unique in its group, that a
     *  captain's `captain_of` can name when two squads share a `name`. Optional: the tracker
     *  writes one only on a squad it needs to tell apart (`promoteCaptain`). */
    squad_id?: string;
    /** SC-183 r3 / GH #67 — this minion squad's own shared Stamina pool. ABSENT means
     *  "use the group's `minion_stamina_pool`", which is where a one-squad group has
     *  always kept it and still keeps it — so an existing block never grows this key.
     *  Only a group with 2+ minion creatures materializes per-creature pools. Always
     *  read through `minionPoolOf` / write through `setMinionPool`, never directly. */
    minion_stamina_pool?: number;
    /** SC-195 — the raw "With Captain" benefit string merged from the referenced
     *  statblock (resolveRefs.ts, only-if-unset — mirrors `name`/`max_stamina`/`image`).
     *  Free-form; only the exact `+N bonus to Stamina` shape (case/whitespace-insensitive)
     *  means anything to the tracker (`parseWithCaptainStamina`) — every other shape
     *  ("Gain an edge on strikes", "+2 bonus to speed", …) is inert here on purpose (it
     *  still renders on the statblock element's own "With Captain" cell). */
    with_captain?: string;
    /** SC-195 — explicit YAML override for the per-minion Stamina bonus this squad's
     *  captain grants (a positive integer). Wins over a value parsed from `with_captain`
     *  when both are present — the escape hatch for a ref-less/homebrew squad, or for a
     *  `with_captain` string the parser doesn't recognize. */
    with_captain_stamina?: number;
    /** SC-195 — this minion squad's own persisted pool MAX. ABSENT means "derive from
     *  `max_stamina * amount`" (every pre-SC-195 block, and any squad whose captain has
     *  never carried an ACTIVE Stamina bonus — `initMinionPool` only materializes this
     *  when the bonus is actually nonzero, so an ordinary squad's bytes never grow this
     *  key). Once a captain bonus has been applied or withdrawn, the max stops being a
     *  pure function of (max_stamina, amount): a captain-down withdrawal removes
     *  `N × the ALIVE count at that moment`, not the squad's original size, so a squad
     *  that had already lost minions before the captain fell keeps a permanent residue
     *  (SC-195 decisions ledger, owner ruling) — history a formula cannot recover. Always
     *  read through `minionPoolMaxOf`; written only by `initMinionPool` /
     *  `applyCaptainBonusTransition`. */
    minion_stamina_pool_max?: number;
    /** SC-195 — persisted: is this squad's Stamina bonus currently folded into its pool?
     *  Written by `initMinionPool` (squad creation, only when the bonus is nonzero) and
     *  `applyCaptainBonusTransition` (every subsequent promote/relieve/captain-death/
     *  captain-heal) — NEVER re-derived wholesale at render time, so a vault reload can
     *  neither double-apply nor drop the bonus. ABSENT means "never computed" (treated as
     *  false everywhere this is read). */
    captain_bonus_active?: boolean;
    /** SC-195 fix round (MEDIUM-1 owner ruling) — the per-minion N actually FOLDED INTO
     *  the pool by the transition that set `captain_bonus_active: true`. Persisted
     *  alongside the flag (written by `initMinionPool` / `applyCaptainBonusTransition`,
     *  cleared whenever the flag goes back to false) so the OFF-transition an orphaned
     *  bonus needs (`reconcileOrphanedCaptainBonus`, below) can un-wind the EXACT amount
     *  that was applied, independent of whatever `with_captain`/`with_captain_stamina`
     *  data the minion carries by the time the reconciliation runs — the captain that
     *  granted the bonus, and potentially the data it was computed from, may be long gone
     *  by then. ABSENT means "never computed" (same contract as `captain_bonus_active`).
     */
    captain_bonus_n?: number;
    statblock?: unknown; // To allow property fallback
}

export interface EnemyGroup {
    name: string;
    creatures: Creature[];
    has_taken_turn?: boolean;
    /** A creature shown first (`<creature index>-<instance id>`), written by older versions of the plugin. Read, written back as it
     *  was, cleared by Reset encounter; the tracker never sets it (GH #200: the selection is view state). */
    selectedInstanceKey?: string;
    is_squad?: boolean;
    /** The shared minion pool of a group holding exactly ONE minion squad — the
     *  historical home, kept as the back-compat carrier (see `Creature.minion_stamina_pool`
     *  for the multi-squad case). Read through `minionPoolOf`, write through
     *  `setMinionPool`. */
    minion_stamina_pool?: number;
}

/* ---------------------------------------------------------------- squad helpers
   SC-183 r3 / GH #67 ("Support multiple minion squads in the same group").

   The pre-#67 model could not express the Delian Tomb W1 case: `parse` capped a squad
   group at two creatures and at ONE minion creature type, and the shared pool lived on
   the GROUP — so a group could hold exactly one squad. #67 relaxes both caps, which
   means the pool has to become addressable per squad.

   THE BACK-COMPAT RULE, and why it is a resolution pair rather than a migration: an
   existing block must serialize to the same bytes it parsed from, so the group field
   cannot simply be moved onto the creature. Instead the pool has TWO homes and one
   resolution order — the creature's own field wins, the group's is the fallback — and
   the writer only ever materializes the creature field when the group actually holds
   more than one squad. A one-squad block therefore never grows a key it did not have,
   and a multi-squad block (which could not previously parse at all, so it has no
   bytes to be compatible with) gets per-squad pools. */

/** SC-393 (r5): creatures the tracker has REFUSED (they belong to a hero; initiative/model.ts decides which, from the SCC code of
 *  their statblock) take no part in a squad: not as a minion, not as a captain, and Reset encounter leaves them alone. The decision
 *  lives in a WeakMap in model.ts, which this file cannot see, so model.ts hands the predicate over once. Default: nobody is excluded
 *  (a caller that never sets one refuses nobody). */
let isExcludedCreature: (creature: Creature) => boolean = () => false;
export function setCreatureExclusion(predicate: (creature: Creature) => boolean): void {
    isExcludedCreature = predicate;
}

/** Every minion-squad creature in a group, in declaration order (a refused creature is not one). */
export function minionCreatures(group: EnemyGroup): Creature[] {
    return group.is_squad ? group.creatures.filter((c) => c.squad_role === "minion" && !isExcludedCreature(c)) : [];
}

/** The live pool value for one minion squad — creature field first, group field as the
 *  historical fallback. `undefined` only before initialization. */
export function minionPoolOf(group: EnemyGroup, creature: Creature): number | undefined {
    return creature.minion_stamina_pool ?? group.minion_stamina_pool;
}

/** Writes one squad's pool back to whichever field is the LIVE one for it (see the
 *  back-compat rule above): the creature's own, if it already has one or if the group
 *  holds more than one squad; otherwise the group's. */
export function setMinionPool(group: EnemyGroup, creature: Creature, value: number): void {
    if (creature.minion_stamina_pool != null || minionCreatures(group).length > 1) {
        creature.minion_stamina_pool = value;
    } else {
        group.minion_stamina_pool = value;
    }
}

/** GH #238: the minion squads a `captain_of` value names: the squad with that `squad_id`, else every
 *  squad with that `name`. A plain name that several squads share names all of them, which is what it
 *  has meant since #67: nothing in such a note says which squad was meant. Refused entries count, so
 *  the answer is the same before and after resolveRefs marks refusals. */
function squadsNamedBy(group: EnemyGroup, captainOf: unknown): Creature[] {
    const minions = group.creatures.filter((c) => c.squad_role === "minion");
    // a list or a mapping names no squad: `String(["a"])` would read as the id "a"
    const canBeId = typeof captainOf === "string" || typeof captainOf === "number";
    const byId = canBeId ? minions.filter((m) => m.squad_id != null && String(m.squad_id) === String(captainOf)) : [];
    return byId.length > 0 ? byId : minions.filter((m) => m.name === captainOf);
}

/** The captain attached to ONE squad. A captain names its squad with `captain_of` (see
 *  `squadsNamedBy`); a captain with no `captain_of` (every pre-#67 block) leads the group's
 *  first squad. */
export function captainOfSquad(group: EnemyGroup, minion: Creature): Creature | undefined {
    if (!group.is_squad) return undefined;
    const captains = group.creatures.filter((c) => c.squad_role === "captain" && !isExcludedCreature(c));
    const named = captains.find((c) => c.captain_of != null && squadsNamedBy(group, c.captain_of).includes(minion));
    if (named) return named;
    return minionCreatures(group)[0] === minion
        ? captains.find((c) => c.captain_of == null)
        : undefined;
}

/** The squads a captain leads (the inverse of `captainOfSquad`). More than one only when its
 *  `captain_of` is a plain name that several squads share (GH #238): the tracker then asks which. */
export function squadsOfCaptain(group: EnemyGroup, captain: Creature): Creature[] {
    return minionCreatures(group).filter((minion) => captainOfSquad(group, minion) === captain);
}

/** GH #238: a new `squad_id` for `minion`: its name in lower case with dashes, and its place among the
 *  squads of that name (`flow-2`), raised until no name or id in the group is the same. The number only
 *  makes the id unique: it can differ from the `(squad N)` on screen, which skips squads that are not drawn. */
function newSquadId(group: EnemyGroup, minion: Creature): string {
    const taken = new Set(group.creatures.flatMap((c) => [c.name, c.squad_id]).filter((v) => v != null).map(String));
    const base = String(minion.name).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "squad";
    let n = group.creatures.filter((c) => c.squad_role === "minion" && c.name === minion.name).indexOf(minion) + 1;
    while (taken.has(`${base}-${n}`)) n++;
    return `${base}-${n}`;
}

/* ---------------------------------------------------------------- SC-195: the "With
   Captain" Stamina bonus.

   Rules grounding (Draw Steel Monsters, "Using Minions" § "Attached Squad Captain" §
   "Captain Benefits"): "While a minion squad has a captain, each minion in the squad
   gains the benefits noted at the 'With Captain' entry on their stat block." Per-minion
   (the pool's own build rule multiplies "each individual minion's Stamina" by the
   squad's count, so a benefit that raises each minion's Stamina raises the multiplicand)
   and conditional on a LIVE captain ("While…").

   Owner ruling (SC-195 decisions ledger, Scott's RULING 1, quoting the clarification he
   was given): "Reduces the current and maximum stamina by the captain bonus multiplied
   by the current number of minions" — the delta on any bonus ON/OFF crossing is
   `N × the ALIVE minion count at that moment`, applied to BOTH current and max. Because
   that delta depends on how many minions were already dead at the moment of the
   crossing, the max is no longer a pure function of (max_stamina, amount) once a
   crossing has ever happened — see `minion_stamina_pool_max`'s own doc comment. */

/** Is this captain "down" — every instance at ≤0 Stamina ("When a nonhero creature's
 *  Stamina is reduced to 0, they die or are knocked unconscious", Draw Steel Heroes)?
 *  Shared by the roster's own "Captain down" badge state and the Stamina-bonus gate
 *  below: a down captain grants no bonus, same as no captain at all ("While…").
 *
 *  An instance with `current_stamina` still `undefined` (or no instances materialized
 *  yet at all) is treated as ALIVE, not down: both parse-time callers below (model.ts's
 *  sync split, resolveRefs.ts's post-merge phase) may reach a captain BEFORE that
 *  captain's own instances have been fully materialized/filled — declaration order in
 *  the YAML doesn't guarantee captain-before-minion (e.g. squad.yaml lists the minion
 *  row first) — and a freshly-parsed creature is never born already-dead. By the time
 *  anything renders, every real captain instance's `current_stamina` is a number, so this
 *  fallback is inert outside that transient parse-time window. */
export function isCaptainDown(captain: Creature): boolean {
    const instances = captain.instances;
    if (!instances || instances.length === 0) return false;
    return instances.every((inst) => (inst.current_stamina ?? Number.POSITIVE_INFINITY) <= 0);
}

/** SC-195 — the tracker's ONE recognized "With Captain" shape: an anchored,
 *  case-insensitive, trimmed `+N bonus to Stamina` (all ten Stamina-flavored entries in
 *  the Monsters book match this; N is observed as 2/3/4/6, but any positive integer is
 *  accepted). Every other shape is a SILENT no-op — never an error, never a UI warning
 *  (27 "Gain an edge on strikes" squads, and the rest of the corpus's 21 non-Stamina
 *  shapes, must keep loading exactly as they always have). */
const WITH_CAPTAIN_STAMINA_RE = /^\+(\d+)\s+bonus to Stamina$/i;

export function parseWithCaptainStamina(raw: string | undefined): number | undefined {
    if (raw == null) return undefined;
    const match = WITH_CAPTAIN_STAMINA_RE.exec(raw.trim());
    if (!match) return undefined;
    const n = Number(match[1]);
    return n > 0 ? n : undefined;
}

/** SC-195 — the per-minion Stamina bonus N a captain grants THIS squad's minion, from the
 *  explicit YAML override (`with_captain_stamina`, wins when present) or else the parsed
 *  `with_captain` statblock string. Independent of whether a captain is actually
 *  bound/alive right now — that gate is `captainStaminaBonus` below. */
export function withCaptainStaminaN(minion: Creature): number | undefined {
    return minion.with_captain_stamina ?? parseWithCaptainStamina(minion.with_captain);
}

/** SC-195 — the ACTIVE per-minion Stamina bonus for one squad right now: N when the
 *  squad has a captain bound (`captainOfSquad`) who isn't down, 0 otherwise (no captain,
 *  or a down captain — both read as "the squad has no captain" per Monsters.md's
 *  "While…"). */
export function captainStaminaBonus(group: EnemyGroup, minion: Creature): number {
    const captain = captainOfSquad(group, minion);
    if (!captain || isCaptainDown(captain)) return 0;
    return withCaptainStaminaN(minion) ?? 0;
}

/** SC-195 — this minion squad's pool MAX: the persisted value once anything has
 *  initialized/transitioned it, else the plain per-minion × ORIGINAL-count formula
 *  (every pre-SC-195 squad, and any squad whose captain has never carried an active
 *  Stamina bonus). C1 (owner ruling): always the ORIGINAL count, never the alive count,
 *  and the max never shrinks on a minion death — this is also the fix for the
 *  pre-existing modal/row divergence (`MinionStaminaPoolModal` used to recompute the max
 *  from the alive count while the row bar and print readout always used the original
 *  `amount`). */
export function minionPoolMaxOf(creature: Creature): number {
    return creature.minion_stamina_pool_max ?? (creature.max_stamina ?? 0) * creature.amount;
}

/** SC-195 fix round (HIGH-1) — the per-minion Stamina bonus actually FOLDED INTO this
 *  squad's pool right now: the PERSISTED `captain_bonus_active` flag, never the live
 *  `captainStaminaBonus` gate. Every READOUT (row/print numbers, the pool modal's
 *  kill-ladder divisor) must call this one — only `initMinionPool` /
 *  `applyCaptainBonusTransition` (deciding whether to CROSS) may consult the live gate.
 *  The two disagree exactly in the states the no-backfill ruling deliberately permits: a
 *  pre-upgrade squad with a captain bound (flag absent, pool un-folded) and a squad whose
 *  bound captain is currently down (flag true, live gate 0) — see review report HIGH-1,
 *  PROBEs A/B. Prefers the persisted per-minion N (`captain_bonus_n`) over a fresh
 *  `withCaptainStaminaN` read so the readout stays correct even if the minion's own
 *  `with_captain`/`with_captain_stamina` data changes after the bonus was applied;
 *  falls back to the live parse only for a hand-authored flag with no persisted N. */
export function foldedCaptainStaminaBonus(minion: Creature): number {
    if (!minion.captain_bonus_active) return 0;
    return minion.captain_bonus_n ?? withCaptainStaminaN(minion) ?? 0;
}

/** SC-195 — squad-creation-time pool init, the drop-in replacement for the pre-SC-195
 *  `setMinionPool(group, creature, creature.max_stamina * creature.amount)` at every one
 *  of its call sites (guarded identically — only when `minionPoolOf(...) == null`, i.e.
 *  a brand-new squad; an existing pool is never recomputed from scratch here or
 *  anywhere). Bakes the ACTIVE captain bonus into BOTH the current and max ("Pool built
 *  WITH a captain bound: max = current = (per + N) × squad size. Built without a
 *  captain: no bonus" — SC-195 decisions ledger) and, ONLY when that bonus is actually
 *  nonzero, stamps `minion_stamina_pool_max` + `captain_bonus_active` so a later
 *  transition has a persisted baseline to diff against — an ordinary squad (no captain,
 *  or a captain with no Stamina bonus) therefore never grows these keys at all, keeping
 *  every pre-SC-195 fixture byte-identical. */
export function initMinionPool(group: EnemyGroup, creature: Creature): void {
    // SC-393: a squad whose per-minion Stamina is not set has no pool to build (it would be NaN); "Set max Stamina" builds it.
    if (!isUsableStamina(creature.max_stamina)) return;
    const bonus = captainStaminaBonus(group, creature);
    const max = (creature.max_stamina + bonus) * creature.amount;
    setMinionPool(group, creature, max);
    if (bonus > 0) {
        creature.minion_stamina_pool_max = max;
        creature.captain_bonus_active = true;
        creature.captain_bonus_n = bonus;
    }
}

/** SC-195 — call after any event that might change whether a squad's captain Stamina
 *  bonus is ACTIVE (promote, relieve, a captain's Stamina crossing 0, a down captain
 *  healed back above 0 while still bound): diffs the freshly-computed
 *  `captainStaminaBonus` against the squad's persisted `captain_bonus_active` flag and,
 *  ONLY on an actual crossing, applies the owner-ruled delta to BOTH current and max —
 *  `N × the ALIVE minion count at this moment` (RULING 1, quoted above), current clamped
 *  at 0. A flag that already matches the live state is a no-op — this is what makes
 *  promote-then-relieve with an unchanged alive count net to zero, and what keeps a
 *  render-time re-read of an unchanged squad idempotent (the bonus is NEVER re-derived
 *  wholesale here or anywhere at render — only this edge-triggered diff ever moves it).
 *  Returns true iff the pool actually moved (so a caller can decide whether the extra
 *  repaint/rebuild this implies is owed). */
export function applyCaptainBonusTransition(group: EnemyGroup, minion: Creature): boolean {
    if (!isUsableStamina(minion.max_stamina)) return false; // SC-393: no per-minion Stamina, no pool to move
    const wasActive = minion.captain_bonus_active ?? false;
    const nowActive = captainStaminaBonus(group, minion) > 0;
    if (wasActive === nowActive) return false;

    // off: what the pool really holds, which the minion's text may no longer say (GH #238: picking a squad takes the
    // bonus from the others)
    const n = nowActive ? withCaptainStaminaN(minion) ?? 0 : foldedCaptainStaminaBonus(minion);
    const alive = (minion.instances ?? []).filter((inst) => !inst.isDead).length;
    const delta = n * alive * (nowActive ? 1 : -1);

    const maxBefore = minionPoolMaxOf(minion);
    const currentBefore = minionPoolOf(group, minion) ?? maxBefore;

    minion.minion_stamina_pool_max = maxBefore + delta;
    setMinionPool(group, minion, Math.max(0, currentBefore + delta));
    minion.captain_bonus_active = nowActive;
    minion.captain_bonus_n = nowActive ? n : undefined;
    return true;
}

/** SC-195 fix round (MEDIUM-1, owner ruling) — the persisted bonus flag latches: nothing
 *  else ever fires the OFF-transition for a captain that leaves a squad by any route other
 *  than the promote/relieve controls or the captain-Stamina modal (both of which call
 *  `applyCaptainBonusTransition` directly) — e.g. a GM hand-edits the block to delete the
 *  captain's creature entry, or changes its `squad_role`/`captain_of`, then reloads. Call
 *  once per squad at parse time (model.ts `parse` and the phase-3 pool pass of resolveRefs.ts), for EVERY squad,
 *  not only newly-initialized ones.
 *
 *  Fires ONLY when `captain_bonus_active` is true AND the squad has NO bound captain at
 *  all (`captainOfSquad` returns undefined) — a present-but-down captain is a different,
 *  already-handled case (the live gate reads it as inactive, and the next real transition
 *  — promote/relieve/heal — reconciles it via `applyCaptainBonusTransition`). This does
 *  NOT contradict the no-backfill ruling: that ruling governs the ON direction only
 *  ("never silently ADD a bonus on load"); "no captain bound" is deterministic from the
 *  rules text ("While a minion squad has a captain") and this only ever REMOVES a
 *  stranded bonus, never adds one.
 *
 *  Uses the PERSISTED per-minion N (`captain_bonus_n`), not a fresh `withCaptainStaminaN`
 *  read, so the un-wind is exact even if the minion's own `with_captain`/
 *  `with_captain_stamina` data has also changed since the bonus was applied (falls back to
 *  the live parse only for a hand-authored `captain_bonus_active: true` with no persisted
 *  N). Returns true iff the pool actually moved. */
export function reconcileOrphanedCaptainBonus(group: EnemyGroup, minion: Creature): boolean {
    if (!minion.captain_bonus_active) return false;
    if (!isUsableStamina(minion.max_stamina)) return false; // SC-393: see applyCaptainBonusTransition
    if (captainOfSquad(group, minion) != null) return false;

    const n = minion.captain_bonus_n ?? withCaptainStaminaN(minion) ?? 0;
    const alive = (minion.instances ?? []).filter((inst) => !inst.isDead).length;
    const delta = n * alive;

    const maxBefore = minionPoolMaxOf(minion);
    const currentBefore = minionPoolOf(group, minion) ?? maxBefore;

    minion.minion_stamina_pool_max = maxBefore - delta;
    setMinionPool(group, minion, Math.max(0, currentBefore - delta));
    minion.captain_bonus_active = false;
    minion.captain_bonus_n = undefined;
    return true;
}

/** SC-183 r3 — promote `creature` to captain of `minion`'s squad, one call, no other
 *  side effects: the squad's previous captain (if any, and if not `creature` itself) is
 *  relieved to `attached`, and `captain_of` is written only when the group holds more
 *  than one squad (so a one-squad group's YAML keeps its exact pre-#67 key set). It is the
 *  squad's name when no other squad has it, else its `squad_id`, given to it now if it has
 *  none (GH #238). `creature` may already be the captain: that is how a captain whose plain
 *  `captain_of` names several squads is put on one of them. A previous captain who led several
 *  is relieved from all: keeping the others would take an id on a squad nobody picked.
 *  Returns false when the promotion is not legal (not a squad group, or the target is
 *  itself a minion — "a captain is any non-Mount, non-minion creature", Draw Steel
 *  Monsters, "Using Minions"). */
export function promoteCaptain(group: EnemyGroup, creature: Creature, minion: Creature): boolean {
    if (!group.is_squad || creature.squad_role === "minion") return false;
    if (!minionCreatures(group).includes(minion)) return false;
    const previous = captainOfSquad(group, minion);
    if (previous && previous !== creature) {
        previous.squad_role = "attached";
        delete previous.captain_of;
    }
    // A creature can only captain one squad, so leaving it as another squad's captain
    // would double-book it.
    delete creature.captain_of;
    creature.squad_role = "captain";
    if (minionCreatures(group).length > 1) {
        const nameIsShared = group.creatures.some((c) => c !== minion && c.squad_role === "minion" && c.name === minion.name);
        if (nameIsShared) minion.squad_id ??= newSquadId(group, minion);
        creature.captain_of = nameIsShared ? minion.squad_id : minion.name;
    }
    return true;
}

/** SC-183 r3 — the inverse: the squad keeps its creature, loses its captain. */
export function relieveCaptain(creature: Creature): void {
    creature.squad_role = "attached";
    delete creature.captain_of;
}

/** Runs a promotion or a relief for `target`'s squad, then settles the captain Stamina bonus
 *  (`applyCaptainBonusTransition`) of `target` and of every other squad whose captain it changed:
 *  a captain who led several same-named squads (GH #238) leaves the others too. */
export function changeCaptain(group: EnemyGroup, target: Creature, change: () => void): void {
    const squads = minionCreatures(group);
    const before = squads.map((squad) => captainOfSquad(group, squad));
    change();
    squads.forEach((squad, i) => {
        if (squad === target || captainOfSquad(group, squad) !== before[i]) applyCaptainBonusTransition(group, squad);
    });
}

/** GH #27: the default for a creature with no `amount`: the number of instances the block already
 *  lists, or 1 when it lists none. */
export function defaultAmount(creature: Creature): number {
    return Array.isArray(creature.instances) && creature.instances.length > 0 ? creature.instances.length : 1;
}

/** SC-183 r3 / GH #67 — squad validation, transcribed ONCE and shared by both parse
 *  paths until #358 deleted the second one (`parseEncounterData`, formerly in this file); now
 *  `elements/initiative/model.ts` calls it, BEFORE its creature loop, exactly as the former
 *  parser did, so the `creature.name` interpolations still match its messages byte-for-byte.
 *
 *  GH #129 / #297: the checks that read the minions' names (`validateSquadCaptains`) are
 *  skipped here while a squad minion's name is still to come from its statblock
 *  (`squadMinionNamesPending`); resolveRefs.ts runs them again once the names are merged. For
 *  that shape only, a captain_of or squad_id error comes after the merge: a missing-name or bad-ref error
 *  elsewhere in the block may be reported first, because every group is merged before any is
 *  validated.
 *
 *  WHAT #67 RELAXED, and why each cap went:
 *   - "at most two creatures": the whole point of #67 — a group holds several squads
 *     (Delian Tomb W1 group 3 is two "flows of the river" squads) plus captains and
 *     attached creatures.
 *   - "only one minion creature type": same; each minion creature is now its own squad
 *     with its own pool.
 *   - "at most one captain creature": relaxed to at most one captain PER SQUAD, which is
 *     what the rules actually say ("A squad of minions can have only one captain") and
 *     which for a one-squad group is the identical constraint, identical message. */
export function validateSquad(group: EnemyGroup): void {
    let minionCount = 0;
    group.creatures.forEach((creature) => {
        if (!creature.squad_role) {
            throw new Error(
                `Creature '${creature.name}' in squad '${group.name}' must have a 'squad_role' of 'minion' or 'captain'.`
            );
        }
        if (creature.squad_role === "minion") {
            minionCount += 1;
        } else if (creature.squad_role !== "captain" && creature.squad_role !== "attached") {
            throw new Error(
                `Creature '${creature.name}' in squad '${group.name}' has an invalid 'squad_role' value.`
            );
        }
    });
    if (minionCount === 0) {
        throw new Error(`Squad '${group.name}' must have at least one minion creature.`);
    }
    // GH #129 / #297: a minion entry with only a `statblock:` has no name until the
    // statblock is merged, so a captain's `captain_of` cannot be checked yet. resolveRefs.ts
    // calls validateSquadCaptains again once the names are known. The check that
    // reads no name (two captains with no `captain_of`) still runs now.
    if (squadMinionNamesPending(group)) validateUnattachedCaptains(group);
    else validateSquadCaptains(group);
}

/** One captain with no `captain_of` at most: it leads the first squad, and two would share it. */
function validateUnattachedCaptains(group: EnemyGroup): void {
    const unattachedCaptains = group.creatures.filter(
        (c) => c.squad_role === "captain" && c.captain_of == null
    );
    if (unattachedCaptains.length > 1) {
        throw new Error(`Squad '${group.name}' can have at most one captain creature.`);
    }
}

/** GH #129 / #297: true while a squad minion entry has a `statblock:` but no `name:` yet. Also read by
 *  `elements/initiative/model.ts` parse, to wait for the name before building a one-squad pool. */
export function squadMinionNamesPending(group: EnemyGroup): boolean {
    return group.creatures.some(
        (c) => c.squad_role === "minion" && !c.name && typeof c.statblock === "string"
    );
}

/** The `captain_of` half of `validateSquad`: every captain names a squad that exists, and no
 *  squad has two captains. Needs the minions' names, so after a statblock merge it runs
 *  again (GH #129 / #297). Only for a squad group: callers check `is_squad` first. */
export function validateSquadCaptains(group: EnemyGroup): void {
    // A captain naming a squad must name one that exists, or the attachment is silently
    // inert — the exact failure mode `captain_of` was added to make impossible. Every
    // minion entry counts, refused or not (a raw filter, not `minionCreatures`, on purpose),
    // so the result is the same before and after resolveRefs marks refusals.
    const minions = group.creatures.filter((c) => c.squad_role === "minion");
    validateSquadIds(group, minions);
    for (const captain of group.creatures.filter((c) => c.squad_role === "captain")) {
        if (captain.captain_of != null && squadsNamedBy(group, captain.captain_of).length === 0) {
            throw new Error(
                `Captain '${captain.name}' in squad '${group.name}' names a 'captain_of' minion ('${captain.captain_of}') that is not in this group.`
            );
        }
    }
    // One captain per squad (the rules' own cap). For a single-squad group this is the
    // pre-#67 "at most one captain creature" check, message included.
    validateUnattachedCaptains(group);
    for (const minion of minions) {
        const named = group.creatures.filter(
            (c) => c.squad_role === "captain" && c.captain_of != null && squadsNamedBy(group, c.captain_of).includes(minion)
        );
        if (named.length > 1) {
            throw new Error(
                `Squad '${group.name}' can have at most one captain per minion squad ('${minion.squad_id ?? minion.name}' has ${named.length}).`
            );
        }
    }
}

/** GH #238: a `squad_id` is text, unique in its group, and never another squad's name, so a
 *  `captain_of` cannot mean two things. */
function validateSquadIds(group: EnemyGroup, minions: Creature[]): void {
    for (const minion of minions) {
        const id: unknown = minion.squad_id;
        if (id == null) continue;
        if ((typeof id !== "string" && typeof id !== "number") || String(id).trim() === "") {
            throw new Error(`Minion '${minion.name}' in squad '${group.name}' has a 'squad_id' that is empty or not text.`);
        }
        const others = minions.filter((m) => m !== minion);
        if (others.some((m) => m.squad_id != null && String(m.squad_id) === String(id))) {
            throw new Error(`Squad '${group.name}' has more than one minion squad with the 'squad_id' '${id}'.`);
        }
        if (others.some((m) => String(m.name) === String(id))) {
            throw new Error(
                `Minion '${minion.name}' in squad '${group.name}' has the 'squad_id' '${id}', which is the name of another minion squad in this group.`
            );
        }
    }
}

/** A single Malice pool event — a spend (Deliverable 2, D8 spec §3.2) or a manual
 *  trigger-based gain (quick-add, spec §3.3) — so the table can see where Malice went.
 *  `amount` is SIGNED and is the change the pool ACTUALLY made (a spend is negative, a gain
 *  positive; the pool never goes below 0, so a spend from a low pool is smaller than asked,
 *  and one from 0 is 0), so each logged entry records what the pool actually did (SC-578).
 *  The −/+ stepper changes Malice without a log entry, so the log is not a running total.
 *  `requested` is the amount that was asked for (the typed quick-add amount, or the
 *  configured `round_gain`), and is present ONLY when the pool stopped at 0 and applied
 *  less than that. An entry that was not capped has no `requested` key. */
export interface MaliceLogEntry {
    round: number;
    amount: number;
    label: string;
    requested?: number;
}

export interface Malice {
    value: number;
    /** Per-round automatic gain applied by "Advance round" (D8 spec §3.3, OD-3).
     *  ABSENT means no auto-gain — the reference omits the Director's-guide formula, so
     *  this is a configurable, user-set value with no built-in default; trigger-based
     *  gains (e.g. Feytouched +3) stay manual via the quick-add instead. Never
     *  fabricated (reference-math honesty note, D8 spec header). */
    round_gain?: number;
    /** Spend/gain log ({round, amount, label[, requested]}), oldest-first. Absent/empty until the
     *  first quick-add or malice-feature spend (D8 spec §3.1/§3.2). Capped at
     *  `MALICE_LOG_MAX_ENTRIES` — see `appendMaliceLogEntry`, the ONLY sanctioned way to
     *  push onto this array (D8 Task 5 review carry-forward: an unbounded log grows the
     *  note forever across a long campaign). */
    log?: MaliceLogEntry[];
}

/** D8 Task 10 (Task 5 review carry-forward, "malice.log unbounded (cap policy)"): the
 *  most recent `MALICE_LOG_MAX_ENTRIES` entries are kept, oldest-first — a long-running
 *  campaign's round-gain + quick-add events would otherwise grow this array (and the
 *  note's byte size) forever. 50 is a generous multi-session buffer (the log is a
 *  "where did Malice go" readout, not an audit trail) with no reference-math basis to
 *  fabricate a different number from — a plain configurable constant, not a spec value. */
export const MALICE_LOG_MAX_ENTRIES = 50;

/** The ONLY sanctioned way to add a `MaliceLogEntry` (advanceRound's round-gain log and
 *  the quick-add handler both call this instead of pushing directly): materializes `log`
 *  on first use, appends, then trims from the front so the array never exceeds
 *  `MALICE_LOG_MAX_ENTRIES` (oldest entries drop first — newest/most-relevant survive). */
export function appendMaliceLogEntry(malice: Malice, entry: MaliceLogEntry): void {
    const log = malice.log ?? (malice.log = []);
    log.push(entry);
    if (log.length > MALICE_LOG_MAX_ENTRIES) {
        log.splice(0, log.length - MALICE_LOG_MAX_ENTRIES);
    }
}

export interface Condition {
    key: string;
    /** Per-entry Obsidian icon override; absent uses the catalog default. */
    icon?: string;
    color?: string;
    effect?: string;
    /** SC-186 — additive, first-class duration (absent = "until removed"). Preferred
     *  over the legacy free-text `effect`-string duration vocabulary
     *  ('save ends' | 'eot' | 'eoe', case/whitespace-insensitive) that predates this
     *  field: readers should resolve via `resolveDuration()`
     *  (src/elements/conditionDuration.ts), which prefers this field and falls back to
     *  the tolerant `effect` parse, so hand-authored YAML with only `effect: eot` etc.
     *  keeps working unchanged. `effect` remains the separate CSS pulse-effect field
     *  ('blink' | 'glow' | 'glow-pulse' | 'breathing' | 'blur-pulse') — the two no
     *  longer share one slot. */
    duration?: 'eot' | 'save-ends' | 'eoe';
}

/** D7 Task 2 (spec §4.4, recon delta 7) — the structural superset of `Hero |
 *  CreatureInstance` that `ConditionsModal`'s ctor widens to, so `ds-conditions`'s
 *  standalone hero-sheet play-state (which is NOT a full CreatureInstance — no id,
 *  statblock ref, or initiative order) can open the SAME modal without fabricating
 *  those encounter-only fields. `conditions` is optional (mirroring
 *  `CreatureInstance.conditions?`) so both existing union members stay assignable —
 *  widening this parameter is source-compatible, not a breaking change: the
 *  initiative tracker's `Hero | CreatureInstance` callers keep typechecking
 *  unmodified. */
export interface ConditionHolder {
    conditions?: (string | Condition)[];
}

export interface EncounterData {
    /** SC-377 — the encounter's own title (e.g. "Ambush at the Ford"), rendered as an
     *  inline-editable heading above the Heroes. Optional and additive: absent = untitled
     *  (a writable tracker shows an on-screen-only "Untitled encounter" prompt; print and a
     *  read-only host show nothing). Authored text, so `resetEncounter` leaves it alone.
     *  `serialize()` writes it first when present. */
    name?: string;
    heroes: Hero[];
    enemy_groups: EnemyGroup[];
    // REVIEW: should we make this into a number since Malice is only {value: number}?
    malice: Malice;
    /** Encounter round counter (D8 spec §7.3, additive). ABSENT → treated as round 1;
     *  advanced only via the initiative model's exported `advanceRound()` helper (Task 9,
     *  spec §7.2), which is the round-boundary control shared by the round display and the
     *  Malice panel's auto-gain — a strict superset of the sibling `resetRound()` helper
     *  (task-9-review.md HIGH finding: "Reset Round" stays as its own turn-only control,
     *  clearing has_taken_turn/actions WITHOUT touching this counter). */
    round?: number;
}

export function resetEncounter(data: EncounterData) {
    data.heroes.forEach((hero) => {
        hero.current_stamina = undefined;
        hero.temp_stamina = undefined;
        hero.has_taken_turn = undefined;
        hero.actions = undefined;
        hero.conditions = Array<Condition | string>();
    });
    data.enemy_groups.forEach((group) => {
        // SC-393 (r5): a group with nothing but refused creatures is not tracked, so a reset does not touch its entry.
        if (group.creatures.length > 0 && group.creatures.every(isExcludedCreature)) return;
        group.has_taken_turn = undefined;
        group.selectedInstanceKey = undefined;
        if (group.is_squad) {
            group.minion_stamina_pool = undefined;
            // SC-183 r3 / GH #67 — a multi-squad group keeps its pools on the creatures,
            // so clearing only the group field would leave every squad but the first at
            // its mid-fight value after a reset.
            group.creatures.forEach((creatureType) => {
                if (creatureType.squad_role === "minion" && !isExcludedCreature(creatureType)) {
                    creatureType.minion_stamina_pool = undefined;
                    // SC-195 fix round (HIGH-2) — these two persisted fields are runtime
                    // state in exactly the same sense as the pool itself; leaving them
                    // behind stranded a stale max (and, if the flag happened to survive
                    // with a bonus-free pool, permanently no-op'd the next promote) after
                    // "Reset Encounter State".
                    creatureType.minion_stamina_pool_max = undefined;
                    creatureType.captain_bonus_active = undefined;
                    creatureType.captain_bonus_n = undefined;
                    // SC-575 — the squad's shared action pips (`SquadActions`, SC-278) live on
                    // this creature entry, not on its instances, so dropping the instances
                    // below never reached them: a Move pip pressed before a reset stayed
                    // pressed in the note. Same absent-until-first-toggle contract as
                    // `Hero.actions` above.
                    creatureType.actions = undefined;
                }
            });
        }
        group.creatures.forEach((creatureType) => {
            if (isExcludedCreature(creatureType)) return; // SC-393 (r5): a refused creature's entry is never changed
            // Instances (and any per-instance `actions` they carried, D8 spec §7.3) are
            // dropped wholesale here — parse() rebuilds them fresh, unmaterialized, exactly
            // like a brand-new encounter.
            creatureType.instances = undefined;
        });
    });
    data.malice.value = 0;
    // The spend/gain log and round counter are per-encounter RUNTIME state — a fresh
    // encounter starts with neither. `round_gain` is a configured default (not
    // round-scoped state), so it survives a reset like max_stamina survives it.
    data.malice.log = undefined;
    data.round = undefined;
}
