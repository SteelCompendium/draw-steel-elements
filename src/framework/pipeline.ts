// F1 §2.4 (render pipeline & lifecycle) / §3.8 (renderErrorCard) — the integration
// keystone: ties parse -> validate -> resolve refs -> create view -> mount together
// behind ONE error boundary. This is the "declare, don't wire" payoff (F1 §2.1) — an
// element author supplies an ElementDefinition (Task 8); everything else (RenderContext
// construction, validation, ref resolution, the click shield, theme/pref stamping,
// lifecycle wiring, error rendering) is this file's job. Task 10 wires ElementPipeline
// instances into Obsidian via ElementRegistry + registerMarkdownCodeBlockProcessor.
import { Component } from 'obsidian';
import type { App, Plugin } from 'obsidian';
import type { DSESettings } from '@model/Settings';
import type { ElementDefinition } from './registry';
import { createRenderContext } from './context';
import { ElementStageError, renderErrorCard } from './errorCard';
import type { ErrorStage } from './errorCard';
import { readBlockBody } from './blockBody';
import { registerAfterRender } from './view';
import type { BlockHost } from './host/BlockHost';
import { ReadingModeBlockHost } from './host/ReadingModeBlockHost';
import { SidebarBlockHost } from './host/SidebarBlockHost';
import type { ThemeService } from './seams/theme';
import type { PreferenceStore } from './seams/prefs';
import type { ReferenceService } from './seams/refs';
import type { RollService } from './roll/service';
import type { ValidationService } from './validation';
import type { SessionStore } from './session';
import type { SccAnchorResolver } from '@/refs/rewriteSccAnchors';
import type { CompendiumIndex } from '@/services/CompendiumIndex';
import type { DsePrefs } from './seams/prefs';
import { extractPrefOverrides, applyPrefOverrides, emptyPrefPassthrough, replacePrefOverrides } from './prefOverrides';
import type { PrefPassthrough } from './prefOverrides';
import { watchPrintMedia } from './printMedia';
import {
	claimsLegacyCollapseKeys,
	extractCollapseKeys,
	resolveCollapseState,
	withPeeledKeys,
	withReservedKeys,
} from './chrome/collapsedKey';
import type { CollapseKeys } from './chrome/collapsedKey';
import { CHROME_COLLAPSE_SLOT, ensureCollapseInvariant, mountChrome } from './chrome/mountChrome';
import { watchPrefs } from './livePrefs';
import { armChromeFocus, claimChromeFocus, formOpenerOf, holdChromeFocus, isKeyboardClick, settleChromeFocus } from './chrome/focusHandoff';
import { settleChromeHold } from './host/adoptView';
import { takeChromeHold } from './host/livePreviewChromeHold';
import { takeCarriedState } from './host/livePreviewStateCarry';
import type { ChromeHandle, ChromeMenuItem } from './chrome/types';
import { iconButton } from './kit/iconButton';
import { openFormEditor } from '@/authoring/FormModal';
import { ANCHOR_KEY } from './sidebar/anchor';
import { requestPinToSidebar } from './sidebar/registration';
import { isExperimental } from './experimental';

// Moved to ./errorCard (SC-510); re-exported so every existing import of these names is unchanged.
export { ElementStageError, renderErrorCard };
export type { ErrorStage };

/**
 * D9 (Plan 15 Task 5): defensive read of the authoringControls pref. Production always
 * registers the full DSE_PREF_DESCRIPTORS catalog at plugin onload (main.ts), but several
 * existing test harnesses build a bare PreferenceStore (createPreferenceStore + only the
 * BUILTIN theme descriptor) to exercise a single element's pipeline in isolation — those
 * never describe() this pref. PreferenceStore.get() throws for an undescribed key (§3.6
 * contract), so a strict prefs.get() here would break every such harness on every render.
 * Treat "not registered" the same as "off" — matches the pref's own default and keeps the
 * pipeline robust against any caller that hasn't wired the full catalog.
 *
 * Minor fix (review round 1): a surgical `descriptors().some(...)` presence check —
 * `PreferenceStore.descriptors()` never throws (BUILTIN_DESCRIPTORS is always seeded in
 * the constructor), so there is no need to blanket try/catch prefs.get() and risk masking
 * an unrelated bug behind "pencil hidden".
 */
function isAuthoringControlsOn(prefs: PreferenceStore): boolean {
	if (!prefs.descriptors().some((d) => d.key === 'authoringControls')) return false;
	return prefs.get('authoringControls') === true;
}

/**
 * SC-169 round 2 — the same defensive read `isAuthoringControlsOn` needs, for the two
 * collapse preferences. Several test harnesses build a bare PreferenceStore that describes
 * only the BUILTIN theme descriptor, and `PreferenceStore.get()` throws for an undescribed
 * key (§3.6), so a strict read here would break every such harness on every render. "Not
 * registered" resolves to the catalog's own default for that key.
 */
function readCollapsePref(
	prefs: PreferenceStore,
	key: 'collapsibleDefault' | 'collapseDefault',
	fallback: boolean,
): boolean {
	if (!prefs.descriptors().some((d) => d.key === key)) return fallback;
	return prefs.get(key) === true;
}

/**
 * SC-644 ruling O2 — THE switch for "Start collapsed" (`collapseDefault`). Scott ruled on 2026-11-22
 * ("Go with recommendation"), so `false` is the decided behaviour.
 *
 * `false` (decided): flipping "Start collapsed" does NOT collapse or expand a block
 * already on screen; it applies to blocks drawn afterwards (opening a note, re-rendering). Chrome rebuilds
 * carry the block's live collapsed state across (see `mountPipelineChrome`), so nothing else moves it.
 *
 * `true` (the alternative, NOT chosen): the flip also reaches open blocks the reader has not toggled themselves. The
 * whole change is this constant plus `carriedCollapsedFor` below: `collapseDefault` joins the watched keys,
 * and a rebuild it caused re-resolves the state from the preferences instead of carrying it (a reader's own
 * toggle, held by the SessionStore, still wins inside `mountChrome`).
 * The `true` path is UNTESTED: nothing in jsdom or e2e exercises it. Whoever flips this constant must first
 * add its jsdom and e2e tests.
 */
const START_COLLAPSED_REACHES_OPEN_BLOCKS: boolean = false;

/**
 * SC-644 — the preferences that shape PIPELINE-owned chrome (the Collapse control and the Edit pencil) and
 * so must reach a block that is already on screen: a flip rebuilds that block's chrome in place (the body is
 * not re-rendered). `collapsibleDefault` adds / removes the Collapse control; `authoringControls` adds /
 * removes the Edit pencil. Anything the pipeline learns to apply live is declared here (and in
 * `livePrefs.ts`), not wired ad hoc.
 */
