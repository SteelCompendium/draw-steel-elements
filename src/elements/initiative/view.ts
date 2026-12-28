// Plan 09 Task 9 (D2 §3.11) — InitiativeView on the D2 kit: the a11y epicenter. The
// Plan 06 port (which transcribed the legacy InitiativeProcessor's nine build/update
// methods) rebuilt so every legacy click-<div> is a REAL, labelled, focus-visible kit
// control, with every color riding the --dse-* tokens (D2 §5 — zero inline color):
//  - the two reset actions -> the element's chrome panel (SC-377, `chromeItems()`);
//  - the turn indicator -> kit iconButton: aria-pressed + [data-taken] (check/dot glyph
//    swap — color is never the sole signal, §4.7);
//  - Malice ± -> the kit stepper (CB-7 FIX at the root: the stepper's render() updates
//    ONLY its value node in place, so the ± buttons can never be wiped the way legacy's
//    maliceContainer.setText wiped the chevrons);
//  - creature grid cells -> real toggle <button>s (aria-pressed + [data-selected] on the
//    --dse-select token) tagged data-instance-key, and the stamina-edit grid-cell sync
//    targets that key (CB-6 FIX — legacy's nth-child(instance.id) lookup hit the wrong
//    cell whenever the instance wasn't also the grid's nth child, e.g. any creature
//    after the first);
//  - stamina numbers -> .dse-init__stamina[data-state="healthy|dying|dead"] (the inline
//    red/green/crimson eviction, SC-5) on real buttons that open the stamina modals;
//  - condition icons -> .dse-cond kit iconButtons riding the T8 validated helpers
//    (applyConditionColor — CSS.supports-gated --dse-condition-color custom property,
//    never el.style.color — and applyConditionEffect's known-vocabulary classes).
//  - D8 Task 9 (spec §7.2): each hero row / enemy detail row gains a per-turn action
//    checklist -> four kit iconButton toggles ([Main][Maneuver][Move][Triggered]) bound to
//    `actor.actions.<slot>`, materialized on the actor only on first toggle (additive-
//    optional). The round display + "Advance round" (full round-boundary transition) sit
//    on the Heroes heading line, and "Reset turns (this round)" (turn-only correction) is
//    a chrome-panel item (SC-377); both drive this checklist's reset via `resetRound()` /
//    `advanceRound()` in `./model` (task-9-review.md HIGH finding: "Reset Round" must stay
//    its own control, distinct from "Advance round").
// The portraits preference (D4 owns the descriptor) arrives on the element root as
// data-dse-portraits via the pipeline's prefs.reflect(); the stylesheet hides
// .dse-init__portrait/.dse-init__cell-portrait when it is "off" — nothing to wire here.
//
// PERSISTENCE IS UNTOUCHED (the byte-compat bar): the model + serialize path are exactly
// the Plan 06 wrappers; every mutation still mutates this.model in place then
// `void this.persist()` (debounced write-behind through host.replaceSource).
//
// UPDATE STRATEGY (preserves the port's mixed approach):
//  - in-place targeted updates stay in-place: turn indicator, stamina text, the malice
//    stepper value, condition-icon container rebuild — immediate feedback; persist()
//    just saves;
//  - mid-level: instance-cell select rebuilds only the detail-row sub-container and
//    repaints cell selection through the kit handles. It writes nothing: which creature is
//    open is view state, kept on the view and in cx.session (GH #200, `shownInstance`);
//  - coarse rebuilds (Reset Round / squad-pool edits from the grid or the detail row) go
//    through rebuildAndPersist(): framework default update() (unload owned children
//    + onMount against this.model), then persist — the negotiation resetNegotiation
//    shape. Reset Encounter is the exception (SC-576): it writes first, then rebuilds from a
//    fresh parse of what it wrote (rebuildFromWrittenReset()).
//
// READ-ONLY (F1 §4.4 — cx.host.canPersist === false, e.g. canvas): the tracker renders
// inert. No write-triggering handler is wired and no dead-end write affordance is built
// — the chrome reset items, malice stepper, add-condition and remove-condition buttons are
// omitted, and turn indicators / cells / stamina render as static state displays (spans,
// not buttons). The pipeline stamps data-dse-readonly + the CSS badge shows "Read-only".
import { Component, Keymap, Notice, TFile, parseYaml, setIcon } from 'obsidian';
import { ElementView } from '@/framework/view';
import { ElementStageError, renderErrorCard } from '@/framework/errorCard';
import type { ErrorStage } from '@/framework/errorCard';
import { MOVING_ATTR } from '@/framework/host/adoptView';
import type { RenderContext } from '@/framework/context';
import type { ChromeMenuItem } from '@/framework/chrome/types';
import {
	collapsible,
	iconButton,
	renderStaminaBar,
	renderStaminaGauge,
	setPressedState,
	staminaState,
	stampControl,
	stepper,
	updateStaminaBar,
	updateStaminaGauge,
	buildConditionIcons as kitBuildConditionIcons,
} from '@/framework/kit';
import type { DseModal, IconButtonHandle, StaminaBarValues, StaminaGaugeOptions } from '@/framework/kit';
import { CONTROL_ATTR } from '@/framework/kit/controlId';
import { captureControlFocus, restoreControlFocus } from '@/framework/kit/controlFocus';
import type { ControlFocus, ControlFamilies } from '@/framework/kit/controlFocus';
import { focusControl, focusIsFree, isKeyboardClick } from '@/framework/chrome/focusHandoff';
import { OUTSIDE_CLOSE_NOTICE, handOffAfterOutsideClose, normalizeBlockText, publishWindowRoot, slotOf } from '@/framework/chrome/windowHandoff';
import type { ReadingModeBlockHost } from '@/framework/host/ReadingModeBlockHost';
import { listFences } from '@/framework/sidebar/anchor';
import type { WindowRootRecord, WindowSlot } from '@/framework/chrome/windowHandoff';
import { ConditionManager } from '@utils/Conditions';
import { Images } from '@utils/Images';
import { StaminaBar } from '@model/StaminaBar';
import { StaminaEditModal, statblockLinkLabel } from '@views/StaminaEditModal';
import type { StatblockLink } from '@views/StaminaEditModal';
import { ResetEncounterModal } from '@views/ResetEncounterModal';
import { ConditionsModal } from '@views/ConditionsModal';
import { MinionStaminaPoolModal, isDrawnSquad, squadLabel } from '@views/MinionStaminaPoolModal';
import { SetMaxStaminaModal } from '@views/SetMaxStaminaModal';
import {
	Creature,
	CreatureInstance,
	EncounterData,
	EnemyGroup,
	Hero,
	advanceRound as advanceRoundModel,
	applyCaptainBonusTransition,
	applyMaliceChange,
	captainOfSquad,
	changeCaptain,
	EMPTY_SQUAD_ACTIONS,
	foldedCaptainStaminaBonus,
	isCaptainDown,
	liveCreatures,
	maliceValueOf,
	minionCreatures,
	minionPoolMaxOf,
	minionPoolOf,
	promoteCaptain,
	refusalOf,
	refusedCreatures,
	relieveCaptain,
	resetEncounter,
	resetRound as resetRoundModel,
	parse as parseModel,
	serialize as serializeModel,
	setMaxStamina,
	squadsOfCaptain,
	staminaNotSetOf,
	statblockFileOf,
} from './model';
import type { ActorActions, MaliceLogEntry, SquadActions } from './model';
import { resolveInitiativeRefs } from './resolveRefs';
import { buildRefusedRow, buildStaminaNotSet } from './stateRows';

/** SC-588: the one control of the tracker that changes id when pressed. Make captain is rebuilt as Relieve captain (and back), so
 *  a keyboard user's focus follows the badge of the same place, not the id it had. */
const FOCUS_FAMILIES: ControlFamilies = { 'init.captain.make': 'init.captain', 'init.captain.relieve': 'init.captain' };

/** SC-614: inside ONE conditions row the remove buttons and the Add Condition button are a single family, in that order (the removes,
 *  then Add). A removal then hands focus to the control that took the focused one's place, and when the last remove button goes, to
 *  Add Condition, the next control of the row, never to <body>. */
const CONDITION_ROW_FAMILIES: ControlFamilies = { 'init.cond.remove': 'init.cond', 'init.cond.add': 'init.cond' };

/** SC-589: what is typed in the Malice quick-add boxes. A per-VIEW draft (never written to the note): `update()` reads it off the live
 *  boxes before the root is emptied, and `buildMaliceQuickAdd` puts it back. `caret` is only set for the box that held focus. */
interface QuickAddDraft {
	amount: string;
	label: string;
	caret?: { field: 'amount' | 'label'; start: number; end: number };
}

/** SC-605: a carried state is `unknown`; this is the only shape the tracker takes. */
function isQuickAddDraft(s: unknown): s is QuickAddDraft {
	if (typeof s !== 'object' || s === null) return false;
	const d = s as Record<string, unknown>;
	if (typeof d.amount !== 'string' || typeof d.label !== 'string') return false;
	if (d.caret === undefined) return true;
	const c = d.caret as Record<string, unknown> | null;
	return !!c && (c.field === 'amount' || c.field === 'label') && typeof c.start === 'number' && typeof c.end === 'number';
}

/** How the tracker names one creature instance ("Ogre #2"). Its roster cell, its detail row and (#240) the
 *  titles of its Stamina and Conditions windows all use it, so a window names the creature the way the row
 *  that opened it does. */
function instanceName(creature: Creature, instance: CreatureInstance): string {
	return `${creature.name} #${instance.id}`;
}

/** GH #200: the session slot (one per block) that holds the roster selection of each enemy group. View state: never in the note. */
const SELECTION_SLOT = 'init.selected';

/** One remembered selection: the creature, by name and place among the group's creatures of that name, and its instance id. */
interface RosterPick {
	creature: string;
	nth: number;
	id: number;
}

/** `item`'s place among the entries of `list` that share its name (GH #200: how a selection addresses a group and a creature, so
 *  adding, moving or removing another entry does not hand it to the wrong one). */
const nthNamed = <T extends { name: string }>(list: T[], item: T): number => list.filter((x) => x.name === item.name).indexOf(item);

const QUICKADD_AMOUNT = 'init.malice.quickadd.amount';
const QUICKADD_LABEL = 'init.malice.quickadd.label';

export class InitiativeView extends ElementView<EncounterData> {
	private readonly conditionManager = new ConditionManager();

	/** The currently OPEN modal from the most recent open, or null once it closes.
	 *  REPLACED (not accumulated) on every open and nulled on close — the view holds
	 *  exactly one pending closer regardless of how many modals were opened
	 *  (stamina-bar's activeModal pattern; never register() per open). */
	private activeModal: DseModal | null = null;

	/** SC-576 — set when the re-parse after Reset Encounter threw: the next `onMount` draws the
	 *  pipeline's error card with it (what a reload of that note draws) instead of the tracker. */
	private loadError: ElementStageError | undefined;

	/** SC-589 — the quick-add draft. On the VIEW, not the per-mount `owner` (released with every rebuild) and not in the model (a
	 *  draft is not note content): it outlives every `update()`, and dies with the view (a remount starts empty). */
	private quickAddDraft: QuickAddDraft = { amount: '', label: '' };

	/** SC-615 — the roster cell a mouse press began on, and whether focus was inside the tracker at that moment (see `recordCellPress`).
	 *  Per press: every pointerdown replaces it, and the cell's click consumes it. */
	private cellPress: { cell: Element; focusInside: boolean } | null = null;

	/** GH #200 — this view's roster selections, keyed by `groupAddress`. Here so every in-place rebuild of the view keeps them, and in
	 *  `cx.session` under the block key for a fresh view of the block (`rememberSelections`). Read from there on first use. */
	private selections: Map<string, RosterPick> | undefined;

	/** GH #200 — repaints one group's open creature from the picks (`syncSameLeaf`): one per group with a roster, reset by every mount. */
	private groupRepaints: Array<() => void> = [];

	/** GH #200 — the workspace leaf this tracker sits in, or sat in when it was last in the page (`leafNow`). */
	private leaf: Element | null = null;

	constructor(cx: RenderContext) {
		super(cx);
		// F1 §4.5: a modal opened by the view must close on view unload. ONE
		// view-lifetime registration over the replaced-on-open reference above;
		// registered here (not in onMount, which the default update() path re-runs).
		this.register(() => {
			this.unloading = true; // SC-603: the close this causes must not hand focus into a tracker that is going away
			this.closeWindowWithView();
		});
	}

	/** SC-608 — what the window that is open now was opened from: the control that held focus (null: none did) and where the tracker sat. */
	private activeWindow: { focus: ControlFocus | null; slot: WindowSlot | null } | null = null;

	/** SC-608 — set while `closeForOutsideEdit` closes the window, so `giveFocusBack` leaves the hand-off to the redraw. */
	private outsideClose = false;

	/** GH #78 — set when a window's "Open statblock" opens a note, read (and cleared) as that window closes: focus goes to the note, so
	 *  the window's close does not hand it back to the tracker row (`openModal`). */
	private leftForStatblock = false;

	/** SC-608 — this view's mark on its root, read by a predecessor's window hand-off (framework/chrome/windowHandoff.ts). */
	private readonly windowRecord: WindowRootRecord = {
		sourcePath: () => this.cx.host.sourcePath,
		content: () => this.diskContent(),
		live: () => !this.unloading,
	};

	/** SC-608 — the block as this view last loaded it from, or wrote to, the note; never the live model, which can be ahead of the disk
	 *  by an edit still waiting out its 400 ms write (a condition added in the Conditions window). `raw` is the note's own text of the
	 *  block when the host can tell (Reading view, Live Preview: `lastKnownBody`; the sidebar's cannot), `ser` the model's serialization of
	 *  the same moment. Two views of one block that hold the same content saw the same disk. */
	private disk: { raw: string | null; ser: string | null } = { raw: normalizeBlockText((this.cx.host as { lastKnownBody?: string | null } | undefined)?.lastKnownBody), ser: null };

	private diskContent(): string {
		return this.disk.raw !== null ? `raw:${this.disk.raw}` : `ser:${this.disk.ser ?? serializeModel(this.model)}`;
	}

	/** The serializer the pipeline wires runs at every flush: what it returns is what is about to be written, so it is the disk's content. */
	setSerializer(serialize: (model: EncounterData) => string): void {
		super.setSerializer((model) => {
			const out = serialize(model);
			// `ser` is the PLAIN serialization, the one `update()` compares a refreshed model with (SC-652): `out` carries the reserved
			// `prefs:` / `collapsed:` lines the wrapper put in front, which no model serialization has, so storing it never matched.
			this.disk = { raw: normalizeBlockText(out), ser: serializeModel(model) };
			return out;
		});
	}

	/** SC-608 — the view unloads (an outside edit redrew the block, the note was closed, ...): close the window with it and start the
	 *  hand-off (framework/chrome/windowHandoff.ts), which finds the redrawn tracker by the slot the window opened in. The Notice is
	 *  shown when that tracker's disk content (`diskContent()`) differs from this view's; focus goes to its replacement of the control
	 *  that opened the window whether or not it does, unless the tracker count changed, and it follows a burst of redraws. The watch is
	 *  owned by the plugin, so unloading the plugin cancels it. */
	private closeWindowWithView(): void {
		const win = this.activeWindow;
		let ownContent: string | null = null;
		try {
			if (win) ownContent = this.diskContent();
		} catch {
			/* a model that cannot be serialized has nothing to compare: the window just closes */
		}
		this.activeModal?.close();
		if (!win || ownContent === null || !win.slot) return;
		// (The slot is the one taken when the window opened: at unload the new section may already be in the pane, so a fresh count would include it.)
		handOffAfterOutsideClose({
			slot: win.slot,
			own: this.windowRecord,
			ownContent,
			oldRoot: this.rootEl,
			focus: win.focus,
			families: FOCUS_FAMILIES,
			notice: OUTSIDE_CLOSE_NOTICE,
			owner: this.cx.plugin, // unloading the plugin cancels the watch
		});
	}

	/** SC-608 — the pinned sidebar's outside refresh with a window open: close it (nothing staged in it can be written to the model
	 *  that is about to be replaced). Returns what opened it. */
	private closeForOutsideEdit(): { focus: ControlFocus | null } {
		const focus = this.activeWindow?.focus ?? null;
		this.outsideClose = true;
		try {
			this.activeModal?.close();
		} finally {
			this.outsideClose = false;
		}
		return { focus };
	}

	/** SC-603 — set once the view is unloading; see the registration in the constructor. */
	private unloading = false;

	/** SC-662: this view closes its own windows when the pinned sidebar replaces its model (`update()` below), so `ElementView.refreshFromOutside` leaves them alone. */
	protected ownsOutsideWindows(): boolean {
		return true;
	}

