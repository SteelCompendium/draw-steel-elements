// D8 Task 2 (spec §1.4) — SidebarBlockHost: the third concrete BlockHost. Satisfies the
// exact F1 BlockHost interface (BlockHost.ts) but is backed by a *file + durable anchor*
// (anchor.ts) rather than a live MarkdownPostProcessorContext — the property that makes it
// a "running-session tool": it addresses `backingFile` directly by path, so a mounted panel
// keeps persisting correctly no matter which note is focused in the editor.
//
// Mechanically this mirrors ReadingModeBlockHost's replaceSource EXACTLY (atomic
// Vault.process; re-parse the fence run + language from the LIVE content at write time;
// splice exactly the located line range; preserve fence chars + alias) — see that file's
// header for the CB-3/CB-5 correctness rationale this inherits verbatim. The two
// differences: (1) block identity comes from findAnchoredBlock (anchor.ts), not
// ctx.getSectionInfo; (2) getBlockInfo()/canPersist need to be SYNCHRONOUS (F1 BlockHost
// contract) but the only way to know "is the anchored block still there" is to read the
// vault, which is async. Resolved the same way reading-mode gets its snapshot for free
// from Obsidian's own section-info cache: SidebarBlockHost keeps a private cachedContent
// string that mount-time priming (refresh(), called once by SidebarPanel right after
// construction — NOT part of the BlockHost interface) and the live vault.on("modify")
// listener below both keep fresh. getBlockInfo()/canPersist read that cache synchronously;
// nothing here ever awaits inside a BlockHost interface member.
//
// FORMER GAP (FIXED, workspace FOLLOWUPS #26): a block's `_dse_anchor: <id>` line only
// round-trips through a persisted element's serialize() if that element's parse() preserves
// it. The sidebar-relevant elements DO: initiative (the canonical sidebar element — proven
// by sidebarInitiative.test.ts's anchor-preservation assertion), all four D8 trackers
// (encounter/montage/project/party), and (D7 Task 10, plan-18 spec §5) `ds-hero` — its
// raw-TEXT `defnRaw` splice (elements/hero/model.ts) carries the anchor through independently
// of the typed `defn`/`state` model, proven by heroInSidebar.test.ts. The three remaining
// class-based persisted models — counter (`@model/Counter`), negotiation
// (`@model/NegotiationData`), and stamina-bar (`@model/StaminaBar`) — used fixed-arity
// constructors that dropped unknown keys; each now carries an optional `_dse_anchor`
// passthrough field (appended last, assigned last) per D8 spec §1.5's own convention, so
// all persisted elements now round-trip the anchor. The safety net below is kept
// regardless (defense in depth for any FUTURE persisted element that forgets the
// passthrough): replaceSource notices a canPersist true->false flip immediately (the
// self-echo guard means the normal external-modify path would never catch it — see
// replaceSource's inline comment) and calls onAnchorLost, which SidebarPanel wires to the
// same read-only degrade card handleExternalChange's "block vanished" path already
// renders — so the failure is surfaced right away instead of edits silently no-op'ing
// forever.
//
// SEPARATE GAP, FOUND AND FIXED (D7 Task 10): the anchor line also has to survive SCHEMA
// VALIDATION, not just parse()/serialize() — any element whose schema sets
// `additionalProperties: false` at the document root (hero/resource/tokens/roll/surges/
// conditions) would hard-fail AJV on the unrecognized `_dse_anchor` key the moment it was
// FIRST sent to the sidebar, before parse() ever runs. Fixed in `framework/pipeline.ts`'s
// `prepareModel` (`dataForSchemaValidation`) — see that function's own doc.
import type { Component, Plugin, TFile } from 'obsidian';
import type { BlockHost, BlockInfo, RenderMode } from './BlockHost';
import { findAnchoredBlock, findFenceByBody, listFences } from '../sidebar/anchor';
import { notifyDroppedWrite, notifyFailedWrite } from './droppedWriteNotice';
import { blockBodyLines, replaceFenceBlock } from './fenceLine';
import { splitLines } from './lineEnding';

