// F1 §3.3 — ElementView<M>: the view lifecycle base every DSE element renders through.
// Also implements the persisted write path (§4.2) and the cleanup semantics (§4.5) that
// bind to it.
//
// Design note — serializer injection (deliberate decoupling from Task 8/registry.ts):
// ElementDefinition (framework/registry.ts) does not exist yet at this point in the
// bottom-up build order, so persist() cannot import it or call `def.serialize` directly.
// Instead the view holds an injected `serialize: (model: M) => string` function, set via
// the public setSerializer() below. The pipeline (Task 9) is expected to call
// `view.setSerializer(def.serialize)` once, right after `def.createView(cx)` and before
// the first mount()/persist(), for any definition whose shape requires persistence
// (registry.ts, Task 8, rejects shape:"persisted" definitions missing `serialize`, so by
// the time a persisted view is ever mounted a serializer is guaranteed to exist). This
// keeps view.ts's import graph free of registry.ts while matching F1 §3.3's runtime
// intent verbatim ("persist(): def.serialize(model) → host.replaceSource()").
import { Component, MarkdownRenderer, Notice } from 'obsidian';
import type { RenderContext } from './context';
import { rewriteSccAnchors } from '@/refs/rewriteSccAnchors';
import { wrapMarkdownTables } from './mdTableWrap';
import type { ChromeMenuItem, ElementSummary } from './chrome/types';
import type { ControlFocus, ControlFocusRules } from './kit/controlFocus';
import { closeManagedWindowsAt, openManagedModal, type DseModal } from './kit/managedModal';
import { undoNotice } from './kit/undoNotice';
import type { HeldBlock } from './host/BlockHost';
import { OUTSIDE_CLOSE_NOTICE, finishOutsideRefresh } from './chrome/windowHandoff';
import { notifyDroppedWrite } from './host/droppedWriteNotice';

/** Write-behind debounce window for persist() (F1 §4.2, "~400ms trailing", OD-3 default). */
export const PERSIST_DEBOUNCE_MS = 400;

// ---------------------------------------------------------------------------------
// SC-169 FIX ROUND 1 (H-1) — the "an element root just got re-rendered" hook.
//
// Everything the PIPELINE appends after `mount()` — the SC-169 chrome panel, the collapsed
// one-line bar, the D9 authoring pencil — is DOM the view knows nothing about, sitting in
// DOM the view owns. `update()`'s default path empties `rootEl` and re-runs `onMount`, so
// all of it is destroyed, and nothing put it back: mounting happened exactly once, in
// `run()`.
//
// For the pencil that was a cosmetic loss (SC-145; its pref is default-OFF). For chrome it
// was a data-visibility bug: `data-dse-collapsed` lives on the root and SURVIVES `empty()`,
// so a collapsed element came back with the attribute set, no summary bar, and every
// rebuilt child hidden by the collapse rule — a zero-height invisible block with no expand
// control anywhere. Reproduced in real Obsidian by collapsing a statblock and toggling
// "Enable dice rolling", and reachable from a dozen other places besides
// (`setCharacteristicProvider`, every GM tracker's own buttons,
// `SidebarPanel.handleExternalChange`).
//
// KEYED ON THE ROOT ELEMENT, not on the view, and that is the whole design decision. The
// view that re-renders a root is not always the view the pipeline mounted: `RefUnwrapView`
// mounts a CHILD ElementView onto the very same root node, and for a `ds-statblock` /
// `ds-feature` body it is that CHILD which subscribes to the roll preferences and calls
// `this.update(...)`. A hook stored on the pipeline's own view instance would simply never
// fire for the most common trigger there is. Keying on the node means every rebuilder —
// parent, child, or any wrapper written later — finds the same hook with no cooperation
// and nothing to forward. A WeakMap so a detached root is collectable as usual.
type AfterRenderHook = () => void;
const AFTER_RENDER = new WeakMap<HTMLElement, AfterRenderHook>();