	/** SC-576 — an `update()` with a model other than the one on screen comes from outside (the
	 *  sidebar's refresh path re-prepares the block and calls `previous.update(model)` on this same
	 *  view), so it is a freshly loaded model and ends any error card drawn after a failed re-parse.
	 *  The same model (this view's own rebuilds) leaves it up. */
	async update(model: EncounterData): Promise<void> {
		const outside = model !== this.model && !this.resetRebuild;
		// SC-608: a window is open and the pinned sidebar refreshed this view. Its callbacks hold THIS model's objects, and `update()`
		// replaces the model, so whatever the window then wrote went into a model nobody serializes (an Apply was silently lost).
		// Block unchanged (an edit elsewhere in the note, a Sync that left it alone): nothing to refresh, the window stays and writes.
		// Block changed: the window closes (it is staged against the old block) with a Notice, and focus follows below.
		if (outside && this.activeModal && serializeModel(model) === this.disk.ser) return; // vs what is on disk, not the live model (an unwritten edit is ahead of it)
		const closed = outside && this.activeModal ? this.closeForOutsideEdit() : null;
		if (model !== this.model) this.loadError = undefined;
		this.captureQuickAddDraft(); // SC-589: before the default update() empties the root with the boxes in it
		// SC-589: an outside refresh (the sidebar's `previous.update(model)`) rebuilds the tracker like any other, but no caller of it
		// hands focus back (`rebuildAndPersist` and the Reset encounter rebuild do their own, above), so a user typing in a quick-add
		// box lost focus and caret in mid-word. Same capture / restore, and the same no-op when focus was not inside the tracker.
		const focus = closed ? closed.focus : outside ? captureControlFocus(this.rootEl, FOCUS_FAMILIES) : null;
		await super.update(model);
		if (outside) this.disk = { raw: null, ser: serializeModel(model) }; // the block as the note has it now
		if (outside) restoreControlFocus(this.rootEl, focus, FOCUS_FAMILIES);
		if (closed) new Notice(OUTSIDE_CLOSE_NOTICE);
	}

	/** True while `rebuildFromWrittenReset` runs its `update(fresh)`: that path hands focus back itself, once its `inert` is lifted. */
	private resetRebuild = false;

	/** SC-589 — read the draft off the boxes that are on screen. Read at rebuild time (not kept current on `input`), so it is right
	 *  whatever set the value (typing, autofill, a script) and whatever raised the rebuild (a click elsewhere, an external note write,
	 *  Reset encounter's re-parse). When the tracker is not on screen (an error card, before the first mount) there are no boxes and
	 *  the draft is left as it was. A successful Add empties the boxes first, so the draft is cleared by the same read. */
	private captureQuickAddDraft(): void {
		const root = this.rootEl as HTMLElement | undefined;
		const box = (id: string): HTMLInputElement | null => root?.querySelector<HTMLInputElement>(`input[${CONTROL_ATTR}="${id}"]`) ?? null;
		const amount = box(QUICKADD_AMOUNT);
		const label = box(QUICKADD_LABEL);
		if (!amount || !label) return;
		const draft: QuickAddDraft = { amount: amount.value, label: label.value };
		for (const [field, input] of [['amount', amount], ['label', label]] as const) {
			if (input.ownerDocument.activeElement !== input) continue;
			// A number input has no caret to read (selectionStart is null): nothing to restore for it.
			// Start and end only: Chromium does not restore a selection's direction on a fresh input, so none is kept.
			const { selectionStart: start, selectionEnd: end } = input;
			if (start !== null && end !== null) draft.caret = { field, start, end };
		}
		this.quickAddDraft = draft;
	}

	/** SC-605 — Live Preview: the tracker's own save redraws the block with a NEW view, so the draft is handed to it
	 *  (framework/host/livePreviewStateCarry.ts). Read off the boxes now: this runs as the old tracker is removed. Empty: nothing. */
	carryState(): QuickAddDraft | undefined {
		this.captureQuickAddDraft();
		const { amount, label, caret } = this.quickAddDraft;
		if (amount === '' && label === '') return undefined;
		return caret ? { amount, label, caret: { ...caret } } : { amount, label };
	}

	/** SC-605 — the draft the previous view of this block held, given before mount: `buildMaliceQuickAdd` puts it (and its caret)
	 *  in the boxes exactly as after any rebuild, so the hint, Add and the validation styling start from the same empty state. */
	receiveCarriedState(state: unknown): void {
		if (isQuickAddDraft(state)) this.quickAddDraft = state;
	}

	// ------------------------------------------------------------------- selection

	private groupAddress(group: EnemyGroup): string {
		return JSON.stringify([group.name, nthNamed(this.model.enemy_groups, group)]);
	}

	private storedSelections(key: string): Map<string, RosterPick> | undefined {
		return this.cx.session.get<Map<string, RosterPick>>(key, SELECTION_SLOT);
	}

	private ownSelections(): Map<string, RosterPick> {
		return (this.selections ??= new Map(this.storedSelections(this.cx.host.blockKey())));
	}

	/** GH #200 — put this view's selections in the session under the block's CURRENT key, on a click and on every save: the key holds
	 *  the block's line, which moves when text is added above, and the save draws a fresh view that looks under the new one. Merged
	 *  over what is there, and a view with none writes nothing, so a second pane's save does not drop them. */
	private rememberSelections(): void {
		if (!this.selections?.size) return;
		const key = this.cx.host.blockKey();
		this.cx.session.set(key, SELECTION_SLOT, new Map([...(this.storedSelections(key) ?? []), ...this.selections]));
	}

	/** GH #200 — Reset encounter: the rebuilt tracker shows the first creature. */
	private forgetSelections(): void {
		this.selections = new Map();
		this.cx.session.set(this.cx.host.blockKey(), SELECTION_SLOT, undefined);
	}

	protected persist(): Promise<boolean> {
		this.rememberSelections();
		return super.persist();
	}

	/** GH #200 — the leaf of a tracker in the page is the one around it (null: a hover popover, a canvas). One that is out of the
	 *  page (scrolled far off, in either mode) keeps the last one seen. */
	private leafNow(): Element | null {
		const root = this.rootEl as HTMLElement | undefined; // not yet set between the registry taking the view and its mount
		if (root?.isConnected) this.leaf = root.closest('.workspace-leaf');
		return this.leaf;
	}

	/** GH #200 — which block of its note this card is drawn from, in terms that text added above the block does not move: the
	 *  fence's place among the note's fences of its language, how many there are, and its body. Read from the text this card's own
	 *  view holds: a mode that is hidden can still hold an older one, with other line numbers, so `blockKey()` cannot be compared.
	 *  Null when the host cannot place the card (the sidebar, a canvas, a callout that is out of the page). */
	private blockIdentity(): string | null {
		const at = (this.cx.host as Partial<ReadingModeBlockHost>).drawnPosition?.();
		if (!at) return null;
		const fences = listFences(at.text, at.language);
		const place = fences.findIndex((f) => f.lineStart === at.lineStart); // -1: the unclosed last block, not listed
		return JSON.stringify([this.cx.host.sourcePath, at.language, place, fences.length, normalizeBlockText(at.body)]);
	}

	/** GH #200 — one tab keeps a Reading view tracker and a Live Preview tracker of the same block alive, each with its own view, and
	 *  only one is on screen. So a pick (or `reset`: Reset encounter) here is passed to the other trackers of this block in this
	 *  leaf, which repaint their open creature. Nothing else of theirs is redrawn, and nothing is written or focused. A tracker
	 *  shown in another pane keeps its own pick until its next redraw. */
	private syncSameLeaf(reset = false): void {
		const registry = (this.cx.host as Partial<ReadingModeBlockHost>).registry; // none: the sidebar
		const leaf = this.leafNow();
		if (!registry || !leaf) return;
		let block: string | null | undefined; // read once, and only when there is another tracker of this note to compare
		for (const { view, released } of registry.liveEntries()) {
			if (view === this || released || !(view instanceof InitiativeView) || view.cx.host.sourcePath !== this.cx.host.sourcePath) continue;
			const theirs = view.leafNow();
			// In another leaf, or in the page outside any leaf: not this tab's. Out of the page and never seen in a leaf: it is on no
			// screen, and it may be this tab's other mode, so it is told.
			if (theirs ? theirs !== leaf : (view.rootEl as HTMLElement | undefined)?.isConnected) continue;
			block ??= this.blockIdentity();
			if (block === null || view.blockIdentity() !== block) continue;
			view.selections = new Map(reset ? [] : [...view.ownSelections(), ...this.ownSelections()]);
			for (const repaint of view.groupRepaints) repaint();
		}
	}

	/** GH #200 — the creature `group` shows, for its detail row and its roster cells alike: this session's selection if it still names
	 *  a drawable instance, else the note's `selectedInstanceKey` (read, never written here), else the first instance, with `picked`
	 *  false so that no cell is drawn pressed. Null when the group has no instance to draw. */
	private shownInstance(group: EnemyGroup): { creature: Creature; instance: CreatureInstance; key: string; picked: boolean } | null {
		const drawable = group.creatures.flatMap((creature, creatureIndex) =>
			refusalOf(creature) !== undefined // SC-393
				? []
				: (creature.instances ?? []).map((instance) => ({ creature, instance, key: `${creatureIndex}-${instance.id}` })),
		);
		const own = this.ownSelections().get(this.groupAddress(group));
		const found =
			(own && drawable.find((d) => d.instance.id === own.id && d.creature.name === own.creature && nthNamed(group.creatures, d.creature) === own.nth)) ??
			drawable.find((d) => d.key === group.selectedInstanceKey);
		if (found) return { ...found, picked: true };
		return drawable.length > 0 ? { ...drawable[0], picked: false } : null;
	}

	protected onMount(root: HTMLElement, model: EncounterData): void {
		this.groupRepaints = [];
		this.leafNow();
		if (this.loadError) {
			renderErrorCard(root, { id: 'initiative', name: 'Initiative tracker' }, this.loadError);
			return;
		}
		root.removeAttribute('data-dse-error-stage'); // set by a previous error card; the tracker is not one
		// Per-mount listener owner: coarse rebuilds go through the framework default
		// update(), whose unloadOwnedChildren() releases every registration bound here
		// before onMount runs again — nothing accumulates on the view across rebuilds.
		const owner = this.addChild(new Component());
		const container = root.createDiv({ cls: 'dse-init' });
		this.recordCellPress(root, owner);
		this.buildUI(container, owner, model);
		publishWindowRoot(root, this.windowRecord); // SC-608
		this.disk.ser ??= serializeModel(model); // the model as loaded: the disk's content until the first write
	}

	/** SC-615 — remember, at the moment of a mouse press on a roster cell, whether keyboard focus was inside the tracker. The note's click
	 *  shield blurs a focused text box (the Malice quick-add amount or label, the encounter title while it is being edited) on that same pointerdown, so by the
	 *  time the cell's `click` runs focus is already on <body> and SC-609's own check cannot tell the press began with focus in the
	 *  tracker. A capture listener on the DOCUMENT runs before the shield's (which sits on the root), so it still sees the text box.
	 *  It only reads: nothing is blurred or focused here, and the shield's blur is unchanged. */
	private recordCellPress(root: HTMLElement, owner: Component): void {
		owner.registerDomEvent(
			root.ownerDocument,
			'pointerdown',
			(evt: PointerEvent) => {
				const cell = (evt.target as Element | null)?.closest?.('.dse-init__cell') ?? null;
				this.cellPress = cell && root.contains(cell) ? { cell, focusInside: captureControlFocus(root, FOCUS_FAMILIES) !== null } : null;
			},
			{ capture: true },
		);
	}

	private get canWrite(): boolean {
		return this.cx.host.canPersist;
	}

	/** Open `modal` tracked as THE active modal: close-on-unload via the constructor's
	 *  single registration; the wrapped onClose nulls the reference when the modal
	 *  actually closes (identity-guarded so an older modal can't null a newer one) while
	 *  still running the modal's own inherited onClose behavior.
	 *
	 *  SC-603: a modal takes focus when it opens and Obsidian hands it back to whatever held it, on close. The pool modal's Apply,
	 *  the Conditions window's edits and the like REPLACE the control that opened them (the whole tracker is rebuilt, or the
	 *  conditions row is), so there is nothing left to hand it to and focus fell to <body>: a keyboard user pressed Enter on
	 *  Apply and had to Tab in again from the top of the note. So the focused control is remembered HERE, before the modal opens
	 *  (`captureControlFocus`, as the Reset encounter item does), and given to its rebuilt successor once the modal has closed
	 *  (`restoreControlFocus`; see `giveFocusBack`). `restoreFocus: false` is for a caller that does it itself. */
	private openModal(modal: DseModal, restoreFocus = true, resetFocus: ControlFocus | null = null): void {
		const focus = restoreFocus ? captureControlFocus(this.rootEl, FOCUS_FAMILIES) : null;
		// SC-608: the same token, for a window that closes because an outside edit redrew the tracker (`resetFocus`: the caller took its own).
		this.activeWindow = { focus: focus ?? resetFocus, slot: slotOf(this.rootEl, 'initiative') };
		// SC-595: the anchor keeps a hover preview alive while the modal is open (see DseModal.anchorTo).
		modal.anchorTo(this.cx.host.containerEl);
		// `.bind(modal)` (not a plain `modal.onClose` reference, which would trip
		// `@typescript-eslint/unbound-method`) snapshots the ORIGINAL bound function
		// at definition time -- immune to `modal.onClose` being reassigned two lines
		// below (so `inheritedOnClose` can never end up calling the wrapper it's
		// inside of). `Function.prototype.bind` types as `(...) => any` under this
		// project's `lib` (es5) though, so the result is cast back to onClose's real
		// signature (`(): void`) once, rather than threading `any` into the call
		// below. Held as `unknown` first: with `strictBindCallApply` on (Obsidian's review lint) `bind`
		// is already typed and a direct cast would be an "unnecessary assertion"; off, it is `any`.
		const boundOnClose: unknown = modal.onClose.bind(modal);
		const inheritedOnClose = boundOnClose as () => void;
		modal.onClose = () => {
			inheritedOnClose();
			if (this.activeModal === modal) {
				this.activeModal = null;
				this.activeWindow = null;
			}
			const leftForStatblock = this.leftForStatblock;
			this.leftForStatblock = false;
			if (focus && !this.outsideClose && !leftForStatblock) this.giveFocusBack(focus);
		};
		this.activeModal = modal;
		modal.open();
	}

	/** SC-603 — hand focus to the rebuilt successor of the control that opened a modal, once the modal is gone. Obsidian's own
	 *  focus return runs synchronously inside `close()` and lands on the opener when it is still in the document (Cancel, Escape,
	 *  a save that only repaints in place), so this waits one microtask, until `close()` has returned and the modal's DOM is out:
	 *  by then focus is either on the opener (not free: left alone, exactly as before) or on <body> because the opener was
	 *  replaced. An Apply rebuilds the tracker synchronously inside the modal's save callback, so the successor already exists.
	 *  `restoreControlFocus` also refuses when something else holds focus by then (the user, another pane). */
	private giveFocusBack(focus: ControlFocus): void {
		void Promise.resolve().then(() => {
			if (!this.unloading && this.rootEl?.isConnected) restoreControlFocus(this.rootEl, focus, FOCUS_FAMILIES);
		});
	}

	/** The one whole-model change path (Reset Round / squad-pool edits from the grid or the
	 *  detail row, Malice quick-add, captain changes): this.model was already mutated; rebuild
	 *  through the framework default update() (unload owned children + onMount), then persist.
	 *  Reset Encounter does NOT use it (see `rebuildFromWrittenReset`). Failures are
	 *  caught and logged — never left as unhandled rejections (negotiation's
	 *  resetNegotiation pattern).
	 *
	 *  SC-588: the rebuild empties the root, so the control a keyboard user pressed (Advance round, a captain badge, a chrome reset
	 *  item, Enter in the Malice quick-add) is thrown away and focus fell to <body>. Its successor is focused once the rebuild
	 *  is done (only when focus was inside the tracker; see `framework/kit/controlFocus.ts`). */
	private async rebuildAndPersist(): Promise<void> {
		const focus = captureControlFocus(this.rootEl, FOCUS_FAMILIES);
		try {
			await this.update(this.model);
			restoreControlFocus(this.rootEl, focus, FOCUS_FAMILIES);
			await this.persist();
		} catch (error) {
			console.error('Draw Steel Elements: initiative tracker rebuild failed', error);
		}
	}

	/** SC-576 — the Reset encounter rebuild. `resetEncounter` leaves the model un-normalised
	 *  (instances and heroes' current_stamina are dropped; `parse()` re-derives them on the next
	 *  load), and the view paints `?? 0` from it, so rebuilding straight from that model showed
	 *  empty enemy groups and 0-Stamina Dying heroes while the note on disk was right. So: write
	 *  first (serialize runs synchronously inside the flush, so the bytes are exactly the reset
	 *  model's), then rebuild from a fresh parse of those bytes through the same parse +
	 *  resolveRefs the pipeline runs on load. The screen is what a reload would show, and later
	 *  writes serialize that model like any freshly loaded one.
	 *
	 *  If that parse or ref resolution throws (a `statblock:` note that stopped resolving since
	 *  the block loaded), a reload would draw the pipeline's error card, so that is what is drawn
	 *  here: never the un-normalised model, which is the screen this ticket removes. (Re-parsing a
	 *  clone of the reset model instead was rejected: its merged `name`/`max_stamina` would read as
	 *  authored and could be written into the note by a later edit.)
	 *
	 *  The ref resolution reads the vault, so the old DOM is made inert for the await: a click on it
	 *  would mutate the model that `update(fresh)` is about to replace, and be lost.
	 *
	 *  SC-588: `focus` is what held focus when the Reset encounter item was pressed (the confirm modal has focus by the time
	 *  this runs, and Obsidian's own focus return lands on the old item, which is inert and about to be replaced). It is given back
	 *  AFTER the `inert` is lifted: an inert node cannot take focus. */
	private async rebuildFromWrittenReset(focus: ControlFocus | null): Promise<void> {
		const root = this.rootEl;
		root.setAttribute('inert', '');
		root.setAttribute('aria-busy', 'true');
		try {
			const yaml = serializeModel(this.model);
			void this.persist();
			this.flushPendingWrite();
			let fresh = this.model;
			let stage: ErrorStage = 'render';
			try {
				const parsed = parseModel(parseYaml(yaml), yaml);
				stage = 'reference';
				fresh = await resolveInitiativeRefs(parsed, this.cx.refs);
				this.loadError = undefined;
			} catch (error) {
				console.error('Draw Steel Elements: initiative tracker re-parse after reset failed', error);
				this.loadError = new ElementStageError(stage, error);
			}
			this.resetRebuild = true;
			await this.update(fresh);
		} catch (error) {
			console.error('Draw Steel Elements: initiative tracker rebuild failed', error);
		} finally {
			this.resetRebuild = false;
			for (const el of new Set([root, this.rootEl])) {
				el.removeAttribute('inert');
				el.removeAttribute('aria-busy');
			}
		}
		restoreControlFocus(this.rootEl, focus, FOCUS_FAMILIES);
	}