/** Extracts the body text (lines strictly between the fences) at `info` from `content`.
 *  SC-453: always LF-joined (a CRLF note's `\r` terminators are dropped), so what the element
 *  parses — and what the self-echo guard compares — never depends on the note's line ending.
 *  SC-455: and prefix-free — a block inside a callout is parsed without its `> `.
 *  SC-460: lines are Obsidian's (a lone CR is a break), so `info`'s positions are in the numbering `locate` returns. */
function extractBody(content: string, info: BlockInfo): string {
	return blockBodyLines(splitLines(content), info.lineStart, info.lineEnd).join('\n');
}

export class SidebarBlockHost implements BlockHost {
	readonly mode: RenderMode = 'sidebar';

	/** Last-known whole-note content, synchronously readable — see file header. Null
	 *  until the first refresh()/write; getBlockInfo()/canPersist treat null as
	 *  "unknown yet" (not addressable), same as "block not found". */
	private cachedContent: string | null = null;

	/** Self-echo guard (spec §1.6): the exact body this host itself last wrote. A
	 *  vault "modify" that reads back this same body is our own write echoing through
	 *  the vault event, not an external edit — suppressed so the sidebar doesn't loop.
	 *  SC-288 r2 (MEDIUM-1) — cleared by notifyAnchorLost: once the block is gone, this
	 *  recorded body no longer reflects anything on screen, so a later reappearance of
	 *  that exact text (e.g. an editor undo) must NOT be treated as our own echo. */
	private lastWritten: string | null = null;

	/** SC-662: the block body the MOUNTED VIEW last loaded from the note or wrote to it (null: not known yet, or lost with the block). Set by
	 *  `SidebarPanel` (`adoptViewBody`: at mount, and when it refreshes the view) and by this host's own view writes (`replaceSource`).
	 *  Two uses: a refresh whose block is this body has nothing to refresh (the panel's skip), and a write the VIEW makes while the note's block is
	 *  no longer this body (the card was not refreshed yet) is refused, as a Reading-view card refuses a write whose block changed on disk first
	 *  (SC-343) - it would overwrite the outside edit with a model that never saw it. */
	private viewBody: string | null = null;

	/** The Component pipeline.run() last handed to addChild (== the mounted
	 *  ElementView, since the pipeline calls addChild exactly once per render). Not part
	 *  of the BlockHost interface — SidebarPanel reads it to unload the previous view
	 *  before remounting on an external change, since pipeline.run() has no other way to
	 *  hand back what it mounted. SC-288 r2 (INFO-1) — SidebarPanel also calls
	 *  forgetMountedChild() right after it removes this child (handleAnchorLost, and
	 *  handleExternalChange's remount branch), so this does not stay pointed at a
	 *  Component SidebarPanel has already torn down. That is not the same claim as "null
	 *  whenever nothing is visibly mounted" — see forgetMountedChild's own doc for the
	 *  narrower race that claim doesn't survive. */
	private mountedChild: Component | null = null;

	/** Guards registerModifyListener so it only ever runs once, even if refresh() were
	 *  ever called again — see that method's doc. */
	private listenerRegistered = false;

	/** GH #144: set when the owning panel unloads. A read of the note still pending then must register and draw nothing. */
	private unloaded = false;

	/** D8 Task 3: idempotency guard for notifyAnchorLost (see that method) — the block
	 *  becoming unaddressable can be discovered from TWO places that can both fire for
	 *  the SAME loss (replaceSource's own post-write check, AND that same write's
	 *  Vault.process call auto-emitting "modify", which re-enters here via
	 *  handleExternalModify) — without this flag that's a guaranteed double-notify on
	 *  every self-write anchor drop, on top of a true external deletion re-notifying on
	 *  every subsequent unrelated "modify" while the block stays gone. */
	private anchorLostNotified = false;