const CHROME_LIVE_PREFS: readonly (keyof DsePrefs)[] = [
	'collapsibleDefault',
	'authoringControls',
	...(START_COLLAPSED_REACHES_OPEN_BLOCKS ? (['collapseDefault'] as const) : []),
];

/**
 * The collapsed state a chrome REBUILD of an already-mounted block starts from. Carrying the live state is
 * what keeps a block collapsed (or expanded) across a rebuild that has nothing to do with collapse: a block
 * collapsed only by "Start collapsed" has no SessionStore entry, so re-resolving from the preferences would
 * silently follow whatever the preference says NOW. `undefined` = resolve from block keys + preferences
 * (the first mount, a rebuild after an outside edit changed the block's collapse keys (GH #251), and the SC-644 O2 alternative above).
 */
function carriedCollapsedFor(previous: boolean | undefined, reason: keyof DsePrefs | undefined): boolean | undefined {
	if (START_COLLAPSED_REACHES_OPEN_BLOCKS && reason === 'collapseDefault') return undefined;
	return previous;
}

/** Runs `fn`, tagging any thrown error with `stage` (unless already tagged). */
function runStage<T>(stage: ErrorStage, fn: () => T): T {
	try {
		return fn();
	} catch (cause) {
		throw cause instanceof ElementStageError ? cause : new ElementStageError(stage, cause);
	}
}

/** Async counterpart of runStage — also tags rejected promises (F1 §2.4: "any throw in
 *  steps 1-4 AND async rejections is caught once by the pipeline"). */
async function runStageAsync<T>(stage: ErrorStage, fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (cause) {
		throw cause instanceof ElementStageError ? cause : new ElementStageError(stage, cause);
	}
}

/**
 * D7 Task 10 (plan-18, spec §5) found bug: `sendToSidebar` stamps a `_dse_anchor: <id>`
 * line directly into a block's raw YAML body (`sidebar/anchor.ts`), entirely independent
 * of any element's own schema. Every schema'd persisted element built so far
 * (hero/resource/tokens/roll/surges/conditions) declares `additionalProperties: false` at
 * the document root (F1 §5's own convention) — which would hard-fail AJV validation the
 * FIRST time such an element is ever sent to the sidebar (`ds-hero` is that first time;
 * the elements already proven in the sidebar — initiative/encounter/montage/project/party
 * — have NO schema at all, so none of them ever hit this). This is a framework-level gap,
 * not a per-element one: any future schema'd element would hit it identically the day
 * it's first sidebar-mounted.
 *
 * The fix excludes `_dse_anchor` from what SCHEMA VALIDATION sees only — a shallow clone,
 * never taking the key out of `rawData` itself (unlike `extractPrefOverrides`, which permanently pops
 * `prefs:` before BOTH validation and `def.parse`). The values the validator rewrites on the
 * clone are copied back onto `rawData` by `prepareModel` (GH #201). `def.parse` still receives
 * `rawData`, anchor included, AND the untouched raw `source` text, so an element whose `parse()`
 * passes `_dse_anchor` through as an ordinary field (e.g. initiative's passthrough parse)
 * keeps working exactly as before, and `ds-hero`'s own raw-TEXT `defnRaw` splice
 * (`elements/hero/model.ts`) never looks at the parsed `data` object for the anchor at
 * all — only the schema gate was too narrow.
 *
 * LATENT EDGE (review round 2): if a future schema explicitly declares `_dse_anchor` as a
 * real property, this exclusion would silently hide it from validation, matching the class
 * of the `prefs:` reserved-key convention (D4 §1.3). This is acceptable: `_dse_anchor` is
 * framework-owned (author a different field name for any element-specific semantic needs).
 */
function dataForSchemaValidation(rawData: unknown): unknown {
	if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) return rawData;
	const record = rawData as Record<string, unknown>;
	if (!Object.prototype.hasOwnProperty.call(record, ANCHOR_KEY)) return rawData;
	const rest = { ...record };
	delete rest[ANCHOR_KEY];
	return rest;
}

/**
 * What counts as an editable control for the click shield. `contenteditable="false"` is
 * explicitly NOT editable (the attribute's presence alone would match it).
 */
const EDITABLE_CONTROL = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/**
 * SC-377 — true when a mousedown/pointerdown target is (or sits inside) a control the
 * user types into, WITHIN `root`. The bound matters: in Live Preview every element root sits
 * inside CodeMirror's `div.cm-content[contenteditable=true]`, and an unbounded `closest()`
 * climbs past the root to it, so EVERY target looked editable and the shield never prevented
 * anything (native text selection and focus moving into the widget, review MEDIUM-1). A match
 * only counts when `root` itself contains it. Duck-typed on `closest` rather than
 * `instanceof Element`: an element rendered into a popout window belongs to that window's
 * realm, where the main window's `Element` constructor does not match.
 */
export function isEditableControlTarget(target: EventTarget | null, root: HTMLElement): boolean {
	const el = target as { closest?: (selector: string) => Element | null } | null;
	if (typeof el?.closest !== 'function') return false;
	const match = el.closest(EDITABLE_CONTROL);
	return match !== null && root.contains(match);
}

/**
 * F1 §2.4 step 4 / §1.2 — capture-phase mousedown/pointerdown stop so a reading-mode
 * click inside an element never bubbles to Obsidian's "open this block for editing"
 * handling. Content-independent (armed on the bare root, before parse/validate/render
 * even run) so it also covers error cards; ports the legacy per-processor copy
 * (FeatureProcessor.ts et al.) verbatim as a framework default. Not tied to a
 * Component (there is no owning Component yet when this runs) — matches the legacy
 * plain addEventListener with no explicit removal; the listener is discarded with the
 * root element itself on re-render/teardown, same as today.
 *
 * SC-377: `stopPropagation()` is what keeps Obsidian from opening the block, and it runs
 * for every target. `preventDefault()` is skipped when the target is an editable control
 * inside the root: the default action of a mousedown IS "focus the field and place the
 * caret", so cancelling it left every in-card input (initiative's Amount/Label, ds-counter's
 * stepper input, ds-party's award input) unreachable by mouse. The listener sits on the
 * capture phase at the root, so the event never reaches the input itself — the skip has to
 * be here.
 *
 * The flip side (review LOW-1): a prevented press also cannot move focus, so a click on a
 * NON-editable part of the page would leave a focused in-card input focused and its
 * blur-commit ("click away saves": the title, a half-typed counter value) would never run.
 * So when the press is prevented and the focused element is an editable control inside ANY
 * DSE element root - this one, another element's card in the same note, or the same block in
 * a second pane (R1F2, NEW-LOW-B: every one of them has its own shield, and only the clicked
 * root's used to look) - the shield blurs it: the same real blur a user click outside the card
 * produces (which is why this is NOT the SC-340 adoption blur: `data-dse-moving` is not set).
 * "Inside a DSE root" keeps it off CodeMirror's own contenteditable and every other control
 * on the page, which are outside every root and never ours to blur.
 */