	/** "Advance round" (D8 spec §7.2/§3.1, Task 9) — the control shared by the round
	 *  display, the Malice panel's auto-gain, and the per-actor `actions` checklist reset,
	 *  so none of the three surfaces can diverge. The transition itself lives in the model
	 *  (`advanceRound()` in `./model`, Task 9) — mutate, then the one whole-model rebuild
	 *  path. round++ and (if configured) the Malice round_gain make this a strict SUPERSET
	 *  of `resetRound()` below — see that method's doc comment for the mid-round-correction
	 *  case it exists for instead. */
	private advanceRound(): void {
		advanceRoundModel(this.model);
		void this.rebuildAndPersist();
	}

	/** "Reset Round" (restored per task-9-review.md HIGH finding — the brief's Interfaces
	 *  section says verbatim "the existing 'Reset Round' ... stays"). Clears
	 *  `has_taken_turn` and materialized per-actor `actions` (via the model's
	 *  `resetRound()`, which shares its clear logic with `advanceRound()` so the two can
	 *  never disagree on what "clear turn state" means) WITHOUT incrementing `round` or
	 *  re-applying `malice.round_gain` — the mid-round correction "Advance round" cannot
	 *  serve without spuriously advancing the round / double-granting Malice. */
	private resetRound(): void {
		resetRoundModel(this.model);
		void this.rebuildAndPersist();
	}

	/** SC-377 (owner ruling O1) — the two reset actions live in the element's chrome panel
	 *  (SC-169), the framework's only per-element affordance surface, instead of a bar of
	 *  their own inside the card. Montage's "Reset progress" is the precedent. Icon-only;
	 *  the label is the tooltip and the aria-label, and the two glyphs differ on purpose —
	 *  one corrects the current round, the other wipes the whole encounter.
	 *   - Reset turns (this round): mid-round correction, no confirm (a Notice reports it,
	 *     as montage's reset does) — the same `resetRound()` the old in-bar button ran.
	 *   - Reset encounter state: keeps the `ResetEncounterModal` confirm.
	 *  Omitted entirely on a read-only host (F1 §4.4), like montage's. */
	chromeItems(): ChromeMenuItem[] {
		if (!this.model || !this.canWrite || this.loadError) return [];
		return [
			{
				id: 'initiative-reset-turns',
				icon: 'rotate-ccw',
				label: 'Reset turns (this round)',
				control: 'init.reset-turns',
				onClick: () => {
					new Notice('Turns reset for this round');
					this.resetRound();
				},
			},
			{
				id: 'initiative-reset-encounter',
				icon: 'eraser',
				label: 'Reset encounter state',
				control: 'init.reset-encounter',
				onClick: () => {
					const focus = captureControlFocus(this.rootEl, FOCUS_FAMILIES); // SC-588: before the modal takes focus
					this.openModal(
						new ResetEncounterModal(this.cx.app, () => {
							resetEncounter(this.model);
							this.forgetSelections(); // GH #200
							this.syncSameLeaf(true);
							void this.rebuildFromWrittenReset(focus);
						}),
						false, // SC-603: hands focus back itself, once its async re-parse has rebuilt (and un-inerted) the tracker
						focus, // SC-608: and this is what an outside edit's redraw hands back
					);
				},
			},
		];
	}

	// ------------------------------------------------------------------------- build

	private buildUI(container: HTMLElement, owner: Component, data: EncounterData): void {
		this.buildTitle(container, data, owner);

		// Heroes.
		const heroesGroup = container.createDiv({ cls: 'dse-init__group dse-init__group--heroes' });
		// SC-377 (owner ruling O2): the heading line also carries the round label and the
		// Advance round button, left-aligned after the heading (the right side belongs to
		// the chrome panel's neighbourhood). They used to open the command bar below.
		const heroesHead = heroesGroup.createDiv({ cls: 'dse-init__group-head' });
		heroesHead.createEl('h3', { text: 'Heroes' });
		this.buildRoundControls(heroesHead, data, owner);
		data.heroes.forEach((hero) => {
			this.buildCharacterRow(heroesGroup.createDiv({ cls: 'dse-init__entry' }), hero, owner);
		});

		// SC-154 round 3 (Scott picked this layout, 2026-08-20) — the Malice cluster sits in
		// its own full-width command bar BETWEEN the two groups, which is the point: the
		// old layout hung it off the right of the "Enemy groups" heading, leaving the left
		// half of that band empty (Scott, 2026-08-18: "They are all on the right side
		// while leaving the left empty"). Built here, before the enemies group, so it
		// reads as a divider between the heroes and the enemies rather than as
		// decoration on one heading. SC-377: the round label + Advance round moved up onto
		// the Heroes heading line, so the bar is Malice-only now (pool stepper + spend-gain
		// log + quick-add; D8 spec §3). Deliverable 2 (spendable monster malice features)
		// is gated on F2 OD-1 + D6 and not built here (OD-6/plan header).
		this.buildControlsBar(container, data, owner);

		// Enemies. (The `.dse-init__enemies-head` wrapper died with the old stacked
		// layout — it existed to hold the heading and the Malice panel side by side;
		// with the controls in the bar above, the heading stands alone, exactly like
		// the heroes group's.)
		const enemiesGroup = container.createDiv({ cls: 'dse-init__group dse-init__group--enemies' });
		enemiesGroup.createEl('h3', { text: 'Enemy groups' });

		data.enemy_groups.forEach((group) => {
			this.buildEnemyGroupRow(enemiesGroup.createDiv({ cls: 'dse-init__entry' }), group, owner);
		});
	}

	// ------------------------------------------------------------- encounter title

	/** SC-377 (owner ruling O6) — the encounter's editable title, the first thing in the card.
	 *
	 *  Writable host: an <h2> holding a focusable text span. Click (or Enter/Space on it) swaps
	 *  in an auto-height <textarea> (R2F) that wraps like the heading; Enter or blur commits
	 *  (trimmed; empty clears the title), Escape reverts.
	 *  This is the kit stepper's editable path, including the SC-340 adoption-blur guard: when
	 *  the block is adopted after its own write, Obsidian moves the section and a focused input
	 *  blurs (B11) — that blur is not the user leaving the field, so a half-typed draft is
	 *  never committed on it (`data-dse-moving` / `!isConnected`; a later real blur commits).
	 *  An untitled writable tracker keeps the <h2> but marks it `data-empty`: the stylesheet
	 *  shows an "Untitled encounter" prompt on screen only (the base layer hides the node, so
	 *  print shows nothing).
	 *
	 *  Read-only host (F1 §4.4): no input, no focusable span - static text when titled,
	 *  nothing at all when not. */
	private buildTitle(container: HTMLElement, data: EncounterData, owner: Component): void {
		const titled = (): string => (typeof data.name === 'string' ? data.name.trim() : '');
		if (!this.canWrite) {
			if (titled() !== '') container.createEl('h2', { cls: 'dse-init__title', text: titled() });
			return;
		}
		const heading = container.createEl('h2', { cls: 'dse-init__title' });
		const textEl = heading.createSpan({ cls: 'dse-init__title-text' });
		textEl.setAttribute('role', 'button');
		textEl.setAttribute('tabindex', '0');
		stampControl(textEl, 'init.title');
		const paint = (): void => {
			const name = titled();
			heading.toggleAttribute('data-empty', name === '');
			textEl.setText(name);
			textEl.setAttribute('aria-label', name === '' ? 'Name this encounter' : `Rename encounter: ${name}`);
		};
		paint();

		// Titles are one logical line: a pasted value's line breaks become single spaces.
		const flatten = (v: string): string => v.replace(/\s*[\r\n]+\s*/g, ' ');
		// R2F: the editor is a <textarea> that wraps exactly like the heading text it replaces, sized
		// to its own wrapped line count through `rows` (an attribute - no inline style), so its box is
		// the heading's own line box at every width and a wrapped title does not jump 28px per line
		// when the editor opens or saves. Vertical padding and border are 0 in the stylesheet, which
		// is what makes `rows x line-height` the whole box; `scrollHeight / line-height` is the line count.
		const fit = (el: HTMLTextAreaElement): void => {
			el.rows = 1;
			const lineHeight = parseFloat((el.ownerDocument.defaultView ?? window).getComputedStyle(el).lineHeight);
			el.rows = lineHeight > 0 && el.scrollHeight > 0 ? Math.max(1, Math.round(el.scrollHeight / lineHeight)) : 1;
		};
		let input: HTMLTextAreaElement | null = null;
		const finish = (focusBack: boolean): void => {
			const el = input;
			if (!el) return;
			input = null; // before remove(): removing a focused input can fire blur re-entrantly
			el.remove();
			textEl.hidden = false;
			paint();
			if (focusBack) textEl.focus();
		};
		const commit = (focusBack: boolean): void => {
			if (!input) return;
			const next = flatten(input.value).trim();
			if (next !== titled()) {
				if (next === '') delete data.name;
				else data.name = next;
				void this.persist();
			}
			finish(focusBack);
		};
		const startEdit = (): void => {
			if (input) return;
			const el = heading.createEl('textarea', {
				cls: 'dse-init__title-input',
				attr: { placeholder: 'Untitled encounter', rows: '1', spellcheck: 'false' }, // proper nouns: no red squiggle
			});
			el.setAttribute('aria-label', 'Encounter name');
			stampControl(el, 'init.title.input');
			el.value = titled();
			input = el;
			textEl.hidden = true;
			owner.registerDomEvent(el, 'input', () => {
				if (/[\r\n]/.test(el.value)) {
					el.value = flatten(el.value);
					el.setSelectionRange(el.value.length, el.value.length);
				}
				fit(el);
			});
			owner.registerDomEvent(el, 'keydown', (evt: KeyboardEvent) => {
				// Enter and Shift+Enter both commit: a title is one logical line, never a newline.
				if (evt.key === 'Enter' && !evt.isComposing) {
					evt.preventDefault();
					commit(true);
				} else if (evt.key === 'Escape') {
					// Swallow it so a containing modal/pane does not also act on this press.
					evt.preventDefault();
					evt.stopPropagation();
					finish(true);
				}
			});
			owner.registerDomEvent(el, 'blur', () => {
				if (input !== el) return;
				if (!el.isConnected || el.closest(`[${MOVING_ATTR}]`)) return;
				commit(false);
			});
			fit(el);
			el.focus();
			el.select();
		};
		owner.registerDomEvent(textEl, 'click', startEdit);
		owner.registerDomEvent(textEl, 'keydown', (evt: KeyboardEvent) => {
			if (evt.key === 'Enter' || evt.key === ' ') {
				evt.preventDefault();
				startEdit();
			}
		});
	}

	// -------------------------------------------------------------- Malice controls

	/** The Malice value node's content. One text run's worth of words ("Malice: 7" — what
	 *  print and a screen reader read) split into three spans so the Steel screen can set the
	 *  caption small over a large numeral in the malice colour (SC-377, owner ruling O4); the
	 *  ": " separator is the span the screen layer drops. */
	private renderMaliceValue(el: HTMLElement, value: number): void {
		el.createSpan({ cls: 'dse-init__malice-cap', text: 'Malice' });
		el.createSpan({ cls: 'dse-init__malice-sep', text: ': ' });
		el.createSpan({ cls: 'dse-init__malice-num', text: String(value) });
	}

	/** Pool: the kit stepper (write) or a static value (read-only). CB-7 is fixed
	 *  by construction — stepper.render() sets ONLY its value node, so the ± buttons
	 *  survive every press (legacy's container.setText destroyed the chevrons).
	 *  SC-377: the stepper is the standard always-visible Steel kit stepper (bevelled ± framing
	 *  a sunken well), not the hover-revealed bare glyph pair it used to be. */
	private buildMaliceTotal(
		container: HTMLElement,
		data: EncounterData,
		owner: Component,
	): HTMLElement {
		const malice = container.createDiv({ cls: 'dse-init__malice' });
		if (this.canWrite) {
			const handle = stepper(
				malice,
				{
					value: data.malice.value,
					integer: true,
					min: 0, // SC-577: the pool never goes below 0 (the quick-add and Advance round floor it too)
					label: 'Malice',
					control: 'init.malice',
					renderValue: (el, v) => this.renderMaliceValue(el, v),
					onChange: (v) => {
						data.malice.value = v;
						void this.persist();
					},
				},
				owner,
			);
			handle.rootEl
				.querySelector<HTMLElement>('.dse-stepper__value')
				?.addClass('dse-init__malice-value');
		} else {
			this.renderMaliceValue(malice.createDiv({ cls: 'dse-init__malice-value' }), maliceValueOf(data.malice));
		}
		return malice;
	}

	private buildRoundControls(
		container: HTMLElement,
		data: EncounterData,
		owner: Component,
	): HTMLElement {
		// Round counter (always shown — a state display) + "Advance round", the full
		// round-boundary transition (round++, turn/action clear, Malice round_gain) — calls
		// the SAME advanceRound() the model exposes. Its sibling, "Reset turns (this round)"
		// (the mid-round correction — task-9-review.md HIGH finding: NOT interchangeable
		// with Advance), is a chrome-panel item since SC-377 (`chromeItems()`).
		const roundRow = container.createDiv({ cls: 'dse-init__round' });
		const roundValueEl = roundRow.createSpan({
			cls: 'dse-init__round-value',
			text: `Round ${data.round ?? 1}`,
		});
		roundValueEl.setAttribute('aria-live', 'polite');
		if (this.canWrite) {
			const gain = data.malice.round_gain;
			iconButton(
				roundRow,
				{
					icon: 'skip-forward',
					text: 'Advance round',
					control: 'init.round.advance',
					label:
						typeof gain === 'number' && gain !== 0
							? `Advance round (${gain >= 0 ? '+' : ''}${gain} Malice)` // the Malice log's sign rule: never "+-3"
							: 'Advance round',
					onClick: () => this.advanceRound(),
				},
				owner,
			).buttonEl.addClass('dse-init__round-advance');
		}
		return roundRow;
	}

