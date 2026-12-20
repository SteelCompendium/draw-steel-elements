// Plan 06 Task 1 — initiative element model: the SYNC parse split + byte-compat serialize.
//
// parse(data, raw) is the sync body of the legacy async parseEncounterData
// (src/drawSteelAdmonition/EncounterData.ts:82) — which is async ONLY because it resolves
// `statblock` references inline — MINUS exactly three things:
//   1. its own parseYaml + "Invalid YAML format" wrapper: the pipeline YAML-parses the block
//      source before calling def.parse (pipeline.ts step 2), so `data` is already parsed;
//   2. the two `await resolver.resolveReferences(...)` statblock-merge blocks
//      (EncounterData.ts:110-128 hero, :211-228 creature) — Task 2's resolveRefs;
//   3. the four validations that consume MERGED statblock values and therefore ran only
//      after the merge: hero name (:130), hero max_stamina (:133), creature name (:230),
//      creature max_stamina (:240). Deferred to Task 2 so a statblock-sourced name /
//      max_stamina is filled before it is validated.
// Exception (SC-600): instance materialization deliberately differs from the oracle at
// EncounterData.ts:836 / :882 - see `adjustInstances`: a changed `amount` keeps the instances it can.
// Everything else is transcribed VERBATIM and in the same statement order — key INSERTION
// order is the serialized YAML key order, so reordering assignments would break byte-compat.
// `statblock` strings are left in place (legacy kept them on the object after merging too);
// name/max_stamina — and the stamina values derived from max_stamina — may legitimately be
// unset after parse when a statblock will supply them; resolveRefs re-applies the same
// `?? max_stamina` fills post-merge. Like legacy, parse mutates the parsed data in place and
// returns it (safe: the pipeline parses a fresh object per run).
//
// The EncounterData interfaces + resetEncounter live in EncounterData.ts and are re-exported
// below (never duplicated). D8 Task 5 (Malice panel) added `round` + `Malice.round_gain`/`log`
// there as additive optional fields (and taught resetEncounter to clear the runtime ones,
// `round`/`log` — `round_gain` is a configured default and survives a reset); Task 9 (turn/
// round economy, spec §7) added `ActorActions` + `Hero.actions`/`CreatureInstance.actions`
// the same way, and taught resetEncounter to clear `Hero.actions` (enemy-side `actions`
// dies with the instances it lives on — except a minion squad's shared `Creature.actions`
// (SC-278), cleared explicitly (SC-575)). parse()/serialize() below needed NO changes for
// either: unset optional fields simply pass through untouched — the additive contract holds
// because nothing here ever reads or writes `round`/`actions`/`malice.round_gain`/`.log`.
// Task 9 DOES add one new export below: `advanceRound()`, the round-boundary transition
// that both the round display and the per-actor `actions` reset share (moved out of
// InitiativeView, which previously held an equivalent private method for `round`/
// `has_taken_turn` only — see advanceRound's own doc comment for the full contract).
//
// serialize(model): SC-485 — the "no default keys the user never wrote" boundary. The legacy write
// path (the former CodeBlocks.updateInitiativeTracker -> updateCodeBlock -> updateMarkdownCodeBlock,
// src/utils/CodeBlocks.ts — deleted in SC-454) did `stringifyYaml(data).trim()` on the WHOLE
// materialized EncounterData, so the first click wrote every key parse had filled in (isHero,
// `conditions: []`, per-instance stamina, `malice`, ...). serialize now follows the SC-466 / SC-482
// contract (src/elements/shared/undeclaredDefaults.ts): a key the source left ABSENT whose value
// still equals what parse filled in is omitted; every authored key is written; an absent key whose
// value changed is written whole; key ORDER is unchanged, so a fully-authored block serializes
// byte-identically to the legacy writer. Presence is read per object (top, hero, group, creature,
// authored instance) BEFORE each fill in parse; the values are snapshotted at the end of parse AND
// again at the end of resolveRefs (statblock merges and the stamina fills they unlock land there);
// serialize walks a nested DTO. `.trim()` is still required by ReadingModeBlockHost.replaceSource,
// which does `newSource.split('\n')` — an untrimmed trailing "\n" would splice a spurious blank
// line before the closing fence. Pinned by test/unit/model/initiative-serialize.test.ts (parse
// against the unchanged legacy parseEncounterData; the legacy writer's bytes on a fully-authored
// source) and test/dom/elements/initiative-default-keys.test.ts (the writes through the pipeline).
import { stringifyYaml } from 'obsidian';
import type { TFile } from 'obsidian';
import type {
	Condition,
	Creature,
	CreatureInstance,
	EncounterData,
	EnemyGroup,
	Malice,
	MaliceLogEntry,
} from '@drawSteelAdmonition/EncounterData';
import {
	EMPTY_SQUAD_ACTIONS,
	appendMaliceLogEntry,
	defaultAmount,
	initMinionPool,
	minionCreatures,
	minionPoolOf,
	reconcileOrphanedCaptainBonus,
	setCreatureExclusion,
	squadMinionNamesPending,
	validateSquad,
} from '@drawSteelAdmonition/EncounterData';
import { adoptAsDefault, isUntouchedDefault, omitUntouchedDefaults, recordAbsentDefaults } from '../shared/undeclaredDefaults';
import { isUsableStamina, normalizeAuthoredMax, repairNonFinite } from '@model/StatblockStamina';
import type { Hero } from '@drawSteelAdmonition/EncounterData';