function armClickShield(root: HTMLElement): void {
	// Obsidian draws two kinds of Live Preview block as one CodeMirror widget whose `click` handler (`hookClickHandler`) calls
	// `selectElement`: the whole widget's source range becomes the editor selection, with `scrollIntoView: true`. The handler skips
	// a click whose target sits in an `.interactive-child` (it walks from the target up to the editor's content), so the root takes
	// that class in both places - at the press or the click, before the event reaches the widget, and nowhere else. Obsidian's
	// Mod+A handler also reads the class, but measured behaviour is the same with or without it (SC-540 r2: the input's text is
	// selected either way), so nothing here depends on it.
	//  - SC-522, an EMBED (`.cm-content .internal-embed`): the handler jumped the HOST note to the embed's top on every click in the
	//    card (5420 -> 3916 measured). Details: livePreviewScrollHold.ts, "CLICKS IN THE EMBEDDED CARD".
	//  - SC-540, a CALLOUT (`.cm-content .cm-embed-block.cm-callout`, Obsidian's `> [!note]` widget): the click, and the Enter that
	//    opens the edit form from the pencil, selected the whole callout, so a press on + turned the callout into its markdown
	//    (the cursor was inside it) and scrolled to it; a plain code block outside a callout never did. Any DSE root under the
	//    widget qualifies - a callout inside a callout, an embed inside a callout - because the match is on the ancestor.
	// Not done by stopping or cancelling `click`: Obsidian's link and checkbox handling for a link/checkbox inside the card runs on
	// that same event. The callout's own controls are outside the root and untouched: its text and title still open the source,
	// the `</>` button too, and the fold chevron folds. Reading view (no `.cm-content`) and DSE's own code-block widgets in Live
	// Preview (a plain fence is a `.cm-embed-block` without `.cm-callout`) are untouched.
	//  - A control whose click handler REBUILDS the card (ds-initiative's Advance round, ds-project's Add project roll, in a callout
	//    or in an embed) detaches its own button during the click. Obsidian runs the selection 10-150 ms later (`Ah`, app.js 1.15.0
	//    @820778) and walks up from that detached target, which now ends at `null` without ever meeting the marked root: the
	//    callout went to source (0-0 -> 144-309 measured) and the embed was selected (SC-522's case, same gap). So the bubble
	//    listener below also marks the top of the detached subtree; it is garbage, and the click is neither stopped nor cancelled.
	const markInEditorWidget = (): void => {
		if (root.classList.contains('interactive-child')) return;
		if (root.closest('.cm-content .internal-embed') || root.closest('.cm-content .cm-embed-block.cm-callout')) root.classList.add('interactive-child');
	};
	root.addEventListener('click', markInEditorWidget, { capture: true });
	root.addEventListener('click', (event) => {
		if (!root.classList.contains('interactive-child')) return;
		let node = event.target as Node | null;
		if (!node || root.contains(node)) return;
		while (node.parentNode) node = node.parentNode;
		if (node.nodeType === 1) (node as HTMLElement).classList.add('interactive-child');
	});
	const stop = (event: Event): void => {
		markInEditorWidget();
		if (!isEditableControlTarget(event.target, root)) {
			event.preventDefault();
			const active = root.ownerDocument.activeElement as HTMLElement | null;
			const target = event.target as Node | null;
			if (
				active &&
				active.matches(EDITABLE_CONTROL) &&
				active.closest('[data-dse-element]') !== null &&
				!(target && active.contains(target))
			) {
				active.blur();
			}
		}
		event.stopPropagation();
	};
	root.addEventListener('mousedown', stop, { capture: true });
	root.addEventListener('pointerdown', stop, { capture: true });
}

/**
 * SC-406 — the inert stand-in for a `deferred` element while the experimental switch is
 * off: one small card naming the block and saying it is not in this release. Nothing else.
 *
 * Deliberately NOT a pipeline run: it is built from the element's definition alone (id,
 * canonical alias) and never touches the block's source — no parse, no validation, no
 * `createView`, no session slot, no `ViewRegistry` ownership, no anchor, no write. The
 * note's bytes are exactly what they were; the fenced source stays in the file for the day
 * the element ships. No buttons, no links, no state.
 *
 * The root is stamped `data-dse-element="deferred"` (the element's real id rides on
 * `data-dse-deferred`), NOT the element's own id: the element-scoped CSS rules for
 * encounter/party/hero/… hang off `[data-dse-element="<id>"]` and must not reach a card
 * that has none of that DOM. Styled with neutral Obsidian tokens only (`.dse-deferred-card`)
 * — no accent hue, so nothing about it depends on telling two colours apart.
 */
export function renderDeferredCard(containerEl: HTMLElement, def: Pick<ElementDefinition, 'id' | 'aliases'>): HTMLElement {
	const root = containerEl.createDiv();
	root.setAttribute('data-dse-element', 'deferred');
	root.setAttribute('data-dse-deferred', def.id);
	armClickShield(root);
	root.createDiv({
		cls: 'dse-deferred-card',
		text: `${def.aliases[0]} is not available in this release.`,
	});
	return root;
}

/** The dependencies `prepareModel` needs from the pipeline's service bundle — a narrow
 *  slice (not the full `ElementPipelineDeps`/`RenderContext`), so a caller that only has
 *  these four things (SidebarPanel.handleExternalChange, D8 Task 3 spec §1.6) doesn't
 *  need to construct a whole RenderContext just to refresh a model. */
export interface PrepareModelDeps {
	prefs: PreferenceStore;
	refs: ReferenceService;
	validation: ValidationService;
	/** `BlockHost.sourcePath` — only consulted for `def.autoResolveRefs`. */
	sourcePath: string;
}

/** `prepareModel`'s result: the parsed/validated/ref-resolved model, plus whatever
 *  per-block `prefs:` override bag `extractPrefOverrides` popped off the raw data (F1
 *  §2.4 doesn't render/serialize — that's step 6, left to each caller). */