	/** SC-282 r2 (LOW-1) — `blockKey()`'s value, captured ONCE here at construction from
	 *  the ORIGINAL `backingFile.path`, not read live off the (now-mutable, `rebindPath`-
	 *  able) `backingFile` field. Several callers capture this key once and keep writing
	 *  session-only state under it for the life of the mount (chrome collapse state,
	 *  tab/collapsible selection, montage/negotiation/hero/initiative persist objects);
	 *  others read it live on every access. Either way, a key that changed out from under
	 *  a rename would either split that in-memory state across two keys (the capture-once
	 *  callers) or silently lose it (the read-live callers) for a plugin-authored session
	 *  identity a rename has no business disturbing — the anchor (or, for a strict-body
	 *  block, the bound body) is already the durable identity; the path was never meant to
	 *  be part of it, it just always happened to be stable before this ticket. */
	private readonly sessionKey: string;

	constructor(
		private readonly plugin: Plugin,
		/** SC-282 — not `readonly`: a vault rename/move (including via a parent-folder
		 *  rename) re-points this at a fresh TFile via `rebindPath`, below. Deliberately
		 *  never assumed to be the SAME object instance across a rename — real Obsidian
		 *  happens to keep a TFile's identity stable and just mutates its `.path`, but
		 *  relying on that would silently break against a test vault (or a future
		 *  Obsidian) that doesn't. */
		private backingFile: TFile,
		private readonly alias: string,
		private readonly anchorId: string | null,
		/** SC-158 — the bound body, for a `strictBody` element whose block carries no
		 *  anchor. Mutable: getBlockInfo re-binds it when a single-block note's body was
		 *  edited, and replaceSource keeps it current after a self-write. */
		private boundBody: string | null,
		readonly containerEl: HTMLElement,
		private readonly owner: Component,
		private readonly onExternalChange: (body: string) => void,
		private readonly onAnchorLost: () => void,
		/** SC-184 — wired by SidebarPanel to `DseSidebarView.removePanel(this panel)`.
		 *  Backs the optional `BlockHost.requestRemoval` seam so the chrome menu's
		 *  "Unpin from sidebar" item (pipeline.ts) can remove exactly this panel without
		 *  the pipeline knowing DseSidebarView exists. */
		private readonly onRemoveRequested: (keyboard?: boolean) => void,
	) {
		this.sessionKey = `${backingFile.path}::${alias}::${anchorId}`;
		owner.register(() => { this.unloaded = true; });
		// Deliberately does NOT register the vault listener here — see registerModifyListener,
		// called from refresh() instead (review finding #5, MEDIUM: a listener live before the
		// initial cachedContent priming read resolves can fire handleExternalModify -> the
		// panel's onExternalChange -> a full pipeline.run() remount BEFORE mount()'s own first
		// pipeline.run() has run, racing two mounts into the same panelEl).
	}

	/** Not part of BlockHost — see `unloaded`. */
	get ownerUnloaded(): boolean {
		return this.unloaded;
	}

	get sourcePath(): string {
		return this.backingFile.path;
	}

	get canPersist(): boolean {
		return this.getBlockInfo() !== null;
	}

	addChild<T extends Component>(child: T): T {
		this.mountedChild = child;
		return this.owner.addChild(child);
	}

	getBlockInfo(): BlockInfo | null {
		if (this.cachedContent === null) return null;
		return this.locate(this.cachedContent);
	}

	/**
	 * SC-158 — THE one "where is my block in this content" answer, so the four callers
	 * (getBlockInfo, currentBody, applyFreshContent, replaceSource) can never disagree
	 * about identity. Anchored elements are unchanged: scan for the stamped id.
	 */
	private locate(content: string): BlockInfo | null {
		if (this.anchorId !== null) return findAnchoredBlock(content, this.alias, this.anchorId);
		return this.findUnanchoredBlock(content);
	}

