// Plan 09 Task 7 (D2 §3.10) — NegotiationView on the D2 kit. Same orchestration as the
// Plan 05 port (head + reset menu, patience/interest tracker, the two-tab
// argument/learn-more area, motivations/pitfalls details; sub-views under
// src/drawSteelAdmonition/negotiation/), rebuilt so every legacy click-<div> is a real
// control:
//  - the name line -> kit cardHead: the name lives in the NAME SLOT, the kind-noun in
//    the eyebrow — never a baked "Negotiation: " prefix, so an unnamed negotiation
//    heads as plain "Negotiation" with no dangling colon (CB-16);
//  - the settings glyph -> a kit iconButton (labelled, focusable) opening the same
//    Reset menu. The reset closure binds THIS view instance — one view per block on
//    Framework v2, so resetting tracker A can never write tracker B (CB-4; the legacy
//    singleton processor's menu closure hit the last-rendered block);
//  - the two click-div tabs -> kit tabs(): a real tablist (aria-selected, roving
//    tabindex, arrow keys); the active tab persists to cx.session through the kit's
//    SessionPersist accessor at the same (blockKey, 'tab') slot as before (F1 §4.3 /
//    OD-7 — session UI state, never written to the note);
//  - tier rows -> kit powerRollPanel(selectable) inside the argument sub-view;
//  - SC-379: the Patience/Interest standing region is two kit track() radiogroups of
//    numbered seals (PatienceInterestView), and an "ended" band (EndBandView) states the
//    book's three stop conditions. ONE callback, `refreshStanding()`, repaints all of it in
//    place — both tracks, both readouts, the now-tag, the band, `data-ended` on .dse-nt and
//    the argument area's static-roll/Complete state — whenever the standing changes (a seal
//    click, a keyboard move, Complete Argument). Reset rebuilds the whole view as before;
//    the menu's Reset argument (GH #21) clears only the argument in progress, in place.
//
// PERSISTENCE IS UNTOUCHED (byte-compat bar): the NegotiationData model + serialize
// path are exactly the Plan 05 wrappers; sub-views mutate this.model then call the
// injected persist() (debounced write-behind, no-op when !cx.host.canPersist, F1 §4.4)
// — persist() runs only on user mutation, NEVER during render. Ordinary mutations
// update their own DOM in place; the one whole-model change is Reset: resetData() then
// the framework default update() (unload owned children + onMount on the reset model),
// then persist(). Negotiation stays NOT collapsible (no kit mountComponentWrapper).
import { Component, Menu, Notice } from 'obsidian';
import { ElementView } from '@/framework/view';
import { cardHead, iconButton, stampControl, tabs } from '@/framework/kit';
import type { PowerRollTier, RenderMdCallback } from '@/framework/kit';
import { captureControlFocus, restoreControlFocus } from '@/framework/kit/controlFocus';
import type { ControlFocus } from '@/framework/kit/controlFocus';
import { focusControl, isKeyboardClick } from '@/framework/chrome/focusHandoff';
import { handOffAfterOutsideRedraw, normalizeBlockText, publishWindowRoot, rememberFocus, slotOf } from '@/framework/chrome/windowHandoff';
import { ownSaveCarried } from '@/framework/host/livePreviewFocusCarry';
import type { FocusMemory, WindowRootRecord } from '@/framework/chrome/windowHandoff';
import type { RenderContext } from '@/framework/context';
import { NEGOTIATION_FOCUS_FALLBACKS, RESET_LANDING } from './focusRules';
import { NegotiationData } from '@model/NegotiationData';
import { PatienceInterestView } from '@drawSteelAdmonition/negotiation/PatienceInterestView';
import { EndBandView } from '@drawSteelAdmonition/negotiation/EndBandView';
import { MotivationsPitfallsView } from '@drawSteelAdmonition/negotiation/MotivationsPitfallsView';
import { ArgumentView } from '@drawSteelAdmonition/negotiation/ArgumentView';
import { LearnMoreView } from '@drawSteelAdmonition/negotiation/LearnMoreView';

/** SessionStore slot for the active actions tab (F1 §4.3) — unchanged from the Plan 05
 *  port, now round-tripped by the kit tabs' SessionPersist accessor. */
const TAB_SLOT = 'tab';

/** SC-656: the chosen tier, and the card's fingerprint (`NegotiationData.argumentKey`) when it was chosen: handed to the redrawn card, which keeps the tier
 *  only while its own fingerprint is the same (nobody completed or changed the argument meanwhile). */