export interface PreparedModel<M> {
	readonly model: M;
	readonly prefOverrides: Partial<DsePrefs> | undefined;
	/** SC-652 (SC-406 for the gated keys): the author's whole `prefs:` value, kept so a write-back re-emits it. */
	readonly prefPassthrough: PrefPassthrough | undefined;
	/** SC-169: the three reserved collapse keys as authored, plus exactly which of them
	 *  were popped out of the block body (the serializer wrapper's re-emit list). */
	readonly collapseKeys: CollapseKeys;
}

/** GH #251: the reserved per-block keys of one read of a block (`prefs:` and the collapse keys), as `prepareModel` popped them. */
export type ReservedKeys = Omit<PreparedModel<unknown>, 'model'>;

const RESERVED_KEYS = new WeakMap<Component, (next: ReservedKeys) => () => void>();

/**
 * GH #251: give a mounted view the reserved keys of a FRESH read of its block, before it is given the new model (the pinned sidebar's
 * in-place refresh, which keeps the view and its root). Registered by `ElementPipeline.run`, which owns everything they drive: the
 * `prefs:` attributes on the root, the collapse state of the chrome and the serializer's re-emitted lines. A no-op for a view the pipeline
 * did not mount.
 *
 * Returns the finisher, which the caller (`SidebarPanel.handleExternalChange`) runs AFTER the view took the new model. A changed collapse
 * key reaches the chrome through the rebuild that follows the view's own `update()`, but the montage and the initiative tracker return
 * from `update()` without rebuilding while a window of theirs is open and the model is unchanged, as it is for an edit of these keys. The
 * finisher then builds the chrome; after a rebuild it does nothing. It is not built here: folding hides the body before `update()` has
 * recorded the focus in it.
 */
export function applyReservedKeys(view: Component, next: ReservedKeys): () => void {
	return RESERVED_KEYS.get(view)?.(next) ?? (() => undefined);
}

/**
 * Review round 1 (Task 3 finding #2): F1 §2.4 steps 2-5 — parse -> pop the reserved
 * `prefs:` key -> validate -> resolve refs -> `def.parse` — extracted from
 * `ElementPipeline.run` into its own exported function so a second caller
 * (SidebarPanel.handleExternalChange, D8 Task 3 spec §1.6) can run the EXACT same logic
 * instead of hand-copying it. The hand-copy that predated this (SidebarPanel's own
 * `refreshModel`) silently dropped `extractPrefOverrides` (finding #1, MEDIUM) — a
 * duplicated slice of pipeline logic that could only ever drift back out of sync with
 * this file. There is now one source of truth; `run()` below is the only other caller.
 *
 * Every step still runs through `runStage`/`runStageAsync`, so a thrown error carries
 * the same `ElementStageError` stage tag callers already rely on. An invalid schema
 * result is THROWN (not rendered) rather than handled here — step 6 (render/persist) and
 * error presentation are caller concerns: `run()`'s catch renders it via
 * `renderErrorCard` exactly as before (`isValidationResult` recognizes a raw
 * `ValidationResult` thrown as-is, no wrapping needed), while SidebarPanel's caller
 * treats any throw here as "can't refresh in place" and falls back to a full remount.
 */
export async function prepareModel<M>(
	def: ElementDefinition<M>,
	source: string,
	deps: PrepareModelDeps,
): Promise<PreparedModel<M>> {
	const { prefs, refs, validation, sourcePath } = deps;

	// Step 2: parse (F1 §2.4.1). Parse failure -> propagate (tagged "parse"); the rescue ladder
	// (collapse-key peel, whole-block reference, raw-body defs) lives in blockBody.ts (SC-493) so the
	// block edit form's raw-YAML box runs the same code.
	const { rawData, bodySource, peeledKeys } = runStage('parse', () => readBlockBody(def, source));

	// D4 §1.3 (Plan 13): pop the reserved per-block `prefs:` map BEFORE schema
	// validation (schemas never see the reserved key) and before def.parse (it never
	// enters the semantic model).
	// SC-652: `passthrough` receives the author's whole `prefs:` value, so a write puts back everything the
	// read removed (not only the applied overrides). Absent (undefined) when the block has no `prefs:` key.
	const passthrough = emptyPrefPassthrough();
	const prefOverrides = extractPrefOverrides(rawData, prefs, passthrough);
	const prefPassthrough = passthrough.present ? passthrough : undefined;

	// SC-169: the three reserved top-level collapse keys (`collapsed:`, `collapsible:`,
	// `collapse_default:`) — the AUTHORED whole-element collapse contract. Popped here for
	// exactly the reasons `prefs:` is: schemas (six of them `additionalProperties: false`)
	// never see them, and they never enter any semantic model. The exception is a definition
	// that declares `collapseKeysOwnedByModel` — `ds-stamina`/`ds-skills`, where
	// `collapsible:`/`collapse_default:` are real ComponentWrapper model fields; there the
	// framework READS them without removing them, which is what keeps an existing note's
	// `collapse_default: true` working (and byte-stable) after SC-169. See collapsedKey.ts.
	// `collapsible:`/`collapse_default:` are claimed only for a CHROME-BEARING element whose
	// own model does not own them. A definition without the slot is left completely alone;
	// `ds-stamina` and `ds-skills` have the slot AND own them, so they are read in place
	// rather than removed.
	const claimLegacyKeys = claimsLegacyCollapseKeys(def);
	// SC-169 fix round 1 (M-1): fold in anything the non-mapping-body rescue above peeled
	// off the source text. `withPeeledKeys` is a no-op for every body that parses.
	const collapseKeys = withPeeledKeys(extractCollapseKeys(rawData, claimLegacyKeys), peeledKeys);

	// Step 3: validate (F1 §2.4.2). Invalid -> throw the ValidationResult itself
	// (self-describing to renderErrorCard — no ElementStageError tag needed, same as
	// run()'s original early-return-then-renderErrorCard, just routed through the
	// caller's own catch instead of an inline return).
	if (def.schema) {
		const schema = def.schema;
		// D7 Task 10 found bug (dataForSchemaValidation's own doc) — validate a clone with
		// the sidebar's `_dse_anchor` key excluded, never `rawData` itself.
		const forValidation = dataForSchemaValidation(rawData);
		const result = runStage('schema', () => validation.validate(def.id, schema, forValidation ?? null));
		// The ValidationResult is deliberately thrown as-is (not wrapped in an Error) — it is
		// self-describing to renderErrorCard via isValidationResult() below, matching the
		// `error: Error | ValidationResult` contract documented at this function's top.
		// eslint-disable-next-line @typescript-eslint/only-throw-error -- see comment above (SC-136/FOLLOWUPS #61)
		if (!result.valid) throw result;
		// GH #201: a schema `transform` (`style: Sheet` -> `sheet`) rewrites the object it validates, and `def.parse` relies on it.
		// An anchored block validated a clone, so put the rewritten top-level values on `rawData` (nested objects are shared).
		if (forValidation !== rawData) Object.assign(rawData as object, forValidation);
	}

	// Steps 4-5 (F1 §2.4.3 PROSE — not the simplified §2.2 diagram): resolveRefs takes
	// the MODEL, so a declared def.resolveRefs runs def.parse FIRST; an explicit
	// autoResolveRefs: true instead resolves the RAW data BEFORE def.parse runs.
	// autoResolveRefs is opt-in (default OFF) — omitting both resolveRefs and
	// autoResolveRefs skips reference resolution entirely.
	let model: M;
	if (def.resolveRefs) {
		const resolveRefs = def.resolveRefs;
		model = runStage('render', () => def.parse(rawData, bodySource));
		model = await runStageAsync('reference', () => resolveRefs(model, refs));
	} else if (def.autoResolveRefs === true) {
		const resolved = await runStageAsync('reference', () => refs.resolveDeep(rawData, sourcePath));
		model = runStage('render', () => def.parse(resolved, bodySource));
	} else {
		model = runStage('render', () => def.parse(rawData, bodySource));
	}

	return { model, prefOverrides, prefPassthrough, collapseKeys };
}