/**
 * Register the pipeline's "re-attach my DOM" hook for an element root. Called once per
 * block, BEFORE `view.mount()` — so a rebuild triggered from inside `onMount` is covered
 * too — and never invoked by `mount()` itself (the pipeline runs the first leg directly).
 */
export function registerAfterRender(root: HTMLElement, hook: AfterRenderHook): void {
	AFTER_RENDER.set(root, hook);
}

/** Run the hook registered for `root`, if any. No-op for every unregistered node. */
export function runAfterRender(root: HTMLElement): void {
	AFTER_RENDER.get(root)?.();
}

/** GH #381: a change of a card's model that is made and saved later, by an Undo or by a window's Apply. */
export interface LaterEdit {
	/** Makes the change, on the model only. */
	change: () => void;
	/** Reads everything `change` can change, and returns the function that puts it back. */
	snapshot: () => () => void;
	/** Draws the changed model. */
	refresh: () => void;
}

/**
 * F1 §3.3 — the abstract view lifecycle base every DSE element mounts/updates/persists
 * through. A view owns DOM (rootEl) and the current model; RenderContext (cx) owns
 * services — this class holds no Obsidian coupling beyond what cx/Component provide.
 */
export abstract class ElementView<M> extends Component {
	protected readonly cx: RenderContext;
	protected model!: M;
	/** The element's root container (a child of host.containerEl), assigned by mount(). */
	protected rootEl!: HTMLElement;

	/** Injected by the pipeline via setSerializer(); see the file header design note. */
	private serialize?: (model: M) => string;

	// -- persist() write-behind state (F1 §4.2) ---------------------------------------
	private persistTimer: number | undefined;
	private persistScheduled = false;
	private persistWaiters: Array<(ok: boolean) => void> = [];
	/** Writes handed to host.replaceSource that have not settled yet (hasPendingWrite). */
	private persistInFlight = 0;
	/** GH #367: the body of the write started last (`unsavedBody` while it is in flight). */
	private lastWritten: string | null = null;
	/** The same writes as `persistInFlight`, as promises that resolve to the write's result (SC-519). */
	private readonly writesInFlight = new Set<Promise<boolean>>();
	/** SC-519: a form open is waiting for this view's write (a second request must not queue another). */
	private formOpenWaiting = false;
	/** SC-519: set when this view unloads, so a form open that waited for the write does not open for a dead card. */
	private unloaded = false;
	/** GH #381: set when the unload starts, so that a window it closes can tell. (`unloaded` is set by a cleanup that runs after the windows have closed.) */
	private goingAway = false;

	// -- default update() "unload children" bookkeeping -------------------------------
	// The real obsidian Component exposes no public "unload just my children" primitive
	// (only load()/unload() of the whole component, which would also unload `this`).
	// ElementView therefore tracks the children IT owns by wrapping addChild/removeChild,
	// so the default update() path (F1 §3.3: "unload children + onMount again") can tear
	// down exactly last onMount's children without unloading the view itself.
	private readonly ownedChildren: Component[] = [];

	constructor(cx: RenderContext) {
		super();
		this.cx = cx;
		// F1 §4.5: mandatory flush — registered (not an onunload() override) so it always
		// runs on unload regardless of whether a subclass overrides onunload() itself and
		// forgets to call super.onunload(). No-ops when nothing is pending (see
		// flushPersist's guard), so this is free for static/non-persisted elements.
		this.register(() => this.flushPersist());
		this.register(() => {
			this.unloaded = true;
		});
	}

	/** GH #381: before the windows over this card are closed; the cleanups registered above run after that. */
	override unload(): void {
		this.goingAway = true;
		super.unload();
	}

	/** Build the DOM. createEl/createDiv only; register listeners via this.registerDomEvent. */
	protected abstract onMount(root: HTMLElement, model: M): void | Promise<void>;

	/** Apply a changed model in place. Optional; default = unload children + onMount again. */
	protected onUpdate?(model: M): void | Promise<void>;