interface TierCarry {
	tier: PowerRollTier;
	key: string;
}

export class NegotiationView extends ElementView<NegotiationData> {
	/** SC-656 — this view's mark on its root, for the hand-off after an outside redraw (framework/chrome/windowHandoff.ts). */
	private readonly windowRecord: WindowRootRecord = {
		sourcePath: () => this.cx.host.sourcePath,
		content: () => normalizeBlockText((this.cx.host as { lastKnownBody?: string | null }).lastKnownBody) ?? '', // (silent hand-off: never compared)
		live: () => !this.unloading,
		receive: (carry) => this.receiveTier(carry as TierCarry),
	};
	private unloading = false;
	/** SC-656 — what held focus inside the card, and where the card sat; null when focus is not inside it. Read at unload. */
	private focusMemory: (() => FocusMemory | null) | null = null;
	/** SC-656 — what held focus INSIDE the card at the moment the note changed (the vault's `modify`), with the slot then. Reading view unloads the old
	 *  view with its root already out of the document, so this is all it has; a card that scrolled out of the page keeps no claim on a later change. */
	private atChange: FocusMemory | null = null;
	private argument: ArgumentView | null = null;
	/** GH #249 — the options menu while it is open. */
	private optionsMenu: Menu | null = null;

	constructor(cx: RenderContext) {
		super(cx);
		// SC-656: "only when focus was inside that card at the moment of the outside change" (the ruling): taken at the note's modify (the same hook the
		// SC-470 scroll pin uses), which also refreshes the slot. No timer: Reading view unloads the old view only after the new section is drawn (700 ms measured
		// on a slow redraw).
		this.registerEvent(
			this.cx.app.vault.on('modify', (file) => {
				if (file.path === this.cx.host.sourcePath) this.atChange = this.focusNow();
			}),
		);
		// SC-656: the view unloads (an outside edit redrew the block, the note was closed, ...). Live Preview unloads before CodeMirror's DOM update, so the root
		// is still in the document with focus on it: the focus memory (kept while it was inside) has the token and the slot. Reading view has drawn the new
		// section and removed the old root by now: only what the change itself saw counts. The redraw of this view's own save is not an outside one: nothing is
		// handed on when the SC-602 carry armed for this release (Reading view adopts its own write and never unloads here).
		this.register(() => {
			const root = this.rootEl;
			const liveInside = !!root && root.isConnected && root.contains(root.ownerDocument.activeElement);
			this.unloading = true;
			const memory = liveInside ? (this.focusMemory?.() ?? null) : this.atChange;
			this.atChange = null;
			if (!memory || !root || ownSaveCarried(root)) return;
			const tier = this.argument?.chosenTier();
			handOffAfterOutsideRedraw({
				memory,
				own: this.windowRecord,
				oldRoot: root,
				fallbacks: NEGOTIATION_FOCUS_FALLBACKS,
				carry: tier ? ({ tier, key: this.model.argumentKey() } satisfies TierCarry) : undefined,
				owner: this.cx.plugin,
			});
		});
	}

	/** GH #249 — the options menu is outside the card and its items act on THIS view: close it when the card is unloaded (an outside edit redrew it, the note
	 *  was closed), so nothing is chosen for numbers that are gone. Not when this view's own save is what redraws the card (Live Preview): both items still work
	 *  then. An `unload()` override rather than a register() callback, so the host is asked before any of the teardown: flushPersist() writes an edit still in
	 *  its debounce, and that write must not read as the save being redrawn. */
	unload(): void {
		if (!this.cx.host.ownWriteAwaitingRedraw?.()) this.optionsMenu?.hide();
		super.unload();
	}

	private focusNow(): FocusMemory | null {
		const root = this.rootEl;
		if (!root || !root.isConnected) return null;
		const focus = captureControlFocus(root);
		const slot = focus ? slotOf(root, 'negotiation') : null;
		return focus && slot ? { focus, slot } : null;
	}

	/** SC-656 — the redrawn card takes the tier the old one had chosen, only when this card's fingerprint is the old one's. */
	private receiveTier(carry: TierCarry): void {
		if (carry.key === this.model.argumentKey()) this.argument?.chooseTier(carry.tier);
	}

