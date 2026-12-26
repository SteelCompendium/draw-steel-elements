// Plan 09 Task 3 (D2 §3.5b / OD-6) — the ONE stamina-modal template, on the kit
// managedModal (DseModal). StaminaEditModal (single stamina: hero/creature) and
// MinionStaminaPoolModal (the squad pool) were ~90% identical hand-rolled Modals; the
// shared template primitives now live HERE (staminaPreviewBar, staminaStepperRow,
// setButtonText — exported) and MinionStaminaPoolModal composes exactly the same
// scaffold plus its own optional minion-list section (.dse-sedit__minions).
//
// CB-8: every control is a kit iconButton/stepper — REAL <button>s with the REAL
// `disabled` property; the legacy "disabled" class (opacity + pointer-events) is gone.
//
// SC-5: this file (with MinionStaminaPoolModal.ts) was the inline-style epicenter. The
// preview bar's fill/delta widths are now `--dse-*` custom properties (setProperty
// geometry — the ONE sanctioned .style use, D2 §5) and every color comes from a class
// rule keyed to --dse-* tokens ([data-state] / [data-kind] / .dse-sedit__warn). Zero
// color literals, zero el.style.color.
//
// Persistence byte-compat (the Task-3 bar): the edit MATH is preserved verbatim from
// the legacy modal — pending-change bookkeeping, temp-absorbs-damage ordering, the
// hero ceil(-0.5 × max) floor, and clampStamina at Apply. The model mutation +
// updateCallback contract are unchanged, so the YAML any caller persists after an edit
// is byte-identical to what the legacy modal produced for the same edit.
import type { App, Component } from 'obsidian';
import {
	DseModal,
	iconButton,
	labelWithReason,
	renderStaminaGauge,
	setStaminaGaugeDelta,
	stampControl,
	staminaGaugeGeometry,
	openManagedModal,
	stepper,
	updateStaminaGauge,
} from '@/framework/kit';
import type { IconButtonHandle, StaminaGaugeValues, StepperHandle } from '@/framework/kit';
import { REASON_CREATURE_NO_RECOVERIES, REASON_NO_RECOVERIES, StaminaBar, zeroHealReason } from '@model/StaminaBar';
import { FREE_HEAL_LABEL, FREE_HEAL_NOTE, FreeHealConfirmModal } from './FreeHealConfirmModal';

// ---------------------------------------------------------------------------------
// Shared §3.5b template primitives (composed by BOTH stamina modals)

export interface StaminaPreviewBarOptions {
	/** Render the hero "Dying" threshold zone (single-stamina hero modal only). */
	dyingZone?: boolean;
	/** Minion-death tick positions as FRACTIONS of the track (minion pool modal only). */
	ticks?: number[];
}

export interface StaminaPreviewBarHandle {
	readonly rootEl: HTMLElement;
	/**
	 * Reflects the pending edit onto the LEGACY track, in place: fill/delta widths as
	 * --dse-fill/--dse-delta-fill percentages (sanctioned geometry), the delta's
	 * heal-vs-damage COLOR via [data-kind] class rules — never inline (SC-5).
	 */
	set(fillPct: number, deltaPct: number, kind: 'heal' | 'damage' | 'none'): void;
	/**
	 * SC-132/SC-133 RC-1+RC-2: reflects the same pending edit onto the STEEL GAUGE.
	 *
	 * `committed` and `pending` are the two states as whole {current, temp, max}
	 * triples, not percentages, because the gauge's scale depends on temp — handing it
	 * two pre-computed widths off two different denominators is exactly the bug SC-133
	 * exists to fix. The gauge draws the PENDING state (what Apply will produce) and
	 * ghosts the difference as a delta band.
	 */
	setGauge(committed: StaminaGaugeValues, pending: StaminaGaugeValues): void;
}

/**
 * The preview bar at the top of both stamina modals (D2 §3.5b).
 *
 * TWO instruments in one node, exactly like the element bar: the LEGACY `.dse-stamina`
 * track (fill + pending-delta flex pair, unchanged — Legacy is today's look) and, hidden
 * by the base sheet and revealed only by the Steel screen layer, the same forged gauge
 * the cluster draws.
 *
 * Why the modal gets the real gauge rather than a modal-shaped approximation: SC-133's
 * whole finding was that a preview computing its own geometry disagrees with the bar it
 * is previewing — temp stamina was invisible here, so a temp-only Damage press looked
 * like nothing had happened. One builder, one geometry function, one answer.
 */
export function staminaPreviewBar(
	parent: HTMLElement,
	opts: StaminaPreviewBarOptions = {},
): StaminaPreviewBarHandle {
	const rootEl = parent.createDiv({ cls: 'dse-stamina dse-stamina--modal' });
	const track = rootEl.createDiv({ cls: 'dse-stamina__track' });
	const fillEl = track.createDiv({ cls: 'dse-stamina__fill' });
	fillEl.setAttribute('data-state', 'healthy');
	const deltaEl = track.createDiv({ cls: 'dse-stamina__delta' });
	deltaEl.setAttribute('data-kind', 'none');
	if (opts.dyingZone) {
		const zone = track.createDiv({ cls: 'dse-stamina__threshold dse-stamina__threshold--dying' });
		zone.createSpan({ cls: 'dse-stamina__label', text: 'Dying' });
	}
	for (const frac of opts.ticks ?? []) {
		const tick = track.createDiv({ cls: 'dse-stamina__tick' });
		tick.style.setProperty('--dse-tick-x', `${frac * 100}%`);
	}

	const gaugeOpts = { dyingZone: opts.dyingZone === true, ticks: opts.ticks };
	const cluster = rootEl.createDiv({ cls: 'dse-stamina__cluster dse-stamina__cluster--preview' });
	const gaugeEl = renderStaminaGauge(cluster, gaugeOpts);

	return {
		rootEl,
		set(fillPct: number, deltaPct: number, kind: 'heal' | 'damage' | 'none'): void {
			fillEl.style.setProperty('--dse-fill', `${fillPct}%`);
			deltaEl.style.setProperty('--dse-delta-fill', `${kind === 'none' ? 0 : deltaPct}%`);
			deltaEl.setAttribute('data-kind', kind);
		},
		setGauge(committed: StaminaGaugeValues, pending: StaminaGaugeValues): void {
			cluster.setAttribute('data-temp', (pending.temp ?? 0) > 0 ? 'on' : 'off');
			updateStaminaGauge(gaugeEl, pending, gaugeOpts);
			// Both ends of the band are measured on the PENDING scale (same denominator),
			// or a temp change would move the ruler out from under the comparison.
			const scale = { ...committed, temp: pending.temp };
			const from = staminaGaugeGeometry(scale, gaugeOpts).capX;
			const to = staminaGaugeGeometry(pending, gaugeOpts).capX;
			const kind = to > from ? 'heal' : to < from ? 'damage' : 'none';
			setStaminaGaugeDelta(gaugeEl, Math.min(from, to), Math.abs(to - from), kind);
		},
	};
}