	/**
	 * SC-145: the DOM node the pipeline's generic reading-mode "Edit <element>" pencil
	 * (D9's authoringControls pref, ElementPipeline.run) should be mounted INTO. Must be
	 * whichever node actually carries the element's visible card frame (border/
	 * background/padding) — the pipeline appends the button as this node's last child
	 * right after mount(), so the button renders visually INSIDE the card rather than as
	 * a stray sibling below/outside it.
	 *
	 * Defaults to `rootEl`, which is correct for every view that mounts its content
	 * straight onto root: the shared "card plate" CSS rule (styles-source.css, ~:4068)
	 * targets `[data-dse-element]` directly for counter/initiative/encounter/
	 * negotiation/montage/project/party/feature/featureblock, so root itself IS the
	 * visible box for those, regardless of whatever nested wrapper div (`.dse-counter`,
	 * `.dse-init`, …) the view happens to render its own content into.
	 *
	 * A view whose visible card frame is instead a NESTED child div — the D6
	 * display-family `.dse-card` (DisplayCardView, below) and statblock's `.dse-sb`
	 * (StatblockElementView) — overrides this to return that node. Called by the
	 * pipeline AFTER `mount()` resolves, so an overriding view's card node is guaranteed
	 * to already exist by call time.
	 */
	authoringAnchor(): HTMLElement {
		return this.rootEl;
	}

	/**
	 * SC-169 round 2 (Scott's ruling 5) — a VIEW-level override for the collapsed one-line
	 * form, consulted before `def.chrome.summary(model)` every time the element collapses.
	 *
	 * Only a view whose real model is not the model the pipeline parsed needs this. That is
	 * exactly one shape today: `RefUnwrapView`, where the parsed model is `{kind:'ref', raw}`
	 * — the SCC code the author typed — and the resolved statblock/feature/creature only
	 * exists after an async round-trip inside the view. Returning `undefined` (the default,
	 * and the honest answer before resolution settles) falls back to the definition's own
	 * summary.
	 */
	chromeSummary(): ElementSummary | undefined {
		return undefined;
	}

	/**
	 * SC-182 — VIEW-contributed menu-panel items, the stateful twin of the definition's
	 * `chrome.items()` (which sees only `{model, def}` and so can express nothing that
	 * depends on session state or needs to re-render the view). Collected fresh on every
	 * chrome (re)mount — the pipeline's afterRender hook rebuilds the panel — so an item's
	 * icon/label may reflect current state, and an `onClick` that toggles state and then
	 * calls `this.update(this.model)` gets a freshly-painted button for free.
	 *
	 * Items render LEFT of the collapse toggle (right of the pipeline's edit pencil),
	 * per the panel's right-to-left growth rule. Default: none — every element renders
	 * exactly the panel it rendered before this seam existed. First implementer:
	 * SkillsView's show/hide-unowned toggle.
	 */
	chromeItems(): ChromeMenuItem[] {
		return [];
	}

	/**
	 * SC-605 — opt-in: session state (never note content) that should survive this view's OWN save in Live Preview, where the
	 * save redraws the block with a NEW view (`host/livePreviewStateCarry.ts`). Read at the moment the old view is removed, while
	 * its DOM is still in place. `undefined` (or not implemented): nothing to carry. First implementer: the initiative tracker's
	 * Malice quick-add draft.
	 */
	carryState?(): unknown;

	/**
	 * SC-605 — the next view of the same block, in the same pane, receives what `carryState` returned, BEFORE `mount()` (so
	 * `onMount` builds with it). Validate `state`: it is `unknown`.
	 */
	receiveCarriedState?(state: unknown): void;

	/**
	 * SC-626 — opt-in: how this view's controls stand for one another across a rebuild (`kit/controlFocus.ts`: families, fallbacks).
	 * The view's own hand-back passes the same rules; the Live Preview carry (`host/livePreviewFocusCarry.ts`) reads them here, since
	 * it works from the registry entry and never sees the view's constants. First implementer: the montage.
	 */
	controlFocusRules?(): ControlFocusRules;