	/**
	 * SC-158 — block identity for a `strictBody` element, which is never stamped with an
	 * `_dse_anchor` (that stamp is what corrupted `ds-scc` blocks) and therefore has no id
	 * to scan for. The body IS the identity:
	 *
	 *  1. the fence of this alias whose body matches the one we bound to — exact, and
	 *     immune to line drift anywhere else in the note, which is the property the anchor
	 *     mechanism exists to provide;
	 *  2. failing that, IF the note has exactly one block of this alias, re-bind to it.
	 *     That is the common note, and it means editing the code in a pinned block updates
	 *     the panel instead of silently unbinding it. With two or more candidates there is
	 *     no safe guess, so the panel degrades through the existing "block vanished" path
	 *     rather than binding to the wrong one.
	 */
	private findUnanchoredBlock(content: string): BlockInfo | null {
		if (this.boundBody !== null) {
			const exact = findFenceByBody(content, this.alias, this.boundBody);
			if (exact) return exact;
		}
		const fences = listFences(content, this.alias);
		if (fences.length !== 1) return null;
		this.boundBody = extractBody(content, fences[0]);
		return fences[0];
	}

	/** Not part of BlockHost — the sidebar's analogue of reading-mode's getSectionInfo
	 *  snapshot. Must be awaited once by the caller (SidebarPanel.mount) right after
	 *  construction, before canPersist/getBlockInfo/currentBody are relied on: the
	 *  constructor can't itself await a vault read, so this is the one explicit priming
	 *  step that seeds cachedContent for the first time. Also the point at which the vault
	 *  "modify" listener goes live (see registerModifyListener) — deliberately AFTER the
	 *  priming read resolves, not before (review finding #5). */
	async refresh(): Promise<void> {
		const content = await this.plugin.app.vault.cachedRead(this.backingFile);
		this.applyFreshContent(content, false);
		this.registerModifyListener();
	}

	/** Registers the live vault.on("modify") listener, scoped to `owner` (the SidebarPanel)
	 *  — cleanup must be scoped to THIS panel's lifecycle (torn down on removePanel), not the
	 *  whole plugin's unload; a plugin-scoped registration would leak one live listener per
	 *  note-modify per panel for as long as the plugin stays loaded, even after the panel
	 *  closes. Called once, from the end of refresh() (the guard makes a second call, or one after the panel unloaded, a no-op):
	 *  registering only once the initial cachedContent priming read has resolved closes the
	 *  double-mount race a synchronous, constructor-time registration would otherwise open
	 *  (review finding #5, MEDIUM) — a genuine external modify landing in that window would
	 *  otherwise fire onExternalChange -> a full remount through the panel BEFORE mount()'s
	 *  own first pipeline.run() has even happened. */
	private registerModifyListener(): void {
		if (this.listenerRegistered || this.unloaded) return; // GH #144: what an unloaded panel registers is never removed
		this.listenerRegistered = true;
		this.owner.registerEvent(
			this.plugin.app.vault.on('modify', (file) => {
				if (file.path !== this.backingFile.path) return;
				void this.handleExternalModify();
			}),
		);
	}

	/** Not part of BlockHost — extracts the anchored block's current body text (between
	 *  the fences) from the cached content, or null when not found/not primed yet. Lets
	 *  SidebarPanel get the initial render body without a second vault read. */
	currentBody(): string | null {
		if (this.cachedContent === null) return null;
		const info = this.locate(this.cachedContent);
		return info ? extractBody(this.cachedContent, info) : null;
	}

	/** Not part of BlockHost — the Component the pipeline last mounted via addChild (see
	 *  the field doc above). */
	get lastMountedChild(): Component | null {
		return this.mountedChild;
	}

	/** SC-662 -- see `viewBody`. */
	get loadedBody(): string | null {
		return this.viewBody;
	}

	/** SC-662 -- the mounted view now shows `body` (mount, or a refresh). Also forgets the own-write echo record: it describes a body the view no
	 *  longer shows, and a later outside edit back to exactly that text must not be taken for an echo. */
	adoptViewBody(body: string | null): void {
		this.viewBody = body;
		this.lastWritten = null;
	}