export {
	EMPTY_SQUAD_ACTIONS,
	applyCaptainBonusTransition,
	captainOfSquad,
	captainStaminaBonus,
	foldedCaptainStaminaBonus,
	initMinionPool,
	isCaptainDown,
	minionCreatures,
	minionPoolMaxOf,
	minionPoolOf,
	parseWithCaptainStamina,
	promoteCaptain,
	reconcileOrphanedCaptainBonus,
	relieveCaptain,
	setMinionPool,
	squadOfCaptain,
	validateSquad,
	validateSquadCaptains,
	withCaptainStaminaN,
} from '@drawSteelAdmonition/EncounterData';

export type {
	ActorActions,
	Condition,
	Creature,
	CreatureInstance,
	EncounterData,
	EnemyGroup,
	Hero,
	Malice,
	MaliceLogEntry,
	SquadActions,
} from '@drawSteelAdmonition/EncounterData';
export { resetEncounter } from '@drawSteelAdmonition/EncounterData';

/**
 * SC-592 — what each holder's source wrote as a plain-string condition. `normalizeConditions` turns every
 * string into a `{key}` object (the in-memory shape the views read), and serialize used to write that object
 * back: the user's `- grabbed` became `- key: grabbed` on EVERY write, even one that touched no condition.
 * Per holder (hero, squad-minion instance, regular instance — the object that owns the `conditions` list) this
 * records how many entries of each key were authored as plain strings, and which keys were authored BOTH ways.
 * Module-private and keyed by the holder, like `absentKeys` below and SC-466's helper — never an own property
 * (stringifyYaml would write it), and not keyed by entry: the Conditions modal clones every entry when it
 * opens and hands the clones back, while the holder object survives every writer. A re-parse of the written
 * block builds new holders and records afresh from what was written.
 */
interface PlainConditions {
	/** key -> how many entries of it the source wrote as plain strings. */
	readonly plain: ReadonlyMap<string, number>;
	/** Keys the source also wrote as an object in this holder: a key-only entry cannot be told apart by key
	 *  alone, so these fall back to `bornPlain` (entry identity). */
	readonly mixed: ReadonlySet<string>;
}
const plainConditions = new WeakMap<object, PlainConditions>();
/** The entries that were plain strings at parse. Identity only survives a position-based removal (the pool
 *  modal's), which is all `mixed` keys need; it is never the primary signal. */
const bornPlain = new WeakSet<object>();

/**
 * Legacy condition normalization: strings become {key} and objects are re-built as
 * key/color/effect/duration. Transcribed once — the three legacy inline copies
 * (EncounterData.ts:137-154 hero, :276-295 minion instance, :321-340 regular instance)
 * differ only in the throw message, injected here as a lazy closure. SC-186: `duration`
 * is additive and passed through the same way as `color`/`effect` (present-or-undefined,
 * never fabricated) — both EncounterData.ts's three legacy copies and this one carry it
 * so the async oracle (`parseEncounterData`) and this sync split stay byte-compat for every
 * condition the legacy shape can hold (key/icon/color/effect/duration).
 * SC-592: they now differ, on purpose, for an authored object carrying other keys: the oracle drops them,
 * this keeps them. An authored object keeps the keys the plugin does not know (`source: trap`) and the order the
 * user wrote its keys in (the spread comes first, so known keys already present keep their place and
 * absent ones are appended as `undefined`, which yaml omits); and the holder's plain-string conditions
 * are recorded (see `plainConditions`).
 */
function normalizeConditions(
	conditions: (string | Condition)[] | undefined,
	invalidMessage: () => string,
	holder: object,
): Condition[] {
	const plain = new Map<string, number>();
	const objectKeys = new Set<string>();
	const normalized =
		conditions?.map((cond) => {
			if (typeof cond === 'string') {
				plain.set(cond, (plain.get(cond) ?? 0) + 1);
				const entry: Condition = {
					key: cond,
					color: undefined,
					effect: undefined,
					duration: undefined,
				};
				bornPlain.add(entry);
				return entry;
			} else if (typeof cond === 'object' && cond.key) {
				objectKeys.add(cond.key);
				return {
					...cond,
					key: cond.key,
					icon: cond.icon ?? undefined,
					color: cond.color ?? undefined,
					effect: cond.effect ?? undefined,
					duration: cond.duration ?? undefined,
				};
			} else {
				throw new Error(invalidMessage());
			}
		}) ?? [];
	// SC-583: `plain` / `mixed` compare keys by EXACT spelling on purpose. They decide whether an entry was written as a plain
	// string, so `Dazed` and `dazed` are different entries here; folding case (conditionKeysEqual) would break "a write never
	// changes a condition the user did not edit". Recognition of a key's meaning (case, spaces and punctuation folded: SC-583,
	// #231) lives in the Conditions registry.
	if (plain.size > 0) {
		plainConditions.set(holder, { plain, mixed: new Set([...plain.keys()].filter((key) => objectKeys.has(key))) });
	} else {
		plainConditions.delete(holder);
	}
	return normalized;
}

/** True when the entry holds nothing a plain string cannot (every field but `key` is `undefined` — SC-466 r2:
 *  a present-but-`undefined` field counts as absent). Any other value, an unknown key included, is data. */
function carriesOnlyKey(entry: Condition): boolean {
	return Object.entries(entry).every(([field, value]) => field === 'key' || value === undefined);
}

/** `holder` as its DTO: the same object when it has nothing to re-shape, else a copy (same key order) whose
 *  `conditions` write back the user's plain strings as plain strings. An entry is a string when it carries
 *  only `key` AND the holder's source wrote that key as a plain string (the n-th key-only entry of a key
 *  is a string while the source's count of plain entries for it lasts; a key the source wrote both ways
 *  falls back to the entry having been a string at parse). Anything else — an object the user wrote, an
 *  entry that gained an icon/colour/effect/duration, a condition the plugin added — is written as before. */