	/**
	 * Inject the model → YAML serializer persist() uses on write-back. Wired by the
	 * pipeline from `def.serialize` (Task 9) — see the file header design note. Required
	 * before the first persist() call (persist() throws a clear error otherwise, rather
	 * than silently failing inside the debounce timer).
	 */
	setSerializer(serialize: (model: M) => string): void {
		this.serialize = serialize;
	}

	// ---------------------------------------------------------------- provided (final)
	// Called by the pipeline/host — not overridden by subclasses.

	/** Mount this view: assign rootEl/model and run onMount. Called once by the pipeline. */
	async mount(root: HTMLElement, model: M): Promise<void> {
		this.rootEl = root;
		this.model = model;
		await this.onMount(root, model);
	}

	/**
	 * The model this view last rendered. Public so the pipeline's afterRender hook (below)
	 * can rebuild its own DOM against current data without the pipeline having to shadow
	 * every `update(model)` call itself.
	 */
	currentModel(): M {
		return this.model;
	}

	/**
	 * Apply a changed model. Delegates to onUpdate when the subclass provides it;
	 * otherwise rebuilds per F1 §3.3's default: unload this view's own children (so
	 * anything the previous onMount added via this.addChild tears down correctly),
	 * empty rootEl, and run onMount again against the new model.
	 *
	 * BOTH branches end in the afterRender hook (SC-169 fix round 1): a subclass that
	 * defines `onUpdate` is not exempt — `RefUnwrapView`'s empties `rootEl` too.
	 */
	async update(model: M): Promise<void> {
		this.model = model;
		if (this.onUpdate) {
			await this.onUpdate(model);
		} else {
			this.unloadOwnedChildren();
			this.rootEl.empty();
			await this.onMount(this.rootEl, model);
		}
		runAfterRender(this.rootEl);
	}

	/**
	 * Render embedded markdown lifecycle-bound to THIS view (never the plugin).
	 *
	 * F2 §4.3(a) fix wave: Obsidian's MarkdownRenderer emits `scc.v1:` links as inert
	 * external anchors; this is the ONLY render path elements use, so it is the single
	 * place to fix them up. The vault-wide sccPostProcessor (§4.3(b), main.ts) cannot
	 * cover it — this call is async and fire-and-forget from the caller's perspective,
	 * so the anchors don't exist yet when that synchronous post-processor runs. No-ops
	 * when cx.sccAnchors isn't wired (bare test/harness contexts).
	 *
	 * SC-121 Batch 4 (batch-3 review L-5): the same seam also wraps bare markdown tables
	 * in a `.dse-md-table` horizontal scroll container (mdTableWrap.ts) — the plugin's
	 * equivalent of the site's Material `.md-typeset__table`, without which a wide book
	 * table overflows its card unreachably at sidebar width.
	 *
	 * SC-536: render into an element that is ALREADY INSIDE this view's card. A whole-block reference in the markdown becomes a
	 * nested block whose only link to its parent is the DOM, and RefUnwrapView's reference guard (cycle check and depth cap)
	 * walks that DOM. Markdown rendered into a detached element and moved in later would escape the guard.
	 */
	protected async renderMarkdown(markdown: string, el: HTMLElement): Promise<void> {
		await MarkdownRenderer.render(this.cx.app, markdown, el, this.cx.host.sourcePath, this);
		if (this.cx.sccAnchors) rewriteSccAnchors(el, this.cx.sccAnchors);
		wrapMarkdownTables(el);
	}

