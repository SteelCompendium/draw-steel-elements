// SC-379 — the "Make an Argument" tab. The appeal / mention controls are CHIPS (the kit's
// .dse-optchip pressed grammar: a ◆ / ◇ motivation, an orange warning-triangle pitfall, a
// check once pressed, a struck-through "spent" state) living INSIDE this tab, per Scott's
// "buttons in the tab". They write exactly what the old checkboxes wrote
// (currentArgument.motivationsUsed / pitfallsUsed, with the existing reuse logic), so the
// YAML is unchanged. The three modifiers stay native <input type=checkbox> (the themed Steel
// box) and say WHY when greyed out. ONE kit powerRollPanel(selectable) shows the tiers: a TRUE
// radiogroup (<button role="radio" aria-checked>, exactly one tier, arrow-key roving). The
// Complete button is a kit iconButton with the REAL `disabled` property, armed (and accented)
// only while a tier is chosen.
//
// EVERYTHING IS RECOMPUTED IN PLACE. sync() re-derives the whole tab from the model: chip
// pressed/spent state, the modifiers' checked/disabled/why, the tier rows (the roll lives in
// `.dse-nt__roll-slot` under its OWN child Component and is rebuilt, keeping the chosen tier
// id and recomputing its result from the new table) and the Complete footer. It runs after
// every chip or modifier change, after a Spent toggle on the cards, and after Complete
// Argument — so the tab never goes stale, and nothing relies on the host rebuilding the view
// after our own write (SC-340's view adoption keeps the view across it). Chips and checkboxes
// are updated, never recreated, so keyboard focus stays where the user left it.
//
// An ENDED negotiation (NegotiationData.ending() !== null — the band in view.ts) has no
// argument left to make: the panel renders STATIC (no radios leading nowhere), Complete is
// disabled with an explanatory hint, and moving the standing off the ending re-arms it.
// Complete's results are advanced through NegotiationData.advanceStanding (Number() first, kept
// on the 0..5 scale), so a quoted YAML number or a crit at Interest 4.5 never writes garbage.
//
// Read-only hosts (F1 §4.4): chips and checkboxes are REAL-disabled with no listeners, the
// panel renders STATIC and the Complete footer is omitted entirely — no dead-end affordances.
import { Component, setIcon } from 'obsidian';
import { iconButton, powerRollPanel, setPressedState, stampControl, tooltip } from '@/framework/kit';
import type { IconButtonHandle, PowerRollPanelHandle, PowerRollTier, RenderMdCallback } from '@/framework/kit';
import { NegotiationData, addUsed, groupByName, isUsed, labelOf, removeUsed, sharedNameNotice, unknownKeysOf } from '@model/NegotiationData';
import type { CurrentArgument, Motivation, NameGroup, Pitfall } from '@model/NegotiationData';
import { ArgumentPowerRoll, ArgumentResult } from '@model/ArgumentPowerRolls';

/** The footer hint shown while the negotiation is over (SC-379 §3). */
const OVER_HINT = 'The negotiation is over — use ⋮ → Reset negotiation to start again.';
const PICK_HINT = 'Choose the test result to complete the argument';
const ARMED_HINT = 'Applies the chosen tier to Interest and Patience';

// The Heroes book (Appeal to Motivation): "can make a medium test" — the old tooltip said Easy.
const MOTIVATION_TIP =
	'If the Heroes appeal to a Motivation (w/o a Pitfall): Difficulty of the Argument Test is Medium.';
const PITFALL_TIP = 'If the Heroes mention a Pitfall: Argument fails and the NPC may warn Heroes.';

/** GH #21: whether the note holds anything of the argument in progress (a chosen entry, a ticked modifier or a Director's own key). */
function argumentHeld(a: CurrentArgument): boolean {
	return a.motivationsUsed.length > 0 || a.pitfallsUsed.length > 0 || a.lieUsed || a.sameArgumentUsed || a.reusedMotivation || unknownKeysOf(a).length > 0;
}

/** One modifier line: the label wrapping the native checkbox, its text and (disabled) its why. */
interface ModLine {
	line: HTMLElement;
	checkbox: HTMLInputElement;
	whyEl?: HTMLElement;
}