export interface StaminaStepperRowOptions {
	value: number;
	min?: number;
	max?: number;
	/** Accessible name of the stepper group (the ± buttons derive theirs from it). */
	label: string;
	/** SC-408: control-id prefix for the stepper's parts (see stepper's `control`). */
	control?: string;
	/** The "/ N" display max shown beside the stepper. */
	displayMax: number;
	onChange: (value: number) => void;
	/** SC-430: forwarded to the stepper's opt-in `onDraftInput` (see StepperOptions). */
	onDraftInput?: (draft: number | null) => void;
}

/** The shared "⊖ [value] ⊕ / max" row: a kit editable stepper plus the max display. */
export function staminaStepperRow(
	parent: HTMLElement,
	opts: StaminaStepperRowOptions,
	owner: Component,
): StepperHandle {
	const rowEl = parent.createDiv({ cls: 'dse-sedit__stepper-row' });
	const handle = stepper(
		rowEl,
		{
			value: opts.value,
			min: opts.min,
			max: opts.max,
			editable: true,
			// Stamina is count-like: a typed "7.5" commits 7 (Math.trunc — the legacy
			// modals' parseInt semantics), so persist() never writes a float.
			integer: true,
			label: opts.label,
			control: opts.control,
			onChange: opts.onChange,
			onDraftInput: opts.onDraftInput,
		},
		owner,
	);
	rowEl.createSpan({ cls: 'dse-sedit__max', text: `/ ${opts.displayMax}` });
	return handle;
}

/**
 * Updates a kit iconButton's visible text AND accessible name in place (the dynamic
 * "Gain N Stamina" apply button). DOM text only — no styles involved.
 */
export function setButtonText(btn: IconButtonHandle, text: string): void {
	btn.buttonEl.querySelector('.dse-btn__text')?.setText(text);
	btn.setLabel(text);
}

// SC-428: the three disabled reasons (no Recoveries / zero recovery value / already at max)
// live in model/StaminaBar.ts and are SHARED with the Catch Breath strip + popover — one
// wording per reason on every surface, composed name-first (SC-324, kit `labelWithReason`). House rule (FOLLOWUPS #27b, SC-133 I3): a disabled
// Spend Recovery always shows why (CB-8).
/** The Spend Recovery button's own accessible name/tooltip (FOLLOWUPS #27-fix-round
 *  finding 1) — re-asserted via setLabel whenever the button re-enables, so the reason
 *  above never sticks past the state it describes (the hover tooltip IS the aria-label,
 *  so "clearing" a reason means re-asserting the plain label). */
const SPEND_RECOVERY_LABEL = 'Spend Recovery';
/** SC-324: the disabled reason is part of the ONE aria-label (hover + accessible name), so
 *  it follows the action: "Spend Recovery: No Recoveries remaining" — never replaces it. */
const spendRecoveryReasonLabel = (reason: string): string => labelWithReason(SPEND_RECOVERY_LABEL, reason);
/** SC-432: a HERO with no Recoveries pool gets the same quick action relabelled (it heals one
 *  Recovery's worth and spends nothing); its own accessible name / tooltip states that, and the
 *  disabled reasons compose onto it name-first exactly like Spend Recovery's. */
const FREE_HEAL_TIP = labelWithReason(FREE_HEAL_LABEL, FREE_HEAL_NOTE);
const freeHealReasonLabel = (reason: string): string => labelWithReason(FREE_HEAL_LABEL, reason);

/**
 * SC-427: reads the Apply box as a whole-number MAGNITUDE. `Number()`, not `parseInt`: a
 * number input's value may be exponent form ("1e3" is valid and means 1000; parseInt read 1).
 * Truncates toward zero (the legacy parseInt rule for "7.9" -> 7); empty / unparseable -> NaN
 * (the caller's "do nothing" guard — note `Number('')` is 0, so blank is screened out first).
 */
export function readAmount(raw: string): number {
	const trimmed = raw.trim();
	return trimmed === '' ? NaN : Math.trunc(Number(trimmed));
}

// ---------------------------------------------------------------------------------
// The single-stamina modal (hero / creature)

/**
 * SC-132 H1: the two things a CALLER can know that the `StaminaBar` model cannot.
 *
 * Both exist because the hero sheet now opens this modal (its bar mounts canPersist, and
 * the duplicate stepper row it replaced is gone). The sheet's Recoveries are real but
 * they are not a `StaminaBar`'s: their size and their heal rate come from
 * `deriveHeroStats`, where kits and class features can move them.
 */
export interface StaminaEditModalOptions {
	/**
	 * Overrides RR §8's default recovery value (`StaminaBar.recoveryValue`, i.e.
	 * `floor(max/3)`). The hero sheet passes its DERIVED value; without this the modal
	 * would heal the book rate while the sheet's own Catch Breath button, two inches
	 * away, healed the kit-adjusted one.
	 */
	recoveryValue?: number;
	/**
	 * Render the Spend Recovery quick action at all. Default true (every pre-SC-132
	 * caller). False is for a caller that KNOWS there is no pool to spend from — see
	 * hero/view.ts: without it the button renders enabled, heals `recoveryValue` and
	 * spends nothing, because `recoveriesTracked` gates the decrement but not the
	 * control.
	 */
	spendRecovery?: boolean;
	/** SC-428: the caller could not derive a recovery value at all — a zero-gain Spend Recovery
	 *  then says so instead of "Recovery value is 0". Since #181 the hero sheet does not open this
	 *  window without a max Stamina, so no shipped caller reaches it with this true. */
	recoveryValueUnknown?: boolean;
	/** GH #78: the statblock this hero or creature was loaded from (the initiative tracker passes it when the entry's `statblock:`
	 *  string named a note); the window then offers "Open statblock". */
	statblock?: StatblockLink;
}