	/** Spend/gain log (spec §3.1 — "so the table can see where Malice went").
	 *  Read-only rendering only: this is a display, never an editable list.
	 *
	 *  SC-154 — a disclosure whose header carries the entry count ("Malice log ·
	 *  3 entries"), so the list stops being a permanently-open block nobody reads
	 *  mid-fight. The kit `collapsible` (round 3 shipped a native `<details>`;
	 *  swapped at the promotion round) because the kit is the shape the sheet's
	 *  print layer already force-opens (Rule 3: `.dse-collapse__region[hidden]`,
	 *  both print classes) — a closed `<details>`' content cannot be revealed by
	 *  CSS at this repo's Chromium floor, so the native form printed a shut twisty
	 *  on a handout. Session-persisted open state is the second win: quick-add
	 *  runs rebuildAndPersist, which tore a `<details>`' open state down with the
	 *  DOM every time an entry was logged. */
	private buildMaliceLog(
		container: HTMLElement,
		data: EncounterData,
		owner: Component,
	): HTMLElement {
		const entries: MaliceLogEntry[] = data.malice.log ?? [];
		const count =
			entries.length === 0
				? 'no entries'
				: `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
		const handle = collapsible(
			container,
			{
				title: `Malice log · ${count}`,
				control: 'init.malice.log',
				open: false,
				persist: {
					session: this.cx.session,
					blockKey: this.cx.host.blockKey(),
					slot: 'malice.log',
				},
			},
			owner,
		);
		handle.rootEl.addClass('dse-init__malice-log');
		handle.headerEl.addClass('dse-init__malice-log-heading');
		const body = handle.contentEl;
		if (entries.length === 0) {
			body.createDiv({
				cls: 'dse-init__malice-log-empty',
				text: 'No Malice spent or gained yet.',
			});
		} else {
			const list = body.createEl('ul', { cls: 'dse-init__malice-log-list' });
			entries.forEach((entry) => {
				// SC-578: `amount` is the change the pool made (0 reads "0", not "+0"); `requested` is
				// only there when the pool capped the change at 0.
				const sign = entry.amount > 0 ? '+' : '';
				const capped = typeof entry.requested === 'number' && entry.requested < entry.amount ? ` (${entry.requested}, capped at 0)` : '';
				list.createEl('li', {
					cls: 'dse-init__malice-log-entry',
					text: `R${entry.round}: ${sign}${entry.amount} — ${entry.label}${capped}`,
				});
			});
		}
		return handle.rootEl;
	}

	/** Quick-add: labeled trigger-based gains (spec §3.3, e.g. "+3 Feytouched") —
	 *  manual, appends to the log. Write-only; omitted entirely when read-only
	 *  (F1 §4.4: no dead-end write affordance). */
	private buildMaliceQuickAdd(
		container: HTMLElement,
		data: EncounterData,
		owner: Component,
	): void {
		if (this.canWrite) {
			const quickAdd = container.createDiv({ cls: 'dse-init__malice-quickadd' });
			const amountInput = quickAdd.createEl('input', {
				cls: 'dse-init__malice-quickadd-amount',
				type: 'number',
				attr: { step: '1', placeholder: 'Amount' },
			});
			amountInput.setAttribute('aria-label', 'Quick-add malice amount');
			stampControl(amountInput, QUICKADD_AMOUNT);
			const labelInput = quickAdd.createEl('input', {
				cls: 'dse-init__malice-quickadd-label',
				type: 'text',
				attr: { placeholder: 'E.g. Feytouched' },
			});
			labelInput.setAttribute('aria-label', 'Quick-add malice label');
			stampControl(labelInput, QUICKADD_LABEL);
			// SC-589: what was typed before a rebuild is put back. Everything derived from the boxes is built from the empty state and
			// that is what typing leaves too: the flag, the reason text and the reason placeholders are cleared by the first keystroke,
			// the hint line is empty and Add is always enabled, so a restored draft looks exactly like one just typed.
			amountInput.value = this.quickAddDraft.amount;
			labelInput.value = this.quickAddDraft.label;
			const caret = this.quickAddDraft.caret;
			if (caret) {
				try {
					(caret.field === 'amount' ? amountInput : labelInput).setSelectionRange(caret.start, caret.end);
				} catch {
					/* an input type without a caret (number): the focus is restored, the caret is the browser's */
				}
			}
			// SC-377: ONE submit path for the Add button and Enter in either field. A rejected
			// submit is never silent: the offending field takes focus, gets aria-invalid (the
			// stylesheet draws a heavier edge), swaps its placeholder for a short reason when it is
			// empty, and the same reason is written to a hint line under the row (role=alert) -
			// which is the only place the words can appear when the field already holds text, such
			// as "1.5". Shape + words, never just a colour. The first keystroke clears it all.
			const labelPlaceholder = labelInput.getAttribute('placeholder') ?? '';
			const amountPlaceholder = amountInput.getAttribute('placeholder') ?? '';
			// Created now, appended after the Add button below so it wraps onto its own line.
			const hint = quickAdd.createSpan({ cls: 'dse-init__malice-quickadd-hint' });
			hint.setAttribute('role', 'alert');
			const flag = (input: HTMLInputElement, reason: string): void => {
				input.setAttribute('aria-invalid', 'true');
				input.setAttribute('placeholder', reason);
				hint.setText(reason);
				input.focus();
			};
			const clearFlag = (input: HTMLInputElement, placeholder: string): void => {
				input.removeAttribute('aria-invalid');
				input.setAttribute('placeholder', placeholder);
				hint.empty();
			};
			owner.registerDomEvent(amountInput, 'input', () => clearFlag(amountInput, amountPlaceholder));
			owner.registerDomEvent(labelInput, 'input', () => clearFlag(labelInput, labelPlaceholder));
			const submit = (): void => {
				const rawAmount = amountInput.value.trim();
				const label = labelInput.value.trim();
				// Amount is checked first: it is the leftmost field, and a missing label is
				// reported on its own once the amount is good. Whole numbers only (Malice is a
				// count): "1.5" and "1e2" are rejected, not silently turned into 8.5 / +100.
				if (rawAmount === '') {
					flag(amountInput, 'Amount required');
					return;
				}
				if (!/^-?\d+$/.test(rawAmount)) {
					flag(amountInput, 'Whole numbers only');
					return;
				}
				const amount = Number(rawAmount);
				if (amount === 0) {
					flag(amountInput, 'Not zero');
					return;
				}
				if (label.length === 0) {
					flag(labelInput, 'Label required');
					return;
				}
				applyMaliceChange(data.malice, amount, { round: data.round ?? 1, label });
				amountInput.value = '';
				labelInput.value = '';
				this.quickAddDraft = { amount: '', label: '' }; // SC-589: a successful Add is the one thing that clears the draft
				void this.rebuildAndPersist();
			};
			for (const input of [amountInput, labelInput]) {
				owner.registerDomEvent(input, 'keydown', (evt: KeyboardEvent) => {
					if (evt.key !== 'Enter' || evt.isComposing) return;
					evt.preventDefault();
					submit();
				});
			}
			iconButton(
				quickAdd,
				{
					icon: 'plus-circle',
					text: 'Add',
					label: 'Add Malice log entry',
					control: 'init.malice.quickadd.add',
					onClick: submit,
				},
				owner,
			).buttonEl.addClass('dse-init__malice-quickadd-btn');
			quickAdd.appendChild(hint); // last child: wraps onto its own line under the row
		}
	}

	// ------------------------------------------------------- SC-154: the command bar

	/** The command bar (SC-154 round 3's Option 1 — Scott's pick, 2026-08-20). One flat
	 *  rule-bounded strip, laid out as a two-column grid. SC-377 made it Malice-only (the
	 *  round label and Advance round moved to the Heroes heading line): the pool stepper and
	 *  the log disclosure fill the LEFT column, the quick-add holds the right, and the log's
	 *  drawer opens full-width beneath. Nothing is a card — the strip reads as chrome between
	 *  the two rosters rather than as a third roster.
	 *
	 *  The pieces are SIBLINGS (not side wrappers) because the grid places each one itself;
	 *  that is what lets the whole thing collapse to a single left-aligned column at sidebar
	 *  width with no wrapper left over holding a stale `margin-left: auto`. The shared
	 *  piece-builders (buildMaliceTotal / buildMaliceQuickAdd / buildMaliceLog) are the D8
	 *  spec §3 controls, unchanged in behaviour. */
	private buildControlsBar(
		container: HTMLElement,
		data: EncounterData,
		owner: Component,
	): void {
		const band = container.createDiv({
			cls: 'dse-init__controls dse-init__controls--bar',
		});
		const grid = band.createDiv({ cls: 'dse-init__bar-grid' });
		this.buildMaliceTotal(grid, data, owner);
		this.buildMaliceQuickAdd(grid, data, owner);
		this.buildMaliceLog(grid, data, owner);
	}

	// ---------------------------------------------------------------- turn indicator

	/* ------------------------------------------------------------------ SC-183 r3:
	   THE PORTRAIT IS THE TURN CONTROL.

	   Scott, 2026-08-22: "I think we actually can drop the dedicated checkbox for taking
	   turns and instead use the portrait to toggle whether someone has taken a turn."

	   WHAT SHIPS, and the one deliberate deviation, stated rather than smuggled:

	   On the Steel SCREEN — the only surface a user ever clicks — the dedicated checkbox
	   is gone. The portrait carries a full-bleed overlay button (`.dse-init__portrait-toggle`)
	   that is the turn toggle: one click, `aria-pressed`, its own accessible label, a real
	   tab stop, and a hover/focus affordance so it still reads as a control. The visual
	   treatment that marks a spent portrait is a struck STEEL SEAL (styles-source §12b) —
	   Scott's promotion-round pick (2026-08-23: "Seal option looks good. I like that."),
	   unconditional now that the round-3 `initPortrait` review switch is deleted.

   SC-377 made the seal the ONE turn mark on both sides: the portrait carries an empty
   engraved ring until the turn is taken and the struck seal after, and the enemy group
   header's button wears the same ring/seal (styles-source §12e) instead of the old green
   check box. Print is untouched.

	   The checkbox BOX itself stays in the DOM and stays visible in PRINT, where it is
	   `display: none`'d on the Steel screen. Two reasons, both load-bearing:
	     1. a printed tracker has no portrait to click — a tick box you fill in with a pen
	        is what "turn taken" means on paper, and deleting it would leave the printed
	        sheet with no way to record a turn at all;
	     2. deleting a rendered box changes the print DOM, which moves every frozen
	        `initiative*--steel-print` byte for no user-visible gain on the surface Scott
	        was talking about.
	   So: exactly ONE live control at a time (the box is display:none on screen, the
	   overlay is display:none in the base/print sheet), never two.

	   THE PORTRAITS-OFF EXCEPTION. `data-dse-portraits="off"` hides portraits entirely; a
	   portrait-only turn control would vanish with them. The Steel layer therefore puts
	   the checkbox BACK (and stands the overlay down) under that preference — see §12's
	   own rule. Pinned by a test, because it is the one way this design can lose a
	   control. */

	/** The turn indicator: a kit iconButton (aria-pressed + [data-taken], §4.3) when
	 *  writable; a static glyph span when read-only (state display, not a dead-end
	 *  control). `toggle` flips the model and returns the new state.
	 *
	 *  SC-183 r3 — returns a `repaint` hook so the PORTRAIT overlay (the screen's real
	 *  control) and this box can never disagree about the state: whichever one is
	 *  clicked, both repaint from the same model read. */
	private buildTurnIndicator(
		parent: HTMLElement,
		name: string,
		taken: boolean,
		toggle: (() => boolean) | null,
		owner: Component,
		control?: string,
	): { repaint: (taken: boolean) => void } {
		const box = parent.createDiv({ cls: 'dse-init__turnbox' });
		if (toggle) {
			const handle = iconButton(
				box,
				{
					icon: taken ? 'check' : 'dot',
					label: `Toggle turn taken: ${name}`,
					control,
					pressed: taken,
					onClick: () => {
						const nowTaken = toggle();
						this.repaintTurn(box, nowTaken);
						void this.persist();
					},
				},
				owner,
			);
			handle.buttonEl.addClass('dse-init__turn');
			this.updateTurnGlyph(handle.buttonEl, taken); // stamp [data-taken] at build
		} else {
			const el = box.createSpan({ cls: 'dse-init__turn' });
			el.createSpan({ cls: 'dse-init__turn-glyph' });
			this.updateTurnGlyph(el, taken);
		}
		return { repaint: (now: boolean) => this.repaintTurn(box, now) };
	}

	/** Repaints EVERY turn affordance a row owns from one state read: the checkbox (print's
	 *  control) and the portrait overlay (the screen's). Walks up to the row so either
	 *  control's click repaints the other — the two can never drift. */
	private repaintTurn(fromEl: HTMLElement, taken: boolean): void {
		const row = fromEl.closest('.dse-init__row, .dse-init__grouphead') ?? fromEl;
		row.querySelectorAll<HTMLElement>('.dse-init__turn').forEach((el) => {
			this.updateTurnGlyph(el, taken);
			if (el.tagName === 'BUTTON') {
				setPressedState(el, taken); // SC-423 R3 / SC-450: aria-pressed + [data-pressed], the kit's one writer
			}
		});
		row.querySelectorAll<HTMLElement>('.dse-init__portrait-toggle').forEach((el) => {
			el.toggleAttribute('data-taken', taken);
			// SC-423: the kit's `iconButton.setPressed` stamps `[data-pressed]` with `aria-pressed`
			// at build; an in-place repaint must too (present-as-empty / absent), or the kit's
			// sheen rule (keyed on `:not([data-pressed])`) outranks the Steel acted frame until the
			// next full rebuild — and a button rebuilt acted keeps `data-pressed` once un-toggled.
			// SC-450: that pair is now ONE function, `setPressedState`, shared with the kit.
			setPressedState(el, taken);
			el.querySelector<HTMLElement>('.dse-init__pt-word')?.setText(taken ? 'Done' : 'To go');
		});
	}

	/** SC-183 r3 — the portrait's turn overlay: a REAL button covering the portrait, so
	 *  "click the portrait" is one click, keyboard-reachable and announced. Additive and
	 *  base-hidden like every other SC-183 instrument (print keeps the checkbox), so both
	 *  print classes render exactly the boxes they rendered before.
	 *
	 *  It carries TWO non-colour channels of its own, on top of the `seal` mark itself
	 *  (styles-source §12b): `aria-pressed` for AT, and a real WORD ("Done" / "To go")
	 *  that stays present in the DOM as the mark's text backer even though `seal` never
	 *  paints it visibly (permanently opacity:0 — see §12a's note). */
	private buildPortraitToggle(
		portraitEl: HTMLElement,
		name: string,
		taken: boolean,
		toggle: (() => boolean) | null,
		owner: Component,
	): void {
		if (!toggle) return;
		const handle = iconButton(
			portraitEl,
			{
				label: `Toggle turn taken: ${name}`,
				pressed: taken,
				control: 'init.hero.turn', // SC-500: only hero rows build this overlay
				onClick: () => {
					const nowTaken = toggle();
					this.repaintTurn(portraitEl, nowTaken);
					void this.persist();
				},
			},
			owner,
		);
		const el = handle.buttonEl;
		el.addClass('dse-init__portrait-toggle');
		const mark = el.createSpan({ cls: 'dse-init__pt-mark' });
		mark.setAttribute('aria-hidden', 'true');
		setIcon(mark, 'check');
		el.createSpan({ cls: 'dse-init__pt-word', text: taken ? 'Done' : 'To go' });
		el.toggleAttribute('data-taken', taken);
	}

	/** In-place turn repaint: [data-taken] for the CSS (--dse-turn-done) + the check/dot
	 *  glyph swap (§4.7 — color is never the sole signal). */
	private updateTurnGlyph(turnEl: HTMLElement, taken: boolean): void {
		turnEl.toggleAttribute('data-taken', taken);
		const glyph = turnEl.querySelector<HTMLElement>('.dse-btn__icon, .dse-init__turn-glyph');
		if (glyph) setIcon(glyph, taken ? 'check' : 'dot');
	}

	// ------------------------------------------------------- per-turn action checklist

	/** The four slot definitions, in the order the spec lists them (§7.2): "[Main]
	 *  [Maneuver] [Move] [Triggered]". Shared by both hero rows and enemy creature
	 *  instance detail rows (D8 spec §7.3 puts `actions` on Hero AND CreatureInstance). */
	/** SC-183 r2 — each slot also carries a SILHOUETTE, for the candidate treatments that
	 *  shrink the checklist to pips (Scott: the actions row "is taking up too much space"
	 *  and, if kept at all, "should be minimal overhead"). Four distinguishable shapes,
	 *  not four colours (Scott is colourblind), and not initials — "Main", "Maneuver" and
	 *  "Move" all start with M, so a letter pip would be ambiguous by construction. The
	 *  glyph is additive, base-hidden DOM: the button's real text and label are untouched,
	 *  so AT and print read exactly what they read before. */
	private static readonly ACTION_SLOTS: ReadonlyArray<{
		key: keyof ActorActions;
		label: string;
		icon: string;
	}> = [
		{ key: 'main', label: 'Main', icon: 'swords' },
		{ key: 'maneuver', label: 'Maneuver', icon: 'wrench' },
		{ key: 'move', label: 'Move', icon: 'footprints' },
		{ key: 'triggered', label: 'Triggered', icon: 'zap' },
	];

	/** The per-turn action checklist (D8 spec §7.2): four keyboard-accessible toggles bound
	 *  to `actor.actions.<slot>`. `actor.actions` is materialized onto the object ONLY on
	 *  the first user toggle — that first press is the "user touched the new control"
	 *  moment that legitimately makes it start serializing (additive-optional contract,
	 *  Task 9 brief); every read before that falls back to `?? false` per slot, never
	 *  writing a default. "Triggered" resets on round advance, not turn end (spec §7.1) —
	 *  handled by `advanceRound()` in `./model`, not here. Read-only renders static state
	 *  glyphs (F1 §4.4: no dead-end write affordance), matching the turn indicator's
	 *  button/span split. */
	private buildActionChecklist(
		container: HTMLElement,
		actor: Hero | CreatureInstance,
		name: string,
		owner: Component,
		control?: string,
	): void {
		InitiativeView.ACTION_SLOTS.forEach(({ key, label, icon }) => {
			const pressed = actor.actions?.[key] ?? false;
			/** The slot's base-hidden silhouette + its `data-slot` stamp (SC-183 r2). */
			const decorate = (el: HTMLElement): void => {
				el.setAttribute('data-slot', key);
				const glyph = el.createSpan({ cls: 'dse-init__action-icon' });
				glyph.setAttribute('aria-hidden', 'true');
				setIcon(glyph, icon);
			};
			if (this.canWrite) {
				const handle = iconButton(
					container,
					{
						text: label,
						label: `Toggle ${label} action: ${name}`,
						control,
						pressed,
						onClick: () => {
							actor.actions = actor.actions ?? {
								main: false,
								maneuver: false,
								move: false,
								triggered: false,
							};
							actor.actions[key] = !actor.actions[key];
							handle.setPressed(actor.actions[key]);
							void this.persist();
						},
					},
					owner,
				);
				handle.buttonEl.addClass('dse-init__action-toggle');
				decorate(handle.buttonEl);
			} else {
				const el = container.createSpan({ cls: 'dse-init__action-toggle', text: label });
				el.toggleAttribute('data-pressed', pressed);
				decorate(el);
			}
		});
	}

	/** SC-278 — the minion SQUAD's checklist, in the rules' own order: "a move action and
	 *  a main action, a move action and a maneuver, or two move actions" (Draw Steel
	 *  Monsters, "Acting Together"). [Move] then the exclusive trio [Main | Maneuver |
	 *  Second move], then [Triggered] — minions can still make opportunity attacks. */
	private static readonly SQUAD_ACTION_SLOTS: ReadonlyArray<{
		key: keyof SquadActions;
		label: string;
		icon: string;
	}> = [
		{ key: 'move', label: 'Move', icon: 'footprints' },
		{ key: 'main', label: 'Main', icon: 'swords' },
		{ key: 'maneuver', label: 'Maneuver', icon: 'wrench' },
		{ key: 'second_move', label: 'Second move', icon: 'chevrons-right' },
		{ key: 'triggered', label: 'Triggered', icon: 'zap' },
	];

	/** The three slots a minion turn lets a squad pick ONE of. */
	private static readonly SQUAD_EXCLUSIVE: ReadonlyArray<keyof SquadActions> = [
		'main',
		'maneuver',
		'second_move',
	];

	/** SC-278 — ONE shared checklist for a minion squad, bound to `creature.actions` (the
	 *  `minion` creature entry IS the squad — a group can hold several, GH #67), rendered
	 *  on whichever of the squad's instances is open. Same materialize-on-first-toggle and
	 *  read-only span split as `buildActionChecklist`; the one extra rule is the exclusive
	 *  trio — pressing Main/Maneuver/Second move releases the other two, both in the model
	 *  and on the sibling buttons, so the row can never show a turn the rules forbid.
	 *  Captain/attached rows never come here: "a captain … isn't limited in their action
	 *  options as minions are". */
	private buildSquadActionChecklist(container: HTMLElement, creature: Creature, owner: Component): void {
		container.setAttribute('data-squad', '');
		const name = `${creature.name} squad`;
		const handles = new Map<keyof SquadActions, IconButtonHandle>();
		InitiativeView.SQUAD_ACTION_SLOTS.forEach(({ key, label, icon }) => {
			const pressed = creature.actions?.[key] ?? false;
			const decorate = (el: HTMLElement): void => {
				el.setAttribute('data-slot', key);
				const glyph = el.createSpan({ cls: 'dse-init__action-icon' });
				glyph.setAttribute('aria-hidden', 'true');
				setIcon(glyph, icon);
			};
			if (this.canWrite) {
				const handle = iconButton(
					container,
					{
						text: label,
						label: `Toggle ${label} action: ${name}`,
						control: 'init.detail.squad-action',
						pressed,
						onClick: () => {
							const actions = (creature.actions = creature.actions ?? EMPTY_SQUAD_ACTIONS());
							const next = !actions[key];
							if (next && InitiativeView.SQUAD_EXCLUSIVE.includes(key)) {
								InitiativeView.SQUAD_EXCLUSIVE.forEach((other) => {
									if (other === key) return;
									actions[other] = false;
									handles.get(other)?.setPressed(false);
								});
							}
							actions[key] = next;
							handle.setPressed(next);
							void this.persist();
						},
					},
					owner,
				);
				handle.buttonEl.addClass('dse-init__action-toggle');
				decorate(handle.buttonEl);
				handles.set(key, handle);
			} else {
				const el = container.createSpan({ cls: 'dse-init__action-toggle', text: label });
				el.toggleAttribute('data-pressed', pressed);
				decorate(el);
			}
		});
	}

	// -------------------------------------------------------------- stamina control

	/** The clickable stamina number: a kit iconButton (opens the edit modal) when
	 *  writable; a static span when read-only. Content + [data-state] are painted by
	 *  updateStaminaDisplay. aria-live announces in-place value changes (§4.8). */
	private createStaminaControl(
		parent: HTMLElement,
		label: string,
		onClick: (() => void) | null,
		owner: Component,
		control?: string,
	): HTMLElement {
		let el: HTMLElement;
		if (onClick) {
			el = iconButton(parent, { label, control, onClick }, owner).buttonEl;
		} else {
			el = parent.createSpan();
		}
		el.addClass('dse-init__stamina');
		el.setAttribute('aria-live', 'polite');
		return el;
	}

	// ------------------------------------------------- SC-183: stamina instruments

	/** The three numbers + gauge geometry an actor's stamina INSTRUMENT renders — the
	 *  SC-132 kit cluster (row bars) and the bare kit gauge (grid-cell minis) both feed
	 *  off this one mapping, so the two can never disagree about what a squad pool or a
	 *  creature's coordinate model is:
	 *   - hero: own numbers, the hero dying reserve (heroes fight on down to -max/2);
	 *   - creature/captain: own numbers, NO reserve (creatures die at 0 — the bulkhead
	 *     collapses onto the channel's left edge, staminaGauge.ts's own contract);
	 *   - squad minion: the SHARED pool over max x amount with per-minion death ticks —
	 *     verbatim the graduations MinionStaminaPoolModal draws — and `null` for a DEAD
	 *     instance, whose cell/detail keeps the textual DEAD readout instead of a bar
	 *     that would misreport the (still living) pool as this corpse's stamina. */
	private staminaSpecFor(
		character: Hero | CreatureInstance,
		creature?: Creature,
		group?: EnemyGroup,
	): { values: StaminaBarValues; gauge: StaminaGaugeOptions; pool: boolean } | null {
		// SC-393: no maximum, no instrument: the row draws "Stamina not set" instead (buildStaminaNotSet), never a bar over NaN.
		if (this.notSetOf(character, creature)) return null;
		if (group?.is_squad && creature?.squad_role === 'minion') {
			if ((character as CreatureInstance).isDead) return null;
			const amount = creature.amount ?? 0;
			// SC-195 / C1: the persisted, ORIGINAL-count-based max (never recomputed from
			// the alive count) — `minionPoolMaxOf` folds in the ACTIVE captain bonus once
			// it has ever been applied.
			const max = minionPoolMaxOf(creature);
			const ticks: number[] = [];
			if (amount > 0 && max > 0) {
				// Evenly divides the bar into `amount` segments rather than deriving a
				// per-minion step from `max`, which may no longer be an even multiple of
				// any single per-minion value once a captain-bonus crossing has happened
				// mid-fight (SC-195).
				for (let i = 1; i < amount; i++) ticks.push(i / amount);
			}
			return {
				values: { current: minionPoolOf(group, creature) ?? 0, temp: 0, max },
				gauge: { dyingZone: false, ticks },
				pool: true,
			};
		}
		const max = this.isHero(character) ? character.max_stamina : creature?.max_stamina ?? 0;
		return {
			values: {
				current: character.current_stamina ?? 0,
				temp: character.temp_stamina ?? 0,
				max: max ?? 0,
			},
			gauge: { dyingZone: this.isHero(character) },
			pool: false,
		};
	}

	/* ------------------------------------------------------------------ SC-183 r2:
	   THE STATE CHIP, AND WHY A SQUAD POOL NEVER GETS ONE.

	   Round 2 moves the WINDED/DYING word out of the stamina lane and onto the
	   conditions row (Scott, 2026-08-22: "The 'winded' or 'dying' text should move to
	   the conditions row"), which is where it belongs anyway: it IS a condition-shaped
	   fact about the actor, and the lane it left is now pure instrument.

	   The word is still a WORD — never colour alone (Scott is colourblind). The amber /
	   red framing stays as the second and third channels (chip border + the whole-row
	   frame), and the gauge's length is the fourth.

	   WHICH WORD is a rules question, and round 2 answered it from the books:
	     - hero      → "Winded" / "Dying". Heroes (Draw Steel Heroes, "Stamina and
	                   Death") are the only creatures that HAVE a dying state.
	     - creature  → "Winded" / "Dead". "When a nonhero creature's Stamina is reduced
	                   to 0, they die or are knocked unconscious" — a monster at 0 is not
	                   dying, it is out, so printing "Dying" on an orc was simply wrong.
	     - squad pool → NO CHIP AT ALL. "Because minion Stamina is tracked as a pool,
	                   minions can't be winded, can't regain Stamina, and can't gain
	                   temporary Stamina during a battle" (Draw Steel Monsters, "Using
	                   Minions"). A squad is not a creature and has no winded value, so
	                   round 1's amber "winded" frame on a half-spent pool was asserting
	                   a state the game does not define. `pool: true` suppresses the
	                   chip, the row's state frame and the gauge's state colour; the
	                   pool's truth is its LENGTH and its per-minion death ticks.
	     - a captain  is an ordinary non-minion creature: "A captain's Stamina isn't
	                   added to a minion squad's Stamina pool, and is tracked as for any
	                   other creature in combat" — so a captain is winded normally and
	                   keeps the full treatment. */

	/** The chip's word for a state, given whether the actor is a hero (see above). */
	private stateWord(state: 'healthy' | 'winded' | 'dying', isHeroActor: boolean): string {
		if (state === 'winded') return 'Winded';
		if (state === 'dying') return isHeroActor ? 'Dying' : 'Dead';
		return '';
	}

	/** Repaints the row's state chip from the actor's current numbers. Re-queries the
	 *  chip from the row (no stored reference — `updateStaminaBar`'s own convention), so
	 *  a conditions rebuild that replaced the chip can never leave a stale handle. */
	private refreshRowState(
		rowEl: HTMLElement,
		character: Hero | CreatureInstance,
		creature?: Creature,
		group?: EnemyGroup,
	): void {
		const chip = rowEl.querySelector<HTMLElement>(
			':scope .dse-init__conditions > .dse-init__state',
		);
		if (!chip) return;
		const spec = this.staminaSpecFor(character, creature, group);
		// No honest spec (a dead squad minion) or a shared pool: no state to say.
		if (!spec || spec.pool) {
			chip.setAttribute('data-state', 'none');
			chip.setText('');
			return;
		}
		const state = staminaState(spec.values);
		chip.setAttribute('data-state', state);
		chip.setText(this.stateWord(state, this.isHero(character)));
	}

	/** The row-level kit stamina bar (SC-183): the REAL SC-132 component — cluster,
	 *  gauge, state ladder — mounted as the row's last child. Base/print hide it
	 *  (`.dse-init__bar` in the base sheet), so paper keeps the compact numeric readout
	 *  and only the Steel screen renders the instrument; the numeric control stays in
	 *  the DOM as the keyboard/AT write path (visually stood down by the Steel layer).
	 *  Clicking the bar opens the SAME modal the numeric control opens. Returns null
	 *  only when no honest bar exists (dead squad minion). */
	private buildRowStamina(
		rowEl: HTMLElement,
		character: Hero | CreatureInstance,
		creature: Creature | undefined,
		group: EnemyGroup | undefined,
		onClick: (() => void) | null,
		owner: Component,
		control?: string,
	): HTMLElement | null {
		const spec = this.staminaSpecFor(character, creature, group);
		if (!spec) return null;
		const bar = renderStaminaBar(rowEl, spec.values, {
			canPersist: this.canWrite,
			owner,
			onClick: this.canWrite && onClick ? onClick : undefined,
			gauge: spec.gauge,
			control,
			// SC-498: the row already has its own keyboard route to this modal (the real numeric
			// button, kept in the DOM for exactly that), so the bar adds no second tab stop per row.
			keyboard: false,
		});
		bar?.addClass('dse-init__bar');
		// SC-183 r2: a shared minion pool has no rules state (see the state-chip note
		// above) — the attribute lets the Steel layer stand the state ladder down for
		// exactly these bars without any of the state selectors having to know what a
		// squad is.
		if (spec.pool) bar?.setAttribute('data-pool', 'on');
		return bar;
	}

	/** Targeted refresh of a row bar built above (modal-apply path). */
	private refreshRowStamina(
		barEl: HTMLElement | null,
		character: Hero | CreatureInstance,
		creature?: Creature,
		group?: EnemyGroup,
	): void {
		if (!barEl) return;
		const spec = this.staminaSpecFor(character, creature, group);
		if (spec) updateStaminaBar(barEl, spec.values);
	}

	/** The grid cell's MINI gauge (SC-183): the bare kit gauge under the cell's numeric
	 *  readout — no crest, no numerals of its own (the cell's number stays). The wrapper
	 *  carries `.dse-stamina__cluster` so it rides the SAME base-hide and `--dse-st`
	 *  state ladder the full cluster rides (the modal previews' `--preview` convention);
	 *  `--mini` + `.dse-init__cell-gauge` scope the tracker's own sizing. */
	private buildCellGauge(
		cellEl: HTMLElement,
		instance: CreatureInstance,
		creature: Creature,
		group: EnemyGroup,
	): void {
		const spec = this.staminaSpecFor(instance, creature, group);
		if (!spec) return;
		const mini = cellEl.createDiv({
			cls: 'dse-stamina__cluster dse-stamina__cluster--mini dse-init__cell-gauge',
		});
		// Same pool stand-down as the row bars (SC-183 r2).
		if (spec.pool) mini.setAttribute('data-pool', 'on');
		renderStaminaGauge(mini, spec.gauge);
		this.refreshCellGauge(mini, instance, creature, group);
	}

	/** Targeted refresh of a cell mini (build + the CB-6 grid-cell sync). */
	private refreshCellGauge(
		mini: HTMLElement | null,
		instance: CreatureInstance,
		creature: Creature,
		group?: EnemyGroup,
	): void {
		if (!mini) return;
		const spec = this.staminaSpecFor(instance, creature, group);
		const gauge = mini.querySelector<HTMLElement>(':scope > .dse-stamina__gauge');
		if (!spec || !gauge) return;
		// Same wrapper stamps updateCluster applies on the full cluster, so the
		// `--dse-st` ladder and temp visibility key identically.
		mini.setAttribute('data-state', staminaState(spec.values));
		mini.setAttribute('data-temp', (spec.values.temp ?? 0) > 0 ? 'on' : 'off');
		updateStaminaGauge(gauge, spec.values, spec.gauge);
	}

	// "Is this captain out?" now lives in the model (`isCaptainDown`, imported above) —
	// SC-195 shares it with the Stamina-bonus gate (`captainStaminaBonus`), which needed
	// the exact same "down" fact.

	/** The group's captains and whether ANY of them is down (a group may hold several
	 *  squads since GH #67, so this is the group-level summary the body attribute
	 *  carries; per-creature state is on each badge). */
	private squadCaptains(group: EnemyGroup): { captains: Creature[]; anyDown: boolean } {
		const captains = this.isSquad(group)
			? group.creatures.filter((c) => c.squad_role === 'captain' && refusalOf(c) === undefined)
			: [];
		return { captains, anyDown: captains.some((c) => isCaptainDown(c)) };
	}

	/** Which squad a promotion would attach to: the first squad currently WITHOUT a
	 *  captain (the case the rules' replacement clause is about), else the first squad
	 *  — whose captain the promotion then replaces. Naming it in the button's label is
	 *  what keeps this a ONE-click control in a multi-squad group (Scott's standing
	 *  constraint: no dropdowns mid-combat). A squad with no minions is passed over while
	 *  another has some: it is not on screen, so a captain put on it would seem to lead nothing. */
	private promotionTarget(group: EnemyGroup): Creature | undefined {
		const all = minionCreatures(group);
		const drawn = all.filter(isDrawnSquad);
		const squads = drawn.length > 0 ? drawn : all;
		return squads.find((minion) => !captainOfSquad(group, minion)) ?? squads[0];
	}

	/** SC-195 (D2) — the captain badge's bonus suffix: "" when no Stamina bonus is
	 *  currently active for a squad this captain leads (no N configured, an
	 *  unparseable/non-Stamina `with_captain` string, or the squad's own persisted bonus
	 *  flag is simply off), else ` +N Sta` — the number is part of the WORD, never a
	 *  colour-only signal. Reads the squad's PERSISTED `captain_bonus_active` flag (never
	 *  re-derives it) and N so the badge always agrees with the pool numbers it explains.
	 *  GH #238: "" too when the captain leads several squads and their bonuses differ, or one has none.
	 *  A squad with no minions is not drawn and does not count. */
	private captainBonusSuffix(group: EnemyGroup, captain: Creature): string {
		const led = squadsOfCaptain(group, captain).filter(isDrawnSquad);
		const n = led.length > 0 ? foldedCaptainStaminaBonus(led[0]) : 0;
		return n !== 0 && led.every((squad) => foldedCaptainStaminaBonus(squad) === n) ? ` +${n} Sta` : '';
	}

	/** GH #238: the squads to choose from for a captain whose plain `captain_of` names several same-named ones; empty
	 *  when there is no choice. A squad with no minions is not drawn, so it is not a choice. */
	private squadsToPick(group: EnemyGroup, captain: Creature): Creature[] {
		const led = squadsOfCaptain(group, captain).filter(isDrawnSquad);
		return led.length > 1 ? led : [];
	}

	/** The captain badge's word. GH #238: while the captain's plain `captain_of` names several squads it says how many,
	 *  with a `?` near the front because a roster cell cuts the word short. It is not worded as a request: a click on
	 *  the badge relieves the captain, and the buttons beside the opened creature's badge (`buildCaptainPicks`) pick a squad. */
	private captainWord(group: EnemyGroup, captain: Creature): string {
		const squads = this.squadsToPick(group, captain).length;
		const question = squads > 0 ? `? ${squads} squads` : '';
		return isCaptainDown(captain) ? `Captain down${question}` : `Captain${question}${this.captainBonusSuffix(group, captain)}`;
	}

	/** GH #238: a captain whose plain `captain_of` names several same-named squads leads them all, as
	 *  released versions did. One button per squad puts the captain on that squad alone. A pick
	 *  removes these buttons, so the focus goes to the captain's `badge` first and the rebuild keeps it there. */
	private buildCaptainPicks(parent: HTMLElement, captain: Creature, group: EnemyGroup, owner: Component, badge: HTMLElement | null): void {
		if (!this.canWrite) return;
		for (const squad of this.squadsToPick(group, captain)) {
			const label = squadLabel(group, squad);
			const { buttonEl } = iconButton(
				parent,
				{
					label: `Lead only ${label}: make ${captain.name} captain of this squad alone`,
					control: 'init.captain.pick',
					onClick: () => {
						if (buttonEl.ownerDocument.activeElement === buttonEl) badge?.focus({ preventScroll: true });
						changeCaptain(group, squad, () => promoteCaptain(group, captain, squad));
						void this.rebuildAndPersist();
					},
				},
				owner,
			);
			buttonEl.addClass('dse-init__captain');
			buttonEl.setAttribute('data-role', 'candidate');
			buttonEl.createSpan({ cls: 'dse-init__captain-word', text: `Lead only ${label}` });
		}
	}

	/* ------------------------------------------------------------------ SC-183 r3:
	   THE CAPTAIN BADGE IS NOW THE CHANGE-CAPTAIN CONTROL.

	   Round 2 shipped the badge as a static span and reported why it could not be a
	   button: `squad_role` was per-creature, the pool was per-group, and parse capped a
	   squad group at two creatures — so a group never held a second candidate to promote
	   and a promote button would have been a dead-end affordance (F1 §4.4). GH #67
	   ("Support multiple minion squads in the same group") is that model change, and it
	   is done in this round (EncounterData's squad-helper block), so the affordance now
	   has real targets and ships.

	   ONE affordance, one click, three states, and the WORD carries every one of them
	   (Scott is colourblind — the crown is the silhouette channel, the ink is only third):
	     - the captain            → "Captain" / "Captain down", aria-pressed=true; click
	                                relieves them (the squad keeps the creature).
	     - a promotable creature  → "Make captain" (+ the squad's name when the group holds
	                                more than one), aria-pressed=false; click promotes.
	     - a minion, or read-only → no control at all; the captain still shows its word.
	   GH #238: a captain whose note doesn't say which of several same-named squads they lead
	   also gets one button per squad beside the badge (`buildCaptainPicks`). */
	private buildCaptainBadge(
		parent: HTMLElement,
		creature: Creature,
		group: EnemyGroup,
		owner: Component,
		opts: { control: boolean } = { control: true },
	): HTMLElement | null {
		const isCaptain = creature.squad_role === 'captain';
		const down = isCaptain && isCaptainDown(creature);
		// A minion is never a captain candidate ("Any non-Mount, non-minion creature …",
		// Draw Steel Monsters), and a read-only render never gets a write affordance.
		const promotable =
			opts.control && this.canWrite && !isCaptain && creature.squad_role !== 'minion';
		if (!isCaptain && !promotable) return null;

		const squads = minionCreatures(group);
		const target = isCaptain ? squadsOfCaptain(group, creature)[0] : this.promotionTarget(group);
		if (!isCaptain && !target) return null;
		// D2 (SC-195): the bonus folds into the pool numbers silently — the badge's WORD
		// is where the "why" lives, word first (Scott is colourblind; the crown glyph and
		// the ink stay the second/third channels only).
		const word = isCaptain ? this.captainWord(group, creature) : 'Make captain';
		// Only name the squad when there is more than one to name — a one-squad group's
		// badge reads exactly as it did in round 2.
		const suffix = !isCaptain && squads.length > 1 && target ? `: ${squadLabel(group, target)}` : '';

		const paint = (el: HTMLElement): void => {
			el.addClass('dse-init__captain');
			el.setAttribute('data-down', down ? 'on' : 'off');
			el.setAttribute('data-role', isCaptain ? 'captain' : 'candidate');
			// Whose badge this is — `refreshCaptainState` needs it to repaint the right
			// captain's word after a stamina edit now that a group can hold several.
			el.setAttribute('data-captain-for', creature.name);
			const glyph = el.createSpan({ cls: 'dse-init__captain-glyph' });
			glyph.setAttribute('aria-hidden', 'true');
			setIcon(glyph, 'crown');
			el.createSpan({ cls: 'dse-init__captain-word', text: word + suffix });
		};

		if (!opts.control || !this.canWrite || !target) {
			const badge = parent.createSpan();
			paint(badge);
			return badge;
		}

		const handle = iconButton(
			parent,
			{
				label: isCaptain
					? `Relieve ${creature.name} as captain`
					: `Make ${creature.name} captain of ${squadLabel(group, target)}`,
				pressed: isCaptain,
				control: isCaptain ? 'init.captain.relieve' : 'init.captain.make',
				onClick: () => {
					// SC-195 (B1 — symmetric): a promote/relieve may flip whether `target`
					// squad's captain Stamina bonus is active (`changeCaptain` settles it). `target` was captured above,
					// BEFORE the role change, so it is still the right squad even for the
					// relieve branch (where `squadsOfCaptain` would be empty after).
					changeCaptain(group, target, () => {
						if (isCaptain) relieveCaptain(creature);
						else promoteCaptain(group, creature, target);
					});
					// A captain change moves the roster's leading cell (the Steel `order`
					// reflow), every badge's word and the group's own state attribute, so
					// this is the one tracker mutation that legitimately wants the coarse
					// rebuild rather than an in-place repaint.
					void this.rebuildAndPersist();
				},
			},
			owner,
		);
		paint(handle.buttonEl);
		return handle.buttonEl;
	}

	// -------------------------------------------------------------------- portrait

	/** SC-162 — a themed fallback in place of the browser's broken-image icon,
	 *  for the two ways a portrait can fail to show a real picture: no `image:`
	 *  field at all (resolveImageSourceOrDefault rejects, SC-4's existing catch
	 *  path), and a resolved src that the <img> itself can't load (a moved/renamed
	 *  vault file, a dead URL — nothing previously listened for that). One glyph per
	 *  side, not one per color (Scott is colorblind): 'shield' silhouette for
	 *  heroes, 'skull' for enemies — distinguishable at a glance without reading
	 *  color, matching the plugin's existing crest glyph vocabulary (skull already
	 *  means "villain/danger" on ability crests; shield already means "defender" on
	 *  statblock role crests — reused here for the analogous hero/enemy read, in a
	 *  context — a tracker row's portrait slot — neither existing usage appears
	 *  in). Decorative (aria-hidden): the actor's name is already visible text right
	 *  next to every portrait this mounts into. */
	private renderPortraitFallback(container: HTMLElement, kind: 'hero' | 'enemy'): void {
		// SC-183 r3 — was `container.empty()`. The hero portrait now also hosts the TURN
		// OVERLAY button, and both failure paths here are ASYNC (an image-resolution
		// rejection, or an `error` event on an <img> that already mounted), so emptying
		// the container would delete the row's turn control at an arbitrary later moment —
		// silently, and only for actors whose portrait happens to be missing. Remove
		// exactly the picture nodes this method owns instead.
		container
			.querySelectorAll(':scope > img, :scope > .dse-init__portrait-fallback')
			.forEach((node) => node.remove());
		const fallback = container.createSpan({ cls: 'dse-init__portrait-fallback' });
		fallback.setAttribute('aria-hidden', 'true');
		setIcon(fallback, kind === 'hero' ? 'shield' : 'skull');
	}

	/** The one portrait-resolution + render path, shared by the hero row, the enemy
	 *  detail row, and the instance grid cell (all three used to hand-roll this
	 *  same then/catch). `container` is emptied by renderPortraitFallback on both
	 *  failure paths, so a re-render (a grid-cell rebuild after an edit) can call
	 *  this again safely. */
	private renderPortrait(
		container: HTMLElement,
		kind: 'hero' | 'enemy',
		imgSrcRaw: string | null,
		name: string,
	): void {
		Images.resolveImageSourceOrDefault(this.cx.app, imgSrcRaw, this.cx.settings.defaultImagePath)
			.then((imgSrc) => {
				const img = container.createEl('img', { attr: { src: imgSrc, alt: name } });
				// SC-162: a resolved src is not a guarantee the browser can actually load it
				// (moved/renamed vault file, dead URL) — this is the "broken image" the
				// ticket names; nothing listened for it before.
				img.addEventListener('error', () => this.renderPortraitFallback(container, kind), {
					once: true,
				});
			})
			// SC-4 (unchanged trigger): BOTH the actor's own image and the vault's default
			// token image are missing — then (SC-162) show the themed fallback instead of
			// leaving the slot empty. SC-240: warn ONLY when an image WAS specified
			// (non-empty imgSrcRaw) and still couldn't be resolved — every builder-created
			// tracker otherwise logged one warning per creature purely because md-dse
			// statblocks carry no `image` key, which is a handled, expected state (the
			// fallback glyph renders exactly the same either way), not a warning-worthy one.
			// Review round 1, INFO-1 (folded): a whitespace-only `image: "   "` is not a
			// real value either — `.trim()` treats it the same as absent, consistent with
			// the ruling's intent ("absence of an optional field is not a warning
			// anywhere").
			// Re-review, MEDIUM-1: `imgSrcRaw`'s declared type (`string | null`) is not
			// enforced at runtime — Hero/Creature.image is parsed straight off unvalidated
			// YAML (Hero/Creature.image is typed `string` in EncounterData.ts, but nothing
			// checks the actual value; an unquoted wikilink like `image: [[Frodo.png]]`
			// parses as a nested ARRAY, and a bare number/boolean/object is equally
			// possible), so a bare `imgSrcRaw?.trim()` throws `TypeError: imgSrcRaw.trim is
			// not a function` for any non-string value — the fallback glyph never mounts,
			// a visible regression ruling 2 forbids. This guard is intentionally local to
			// this call site rather than a refactor of the model's declared types (out of
			// scope for this ticket): treat a non-string value as "specified" (warn, like
			// any other unresolvable image) and only a genuinely empty/whitespace-only
			// STRING as "not specified".
			.catch(() => {
				const wasSpecified = typeof imgSrcRaw === 'string' ? imgSrcRaw.trim() !== '' : imgSrcRaw != null;
				if (wasSpecified) {
					console.warn(`Draw Steel Elements: no portrait image found for "${name}" (and no default token image)`);
				}
				this.renderPortraitFallback(container, kind);
			});
	}