export class ArgumentView {
	/** The chosen tier id (null = none) and the results of the roll currently mounted. */
	private selectedId: PowerRollTier | null = null;
	private byTier?: Record<PowerRollTier, ArgumentResult>;
	private completeButton?: IconButtonHandle;
	private hintEl?: HTMLElement;
	/** The roll slot + the child Component its panel's listeners are bound to. */
	private rollSlot?: HTMLElement;
	private rollOwner?: Component;
	private ended = false;
	// SC-640: one chip per DISTINCT name (the chosen list stores names, so entries sharing one cannot be chosen apart), kept with its group in the
	// order drawn. Never a Map keyed by name: the second same-named entry used to overwrite the first, and only that one was repainted.
	private readonly motivationChips: Array<{ group: NameGroup<Motivation>; chip: HTMLButtonElement }> = [];
	private readonly pitfallChips: Array<{ group: NameGroup<Pitfall>; chip: HTMLButtonElement }> = [];
	private reuseLine?: ModLine;
	private lieLine?: ModLine;
	private sameLine?: ModLine;

	constructor(
		private readonly data: NegotiationData,
		private readonly persist: () => void,
		private readonly refreshStanding: () => void,
		/** Repaints the Motivations/Pitfalls cards (Complete Argument spends motivations). */
		private readonly refreshCards: () => void,
		private readonly owner: Component,
		private readonly renderMd: RenderMdCallback,
		private readonly canPersist: boolean,
		/** SC-642: runs a write that disarms the control that was pressed, keeping keyboard focus on the card (the view's `keepFocus`). */
		private readonly keepFocus: (write: () => void) => void,
	) {}

	public build(parent: HTMLElement): void {
		const body = parent.createDiv({ cls: 'dse-nt__argument' });

		this.buildAppeals(body);
		this.buildMods(body);
		this.rollSlot = body.createDiv({ cls: 'dse-nt__roll-slot' });
		this.ended = this.data.ending() !== null;
		// The Complete footer is a write action — omitted on read-only hosts (F1 §4.4).
		if (this.canPersist) this.buildFooter(body);
		this.sync();
	}

	/** SC-656: the chosen tier, or null. */
	public chosenTier(): PowerRollTier | null {
		return this.selectedId;
	}

	/** SC-656: choose a tier on a fresh card (the one a redraw carried over). A no-op where nothing is selectable (read-only host, ended negotiation). */
	public chooseTier(tier: PowerRollTier): void {
		if (!this.canPersist || this.ended) return;
		this.selectedId = tier;
		this.mountRoll();
		this.syncFooter();
	}

	/** GH #21 (⋮ → Reset argument): drop the argument in progress without resolving it. The chosen chips, modifiers and
	 *  tier clear; Interest, Patience and the motivations already appealed to stay. Like Complete Argument it ends through
	 *  `CurrentArgument.resetData`, which also removes a Director's own keys inside `currentArgument` (SC-637). Writes only
	 *  when the note held something of the argument: a chosen tier alone is session-only, so clearing just that writes nothing.
	 *  Offered on an ended negotiation too, where the chips still toggle. */
	public resetArgument(): void {
		// SC-642, defensive, as Complete Argument: sync() remounts the tier rows and may disable a modifier. Chosen from the
		// menu, focus is normally on the options button (kept) or outside the card (nothing moves).
		this.keepFocus(() => {
			const held = argumentHeld(this.data.currentArgument);
			this.selectedId = null;
			this.data.currentArgument.resetData();
			this.refreshCards();
			this.sync();
			if (held) this.persist();
		});
	}

	/** The negotiation ended / was re-opened (view.ts refreshStanding). Re-seats the roll
	 *  (static while ended) and the Complete footer; a no-op while the state is unchanged. */
	public setEnded(ended: boolean): void {
		if (ended === this.ended) return;
		this.ended = ended;
		this.selectedId = null; // a pick belongs to a live roll; the rebuild clears it
		this.mountRoll();
		this.syncFooter();
	}