/** GH #78: a statblock link, as a Stamina window gets it from the initiative tracker: the hero's or creature's name (for the button's
 *  accessible name) and the action that opens its statblock note (the caller decides how, and whether the note is still there). `open`
 *  returns true when a note is opening, false when there was none to open (the caller has shown a Notice, and the window stays
 *  open). */
export interface StatblockLink {
	name: string | undefined;
	open(evt: MouseEvent): boolean;
}

/** GH #78: a statblock link's accessible name (and tooltip): "Open statblock: Goblin", or just "Open statblock" for an entry with no name. */
export function statblockLinkLabel(name: string | undefined): string {
	return name ? `Open statblock: ${name}` : 'Open statblock';
}

/**
 * GH #78: "Open statblock", the last thing in a Stamina window's body (after the sections, so the window's first focus stays on its
 * Apply box). A click opens the note, then closes the window, as Escape would (nothing pending is applied): the window would otherwise
 * sit over the statblock it opened. Opening first lets the caller see the exit as a statblock link's (the tracker then leaves focus to
 * the note instead of handing it back to the row). When there is no note to open, the window stays open with what was typed in
 * it. A middle click opens the note in a new tab, as an Obsidian link does. Shared by both Stamina windows; no link, no button.
 */
export function buildStatblockLink(modal: DseModal, link: StatblockLink | undefined, control: string): void {
	if (!link) return;
	const follow = (evt: MouseEvent): void => {
		if (link.open(evt)) modal.close();
	};
	const { buttonEl } = iconButton(
		modal.body.createDiv({ cls: 'dse-sedit__statblock' }),
		{
			icon: 'book-open',
			text: 'Open statblock',
			label: statblockLinkLabel(link.name),
			control,
			onClick: follow,
		},
		modal.lifecycle,
	);
	modal.lifecycle.registerDomEvent(buttonEl, 'auxclick', (evt: MouseEvent) => {
		if (evt.button !== 1) return;
		evt.preventDefault();
		follow(evt);
	});
}

// ---------------------------------------------------------------------------------
// SC-465: keep keyboard focus inside the modal when a focused button disables itself

/** Tab stops, as the kit's initial-focus query reads them (managedModal FOCUSABLE) — real
 *  `disabled` controls and `tabindex="-1"` are skipped. */