	/** SC-656 — the pinned sidebar refreshes a card for an outside edit in place: it hands THIS view a model other than the one on screen (the view's
	 *  own rebuilds, Reset, pass its own), and the default `update()` empties the card, so focus fell to <body>. Hand it to the same control of the rebuilt
	 *  card, only when it was inside (kit/controlFocus.ts, the card's focus rules). */
	async update(model: NegotiationData): Promise<void> {
		const outside = model !== this.model;
		const focus = outside ? captureControlFocus(this.rootEl) : null;
		const tier = outside ? this.argument?.chosenTier() : null;
		const key = outside ? this.model.argumentKey() : '';
		this.atChange = null; // this refresh IS the change: nothing for a later unload to act on
		await super.update(model);
		if (tier && key === model.argumentKey()) this.argument?.chooseTier(tier); // before focus: Complete is usable again
		restoreControlFocus(this.rootEl, focus, {}, NEGOTIATION_FOCUS_FALLBACKS);
	}

	/** SC-642 — run a write that DISARMS the control a keyboard user pressed (Complete Argument) and keep focus on the card: remember the
	 *  focused control first, hand focus to its fallback right after (kit/controlFocus.ts). Nothing moves when focus was not inside the card. */
	private readonly keepFocus = (write: () => void): void => {
		const focus = captureControlFocus(this.rootEl);
		write();
		if (!restoreControlFocus(this.rootEl, focus, {}, NEGOTIATION_FOCUS_FALLBACKS, { fromDisabled: true })) return;
		// The landing chip can sit above the pane's top edge (a short pane, or Complete scrolled near the top) and the kit focuses without
		// scrolling: bring it into view, and do nothing when it is already visible. This hand-off only; other elements are unchanged.
		(this.rootEl.ownerDocument.activeElement as HTMLElement | null)?.scrollIntoView?.({ block: 'nearest' });
	};

	protected onMount(root: HTMLElement, model: NegotiationData): void {
		// Per-mount listener owner: the reset path rebuilds via the framework default
		// update(), whose unloadOwnedChildren() releases every registration bound here
		// before onMount runs again — nothing accumulates on the view across resets.
		const cycleOwner = this.addChild(new Component());
		// The persist callback injected into the sub-views. persist() itself no-ops
		// (returning false, scheduling nothing) when !cx.host.canPersist (F1 §4.4).
		const persist = (): void => {
			void this.persist();
		};
		// Markdown renders lifecycle-bound to THIS view (ML-1), handed to the kit
		// powerRollPanels inside the tab sub-views.
		const renderMd: RenderMdCallback = (md, el) => this.renderMarkdown(md, el);
		const canPersist = this.cx.host.canPersist;

		const container = root.createDiv({ cls: 'dse-nt' });

		// The one standing-repaint callback (see the header). The sub-views and the band are
		// assigned below, before any user action can reach it.
		let standing: PatienceInterestView | undefined;
		let band: EndBandView | undefined;
		let argument: ArgumentView | undefined;
		const refreshStanding = (): void => {
			const ending = model.ending();
			if (ending === null) container.removeAttribute('data-ended');
			else container.setAttribute('data-ended', ending);
			standing?.refresh();
			band?.refresh();
			argument?.setEnded(ending !== null);
		};

		if (!this.focusMemory) {
			// SC-656: `atChange` describes ONE change and the redraw right behind it. Any user input, or focus leaving the card while it is still in the
			// page, means that redraw is not coming (an edit elsewhere in the note, the card's own adopted write): drop it, so a later re-render cannot use it.
			const doc = root.ownerDocument;
			const drop = (): void => {
				this.atChange = null;
			};
			// SC-656: only input made ELSEWHERE while the card is still in the page says the redraw is not coming. Input inside the card (focus is
			// still where atChange saw it) or while the card is out of the page (the redraw's own gap) is not.
			const dropOnInput = (evt: Event): void => {
				if (root.isConnected && (evt.type === 'wheel' || !root.contains(evt.target as Node | null))) drop(); // (a scroll moves the card away wherever the pointer is)
			};
			for (const type of ['pointerdown', 'keydown', 'wheel'] as const) this.registerDomEvent(doc, type, dropOnInput, { capture: true });
			this.registerDomEvent(root, 'focusout', () =>
				queueMicrotask(() => {
					if (root.isConnected && !root.contains(doc.activeElement)) drop();
				}),
			);
		}
		this.focusMemory ??= rememberFocus(this, root, 'negotiation'); // the root outlives every rebuild: once

		this.buildHead(container, cycleOwner, model);

		standing = new PatienceInterestView(model, persist, refreshStanding, cycleOwner, canPersist);
		band = new EndBandView(model, standing.build(container));

		// The two card-side hooks: Complete Argument spends motivations (cards repaint), and a
		// Spent toggle on a card changes the argument tab's chips + reuse modifier (tab re-syncs).
		let cards: MotivationsPitfallsView | undefined;
		const refreshCards = (): void => cards?.refresh();
		argument = this.buildActions(
			container,
			cycleOwner,
			model,
			persist,
			refreshStanding,
			refreshCards,
			renderMd,
			canPersist,
		);
		this.argument = argument;
		const tabArgument = argument;
		cards = new MotivationsPitfallsView(model, persist, () => tabArgument.sync(), cycleOwner, canPersist);
		cards.build(container);

		refreshStanding(); // first paint: data-ended + the band for an already-ended standing
		publishWindowRoot(root, this.windowRecord); // (after the card is built: a hand-off must not find a card that is still being drawn)
	}