function withConditionShape<T extends { conditions?: (string | Condition)[] }>(holder: T): T {
	const memory = plainConditions.get(holder);
	if (!memory || !holder.conditions?.length) return holder;
	const left = new Map(memory.plain);
	let changed = false;
	const conditions = holder.conditions.map((entry) => {
		if (typeof entry === 'string' || !carriesOnlyKey(entry)) return entry;
		let plain: boolean;
		// (exact-spelling key lookups below: see the SC-583 note in normalizeConditions)
		if (memory.mixed.has(entry.key)) {
			plain = bornPlain.has(entry);
		} else {
			const remaining = left.get(entry.key) ?? 0;
			plain = remaining > 0;
			if (plain) left.set(entry.key, remaining - 1);
		}
		if (!plain) return entry;
		changed = true;
		return entry.key;
	});
	return changed ? { ...holder, conditions } : holder;
}

// ---- SC-485: which keys each parsed object left ABSENT, read before parse fills them ----
const TOP_KEYS = ['malice'] as const;
const HERO_KEYS = [
	'conditions',
	'isHero',
	'has_taken_turn',
	'current_stamina',
	'temp_stamina',
	// merged from a `statblock:` ref by resolveRefs (only-if-unset), so absent here too
	'name',
	'max_stamina',
	'image',
	'with_captain',
] as const;
const GROUP_KEYS = ['has_taken_turn', 'is_squad', 'minion_stamina_pool'] as const;
const POOL_UNIT_KEYS = ['minion_stamina_pool_max', 'captain_bonus_active', 'captain_bonus_n'] as const;
const CREATURE_KEYS = [
	'amount',
	'isHero',
	'instances',
	'name',
	'max_stamina',
	'image',
	'with_captain',
	'minion_stamina_pool',
	...POOL_UNIT_KEYS,
] as const;
const REGULAR_INSTANCE_KEYS = ['current_stamina', 'temp_stamina', 'conditions'] as const;
const MINION_INSTANCE_KEYS = ['conditions'] as const;

/** Per parsed object: the keys the source left absent (`obj[key] === undefined`, SC-466 r2). Module-private
 *  and keyed by object, like the helper's own record — never an own property (stringifyYaml would write it). */
const absentKeys = new WeakMap<object, readonly string[]>();

/** Call BEFORE parse fills anything on `obj`. */
function noteAbsent(obj: object, keys: readonly string[]): void {
	absentKeys.set(
		obj,
		keys.filter((key) => (obj as Record<string, unknown>)[key] === undefined),
	);
}

// ---- SC-393: "Stamina not set" and refused rows ----
// Both are facts about a loaded entry that are NOT note content, so they live in module-private WeakMaps keyed by the entry (like
// `absentKeys` above): never an own property (stringifyYaml would write it), and a re-parse builds new entries and decides afresh.

/** An entry whose maximum Stamina the tracker cannot know. `text` is what the statblock says in its own words (`= yours`, `SPECIAL`),
 *  quoted by the badge; absent when the note itself said `max_stamina: 0`. */
export interface StaminaNotSet {
	text?: string;
	/** Whose words `text` is: the statblock's, or the note's own `max_stamina:` (0, `"60.5"`, `5 | 6`). */
	source?: 'statblock' | 'note';
}
const notSetRecords = new WeakMap<object, StaminaNotSet>();
/** The raw `max_stamina` an author wrote that means "not set" (0, a negative): kept so a write puts the author's own text back. */
const keptUnsetMax = new WeakMap<object, unknown>();
/** Creatures that belong to a hero, refused in an Enemy group: the plain message their row shows. */
const refusals = new WeakMap<object, string>();

/** The "Stamina not set" record of a hero or creature, or undefined when it has a maximum Stamina. */
export function staminaNotSetOf(actor: Hero | Creature): StaminaNotSet | undefined {
	return notSetRecords.get(actor);
}

/** Mark an entry "Stamina not set" (resolveRefs: the statblock's text; `normalizeMax`: a hand-typed 0). */
export function markStaminaNotSet(actor: Hero | Creature, text?: string, source: 'statblock' | 'note' = 'statblock'): void {
	notSetRecords.set(actor, text === undefined ? {} : { text, source });
}

/** An entry that now has a number is no longer "not set". */
export function clearStaminaNotSet(actor: Hero | Creature): void {
	notSetRecords.delete(actor);
}

/** Read what an author wrote as `max_stamina` into the model: a quoted "60" becomes 60, and 0 / a negative / `.nan` becomes "not set"
 *  (`max_stamina` undefined, marked). A 0 or negative is the author's own text, so it is remembered and written back as it was; NaN is
 *  damage from the old bug and is not. */
function normalizeMax(holder: Hero | Creature): void {
	const raw: unknown = holder.max_stamina;
	const read = normalizeAuthoredMax(holder);
	if (read.kind !== 'unset') return;
	markStaminaNotSet(holder, read.text, 'note');
	if (read.keep) keptUnsetMax.set(holder, raw);
}

/** SC-393 r6: every creature entry exactly as the note had it, taken BEFORE parse resizes its instances, fills defaults or repairs `.nan`.
 *  Parse works on (and may change) the live object, but a REFUSED entry is persisted from this copy, so nothing about it is ever
 *  rewritten by a write made elsewhere in the block. A plain deep copy (numbers, `NaN` included, are kept as they are). */
