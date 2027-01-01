// F1 §3.2 / §3.4 — RenderMode + the BlockHost mode-adapter seam.
//
// BlockHost is the single boundary between "a rendered DSE element" and "where it is
// mounted" (reading-mode note, Live Preview editor, or — additively, D8 — a sidebar
// panel). ReadingModeBlockHost mounts note blocks, in reading view and in Live Preview;
// SidebarBlockHost mounts the sidebar panel. The edit form and the settings tab build
// their own preview hosts.
import type { Component } from 'obsidian';

/**
 * Which surface a DSE element is currently mounted in.
 *
 * F1 spec §3.2 defines `"reading" | "live-preview"`; `"sidebar"` is an additive member
 * reserved for D8 — no BlockHost implements it in F1. Declared here (rather than the
 * not-yet-built framework/context.ts, where §3.2 places RenderContext.mode) because
 * BlockHost.mode is this union's primary producer.
 */
export type RenderMode = 'reading' | 'live-preview' | 'sidebar';

/** Position/identity of an addressable fenced block within its source document. */
export interface BlockInfo {
	/**
	 * Alias actually used in the document, e.g. "ds-stam". Never the element's
	 * canonical language — see ReadingModeBlockHost's alias-preservation contract
	 * (F1 §3.4 construction notes; fixes legacy CB-5).
	 */
	language: string;
	/** Fence line (the opening ` ```<language> ` or `~~~<language>` line), inclusive. */
	lineStart: number;
	/** Closing fence line, inclusive. */
	lineEnd: number;
}

/**
 * SC-552: where a block was, at one moment: the note text a line number refers to and the block's opening-fence line in it.
 * A later write maps the line through whatever the note has become (`mapLine`, lineMap.ts) and writes the block it lands on, so
 * it reaches the block that was pinned even after Obsidian handed the pinned block's rendered element to an identical twin.
 */
export interface BlockPin {
	readonly text: string;
	readonly lineStart: number;
}

/** GH #381: a block to write to later, by an Undo or by a window's Apply (`BlockHost.holdBlock`). Only the host reads it. */
export interface HeldBlock {
	/** Where the block was. */
	readonly pin: BlockPin;
	/** What it held. A later write is refused when the block holds something else by then. */
	readonly body: string;
}

/**
 * The mode adapter: the single seam between an ElementView and where/how it is
 * mounted and persisted. RenderContext.host (F1 §3.2) is always one of these.
 */
/** What a `replaceSource` call can say about the write (see BlockHost.replaceSource). */
export interface BlockWriteOptions {
	/** SC-509: true only for the mounted view's own debounced write. */
	fromView?: boolean;
	/** SC-552: place the write at this pinned block (`BlockHost.pinPosition`) when it can still be found; else as without a pin. */
	pin?: BlockPin | null;
	/** SC-552: with a `pin`, a pin that cannot be placed means NO write (the "changed on disk first" Notice) instead of the fallback.
	 *  SC-556: every block edit form's Save passes it (the form's own block was edited or deleted from outside while it was open);
	 *  the view's own debounced write does not (it keeps the fallback, except SC-480: not into a block with an identical twin). */
	pinOnly?: boolean;
	/** SC-662: the sidebar's block edit form writes strictly: this is the block body the form opened from, and the write is refused (the
	 *  "changed on disk first" Notice) when the note's block is something else by then. The Reading-view host ignores it (it has `pin`). */
	expectBody?: string;
	/** GH #381: write this block and no other, though the card is drawn on another one by now, or gone (`BlockHost.hasLeft`). `pin` and `pinOnly` are ignored with
	 *  it, and what the host knows of the card's own block stays as it is. */
	held?: HeldBlock;
}