/** Services bundle ElementPipeline needs beyond app/plugin/settings (F1 §2.2's onload
 *  block: "services = { ThemeService, PreferenceStore, ReferenceService,
 *  ValidationService, SessionStore }"). */
export interface ElementPipelineServices {
	theme: ThemeService;
	prefs: PreferenceStore;
	refs: ReferenceService;
	validation: ValidationService;
	session: SessionStore;
	roll: RollService;
	/** F2 §4.3(a)/§4.4 fix wave — the live SccResolver (main.ts's plugin.sccResolver),
	 *  threaded into every RenderContext so ElementView.renderMarkdown can rewrite its
	 *  own scc.v1: anchors. Optional: harnesses/tests that don't care about scc links
	 *  omit it and renderMarkdown simply skips the rewrite pass. */
	sccAnchors?: SccAnchorResolver;
	/** D6 Task 3 (spec §1.2) — threaded into every RenderContext, symmetric with
	 *  sccAnchors, so RefUnwrapView can resolve whole-block references. Optional:
	 *  harnesses/tests that don't care about compendium references omit it and
	 *  RefUnwrapView degrades to a "compendium not installed" card. */
	compendium?: CompendiumIndex;
}

export interface ElementPipelineDeps extends ElementPipelineServices {
	app: App;
	plugin: Plugin;
	settings: Readonly<DSESettings>;
}

/**
 * F1 §2.4 — the render pipeline: parse -> validate -> resolve refs -> create view ->
 * mount, behind ONE error boundary (no per-element try/catch). One ElementPipeline is
 * constructed once (plugin onload, Task 10) with the service bundle; `run()` executes
 * once per rendered block instance.
 */
export class ElementPipeline {
	constructor(private readonly deps: ElementPipelineDeps) {}