	// -------------------------------------------------------------------- hero row

	private buildCharacterRow(entry: HTMLElement, character: Hero, owner: Component): void {
		const name = character.name ?? 'Hero';

		// SC-154 round 2 — the turn indicator is now the ROW's own first child, not a
		// sibling of it inside `entry` (Scott's example: "should read as part of the
		// hero row container" — a layout fix, not a margin tweak). `rowEl` is created
		// BEFORE `buildTurnIndicator` so the checkbox lands inside the same card the
		// portrait/info/health share (background + hairline chrome, CSS ".dse-init__row"),
		// instead of floating beside it as a visually detached box.
		const rowEl = entry.createDiv({ cls: 'dse-init__row' });
		const toggleTurn = this.canWrite
			? (): boolean => {
					character.has_taken_turn = !(character.has_taken_turn ?? false);
					return character.has_taken_turn;
				}
			: null;
		this.buildTurnIndicator(rowEl, name, character.has_taken_turn ?? false, toggleTurn, owner, 'init.hero.turnbox');

		// Character Image — SC-183 r3: also THE turn control on the Steel screen (see
		// buildPortraitToggle's note). The overlay is the portrait wrapper's last child so
		// it stacks above the image without the image needing a stacking context.
		const imageEl = rowEl.createDiv({ cls: 'dse-init__portrait' });
		this.renderPortrait(imageEl, 'hero', character.image ?? null, character.name);
		this.buildPortraitToggle(imageEl, name, character.has_taken_turn ?? false, toggleTurn, owner);

		// Middle: Character Info
		const infoEl = rowEl.createDiv({ cls: 'dse-init__info' });
		this.buildRowStatblockLink(infoEl.createDiv({ cls: 'dse-init__name', text: character.name }), character, name, owner);
		const conditionsEl = infoEl.createDiv({ cls: 'dse-init__conditions' });
		this.buildConditionRow(conditionsEl, rowEl, character, owner);
		this.buildActionChecklist(infoEl.createDiv({ cls: 'dse-init__actions' }), character, name, owner, 'init.hero.action');

		// Right: Health Info. ONE modal-open closure shared by the numeric control and
		// the SC-183 row bar, so the two affordances cannot drift; its apply callback
		// repaints BOTH readouts (text + instrument) in place.
		const rightEl = rowEl.createDiv({ cls: 'dse-init__right' });
		const healthEl = rightEl.createDiv({ cls: 'dse-init__health' });
		// SC-393: no maximum Stamina (a companion's `= yours`, a champion's `SPECIAL`, a hand-typed 0): the row keeps its turn, conditions
		// and actions; the Stamina lane says so and offers Set max Stamina. No readout, no bar, no Stamina window.
		if (staminaNotSetOf(character)) {
			this.buildNotSet(healthEl, character, name, owner);
			return;
		}
		let barEl: HTMLElement | null = null;
		const openHeroStamina = (): void => {
			const staminaBar = StaminaBar.fromHero(character);
			this.openModal(
				new StaminaEditModal(
					this.cx.app,
					staminaBar,
					true,
					character.name,
					() => {
						staminaBar.updateHero(character);
						this.updateStaminaDisplay(staminaEl, character);
						this.refreshRowStamina(barEl, character);
						// SC-183 r2: the state word lives on the conditions row now, so an
						// edit has to repaint it there too (same closure, so the numeric
						// readout, the instrument and the word cannot drift).
						this.refreshRowState(rowEl, character);
						void this.persist();
					},
					{ statblock: this.statblockLinkOf(character, name) },
				),
			);
		};
		const staminaEl = this.createStaminaControl(
			healthEl,
			`Edit Stamina: ${name}`,
			this.canWrite ? openHeroStamina : null,
			owner,
			'init.hero.stamina',
		);
		this.updateStaminaDisplay(staminaEl, character);

		// SC-183 — the row's real stamina instrument (Steel screen only; base/print keep
		// the numeric readout above).
		barEl = this.buildRowStamina(rowEl, character, undefined, undefined, openHeroStamina, owner, 'init.hero.bar');
	}