export interface BlockHost {
	readonly mode: RenderMode;
	/** Note path; "" for canvas text nodes (mirrors ctx.sourcePath today). */
	readonly sourcePath: string;
	/** Container the pipeline mounts the element root into. */
	readonly containerEl: HTMLElement;
	/**
	 * Whether replaceSource can possibly succeed here (false: print/export, canvas, a
	 * block nested inside another view's own MarkdownRenderer.render, or any other
	 * non-addressable context — F1 §4.4). Views must render read-only (visible but
	 * inert) when false, instead of attempting a write.
	 * NOT embeds (SC-184 fix round, embed-comment tangent) — an `![[embed]]` re-renders
	 * through Obsidian's own MarkdownRenderer with a real, non-empty sourcePath and a
	 * working getSectionInfo, so it resolves `canPersist === true` and writes through the
	 * same real file every other reading-mode host does (verified live; see SC-184's
	 * decisions ledger). NOT hover popovers either (SC-343 final review — corrected; this
	 * doc previously listed them as non-persistable): measured on Obsidian 1.14.2 (base
	 * and head alike, 2026-09-24), a hover popover's section RESOLVES and a click writes
	 * the correct block, same as any other reading-mode context. Of the cases above, only
	 * canvas has a dedicated quarantine branch in code (`sourcePath === ''`,
	 * ReadingModeBlockHost's `canPersist` getter); print/export and a nested render are
	 * non-persistable because their own hosts report `canPersist === false` (no
	 * addressable section info), not because they hit that branch.
	 *
	 * SC-343: a reading-mode host whose section RESOLVED AT LEAST ONCE stays persistable
	 * after the section goes (e.g. the flush after navigate-away) through its durable
	 * identity; a host whose section never resolved stays read-only for life.
	 */
	readonly canPersist: boolean;
	/**
	 * Tie a Component's lifecycle to this rendered block (reading mode: the
	 * MarkdownRenderChild; Live Preview later: the widget's own lifecycle).
	 * SC-340 (spec §7) amends this for reading mode: the ElementVIEW itself is no longer
	 * tied here — the pipeline owns it through the plugin-scoped ViewRegistry instead
	 * (see ReadingModeBlockHost.ts / viewRegistry.ts), so it can outlive this block's
	 * section (adoption). Per spec §6.1, anything an adopted view depends on that hangs
	 * off the OLD render child is torn down ~50 ms after adoption — so in reading mode a
	 * view adds its OWN auxiliary Components (e.g. a modal or popover it opens) through
	 * `this.addChild`, never `host.addChild`. `host.addChild` remains the right call for
	 * non-reading hosts, and on a reading host only for something meant to die with the
	 * section that no view depends on.
	 */
	addChild<T extends Component>(child: T): T;
	/** Position/identity of the block in its document, when addressable; else null. */
	getBlockInfo(): BlockInfo | null;
	/**
	 * Replace the fenced block's BODY (not the fences) with newSource.
	 * Reading mode: Vault.process (atomic) + section-info line splice, preserving the
	 * fence style/language found live in the document. Live Preview later: a CM6
	 * transaction. Resolves false when `!canPersist` or the block cannot be located at
	 * write time, or when the note's file cannot be written (GH #210: the host then goes back to
	 * the body the note holds, so the next write can land) — never throws. `lastWriteReported`
	 * says whether the user was told why.
	 *
	 * SC-509 — `options.fromView`: true ONLY when the write is the mounted view's own persist
	 * (`ElementView.flushPersist`). Such a write is the view's echo: the Reading-view host hands
	 * the rebuilt section back to that live view (SC-340 adoption) and the sidebar host swallows
	 * the `modify` it causes. Any other writer (the block edit form's Save, the hero's "Edit
	 * definition") leaves it unset: the view does NOT hold that content, so the write must
	 * re-render like an external edit instead of being adopted/swallowed. The default is
	 * deliberately the safe one: an unmarked write costs a fresh render, never a stale card.
	 *
	 * SC-552 — `options.pin`: the block's position taken earlier (`pinPosition`). The Reading-view host maps its line through
	 * whatever was written to the note since and writes THAT block when a block of this host's language still holds the body the host
	 * knows there; otherwise it places the write as before (no pin). `options.pinOnly` removes that fallback (SC-556: the block edit form's Save always does).
	 */
	replaceSource(newSource: string, options?: BlockWriteOptions): Promise<boolean>;
	/**
	 * SC-552 — optional: where the block is drawn right now, as a pin a later `replaceSource(body, { pin })` is placed through. The
	 * block edit form takes it when it opens (before any redraw can hand the host's element to an identical twin). Null when the
	 * block has no addressable position. Only the Reading-view host implements it; the sidebar's panel is its own block.
	 */
	pinPosition?(): BlockPin | null;
	/**
	 * GH #381 — optional: the block this card is on, for something that writes to it later. `saved`: the card's own write has just landed, so the block is
	 * where that write put it, whatever the drawn section still shows. Null when it cannot be told. Only the Reading-view host implements the two; the
	 * sidebar's panel stays on its own block.
	 */
	holdBlock?(saved?: boolean): HeldBlock | null;
	/** GH #381 — optional: is this card now drawn on another block than `held`, or may it be (an identical twin the note cannot tell it from, or the card is gone)? */
	hasLeft?(held: HeldBlock): boolean;
	/**
	 * SC-552 — optional: a Component that outlives this block's rendered section, when a block edit form may stay open past its
	 * view's unload. It is non-null only when Obsidian has thrown the block's element away (the view unloaded because an identical
	 * twin took its text) while the block's note is still shown in some pane, and the plugin is still loaded. The form hangs its own close
	 * on it, so unloading the plugin still closes the form. Null (the note is no longer shown: leaf closed or navigated away; the plugin
	 * is going away): the form closes with its view as it always did.
	 */
	keepFormOpenOn?(): Component | null;
	/**
	 * SC-455 — optional: true when the LAST `replaceSource` call that failed already told the user why
	 * (the host showed its own Notice, or one for the same reason seconds before), false when it landed or failed silently. A caller that adds its
	 * own Notice on a false result (the form editor) skips it when this is true: one Notice per attempt.
	 */
	readonly lastWriteReported?: boolean;
	/**
	 * GH #249 — optional, read-only: true while the block body this host now holds is one its view wrote recently and no rebuild has been handed that
	 * view for it. At a view's unload that means the redraw is the view's own save (Live Preview draws a new view after one), not an outside change.
	 * False while an own write is only waiting or in flight. Only the Reading-view host implements it; without it, an unload is never the own save.
	 */
	ownWriteAwaitingRedraw?(): boolean;
	/** Best-effort stable key for session state (F1 §4.3). Never used for document state. */
	blockKey(): string;
	/**
	 * SC-343 (spec SC-340 §6.5 item 5) — optional. `ElementView.persist()` calls it just
	 * before scheduling a write, so a host that caches the block's position can refresh it
	 * while the section is still live (the write itself may run after the section is gone).
	 */
	notePersistIntent?(): void;
	/**
	 * SC-184 — optional: lets the standard element chrome menu (framework/pipeline.ts)
	 * offer an "Unpin from sidebar" item without knowing anything about
	 * DseSidebarView/SidebarPanel. Only `SidebarBlockHost` implements it (a request to
	 * remove THIS panel); every other host omits it, so the pipeline's gate is simply
	 * "does this host support removal" rather than a mode check duplicated in two files.
	 *
	 * SC-511: `keyboard` is true when the removal came from a keyboard activation (the click had
	 * `MouseEvent.detail === 0`); the sidebar then hands focus to a neighbouring panel instead of
	 * letting it fall to <body>. A pointer press (or no argument) moves nothing.
	 */
	requestRemoval?(keyboard?: boolean): void;
}
