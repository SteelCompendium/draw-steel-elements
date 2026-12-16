// D6 Task 10 (spec §4.1, §4.3) — the two compendium insert commands plus the standalone
// action functions the actions table describes. `insert-compendium-reference` opens the
// search modal with "reference block" as the default action (OD-D6-6);
// `insert-compendium-block` opens the same modal with "full block (snapshot)" as the
// default. Both are editor commands (editorCallback) — insert-at-cursor only, matching
// D9's insert-command convention (src/authoring/insert.ts), never a range-replace over
// existing content.
import { Notice, stringifyYaml } from 'obsidian';
import type { Editor, Plugin } from 'obsidian';
import type { CompendiumEntity, CompendiumEntry, CompendiumIndex } from '@/services/CompendiumIndex';
import type { CompendiumSyncService } from '@/data/CompendiumSyncService';
import { referenceAliasForType, snapshotAliasForType } from '@/services/typeAdapters';
import { insertBlock, refuseInsert } from './blockInsert';
import { wrapFence } from './scaffold';
import { CompendiumSearchModal } from './CompendiumSearchModal';
import { INSERT_COMPENDIUM_REFERENCE } from './commandNames';

/** Reference block (OD-D6-6 default): a fenced block whose body is just the bare SCC code
 *  — live-updates with the compendium, smallest possible note. Since SC-149 the fence is
 *  `ds-scc` for everything except the three public typed families
 *  (statblock/feature/featureblock), which keep `ds-statblock`/`ds-feature`/
 *  `ds-featureblock` — see `referenceAliasForType`.
 *
 *  **Adjudication (D6 Task 10):** The spec's own example (§4.3) shows the inserted body as
 *  a bare item slug (smallest note). We instead insert the full `entry.scc` triple
 *  (`source/type/item`), a deliberate deviation justified by the workspace's "codes are
 *  forever" principle: machine-inserted references prefer the unambiguous permanent code
 *  over slug brevity, since a slug can become ambiguous as the corpus grows. Both fences
 *  handle that: `detectWholeBlockRef` rule 2 (§1.3) detects the `/` for the typed elements,
 *  and a full code is the ONLY form `ds-scc` accepts at all. */
export function insertReferenceBlock(editor: Editor, entry: CompendiumEntry): boolean {
	const alias = referenceAliasForType(entry.type);
	return insertBlock(editor, { text: wrapFence(alias, entry.scc), endLine: true });
}

/** Inline link: prose-friendly, renders via `rewriteSccAnchors` (F2 §4.3) and the D6 §5
 *  hover-preview once that lands. */
export function insertInlineLink(editor: Editor, entry: CompendiumEntry): void {
	editor.replaceSelection(`[${entry.name}](scc.v1:${entry.scc})`);
}

/**
 * `entity.model()` is deliberately opaque (`ElementModel = unknown`, typeAdapters.ts):
 * the frontmatter family (Kit/Ancestry/…/Condition) returns the SDK model itself, which
 * has `.toDTO()` directly (`SteelCompendiumModel`); the ds-block family (statblock/
 * feature/featureblock) instead returns a thin `*Config` wrapper (`StatblockConfig`/
 * `FeatureConfig`/`FeatureblockConfig`) around that same kind of SDK model, one property
 * level down. `undefined` covers the model-less family (`rule.*`'s `GenericNote` — no
 * SDK DTO exists at all, matching genericCard's own "the raw body IS the card content"
 * design, spec §3 / OD-D6-7) — the caller falls back to the resolved file's raw body.
 * (Since SC-149 only the three ds-block families can be snapshotted at all, so that
 * fallback is now a defensive path rather than the `rule.*` route it was written for.)
 */
function extractDTO(model: unknown): unknown {
	if (model == null || typeof model !== 'object') return undefined;
	const asToDTO = (model as { toDTO?: () => unknown }).toDTO;
	if (typeof asToDTO === 'function') return asToDTO.call(model);
	for (const key of ['statblock', 'feature', 'featureblock'] as const) {
		const wrapped = (model as Record<string, unknown>)[key];
		if (wrapped != null && typeof wrapped === 'object') {
			const wrappedToDTO = (wrapped as { toDTO?: () => unknown }).toDTO;
			if (typeof wrappedToDTO === 'function') return wrappedToDTO.call(wrapped);
		}
	}
	return undefined;
}