	// ------------------------------------------------------------------- group row

	/* ------------------------------------------------------------------ SC-183 r2:
	   THE SQUAD CAPTAIN.

	   Scott, 2026-08-22: "it should be clear who the squad leader is AND it should be
	   easy to change the squad leader when needed."

	   Rules (Draw Steel Monsters, "Using Minions"): the role is called CAPTAIN — "Any
	   non-Mount, non-minion creature, who speaks a language that a squad of minions can
	   understand can be attached to that squad as a captain… A squad of minions can have
	   only one captain"; the captain keeps their own Stamina ("A captain's Stamina isn't
	   added to a minion squad's Stamina pool"); and each minion "gains the benefits noted
	   at the 'With Captain' entry on their stat block". The replacement rule is explicit:
	   "If a squad of minions loses their captain, a new allied creature can become that
	   squad's captain at the start of the next round (no action required)."

	   WHAT THIS SHIPS (clarity, in full): the group body is stamped `data-squad` and
	   `data-captain=up|down`; every squad cell is stamped `data-squad-role`; the captain's
	   cell and detail row carry a crown badge whose WORD ("Captain" / "Captain down")
	   carries the meaning, with the crown as the second channel and colour only as the
	   third. The captain's cell is pulled to the head of the roster (a Steel `order`
	   reflow — no DOM reorder, so print is untouched), so "who is the captain" is answered
	   by the first cell in the squad, every time. "Captain down" is the state the rules'
	   replacement clause actually keys on, so the tracker announces the moment a swap
	   becomes legal.

	   ROUND 3 — THE OTHER HALF, "easy to change the captain", NOW SHIPS. Round 2 reported
	   that it could not be built honestly: `squad_role` was per-creature, the pool was
	   per-GROUP, and parse capped a squad group at two creatures (one minion type + at
	   most one captain), so a group never held a second candidate to promote. GH issue #67
	   ("Support multiple minion squads in the same group" — Delian Tomb W1 group 3 is two
	   "flows of the river" squads in one group) is exactly that model change, and this
	   round does it: the caps are gone, the pool resolves per SQUAD, and a third role
	   `attached` names a non-minion creature travelling with the squad that is not
	   currently its captain. See EncounterData's squad-helper block for the model and the
	   back-compat rule, and `buildCaptainBadge` for the one-click control. */
	private buildEnemyGroupRow(entry: HTMLElement, group: EnemyGroup, owner: Component): void {
		const groupEl = entry.createDiv({ cls: 'dse-init__groupbody' });

		// SC-393: creatures that belong to a hero are refused here, row by row. A group whose creatures are ALL refused draws only its name
		// and the messages: no turn control, no Stamina, no conditions. Otherwise the refused creatures are listed under the header and
		// every other creature, a squad's other minions and its captain included, runs as usual.
		const refused = refusedCreatures(group);
		if (refused.length > 0 && liveCreatures(group).length === 0) {
			groupEl.setAttribute('data-refused', 'on');
			groupEl.createDiv({ cls: 'dse-init__grouphead' }).createEl('h4', { text: group.name });
			this.buildRefusals(groupEl, refused, owner);
			return;
		}

		const { captains, anyDown } = this.squadCaptains(group);
		if (this.isSquad(group)) groupEl.setAttribute('data-squad', 'on');
		if (captains.length > 0) groupEl.setAttribute('data-captain', anyDown ? 'down' : 'up');
		// SC-183 r3 / GH #67 — how many squads this group holds, so the Steel layer can
		// tell a one-squad group (the historical shape) from a multi-squad one without
		// counting cells.
		if (this.isSquad(group)) groupEl.setAttribute('data-squads', String(minionCreatures(group).length));
		// SC-195 — state/testability hook: is ANY squad in this group currently running
		// with its captain Stamina bonus folded in? (A group may hold several squads;
		// this is the same group-level-summary-of-a-per-squad-fact convention `data-captain`
		// already uses for "down".)
		if (this.isSquad(group)) {
			groupEl.setAttribute(
				'data-captain-bonus',
				minionCreatures(group).some((m) => m.captain_bonus_active) ? 'on' : 'off',
			);
		}

		// Group Header — same SC-154 round 2 move as buildCharacterRow above: the turn
		// indicator becomes the header row's own first child (inside the group's card)
		// instead of a sibling floating outside `.dse-init__groupbody` entirely.
		const groupHeader = groupEl.createDiv({ cls: 'dse-init__grouphead' });
		this.buildTurnIndicator(
			groupHeader,
			group.name ?? 'Enemy group',
			group.has_taken_turn ?? false,
			this.canWrite
				? () => {
						group.has_taken_turn = !(group.has_taken_turn ?? false);
						return group.has_taken_turn;
					}
				: null,
			owner,
			'init.group.turn',
		);
		groupHeader.createEl('h4', { text: group.name });
		if (refused.length > 0) this.buildRefusals(groupEl, refused, owner);

		// Detailed Creature Row Container
		const detailRowContainer = groupEl.createDiv({ cls: 'dse-init__detail' });

		const shown = this.shownInstance(group);
		if (shown) {
			this.buildDetailedCreatureRow(
				detailRowContainer,
				shown.creature,
				shown.instance,
				shown.key,
				group,
				groupEl,
				owner,
			);
		}

		// If the enemy group contains a single creature, no need for a grid.
		const live = liveCreatures(group);
		if (live.length === 1 && live[0].amount === 1) {
			return;
		}

		// Grid of Creature Instances: every cell is a REAL toggle button (aria-pressed,
		// [data-selected] on --dse-select) tagged data-instance-key (CB-6), or a static
		// state display when read-only. Selection repaints through the kit handles.
		const instancesGrid = groupEl.createDiv({ cls: 'dse-init__grid' });
		// SC-196 round 4 (HIGH-1): each entry keeps its own UNSELECTED label text —
		// the repaint loop below (fired from whichever cell was clicked) needs every
		// OTHER cell's own "Select <creature> #<id>" wording, not a generic one.
		const cellHandles: { handle: IconButtonHandle; label: string; selectedLabel: string; key: string }[] = [];

		// Repaint the open creature in place: kit handles own aria-pressed; [data-selected] carries the --dse-select ring; setLabel
		// is the one update that reaches BOTH the accessible name and the hover tooltip (they cannot differ, see below). The detail
		// row is rebuilt. Used by a cell click and (GH #200) by a pick made in another tracker of this block (`syncSameLeaf`).
		const open = (creature: Creature, instance: CreatureInstance, key: string, picked: boolean): void => {
			for (const cell of cellHandles) {
				const selected = picked && cell.key === key;
				cell.handle.setPressed(selected);
				if (selected) cell.handle.buttonEl.setAttribute('data-selected', '');
				else cell.handle.buttonEl.removeAttribute('data-selected');
				cell.handle.setLabel(selected ? cell.selectedLabel : cell.label);
			}
			detailRowContainer.empty();
			this.buildDetailedCreatureRow(detailRowContainer, creature, instance, key, group, groupEl, owner);
		};

		group.creatures.forEach((creature, creatureIndex) => {
			if (refusalOf(creature) !== undefined) return; // SC-393: no cell, no key, nothing to select
			creature.instances?.forEach((instance) => {
				const instanceKey = `${creatureIndex}-${instance.id}`;
				const selected = !!shown?.picked && shown.key === instanceKey;
				// SC-196 round 4 (HIGH-1): Obsidian's `setTooltip` has no storage of its
				// own — it only ever writes `aria-label`, and the hover renderer reads
				// the tooltip text back off that same attribute at hover time. Tooltip
				// text and accessible name are therefore the SAME string; the selection
				// ring's state word has to live in the label itself, or it never reaches
				// the hover tooltip at all (round 3's separate setTooltip() call was
				// silently overwritten by the very next aria-label write and shipped a
				// no-op). aria-pressed still carries the state to AT independently.
				const label = `Select ${instanceName(creature, instance)}`;
				const selectedLabel = `Selected — ${instanceName(creature, instance)}`;

				let cellEl: HTMLElement;
				if (this.canWrite) {
					const handle = iconButton(
						instancesGrid,
						{
							label: selected ? selectedLabel : label,
							control: 'init.cell.stamina',
							pressed: selected,
							onClick: (evt) => {
								// SC-609: the detail row is emptied and rebuilt below, so a control of it that held focus is thrown away and
								// focus falls to <body> (the note's click shield keeps the press itself from focusing this cell). Remember
								// whether focus was inside the tracker (nothing is handed over when it was not: SC-588, a click never pulls
								// focus in), and give it to the cell that was pressed once the rebuild is done.
								// SC-615: the shield has already blurred a text box that held focus, so also ask what the press began with
								// (a keyboard click has no press, and its focus is on the cell, so only a mouse click reads the record).
								const press = this.cellPress;
								this.cellPress = null;
								const focusWasInside =
									captureControlFocus(this.rootEl, FOCUS_FAMILIES) !== null ||
									(!isKeyboardClick(evt) && press?.cell === handle.buttonEl && press.focusInside);
								open(creature, instance, instanceKey, true);

								// The cell persists (only the detail row was replaced), so it takes focus itself; a keyboard press had focus
								// on it already. A mouse press does not force the keyboard ring (no `focusVisible`), though Chromium may
								// still draw it when the user was using the keyboard just before.
								if (focusWasInside && focusIsFree(handle.buttonEl.ownerDocument)) focusControl(handle.buttonEl, isKeyboardClick(evt));

								// GH #200: remembered for this session, not written to the note.
								this.ownSelections().set(this.groupAddress(group), { creature: creature.name, nth: nthNamed(group.creatures, creature), id: instance.id });
								this.rememberSelections();
								this.syncSameLeaf();
							},
						},
						owner,
					);
					handle.buttonEl.addClass('dse-init__cell');
					cellHandles.push({ handle, label, selectedLabel, key: instanceKey });
					cellEl = handle.buttonEl;

					// Double-click: edit STAMINA.
					owner.registerDomEvent(cellEl, 'dblclick', () => {
						if (staminaNotSetOf(creature)) return; // SC-393: no maximum, no Stamina window
						if (group.is_squad && creature.squad_role === 'minion') {
							// The Task-3 decoupled modal: it mutates the shared model, then the
							// injected persist callback must BOTH refresh the owner UI AND save.
							// The whole-view update() is the equivalent coarse rebuild.
							this.openModal(
								new MinionStaminaPoolModal(
									this.cx.app,
									group,
									creature,
									() => {
										void this.rebuildAndPersist();
									},
									this.statblockLinkOf(creature, creature.name),
								),
							);
						} else {
							this.openCreatureStaminaModal(
								instance,
								creature,
								staminaEl,
								groupEl,
								instanceKey,
								null,
								null,
								group,
							);
						}
					});
				} else {
					cellEl = instancesGrid.createDiv({ cls: 'dse-init__cell' });
				}

				cellEl.setAttribute('data-instance-key', instanceKey);
				if (selected) cellEl.setAttribute('data-selected', '');

				// SC-183 r2 — the squad roster says which cell is the captain. The
				// attribute is free (it renders no box), and the badge is base-hidden
				// like every other r2 instrument, so print is byte-unchanged.
				if (this.isSquad(group) && creature.squad_role) {
					cellEl.setAttribute('data-squad-role', creature.squad_role);
					// The ROSTER CELL is itself a <button> (the instance selector), so it
					// can only ever hold a STATIC badge — a nested button would be invalid
					// HTML and its click would fight the cell's own. The cell therefore
					// answers "who is the captain" (round 2's job, unchanged) and the
					// change-captain CONTROL lives on the detail row, next to every other
					// per-creature control (stamina, conditions, actions).
					if (creature.squad_role === 'captain') {
						this.buildCaptainBadge(cellEl, creature, group, owner, { control: false });
					}
				}

				const imgEl = cellEl.createSpan({ cls: 'dse-init__cell-portrait' });
				this.renderPortrait(imgEl, 'enemy', creature.image ?? null, creature.name);

				const staminaEl = cellEl.createSpan({ cls: 'dse-init__stamina dse-init__cell-stamina' });
				this.updateStaminaDisplay(staminaEl, instance, creature, group);

				// SC-183 — the collapsed cell's MINI stamina variant: the bare kit gauge
				// under the numbers (Steel screen only; base/print keep the cell as-is).
				this.buildCellGauge(cellEl, instance, creature, group);
			});
		});

		if (cellHandles.length > 0) {
			this.groupRepaints.push(() => {
				const now = this.shownInstance(group);
				if (now) open(now.creature, now.instance, now.key, now.picked);
			});
		}
	}