	/**
	 * Persisted elements: serialize the current model → host.replaceSource(). No-op
	 * returning false immediately (nothing scheduled, no write attempted) when
	 * `!cx.host.canPersist` — views should already have rendered read-only affordances
	 * in that case (F1 §4.4). Otherwise a debounced write-behind: rapid calls within the
	 * ~400ms trailing window (F1 §4.2/OD-3) coalesce into exactly ONE replaceSource call
	 * that serializes whatever `this.model` holds AT FLUSH TIME (views keep pending model
	 * state authoritative until then, per §4.2 step 3). A pending write is
	 * force-flushed on unload (§4.5) so closing the note never drops the last edit.
	 */
	protected persist(): Promise<boolean> {
		if (!this.cx.host.canPersist) return Promise.resolve(false);
		// SC-343 (spec SC-340 §6.5 item 5): let the host refresh its durable position while
		// the section is still live — the write runs ~400 ms later, possibly after the note
		// was navigated away, when only that remembered position can pick the right block.
		this.cx.host.notePersistIntent?.();
		if (!this.serialize) {
			throw new Error(
				'ElementView.persist(): no serializer configured. The pipeline must call ' +
					'setSerializer() (wiring def.serialize) before the first persist() call.',
			);
		}

		return new Promise<boolean>((resolve) => {
			this.persistWaiters.push(resolve);
			this.persistScheduled = true;
			if (this.persistTimer !== undefined) this.win.clearTimeout(this.persistTimer);
			this.persistTimer = this.win.setTimeout(() => this.flushPersist(), PERSIST_DEBOUNCE_MS);
		});
	}

	/**
	 * SC-408: true while an edit is not yet on its way to disk for good — a persist() is waiting
	 * out its debounce timer, or its replaceSource() write has not settled. The e2e driver
	 * (via ViewRegistry.pendingWrites) waits for this to go false so a "no write happened"
	 * assertion checks write-idle instead of sleeping a guessed window.
	 */
	hasPendingWrite(): boolean {
		return this.persistScheduled || this.persistInFlight > 0;
	}

	/** GH #367: the block body with every edit of this view that is not settled on disk (waiting out its debounce, or being written); null when all are. */
	unsavedBody(): string | null {
		if (this.persistScheduled) return this.serialize!(this.model);
		return this.persistInFlight > 0 ? this.lastWritten : null;
	}

	/**
	 * SC-544: start the write of an edit that is waiting out its debounce NOW (no-op when nothing waits). A host calls it, through
	 * ViewRegistry.flushPendingWrites, on every other view of the note just before it writes the note itself: that write makes Obsidian
	 * redraw the note's identical blocks and hand this view's element to a twin.
	 */
	flushPendingWrite(): void {
		this.flushPersist();
	}

	/**
	 * SC-662: drop an edit that is waiting out its debounce (no-op when nothing waits); every persist() coalesced into it resolves false.
	 * For the pinned sidebar's refresh, which replaces the model: what a window's close handler just scheduled against the old model must
	 * not be written over the outside edit.
	 */
	discardPendingWrite(): void {
		if (!this.persistScheduled) return;
		this.persistScheduled = false;
		if (this.persistTimer !== undefined) {
			this.win.clearTimeout(this.persistTimer);
			this.persistTimer = undefined;
		}
		const waiters = this.persistWaiters;
		this.persistWaiters = [];
		for (const resolve of waiters) resolve(false);
	}

	/**
	 * SC-662: true for a view that handles the windows it opened itself when the pinned sidebar replaces its model (the initiative tracker's
	 * SC-608 rule and the montage's SC-650 rule live in their own `update()`, with their own opener records). Every other view takes the shared
	 * rule in `refreshFromOutside`.
	 */
	protected ownsOutsideWindows(): boolean {
		return false;
	}

	/**
	 * SC-662: close every window over this card (`openManagedModal` with the card's host container) WITHOUT saving what it holds, because
	 * the block it was staged against changed outside. Null when none was open (or this view handles its own, `ownsOutsideWindows`).
	 */
	closeWindowsForOutsideEdit(): { focus: ControlFocus | null } | null {
		if (this.ownsOutsideWindows()) return null;
		return closeManagedWindowsAt(this.cx.host.containerEl);
	}