const authoredCreatures = new WeakMap<object, unknown>();
function deepCopy(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(deepCopy);
	if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deepCopy(v)]));
	return value;
}
function rememberAuthored(creature: Creature): void {
	authoredCreatures.set(creature, deepCopy(creature));
}

/** Refuse `creature`: it belongs to a hero, so its Enemy-group row shows `message` (and its statblock link, GH #78) and nothing else. */
export function markRefused(creature: Creature, message: string): void {
	refusals.set(creature, message);
}

/** The refusal message of a creature, or undefined when it is an ordinary enemy. */
export function refusalOf(creature: Creature): string | undefined {
	return refusals.get(creature);
}

// ---- GH #78: the statblock link (the note a `statblock:` string resolved to) ----
// Like the SC-393 records above: a fact about a loaded entry, not note content (the `statblock` string stays as written), so it is kept
// off the entry. Every parse builds new entries and resolveRefs records each one afresh, and a resolve that finds no note clears the
// record, so an entry never keeps a link from an earlier resolve.
const statblockFiles = new WeakMap<object, TFile>();

/** Record the note `actor`'s `statblock:` string resolved to (resolveRefs); `undefined` (no note) clears it. */
export function setStatblockFile(actor: Hero | Creature, file: TFile | undefined): void {
	if (file) statblockFiles.set(actor, file);
	else statblockFiles.delete(actor);
}

/** The vault note a hero's or creature's `statblock:` string resolved to, or undefined: no string, an inline statblock, or a ref that
 *  gave no file. A ref to a note whose block is empty (parses to null) records none either. A `TFile`, not a path, so a link reads
 *  the note's path at click time and follows a rename. */
export function statblockFileOf(actor: Hero | Creature): TFile | undefined {
	return statblockFiles.get(actor);
}

/** The creatures of `group` the tracker runs: all of them, less the refused ones. Scott's item 1: "refuse just that row": the rest of the
 *  group, a squad's other minions and its captain included, keeps working without it. The squad helpers (`minionCreatures`,
 *  `captainOfSquad`) and Reset encounter skip a refused creature too (`setCreatureExclusion` below), so nothing moves its entry. */
export function liveCreatures(group: EnemyGroup): Creature[] {
	if (!group.creatures.some((c) => refusals.has(c))) return group.creatures;
	return group.creatures.filter((c) => !refusals.has(c));
}
setCreatureExclusion((creature) => refusals.has(creature));

/** The refused creatures of `group`, in order, with their messages. */
export function refusedCreatures(group: EnemyGroup): Array<{ creature: Creature; message: string }> {
	return group.creatures.flatMap((creature) => {
		const message = refusals.get(creature);
		return message === undefined ? [] : [{ creature, message }];
	});
}

/** Give an entry whose Stamina is "not set" a maximum, from the user's "Set max Stamina". Only `max_stamina` becomes the note's: what
 *  the number derives (a hero's current Stamina, a creature's instances, a squad's pool) fills in as the parser's own defaults would,
 *  so the next write adds the one key the user chose and no more. Throws on anything but a whole number above 0. */
export function setMaxStamina(actor: Hero | Creature, value: number, group?: EnemyGroup): void {
	if (!isUsableStamina(value) || !Number.isInteger(value)) throw new RangeError('Max Stamina must be a whole number above 0.');
	actor.max_stamina = value;
	clearStaminaNotSet(actor);
	keptUnsetMax.delete(actor);
	// The key is the user's now: it is written. The fills below are defaults, and stay unwritten if nothing else touched them.
	absentKeys.set(actor, (absentKeys.get(actor) ?? []).filter((key) => key !== 'max_stamina'));
	const adoptable = (obj: object, keys: readonly string[]): string[] =>
		keys.filter((key) => absentKeys.get(obj)?.includes(key) && isUntouchedDefault(obj, key));
	if (actor.isHero) {
		const hero = actor as Hero;
		const keys = adoptable(hero, ['current_stamina', 'temp_stamina']);
		hero.current_stamina = hero.current_stamina ?? value;
		hero.temp_stamina = hero.temp_stamina ?? 0;
		adoptAsDefault(hero, keys);
		return;
	}
	const creature = actor as Creature;
	if (group?.is_squad && creature.squad_role === 'minion') {
		if (minionPoolOf(group, creature) == null) {
			const home: object = creature.minion_stamina_pool != null || minionCreatures(group).length > 1 ? creature : group;
			const keys = adoptable(home, ['minion_stamina_pool']);
			initMinionPool(group, creature);
			adoptAsDefault(home, keys);
		}
		return;
	}
	const generated = adoptable(creature, ['instances']);
	for (const instance of creature.instances ?? []) {
		const keys = adoptable(instance, ['current_stamina', 'temp_stamina']);
		instance.current_stamina = instance.current_stamina ?? value;
		instance.temp_stamina = instance.temp_stamina ?? 0;
		adoptAsDefault(instance, keys);
	}
	adoptAsDefault(creature, generated);
}

/** `dto` with the `max_stamina` the author wrote as 0 / a negative put back: the model holds it as "not set" (undefined), which would
 *  otherwise drop the author's line from the note on the first write. */
function withKeptMax<T extends object>(owner: object, dto: T): T {
	if (!keptUnsetMax.has(owner) || (dto as { max_stamina?: unknown }).max_stamina !== undefined) return dto;
	return { ...dto, max_stamina: keptUnsetMax.get(owner) };
}