/**
 * SC-232 round 10 fix (r9 review MEDIUM-1): the same one-property-level-down unwrap
 * `extractDTO` does (the ds-block family's `entity.model()` returns a thin `*Config`
 * wrapper, not the SDK model itself) — needed here so `trimSnapshotDTO` can read a
 * featureblock's undeclared `kind` field off the REAL model, not the wrapper.
 */
function unwrapModel(model: unknown): unknown {
	if (model == null || typeof model !== 'object') return undefined;
	if (typeof (model as { toDTO?: () => unknown }).toDTO === 'function') return model;
	for (const key of ['statblock', 'feature', 'featureblock'] as const) {
		const wrapped = (model as Record<string, unknown>)[key];
		if (wrapped != null && typeof wrapped === 'object') return wrapped;
	}
	return undefined;
}

/**
 * SC-165 — the DTO keys a SNAPSHOT must not paste into a user's note.
 *
 * `metadata` is the SDK DTOs' transport/provenance slot (steel-etl fills it: `scc`,
 * `source`, and for a feature a mirror of the whole entry). Nothing on the render path
 * reads the BULK of it — the three views build their DOM from the model's own top-level
 * fields, and `Feature`/`Statblock`/`Featureblock` only ever carry `metadata` back out
 * again through `toDTO()`. In a snapshot that makes most of it actively harmful rather
 * than merely bulky: a synced feature file repeats name/effects/flavor/target/action type
 * under `metadata:`, so the pasted block arrived at roughly double length carrying a
 * second, DEAD copy of every value — edit `metadata.name` and the card does not change,
 * because the view reads the TOP-LEVEL `name`. A silent-edit trap in the one feature whose
 * whole purpose is "take it and edit it" (spec §4.3, "the homebrew starting point").
 *
 * **SC-232 correction: metadata is a narrowed keep, not a clean drop, for ALL THREE
 * snapshottable families (round 8a/8b features; round 10 fix statblock/featureblock).**
 * `renderFeature.ts`'s `leftDeckOf`/`kindNounOf` (round 8a) read
 * `metadata.{ancestry,class,kit,subclass,feature_source,type}` for the cardHead left-deck
 * provenance line and the "Feature" kind-noun — the exact fields Scott's own report named
 * (a synced trait's card is missing the "Human" line). Round 8b's `levelOf`/
 * `rightPrimaryOf` add three more: `level` (+ `scc`, only as its `level-N` fallback) for
 * the "Level N" right-eyebrow chip, and `subtype` for the "Signature" right-primary
 * fallback. `statblock/view.ts`'s `statblockKindNoun` (round 8b W4) reads `metadata.scc`
 * for the Monster/Companion/Retainer/Summon left-eyebrow — a claim this comment got wrong
 * from round 8b through round 9 ("statblock and featureblock snapshots are unaffected —
 * neither element ever reads `.metadata`"), caught by the r9 independent review (MEDIUM-1):
 * a pasted retainer or summon snapshot silently read "Monster". `featureblock/view.ts`'s
 * `kind` (round 8b W5) isn't even a `metadata` key — it's a separate undeclared top-level
 * field the SDK's `toDTO()` never serializes at all, so the featureblock branch below adds
 * it back from the ORIGINAL model rather than narrowing anything.
 *
 * None of these keys is inert any more: dropping `metadata` wholesale from a snapshot
 * would silently regress a pasted card back to a missing/wrong slot relative to the live
 * synced original it was copied from — the exact silent-gap failure mode this whole
 * function exists to prevent, just pointed the other way (an OMITTED field changing the
 * render, not an edited one failing to). `trimSnapshotDTO` below keeps a metadata
 * SUB-OBJECT holding only the render-relevant keys per family, dropping the rest (name,
 * effects, flavor, cost, … — still dead weight for feature; the whole object for
 * statblock/featureblock, since only `scc`/`kind` are render-relevant there).
 *
 * Deliberately a DENY list of one key (further narrowed by the exception above), not an
 * allow-list of live keys: the three `partialFromModel`s (StatblockDTO/FeatureDTO/
 * FeatureblockDTO) emit their model's own render fields plus exactly this one, so an
 * allow-list would silently DROP any field a future SDK adds, while this list silently
 * KEEPS it — the safe direction when the SDK moves under us. Everything surviving here
 * (outside the metadata sub-object) is a field the renderer reads EXCEPT two documented
 * format constants, both kept deliberately and both pinned by the SC-165 tests
 * (`compendiumSearchModal.test.ts` — the liveness sweep excuses exactly these two, so a
 * third one appearing is a test failure, not a silent addition):
 *
 * - **`type`** (all three families). The SDK stamps it from `modelType()` and the DTO
 *   constructor overwrites whatever a user types, so it can never change a render. It
 *   stays because every element's `example.yaml` opens with it and it is the documented
 *   block format's first line.
 * - **`feature_type`** (feature only, TOP LEVEL — distinct from the now-kept
 *   `metadata.type` above, which mirrors the frontmatter `type:` field, not this one). The
 *   SDK *does* read it when re-parsing — `Feature.fromDTO` branches on
 *   `ability`/`trait`/`subtrait` and only falls back to shape-recomputation when it is
 *   absent — but the CARD never asks the model for it: `renderFeature.actionTypeOf` calls
 *   `config.feature.isTrait()`, which recomputes from shape (no keywords/usage/distance/
 *   target), and `kindNounOf` reads `metadata.type`, never this top-level field. So it
 *   moves no pixel today. It stays because it is line 2 of the documented `ds-feature`
 *   format and `docs/Features.md` lists it as required.
 *
 * A documented key the current renderer happens to ignore is not the same thing as
 * transport — per the brief, when unsure, keep the field.
 *
 * SNAPSHOT OUTPUT ONLY. The synced compendium files keep their full DTO shape; the sync
 * format is not in question, only what gets pasted into a note as an editing base.
 */