	/** SC-393: the refusal rows of a group, in order. Only those rows: the rest of the group keeps running. */
	private buildRefusals(groupEl: HTMLElement, refused: ReturnType<typeof refusedCreatures>, owner: Component): void {
		for (const { creature, message } of refused) {
			const rowEl = buildRefusedRow(groupEl, creature.name, message);
			// GH #78: a refused creature keeps its statblock link (opening the note is how to check what it is); it still has no Stamina,
			// turn or condition control.
			const nameEl = rowEl.querySelector<HTMLElement>('.dse-init__name');
			if (nameEl) this.buildRowStatblockLink(nameEl, creature, creature.name, owner);
		}
	}

	// ------------------------------------------------------------- statblock link

	/** GH #78: the statblock link of `actor`: the note its `statblock:` string resolved to (`statblockFileOf`), as something a click opens,
	 *  or undefined when there is none (see there). A plain click opens a NEW tab, so the tracker stays open beside the statblock mid-fight
	 *  (the issue asks for it "for reference"); the modifier chords keep their Obsidian meaning (`Keymap.isModEvent`, as in
	 *  sccLinkClickHandler.ts): Ctrl/Cmd-click or a middle click a new tab, Ctrl/Cmd+Alt-click a split, Ctrl/Cmd+Alt+Shift-click a window.
	 *  The note is looked up again at click time: a rename keeps the same file, and a note deleted since the tracker loaded gets a Notice
	 *  and opens nothing (`openLinkText` would create an empty note at its old path). `open` says whether a note is opening. */
	private statblockLinkOf(actor: Hero | Creature, name: string): StatblockLink | undefined {
		const file = statblockFileOf(actor);
		if (!file) return undefined;
		return {
			name,
			open: (evt) => {
				const live = this.cx.app.vault.getAbstractFileByPath(file.path);
				if (!(live instanceof TFile)) {
					const whose = name ? `the statblock of ${name}` : 'the statblock';
					new Notice(`Draw Steel Elements: ${whose} (${file.path}) is no longer in your vault.`);
					return false;
				}
				// A window's "Open statblock" (the only way to click this while a window is open): focus belongs to the note now.
				if (this.activeModal) this.leftForStatblock = true;
				this.cx.app.workspace
					.getLeaf(Keymap.isModEvent(evt) || 'tab')
					.openFile(live, { active: true })
					.catch((error: unknown) => {
						// Rare (an unreadable note). From a window's button, the window has already closed without handing focus back
						// to the row; the Notice is the feedback.
						console.error('Draw Steel Elements: could not open the statblock note', error);
						new Notice(`Draw Steel Elements: couldn't open ${file.path}.`);
					});
				return true;
			},
		};
	}

	/** GH #78: the statblock link beside a name, an icon button, built only when the entry's statblock resolved to a note. A middle click
	 *  (`auxclick`, button 1) opens a new tab, as on an Obsidian link. Opening a note is not a write, so unlike the write controls it is
	 *  built on a read-only host (canvas) too. */
	private buildRowStatblockLink(nameEl: HTMLElement, actor: Hero | Creature, name: string, owner: Component): void {
		const link = this.statblockLinkOf(actor, name);
		if (!link) return;
		const { buttonEl } = iconButton(
			nameEl,
			{ icon: 'book-open', label: statblockLinkLabel(name), control: 'init.statblock', onClick: (evt) => link.open(evt) },
			owner,
		);
		buttonEl.addClass('dse-init__statblock');
		owner.registerDomEvent(buttonEl, 'auxclick', (evt: MouseEvent) => {
			if (evt.button !== 1) return;
			evt.preventDefault();
			link.open(evt);
		});
	}

	/** SC-393 (r5): a squad group with at least one minion the tracker still runs. A squad whose minions were all refused is run as
	 *  an ordinary group (its captain alone), which is how the builder already hands such a captain off. */
	private isSquad(group: EnemyGroup): boolean {
		return !!group.is_squad && minionCreatures(group).length > 0;
	}

	// ------------------------------------------------------------------ detail row

	private buildDetailedCreatureRow(
		container: HTMLElement,
		creature: Creature,
		instance: CreatureInstance,
		instanceKey: string,
		group: EnemyGroup,
		groupBodyEl: HTMLElement,
		owner: Component,
	): void {
		container.addClass('dse-init__row');
		// SC-426 — which instance this detail row currently shows. The grid cell's stamina
		// modal has no handle on the row, so it asks the DOM (`detailHandlesFor`) whether
		// the instance it just edited is the one on display.
		container.setAttribute('data-detail-key', instanceKey);
		// SC-183 r2 — the open creature's squad role, so the detail row says "this is the
		// captain" as plainly as the roster cell does.
		if (this.isSquad(group) && creature.squad_role) {
			container.setAttribute('data-squad-role', creature.squad_role);
		}

		// Left: Creature Image
		const imageEl = container.createDiv({ cls: 'dse-init__portrait' });
		this.renderPortrait(imageEl, 'enemy', creature.image ?? null, creature.name);

		// Middle: Creature Info
		const name = instanceName(creature, instance);
		const infoEl = container.createDiv({ cls: 'dse-init__info' });
		const nameEl = infoEl.createDiv({ cls: 'dse-init__name', text: name });
		// SC-183 r3 — THE change-captain affordance. On the opened creature's name line:
		// "Captain" (click to relieve) for the captain, "Make captain" for any other
		// non-minion creature in the squad group. Base-hidden, so print is unchanged.
		if (this.isSquad(group) && creature.squad_role) {
			const badge = this.buildCaptainBadge(nameEl, creature, group, owner);
			if (creature.squad_role === 'captain') this.buildCaptainPicks(nameEl, creature, group, owner, badge);
		}
		// GH #78: after the captain badge, so the name and its badge read together. The statblock is the creature's, not this instance's.
		this.buildRowStatblockLink(nameEl, creature, creature.name, owner);
		const conditionsEl = infoEl.createDiv({ cls: 'dse-init__conditions' });
		this.buildConditionRow(conditionsEl, container, instance, owner, creature, group);
		const isSquadMinion = !!group.is_squad && creature.squad_role === 'minion';
		// SC-278 — a squad minion's row carries the SQUAD's shared checklist, not its own.
		if (isSquadMinion) {
			this.buildSquadActionChecklist(infoEl.createDiv({ cls: 'dse-init__actions' }), creature, owner);
		} else {
			this.buildActionChecklist(infoEl.createDiv({ cls: 'dse-init__actions' }), instance, name, owner, 'init.detail.action');
		}

		// Right: Health Info
		// SC-154 round 2 — wrapped in the same `.dse-init__right` column the hero row has
		// always used. It was the only structural difference between the two rows, and it
		// cost the detail row every narrow-width rule keyed on `.dse-init__right` (the
		// `.dse-sidebar` block's right-alignment, and this round's `margin-left: auto`):
		// once the row wrapped, an enemy's stamina landed at the far LEFT of its own line
		// while a hero's stayed right. Same markup now, same behaviour.
		const rightEl = container.createDiv({ cls: 'dse-init__right' });
		const healthEl = rightEl.createDiv({ cls: 'dse-init__health' });
		// SC-393: see buildCharacterRow. For a squad the maximum is the PER-MINION Stamina; the pool is built from it by Set max Stamina.
		if (staminaNotSetOf(creature)) {
			this.buildNotSet(healthEl, creature, creature.name, owner, group);
			return;
		}
		// SC-183: one modal-open closure shared by the numeric control and the row bar
		// (same move as buildCharacterRow) — pool modal for squad minions, the unified
		// stamina modal for everything else.
		let barEl: HTMLElement | null = null;
		const openDetailStamina = (): void => {
			if (isSquadMinion) {
				// For minions in a squad: the pool modal. The pool is SHARED by every cell
				// of the squad, so a pool edit is a whole-model change: the coarse rebuild
				// path (same as the grid's dblclick route), never a detail-row-only
				// repaint — that left the other minions' cells on the old pool and the
				// killed minion's cell without DEAD (SC-417). The selected instance
				// survives (the view remembers it: `shownInstance`, GH #200).
				this.openModal(
					new MinionStaminaPoolModal(
						this.cx.app,
						group,
						creature,
						() => {
							void this.rebuildAndPersist();
						},
						this.statblockLinkOf(creature, creature.name),
					),
				);
			} else {
				// For normal creatures and captains
				this.openCreatureStaminaModal(
					instance,
					creature,
					staminaEl,
					groupBodyEl,
					instanceKey,
					barEl,
					container,
					group,
				);
			}
		};
		const staminaEl = this.createStaminaControl(
			healthEl,
			`Edit Stamina: ${name}`,
			this.canWrite ? openDetailStamina : null,
			owner,
			'init.detail.stamina',
		);
		this.updateStaminaDisplay(staminaEl, instance, creature, group);

		// SC-183 — the detail row's stamina instrument: the creature coordinate model
		// (no dying reserve), or the shared pool with death ticks for a squad minion; a
		// DEAD minion instance builds none and keeps the textual DEAD readout.
		barEl = this.buildRowStamina(container, instance, creature, group, openDetailStamina, owner, 'init.detail.bar');
	}