	/**
	 * SC-288 — the forget half of `lastMountedChild`: `addChild` records whatever the
	 * pipeline last mounted, but nothing ever cleared that record when SidebarPanel tore
	 * the mounted child down itself (`removeChild(previous)`, both in `handleAnchorLost`
	 * and `handleExternalChange`'s remount branch). Left stale, `lastMountedChild` kept
	 * pointing at an unloaded, detached ElementView — so the NEXT valid external change
	 * saw `previous instanceof ElementView` still true and took the in-place `.update()`
	 * fast path against that dead view instead of falling through to a pipeline remount,
	 * and a degraded panel could never recover. SidebarPanel calls this at every site that
	 * removes the mounted child, so `lastMountedChild` does not outlive a child
	 * SidebarPanel has already removed.
	 *
	 * SC-288 r2 (INFO-1) — that is narrower than "null exactly when nothing is currently
	 * mounted": review round 1's LOW-2 found a race this method alone does not close. A
	 * remount's `pipeline.run()` can still be awaiting (e.g. mid ref-resolution) when a
	 * SECOND anchor-loss lands and `handleAnchorLost` runs — at that moment nothing has
	 * been `addChild`'d yet, so there is nothing here to forget, and the degrade card
	 * renders (emptying `bodyEl`). When the in-flight `pipeline.run()` then resumes and
	 * finally `addChild`'s its view, `lastMountedChild` becomes a live, loaded
	 * ElementView whose rootEl was never attached to the (already-emptied) DOM, even
	 * though the panel is showing the degrade card. Closing that window is
	 * SidebarPanel.handleExternalChange's job (its fast-path condition also checks the
	 * panel's `data-dse-sidebar-unavailable` attribute, not just this field), not this
	 * method's.
	 */
	forgetMountedChild(): void {
		this.mountedChild = null;
	}

	/**
	 * SC-282 (D1) — the note this host reads/writes was renamed or moved. `SidebarPanel`
	 * calls this right after rewriting its own persisted `filePath`, handing back a FRESH
	 * `TFile` for the new path (see the constructor param's own doc for why this never
	 * assumes it's the same object the constructor received). A rename does not touch the
	 * note's TEXT, so `cachedContent`/`lastWritten`/`anchorLostNotified` all stay exactly
	 * as they were — nothing here re-reads the vault. The live `vault.on('modify', ...)`
	 * listener registered by `registerModifyListener` reads `this.backingFile.path` fresh
	 * on every event (not a value captured at registration time), so it starts matching
	 * the NEW path the instant this assignment lands; no re-registration is needed.
	 */
	rebindPath(newFile: TFile): void {
		this.backingFile = newFile;
	}

	/** SC-455: whether the last failed `replaceSource` already showed the user a Notice (BlockHost.lastWriteReported). */
	private reported = false;
	get lastWriteReported(): boolean {
		return this.reported;
	}