	/** Re-derives the whole tab from the model, in place (see the header). Also the hook the
	 *  cards call after a Spent toggle, which changes the chips' spent state and the reuse flag. */
	public sync(): void {
		for (const { group, chip } of this.motivationChips) this.paintMotivationChip(chip, group.name, this.data.isMotivationSpent(group.name));
		for (const { group, chip } of this.pitfallChips) this.paintPitfallChip(chip, group.name);
		this.syncMods();
		this.mountRoll();
		this.syncFooter();
	}

	// -- chips ---------------------------------------------------------------------------

	private buildAppeals(parent: HTMLElement): void {
		if (this.data.motivations.length === 0 && this.data.pitfalls.length === 0) return;
		const appeals = parent.createDiv({ cls: 'dse-nt__appeals' });

		if (this.data.motivations.length > 0) {
			const group = appeals.createDiv({ cls: 'dse-nt__appeals-group' });
			const head = group.createDiv({ cls: 'dse-nt__appeals-head' });
			const glyph = head.createSpan({ cls: 'dse-nt__glyph--mot', text: '◆' });
			glyph.setAttribute('aria-hidden', 'true');
			head.createSpan({ cls: 'dse-nt__label', text: 'Appeals to Motivation' });
			tooltip(head, MOTIVATION_TIP);
			const row = group.createDiv({ cls: 'dse-nt__chiprow' });
			const groups = groupByName(this.data.motivations);
			for (const g of groups) {
				const chip = this.makeChip(row, 'motivation', () => this.onMotivationToggled(g.name));
				this.motivationChips.push({ group: g, chip });
			}
			this.sharedNameNotices(group, groups, 'Motivation');
		}

		if (this.data.pitfalls.length > 0) {
			const group = appeals.createDiv({ cls: 'dse-nt__appeals-group' });
			const head = group.createDiv({ cls: 'dse-nt__appeals-head' });
			const icon = head.createSpan({ cls: 'dse-nt__icon dse-nt__glyph--pit' });
			icon.setAttribute('aria-hidden', 'true');
			setIcon(icon, 'triangle-alert');
			head.createSpan({ cls: 'dse-nt__label', text: 'Mentions Pitfall' });
			tooltip(head, PITFALL_TIP);
			const row = group.createDiv({ cls: 'dse-nt__chiprow' });
			const groups = groupByName(this.data.pitfalls);
			for (const g of groups) {
				const chip = this.makeChip(row, 'pitfall', () => this.onPitfallToggled(g.name));
				this.pitfallChips.push({ group: g, chip });
			}
			this.sharedNameNotices(group, groups, 'Pitfall');
		}
	}

	/** SC-640: under a chip row, one plain line per name that several entries share (visible on read-only hosts too: it is not a control). */
	private sharedNameNotices(group: HTMLElement, groups: ReadonlyArray<NameGroup<{ name: string }>>, kind: 'Motivation' | 'Pitfall'): void {
		for (const shared of groups) {
			const text = sharedNameNotice(shared, kind, 'this chip');
			if (text) group.createDiv({ cls: 'dse-nt__why', text }).setAttribute('data-note', 'shared-name');
		}
	}

	/** A bare chip button: REAL-disabled with no listener on read-only hosts (F1 §4.4). */
	private makeChip(parent: HTMLElement, kind: 'motivation' | 'pitfall', onClick: () => void): HTMLButtonElement {
		const chip = parent.createEl('button', { cls: 'dse-optchip dse-nt__chip' });
		chip.setAttribute('type', 'button');
		chip.setAttribute('data-kind', kind);
		stampControl(chip, `negotiation.appeal.${kind}`);
		if (!this.canPersist) chip.disabled = true;
		else this.owner.registerDomEvent(chip, 'click', onClick);
		return chip;
	}