	/**
	 * SC-662: an undo toast (or any other late callback) that closes over the model it was made on, asked when it is pressed: true, with the
	 * dropped-write Notice, when the pinned sidebar has replaced this view's model since (`refreshFromOutside`). Its Undo would mutate and
	 * redraw a model nobody serializes (the card then shows numbers that are not in the note) and `persist()` would write nothing. A Reading-view
	 * card in the same spot has its Undo refused by the host with this same Notice, so the two surfaces agree.
	 * GH #249: negotiation's Reset also asks, once its write has reported success, before it says "reset".
	 */
	protected undoIsStale(model: unknown): boolean {
		if (model === this.model) return false;
		const path = this.cx.host.sourcePath;
		notifyDroppedWrite(path, (path.split('/').pop() ?? path).replace(/\.md$/i, ''), Date.now(), true);
		return true;
	}

	/**
	 * GH #381: the block this card is on now, for a write that comes later (`saveLater`). Obsidian can hand the card to an identical block meanwhile. With
	 * an edit still being saved it is the block that edit lands in, and null until then: the later write then goes the way of that edit. `onHeld` runs when
	 * the block is known, while the model is still that block's.
	 */
	private holdForLater(onHeld?: () => void): { block: HeldBlock | null } {
		const { host } = this.cx;
		const now = host.holdBlock?.() ?? null;
		const writes = [...this.writesInFlight];
		if (this.persistScheduled) writes.push(new Promise<boolean>((resolve) => this.persistWaiters.push(resolve)));
		if (writes.length === 0) {
			onHeld?.();
			return { block: now };
		}
		const held: { block: HeldBlock | null } = { block: null };
		void Promise.all(writes).then((oks) => {
			held.block = (oks.some(Boolean) ? host.holdBlock?.(true) : null) ?? now; // with none saved, the block is as it was
			onHeld?.();
		}).catch((error: unknown) => console.error('Draw Steel Elements: could not prepare a later edit', error));
		return held;
	}

	/** GH #381: the block's body as `edit` would make it. The model is as before afterwards. */
	private bodyAfter(edit: LaterEdit): string {
		const restore = edit.snapshot();
		try {
			edit.change();
			return this.serialize!(this.model);
		} finally {
			restore();
		}
	}

	/**
	 * GH #381: save `edit` into the held block. Normally that is the block the card is on, and the edit is made on the card like any other. When the card is
	 * on an identical twin by now, or gone, the card is left alone and `body()` is written into the held block, or, when that cannot be found or holds something else by
	 * now, nothing is written and the host says so. A null block goes through the card too: its edit is still being saved, or the host cannot tell where the
	 * card is at all (a Live Preview callout, the sidebar), and refusing would then refuse every Undo.
	 */
	private async saveLater(held: HeldBlock | null, edit: LaterEdit, body: () => string): Promise<void> {
		const { host } = this.cx;
		if (!held || !host.hasLeft?.(held)) {
			edit.change();
			edit.refresh();
			void this.persist();
			return;
		}
		let ok = false;
		let reported = false; // of this write only: `body()` can fail before the host is asked
		try {
			ok = await host.replaceSource(body(), { held });
			reported = host.lastWriteReported === true;
		} catch (error: unknown) {
			console.error('Draw Steel Elements: block write failed', error);
		}
		if (!ok && !reported) new Notice("Draw Steel Elements: couldn't save — the block may have moved.");
	}

	/** The undo toast of an edit whose `persist()` has been called. The Undo goes to the block the edit was made in (GH #381). */
	protected offerUndo(what: string, undo: LaterEdit): void {
		const model = this.model;
		let body: string | null = null;
		// Not before the save is done: another edit made meanwhile goes out with it, and the Undo must not take that one back too.
		const held = this.holdForLater(() => (body = this.bodyAfter(undo)));
		undoNotice(what, () => {
			if (this.undoIsStale(model)) return; // an outside edit replaced the model since (SC-662)
			void this.saveLater(held.block, undo, () => {
				if (body === null) throw new Error('the Undo has no body'); // making it failed: never write an empty block
				return body;
			});
		});
	}