	async replaceSource(newSource: string, options?: { fromView?: boolean; expectBody?: string }): Promise<boolean> {
		this.reported = false;
		if (!this.canPersist) return false;

		let wrote = false;
		let lost = false;
		let finalContent: string | null = null;
		/** GH #210: puts back what this host knew of its block before this write, when the disk then fails the write. */
		let undo = (): void => {};
		const change = (content: string): string => {
			// SC-158: locate against the LIVE content the same way getBlockInfo does — by
			// anchor, or by body for a strict-body element (which has none).
			const info = this.locate(content);
			if (!info) {
				lost = true; // block moved/vanished under us: abort, don't corrupt — and say so (SC-455)
				return content;
			}
			// SC-662: the view's own write is a serialization of a model that began as `viewBody`. If the block in the note is something else now,
			// somebody edited it and this card has not been refreshed yet (or the refresh dropped this write on purpose): refused with the same
			// Notice, never written over their edit.
			if (options?.fromView === true && this.viewBody !== null && extractBody(content, info) !== this.viewBody) {
				lost = true;
				return content;
			}
			// SC-662: the block edit form's Save is strict the way Reading view's `pinOnly` is: it is a rewrite of the body the form opened
			// from, so a block that was edited since is refused (the Notice, the form stays open), never overwritten.
			if (options?.expectBody !== undefined && extractBody(content, info) !== options.expectBody) {
				lost = true;
				return content;
			}

			// SC-453: the splice re-emits the block in the note's own line ending.
			// SC-455: and with the block's own quote/callout prefix on every line it writes.
			const next = replaceFenceBlock(content, info.lineStart, info.lineEnd, newSource);
			if (next === null) {
				lost = true;
				return content;
			}
			const { boundBody, lastWritten, viewBody } = this;
			// SC-158: a strict-body element is addressed BY its body, so our own write has
			// to move the binding with it or the very next lookup misses. (No shipped
			// strict-body element persists — ds-scc is shape:"static" — so this is
			// defense in depth for a future one, and it costs one assignment.)
			if (this.anchorId === null) this.boundBody = newSource;
			// Self-echo record (SC-453): what a read-back of the block we just wrote will yield —
			// extractBody's view of `next`, not `newSource` itself — so it matches whatever the note's
			// line ending did to the text (CRLF terminators dropped, a lone CR before the close fence
			// dropped). Set here, in the callback, so it is in place before Obsidian emits `modify`.
			// SC-460: where that block ends is read back from the bytes written, not counted from `newSource` -
			// a body ending in a lone CR joins the close fence's LF into one CRLF break and is a line shorter.
			this.lastWritten = extractBody(
				next,
				this.locate(next) ?? {
					language: info.language,
					lineStart: info.lineStart,
					lineEnd: info.lineStart + splitLines(newSource).length + 1,
				},
			);
			// SC-509: the record above makes `applyFreshContent` swallow the `modify` as the view's own
			// echo, which is only true when the VIEW wrote. The block edit form writes through this same
			// host, but the mounted view does not hold that content: clear the record so the change
			// reaches `SidebarPanel.handleExternalChange` and the panel redraws like for an external edit.
			if (options?.fromView !== true) this.lastWritten = null;
			else this.viewBody = this.lastWritten; // SC-662: what the view wrote is what it holds now
			const now = { boundBody: this.boundBody, lastWritten: this.lastWritten, viewBody: this.viewBody };
			undo = () => {
				// Not when the block was lost or drawn again meanwhile: what this host knows is then newer than this write.
				if (this.boundBody === now.boundBody && this.lastWritten === now.lastWritten && this.viewBody === now.viewBody) {
					this.boundBody = boundBody;
					this.lastWritten = lastWritten;
					this.viewBody = viewBody;
				}
			};
			wrote = true;
			finalContent = next;
			return finalContent;
		};
		try {
			await this.plugin.app.vault.process(this.backingFile, change);
		} catch (error) {
			// GH #210: the disk failed it, so the note still holds the block as it was: go on from that body. Left on the new one, every
			// later write of this card was refused as "changed on disk first".
			undo();
			notifyFailedWrite(this.backingFile.path, this.backingFile.basename, error, Date.now(), options?.fromView !== true);
			this.reported = true;
			return false;
		}

		if (wrote && finalContent !== null) {
			this.cachedContent = finalContent;
			// Safety net (review finding #1, HIGH): the self-echo guard (lastWritten, above)
			// deliberately suppresses onExternalChange for our OWN write — but that means if
			// THIS write's serialized body dropped the `_dse_anchor` line (a persisted
			// element's model not yet passing the anchor field through — the passthrough
			// gap flagged in this file's header), nothing else will ever notice the block
			// became unaddressable. replaceSource only reaches this branch when canPersist
			// was true a moment ago (the early return above) and the write itself is atomic
			// (no await inside the Vault.process callback, so nothing external could have
			// raced it) — so `getBlockInfo() === null` here can only mean OUR write just
			// dropped the anchor. Tell the panel immediately, rather than leaving every
			// subsequent interaction silently failing to save forever.
			if (this.getBlockInfo() === null) this.notifyAnchorLost();
		}
		// SC-455: a write that could not land is never silent — the same "not saved" Notice the
		// reading-mode host shows when its block changed on disk first.
		if (lost) {
			notifyDroppedWrite(this.backingFile.path, this.backingFile.basename, Date.now(), options?.fromView !== true); // SC-556: a form's Save is never rate limited
			this.reported = true;
		}
		return wrote;
	}