	/** Re-draws a chip's contents in place (the button itself, so focus survives). */
	private paintMotivationChip(chip: HTMLButtonElement, name: string, spent: boolean): void {
		const pressed = isUsed(this.data.currentArgument.motivationsUsed, name);
		const label = labelOf(name, 'Motivation'); // SC-640: a nameless one is drawn "Unnamed Motivation" (display only; the entry stays nameless in the note)
		chip.empty();
		setPressedState(chip, pressed);
		chip.toggleClass('is-spent', spent);
		const glyph = chip.createSpan({ cls: 'dse-nt__chip-glyph', text: spent ? '◇' : '◆' });
		glyph.setAttribute('aria-hidden', 'true');
		if (pressed) this.checkIcon(chip);
		chip.createSpan({ cls: 'dse-nt__chip-text', text: label });
		if (spent) chip.createSpan({ cls: 'dse-nt__chip-note', text: 'spent' });
		tooltip(
			chip,
			spent
				? `Appeal to ${label} — this Motivation was used in a previous Argument.`
				: `Appeal to ${label}`,
		);
	}

	private paintPitfallChip(chip: HTMLButtonElement, name: string): void {
		const pressed = isUsed(this.data.currentArgument.pitfallsUsed, name);
		const label = labelOf(name, 'Pitfall');
		chip.empty();
		setPressedState(chip, pressed);
		const icon = chip.createSpan({ cls: 'dse-nt__icon dse-nt__chip-icon' });
		icon.setAttribute('aria-hidden', 'true');
		setIcon(icon, 'triangle-alert');
		if (pressed) this.checkIcon(chip);
		chip.createSpan({ cls: 'dse-nt__chip-text', text: label });
		tooltip(chip, `Mention ${label}`);
	}

	private checkIcon(parent: HTMLElement): void {
		const check = parent.createSpan({ cls: 'dse-nt__icon dse-nt__chip-check' });
		check.setAttribute('aria-hidden', 'true');
		setIcon(check, 'check');
	}

	private onMotivationToggled(name: string): void {
		const usedList = this.data.currentArgument.motivationsUsed;
		if (!isUsed(usedList, name)) {
			addUsed(usedList, name);
			if (this.data.isMotivationSpent(name)) this.data.currentArgument.reusedMotivation = true;
		} else {
			removeUsed(usedList, name);
			// Only recompute on REMOVAL: when adding a previously-appealed motivation
			// the user may deselect the "reused" checkbox and that choice must stick —
			// we may only force reusedMotivation true (known reuse) or false (no
			// appealed-to motivation remains in the argument). Legacy behavior.
			this.data.currentArgument.reusedMotivation = this.data.argumentReusesMotivation();
		}
		this.sync();
		this.persist();
	}

	private onPitfallToggled(name: string): void {
		const usedList = this.data.currentArgument.pitfallsUsed;
		if (isUsed(usedList, name)) removeUsed(usedList, name);
		else addUsed(usedList, name);
		this.sync();
		this.persist();
	}

	// -- modifiers -------------------------------------------------------------------------

	private buildMods(parent: HTMLElement): void {
		const mods = parent.createDiv({ cls: 'dse-nt__mods' });
		mods.createDiv({ cls: 'dse-nt__label', text: 'Modifiers' });
		const arg = this.data.currentArgument;

		this.reuseLine = this.modLine(
			mods,
			'Reuses a Motivation that has already been appealed to',
			'If the Heroes try to appeal to a Motivation multiple times: Interest remains and Patience decreases by 1.',
			(cb) => (arg.reusedMotivation = cb.checked),
			'negotiation.mod.reuse',
		);
		this.lieLine = this.modLine(
			mods,
			'NPC caught a lie and is offended',
			'If the NPC catches a lie: Arguments that fail to increase Interest will lose an additional Interest.',
			(cb) => (arg.lieUsed = cb.checked),
			'negotiation.mod.lie',
		);
		this.sameLine = this.modLine(
			mods,
			'Argument has already been made (w/o Motivation)',
			'If the Heroes try to use the same Argument (w/o Motivation): Test automatically gets tier-1 result.',
			(cb) => (arg.sameArgumentUsed = cb.checked),
			'negotiation.mod.same',
		);
	}