/** SC-600: make `creature.instances` match `creature.amount` WITHOUT throwing away the instances a hand
 *  edit of `amount` left alone. Before this, any length mismatch replaced the whole list, so growing a
 *  group from 3 to 4 reset every creature's conditions and stamina.
 *  - `instances` missing (or not a list): a fresh list, ids 1..amount (as before);
 *  - longer than `amount`: the first `amount` are kept, the rest dropped from the END (trimmed BEFORE
 *    validation, so a malformed entry that is cut off never throws);
 *  - shorter: every existing entry is kept and `makeFresh(id)` entries are appended at the end. Ids are
 *    max existing id + 1, + 2, ... so they may not be sequential. An id is unique within the list only: ids
 *    that an earlier shrink trimmed away can come back after a later grow (3 -> 4 -> 2 -> 5 gives 1..5 again);
 *  - the kept entries go through `validateKept` (the same checks and fills as ever). Appended entries
 *    are NOT validated and are never `noteAbsent`-ed, exactly like a fresh list's entries: they are
 *    written whole, and `validateKept` has already run on every entry that came from the note.
 *  A squad's shared stamina pool is a creature/group field and is not touched here. */
function adjustInstances(
	creature: Creature,
	validateKept: (instance: CreatureInstance, index: number) => void,
	makeFresh: (id: number) => CreatureInstance,
): void {
	// `amount` is a number here (checked by the caller); the fresh loop has always run `i < amount`.
	const want = creature.amount > 0 ? Math.ceil(creature.amount) : 0;
	let kept: CreatureInstance[] = Array.isArray(creature.instances) ? creature.instances : [];
	if (kept.length > want) kept = kept.slice(0, want);
	kept.forEach(validateKept);
	let lastId = 0;
	for (const instance of kept) if (Number.isFinite(instance.id)) lastId = Math.max(lastId, instance.id);
	while (kept.length < want) kept.push(makeFresh(++lastId));
	creature.instances = kept;
}

/** Record, on every object `noteAbsent` saw, the value it holds NOW for each key the source left absent.
 *  Called at the end of `parse` and again at the end of `resolveRefs` (which fills statblock-sourced
 *  keys and the stamina derived from them); the helper overwrites, so calling twice is safe. */
export function snapshotFilledDefaults(model: EncounterData): void {
	const snap = (obj: object): void => {
		const keys = absentKeys.get(obj);
		if (keys) recordAbsentDefaults(obj, keys);
	};
	snap(model);
	model.heroes.forEach(snap);
	for (const group of model.enemy_groups) {
		snap(group);
		for (const creature of group.creatures) {
			snap(creature);
			creature.instances?.forEach(snap);
		}
	}
}