	blockKey(): string {
		return this.sessionKey;
	}

	/** SC-184 — BlockHost's optional removal seam; delegates straight to whatever
	 *  SidebarPanel wired in (there is exactly one panel per host, so no identity to
	 *  disambiguate here). */
	requestRemoval(keyboard?: boolean): void {
		this.onRemoveRequested(keyboard);
	}

	private async handleExternalModify(): Promise<void> {
		const content = await this.plugin.app.vault.cachedRead(this.backingFile);
		if (this.unloaded) return;
		this.applyFreshContent(content, true);
	}

	/**
	 * D8 Task 3: the single, GUARDED entry point to onAnchorLost — see
	 * anchorLostNotified's field doc for why a guard is required (both call sites of
	 * "the block is unaddressable" can otherwise fire for the exact same loss: this
	 * write's own post-write check above, AND that same write's Vault.process call
	 * auto-emitting "modify", which re-enters applyFreshContent via
	 * handleExternalModify). No-ops after the first call until the block is found
	 * addressable again (applyFreshContent's "found" branch resets the flag), so a
	 * genuinely NEW loss (block re-added, then deleted again) still notifies.
	 */
	private notifyAnchorLost(): void {
		if (this.anchorLostNotified) return;
		this.anchorLostNotified = true;
		// SC-288 r2 (MEDIUM-1) — `lastWritten` is now stale: it recorded this host's own
		// persisted body, but once the block is gone nothing on screen reflects it any
		// more. Left set, the single most common recovery action — an editor undo (Ctrl+Z)
		// right after a panel write — restores the note to exactly `lastWritten`, and
		// applyFreshContent's self-echo check below would then treat that restore as our
		// own write echoing through the vault and swallow it silently: the panel stayed on
		// "Backing block not found" even though the block was valid again, recovering only
		// on some LATER, DIFFERENT edit. Once the block is lost, ANY content that
		// reappears is an external event by definition — clearing this here is what makes
		// the very next applyFreshContent("found") call treat it as one.
		this.lastWritten = null;
		this.viewBody = null; // SC-662: nothing on screen reflects the block any more either
		this.onAnchorLost();
	}

	private applyFreshContent(content: string, notify: boolean): void {
		this.cachedContent = content;
		if (!notify) return;

		const info = this.locate(content);
		if (!info) {
			// D8 Task 3 fix: an EXTERNAL edit (user deletes the block, or edits it out
			// from under the panel) that leaves the anchor unfindable used to update
			// cachedContent (so canPersist/getBlockInfo were internally correct) but
			// never told the panel — the mounted view stayed on-screen, fully
			// interactive, silently no-op'ing every write forever (persist() already
			// resolves false when !canPersist, but nothing ever surfaced that to the
			// user). onAnchorLost is the same "block vanished" signal replaceSource's
			// self-write safety net (see that method) already uses to drive
			// SidebarPanel to the read-only degrade card — reusing it here closes the
			// external-edit half of the same gap: ANY path that discovers the block is
			// gone degrades the panel immediately, not just our own write.
			this.notifyAnchorLost();
			return;
		}
		this.anchorLostNotified = false; // addressable again — a future loss should re-notify
		const body = extractBody(content, info);
		if (body === this.lastWritten) return; // self-echo: our own write, not an external edit
		this.onExternalChange(body);
	}
}
