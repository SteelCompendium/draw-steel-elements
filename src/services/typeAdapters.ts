// src/services/typeAdapters.ts — shared type -> adapter map (D6 Task 2, spec §6).
//
// SINGLE SOURCE OF TRUTH for turning a resolved compendium file into an element's typed
// model: the display family (Task 6) and CompendiumIndex.getEntity().model() both dispatch
// through TYPE_ADAPTERS so there is exactly one place that knows "this SCC `type` frontmatter
// value maps to this SDK reader." ResolvedRef/CompendiumEntry carry no frontmatter (D6 recon
// (b)) -- frontmatter is read off `metadataCache` via the TFile by the caller/adapter itself.
import { App, TFile } from "obsidian";
import {
	Kit, Ancestry, Culture, Career, Class, Title, Perk, Treasure, Complication, Condition,
} from "steel-compendium-sdk";
import { FRONTMATTER_RE } from "@/refs/SccResolver";
import { StatblockConfig } from "@model/StatblockConfig";
import { FeatureConfig } from "@model/FeatureConfig";
import { FeatureblockConfig } from "@model/FeatureblockConfig";

/**
 * First `ds-*` fenced block's RAW TEXT (no YAML parse) -- the ds-block-family SDK readers
 * (StatblockConfig/FeatureConfig/FeatureblockConfig `.readYaml`) parse text, not a
 * pre-parsed object, unlike `extractFirstDsBlock` (utils/firstDsBlock.ts) which returns
 * parsed YAML for the F1 reference-resolution seam. Mirrors that function's blockRegex so
 * the two never drift, but throws nothing -- callers treat a miss as "no model available."
 */