export function parse(input: unknown, _raw: string): EncounterData {
	// Validate that data is an object (EncounterData.ts:95-107).
	if (typeof input !== 'object' || input === null) {
		throw new Error('The input must be a YAML object.');
	}
	const data = input as EncounterData;
	noteAbsent(data, TOP_KEYS);

	// SC-377: the optional encounter title. A bare `name:` (YAML null) is "no title". An author
	// writing `name: 1984` or `name: true` gets a number/boolean from YAML, but means the text, so
	// scalars are coerced to String (review LOW-3); only a list or mapping is rejected.
	// Whitespace-only is left as authored here - the view treats it as untitled and the first
	// rename normalizes it.
	if (data.name === null) delete data.name;
	else if (typeof data.name === 'number' || typeof data.name === 'boolean') data.name = String(data.name);
	if (data.name !== undefined && typeof data.name !== 'string') {
		throw new Error("Invalid data: 'name' must be text.");
	}

	if (!data.heroes || !Array.isArray(data.heroes)) {
		throw new Error("Invalid data: 'heroes' field is missing or is not a list.");
	}
	if (!data.enemy_groups || !Array.isArray(data.enemy_groups)) {
		throw new Error("Invalid data: 'enemy_groups' field is missing or is not a list.");
	}

	// Initialize heroes (:109-160, minus the statblock merge and the name/max_stamina
	// checks — see header). A statblock-sourced max_stamina is still unset here, so
	// `current_stamina ?? max_stamina` may leave current_stamina undefined; resolveRefs
	// (Task 2) re-applies the same ?? fill once max_stamina is known.
	for (const hero of data.heroes) {
		noteAbsent(hero, HERO_KEYS);
		// SC-393: what the author wrote as Stamina is read once, here: a quoted "60" is 60, 0 is "not set", and the `.nan` the old
		// bug wrote into the derived fields is dropped so the fills below (and resolveRefs') write real numbers.
		normalizeMax(hero);
		repairNonFinite(hero, ['current_stamina', 'temp_stamina']);
		hero.conditions = normalizeConditions(
			hero.conditions,
			() => `Invalid condition format for hero '${hero.name}'.`,
			hero,
		);

		hero.isHero = true;
		hero.has_taken_turn = hero.has_taken_turn ?? false;
		hero.current_stamina = hero.current_stamina ?? hero.max_stamina;
		hero.temp_stamina = hero.temp_stamina ?? 0;
	}

	// Initialize enemy groups and creatures (:162-345, minus merge + name/max checks).
	for (const [groupIndex, group] of data.enemy_groups.entries()) {
		if (!group.name) {
			throw new Error(`Enemy group at index ${groupIndex} is missing the 'name' field.`);
		}
		if (!group.creatures || !Array.isArray(group.creatures)) {
			throw new Error(`Enemy group '${group.name}' has an invalid or missing 'creatures' field.`);
		}

		noteAbsent(group, GROUP_KEYS);
		repairNonFinite(group, ['minion_stamina_pool']); // SC-393
		group.has_taken_turn = group.has_taken_turn ?? false;
		group.is_squad = group.is_squad ?? false;

		if (group.is_squad) {
			// Squad-specific validation (:174-208) — merge-independent (squad_role is never
			// statblock-sourced) and, exactly like legacy, it runs BEFORE the creature loop
			// (i.e. before the merge even in legacy), so its creature.name interpolation
			// matches legacy byte-for-byte too. SC-183 r3 / GH #67 lifted the two-creature
			// and one-minion-type caps; the surviving rules live in `validateSquad`, shared
			// verbatim with the async oracle so the split cannot drift from it. GH #129 / #297:
			// the captain_of checks read the minions' names, so they wait for resolveRefs phase 2
			// while a minion's name is still to come from its statblock (squadMinionNamesPending).
			validateSquad(group);
		}

		// SC-393 r8/r10: a squad group with two or more minion entries and any `statblock:` ref cannot derive its pool or settle its captain
		// bonus yet: which creatures are refused (and so which minion a captain binds to) is only known once resolveRefs has run, and parse
		// would bind a captain with no `captain_of` to a minion that is about to be refused. resolveRefs phase 3 runs both derivations, after
		// the refusals. With ONE minion entry the binding cannot change, so parse derives as it always did: the Edit form's preview
		// (FormModal) mounts parse output without resolveRefs (SC-729) and must still show the pool of a `statblock:` + `max_stamina:` squad.
		// GH #129 / #297: with ONE minion entry the binding can change too, but only when that minion's name is still to come from its
		// statblock AND a captain names it with captain_of: until resolveRefs merges the name, that captain is bound to nothing and the pool
		// would be built without its "With Captain" bonus (with that one entry unnamed, no captain_of can match a name yet). A captain
		// with no captain_of leads the first squad whatever its name, so that shape derives here as before and the Edit form's preview
		// keeps its pool; only the captain_of shape waits for resolveRefs.
		const deferSquadDerivations =
			!!group.is_squad &&
			((group.creatures.filter((c) => c.squad_role === 'minion').length >= 2 &&
				group.creatures.some((c) => typeof c.statblock === 'string')) ||
				(squadMinionNamesPending(group) &&
					group.creatures.some((c) => c.squad_role === 'captain' && c.captain_of != null)));

		for (const creature of group.creatures) {
			rememberAuthored(creature); // SC-393 r6: before parse resizes, fills or repairs anything on it
			// GH #27: a missing amount defaults to the number of instances the block already lists, or 1
			// when it lists none, so a block with an `instances` list but no `amount` keeps every creature.
			// Like the other `??` defaults here, a bare `amount:` (null) gets it too. noteAbsent runs before
			// the fill, so an absent amount is never written back, while a declared one is (SC-466).
			noteAbsent(creature, CREATURE_KEYS);
			creature.amount = creature.amount ?? defaultAmount(creature);
			// (Statblock merge :211-228 and the name :230 / max_stamina :240 checks are
			// deferred to resolveRefs — Task 2.) The amount check STAYS: `amount` is never
			// statblock-sourced, so its predicate is merge-independent, and the instance
			// materialization below depends on it being numeric. (Known edge: a creature
			// with a statblock AND an invalid amount interpolates creature.name below as
			// undefined where legacy showed the merged name — accepted, doubly-broken input.)
			// SC-600: a non-finite amount (`.inf`, `-.inf`, `.nan`) is invalid too - the instance loop would never end.
			if (typeof creature.amount !== 'number' || !Number.isFinite(creature.amount)) {
				throw new Error(
					`Creature '${creature.name}' in group '${group.name}' has an invalid 'amount' field.`,
				);
			}
			normalizeMax(creature); // SC-393, see the hero loop
			repairNonFinite(creature, ['minion_stamina_pool', 'minion_stamina_pool_max']);
			creature.isHero = false;

			// Initialize instances (:249-343).
			if (group.is_squad && creature.squad_role === 'minion') {
				// Minions in a squad share a stamina pool. GUARD (new in the split): legacy
				// could never reach this line with a non-number max_stamina (its :240 check
				// threw first). After the split a statblock-sourced max_stamina is still
				// unset here, and `undefined * amount` would poison the pool with NaN —
				// defeating the `== null` re-init check forever. Leaving the pool unset
				// defers its initialization to Task 2's post-merge pass. Unreachable for
				// ref-free input, so byte-compat is unaffected.
				// SC-183 r3 / GH #67: resolved and written per SQUAD. `setMinionPool` keeps
				// a one-squad group's pool on the GROUP (its historical home — so an
				// existing block's bytes are untouched) and only materializes per-creature
				// pools for a group that really holds more than one squad.
				if (!deferSquadDerivations && minionPoolOf(group, creature) == null && typeof creature.max_stamina === 'number') {
					// Initialize the pool to total stamina (max_stamina * amount), folding in
					// the ACTIVE "With Captain" Stamina bonus if the squad is born captained
					// (SC-195).
					initMinionPool(group, creature);
				}
				// Initialize instances for minions (for conditions only). SC-600: an `amount` that no
				// longer matches the list keeps the instances it can (see `adjustInstances`).
				adjustInstances(
					creature,
					(instance, instanceIndex) => {
						// Validate existing instances.
						noteAbsent(instance, MINION_INSTANCE_KEYS);
						if (typeof instance.id !== 'number') {
							throw new Error(
								`Instance at index ${instanceIndex} of creature '${creature.name}' in group '${group.name}' is missing or has an invalid 'id' field.`,
							);
						}
						// For minions, we don't need to set current_stamina or temp_stamina.
						instance.conditions = normalizeConditions(
							instance.conditions,
							() => `Invalid condition format for instance '${instance.id}' of creature '${creature.name}'.`,
							instance,
						);
					},
					(id) => ({
						id,
						conditions: [],
						// current_stamina and temp_stamina are not used for minions in squads
					}),
				);
				// SC-195 fix round (MEDIUM-1) — for EVERY squad, not only a freshly
				// initialized one: reconcile a persisted bonus flag that has been orphaned
				// by the captain leaving the group through a non-badge route (e.g. a hand
				// edit deleting the captain's creature entry). No-op when the flag is
				// false or a captain is still bound (down or not). MUST run AFTER instance
				// materialization above — the alive-count it needs doesn't exist yet on a
				// fresh squad until that block runs.
				if (!deferSquadDerivations) reconcileOrphanedCaptainBonus(group, creature);
			} else {
				// Regular creatures and captains. A statblock-sourced max_stamina is unset
				// here, so current_stamina may be materialized as undefined — resolveRefs
				// (Task 2) re-applies the same `?? max_stamina` fill after the merge.
				adjustInstances(
					creature,
					(instance, instanceIndex) => {
						// Validate existing instances.
						noteAbsent(instance, REGULAR_INSTANCE_KEYS);
						if (typeof instance.id !== 'number') {
							throw new Error(
								`Instance at index ${instanceIndex} of creature '${creature.name}' in group '${group.name}' is missing or has an invalid 'id' field.`,
							);
						}
						repairNonFinite(instance, ['current_stamina', 'temp_stamina']); // SC-393
						instance.current_stamina = instance.current_stamina ?? creature.max_stamina;
						instance.temp_stamina = instance.temp_stamina ?? 0;
						instance.conditions = normalizeConditions(
							instance.conditions,
							() => `Invalid condition format for instance '${instance.id}' of creature '${creature.name}'.`,
							instance,
						);
					},
					(id) => ({
						id,
						current_stamina: creature.max_stamina,
						temp_stamina: 0,
						conditions: [],
					}),
				);
			}
		}
	}

	data.malice = data.malice ?? { value: 0 };
	if (typeof data.malice.value !== 'number') {
		throw new Error("Invalid data: 'malice.value' must be a number.");
	}

	snapshotFilledDefaults(data);
	return data;
}