const RENDER_INERT_SNAPSHOT_KEYS = ['metadata'] as const;

/** SC-232 W1/W8 (round 8a) + W2/W3 (round 8b): the `metadata` subkeys
 *  `renderFeature.ts`'s `leftDeckOf`/`kindNounOf`/`levelOf`/`rightPrimaryOf` actually
 *  read — see the exception paragraph above. `level` and `scc` feed `levelOf`'s
 *  "Level N" chip (`scc` only as the `level-N` fallback when `level` itself is
 *  absent); `subtype` feeds `rightPrimaryOf`'s "Signature" fallback. A feature
 *  snapshot keeps exactly these nine keys, dropping the rest of `metadata`. */
const FEATURE_METADATA_RENDER_KEYS = [
	'ancestry',
	'class',
	'kit',
	'subclass',
	'feature_source',
	'type',
	'level',
	'scc',
	'subtype',
] as const;

/**
 * SC-232 round 10 fix (r9 review MEDIUM-1): `statblock/view.ts`'s `statblockKindNoun`
 * (SC-232 round 8b W4) reads `metadata.scc` to pick "Monster"/"Companion"/"Retainer"/
 * "Summon" — a statblock snapshot that drops `metadata` wholesale silently pastes every
 * retainer or summon as "Monster". Keeps a metadata sub-object holding only `scc`.
 */
const STATBLOCK_METADATA_RENDER_KEYS = ['scc'] as const;

/**
 * Drops `RENDER_INERT_SNAPSHOT_KEYS` from a serialized-to-YAML-bound DTO. `model` is the
 * ORIGINAL resolved entity (not the DTO) — needed because a featureblock's `kind` field
 * (SC-232 round 8b W5) is undeclared on the SDK's `Featureblock` model and never survives
 * `toDTO()` at all (`FeatureblockDTO.partialFromModel` only emits its own declared field
 * list), so there is no DTO key to "keep" — it has to be read off the model and added
 * back. For a feature DTO (`dto.type === 'feature'`, `Feature.FEATURE_TYPE`), narrows
 * `metadata` to `FEATURE_METADATA_RENDER_KEYS`; for a statblock DTO, narrows `metadata` to
 * `STATBLOCK_METADATA_RENDER_KEYS` (round 10 fix MEDIUM-1); for a featureblock DTO, drops
 * `metadata` (nothing in it is render-relevant) and adds back a bare `kind` read off the
 * model (round 10 fix MEDIUM-1). An empty narrowed-metadata result (no render-relevant key
 * present) drops the key entirely, same as the deny-list path. TOP LEVEL ONLY, on purpose:
 * the corpus never nests `metadata:` inside a `features:` entry (checked across all of
 * data-unified's md-dse output — zero indented `metadata:` lines), so a deep walk would
 * buy nothing while gaining the ability to reach into nested YAML that a user's own
 * homebrew might legitimately own. Non-objects pass through untouched so the
 * `dto === undefined` raw-body fallback below still fires.
 */