	/** A modifier line: <label> wrapping a native checkbox + its text (a real control). */
	private modLine(
		parent: HTMLElement,
		text: string,
		tip: string,
		apply: (cb: HTMLInputElement) => void,
		control: string,
	): ModLine {
		const line = parent.createEl('label', { cls: 'dse-nt__check' });
		stampControl(line, `${control}.label`);
		const checkbox = line.createEl('input', { type: 'checkbox' });
		stampControl(checkbox, control);
		line.createSpan({ text });
		tooltip(line, tip);
		if (!this.canPersist) checkbox.disabled = true;
		// Read-only: no listener at all — there is no write path to reach (§4.4).
		else {
			this.owner.registerDomEvent(checkbox, 'change', () => {
				apply(checkbox);
				this.sync();
				this.persist();
			});
		}
		return { line, checkbox };
	}

	/** Re-evaluates the three modifiers from the model: reuse is enabled only when a SPENT
	 *  motivation is appealed to; same-argument is disabled while any motivation is appealed. */
	private syncMods(): void {
		const arg = this.data.currentArgument;
		const reusable = this.data.argumentReusesMotivation();
		if (this.reuseLine) {
			this.paintMod(this.reuseLine, {
				checked: this.data.argumentReuseChecked(),
				disabled: !reusable,
				why: 'only when a spent Motivation is appealed to',
			});
		}
		if (this.lieLine) this.paintMod(this.lieLine, { checked: arg.lieUsed, disabled: false });
		if (this.sameLine) {
			// SC-649: while a Motivation is chosen the roll ignores Same Argument, so the greyed-out box is drawn unchecked (display only: the stored
			// flag is untouched, and un-pressing the Motivation draws it checked again).
			const motivated = this.data.argumentUsesMotivation();
			this.paintMod(this.sameLine, {
				checked: arg.sameArgumentUsed && !motivated,
				disabled: motivated,
				why: 'not while a Motivation is appealed to',
			});
		}
	}

	private paintMod(m: ModLine, s: { checked: boolean; disabled: boolean; why?: string }): void {
		m.checkbox.checked = s.checked;
		m.checkbox.disabled = !this.canPersist || s.disabled;
		m.line.toggleClass('is-disabled', s.disabled);
		// The reason appears ONLY while the line is greyed out, on its own line under the text.
		if (s.disabled && s.why) {
			if (!m.whyEl) m.whyEl = m.line.createSpan({ cls: 'dse-nt__why' });
			m.whyEl.setText(s.why);
		} else if (m.whyEl) {
			m.whyEl.remove();
			m.whyEl = undefined;
		}
	}

	// -- the roll -------------------------------------------------------------------------

	/** (Re)mounts the tier panel into the roll slot under a fresh child Component, so the
	 *  previous panel's listeners are released with it. The chosen tier id is kept (and its
	 *  result recomputed from the new table) unless the roll is static. */
	private mountRoll(): void {
		const slot = this.rollSlot;
		if (!slot) return;
		if (this.rollOwner) this.owner.removeChild(this.rollOwner);
		slot.empty();
		this.rollOwner = this.owner.addChild(new Component());

		const arg = this.data.currentArgument;
		const roll = ArgumentPowerRoll.build(
			// SC-649: exactly what the card shows as chosen (pressed chips, the Reuse box as drawn), not the raw lists / flag.
			this.data.argumentUsesMotivation(),
			this.data.argumentUsesPitfall(),
			arg.lieUsed,
			this.data.argumentReuseChecked(),
			arg.sameArgumentUsed,
		);
		const byTier: Record<PowerRollTier, ArgumentResult> = {
			low: roll.t1,
			mid: roll.t2,
			high: roll.t3,
			crit: roll.crit,
		};
		this.byTier = byTier;

		// Read-only hosts get the STATIC grammar — no radios to nowhere (§4.4) — and so does
		// an ended negotiation: Complete cannot fire, so nothing is selectable.
		const selectable = this.canPersist && !this.ended;
		if (!selectable) this.selectedId = null;

		const panel: PowerRollPanelHandle = powerRollPanel(
			slot,
			{
				chars: 'Reason, Intuition, or Presence',
				rows: [
					{ tier: 'low', md: roll.t1.toString() },
					{ tier: 'mid', md: roll.t2.toString() },
					{ tier: 'high', md: roll.t3.toString() },
					{ tier: 'crit', md: roll.crit.toString() },
				],
				selectable,
				selected: this.selectedId ?? undefined,
				onSelect: (tier) => {
					this.selectedId = tier;
					this.markChosen(panel);
					this.syncFooter();
				},
				renderMd: this.renderMd,
				control: 'negotiation.tier',
				rowControl: 'negotiation.tier.row',
			},
			this.rollOwner,
		);
		if (selectable) this.markChosen(panel);
	}