/** A squad's shared pool and its "With Captain" bonus trio are co-derived: once the pool is written,
 *  re-parse skips `initMinionPool` (the pool is no longer `== null`), so an omitted trio would never be
 *  re-derived and the bonus would read 0. They are therefore written all-or-nothing: if ANY of the pool on
 *  its live home (creature field first, else group, as `minionPoolOf`) and the three trio keys would be
 *  written, every one of them is. A key holding `undefined` counts as untouched. */
export function poolUnitWritten(group: EnemyGroup, minion: Creature): boolean {
	const home: object = minion.minion_stamina_pool != null ? minion : group;
	return (
		!isUntouchedDefault(home, 'minion_stamina_pool') || POOL_UNIT_KEYS.some((key) => !isUntouchedDefault(minion, key))
	);
}

function groupDto(group: EnemyGroup): object {
	const groupKeep = new Set<string>();
	const creatures = group.creatures.map((creature) => {
		// A refused entry is written back exactly as the note had it (SC-393 r6): no resized instances, no filled defaults.
		if (refusals.has(creature) && authoredCreatures.has(creature)) return authoredCreatures.get(creature) as object;
		const keep = new Set<string>();
		if (group.is_squad && creature.squad_role === 'minion' && poolUnitWritten(group, creature)) {
			for (const key of POOL_UNIT_KEYS) keep.add(key);
			(creature.minion_stamina_pool != null ? keep : groupKeep).add('minion_stamina_pool');
		}
		// A creature whose `instances` was generated carries no per-instance record (the list is compared whole
		// at the creature level), so filtering its instances is a no-op there; authored ones filter per key.
		const dto = creature.instances
			? { ...creature, instances: creature.instances.map((instance) => omitUntouchedDefaults(instance, withConditionShape(instance))) }
			: creature;
		return omitUntouchedDefaults(creature, withKeptMax(creature, dto), keep);
	});
	return omitUntouchedDefaults(group, { ...group, creatures }, groupKeep);
}

export function serialize(model: EncounterData): string {
	// SC-485: nested DTO walk, innermost first (see the header). A model the plugin built itself has no
	// record, so every level returns its object unchanged and the output is the whole model, as before.
	const heroes = model.heroes.map((hero) => omitUntouchedDefaults(hero, withKeptMax(hero, withConditionShape(hero))));
	const enemy_groups = model.enemy_groups.map(groupDto);
	const dto = omitUntouchedDefaults(model, { ...model, heroes, enemy_groups });
	// SC-377: a title added by the in-card editor lands LAST in key-insertion order; write it
	// first, where an author puts it. No title = the original key order.
	if (dto.name !== undefined) {
		const { name, ...rest } = dto;
		return stringifyYaml({ name, ...rest }).trim();
	}
	return stringifyYaml(dto).trim();
}

/**
 * Shared by `advanceRound` and `resetRound` (D8 Task 9, spec §7.2): clears every actor's
 * `has_taken_turn` and, IF already materialized, resets its per-actor `actions` to
 * all-false. An actor that has never had a slot toggled stays untouched (absent),
 * preserving the additive-optional / never-fabricated contract — see `advanceRound`'s
 * own doc comment for why this specific reset shape (all-false, not deletion) is correct.
 */