	async run<M>(def: ElementDefinition<M>, source: string, host: BlockHost): Promise<void> {
		// SC-406: a deferred element, switch off ⇒ the inert card and nothing else — before the
		// RenderContext, the host's view registry or the block's source are touched at all.
		if (def.deferred === true && !isExperimental()) {
			renderDeferredCard(host.containerEl, def);
			return;
		}

		const { app, plugin, settings, theme, prefs, refs, validation, session, roll, sccAnchors, compendium } =
			this.deps;

		// Step 1 (F1 §2.4): build the RenderContext for this block instance.
		const cx = createRenderContext({
			app,
			plugin,
			settings,
			host,
			theme,
			prefs,
			refs,
			session,
			roll,
			sccAnchors,
			compendium,
			validation,
		});

		// The root must exist before ANY step below: renderErrorCard (F1 §3.8) needs
		// somewhere to render even a step-2 YAML parse failure. data-dse-element is
		// stamped by the PIPELINE itself (F1 §3.5's contract — ThemeService only owns
		// data-dse-theme). When the host can't persist (e.g. Obsidian canvas), the root
		// is also stamped data-dse-readonly — the CSS-only "Read-only" badge in
		// styles-source.css hangs off that attribute; write-gating stays per-element.
		// The click shield is content-independent, so it is armed here
		// too, before parse/validate/render even run (covers error cards the same as
		// successful mounts, matching the legacy per-processor behavior it replaces).
		const root = host.containerEl.createDiv();
		root.setAttribute('data-dse-element', def.id);
		if (!host.canPersist) root.setAttribute('data-dse-readonly', 'true');
		if (!def.noClickShield) armClickShield(root);

		try {
			// Steps 2-5 (F1 §2.4.1-§2.4.3): parse -> pop the reserved `prefs:` key ->
			// validate -> resolve refs -> def.parse. Extracted to prepareModel() (above) so
			// SidebarPanel.handleExternalChange (D8 Task 3 spec §1.6) can share this EXACT
			// logic instead of hand-copying it (review round 1, finding #2 — the hand-copy
			// that predated this silently dropped extractPrefOverrides, finding #1). An
			// invalid schema result is thrown by prepareModel and caught by this try's own
			// catch below, which renders it via renderErrorCard exactly as the old inline
			// early-return did (isValidationResult recognizes a raw ValidationResult however
			// it arrives).
			const prepare = (body: string): Promise<PreparedModel<M>> =>
				prepareModel(def, body, { prefs, refs: cx.refs, validation, sourcePath: host.sourcePath });
			let prepared = await prepare(source);
			if (host instanceof ReadingModeBlockHost && host.registry) {
				// GH #367: the block may have an edit that this redraw's note does not hold yet (another card's slow save): the card starts from it. Asked
				// only now, after an await: the element is in the document by then, and a Live Preview one is placed through the document.
				if (host.registry.adoptEdit(host)) {
					root.remove();
					return;
				}
				const edit = host.registry.takeOverEdit(host);
				if (edit !== null) prepared = await prepare(edit);
			}
			const { model } = prepared;
			// The reserved keys in force: those of the block as first read, until a sidebar refresh hands in newer ones (GH #251, below).
			let reserved: ReservedKeys = prepared;

			// Step 6: render (F1 §2.4.4). theme/prefs are stamped onto root BEFORE
			// view.mount() (which invokes onMount) so data-dse-theme / data-dse-<attr> are
			// present at first paint. def.serialize is wired into the view (Task 7's
			// injection point) so persist() works for shape:"persisted" elements.
			const view = runStage('render', () => def.createView(cx));
			cx.theme.apply(root, view);
			cx.prefs.reflect(root, view);
			// D4 §1.4: pinned AFTER reflect() — registration order makes the
			// override re-stamp last on any global change (OD-D4-3a).
			// GH #251: the pins have an owner of their own so a later read of the block can replace them. Not a child of the view:
			// `update()` unloads those on every rebuild.
			let pins = new Component();
			pins.load();
			view.register(() => pins.unload());
			applyPrefOverrides(root, pins, reserved.prefOverrides, cx.prefs);
			// SC-170: real @media print (Obsidian's Ctrl-P / "Export to PDF") must render
			// the SAME print scheme as the on-screen preview twin. Registered LAST, after
			// reflect() and the per-block pins, so its stamp is the one that survives while
			// the page is on paper; it restores whatever they set on afterprint.
			//
			// The ordering is load-bearing, not stylistic: watchPrintMedia snapshots the
			// CURRENT data-dse-print value to restore later, and stamps immediately if the
			// root is born under print media. Run it BEFORE prefs.reflect() and that
			// snapshot is `null` while reflect() then overwrites the print stamp with the
			// `printPreview` value — i.e. paper would silently go back to the screen scheme.
			//
			// SC-170 review (L-1) — why the ERROR-CARD path below does NOT need this. A
			// prepareModel failure escapes to the catch before cx.theme.apply() ever runs,
			// so that root carries no data-dse-theme. theme.apply is the single writer of
			// that attribute and it only ever stamps an element's own root (never
			// document.body — seams/theme.ts), and all ~297 Steel rule blocks are prefixed
			// with [data-dse-theme='steel']. Measured on the built sheet: an error-card root
			// matches 0 of the 418 Steel-scoped selectors, and under real print media it
			// already resolves the neutral print values (--dse-card-bg none, --dse-border
			// #ccc, --dse-radius 0, --dse-bevel none, --dse-surface #fff, --dse-fg #000)
			// from the @media print block at (0,4,0). There is no Steel plate on an error
			// card to strip. A failure LATER (inside view.mount) is already covered — the
			// watcher is registered before mount.
			const restampForPrint = watchPrintMedia(root, view);
			// SC-169 / D4: a block carrying a reserved collapse key or a `prefs:` map must not lose
			// it when replaceSource rewrites the body from serialize(model). The emit order
			// (`prefs:` ... `collapsed:` ... body) lives in withReservedKeys, shared with the block
			// edit form. Only the keys actually POPPED are re-emitted: a `ds-stamina` whose own model
			// still owns `collapse_default:` serializes it itself, and re-emitting would duplicate
			// the line.
			const wireSerializer = (): void => {
				if (!def.serialize) return;
				const { collapseKeys, prefOverrides, prefPassthrough } = reserved;
				view.setSerializer(
					withReservedKeys(def.serialize, { collapsePopped: collapseKeys.popped, prefOverrides, prefPassthrough }),
				);
			};
			wireSerializer();
			// SC-169 FIX ROUND 1 (H-1) — everything below this line is PIPELINE-owned DOM
			// appended into DOM the VIEW owns, so it has to be re-appended every time the
			// view rebuilds itself (`ElementView.update()` → `rootEl.empty()` + `onMount`).
			// Registered as the view's afterRender hook BEFORE mount — so a rebuild
			// triggered from inside `onMount` is covered too — and called once explicitly
			// after mount for the first render. See `ElementView.setAfterRender`.
			//
			// Everything the hook needs is read LAZILY, at call time: `view.authoringAnchor()`
			// (a brand-new node after every rebuild), the current model (passed in), and the
			// `authoringControls` pref (which may have flipped since mount).
			//
			// SC-644: a pref flip does NOT rebuild a view by itself — only a view that subscribes to that
			// pref (statblock / feature / featureblock on the rolling prefs, say) re-renders, and then this
			// hook re-runs. The chrome prefs (`CHROME_LIVE_PREFS`) have no such view, so the pipeline watches
			// them itself (below, after the first mount) and rebuilds just the chrome.
			let chromeOwner: Component | undefined;
			let pencilEl: HTMLElement | undefined;
			// SC-644: the live chrome handle, kept for its collapsed state (carried across rebuilds).
			let chromeHandle: ChromeHandle | undefined;
			// GH #251: a collapse key changed and no chrome has been built from it yet. The next build, whoever asks for it, resolves the
			// state instead of carrying it.
			let collapseKeysPending = false;

			// SC-340 §9.2: an adopted view outlives the pipeline run that captured `source`;
			// the form editor must start from the body on disk NOW (SC-343's lastKnownBody).
			// SC-519: the sidebar host answers the same question (its cached note content follows its own writes),
			// where `source` is the body the panel was first built from.
			const currentBody = (): string =>
				(host instanceof ReadingModeBlockHost
					? host.lastKnownBody
					: host instanceof SidebarBlockHost
						? host.currentBody()
						: null) ?? source;
			// SC-519: the form reads the body when it opens; an in-card edit still waiting out its debounce
			// is not on disk yet. Flush it first (view.openAfterPendingWrite) so the form starts from the card.
			// SC-518: the opener is read from the click now (its `currentTarget` is gone by the time a pending write has flushed).
			const openForm = (evt?: MouseEvent): void => {
				const opener = formOpenerOf(evt);
				view.openAfterPendingWrite(() => openFormEditor(view, cx, def, currentBody(), this.deps.validation, opener));
			};

			// `reason` is set only for a rebuild a preference flip caused (SC-644); a rebuild after the view
			// re-rendered itself has none.
			const mountPipelineChrome = (current: M, reason?: keyof DsePrefs): void => {
				// SC-644: the state this block is in NOW, read before its chrome is torn down. A rebuild keeps
				// it (see carriedCollapsedFor) rather than re-resolving it from block keys + preferences.
				// GH #251: after a changed collapse key there is nothing to carry (and the SC-644 O1 session clear below, which is for a
				// flipped preference, does not run: the reader's toggle is remembered, as for a redraw of the note).
				const wasCollapsed = collapseKeysPending ? undefined : chromeHandle?.isCollapsed();
				collapseKeysPending = false;
				// SC-644: the teardown below removes the button that holds keyboard focus (a reader who opened the settings
				// from it comes back to <body>); it is handed back at the end, only if nothing else holds focus by then.
				const restoreFocus = holdChromeFocus(root, pencilEl);
				chromeHandle = undefined;
				// One Component per (re)mount, owned by the view: unloading it detaches every
				// listener the previous panel registered, so a long-lived view that rebuilds
				// many times does not accumulate handlers on detached nodes. `removeChild` is
				// a no-op when the default update() path already unloaded it.
				if (chromeOwner) view.removeChild(chromeOwner);
				pencilEl?.remove();
				pencilEl = undefined;
				// Defensive: a hypothetical `onUpdate` that rebuilds WITHOUT emptying root
				// would otherwise leave the old nodes behind and we would mount a second set.
				// Only THIS element's own panel and bar: a DSE block nested inside this card (a whole-block reference) owns
				// chrome of its own, and a pref flip rebuilds the outer block without touching the inner one (SC-644).
				root.querySelectorAll('.dse-chrome, .dse-chrome-summary').forEach((n) => {
					if (n.parentElement?.closest('[data-dse-element]') === root) n.remove();
				});
				// SC-644: what mountChrome stamped on the root and the anchor goes with the panel, so a block
				// whose chrome is now gone (Collapsible by default off, no pencil) is the DOM a fresh render
				// of it would be. mountChrome puts them back when there is chrome again. (The collapsed
				// attribute is not cleared here: mountChrome sets or clears it on every mount, and
				// ensureCollapseInvariant below drops it when no one-line bar came back.)
				root.removeAttribute('data-dse-chrome');
				root.removeAttribute('data-dse-chrome-mobile');
				view.authoringAnchor().removeClass('dse-chrome-anchor');
				chromeOwner = new Component();
				view.addChild(chromeOwner);

				// D9 (Plan 15 Task 5): opt-in reading-mode edit affordance. Default OFF
				// (authoringControls) ⇒ this branch never runs ⇒ rendered DOM is unchanged.
				// Gated on canPersist (never on embeds/exports); writes go through the SAME
				// host.replaceSource path (no parallel writer). D7 Task 9: also gated on
				// `!def.noAuthoringButton` — `ds-hero` opts out because it mounts its OWN
				// "Edit definition" header affordance (same openFormEditor/schema, placed next
				// to `[respite]` per spec §3.2, not a redundant trailing pencil).
				// SC-145: mounted into `view.authoringAnchor()`, NOT unconditionally `root` —
				// see that method's doc (framework/view.ts) for why a bare `root` target left
				// the button visually outside the card for every view whose visible card frame
				// is a nested child div (the D6 display-family `.dse-card` / statblock's
				// `.dse-sb`) rather than root itself.
				// SC-169: the edit affordance's GATE is unchanged; only its LOCATION moves when
				// the element opted into chrome.
				const showEdit = cx.host.canPersist && !def.noAuthoringButton && isAuthoringControlsOn(prefs);
				chromeHandle = mountChromeFor(current, showEdit, chromeOwner, carriedCollapsedFor(wasCollapsed, reason));
				// SC-644 O1: a block that was collapsed and has no Collapse control any more (Collapsible by
				// default switched off) is expanded by the mount above (a block must never be stuck collapsed
				// with no control to open it). The session slot is cleared (not set to false: that would be a reader
				// toggle, which beats `collapsed:` / Start collapsed when the note is drawn again), or switching the
				// preference back on would fold the live block again from the reader's earlier toggle ("switching it
				// back ON leaves the block expanded": the carried state does that, a later draw follows the ladder).
				if (wasCollapsed === true && chromeHandle?.summaryEl === undefined) {
					session.set<boolean | undefined>(host.blockKey(), CHROME_COLLAPSE_SLOT, undefined);
				}
				// SC-518: a chrome element asks for the form's focus hand-back in mountChrome; an element without one (the card-corner
				// pencil, or ds-hero's own "Edit definition") asks here, after its controls are built.
				if (!def.chrome) claimChromeFocus(() => host.blockKey(), root);
				// H-1's safety net, run after EVERY render including the first: the collapsed
				// attribute and the one-line bar must never exist apart. See its doc comment.
				ensureCollapseInvariant(root);
				restoreFocus();
			};

			// SC-169: the standard menu panel + whole-element collapse. Opt-in via the
			// `chrome` slot; a def without it renders exactly the DOM it rendered before.
			// When chrome IS present it OWNS the edit affordance — the pencil becomes a panel
			// item instead of a card-corner button, so there is never a second one. That
			// relocation is invisible to the print freeze: `[data-dse-print="on"] .dse-btn
			// { display: none }` (styles-source.css, print rule 4) already hides the
			// card-corner pencil on paper — which is why `statblock--steel-print.png` and
			// `statblock-edit-btn--steel-print.png` carry the SAME hash in the freeze baseline.
			const mountChromeFor = (
				current: M,
				showEdit: boolean,
				owner: Component,
				carriedCollapsed: boolean | undefined,
			): ChromeHandle | undefined => {
				if (def.chrome) {
					const chrome = def.chrome;
					const ctx = { model: current, def: { id: def.id, name: def.name } };
					// SC-169 round 2 (ruling 2): block keys > the two global collapse preferences
					// > the built-in defaults, the same three-tier ladder D4 §1.3 gave the
					// ComponentWrapper pair. `collapsibleDefault` defaults true and
					// `collapseDefault` defaults false, so an install that has touched neither
					// gets exactly the prototype's behaviour.
					const { collapsible, collapsedDefault } = resolveCollapseState(reserved.collapseKeys, {
						collapsibleDefault: readCollapsePref(prefs, 'collapsibleDefault', true),
						collapseDefault: readCollapsePref(prefs, 'collapseDefault', false),
					});
					return mountChrome(
						{
							root,
							anchor: view.authoringAnchor(),
							chrome,
							ctx,
							persist: { session, blockKey: host.blockKey(), slot: 'chrome' },
							blockKeyNow: () => host.blockKey(),
							collapsedDefault: carriedCollapsed ?? collapsedDefault,
							// SC-169 fix round 1 (L-1): the author's key AND the element's own
							// per-model veto. ANDed, so the veto can only ever remove the control
							// — see ElementChrome.collapsible.
							collapsible: collapsible && (chrome.collapsible?.(ctx) ?? true),
							summary: () => view.chromeSummary(),
							// SC-182: the view's own stateful items (ElementView.chromeItems) ride
							// after the pencil, so the visual order is pencil · view items ·
							// pin/unpin · collapse. Collected fresh per (re)mount — see the seam's doc.
							pipelineItems: [
								...(showEdit
									? [
											{
												id: 'edit',
												icon: 'pencil',
												label: `Edit ${def.name}`,
												onClick: openForm,
											} satisfies ChromeMenuItem,
										]
									: []),
								...view.chromeItems(),
								// SC-184 (items 1/2) — the discoverable per-block "send to sidebar"
								// affordance D8 §1.7 specified and never built: the generic command is
								// an editorCheckCallback gated on the cursor sitting inside the fence, so
								// it never appears in Reading mode — the only mode elements render in.
								// Mirrored by "Unpin from sidebar" once the block IS in the sidebar,
								// closing the "a panel can never be removed" defect.
								// SC-406: no sidebar registered (switch off) ⇒ no pin/unpin items.
								...(isExperimental() && cx.mode === 'reading' && cx.host.canPersist
									? [
											{
												id: 'pin',
												icon: 'pin',
												label: 'Pin to sidebar',
												control: 'chrome.pin',
												onClick: (evt) => {
													const info = cx.host.getBlockInfo();
													if (!info) return; // gated on canPersist above; defensive only
													// SC-505: the pin rewrites the note and rebuilds this block, taking the button
													// the keyboard user pressed with it. Ask the rebuilt panel for its Pin button back
													// (keyboard only; a mouse press moves nothing) and put it back ourselves if
													// nothing was rebuilt.
													const key = cx.host.blockKey();
													const pressed = (evt?.currentTarget ?? null) as HTMLElement | null;
													const keyboard = isKeyboardClick(evt);
													if (keyboard) armChromeFocus(key, 'pin', pressed);
													void requestPinToSidebar(cx.host.sourcePath, info.language, info.lineStart).then((wrote) => {
														if (keyboard) settleChromeFocus(key, pressed, wrote);
													});
												},
											} satisfies ChromeMenuItem,
										]
									: []),
								...(isExperimental() && cx.mode === 'sidebar' && cx.host.requestRemoval
									? [
											{
												id: 'unpin',
												icon: 'pin-off',
												label: 'Unpin from sidebar',
												control: 'chrome.unpin',
												// SC-511: the press kind rides along; only a keyboard Unpin hands focus to a neighbouring panel.
												onClick: (evt) => cx.host.requestRemoval?.(isKeyboardClick(evt)),
											} satisfies ChromeMenuItem,
										]
									: []),
							],
						},
						owner,
					);
				} else if (showEdit) {
					// D9 (Plan 15 Task 5) / SC-145: mounted into `view.authoringAnchor()`, NOT
					// unconditionally `root` — see that method's doc (framework/view.ts) for why a
					// bare `root` target left the button visually outside the card for every view
					// whose visible card frame is a nested child div.
					pencilEl = iconButton(
						view.authoringAnchor(),
						{
							icon: 'pencil',
							label: `Edit ${def.name}`,
							variant: 'ghost',
							onClick: openForm,
						},
						owner,
					).buttonEl;
				}
				return undefined;
			};

			// SC-169 fix round 1 (H-1): registered BEFORE mount, so even a rebuild kicked off
			// from inside `onMount` re-attaches the panel. Keyed on ROOT, not on the view —
			// see framework/view.ts's AFTER_RENDER note for why (a `ds-scc`/`ds-statblock`
			// body re-renders through a CHILD view mounted onto this same root).
			registerAfterRender(root, () => mountPipelineChrome(view.currentModel()));
			// GH #251: a fresh read of the block (the pinned sidebar's refresh; `applyReservedKeys`). The root then carries what a fresh
			// draw would stamp. A changed collapse key makes the next chrome build resolve the state again (reader's toggle > block keys >
			// preference, as a redraw of the note does); unchanged keys leave it carried, whatever else changed. The returned finisher builds
			// that chrome if the view did not rebuild itself (`applyReservedKeys`).
			RESERVED_KEYS.set(view, (next) => {
				const before = reserved;
				reserved = next;
				pins.unload();
				pins = new Component();
				pins.load();
				restampForPrint(() => replacePrefOverrides(root, pins, before.prefOverrides, next.prefOverrides, cx.prefs));
				const authored = (keys: ReservedKeys): unknown[] => [keys.collapseKeys.collapsible, keys.collapseKeys.collapsed, keys.collapseKeys.collapseDefault];
				if (authored(before).some((value, i) => value !== authored(next)[i])) collapseKeysPending = true;
				wireSerializer();
				return () => {
					if (collapseKeysPending) mountPipelineChrome(view.currentModel());
				};
			});
			if (host instanceof ReadingModeBlockHost && host.registry) {
				// SC-340 §6.1: a reading-mode view is owned by the plugin-scoped ViewRegistry —
				// never by the block's render child — so it can outlive its section (adoption).
				host.registry.own(view, host, root);
			} else {
				host.addChild(view);
			}
			// SC-605: a Live Preview own save hands the old view's opt-in state (carryState) to this one, BEFORE mount, so the first
			// render already shows it. Safe here because the root is in the document by now (after prepareModel's awaits); if it ever
			// is not, nothing is taken and the view mounts empty, as before SC-605. Only a framework host's view in a CodeMirror
			// editor ever takes anything (host/livePreviewStateCarry.ts has the rules).
			if (host instanceof ReadingModeBlockHost && view.receiveCarriedState) {
				const carried = takeCarriedState(() => host.blockKey(), root);
				if (carried !== undefined) view.receiveCarriedState(carried);
			}
			// GitHub #334: the same redraw keeps the menu panel shown if the pointer was on the old card. BEFORE mount as well.
			if (host instanceof ReadingModeBlockHost) takeChromeHold(() => host.blockKey(), root);
			await runStageAsync('render', () => view.mount(root, model));
			// The first render's leg. `update()` runs the hook itself from here on.
			mountPipelineChrome(model);
			// SC-644: the chrome prefs reach a block that is already on screen. One subscription, bound to the
			// view (gone when it unloads), rebuilds just the chrome: the body is not re-rendered, the block's
			// collapsed state is carried, and focus is not touched. The callback must not throw: the store
			// notifies synchronously inside `prefs.set()`, and a throw there would stop the other open blocks
			// being told and the setting being saved.
			watchPrefs(prefs, view, CHROME_LIVE_PREFS, (key) => {
				try {
					mountPipelineChrome(view.currentModel(), key);
				} catch (error) {
					console.error(`Draw Steel Elements: could not apply "${key}" to an open ${def.name} block.`, error);
					// The teardown has already removed the one-line bar: a collapsed block must not be left with no way back.
					ensureCollapseInvariant(root);
				}
			});
		} catch (error) {
			// ONE error boundary for the whole pipeline (F1 §2.4) — no per-element
			// try/catch. renderErrorCard always clears root first, so a render-stage
			// failure partway through onMount never leaves a half-mounted element behind
			// the error card.
			renderErrorCard(root, def, error);
		} finally {
			// GitHub #334: a card that took the menu hold has mounted, or failed to. No mouse event comes between its panel and this.
			settleChromeHold(root);
		}
	}
}