export async function extractFirstDsBlockText(app: App, file: TFile): Promise<string | null> {
	const content = await app.vault.read(file);
	const blockRegex = /^([`~]{3,})ds-[\w-]+\s*\n([\s\S]+?)\n^\1/m;
	const match = content.match(blockRegex);
	return match ? match[2] : null;
}

function frontmatterOf(app: App, file: TFile): Record<string, unknown> {
	return app.metadataCache.getFileCache(file)?.frontmatter ?? {};
}

/** Deliberately opaque -- callers know the concrete shape from the SCC `type` they queried. */
export type ElementModel = unknown;

/**
 * D6 Task 8 (spec §3) -- the model-less family's "model": no SDK DTO exists for these SCC
 * types (e.g. `rule.*`), so the file's own frontmatter name + body stand in directly.
 * `genericCard()` (displayFamily.ts) is the inline-mode producer of this shape; the
 * `genericNoteAdapter` below is the by-SCC producer -- same shape either way, so
 * `DisplayCardView<GenericNote>` never has to know which path it came from.
 */
export interface GenericNote {
	name: string;
	type: string;
	body: string;
}

/**
 * The statblock family's `type` scope, anchored so a bare `statblock` or any
 * `<family>.statblock` (e.g. `monster.goblin.statblock`) matches but `notastatblock`
 * doesn't. Exported so CompendiumIndex.getStatblock can gate on the SAME regex
 * TYPE_ADAPTERS uses below, instead of re-declaring a second (and previously looser)
 * copy -- single source of truth for "what counts as a statblock type."
 */
export const STATBLOCK_TYPE_RE = /(^|\.)statblock$/;

/**
 * The `ds-feature` family's `type` scope — SC-141.
 *
 * The SCC *code* segment for every ability is `feature.ability.<class>.level-N`, but the
 * frontmatter `type:` steel-etl writes into the synced md-dse file is the LEAF of that
 * segment, not the whole thing: an ability file carries `type: ability`, a class/ancestry
 * trait carries `type: trait`, and only the plain-feature files carry `type: feature`.
 * (Real corpus, 2026-08-10: 621 `ability` + 95 `trait` + 876 `feature` files — and all
 * three groups carry a ```ds-feature block, i.e. they are the SAME renderable family.)
 *
 * Scoping this to `/^feature($|\.)/` therefore made every one of the 716 `ability`/`trait`
 * files invisible to `adapterForType` — `model()` returned `undefined`, and both the
 * `ds-hero` abilities list and a by-SCC `ds-feature` reference reported the resolved file
 * as "not an ability entry" / "not renderable". Exported (like STATBLOCK_TYPE_RE) so the
 * `ds-feature` element's bare-slug scope and `ds-hero`'s abilities scope read the SAME
 * regex instead of keeping their own copies, which is exactly how they drifted.
 *
 * SC-149 added a third consumer: the insert commands' `TYPED_FAMILIES` below routes on this
 * very constant, so widening the family widens what "Insert compendium reference" wraps in
 * a typed `ds-feature` fence (and what may be snapshotted) in the same edit. The 716
 * ability/trait files are ds-feature CONTENT, so they belong on the typed public path, not
 * behind the `ds-scc` catch-all.
 */
export const FEATURE_TYPE_RE = /^(feature|ability|trait)($|\.)/;

/**
 * The `ds-featureblock` family's `type` scope — SC-141 fix round (M2).
 *
 * Same shape of bug as FEATURE_TYPE_RE above, one family over: all 35 `dynamic-terrain`
 * files in the real corpus (`dynamic-terrain.{mechanisms,fieldworks,siege-engines,
 * power-fixtures,environmental-hazards,supernatural-objects}`) carry a real ```ds-fb block
 * and were claimed by no adapter at all, so `getEntity().model()` returned `undefined` and
 * a by-SCC reference reported them as "found but not renderable — re-sync" against a
 * compendium that was perfectly fine. `typeToAlias` likewise wrapped all 35 in `ds-rule`.
 *
 * Note the frontmatter `type:` here is the ROOT of the SCC type segment
 * (`dynamic-terrain.mechanisms` -> `type: dynamic-terrain`), where the feature family's is
 * the LEAF (`feature.ability.shadow.level-1` -> `type: ability`). steel-etl is not
 * self-consistent about which end it writes, which is exactly why these scopes must be
 * derived from the corpus census rather than from the code shape.
 *
 * Exported (like STATBLOCK_TYPE_RE / FEATURE_TYPE_RE) so the `ds-featureblock` element's
 * bare-slug scope reads it instead of keeping its own copy — and, since SC-149, so the
 * insert commands' `TYPED_FAMILIES` below routes the same 35 files to the typed `ds-fb`
 * fence rather than the `ds-scc` catch-all.
 */
export const FEATUREBLOCK_TYPE_RE = /(^|\.)featureblock$|^dynamic-terrain($|\.)/;

/**
 * SC-391 -- the nine PROSE compendium types: entries whose whole content is markdown
 * prose, with no `ds-*` fence and no SDK model (skills, gods, chapters, ...). 219 files in
 * the real md-dse corpus; before this they all hit the "has no renderer in this plugin"
 * card in `ds-scc`. They render through the internal prose family (`ds-prose`,
 * `src/elements/display/prose.ts`), which reuses the rule card's `GenericNote` path.
 *
 * DELIBERATELY AN EXPLICIT LIST, not a catch-all: a structured type whose family regex is
 * too narrow (the SC-141 failure shape) must keep the loud "has no renderer" card instead
 * of quietly degrading to prose. A future prose type is a one-line addition here plus an
 * eyebrow/crest row in `prose.ts` (a unit test pins that the two stay in step).
 *
 * `monster` is the group-lore file's frontmatter `type:` (the ROOT of its
 * `monster.group` SCC segment -- the same root-vs-leaf inconsistency FEATUREBLOCK_TYPE_RE
 * documents). It is matched EXACTLY: statblocks are `type: statblock` and
 * STATBLOCK_TYPE_RE does not match a bare `monster`, so only the 51 lore files land here.
 */
export const PROSE_TYPES = [
	'skill',
	'skill-group',
	'monster',
	'saint',
	'god',
	'chapter',
	'project',
	'movement',
	'negotiation',
] as const;

export type ProseType = (typeof PROSE_TYPES)[number];

export const PROSE_TYPE_RE = new RegExp(`^(${PROSE_TYPES.join('|')})$`);

export interface TypeAdapter {
	/** SCC-type test: does this adapter own a given frontmatter `type` value? */
	matches(type: string): boolean;
	/**
	 * D6 Task 10 (spec §4.3) -- the canonical `ds-<alias>` code-block language for this
	 * type family (e.g. "ds-kit", "ds-statblock"), matching the display element's own
	 * `aliases[0]`-equivalent canonical form (see src/elements/display/index.ts and the
	 * statblock/feature/featureblock definitions). `referenceAliasForType`/
	 * `snapshotAliasForType` below are the readers -- single source of truth for "what
	 * fence do I wrap a reference/full-block insert in for this SCC type," alongside
	 * `fromFile`/`fromData` already owning "how do I parse it." Since SC-149 the ten
	 * display-family aliases here are INTERNAL names (no registered code-block language
	 * answers to them); they still identify the family for `ds-scc`'s renderer lookup
	 * (`src/elements/scc/definition.ts`).
	 */
	alias: string;
	/** Turn a resolved compendium file into the element's model, or null when unavailable. */
	fromFile(app: App, file: TFile): Promise<ElementModel>;
	/**
	 * D6 Task 6 (spec §2) -- turn ALREADY-PARSED data (inline block YAML, or a file's
	 * frontmatter) into the element's model synchronously. `displayFamily` is the only
	 * caller (its inline-body parse path) and only ever looks up frontmatter-family
	 * types, so this is safe to leave undefined for the ds-block family (statblock/
	 * feature/featureblock), whose readers consume raw block TEXT, not a pre-parsed
	 * object, and have no equivalent "already-parsed data" entry point.
	 */
	fromData?: (data: unknown) => ElementModel;
}

/** ds-block family: SDK reader over the first ds-* block TEXT (statblock/feature/featureblock). */
function dsBlockAdapter(re: RegExp, readYaml: (text: string) => unknown, alias: string): TypeAdapter {
	return {
		matches: (type) => re.test(type),
		alias,
		fromFile: async (app, file) => {
			const text = await extractFirstDsBlockText(app, file);
			return text === null ? null : readYaml(text);
		},
	};
}

/** frontmatter family: SDK modelDTOAdapter over the file's frontmatter (fromFile) OR any
 *  already-parsed data (fromData, D6 Task 6 -- e.g. an inline block body). Single
 *  underlying `adapter` call either way -- one place (this map) that knows "this SCC
 *  `type` maps to this SDK reader," per task-2-review.md's binding single-source-of-truth
 *  constraint. */
function frontmatterAdapter(re: RegExp, adapter: (fm: unknown) => unknown, alias: string): TypeAdapter {
	return {
		matches: (type) => re.test(type),
		alias,
		fromFile: async (app, file) => adapter(frontmatterOf(app, file)),
		fromData: (data) => adapter(data),
	};
}

/**
 * SC-272 fix round 2 (review findings LOW-1/LOW-2) -- a `scc:` segment may only stand in
 * for the frontmatter `type:` when it actually belongs to the RULE family: `rule`, followed
 * by one or more non-empty, non-dot pieces (`rule.combat`, `rule.combat.hidden-cover`, …).
 * Without this, `sccTypeSegment` below would happily hand back a FOREIGN family's segment
 * (a hand-authored/miscopied `type: rule` note carrying `scc: …/kit/x` or
 * `…/feature.trait.fury.level-1/x` produced eyebrows "Kit"/"Level 1" -- LOW-1) or a
 * malformed trailing-dot segment (`scc: …/rule./x` -> `type = "rule."` ->
 * `split('.').pop()` = `""` -> an EMPTY eyebrow instead of falling back to "Rule" -- LOW-2).
 * This scope is deliberately hardcoded to "rule" (not derived from `genericNoteAdapter`'s
 * own `re` parameter below). SC-391 added a second model-less family (the nine prose types,
 * `PROSE_TYPES`); it needs no such scoping because its frontmatter `type:` values are bare and
 * are used as-is -- `sccTypeSegment` returns undefined for a prose entry's segment
 * (`skill.group`, `monster.group`, ...), so `genericNoteAdapter` falls through to `type:`.
 */
const RULE_SCC_SEGMENT_RE = /^rule(\.[^.]+)+$/;

/**
 * SC-272 -- the real corpus's `rule.*` files all carry a bare `type: rule` in frontmatter
 * (steel-etl never writes anything more specific there), so the only place a rule's actual
 * GROUP (e.g. "combat", "dice") lives is the middle segment of the file's OWN `scc:` code
 * (`<source>/<type>/<item>`, e.g. `mcdm.heroes.v1/rule.combat/gouge` -> `rule.combat`) --
 * the site derives its rule-tile label from the matching directory (steel-etl
 * cards.go/build.go's `dirToTitle(groupDir)`), and this is the by-SCC-file equivalent of
 * that directory name. Returns the segment verbatim (e.g. `"rule.combat"`), or undefined
 * when `scc:` is missing/not a string, carries no second `/`-segment (a malformed code), or
 * that segment doesn't match `RULE_SCC_SEGMENT_RE` above (LOW-1/LOW-2) -- all three leave
 * the caller to fall back to the bare frontmatter `type:`, same as before this ticket.
 */
function sccTypeSegment(fm: Record<string, unknown>): string | undefined {
	if (typeof fm.scc !== "string") return undefined;
	const segment = fm.scc.split("/")[1];
	return segment && RULE_SCC_SEGMENT_RE.test(segment) ? segment : undefined;
}

/**
 * D6 Task 8 (spec §3) -- the model-less family (`rule.*`, …): no SDK model exists, so
 * `fromFile` builds a `GenericNote` straight from the resolved file's frontmatter (name)
 * + body (frontmatter-stripped markdown) instead of dispatching to an SDK reader. No
 * `fromData` -- `genericCard()`'s inline path builds its own `GenericNote` directly (the
 * raw block body itself IS the card body, OD-D6-7), so this adapter is by-SCC only,
 * exactly like the ds-block family above being fromFile-only for the opposite reason.
 *
 * SC-272 -- `type` prefers the `scc:` code's own type segment (`sccTypeSegment` above) over
 * the bare frontmatter `type:` field, but ONLY when that frontmatter value is itself still
 * bare (no `.` -- e.g. `rule`): a frontmatter `type:` that is ALREADY namespaced (e.g. a
 * hand-authored `rule.combat`, not something steel-etl emits today) is left exactly alone,
 * matching this adapter's pre-SC-272 behavior for that case. A missing/malformed `scc:`, a
 * segment that doesn't belong to the rule family, or one whose type segment is itself bare
 * (`rule`) (`sccTypeSegment`'s `RULE_SCC_SEGMENT_RE` gate, fix round 2 -- LOW-1/LOW-2) falls
 * through to the unchanged frontmatter value -- same "Rule" eyebrow the duplicate-title
 * guard already covers (displayFamily.ts).
 */
function genericNoteAdapter(re: RegExp, alias: string): TypeAdapter {
	return {
		matches: (type) => re.test(type),
		alias,
		fromFile: async (app, file) => {
			const fm = frontmatterOf(app, file);
			const name =
				typeof fm.item_name === "string" ? fm.item_name
				: typeof fm.name === "string" ? fm.name
				: file.basename;
			const fmType = typeof fm.type === "string" ? fm.type : "";
			const noteType = fmType.includes(".") ? fmType : (sccTypeSegment(fm) ?? fmType);
			const content = await app.vault.read(file);
			const body = content.replace(FRONTMATTER_RE, "");
			const note: GenericNote = { name, type: noteType, body };
			return note;
		},
	};
}

/**
 * SINGLE SOURCE OF TRUTH -- the display family (Task 6) and CompendiumIndex share this.
 * Order matters: statblock/featureblock must precede the bare `feature` entry so
 * e.g. `monster.goblin.statblock` (or bare `statblock`) doesn't fall through to it.
 */
export const TYPE_ADAPTERS: TypeAdapter[] = [
	dsBlockAdapter(STATBLOCK_TYPE_RE, (t) => StatblockConfig.readYaml(t), 'ds-statblock'),
	dsBlockAdapter(FEATUREBLOCK_TYPE_RE, (t) => FeatureblockConfig.readYaml(t), 'ds-featureblock'),
	dsBlockAdapter(FEATURE_TYPE_RE, (t) => FeatureConfig.readYaml(t), 'ds-feature'),
	frontmatterAdapter(/^kit$/, Kit.modelDTOAdapter, 'ds-kit'),
	frontmatterAdapter(/^ancestry$/, Ancestry.modelDTOAdapter, 'ds-ancestry'),
	frontmatterAdapter(/^culture$/, Culture.modelDTOAdapter, 'ds-culture'),
	frontmatterAdapter(/^career$/, Career.modelDTOAdapter, 'ds-career'),
	frontmatterAdapter(/^class$/, Class.modelDTOAdapter, 'ds-class'),
	frontmatterAdapter(/^title$/, Title.modelDTOAdapter, 'ds-title'),
	frontmatterAdapter(/^perk$/, Perk.modelDTOAdapter, 'ds-perk'),
	frontmatterAdapter(/^treasure$/, Treasure.modelDTOAdapter, 'ds-treasure'),
	frontmatterAdapter(/^complication$/, Complication.modelDTOAdapter, 'ds-complication'),
	frontmatterAdapter(/^condition$/, Condition.modelDTOAdapter, 'ds-condition'),
	// D6 Task 8 (spec §3): model-less family -- `rule` (bare, in the real corpus) plus any
	// future `rule.<sub>` namespacing. Placed last: nothing above it is ever named "rule".
	genericNoteAdapter(/^rule($|\.)/, 'ds-rule'),
	// SC-391: the nine prose types -> the internal prose family (same GenericNote model as
	// `rule`, different card composition; see PROSE_TYPES above). Also placed last.
	genericNoteAdapter(PROSE_TYPE_RE, 'ds-prose'),
];

export function adapterForType(type: string): TypeAdapter | undefined {
	return TYPE_ADAPTERS.find((a) => a.matches(type));
}

/**
 * The three PUBLIC typed families, whose inline YAML is a documented, stable authoring
 * surface, mapped to the fence an insert writes for them. SC-149 makes this the dividing
 * line for BOTH insert commands: these three keep their typed reference block AND their
 * snapshot; everything else references through `ds-scc` and has no snapshot at all.
 *
 * Keyed on the SAME exported family regexes `TYPE_ADAPTERS` dispatches on, deliberately
 * NOT on a literal list of `type` strings or adapter aliases: when a family's scope
 * widens (SC-141 widens `FEATURE_TYPE_RE` to claim the `ability` and `trait` types the
 * corpus really uses), the routing widens with it automatically and the two branches
 * cannot drift. The whole feature family — feature/ability/trait — therefore rides the
 * typed `ds-feature` path for both commands: Scott's snapshot ruling keeps snapshots for
 * the stable typed formats, and ability/trait YAML IS the documented `ds-feature` format.
 *
 * Ordered like TYPE_ADAPTERS (featureblock before feature) so the same type can never
 * resolve to one family for rendering and another for insertion.
 *
 * The statblock fence is the element's CANONICAL alias `ds-sb`, not TYPE_ADAPTERS'
 * long-form identifier `ds-statblock` (both resolve; fix round N-2).
 */
const TYPED_FAMILIES: { re: RegExp; fence: string }[] = [
	{ re: STATBLOCK_TYPE_RE, fence: 'ds-sb' },
	{ re: FEATUREBLOCK_TYPE_RE, fence: 'ds-featureblock' },
	{ re: FEATURE_TYPE_RE, fence: 'ds-feature' },
];

/** The typed fence for a `type` in one of the three public families, else undefined. */
function typedFenceFor(type: string): string | undefined {
	return TYPED_FAMILIES.find((family) => family.re.test(type))?.fence;
}

/** SC-149's catch-all reference fence (src/elements/scc/definition.ts's alias, duplicated
 *  as a literal here rather than imported: `src/services/` must not depend on
 *  `src/elements/`, and this string is pinned by test). */
const SCC_ALIAS = 'ds-scc';

/**
 * D6 Task 10 (spec §4.3), rewritten by SC-149 -- "which fence do I wrap a REFERENCE to
 * this SCC `type` in", over the SAME TYPE_ADAPTERS ordering/regexes `adapterForType`
 * uses (no forked type->element mapping). The three ds-block families keep their own
 * public typed fence; every other type -- including one no adapter claims -- references
 * through `ds-scc`, which resolves by code and picks the renderer itself.
 */
export function referenceAliasForType(type: string): string {
	return typedFenceFor(type) ?? SCC_ALIAS;
}

/**
 * SC-149 -- "may this SCC `type` be inserted as an inline SNAPSHOT (a full block of
 * serialized YAML that stops tracking the compendium)?" and, if so, in which fence.
 * `null` for everything outside the ds-block trio: Scott's ruling is firm that a
 * snapshot of a display-family entry -- a dump of an internal, unstable YAML shape that
 * silently goes stale -- is the exact vector this pass exists to remove. Snapshots of
 * the three documented formats stay: they are the homebrew editing base.
 */
export function snapshotAliasForType(type: string): string | null {
	return typedFenceFor(type) ?? null;
}