function clearTurnState(data: EncounterData): void {
	const refused = (creature: Creature): boolean => refusals.has(creature);
	data.heroes.forEach((hero) => {
		hero.has_taken_turn = false;
		if (hero.actions) {
			hero.actions = { main: false, maneuver: false, move: false, triggered: false };
		}
	});

	data.enemy_groups.forEach((group) => {
		// SC-393 (r5): a refused creature's entry is never changed, and a group with nothing but refused creatures is not tracked.
		if (group.creatures.length > 0 && group.creatures.every(refused)) return;
		group.has_taken_turn = false;
		group.creatures.forEach((creature) => {
			if (refused(creature)) return;
			// SC-278 — the squad's shared checklist, same materialized-only rule.
			if (creature.actions) {
				creature.actions = EMPTY_SQUAD_ACTIONS();
			}
			creature.instances?.forEach((instance) => {
				if (instance.actions) {
					instance.actions = { main: false, maneuver: false, move: false, triggered: false };
				}
			});
		});
	});
}

/**
 * D8 Task 9 (spec §7.2) — the round-boundary transition, shared by the round display,
 * the Malice panel's per-round auto-gain (spec §3.3/OD-3), and the per-actor `actions`
 * checklist reset. Per the brief, this is a SUPERSET of `resetRound` below (round++ +
 * Malice gain, on top of the same turn/action clear) — the two controls are NOT
 * interchangeable: `resetRound` exists precisely for the mid-round correction where
 * bumping `round` / re-granting `malice.round_gain` would be wrong (task-9-review.md HIGH
 * finding).
 *
 * - `round` defaults from absent (treated as 1) so the first press produces 2.
 * - `has_taken_turn` / per-actor `actions` clear via `clearTurnState` (identical to
 *   `resetRound`'s behavior). "Triggered" is per-round (spec §7.1), so this is precisely
 *   where it resets — not on turn end.
 * - `malice.round_gain`, when configured (non-zero), is added to the pool and logged
 *   (`{round, amount, label: 'Round gain'}`) at the NEW round number — same log shape as
 *   the quick-add (spec §3.1/§3.3), through the same helper (`applyMaliceChange`).
 *   Absent/0 stays manual-only (OD-3: never a fabricated default). A NEGATIVE gain is still
 *   applied but floors the pool at 0 (SC-577: Malice never goes below 0, matching the
 *   quick-add), computed from the floored stored value (`maliceValueOf`). SC-578: the log
 *   entry's `amount` is the change the pool actually made, and when that differs from the
 *   configured gain the entry also carries `requested` (the gain). From Malice 0 with
 *   `round_gain: -3` the entry is still written: `{amount: 0, requested: -3}`.
 */
export function advanceRound(data: EncounterData): void {
	data.round = (data.round ?? 1) + 1;
	clearTurnState(data);

	const gain = data.malice.round_gain;
	if (typeof gain === 'number' && gain !== 0) {
		applyMaliceChange(data.malice, gain, { round: data.round, label: 'Round gain' });
	}
}

/**
 * SC-577: the Malice pool never goes below 0. A stored negative value (hand-edited `value: -2`;
 * `parse` does not coerce it, so the file is untouched until the user changes Malice) COUNTS AS 0
 * in every computation and on every display.
 */
export function maliceValueOf(malice: Malice): number {
	return Math.max(0, malice.value);
}

/**
 * Add `amount` (negative to spend) to the pool, floored at 0, computed from `maliceValueOf` (so
 * `-2` stored + 3 writes 3, not 1). The ONE helper behind both Advance round and the quick-add.
 * It does not log: callers go through `applyMaliceChange`, which adds AND logs.
 */
export function addToMalicePool(malice: Malice, amount: number): void {
	malice.value = Math.max(0, maliceValueOf(malice) + amount);
}

/**
 * SC-578: the ONE path for a Malice change that is logged — Advance round's `round_gain` and the
 * quick-add both call this, so the two cannot drift. Adds `requested` to the pool (floored at 0, via
 * `addToMalicePool`) and appends a log entry whose `amount` is the change the pool ACTUALLY made
 * (`maliceValueOf` after - before; so each logged entry records what the pool actually did). When
 * the pool stopped at 0 (`before + requested < 0`), the entry also stores `requested`; an entry that
 * was not capped has NO `requested` key. Key order is `round, amount, label, requested` (the order
 * the note is written in). A change that applies 0 (e.g. -5 from 0) is still logged, so the log says
 * why the pool did not move. Returns the entry it appended.
 */
export function applyMaliceChange(
	malice: Malice,
	requested: number,
	event: { round: number; label: string },
): MaliceLogEntry {
	const before = maliceValueOf(malice);
	addToMalicePool(malice, requested);
	const amount = maliceValueOf(malice) - before;
	const entry: MaliceLogEntry = { round: event.round, amount, label: event.label };
	// Capped = the pool really stopped at 0 (a fractional amount that merely differs by float noise is not).
	if (before + requested < 0) entry.requested = requested;
	appendMaliceLogEntry(malice, entry);
	return entry;
}

/**
 * "Reset Round" (pre-D8 affordance, restored per task-9-review.md HIGH finding — the
 * task-9 brief's Interfaces section says verbatim "the existing 'Reset Round' ... stays").
 * A pure turn-only correction: clears `has_taken_turn` and materialized per-actor
 * `actions` exactly like `advanceRound` (via the same `clearTurnState` helper, so the two
 * can never drift on what "clear turn state" means) — but does NOT touch `round` and does
 * NOT apply/log `malice.round_gain`. This is the control a GM reaches for to correct a
 * misclick or re-run the current round from the top without spuriously advancing the
 * round counter or double-dipping the per-round Malice auto-gain.
 */
export function resetRound(data: EncounterData): void {
	clearTurnState(data);
}