	/**
	 * Open a window whose Apply changes this card's model: `open` is given the function to call then. The change goes to the block the window was opened on
	 * (GH #381).
	 */
	protected openEditWindow(open: (apply: () => void) => DseModal, edit: LaterEdit): void {
		const held = this.holdForLater();
		let applied = false;
		const modal = openManagedModal(
			this,
			() =>
				open(() => {
					applied = true;
					void this.saveLater(held.block, edit, () => this.bodyAfter(edit));
				}),
			this.cx.host.containerEl, // SC-595: keeps a hover preview alive while the window is open
		);
		modal.lifecycle.register(() => {
			// The card goes and takes the window with it, while its note is still on screen: it was drawn again, and not by its own save.
			const { host } = this.cx;
			if (!applied && this.goingAway && host.keepFormOpenOn?.() && !host.ownWriteAwaitingRedraw?.()) new Notice(OUTSIDE_CLOSE_NOTICE);
		});
	}

	/**
	 * SC-662: the pinned sidebar's in-place refresh with a block that CHANGED outside (`SidebarPanel`; an unchanged block never gets here).
	 * Windows over the card close first without saving (their callbacks hold the model that is about to be replaced: an Apply from them could only
	 * overwrite the outside change, or go to an object nobody serializes), whatever their close handler scheduled is dropped, the card is rebuilt
	 * from the new model, and the user is told (the SC-608 Notice, focus to the control that opened the window: `finishOutsideRefresh`).
	 */
	async refreshFromOutside(model: M): Promise<void> {
		const closed = this.closeWindowsForOutsideEdit();
		if (closed) this.discardPendingWrite();
		await this.update(model);
		if (closed) finishOutsideRefresh(this.rootEl, closed, this.controlFocusRules?.());
	}

	/**
	 * SC-519: write this view's pending edit NOW (the debounce is skipped) and resolve once it and
	 * any write already in flight have settled. Resolves true when every one of them landed. It is the
	 * view's own write, so the host treats it like the debounced one (SC-509 `fromView`). Resolves at
	 * once, true, when nothing is pending.
	 */
	async settlePendingWrite(): Promise<boolean> {
		this.flushPersist();
		const results = await Promise.all([...this.writesInFlight]);
		return results.every(Boolean);
	}

	/**
	 * SC-519: run `open` (a form editor opening) with the card's content already on disk. The form reads
	 * the block's body when it opens, so while an in-card edit is still waiting out its debounce the form
	 * would start from the body before that edit and its Save would undo it. With nothing pending this
	 * calls `open` synchronously (no delay, no write). With a write pending it flushes it, waits, then
	 * calls `open`; a second request meanwhile is dropped (one form), and nothing opens if the view
	 * unloaded in the meantime. If the flushed write fails, `open` still runs and reads whatever body the
	 * host still holds. A write the host drops because the block changed on disk shows the host's dropped-write
	 * Notice; a disk failure (a read-only note) or a write rejected before it starts shows no Notice, only a
	 * console error, and with the former the host body can already be ahead of the disk (SC-524).
	 */
	openAfterPendingWrite(open: () => void): void {
		if (!this.hasPendingWrite()) {
			open();
			return;
		}
		if (this.formOpenWaiting) return;
		this.formOpenWaiting = true;
		void this.settlePendingWrite().then(() => {
			this.formOpenWaiting = false;
			if (!this.unloaded) open();
		});
	}

	/** The window this view lives in (popout-safe timer/document access). */
	protected get win(): Window {
		return this.rootEl.ownerDocument.defaultView as Window;
	}

	// ---------------------------------------------------------------- internals