	// ------------------------------------------------------ creature stamina modal

	/** SC-183 r2 — repaints the squad's captain state in place after a stamina edit. A
	 *  captain crossing 0 flips the squad from "has a captain" to "captain down", which is
	 *  the moment the rules allow a replacement — so it must not wait for a coarse rebuild.
	 *  No-op on a group with no captain. */
	private refreshCaptainState(groupBodyEl: HTMLElement, group: EnemyGroup): void {
		const { captains, anyDown } = this.squadCaptains(group);
		if (captains.length === 0) return;
		groupBodyEl.setAttribute('data-captain', anyDown ? 'down' : 'up');
		// SC-195 — the group-level bonus-active summary (see the initial stamp in
		// buildEnemyGroupRow for why this is a group-level fact about a per-squad flag).
		if (this.isSquad(group)) {
			groupBodyEl.setAttribute(
				'data-captain-bonus',
				minionCreatures(group).some((m) => m.captain_bonus_active) ? 'on' : 'off',
			);
		}
		// SC-183 r3 — only the CAPTAIN badges carry a down state; the "Make captain"
		// candidates keep their word whatever the captains are doing.
		groupBodyEl
			.querySelectorAll<HTMLElement>(".dse-init__captain[data-role='captain']")
			.forEach((badge) => {
				const owner = captains.find((c) => c.name === badge.getAttribute('data-captain-for'));
				const down = owner ? isCaptainDown(owner) : anyDown;
				badge.setAttribute('data-down', down ? 'on' : 'off');
				// D2 (SC-195): the bonus suffix rides the same word this always repainted.
				const word = owner ? this.captainWord(group, owner) : down ? 'Captain down' : 'Captain';
				badge.querySelector<HTMLElement>('.dse-init__captain-word')?.setText(word);
			});
	}

	/** SC-426 — the detail row's stamina handles when it currently shows `instanceKey`,
	 *  else null (it shows a different creature, so an edit must not touch it). For the
	 *  grid-cell route, which opens the stamina modal with no row in hand. Looked up at
	 *  apply time, so a detail row re-drawn by a selection change while the modal was open
	 *  is still found. */
	private detailHandlesFor(
		groupBodyEl: HTMLElement,
		instanceKey: string,
	): { rowEl: HTMLElement; staminaEl: HTMLElement; barEl: HTMLElement | null } | null {
		const rowEl = groupBodyEl.querySelector<HTMLElement>(':scope > .dse-init__detail');
		if (!rowEl || rowEl.getAttribute('data-detail-key') !== instanceKey) return null;
		const staminaEl = rowEl.querySelector<HTMLElement>(':scope .dse-init__health > .dse-init__stamina');
		if (!staminaEl) return null;
		return { rowEl, staminaEl, barEl: rowEl.querySelector<HTMLElement>(':scope > .dse-init__bar') };
	}

	private openCreatureStaminaModal(
		instance: CreatureInstance,
		creature: Creature,
		staminaEl: HTMLElement,
		groupBodyEl: HTMLElement,
		instanceKey: string,
		barEl?: HTMLElement | null,
		/** SC-183 r2: the detail row, when the caller has one — the state chip lives on
		 *  its conditions line and repaints with the rest. The grid dblclick path has no
		 *  row in hand and passes null; the callback then finds the row itself (SC-426). */
		rowEl?: HTMLElement | null,
		group?: EnemyGroup,
	): void {
		const staminaBar = StaminaBar.fromCreature(instance, creature);
		this.openModal(
			new StaminaEditModal(
				this.cx.app,
				staminaBar,
				false,
				// #240: the instance number too, so two Ogres' windows can be told apart.
				instanceName(creature, instance),
				() => {
					staminaBar.updateCreature(instance);
					this.updateStaminaDisplay(staminaEl, instance, creature);
					// SC-426: the grid-cell route passes no row/bar — when the detail row is
					// showing THIS instance, repaint its number, bar and state chip through the
					// same refreshers the detail-row route uses; a row showing another creature
					// is left alone.
					const detail = rowEl ? null : this.detailHandlesFor(groupBodyEl, instanceKey);
					if (detail) this.updateStaminaDisplay(detail.staminaEl, instance, creature);
					const stateRowEl = rowEl ?? detail?.rowEl;
					if (stateRowEl) this.refreshRowState(stateRowEl, instance, creature, group);
					if (group) this.refreshCaptainState(groupBodyEl, group);

					// SC-195: a captain's Stamina crossing 0 (or a down captain healing back
					// above 0 while still bound) may flip whether ITS SQUAD's Stamina bonus is
					// active. That squad's pool (numbers + ticks) lives on a different
					// row/cell tree than this captain's own, so — like the promote/relieve
					// control already does — a bonus crossing gets the coarse rebuild instead
					// of trying to hand-patch every affected instrument in place.
					if (group && this.isSquad(group) && creature.squad_role === 'captain') {
						// every squad they lead (several only for a plain `captain_of` that same-named squads share, GH #238)
						let moved = false;
						for (const squad of squadsOfCaptain(group, creature)) moved = applyCaptainBonusTransition(group, squad) || moved;
						if (moved) {
							void this.rebuildAndPersist();
							return;
						}
					}

					// SC-183: the detail row's bar repaints with the same numbers (passed by the
					// detail-row path; the grid dblclick path finds it via SC-426's `detail`).
					this.refreshRowStamina(barEl ?? detail?.barEl ?? null, instance, creature);
					void this.persist();

					// CB-6: refresh THE instance's own grid cell, found by data-instance-key
					// within this group's body (legacy's nth-child(instance.id) lookup hit
					// the wrong cell for any creature after the first).
					const gridCell = groupBodyEl.querySelector<HTMLElement>(
						`.dse-init__cell[data-instance-key="${instanceKey}"] .dse-init__cell-stamina`,
					);
					if (gridCell) {
						this.updateStaminaDisplay(gridCell, instance, creature);
					}
					// SC-183: …and the same cell's mini gauge (same CB-6 keyed lookup).
					this.refreshCellGauge(
						groupBodyEl.querySelector<HTMLElement>(
							`.dse-init__cell[data-instance-key="${instanceKey}"] .dse-init__cell-gauge`,
						),
						instance,
						creature,
					);
				},
				{ statblock: this.statblockLinkOf(creature, creature.name) },
			),
		);
	}

	// -------------------------------------------------------------- targeted updates

	/** In-place stamina repaint: text + [data-state] (SC-5 — the state attribute keys
	 *  the --dse-stamina-* / --dse-danger tokens in CSS; never an inline color). */
	private updateStaminaDisplay(
		staminaEl: HTMLElement,
		character: Hero | CreatureInstance,
		creature?: Creature,
		group?: EnemyGroup,
	): void {
		const setState = (state: 'healthy' | 'dying' | 'dead' | null): void => {
			if (state) staminaEl.setAttribute('data-state', state);
			else staminaEl.removeAttribute('data-state');
		};

		// SC-393: a grid cell of an entry whose Stamina is "not set" has no number to show.
		if (this.notSetOf(character, creature)) {
			staminaEl.textContent = '\u2014';
			setState(null);
			return;
		}

		if (group?.is_squad && creature?.squad_role === 'minion') {
			// For minions in squads, display the minion stamina pool or DEAD
			if ((character as CreatureInstance).isDead) {
				staminaEl.textContent = `DEAD`;
				setState('dead');
			} else {
				const currentStamina = minionPoolOf(group, creature) ?? 0;
				// SC-195 / C1: the persisted, ORIGINAL-count-based max (never the alive
				// count). D2: the numbers fold the captain bonus in silently — the
				// parenthetical shows the CURRENT effective per-minion Stamina (base + the
				// active bonus), matching the pool's own per-minion build rule; the badge
				// carries the "why" in words.
				// SC-195 fix round (HIGH-1): the bonus folded into this readout must be the
				// PERSISTED flag (`foldedCaptainStaminaBonus`), never the live gate — see
				// that helper's doc comment for the two failure scenarios this replaces.
				const max = minionPoolMaxOf(creature);
				const effectivePer = (creature.max_stamina ?? 0) + foldedCaptainStaminaBonus(creature);
				staminaEl.textContent = `${currentStamina}/${max} (${effectivePer})`;
				setState(null);
			}
		} else {
			const currentStamina = character.current_stamina ?? 0;
			const tempStamina = character.temp_stamina ?? 0;
			const maxStamina = this.isHero(character)
				? character.max_stamina
				: creature?.max_stamina ?? 0;

			let displayText = `${currentStamina}`;
			if (tempStamina > 0) {
				displayText += `(+${tempStamina})`;
			}
			displayText += `/${maxStamina}`;

			staminaEl.textContent = displayText;
			setState(currentStamina < 0 ? 'dying' : tempStamina > 0 ? 'healthy' : null);
		}
	}

	// -------------------------------------------------------------- condition icons

	/** SC-183 r2 — the CONDITIONS ROW: the state chip, then the condition icons, then the
	 *  add affordance. Scott's ruling moved the WINDED/DYING word here from the stamina
	 *  lane; putting it in the same container (rather than in a new wrapper around it)
	 *  keeps the print/base DOM box-identical, because the chip is `display: none` in the
	 *  base sheet and a display:none node contributes no box — the same additive,
	 *  base-hidden contract every SC-183 instrument rides.
	 *
	 *  This method owns the container's whole content, so a condition add/remove rebuilds
	 *  the chip along with the icons instead of `empty()`ing it away. Callers never hold
	 *  the chip: `refreshRowState` re-queries it from the row. */
	private buildConditionRow(
		conditionsEl: HTMLElement,
		rowEl: HTMLElement,
		character: Hero | CreatureInstance,
		owner: Component,
		creature?: Creature,
		group?: EnemyGroup,
	): void {
		conditionsEl.empty();
		conditionsEl.createSpan({ cls: 'dse-init__state', attr: { 'data-state': 'none' } });
		this.buildConditionIcons(
			conditionsEl,
			character,
			owner,
			() => this.buildConditionRow(conditionsEl, rowEl, character, owner, creature, group),
			this.conditionOwnerName(character, creature),
		);
		this.refreshRowState(rowEl, character, creature, group);
	}

	private buildConditionIcons(
		container: HTMLElement,
		character: Hero | CreatureInstance,
		owner: Component,
		/** SC-183 r2: how to re-render the container after a conditions change. Defaults
		 *  to the pre-r2 behaviour (empty + rebuild the icons alone); the tracker rows
		 *  pass the whole conditions row, so the state chip survives an add/remove. */
		rebuild?: () => void,
		/** #240: who the conditions belong to, as the row names them (the hero's name, or "Ogre #2"), for the Conditions window's title. */
		ownerName?: string,
	): void {
		const conditions = character.conditions || [];
		const rerender =
			rebuild ??
			((): void => {
				container.empty();
				this.buildConditionIcons(container, character, owner, undefined, ownerName);
			});

		// D7 Task 1 (spec §2.1/§2.3): the per-entry icon rendering (interactive
		// iconButton in write mode, static span + applyConditionColor/Effect in
		// read-only mode) is now the shared kit core, framework/kit/conditionIcons.ts —
		// identical DOM/click/color/effect behavior, just relocated. The "Add Condition"
		// affordance below (element-specific: opens ConditionsModal, SC-186, a src/views/
		// UI shell) stays here.
		kitBuildConditionIcons(container, conditions, this.conditionManager, {
			owner,
			canRemove: this.canWrite,
			control: 'init.cond.remove',
			onRemove: (conditionEntry, pressed) => {
				// SC-614: the redraw below throws away every button of the row, and the note's click shield keeps the press from
				// focusing the button it presses, so focus was on whatever held it before (Add Condition, another chip) and fell to
				// <body>. Remember it (only when focus was inside THIS row: a press never pulls focus into the tracker, SC-588, and a
				// control elsewhere is not touched by the redraw), and give it to its rebuilt successor. A control that sat after the
				// removed chip is one place earlier now; the removed chip itself (a keyboard press) hands over to the next control.
				const held = captureControlFocus(container, CONDITION_ROW_FAMILIES);
				const removedAt = Array.from(container.querySelectorAll(`[${CONTROL_ATTR}="init.cond.remove"]`)).indexOf(pressed);
				const focus = held && held.nth > removedAt && removedAt >= 0 ? { ...held, nth: held.nth - 1 } : held;
				// SC-186 fix-round INFO-2: filter `character.conditions` FRESH here,
				// never the `conditions` closure snapshot captured when this row was
				// built. Two remove clicks fired in quick succession both rebuild this
				// row (container.empty() + buildConditionIcons), and a click landing on
				// an already-detached (but still listener-bound) icon from an EARLIER
				// generation used to filter ITS OWN captured snapshot instead of the
				// CURRENT array — silently resurrecting whatever an intervening click
				// had already removed. Reading `character.conditions` fresh closes that
				// gap for entries that keep stable object identity across THIS view's
				// own rebuilds (it always does — this method never clones entries).
				// NOTE: this is a narrower fix than "any stale click is safe" — the
				// filter predicate below is still REFERENCE equality
				// (`entry !== conditionEntry`), so it cannot match an entry whose
				// identity changed elsewhere in the meantime (e.g. ConditionsModal's own
				// internal representation clones every entry on every emitChange() —
				// SC-186 fix-round report, "INFO-2" — closing that gap needs identity-
				// or key-based removal, a restructuring out of this fix round's scope).
				character.conditions = (character.conditions || []).filter((entry) => entry !== conditionEntry);
				// SC-183 r2: `rerender` (the whole conditions row when the tracker rows pass
				// one) rather than a bare icons rebuild, so the state chip survives a removal.
				rerender();
				restoreControlFocus(container, focus, CONDITION_ROW_FAMILIES);
				void this.persist();
			},
		});

		// The add-condition affordance is pure write UI — not built when read-only.
		if (!this.canWrite) return;
		iconButton(
			container,
			{
				icon: 'plus-circle',
				label: 'Add Condition',
				control: 'init.cond.add',
				onClick: () => {
					this.openModal(
						new ConditionsModal(
							this.cx.app,
							character,
							this.conditionManager,
							(updated) => {
								character.conditions = updated;
								rerender();
								void this.persist();
							},
							ownerName,
						),
					);
				},
			},
			owner,
		).buttonEl.addClass('dse-cond--add');
	}

	/** #240: the name a row's Conditions window is titled with: the hero's name, or the creature instance's ("Ogre #2").
	 *  Creature rows always pass their creature; with none, the window keeps the plain "Conditions" title. */
	private conditionOwnerName(character: Hero | CreatureInstance, creature?: Creature): string | undefined {
		// `String()`: a YAML `name: 300` is a number at runtime, whatever the type says (as in MinionStaminaPoolModal's squadNameKey).
		// The tracker refuses a hero with no name, so this is never "undefined".
		if (this.isHero(character)) return String(character.name);
		return creature ? instanceName(creature, character) : undefined;
	}

	/** SC-393: the "Stamina not set" record of the entry `character` belongs to (the hero itself, or its creature). */
	private notSetOf(character: Hero | CreatureInstance, creature?: Creature) {
		return this.isHero(character) ? staminaNotSetOf(character) : creature ? staminaNotSetOf(creature) : undefined;
	}

	/** SC-393: the "Stamina not set" block in an entry's health column, with the Set max Stamina button on a writable host. */
	private buildNotSet(parent: HTMLElement, actor: Hero | Creature, name: string, owner: Component, group?: EnemyGroup): void {
		// The Steel row is a grid that places the row bar in its lower lane; this column takes that lane (see styles-source.css, SC-393).
		parent.parentElement?.addClass('dse-init__right--notset');
		buildStaminaNotSet(parent, {
			text: staminaNotSetOf(actor)?.text,
			source: staminaNotSetOf(actor)?.source,
			name,
			owner,
			onSetMax: this.canWrite ? () => this.openSetMax(actor, name, group) : null,
		});
	}

	/** SC-393: the prompt behind the Set max Stamina button. Opened by the click only, never on load. */
	private openSetMax(actor: Hero | Creature, name: string, group?: EnemyGroup): void {
		this.openModal(
			new SetMaxStaminaModal(this.cx.app, name, staminaNotSetOf(actor)?.text, staminaNotSetOf(actor)?.source, (value) => {
				setMaxStamina(actor, value, group);
				void this.rebuildAndPersist();
			}),
		);
	}

	private isHero(character: Hero | CreatureInstance): character is Hero {
		return 'isHero' in character ? character.isHero : false;
	}
}