	/** kit cardHead (CB-16) + the Reset options button (write action — canPersist only). */
	private buildHead(container: HTMLElement, owner: Component, model: NegotiationData): void {
		const head = container.createDiv({ cls: 'dse-nt__head' });

		// CB-16: the NAME lives in the name slot; the kind-noun is the eyebrow. Unnamed
		// negotiations promote the noun into the name slot instead — no dangling colon,
		// no doubled "Negotiation / Negotiation".
		const name = model.name?.trim() ?? '';
		cardHead(
			head,
			{
				leftEyebrow: name ? 'Negotiation' : undefined,
				name: name || 'Negotiation',
				// SC-379: the heraldic crest, as on the montage head. Steel-only and decorative
				// (crest.ts: aria-hidden); the narrow container query drops it at sidebar width.
				crest: { icon: 'handshake', size: 'lg' },
				level: 2,
			},
			owner,
		);

		// The menu's items (Reset negotiation, Reset argument) are write actions, so it is gated on canPersist
		// (F1 §4.4: read-only surfaces render without dead-end write affordances).
		if (!this.cx.host.canPersist) return;

		const menu = iconButton(
			head,
			{
				icon: 'more-vertical',
				label: 'Negotiation options',
				variant: 'ghost',
				control: 'negotiation.menu',
				onClick: (event: MouseEvent) => {
					// SC-639: was focus inside the card as the menu OPENED? Asked now rather than when Reset is chosen: opening it does not move DOM
					// focus today (the button keeps it, measured), but an engine or Obsidian version that did would make the later question null. Null here:
					// focus was on the page or elsewhere, and a Reset then pulls nothing in.
					const focusAtOpen = captureControlFocus(this.rootEl);
					// (a cast, not instanceof: a popout window has its own HTMLElement class)
					const button = event.currentTarget as HTMLElement | null;
					const byKeyboard = button !== null && isKeyboardClick(event);
					const m = new Menu();
					this.optionsMenu = m;
					const handBack = byKeyboard ? this.handBackFromEditor(button) : null;
					m.onHide(() => {
						if (this.optionsMenu === m) this.optionsMenu = null; // GH #249
						handBack?.();
					});
					m.addItem((item) => {
						item
							.setTitle('Reset negotiation')
							.setIcon('rotate-ccw')
							// CB-4: bound to THIS view instance (one per block) — never a
							// shared processor field.
							.onClick(() => void this.resetNegotiation(focusAtOpen));
						// SC-439: the menu is Obsidian's native Menu, outside the card. Its item's own node
						// (`MenuItem.dom`, a runtime field the typings leave out) carries the control id so the
						// e2e driver can address it; attribute only, and a no-op where the field is absent.
						const itemEl = (item as unknown as { dom?: HTMLElement }).dom;
						if (itemEl) stampControl(itemEl, 'negotiation.menu.reset');
					});
					// GH #21: clear the argument in progress (chips, modifiers, chosen tier) without resolving it, in place.
					m.addItem((item) => {
						item
							.setTitle('Reset argument')
							.setIcon('eraser')
							.onClick(() => this.argument?.resetArgument());
						const itemEl = (item as unknown as { dom?: HTMLElement }).dom;
						if (itemEl) stampControl(itemEl, 'negotiation.menu.reset-argument');
					});
					// SC-648: a click raised by Enter / Space has no pointer (clientX / clientY are 0), so
					// showAtMouseEvent would put the menu in the window's top-left corner. Anchor it under the
					// button's left edge instead, in the button's own document (sidebar / popout windows). No `width`:
					// without `overlap: true`, Obsidian moves the menu that far right of `x`, off the button. A mouse click keeps the pointer.
					if (byKeyboard) {
						const rect = button.getBoundingClientRect();
						m.showAtPosition({ x: rect.left, y: rect.bottom }, button.ownerDocument);
					} else {
						m.showAtMouseEvent(event);
					}
				},
			},
			owner,
		);
		menu.buttonEl.addClass('dse-nt__menu');
	}

