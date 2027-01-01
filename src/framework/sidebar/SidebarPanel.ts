// D8 Task 2 (spec §1.4/§1.6) — SidebarPanel: one mounted element + its SidebarBlockHost.
// A Component so it attaches to DseSidebarView's lifecycle (Component cascade: closing the
// leaf, or removePanel, tears the host + mounted ElementView down together).
//
// mount() drives the SAME ElementPipeline.run() the reading-mode markdown post-processor
// calls (registerFrameworkElements.ts) — no forked render logic, per spec §1's "reuses F1
// views unchanged (mode-agnostic)" guardrail.
import { Component, Notice, TFile } from 'obsidian';
import type { App, Plugin } from 'obsidian';
import { focusControl, isKeyboardClick } from '../chrome/focusHandoff';
import { OUTSIDE_CLOSE_NOTICE } from '../chrome/windowHandoff';
import { iconButton } from '../kit/iconButton';
import type { ElementPipeline } from '../pipeline';
import { applyReservedKeys, prepareModel } from '../pipeline';
import type { PreparedModel } from '../pipeline';
import type { ElementRegistry } from '../registry';
import type { ReferenceService } from '../seams/refs';
import type { PreferenceStore } from '../seams/prefs';
import type { ValidationService } from '../validation';
import { ElementView } from '../view';
import { SidebarBlockHost } from '../host/SidebarBlockHost';
import type { SidebarPanelState } from './DseSidebarView';

export interface SidebarPanelDeps {
	app: App;
	plugin: Plugin;
	pipeline: ElementPipeline;
	registry: ElementRegistry;
	/** D8 Task 3 (spec §1.6) — optional; see DseSidebarServices's field doc (the same
	 *  bundle DseSidebarView threads through unchanged). All three of refs/validation/
	 *  prefs must be present for handleExternalChange's in-place refresh fast path
	 *  (review round 1, finding #1/#2): prepareModel() needs prefs to pop the reserved
	 *  `prefs:` key, same as ElementPipeline.run() does. */
	refs?: ReferenceService;
	validation?: ValidationService;
	prefs?: PreferenceStore;
}

export class SidebarPanel extends Component {
	private host: SidebarBlockHost | null = null;
	private panelEl: HTMLElement | null = null;
	/** SC-184 — the mounted element's own render root, i.e. the SidebarBlockHost's
	 *  containerEl. Separate from `panelEl` now that the panel also carries a header
	 *  (renderHeader) outside the pipeline's own DOM. */
	private bodyEl: HTMLElement | null = null;
	/** SC-282 — the header's note-name link, captured so `handleFileRenamed` can refresh
	 *  its text/title/aria-label after a rename without re-rendering the whole header
	 *  (the element label doesn't change on a rename, only the note it points at). */
	private noteLinkEl: HTMLAnchorElement | null = null;

	constructor(
		private readonly deps: SidebarPanelDeps,
		readonly state: SidebarPanelState,
		/** SC-184 — wired by DseSidebarView.mountPanel to `() =>
		 *  this.removePanel(panel)`. Backs both the chrome menu's "Unpin from sidebar"
		 *  item (via SidebarBlockHost.requestRemoval) and the degrade card's "Remove
		 *  panel" dismiss button (renderUnavailable) — one removal path, two entry
		 *  points. */
		private readonly onRemoveRequested: (keyboard?: boolean) => void,
	) {
		super();
	}

	/** Resolves the def, builds the SidebarBlockHost, and drives the existing
	 *  parse -> validate -> resolve refs -> create view -> mount pipeline against the
	 *  anchored block's current body. Renders the read-only "not addressable" degrade
	 *  card (F1 §4.4 / spec §1.5) instead when the def is unknown, the backing note is
	 *  missing, or the anchored block can't currently be found. */
	/**
	 * SC-153 — bring an ALREADY-mounted panel to the user's attention, for the case where
	 * they pinned a block that is pinned already (`DseSidebarView.addPanel`). Without this
	 * the second press looks like nothing happened when the panel is scrolled out of view.
	 * Deliberately does not re-render: the panel is already live and, for the encounter
	 * builder's refresh path, its host's own change listener has already picked up the new
	 * body. `scrollIntoView` is guarded because jsdom does not implement it.
	 */
	reveal(): void {
		this.panelEl?.scrollIntoView?.({ block: 'nearest' });
	}