function trimSnapshotDTO(dto: unknown, model: unknown): unknown {
	if (dto == null || typeof dto !== 'object' || Array.isArray(dto)) return dto;
	const trimmed = { ...(dto as Record<string, unknown>) };
	const metadata = trimmed.metadata;
	const hasMetadataObject = metadata != null && typeof metadata === 'object' && !Array.isArray(metadata);

	if (trimmed.type === 'feature' && hasMetadataObject) {
		return narrowMetadata(trimmed, metadata as Record<string, unknown>, FEATURE_METADATA_RENDER_KEYS);
	}
	if (trimmed.type === 'statblock') {
		// The DTO's own `metadata` is already the full mirror (unaffected by the
		// feature-only narrowing above); narrow it the same way regardless of whether
		// `hasMetadataObject` — a statblock DTO always carries `metadata` when the model
		// does (StatblockDTO.partialFromModel), so this mirrors the feature branch.
		if (hasMetadataObject) {
			return narrowMetadata(trimmed, metadata as Record<string, unknown>, STATBLOCK_METADATA_RENDER_KEYS);
		}
		delete trimmed.metadata;
		return trimmed;
	}
	if (trimmed.type === 'featureblock') {
		delete trimmed.metadata; // nothing in it is render-relevant for featureblock
		const realModel = unwrapModel(model);
		const rawKind = (realModel as { kind?: unknown } | undefined)?.kind;
		if (typeof rawKind === 'string' && rawKind.trim()) trimmed.kind = rawKind.trim();
		return trimmed;
	}
	for (const key of RENDER_INERT_SNAPSHOT_KEYS) delete trimmed[key];
	return trimmed;
}

/** Shared narrowing step for the feature/statblock branches above: keep only `keys` out
 *  of `metadata`, dropping the `metadata` key entirely when nothing survives. */
function narrowMetadata(
	trimmed: Record<string, unknown>,
	metadata: Record<string, unknown>,
	keys: readonly string[],
): Record<string, unknown> {
	const kept: Record<string, unknown> = {};
	for (const key of keys) {
		if (key in metadata) kept[key] = metadata[key];
	}
	if (Object.keys(kept).length > 0) {
		trimmed.metadata = kept;
	} else {
		delete trimmed.metadata;
	}
	return trimmed;
}

/**
 * Full block (snapshot): the resolved entity's typed model, serialized to YAML, inline
 * in a fenced `ds-<alias>` block — an editable copy that no longer live-updates, by
 * design (the bridge to D9's authoring flow, spec §4.3). Trimmed to the fields the
 * renderer actually reads — see `RENDER_INERT_SNAPSHOT_KEYS`.
 *
 * SC-149: ONLY the three public typed families (statblock/feature/featureblock) can be
 * snapshotted. For anything else `snapshotAliasForType` returns null and this is a
 * no-op-with-a-Notice: dumping a display-family entry's internal YAML into a user's note
 * pins an unstable shape that then silently goes stale — exactly what Scott's ruling
 * removes. The command's own modal already filters those entries out (see
 * `registerCompendiumInsertCommands`); this guard covers every other caller.
 * SC-601: `isOpen` is re-checked right before the write, after every await above (the model and body can be a real vault read);
 * a closed editor gets the Notice and nothing is written. `dispatchBlockChoice` checks early too, so the user sees at most one.
 * SC-687: `insertBlock` refuses a position inside an existing block or the properties (a Notice, nothing written).
 * Returns true when something was inserted.
 */