	/** Performs (or no-ops) the actual write; shared by the debounce timer and the
	 *  mandatory onunload flush. Resolves every persist() call coalesced into this
	 *  round with the same write result. */
	private flushPersist(): void {
		if (!this.persistScheduled) return;
		this.persistScheduled = false;
		if (this.persistTimer !== undefined) {
			this.win.clearTimeout(this.persistTimer);
			this.persistTimer = undefined;
		}
		const waiters = this.persistWaiters;
		this.persistWaiters = [];
		// persist() only ever sets persistScheduled after confirming this.serialize is
		// set, so it is guaranteed defined here.
		const yaml = this.serialize!(this.model);
		this.lastWritten = yaml;
		this.persistInFlight++;
		let settled = false;
		const settle = (): void => {
			if (settled) return;
			settled = true;
			this.persistInFlight--;
		};
		// SC-282 r2 (LOW-2) — replaceSource can REJECT, not just resolve false: a write
		// already scheduled by the debounce timer above can still be in flight when its
		// backing file is deleted out from under it (e.g. SidebarBlockHost's underlying
		// vault.process throwing ENOENT on the now-missing path — confirmed in real
		// Obsidian, and pre-existing at c524fd2 for the reading-mode host too; SC-282's
		// delete-follows-note behavior just makes it easy to trigger via the sidebar's
		// unload-triggered flush). Without this .catch, that rejection went unhandled and
		// every `persist()` caller coalesced into this flush round never resolved at all.
		// A resolved `false` here is exactly what replaceSource itself already returns for
		// every OTHER "couldn't write" case (`!canPersist`, block not found) — this only
		// makes the rejecting case behave the same way as those already-handled ones.
		const write = this.cx.host
			// SC-509: the view's own write. Marked so the host treats the rebuild/echo it causes as this
			// view's (adopt / swallow); a write that does not carry the mark (the edit form) re-renders.
			.replaceSource(yaml, { fromView: true })
			.then((ok) => {
				settle();
				for (const resolve of waiters) resolve(ok);
				return ok;
			})
			.catch((error: unknown) => {
				settle();
				// SC-282 r2 re-review (LOW-B) — the plain `.catch` above (LOW-2) turned every
				// write failure silent: no unhandled rejection AND no console output, so the
				// callers' own try/catch + console.error wrappers around persist() (e.g.
				// montage/view.ts, initiative/view.ts, negotiation/view.ts) never fire either,
				// because persist() now RESOLVES instead of rejecting. An EACCES/EBUSY/full-
				// disk failure left the panel showing the new value while the disk kept the
				// old one, with no trace anywhere. Logging here restores that one diagnostic
				// without reintroducing the unhandled-rejection crash LOW-2 fixed — waiters
				// still resolve `false`, same as every other "couldn't write" outcome.
				console.error('Draw Steel Elements: block write failed', error);
				for (const resolve of waiters) resolve(false);
				return false;
			});
		this.writesInFlight.add(write);
		void write.then(() => this.writesInFlight.delete(write));
	}

	addChild<T extends Component>(child: T): T {
		this.ownedChildren.push(child);
		return super.addChild(child);
	}

	removeChild<T extends Component>(child: T): T {
		const index = this.ownedChildren.indexOf(child);
		if (index >= 0) this.ownedChildren.splice(index, 1);
		return super.removeChild(child);
	}

	/**
	 * Tear down exactly the children THIS view added (via addChild) without touching
	 * rootEl or the view itself. `protected` (not `private`) so a subclass that owns a
	 * finer-grained re-render than the default update() — e.g. DisplayCardView's
	 * theme-conditional branch swap (SC-100) — can reuse the same owned-children
	 * bookkeeping instead of re-deriving it.
	 */
	protected unloadOwnedChildren(): void {
		for (const child of this.ownedChildren.slice()) {
			this.removeChild(child);
		}
	}
}

// ---------------------------------------------------------------------------------
// HeroPanel<S> / PanelHost (D7 OD-7, Task 1): RELOCATED to framework/kit/HeroPanel.ts
// (the D7 spec's file layout puts the contract in the kit, alongside the panel cores
// that implement it). Re-exported here so the pre-existing import path
// (`from '.../framework/view'`; see test/dom/framework/element-view.test.ts) keeps
// resolving to the exact same class/interface — zero behavior change.
export { HeroPanel } from './kit/HeroPanel';
export type { PanelHost } from './kit/HeroPanel';