	/** Is keyboard focus inside this panel right now? (SC-511: read BEFORE the panel is removed.) */
	holdsFocus(): boolean {
		const active = this.panelEl?.ownerDocument.activeElement;
		return !!active && !!this.panelEl?.contains(active);
	}

	/**
	 * SC-511 -- hand keyboard focus to this panel after a neighbour was removed: its header note link, the panel's first
	 * always-visible control; if that is gone, the first focusable control that is not in the hover-revealed chrome panel
	 * (`.dse-chrome`: a ring on a hidden control cannot be seen). True when focus really landed.
	 */
	focusEntry(): boolean {
		if (focusControl(this.noteLinkEl)) return true;
		const first = Array.from(
			this.panelEl?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])') ?? [],
		).find((el) => !el.closest('.dse-chrome'));
		return focusControl(first);
	}

	/**
	 * SC-153 FIX ROUND 1 — does this panel's backing block still exist in the note?
	 * `DseSidebarView.evictOrphanedSiblings` uses it to clear debris left when the user
	 * deletes a pinned block and then pins its replacement.
	 *
	 * Re-reads the note through the host rather than trusting the cached content: the whole
	 * point is to run right after someone else changed the file, and the host's vault
	 * "modify" listener is not guaranteed to have landed yet (it may not have fired at all
	 * in a synthetic host). `refresh()` is safe to call again — its listener registration is
	 * guarded — and re-priming the cache is exactly what a panel about to be judged stale
	 * should do anyway.
	 *
	 * Returns TRUE (keep the panel) whenever the answer is not a definite "gone": an
	 * unmounted panel has no host yet, and a read failure is not evidence of deletion.
	 */
	async stillAddressable(): Promise<boolean> {
		if (!this.host) return true;
		try {
			await this.host.refresh();
		} catch {
			return true;
		}
		return this.host.getBlockInfo() !== null;
	}

	/**
	 * SC-282 (D1) — this panel's note was renamed or moved (including via a parent-folder
	 * rename); `DseSidebarView`'s vault "rename" listener calls this with the note's NEW
	 * path once it has matched this panel by its OLD one. Rewrites the persisted
	 * `filePath` (so a future re-pin of the same block — `DseSidebarView.addPanel`'s
	 * `samePanelTarget` dedupe — still recognizes it, and so a restart's `setState`
	 * resolves the right file instead of reproducing the "Note not found" card this
	 * ticket exists to eliminate), refreshes the header's note link, and re-points the
	 * host at a freshly resolved `TFile` for the new path.
	 *
	 * Deliberately does NOT touch `bodyEl` or re-run the pipeline: a rename does not
	 * change the note's TEXT, so the mounted element (and any live state inside it — an
	 * encounter's combat state, an initiative roster, ...) is left completely alone. This
	 * is the cheapest correct fix and the one the brief's "no in-flight corruption"
	 * requirement asks for: nothing about the rendered element has any business changing
	 * just because the note it lives in moved.
	 */
	handleFileRenamed(newFilePath: string): void {
		this.state.filePath = newFilePath;
		this.updateHeaderNoteLink();
		if (!this.host) return; // never mounted a host (e.g. unknown-element degrade) — path-only update above is all there is to do
		const file = this.deps.app.vault.getAbstractFileByPath(newFilePath);
		// SC-282 r2 (LOW-3 fix) — a miss here is the NORMAL case for a folder rename, not a
		// rare one: real Obsidian fires the folder's own "rename" event BEFORE re-keying
		// any descendant file's vault entry/`.path` (confirmed in real Obsidian 1.14.2 —
		// SC-282 r1 review, RN-2), so `newFilePath` (computed from the folder event alone,
		// via `renamedPanelPath`'s prefix match) legitimately doesn't resolve yet at the
		// moment THIS call runs. It is harmless every time: Obsidian keeps a TFile's
		// identity stable across a rename and mutates its `.path` in place, so the very
		// next per-child "rename" event updates the SAME `TFile` this host's `backingFile`
		// already points at — `rebindPath` never actually needed to run for a folder
		// rename to end up correct. It stays here as defense in depth (a direct FILE
		// rename's `file` argument IS already the fresh TFile and always resolves; a vault
		// implementation that does NOT preserve identity across a folder move — our own
		// jest mock's `FakeVault.rename` included — needs this rebind to be correct at
		// all), left alone on a miss rather than degrading: the host keeps its previous
		// (still-valid-until-the-next-event) `backingFile`.
		if (file instanceof TFile) this.host.rebindPath(file);
	}

	async mount(container: HTMLElement): Promise<void> {
		this.panelEl = container.createDiv({ cls: 'dse-sidebar__panel' });
		this.renderHeader();
		this.bodyEl = this.panelEl.createDiv({ cls: 'dse-sidebar__panel-body' });

		const def = this.deps.registry.get(this.state.alias);
		if (!def) {
			this.renderUnavailable(`Unknown Draw Steel element "${this.state.alias}".`);
			return;
		}

		const backingFile = this.deps.app.vault.getAbstractFileByPath(this.state.filePath);
		if (!(backingFile instanceof TFile)) {
			this.renderUnavailable(`Note not found: ${this.state.filePath}`);
			return;
		}

		const host = new SidebarBlockHost(
			this.deps.plugin,
			backingFile,
			this.state.alias,
			this.state.anchorId,
			this.state.body ?? null,
			this.bodyEl,
			this,
			(body) => this.queueExternalChange(body),
			() => this.handleAnchorLost(),
			this.onRemoveRequested,
		);
		this.host = host;
		await host.refresh();
		if (host.ownerUnloaded) return; // GH #144: this panel was removed meanwhile (a second `setState`, say)

		const body = host.currentBody();
		if (body === null) {
			this.renderUnavailable('Backing block not found — re-link this panel from the note.');
			return;
		}

		// SC-184 fix round (LOW-1) — the success path: mount() can run more than once on
		// the same `panelEl` (handleAnchorLost's degrade can fire, then a later external
		// edit relocates the block and handleExternalChange remounts through the pipeline
		// again), and `renderUnavailable` stamps this attribute on the OUTER panel, not
		// `bodyEl` — so a plain `bodyEl.empty()` never cleared it. Clearing it here (and in
		// handleExternalChange's own remount branch below) is what lets a recovered panel
		// stop being treated as unavailable.
		this.panelEl.removeAttribute('data-dse-sidebar-unavailable');
		host.adoptViewBody(body); // SC-662: what the view is about to load
		await this.deps.pipeline.run(def, body, host);
	}

	/**
	 * SC-184 (item 3) — element label + source note name, always rendered regardless of
	 * whether the block below mounts successfully or degrades: this is what lets a stack
	 * of panels (including a "note not found" card) be told apart at all. The note name is
	 * a real link (`workspace.openLinkText`) rather than plain text — cheap, and it turns
	 * the header into a way BACK to the source note, not just a label.
	 */
	private renderHeader(): void {
		if (!this.panelEl) return;
		const def = this.deps.registry.get(this.state.alias);
		const header = this.panelEl.createDiv({ cls: 'dse-sidebar__panel-header' });
		header.createSpan({ cls: 'dse-sidebar__panel-label', text: def?.name ?? this.state.alias });
		const noteLink = header.createEl('a', {
			cls: 'dse-sidebar__panel-note',
			text: this.noteBasename(),
			href: '#',
		});
		noteLink.setAttribute('title', this.state.filePath);
		noteLink.setAttribute('aria-label', `Open ${this.state.filePath}`);
		this.registerDomEvent(noteLink, 'click', (event) => {
			event.preventDefault();
			// Reads `this.state.filePath` live at click time (not a captured value), so this
			// still opens the RIGHT note after a rename even if updateHeaderNoteLink's own
			// display refresh were somehow skipped.
			void this.deps.app.workspace.openLinkText(this.state.filePath, '', false);
		});
		this.noteLinkEl = noteLink;
	}

	/** SC-282 — re-stamps the header's note-name link after `handleFileRenamed` rewrites
	 *  `state.filePath`. The click handler above already reads `state.filePath` live
	 *  through its closure; only the static text/title/aria-label set at render time need
	 *  updating here. */
	private updateHeaderNoteLink(): void {
		if (!this.noteLinkEl) return;
		this.noteLinkEl.textContent = this.noteBasename();
		this.noteLinkEl.setAttribute('title', this.state.filePath);
		this.noteLinkEl.setAttribute('aria-label', `Open ${this.state.filePath}`);
	}

	/** The backing note's display name: the real TFile's basename when it still exists,
	 *  else a best-effort derivation from the persisted path (a "note not found" panel
	 *  should still show SOMETHING recognisable in its header). */
	private noteBasename(): string {
		const file = this.deps.app.vault.getAbstractFileByPath(this.state.filePath);
		if (file instanceof TFile) return file.basename;
		const last = this.state.filePath.split('/').pop() ?? this.state.filePath;
		return last.replace(/\.md$/i, '');
	}

	onunload(): void {
		this.panelEl?.remove();
	}

	/**
	 * spec §1.6: an external edit to the same note (e.g. the block also visible in a
	 * side-by-side markdown view) hands the changed body here. F1's ElementView.update()
	 * (the onUpdate in-place path) IS the target — the sidebar is spec'd as "the first
	 * real consumer of onUpdate" — via prepareModel() (pipeline.ts, shared with
	 * ElementPipeline.run() as of review round 1 finding #2), which runs the pipeline's
	 * exact parse -> pop `prefs:` -> validate -> resolveRefs slice to get a fresh model
	 * without going through step 6 (create-view-and-mount). host.lastMountedChild
	 * (SidebarBlockHost's handle on whatever the pipeline last addChild'd) is the same
	 * ElementView instance the pipeline mounted; calling .update(model) on it directly
	 * leaves its rootEl — `[data-dse-element="<id>"]` — untouched (ElementView.update()'s
	 * default path only empties/rebuilds the root's CHILDREN, never the root itself),
	 * which is what makes this an in-place refresh and not a remount.
	 *
	 * Falls back to the pipeline's full unload-and-remount (the original behavior) when
	 * the fast path isn't available: refs/validation/prefs weren't all threaded in (D8
	 * Task 2 callers/tests that don't care about live refresh), nothing is currently
	 * mounted (e.g. the panel was previously degraded), the panel is currently flagged
	 * unavailable (SC-288 r2 LOW-2, below — closes a race this doc's own history didn't
	 * originally cover), or prepareModel() throws (schema drift, a dangling ref, ...) —
	 * in which case the pipeline's own error card is the correct outcome, not something
	 * to swallow silently here.
	 *
	 * GH #251: the block's reserved keys (`prefs:`, the collapse keys) are re-applied too (`applyReservedKeys`, and its finisher once the view
	 * has the new model), since the view is kept.
	 *
	 * SC-662 -- a refresh may not lose data, so (in this order): a block equal to what the view last loaded or wrote does nothing;
	 * otherwise the view's own pending saves are settled first, including any started during that wait (the host refuses them if the
	 * block changed on disk first), the windows over the card close without saving what they staged (`ElementView.refreshFromOutside`), the
	 * card is rebuilt, and the user is told.
	 * Changes are handled one at a time, in order (`queueExternalChange`).
	 */
	private async handleExternalChange(body: string): Promise<void> {
		if (!this.host || !this.bodyEl) return;
		const def = this.deps.registry.get(this.state.alias);
		if (!def) return;
		const host = this.host;

		// SC-662 (b): the block is what the view last loaded or wrote (an edit elsewhere in the note, another card's write, the vault
		// announcing the view's own write again): nothing to refresh. The card stays as it is: its windows stay open and write into the live
		// model, a save waiting out its debounce is written on time. Decided HERE, one change at a time (`queueExternalChange`), against what
		// the previous change left the view showing.
		if (body === host.loadedBody) return;

		const { refs, validation, prefs } = this.deps;
		const previous = host.lastMountedChild;
		const view = previous instanceof ElementView ? previous : null;

		// The block changed. SC-288 r2 (LOW-2) -- the fast path also requires the panel not be flagged unavailable. forgetMountedChild
		// (handleAnchorLost / the remount branch below) closes the common stale-reference window, but a rarer race survives it: a recovery remount
		// can still be awaiting inside this.deps.pipeline.run() when a SECOND anchor-loss lands mid-flight. handleAnchorLost sees nothing
		// addChild'd yet, degrades correctly, and empties bodyEl -- but when the in-flight pipeline.run() THEN resumes and addChild's its view,
		// host.lastMountedChild becomes a live, loaded ElementView whose rootEl was never attached, while the panel shows the degrade card.
		// Without this gate the fast path would .update() that detached view on the next valid change and the degrade card would never clear.
		let prepared: PreparedModel<unknown> | null = null;
		if (view && refs && validation && prefs && !this.panelEl?.hasAttribute('data-dse-sidebar-unavailable')) {
			try {
				// spec §1.6: prepareModel() (pipeline.ts) is the pipeline's exact parse -> pop `prefs:` -> validate -> resolveRefs slice, without
				// create-view-and-mount; ElementView.update() is the in-place target. A throw (schema drift, a dangling ref, ...) falls through
				// to the full remount below: the pipeline's own error card is the correct outcome, not something to swallow here.
				prepared = await prepareModel(def, body, { prefs, refs, validation, sourcePath: host.sourcePath });
			} catch {
				prepared = null;
			}
		}

		// SC-662 (a): the view's own save that is still waiting out its debounce is written NOW, against the block it was made from, before
		// anything replaces its model. If the block changed on disk first the host refuses it (the Notice a Reading-view card shows for the
		// same sequence, and the outside edit stays); if the change was elsewhere in the note this point is not reached for the block.
		// GH #374: repeated until no write is pending. The card stays live during a slow save, so another press can start a second save from the
		// same old model. If that one ran after `adoptViewBody` below, the host would accept it and it would overwrite the outside edit.
		if (view) {
			do {
				await view.settlePendingWrite();
			} while (host.lastMountedChild === view && view.hasPendingWrite());
		}

		// The block can be deleted (handleAnchorLost runs outside the queue, and forgets the view) while the settle above was waiting: the
		// view this change was prepared for is then gone, and adopting this body would make the block that comes back (an editor undo of the
		// delete) look unchanged, leaving the panel on its degrade card. (A view that is still the mounted one on a panel flagged unavailable
		// is the SC-288 race: that one goes on to the remount below.)
		if (view && host.lastMountedChild !== view) return;
		if (host.ownerUnloaded) return; // GH #144: the panel was removed during one of the waits

		// No write is pending now, and nothing awaits between here and the rebuild: the view is not given the chance to schedule another
		// write against the old block.
		if (view && prepared && prepared.model !== null) {
			host.adoptViewBody(body);
			// SC-652 / GH #251: the reserved keys the block has NOW (look, fold, and the lines the next write must keep). SC-662: only after the
			// view's own pending saves were settled (above), which belong to the block as it was and must serialize with the old ones.
			const finishReservedKeys = applyReservedKeys(view, prepared);
			try {
				await view.refreshFromOutside(prepared.model);
				finishReservedKeys(); // a view that kept a window open did not rebuild the card: a changed collapse key still has to reach it
				return;
			} catch {
				if (host.ownerUnloaded) return;
				// Fall through to the full remount below.
			}
		}

		// SC-662 (c), the remount branch: the windows over the old card close WITHOUT saving (their close handlers would otherwise persist their
		// staged state into the replaced model), and what they scheduled is dropped before the view unloads (its mandatory flush).
		const closed = view?.closeWindowsForOutsideEdit() ?? null;
		if (closed) view?.discardPendingWrite();
		host.adoptViewBody(body);
		if (previous) this.removeChild(previous);
		// SC-288 — forget it too, not just remove it: `lastMountedChild` is what the fast
		// path above checks on the NEXT external change, and a stale reference there is
		// exactly what let a degraded panel take that fast path against an already-removed
		// view (see forgetMountedChild's own doc).
		host.forgetMountedChild();
		this.bodyEl.empty();
		// SC-184 fix round (LOW-1) — this remount branch runs whether or not the panel was
		// PREVIOUSLY showing a degrade card (e.g. handleAnchorLost fired earlier, then this
		// external edit relocated the block); `bodyEl.empty()` above only clears the degrade
		// card's DOM, never the attribute `renderUnavailable` stamped on the outer `panelEl`.
		this.panelEl?.removeAttribute('data-dse-sidebar-unavailable');
		await this.deps.pipeline.run(def, body, host);
		if (closed) new Notice(OUTSIDE_CLOSE_NOTICE);
	}

	/** SC-662: outside changes are handled one at a time, in the order they arrived: each one is judged against what the one before it left
	 *  the view showing (and waits for that one's write), so two quick edits can never be applied out of order. */
	private externalChanges: Promise<void> = Promise.resolve();
	private queueExternalChange(body: string): void {
		this.externalChanges = this.externalChanges.then(() => this.handleExternalChange(body)).catch((error: unknown) => console.error('Draw Steel Elements: sidebar refresh failed', error));
	}

	/**
	 * Safety net (spec §1.6 / review finding #1, HIGH): SidebarBlockHost calls this the
	 * moment ITS OWN write (persist() -> replaceSource()) discovers the anchored block is
	 * gone — which the self-echo guard would otherwise hide forever, since a self-write
	 * never fires handleExternalChange above. Tears down whatever's currently mounted (same
	 * as handleExternalChange) and renders the SAME "backing block not found" degrade card
	 * mount() itself shows when the block can't be located up front — never a silent,
	 * permanently-broken save.
	 */
	private handleAnchorLost(): void {
		if (!this.host || !this.bodyEl) return;
		const previous = this.host.lastMountedChild;
		if (previous) this.removeChild(previous);
		// SC-288 — the root cause of the "degraded panel never recovers" bug: without this,
		// `lastMountedChild` kept pointing at the just-removed view, so the next valid
		// external change's fast path (handleExternalChange, above) would call `.update()`
		// on it instead of remounting through the pipeline (see forgetMountedChild's doc).
		this.host.forgetMountedChild();
		this.host.adoptViewBody(null); // SC-662: the degrade card shows no block, so any block that comes back is news (never skipped as "unchanged")
		this.renderUnavailable('Backing block not found — re-link this panel from the note.');
	}

	/**
	 * SC-184 (item 7) — every degrade card (unknown element, note not found, backing
	 * block not found) now offers a "Remove panel" button, reusing the exact same
	 * removal path item 1's chrome menu "Unpin" uses (`onRemoveRequested`, threaded from
	 * DseSidebarView.mountPanel). Before this a degraded panel was permanent debris: it
	 * has no chrome menu of its own (nothing mounted through the pipeline to hang one
	 * off), so the header's plain label was the only thing on it a user could act on.
	 */
	private renderUnavailable(message: string): void {
		if (!this.bodyEl || !this.panelEl) return;
		this.bodyEl.empty();
		// On the OUTER panel (not bodyEl): the header stays visible above the degrade card,
		// and this is the attribute existing tests/CSS hooks already key off of.
		this.panelEl.setAttribute('data-dse-sidebar-unavailable', 'true');
		const card = this.bodyEl.createDiv({ cls: 'dse-error-card' });
		card.createDiv({ cls: 'dse-error-card-title', text: 'Draw Steel: panel unavailable' });
		card.createDiv({ cls: 'dse-error-card-message', text: message });
		// SC-184 fix round (MEDIUM-3) — `.dse-sidebar__panel-dismiss` is a placement hook
		// only (styles-source.css's sidebar-chrome section): before this the button had no
		// class of its own and rendered as an unlabeled square block sitting alone on its
		// own line, readable only by hovering for the `aria-label` tooltip.
		const dismiss = iconButton(
			card,
			{
				icon: 'x',
				label: 'Remove panel',
				variant: 'ghost',
				onClick: (evt) => this.onRemoveRequested(isKeyboardClick(evt)),
			},
			this,
		);
		dismiss.buttonEl.addClass('dse-sidebar__panel-dismiss');
	}
}