	/** The chosen row's own mark: a check + the word "chosen" (the kit's aria-checked wash is
	 *  nearly invisible; the ring lives in CSS). Decorative — aria-checked is the state. */
	private markChosen(panel: PowerRollPanelHandle): void {
		this.rollSlot?.querySelectorAll('.dse-nt__chosen').forEach((el) => el.remove());
		const tier = panel.getSelected();
		const row = tier ? panel.rowEls[tier] : undefined;
		if (!row) return;
		const mark = row.createSpan({ cls: 'dse-nt__chosen' });
		mark.setAttribute('aria-hidden', 'true');
		const icon = mark.createSpan({ cls: 'dse-nt__icon' });
		setIcon(icon, 'check');
		mark.createSpan({ text: 'chosen' });
	}

	// -- the Complete footer ------------------------------------------------------------------

	private buildFooter(parent: HTMLElement): void {
		const footer = parent.createDiv({ cls: 'dse-nt__complete' });
		// The hint sits left of the button and says what to do next (or why it is off).
		this.hintEl = footer.createSpan({ cls: 'dse-nt__complete-hint' });
		this.completeButton = iconButton(
			footer,
			{
				icon: 'messages-square',
				// SC-324: label IS the hover tooltip (one aria-label) — the explanation lives here.
				label:
					'Complete Argument: Resolve the Argument using the current state of motivations, pitfalls, etc.\nRequires a Power Roll tier to be selected.',
				text: 'Complete Argument',
				disabled: true, // armed by tier selection (a radiogroup pick)
				control: 'negotiation.complete',
				onClick: () => this.completeArgument(),
			},
			this.owner,
		);
		this.syncFooter();
	}

	/** Complete is armed (and accented) only by a tier pick, and never once the negotiation is over. */
	private syncFooter(): void {
		const armed = this.canPersist && !this.ended && this.selectedId !== null;
		const button = this.completeButton;
		button?.setDisabled(!armed);
		button?.buttonEl.toggleClass('dse-btn--accent', armed);
		this.hintEl?.setText(this.ended ? OVER_HINT : armed ? ARMED_HINT : PICK_HINT);
	}

	/** Resolve the argument: mark used motivations appealed-to, apply the selected
	 *  tier's interest/patience deltas, reset the current argument, then re-derive the whole
	 *  tab and persist ONCE. */
	private completeArgument(): void {
		// SC-642: this write disables the button that was pressed, and Chromium drops focus from a disabled button; keepFocus hands it
		// to the first usable control of the tab (focusRules.ts). Only when focus was inside the card.
		this.keepFocus(() => this.resolveArgument());
	}

	private resolveArgument(): void {
		this.data.spendChosenMotivations(); // SC-640: every entry of a chosen name, not the first one found

		const result = this.selectedId && this.byTier ? this.byTier[this.selectedId] : null;
		if (result) {
			// SC-379: the 0..5 scale is a rule, not a display nicety — never write past it, and
			// do the sum on NUMBERS (a quoted "3" + 1 is 4, not "31"; see advanceStanding).
			this.data.current_interest = NegotiationData.advanceStanding(
				this.data.current_interest,
				result.interest,
			);
			this.data.current_patience = NegotiationData.advanceStanding(
				this.data.current_patience,
				result.patience,
			);
		}

		this.selectedId = null;
		this.data.currentArgument.resetData();

		// The tab (chips, modifiers, a fresh un-chosen roll, Complete disarmed), the cards (the
		// motivations just spent) and the standing region (and the ended band) all repaint in
		// place from the model; then the one write.
		this.refreshCards();
		this.sync();
		this.refreshStanding();
		this.persist();
	}
}