	/** GH #248: in Live Preview, Obsidian's menu gives focus to the note's editor as it closes, not back to the button it was opened from with
	 *  the keyboard. Watches for a press in that editor, and returns what to run when the menu hides: the button takes focus back only when focus ended up in the editor that holds the
	 *  card. Not after such a press: a click in the note's text closes the menu too, and then the editor is where the user went.
	 *  Known limit: a card redrawn under the open menu (its own save landed) has a new button, and focus stays in the editor. */
	private handBackFromEditor(button: HTMLElement): (() => void) | null {
		const editor = button.closest<HTMLElement>('.cm-content'); // CodeMirror's text area
		if (!editor) return null; // Reading view, the sidebar: the button keeps focus
		const pane = editor.closest('.cm-editor') ?? editor; // with the margins and the space below the text
		const doc = button.ownerDocument;
		let pressed = false;
		const onPress = (event: Event): void => {
			if (pane.contains(event.target as Node)) pressed = true;
		};
		doc.addEventListener('pointerdown', onPress, true);
		return () => {
			// Obsidian may move focus before or after it reports the close: look one task later
			doc.defaultView?.setTimeout(() => {
				doc.removeEventListener('pointerdown', onPress, true);
				if (!pressed && doc.activeElement === editor && editor.contains(button)) focusControl(button);
			}, 0);
		};
	}

	/** Reset = the one whole-model change: mutate, rebuild through the framework default
	 *  update() (unload owned children + onMount on the reset model), then persist.
	 *  Rebuild/persist failures are caught and logged — never left as unhandled
	 *  rejections.
	 *
	 *  SC-639: the rebuild throws away the node a keyboard user opened the menu from. `focusAtOpen` says focus was inside the card when the menu opened
	 *  (null: it was not, and nothing is pulled in); it goes to the NEW card's options button, the control the user came from, whichever control of
	 *  the card held it (a mouse press on the button moves no focus, so a seal can be the one). Handed back BEFORE persist(): in Live Preview the write
	 *  redraws the widget, and the SC-602 carry hands on whatever holds focus at that moment.
	 *
	 *  GH #249: "reset" is said only once the write reports success, and only while the card still holds the model that was reset (the pinned sidebar can replace
	 *  it meanwhile). A failed write says nothing here: the host may show "not saved" (rate limited per note), or only log the error. */
	private async resetNegotiation(focusAtOpen: ControlFocus | null): Promise<void> {
		const model = this.model;
		model.resetData();
		try {
			await this.update(this.model);
			if (focusAtOpen) restoreControlFocus(this.rootEl, { family: RESET_LANDING, nth: 0, ring: focusAtOpen.ring }, {}, NEGOTIATION_FOCUS_FALLBACKS);
			if ((await this.persist()) && !this.undoIsStale(model)) new Notice('Negotiation reset to initial state');
		} catch (error) {
			console.error('Draw Steel Elements: negotiation reset failed', error);
		}
	}

	/** The two-tab actions area on kit tabs(). Both tab bodies mount up front (legacy
	 *  parity); switching is the kit's hidden-attribute panel swap. */
	private buildActions(
		container: HTMLElement,
		owner: Component,
		model: NegotiationData,
		persist: () => void,
		refreshStanding: () => void,
		refreshCards: () => void,
		renderMd: RenderMdCallback,
		canPersist: boolean,
	): ArgumentView {
		const handle = tabs(
			container,
			{
				tabs: [
					{ id: 'argument', label: 'Make an Argument', icon: 'message-circle', control: 'negotiation.tab.argument' },
					{ id: 'learn-more', label: 'Learn Motivation/Pitfall', icon: 'help-circle', control: 'negotiation.tab.learn-more' },
				],
				control: 'negotiation.tablist',
				// Legacy default; a session-remembered selection (same blockKey/slot as
				// the Plan 05 port) wins inside the kit.
				selected: 'argument',
				persist: { session: this.cx.session, blockKey: this.cx.host.blockKey(), slot: TAB_SLOT },
			},
			owner,
		);
		handle.rootEl.addClass('dse-nt__actions');

		const argument = new ArgumentView(model, persist, refreshStanding, refreshCards, owner, renderMd, canPersist, this.keepFocus);
		argument.build(handle.panels['argument']);
		new LearnMoreView(owner, renderMd).build(handle.panels['learn-more']);
		return argument;
	}
}