export async function insertFullBlock(
	editor: Editor,
	entity: CompendiumEntity,
	isOpen: () => boolean = () => true,
): Promise<boolean> {
	const alias = snapshotAliasForType(entity.type);
	if (alias === null) {
		new Notice(
			`No snapshot for "${entity.name}" (${entity.type || 'unknown type'}) — use "${INSERT_COMPENDIUM_REFERENCE}" instead.`,
		);
		return false;
	}
	const model = await entity.model();
	const dto = trimSnapshotDTO(extractDTO(model), model);
	const body = dto === undefined ? (await entity.body()).trim() : stringifyYaml(dto).trimEnd();
	if (!refuseClosedEditor(isOpen)) return false;
	return insertBlock(editor, { text: wrapFence(alias, body), endLine: true });
}

/** Copy code: the bare `scc:<code>` form, for pasting elsewhere by hand. Best-effort —
 *  `navigator.clipboard` isn't guaranteed present in every Obsidian host (older mobile
 *  webviews); with no clipboard it skips the write rather than throwing. Every call shows
 *  one Notice naming the code, so the action is never a silent no-op: "Copied scc:…", or
 *  (#260, SC-677) "Could not copy scc:… to the clipboard." when the clipboard refuses the
 *  write ("Document is not focused"). The refusal is caught, so the promise never rejects
 *  (the caller fires and forgets it). */
export async function copyCode(entry: CompendiumEntry): Promise<void> {
	const text = `scc:${entry.scc}`;
	const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
	if (clipboard?.writeText) {
		try {
			await clipboard.writeText(text);
		} catch {
			new Notice(`Could not copy ${text} to the clipboard.`);
			return;
		}
	}
	new Notice(`Copied ${text}`);
}

/** The subset of the plugin `registerCompendiumInsertCommands` needs: real `addCommand`
 *  (from `Plugin`) plus the existing `syncCompendium()` entry point (main.ts, F2 Task 10)
 *  the empty-index CTA reuses — see `CompendiumSearchModal`'s `onSyncRequested`. */
export interface CompendiumInsertHost extends Plugin {
	syncCompendium(): Promise<void>;
}

/**
 * The `insert-compendium-reference` command's `onChoose` body, factored out so its
 * modifier-key dispatch (spec §4.3's actions table, minus the full-block row — that one
 * has its own command) is directly unit-testable without reaching into an opened modal's
 * private state: default click/Enter -> reference block; Shift -> inline link; Ctrl/Cmd
 * -> copy code (fire-and-forget, doesn't touch the editor).
 */
export function dispatchReferenceChoice(
	editor: Editor,
	entry: CompendiumEntry,
	evt: Partial<MouseEvent & KeyboardEvent>,
	isOpen: () => boolean = () => true,
): void {
	if (!evt.shiftKey && (evt.ctrlKey || evt.metaKey)) {
		void copyCode(entry); // never touches the editor, so it needs no live editor
		return;
	}
	if (!refuseClosedEditor(isOpen)) return;
	if (evt.shiftKey) insertInlineLink(editor, entry);
	else insertReferenceBlock(editor, entry);
}

/** SC-601 — what the user is told when the editor the search was opened for went away while the search was open. */
export const CLOSED_EDITOR_NOTICE = 'The note you were editing was closed, so nothing was inserted.';

/**
 * SC-601 — the choose-time backstop. The commands capture their `Editor` when they run; if its note was closed while the search
 * was open (a hover preview Obsidian hid, a pane closed), `replaceSelection` on that editor writes into a detached buffer without
 * throwing, so the pick vanished with no sign. Returns true when the write may go ahead; otherwise shows a Notice and returns
 * false. It never re-targets `app.workspace.activeEditor`: Obsidian's own Insert template does, and lands the text in the HOST note.
 */
function refuseClosedEditor(isOpen: () => boolean): boolean {
	if (isOpen()) return true;
	new Notice(CLOSED_EDITOR_NOTICE);
	return false;
}

/** SC-601 — what a command knows about the editor it was run for: the element it lives in (the search guards a hover preview with
 *  it) and whether it is still on screen. */
export interface EditorTarget {
	anchor: HTMLElement | null;
	isOpen: () => boolean;
}

const isElement = (v: unknown): v is HTMLElement =>
	typeof v === 'object' && v !== null && typeof (v as { closest?: unknown }).closest === 'function';