const TAB_STOPS =
	'button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
	'textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * SC-465 (follows SC-428 review M1, RecoveriesStrip): a control that disables itself WHILE IT HOLDS
 * FOCUS makes Chromium drop focus to `<body>`, so the next Tab starts at the top of the page. Hand
 * focus to the NEXT enabled tab stop after `from` inside `root` (document order), or the previous
 * one when nothing follows; do nothing when `root` has no enabled stop (never `<body>`, never
 * outside `root`). `visible` carries the ring: a keyboard press shows the target's focus ring, a
 * mouse press does not (the same `focusVisible` handoff as host/adoptView's refocus).
 */
export function focusNeighbourStop(root: HTMLElement, from: HTMLElement, visible: boolean): void {
	const stops = Array.from(root.querySelectorAll<HTMLElement>(TAB_STOPS)).filter(
		(el) => el !== from && el.getAttribute('tabindex') !== '-1' && !el.closest('[hidden]'),
	);
	const after = stops.find((el) => from.compareDocumentPosition(el) & from.DOCUMENT_POSITION_FOLLOWING);
	const before = [...stops].reverse().find((el) => from.compareDocumentPosition(el) & from.DOCUMENT_POSITION_PRECEDING);
	// `focusVisible` (Chromium 124+) is the ring state; older engines ignore the key.
	const focusOptions: FocusOptions & { focusVisible: boolean } = { preventScroll: true, focusVisible: visible };
	(after ?? before)?.focus(focusOptions);
}

/** Did `el` show its focus ring (`:focus-visible`) — i.e. was it reached/pressed by keyboard? */
function showsFocusRing(el: HTMLElement): boolean {
	try {
		return el.matches(':focus-visible');
	} catch {
		return true; // an engine without :focus-visible: treat as keyboard
	}
}

/** SC-393: what the window says instead of opening on a maximum that is not a number, or is 0 or below (#181) (Draw Steel's own capitalised terms, so a constant). */
const NO_MAX_MESSAGE = 'Max Stamina is not set, so Stamina cannot be edited here. Set max Stamina first.';

export class StaminaEditModal extends DseModal {
	private staminaBar: StaminaBar;
	private isHero: boolean;
	private name: string;
	private updateCallback: () => void;
	private opts: StaminaEditModalOptions;

	// Pending STAMINA and Temp STAMINA changes — the legacy bookkeeping, verbatim
	// (byte-compat-load-bearing: every Apply funnels through clampStamina below).
	private pendingStaminaChange: number = 0;
	private pendingTempStaminaChange: number = 0;
	// FOLLOWUPS #27b: pending Recoveries spend, same bookkeeping shape as the two
	// above — only ever touched (non-zero) when the model carries `recoveries`
	// (D7 §4.2). Applied to `staminaBar.recoveries` on Apply, alongside the stamina
	// fields; reset back to 0 by Reset.
	private pendingRecoveriesChange: number = 0;
	// SC-430: the change a half-typed (not yet committed) Stamina / Temp Stamina draft
	// WOULD stage if it committed now, or null when there is no parseable dirty draft.
	// Read ONLY by updateActionButton, so Apply's label (and enabled state) already show the
	// post-commit result while the field is still focused. That keeps Apply from MOVING at
	// blur: a right-aligned label that changes width between mousedown (blur) and mouseup
	// shifts the button out from under the press, and Chromium drops that click. Nothing else
	// in this modal changes size at commit (the gauge is fixed geometry). The pending*
	// fields above stay the committed truth; the draft is never persisted by itself.
	private draftStaminaChange: number | null = null;
	private draftTempStaminaChange: number | null = null;
	// SC-427 (review R1-M1): the stored position and bounds updateActionButton needs to label the
	// Stamina part with what Apply will actually write (see there). Set once in onOpen.
	private staminaFrame = { current: 0, floor: 0, max: 0 };
	// SC-432: the free-heal confirmation (hero with no Recoveries pool) is asked on the FIRST press
	// in this modal session and never again; a Cancel leaves it false so the next press asks again.
	// Per modal INSTANCE, so a freshly opened modal always asks (a closed modal is one-shot).
	private freeHealConfirmed = false;

	constructor(
		app: App,
		staminaBar: StaminaBar,
		isHero: boolean,
		name: string,
		updateCallback: () => void,
		opts: StaminaEditModalOptions = {},
	) {
		super(app);
		this.staminaBar = staminaBar;
		this.isHero = isHero;
		this.name = name;
		this.updateCallback = updateCallback;
		this.opts = opts;
	}

	onOpen() {
		this.setDseTitle(this.name ? `${this.name} Stamina` : 'Stamina');

		// SC-393: with no usable maximum every number below is NaN: Healing and Full Heal would turn a valid Stamina into NaN and Apply
		// would write it. #181: a maximum of 0 or below is no better: the clamp below would write 0 (or the max) over a valid Stamina.
		// The initiative tracker and the hero sheet do not open this window then; `ds-stamina` with a typed `max_stamina: 0` does, and
		// this is its answer. It is also the backstop for every caller. Nothing here can write.
		if (!Number.isFinite(this.staminaBar.max_stamina) || this.staminaBar.max_stamina <= 0) {
			this.body.createEl('p', { text: NO_MAX_MESSAGE });
			return;
		}

		// Adjust maxStamina and negativeStaminaLimit based on character type (legacy
		// verbatim; the hero floor is ceil(-0.5 × max)).
		const maxStamina = this.staminaBar.max_stamina;
		// SC-393: a stored non-finite current (the `.nan` the old bug wrote) reads as full, as an absent one does: the heal buttons never see NaN.
		const storedCurrent = this.staminaBar.current_stamina;
		const currentStamina = storedCurrent !== undefined && Number.isFinite(storedCurrent) ? storedCurrent : maxStamina;
		// SC-433 (review LOW-1): a hand-edited NEGATIVE stored temp counts as 0 for all the modal's math
		// (field start, Damage absorption, Kill, Full Heal, labels, Apply) — never a "Gain 3 Temp Stamina"
		// from Damage. Opening and cancelling writes nothing; an Apply writes the clamped result.
		const storedTemp = this.staminaBar.temp_stamina;
		const currentTempStamina = Math.max(0, storedTemp !== undefined && Number.isFinite(storedTemp) ? storedTemp : 0);
		const negativeStaminaLimit = this.isHero ? Math.ceil(-0.5 * maxStamina) : 0;
		this.staminaFrame = { current: currentStamina, floor: negativeStaminaLimit, max: maxStamina };
		// FOLLOWUPS #27b (fixed by #27-fix-round finding 2): gated on `recoveries_max`
		// (D7 §4.2) — the same presence gate stamina-bar/view.ts uses
		// (model.recoveries_max !== undefined) to decide whether to render the
		// recoveries strip at all, and the single source of truth per docs/stamina-bar.md
		// and StaminaBar's own field comment. `recoveries_max` set with `recoveries`
		// omitted is schema-legal and means "0 remaining" (matching the bar's `?? 0`
		// below) — gating on `recoveries !== undefined` instead missed that case: the
		// button never disabled and `recoveries` never got written back. A legacy block
		// (both fields absent) still leaves this false and pendingRecoveriesChange stays
		// 0 forever, so Spend Recovery's disable gate and recoveries write-back below are
		// both no-ops for it (behavior unchanged, per the followup).
		const recoveriesTracked = this.staminaBar.recoveries_max !== undefined;
		const currentRecoveries = this.staminaBar.recoveries ?? 0;
		// SC-432 (Scott, 2026-10-18): a creature has no Recoveries at all, so its Spend Recovery is
		// always disabled; a hero with no pool to spend from keeps a plain "heal one Recovery's
		// worth" shortcut, relabelled (it spends nothing) and confirmed on first use. A hero WITH a
		// pool is the unchanged Spend Recovery. `recoveriesTracked` stays the pool gate everywhere.
		const isCreature = !this.isHero;
		const isFreeHeal = this.isHero && !recoveriesTracked;
		const buttonLabel = isFreeHeal ? FREE_HEAL_LABEL : SPEND_RECOVERY_LABEL;
		const buttonTip = isFreeHeal ? FREE_HEAL_TIP : SPEND_RECOVERY_LABEL;

		// -- The preview bar (shared template) --------------------------------------
		const bar = staminaPreviewBar(this.body, { dyingZone: this.isHero });
		const updateBar = (): void => {
			// Legacy geometry verbatim: percentages over max + dying zone.
			const dyingLength = negativeStaminaLimit * -1;
			const barLength = maxStamina + dyingLength;
			const adjustedCurrentStamina = currentStamina + dyingLength; // SC-393: the sanitised local, never a raw NaN off the model
			// SC-427 (R3-F5): the bar previews the change Apply WRITES (clamped into [floor, max]),
			// the same value the Apply label states — never the raw staged sum (25 - 3 = 22 under max 20).
			const appliedStaminaChange = this.appliedStaminaChange(this.pendingStaminaChange);
			if (appliedStaminaChange > 0) {
				bar.set(
					(adjustedCurrentStamina / barLength) * 100,
					(appliedStaminaChange / barLength) * 100,
					'heal',
				);
			} else if (appliedStaminaChange < 0) {
				bar.set(
					((adjustedCurrentStamina + appliedStaminaChange) / barLength) * 100,
					(appliedStaminaChange / barLength) * -100,
					'damage',
				);
			} else {
				bar.set((adjustedCurrentStamina / barLength) * 100, 0, 'none');
			}
			// SC-132/SC-133 RC-1+RC-2: the same pending edit on the Steel gauge, as whole
			// values rather than percentages. This is additive — the legacy geometry above
			// is untouched, and so is every number Apply persists.
			bar.setGauge(
				{
					current: currentStamina,
					temp: currentTempStamina,
					max: maxStamina,
				},
				{
					current: currentStamina + appliedStaminaChange,
					temp: currentTempStamina + this.pendingTempStaminaChange,
					max: maxStamina,
				},
			);
		};

		// -- Body sections: apply | numeric adjust + temp | quick actions -----------
		const row = this.body.createDiv({ cls: 'dse-sedit__row' });

		// Apply-damage/heal panel.
		const applySection = row.createDiv({ cls: 'dse-modal__section dse-sedit__apply' });
		const applyRow = applySection.createDiv({ cls: 'dse-sedit__apply-row' });
		applyRow.createSpan({ text: 'Apply' });
		const applyInput = applyRow.createEl('input', {
			type: 'number',
			cls: 'dse-sedit__apply-input',
		});
		applyInput.value = '0';
		applyInput.setAttribute('aria-label', 'Amount to apply');
		stampControl(applyInput, 'sedit.apply-amount');
		// SC-133 RC-3: the Apply box is a MAGNITUDE, not a signed delta — Damage/Healing
		// already pick the direction via which button is pressed. `min="0"` mirrors the
		// exact idiom the temp stepper below already uses for the same reason (a
		// decrement guard that refuses to go negative, never a silent sign flip).
		applyInput.setAttribute('min', '0');

		iconButton(
			applySection,
			{
				icon: 'sword',
				label: 'Damage',
				text: 'Damage',
				control: 'sedit.damage',
				onClick: () => {
					const parsed = readAmount(applyInput.value);
					if (!isNaN(parsed)) {
						// SC-133 RC-3: clamp to a magnitude — a negative typed/leftover
						// value must never invert Damage into a temp-stamina mint (it
						// used to: Math.min(adjustment, tempAvailable) with a negative
						// adjustment flips the subtraction below into an addition).
						const adjustment = Math.max(0, parsed);
						// Legacy verbatim: damage consumes temp STAMINA first, the
						// remainder is capped at the distance to the death floor.
						const tempStaminaAvailable = currentTempStamina + this.pendingTempStaminaChange;
						const tempStaminaUsed = Math.min(adjustment, tempStaminaAvailable);
						this.pendingTempStaminaChange -= tempStaminaUsed;
						const remainingDamage = adjustment - tempStaminaUsed;
						this.pendingStaminaChange -= Math.min(
							remainingDamage,
							this.amountToDeath(currentStamina, negativeStaminaLimit),
						);
						refresh();
					}
				},
			},
			this.lifecycle,
		).buttonEl.classList.add('dse-sedit__btn');
		iconButton(
			applySection,
			{
				icon: 'plus',
				label: 'Healing',
				text: 'Healing',
				control: 'sedit.healing',
				onClick: () => {
					const parsed = readAmount(applyInput.value);
					if (!isNaN(parsed)) {
						// SC-133 RC-3: same magnitude clamp as Damage — a negative value
						// must never invert Healing into applied damage.
						const adjustment = Math.max(0, parsed);
						this.pendingStaminaChange += Math.min(
							adjustment,
							this.amountToMaxStamina(currentStamina, maxStamina),
						);
						refresh();
					}
				},
			},
			this.lifecycle,
		).buttonEl.classList.add('dse-sedit__btn');

		// Numeric adjust (kit stepper) + temp stamina.
		const adjustSection = row.createDiv({ cls: 'dse-modal__section dse-sedit__adjust' });
		// SC-427: BOUNDED to [negativeStaminaLimit, maxStamina] through the kit stepper's own
		// min/max (the minion pool modal's idiom). The invariant: the field's shown value, the
		// Apply label (committed AND the SC-430 half-typed draft) and the value Apply persists
		// always agree — a typed 30 over max 20 commits (and shows) 20, a `+` at max is a real
		// disabled button instead of a step past the bound. The kit clamps every typed/stepped
		// commit and parseDraft (the draft preview) before this modal sees it. This retires the
		// old "KNOWN DEVIATION (degenerate overshoot corridor)": legacy's corrective `+` from an
		// overshoot no longer has an overshoot to correct.
		//
		// A hand-edited out-of-range stored value (25/20, creature -3, hero -10 under a -7
		// floor) must not STAGE a change by merely opening: the kit seeds/clamps only the
		// DISPLAYED value (no onChange fires), pendingStaminaChange stays 0, so the modal opens
		// on "No Stamina Change" with Apply disabled. The first real edit then stages from the
		// stored value (shown 20 under stored 25, `-` -> 19 -> "Lose 6", persists 19).
		/** The pending Stamina change a typed/stepped `value` stages (onChange AND the SC-430 draft preview). */
		const stagedStamina = (value: number): number => value - currentStamina;
		const staminaStepper = staminaStepperRow(
			adjustSection,
			{
				value: currentStamina,
				min: negativeStaminaLimit,
				max: maxStamina,
				label: 'Stamina',
				control: 'sedit.stamina',
				displayMax: maxStamina,
				onChange: (value) => {
					this.pendingStaminaChange = stagedStamina(value);
					refresh();
				},
				onDraftInput: (draft) => {
					this.draftStaminaChange = draft === null || draft === staminaStepper.getValue() ? null : stagedStamina(draft);
					this.updateActionButton(actionBtn);
				},
			},
			this.lifecycle,
		);

		const tempSection = adjustSection.createDiv({ cls: 'dse-sedit__temp' });
		tempSection.createDiv({ cls: 'dse-sedit__temp-title', text: 'Temporary Stamina' });
		// min 0 IS the legacy behavior: the decrement guard refused to go below 0 and
		// typed negatives were corrected to 0 — the stepper floor reproduces both
		// (with a real disabled minus at the floor instead of a silent no-op, CB-8).
		/** The pending Temp change a typed/stepped `value` stages (onChange AND the SC-430 draft preview).
		 *  SC-433: a DIRECT edit, exactly like the Stamina field above — the field's value becomes temp,
		 *  so "-" lowers it by one and a lower typed number lowers it (the stepper floors at 0). */
		const stagedTemp = (value: number): number => value - currentTempStamina;
		const tempStepper = stepper(
			tempSection,
			{
				value: currentTempStamina,
				min: 0,
				editable: true,
				integer: true, // typed "2.5" commits 2 (legacy parseInt semantics)
				label: 'Temporary Stamina',
				control: 'sedit.temp',
				onDraftInput: (draft) => {
					this.draftTempStaminaChange = draft === null || draft === tempStepper.getValue() ? null : stagedTemp(draft);
					this.updateActionButton(actionBtn);
				},
				onChange: (value) => {
					// SC-433 (Scott, 2026-10-18): the temp field is a DIRECT edit, like the Stamina field —
					// "+" / "-" step it by one and a typed number sets it exactly (floor 0 from the stepper).
					// This replaces SC-133 RC-5's take-the-higher on every edit, which made "-" and a lower
					// typed value silent no-ops (CB-8). "Keep the higher" (RAW: temp doesn't stack) belongs
					// only to GAINING temp from an effect; the modal has no such path. Damage absorption,
					// Kill and Full Heal move pendingTempStaminaChange themselves, and the field edits the
					// resulting running position (currentTempStamina + pendingTempStaminaChange).
					this.pendingTempStaminaChange = stagedTemp(value);
					refresh();
				},
			},
			this.lifecycle,
		);

		// Quick modifiers.
		const quickSection = row.createDiv({ cls: 'dse-modal__section dse-sedit__quick' });
		iconButton(
			quickSection,
			{
				icon: 'skull',
				label: 'Kill',
				text: 'Kill',
				control: 'sedit.kill',
				variant: 'danger',
				onClick: () => {
					// SC-427: never positive — a hand-edited current already BELOW the floor
					// (hero -10 under a -7 floor) must not turn Kill into a "Gain".
					this.pendingStaminaChange = Math.min(0, negativeStaminaLimit - currentStamina);
					this.pendingTempStaminaChange = -currentTempStamina; // Remove all temp STAMINA
					refresh();
				},
			},
			this.lifecycle,
		).buttonEl.classList.add('dse-sedit__btn');
		iconButton(
			quickSection,
			{
				icon: 'plus',
				label: 'Full Heal',
				text: 'Full Heal',
				control: 'sedit.full-heal',
				onClick: () => {
					// SC-427: never negative — a stored value already past max (25/20) is "no
					// Stamina change", not "Lose 5" (Full Heal is a heal; same class as Kill).
					this.pendingStaminaChange = Math.max(0, maxStamina - currentStamina);
					this.pendingTempStaminaChange = -currentTempStamina; // Reset temp stamina to 0
					refresh();
				},
			},
			this.lifecycle,
		).buttonEl.classList.add('dse-sedit__btn');
		// SC-132 H1: a caller that knows there is no pool can suppress the control
		// outright. `recoveriesTracked` below gates the DECREMENT and the zero-disable,
		// not the button — so on a bar with no pool the press heals and spends nothing,
		// which on the hero sheet (whose pool is real but lives on HeroState) would have
		// been free healing at the wrong rate.
		const spendRecoveryBtn = this.opts.spendRecovery === false ? null : iconButton(
			quickSection,
			{
				icon: 'syringe',
				label: buttonTip,
				text: buttonLabel,
				control: 'sedit.spend-recovery',
				onClick: () => {
					// SC-432 backstop: a creature has nothing to spend or heal from (the button is
					// real-disabled for it — see refresh() below).
					if (isCreature) return;
					// Defensive (CB-8): the button is real-disabled at zero remaining,
					// and (SC-133 I3) at zero true gain too — see refresh() below; this
					// early-return is a backstop in case onClick fires anyway.
					if (recoveriesTracked && currentRecoveries + this.pendingRecoveriesChange <= 0) return;
					// RR §8 "Recovery value: 1/3 of Stamina max" — StaminaBar.recoveryValue,
					// the model's own derived floor(max/3) math (FOLLOWUPS #27-fix-round
					// finding 3 — also used by both elements' Catch Breath).
					// SC-133 RC-4 / I2 (fix-round-1): heal from the REBASED (clamped)
					// position (recoverySpendResult below), never onto the raw pending
					// sum — see its doc for why a plain += would still lie once the raw
					// sum sits outside [floor, max]. A zero-gain result (only possible at
					// the max-side cap under a sane recoveryValue > 0) neither heals nor
					// spends a Recovery. fix-round-2 I2-nit: `!(gain > 0)`, NOT `gain <=
					// 0` — the old (pre-consolidation) code's `!isNaN(adjustment) &&
					// adjustment > 0` guard got dropped in the RC-4 rewrite, and `<= 0`
					// lets a NaN gain (e.g. a malformed `max_stamina`) THROUGH — NaN <= 0
					// is false. `!(gain > 0)` catches NaN the same way `isNaN` did.
					const { gain } = this.recoverySpendResult(currentStamina, negativeStaminaLimit, maxStamina);
					if (!(gain > 0)) return;
					// SC-432: the first free heal of a session asks first. Nothing is staged until the
					// user confirms; Cancel / Escape leave the pending state exactly as it was.
					if (isFreeHeal && !this.freeHealConfirmed) {
						const recoveryValue = this.opts.recoveryValueUnknown ? null : this.recoveryValueNow();
						// SC-465: remember how the press arrived (keyboard -> ring) before the dialog takes focus.
						const healEl = spendRecoveryBtn?.buttonEl;
						const ring = healEl ? showsFocusRing(healEl) : false;
						// SC-595: inherits this modal's anchor, so the confirmation keeps a hover preview alive too.
						openManagedModal(this.lifecycle, () =>
							new FreeHealConfirmModal(
								this.app,
								recoveryValue,
								() => {
									this.freeHealConfirmed = true;
									stageRecovery();
								},
								// SC-465: a Confirm that fills Stamina has disabled the button by now — hand focus to
								// the next enabled stop in this modal instead of re-focusing a disabled control
								// (which drops it to <body>). Cancel / Escape / a non-filling heal: back to the button.
								() => {
									if (!healEl) return;
									if (healEl.disabled) focusNeighbourStop(this.modalEl ?? this.containerEl, healEl, ring);
									else healEl.focus();
								},
							),
							this.anchor,
						);
						return;
					}
					stageRecovery();
				},
			},
			this.lifecycle,
		);
		/** Stage one Recovery's worth of healing (and, with a pool, spend one Recovery). Recomputed
		 *  from the live pending state so the confirmed press lands exactly where an unconfirmed
		 *  one would have. */
		const stageRecovery = (): void => {
			const { gain, newStamina } = this.recoverySpendResult(currentStamina, negativeStaminaLimit, maxStamina);
			if (!(gain > 0)) return;
			this.pendingStaminaChange = newStamina - currentStamina;
			if (recoveriesTracked) this.pendingRecoveriesChange -= 1;
			refresh();
		};
		spendRecoveryBtn?.buttonEl.classList.add('dse-sedit__btn');
		buildStatblockLink(this, this.opts.statblock, 'sedit.statblock');

		// -- Footer: Reset + the dynamic apply button (accent) ----------------------
		const [, actionBtn] = this.footer([
			{
				icon: 'undo',
				label: 'Reset',
				text: 'Reset',
				control: 'sedit.reset',
				onClick: () => {
					this.pendingStaminaChange = 0;
					this.pendingTempStaminaChange = 0;
					this.pendingRecoveriesChange = 0;
					// SC-427: as the minion pool modal's Reset resets its inputs — the Apply
					// box returns to its opening '0'. refresh() re-renders both steppers
					// from the pending values, which also drops any half-typed draft.
					applyInput.value = '0';
					refresh();
				},
			},
			{
				label: 'No Stamina Change',
				text: 'No Stamina Change',
				control: 'sedit.apply',
				variant: 'accent',
				disabled: true,
				onClick: () => {
					// SC-430: a still-typed draft lands first, through the same path blur uses
					// (a no-op when the field's blur already committed it — the usual pointer
					// path; this is the backstop for a click with no preceding blur).
					// clampStamina below still owns the persisted value.
					staminaStepper.commitDraft();
					tempStepper.commitDraft();
					// Legacy Apply verbatim — clampStamina is the byte-compat gate.
					// SC-427: with no pending Stamina change Apply leaves `current_stamina` exactly
					// as stored — a Temp / Recoveries-only Apply on a hand-edited out-of-range
					// value (25/20, creature -3) must not silently rewrite it to the clamp, which
					// the label never announced. clampStamina still owns every real change.
					const newCurrentStamina =
						this.pendingStaminaChange === 0
							? currentStamina
							: this.clampStamina(currentStamina + this.pendingStaminaChange, negativeStaminaLimit, maxStamina);
					this.staminaBar.current_stamina = newCurrentStamina;
					this.staminaBar.temp_stamina = currentTempStamina + this.pendingTempStaminaChange;
					// FOLLOWUPS #27b: floored at 0 defensively (the disable gate already
					// prevents overspend via the UI) — never persist a negative pool.
					if (recoveriesTracked) {
						this.staminaBar.recoveries = Math.max(0, currentRecoveries + this.pendingRecoveriesChange);
					}
					this.updateCallback();
					this.close();
				},
			},
		]);
		// Reset left / apply right (the legacy space-between footer).
		actionBtn.buttonEl.parentElement?.classList.add('dse-sedit__footer');

		/** One targeted refresh after every edit: steppers, bar, apply button, and (D7
		 *  #27b) Spend Recovery's own disabled state — in place. */
		const refresh = (): void => {
			// SC-430: the steppers below are re-rendered from the pending values, which discards
			// any typed draft — so the draft previews are stale by definition.
			this.draftStaminaChange = null;
			this.draftTempStaminaChange = null;
			staminaStepper.setValue(currentStamina + this.pendingStaminaChange);
			tempStepper.setValue(currentTempStamina + this.pendingTempStaminaChange);
			updateBar();
			this.updateActionButton(actionBtn);
			// SC-133 I3 (fix-round-1) + fix-round-2 (untracked-recoveries residual): CB-8
			// — never a silent no-op. Computed and applied REGARDLESS of whether
			// Recoveries are tracked at all: a legacy bar (no `recoveries` fields) still
			// has nothing to gain from a press once at max, and gating this on
			// `recoveriesTracked` (as fix-round-1 did) left that case a silent no-op in
			// onClick with the button rendered enabled — the exact CB-8 violation this
			// whole mechanism exists to close, just for the untracked branch. `!(gain >
			// 0)`, not `gain <= 0` (matches onClick's guard — see its comment for why:
			// NaN-safety).
			const noGain = !(this.recoverySpendResult(currentStamina, negativeStaminaLimit, maxStamina).gain > 0);
			// SC-428: why a zero-gain press is zero — "recovery value is 0" vs "already at max".
			const recoveryValue = this.opts.recoveryValueUnknown ? null : this.recoveryValueNow();
			// SC-465: a heal that disables the button while IT holds focus (keyboard Enter/Space, or a click)
			// would drop focus to <body>; remember it, and move focus on once the state is applied below.
			const healEl = spendRecoveryBtn?.buttonEl;
			const healHadFocus = !!healEl && healEl.ownerDocument.activeElement === healEl;
			const healRing = healHadFocus && showsFocusRing(healEl);
			if (!spendRecoveryBtn) {
				// The caller suppressed the control (SC-132 H1) — nothing to disable.
			} else if (isCreature) {
				// SC-432: disabled whatever the Stamina or any pool — the creature reason is the
				// only one that can apply, so neither "none left" nor "at maximum" overrides it.
				spendRecoveryBtn.setDisabled(true);
				spendRecoveryBtn.setLabel(spendRecoveryReasonLabel(REASON_CREATURE_NO_RECOVERIES));
			} else if (recoveriesTracked) {
				const remaining = currentRecoveries + this.pendingRecoveriesChange;
				const noneLeft = remaining <= 0;
				spendRecoveryBtn.setDisabled(noneLeft || noGain);
				// House rule: never a silent disable — a visible reason tooltip
				// accompanies the real `disabled` (CB-8), cleared once available again
				// (e.g. after Reset). The tooltip IS the `aria-label` (§2.5), so the reason
				// is carried IN the label ("Spend Recovery: <reason>", SC-324 — it must not
				// replace the action name) and "clearing" it means RE-ASSERTING the plain
				// label via setLabel (FOLLOWUPS #27-fix-round finding 1).
				spendRecoveryBtn.setLabel(
					noneLeft
						? spendRecoveryReasonLabel(REASON_NO_RECOVERIES)
						: noGain
							? spendRecoveryReasonLabel(zeroHealReason(recoveryValue))
							: SPEND_RECOVERY_LABEL,
				);
			} else {
				// Same house rule, untracked branch (here always the SC-432 free heal, a creature
				// having returned above): no Recoveries counter to run out of, but "no gain" is
				// still a real, visible disabled reason.
				spendRecoveryBtn.setDisabled(noGain);
				spendRecoveryBtn.setLabel(noGain ? freeHealReasonLabel(zeroHealReason(recoveryValue)) : buttonTip);
			}
			if (healHadFocus && healEl.disabled) focusNeighbourStop(this.modalEl ?? this.containerEl, healEl, healRing);
		};
		refresh();
	}

	private clampStamina(stamina: number, negativeStaminaLimit: number, maxPossibleStamina: number): number {
		stamina = Math.min(stamina, maxPossibleStamina); // Cannot exceed max STAMINA
		stamina = Math.max(stamina, negativeStaminaLimit); // Cannot go below negative STAMINA limit
		return stamina;
	}

	/** SC-133 RC-4 / I2 (fix-round-1): what a single Spend Recovery press would
	 *  ACTUALLY deliver right now, computed from the CLAMPED (Apply-would-persist)
	 *  position rather than the raw pending sum.
	 *
	 *  A raw sum could once sit past either clamp before this press — via the
	 *  STAMINA STEPPER's own typed or ± overshoot, when it was unbounded. Since SC-427
	 *  the stepper is bounded to [floor, max], so that route is closed; the rebasing
	 *  below stays as the cheap guard (and as the one place a hand-edited out-of-range
	 *  STORED value, e.g. 25/20, is snapped in). Adding recoveryValue to
	 *  that RAW sum and re-clamping (what the first
	 *  RC-4 pass did, headroom-to-max only) can report a gain that doesn't match
	 *  what Apply will actually persist — either silently zero when the two clamped
	 *  values happen to coincide, or, worse, a PARTIAL number that still doesn't
	 *  match Apply's own single clamp (verified by hand-tracing a straddling case:
	 *  raw 4 below the floor, +6 recovery -> raw only 2 back inside range -> this
	 *  method would report "+2", but pendingStaminaChange += 2 leaves the raw sum
	 *  STILL below the floor, so Apply persists the SAME floor value as before —
	 *  the preview would have lied again, the exact class of bug RC-4 exists to
	 *  close).
	 *
	 *  The fix computes and returns the REBASED absolute position: clamp the
	 *  CURRENT position first (`before`), heal from THAT, clamp again (`after`).
	 *  The caller assigns `pendingStaminaChange = after - currentStamina` (never
	 *  `+= gain`), so a pending sum that was sitting outside [floor, max] before
	 *  this press is snapped into range by it — the only way the preview and
	 *  Apply can agree on every press, not just ones that started in range. Under
	 *  this model a Recovery healing from ANY floor position always helps, as long
	 *  as recoveryValue > 0 — gain is only ever 0 at the max-side cap (or, degenerate
	 *  but real: recoveryValue itself is 0 whenever max_stamina ≤ 2, floor(max/3),
	 *  which permanently reports no gain regardless of position; SC-428: refresh()
	 *  words that case "Recovery value is 0" via zeroHealReason, not the max-side
	 *  text). So the
	 *  net effect is that Spend Recovery never reports a silently-zero OR dishonest
	 *  partial spend. */
	private recoverySpendResult(
		currentStamina: number,
		negativeStaminaLimit: number,
		maxStamina: number,
	): { gain: number; newStamina: number } {
		const before = this.clampStamina(currentStamina + this.pendingStaminaChange, negativeStaminaLimit, maxStamina);
		const recoveryValue = this.recoveryValueNow();
		const after = this.clampStamina(before + recoveryValue, negativeStaminaLimit, maxStamina);
		return { gain: after - before, newStamina: after };
	}

	/** SC-132 H1: the caller's derived value wins when it supplied one (the hero sheet's,
	 *  which kits can move); otherwise RR §8's floor(max/3) off the model. */
	private recoveryValueNow(): number {
		return this.opts.recoveryValue ?? this.staminaBar.recoveryValue;
	}

	private amountToMaxStamina(currentStamina: number, maxStamina: number) {
		// SC-427: floored at 0 — a stored value past max (25/20) must not turn Healing into damage.
		return Math.max(0, maxStamina - currentStamina - this.pendingStaminaChange);
	}

	private amountToDeath(currentStamina: number, negativeStaminaLimit: number) {
		// SC-427: floored at 0 — a stored value below the floor (creature -3) must not turn Damage into a heal.
		return Math.max(0, (negativeStaminaLimit * -1) + currentStamina + this.pendingStaminaChange);
	}

	/**
	 * SC-427 (R1-M1, R3-F5): the Stamina change Apply will actually WRITE for a raw staged change —
	 * `clampStamina(current + raw) - current`, or 0 for a zero raw change (Apply then leaves
	 * `current_stamina` as stored). The ONE copy of this math: the Apply label, its disabled state
	 * and the preview bar/gauge all read it, so they cannot disagree with each other or with Apply.
	 */
	private appliedStaminaChange(raw: number): number {
		const { current, floor, max } = this.staminaFrame;
		return raw === 0 ? 0 : this.clampStamina(current + raw, floor, max) - current;
	}

	/** Legacy wording verbatim; the disabled state is the REAL property (CB-8). */
	private updateActionButton(actionBtn: IconButtonHandle): void {
		// SC-430: a dirty, parseable typed draft counts as if it had already committed.
		// SC-427 (R1-M1): the label states what Apply WRITES, not the raw staged sum. On a hand-edited
		// out-of-range stored value (25/20) a partial Damage / Healing leaves current + pending
		// outside [floor, max] (25 - 3 = 22), which Apply clamps (to 20, a loss of 5). In range this is
		// the identity; a zero raw change stays zero (Apply then leaves current_stamina as stored).
		const rawStaminaChange = this.draftStaminaChange ?? this.pendingStaminaChange;
		const staminaChange = this.appliedStaminaChange(rawStaminaChange);
		const tempStaminaChange = this.draftTempStaminaChange ?? this.pendingTempStaminaChange;
		let actionText = '';

		if (staminaChange < 0) {
			actionText += `Lose ${Math.abs(staminaChange)} Stamina`;
		} else if (staminaChange > 0) {
			actionText += `Gain ${staminaChange} Stamina`;
		}

		if (tempStaminaChange !== 0) {
			if (actionText !== '') {
				actionText += ' and ';
			}
			if (tempStaminaChange > 0) {
				actionText += `Gain ${tempStaminaChange} Temp Stamina`;
			} else {
				actionText += `Lose ${Math.abs(tempStaminaChange)} Temp Stamina`;
			}
		}

		if (actionText === '') {
			actionText = 'No Stamina Change';
		}

		setButtonText(actionBtn, actionText);
		actionBtn.setDisabled(staminaChange === 0 && tempStaminaChange === 0);
	}
}