/**
 * SC-601 — resolves the `EditorTarget` of an `editorCallback`'s arguments. Public API where there is any: `ctx.containerEl` is typed
 * on `MarkdownView` (every pane) but only exists at runtime on the other `MarkdownFileInfo`, the page-preview embed a hover preview's
 * editor belongs to (measured in Obsidian 1.15.1: it sits inside `.hover-popover`); nothing typed gives an `Editor` its DOM, so
 * `editor.cm.dom` (the CodeMirror 6 view, undeclared) is the fallback anchor and the connection test. Each element that is found
 * must be connected; with neither (a test double) the editor counts as open.
 */
export function editorTarget(editor: Editor, ctx?: unknown): EditorTarget {
	const containerEl = (ctx as { containerEl?: unknown } | null | undefined)?.containerEl;
	const cmDom = (editor as unknown as { cm?: { dom?: unknown } }).cm?.dom;
	const els = [containerEl, cmDom].filter(isElement);
	return { anchor: els[0] ?? null, isOpen: () => els.every((el) => el.isConnected) };
}

/** The `insert-compendium-block` command's `onChoose` body: resolves the chosen entry to
 *  a full `CompendiumEntity` (needed for `.model()`/`.body()`) and inserts the snapshot.
 *  A miss (resolution raced a vault change between search and choice) is a silent no-op —
 *  nothing sane to insert for a code that no longer resolves. A non-snapshottable type
 *  (SC-149) is refused by `insertFullBlock` itself, with a Notice. */
export async function dispatchBlockChoice(
	editor: Editor,
	index: CompendiumIndex,
	entry: CompendiumEntry,
	isOpen: () => boolean = () => true,
): Promise<void> {
	if (!refuseClosedEditor(isOpen)) return;
	const entity = await index.getEntity(entry.scc);
	if (entity) await insertFullBlock(editor, entity, isOpen);
}

/**
 * Registers `insert-compendium-reference` (default action: reference block) and
 * `insert-compendium-block` (default action: full-block snapshot) — spec §4.1's two
 * command surfaces. Both open the same `CompendiumSearchModal`; only the modal's
 * `onChoose` callback differs. Modifier-key secondary actions (spec §4.3's inline-link /
 * copy-code rows) are wired on the reference command only, cheaply, via the
 * choice event's modifier keys — Shift for inline link, Ctrl/Cmd for copy-code — rather
 * than a second action-chooser UI (deferred; the two commands + these two modifiers cover
 * the table without new UI surface).
 *
 * `syncService` isn't called directly here — the empty-index CTA goes through
 * `plugin.syncCompendium()` (F2 Task 10), which already owns this exact `syncService`
 * instance and layers on the OD-6 legacy-folder offer. It's accepted as a parameter to
 * match the spec's interface list (task-10-brief.md) so a future direct-service caller
 * doesn't need a signature change.
 */
export function registerCompendiumInsertCommands(
	plugin: CompendiumInsertHost,
	index: CompendiumIndex,
	_syncService: CompendiumSyncService,
): void {
	const onSyncRequested = () => plugin.syncCompendium();

	plugin.addCommand({
		id: 'insert-compendium-reference',
		name: INSERT_COMPENDIUM_REFERENCE,
		editorCallback: (editor: Editor, ctx: unknown) => {
			// SC-687: a cursor inside an existing block or the properties is refused now, not after the user has searched and picked.
			if (refuseInsert(editor)) return;
			const target = editorTarget(editor, ctx);
			new CompendiumSearchModal(
				plugin.app,
				index,
				(entry, evt) => dispatchReferenceChoice(editor, entry, evt, target.isOpen),
				{ onSyncRequested, anchor: target.anchor },
			).open();
		},
	});

	plugin.addCommand({
		id: 'insert-compendium-block',
		name: 'Insert Draw Steel: compendium block (snapshot)',
		editorCallback: (editor: Editor, ctx: unknown) => {
			if (refuseInsert(editor)) return; // SC-687, as above
			const target = editorTarget(editor, ctx);
			new CompendiumSearchModal(
				plugin.app,
				index,
				(entry) => void dispatchBlockChoice(editor, index, entry, target.isOpen),
				{
					onSyncRequested,
					anchor: target.anchor,
					placeholder: 'Search statblocks, features and featureblocks… (inserts a full snapshot)',
					// SC-149: only the three snapshottable families are offered at all —
					// a user should never pick a kit here and get a Notice instead of a block.
					filter: (entry) => snapshotAliasForType(entry.type) !== null,
				},
			).open();
		},
	});
}
