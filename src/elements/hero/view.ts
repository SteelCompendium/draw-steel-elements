// D7 Task 9 (spec §3.2/§3.3, OD-5/6/8, recon delta 1/5/7) — HeroSheetView: the flagship
// sheet. Composes the extracted kit cores (Task 1: CharacteristicsGrid/StaminaBarPanel/
// conditionIcons), the standalone panels (Task 2/3/5: ConditionsPanel/ResourcePanel/
// SurgePanel), Task 8's view-level compendium resolution + derived stats, and the
// EXISTING `setCharacteristicProvider` roll bridge (recon delta 1: feature/view.ts:43 —
// the D7 spec's own `RollService.rollPower(req)` sketch is superseded by this, no new
// roll interface here). One model (`HeroModel`), one persist target — every region
// mutates `model.state` directly and calls `void this.persist()` (F1 §4.2's debounced
// write-behind). Exception (GH #381): when the card has moved to an identical block or is
// gone, an Undo or the Stamina window's Apply leaves the model alone and writes the block
// the edit belongs to (`offerUndo`, `openEditWindow`). The state-scoped splice (Task 7)
// keeps the authored `hero:` definition byte-stable across every play edit.
//
// Container/presentational split (spec §2.1): Resource/Surges/Conditions reuse their
// REAL `HeroPanel<S>` cores (Task 2/3/5) exactly as their own standalone containers do —
// this view is just another `PanelHost`. Characteristics/Stamina have no HeroPanel
// wrapper (Task 1 only extracted raw render functions, spec §2.3's own fallback: "the
// kit's neutral {current,temp,max}/{might,...} shape, not a StaminaBar/StaminaBar-model
// panel class") — this view builds those two regions directly, mirroring
// StaminaBarView's own Task 4 recoveries/winded/Catch-Breath code (not reusable as-is:
// that view is bound to the STANDALONE `ds-stamina` model, not `HeroState`).
//
// Abilities (OD-5): compact rows, eagerly resolved to `FeatureConfig` at mount (SCC refs
// via `cx.compendium`, inline objects via `FeatureConfig.readYaml`) so the compact row
// can show a real name/cost/type and the cost/type `tabs` filter can classify them —
// but the HEAVY per-row DOM (the full ability card) stays lazy: only mounted on first
// expand, via a real `FeatureElementView` (`this.addChild` + `setCharacteristicProvider`
// + `.mount`), matching spec §3.3's "row -> expand -> the migrated Feature/Ability view".
// Each expanded card gets its OWN namespaced SessionStore view (distinct roll-bar/
// history slots per ability row, since `featureRollHooks` keys off a single blockKey and
// a per-row `renderFeature` call always restarts its own rollable-effect ordinal at 0).
// Surges are spent only by explicit player choice via the SurgePanel's own stepper
// (spec §1.4) — rolling never auto-decrements `state.surges`.
//
// Definition editor (recon delta 5): "Edit definition" reuses D9's `openFormEditor`
// directly (`cx.validation`, threaded through by this task — see framework/context.ts)
// with `def.authoring.fields.state.hidden` (definition.ts) so the form never surfaces a
// raw-YAML textarea for the play surface. The pipeline's OWN generic authoringControls
// pencil is suppressed for this element (`noAuthoringButton: true`, definition.ts) so
// there is exactly one, well-placed affordance (header, next to `[respite]`).
import { Component, stringifyYaml } from 'obsidian';
import { watchPrefs } from '@/framework/livePrefs';
import { ElementView } from '@/framework/view';
import type { RenderContext } from '@/framework/context';
import type { ElementDefinition } from '@/framework/registry';
import type { PanelHost } from '@/framework/kit';
import { StaminaBar, catchBreathBlockedReason, recoveryHealAmount } from '@model/StaminaBar';
import { StaminaEditModal } from '@views/StaminaEditModal';
import { charsAreSplit, iconButton, labelWithReason, renderCharacteristicsRow, renderRecoveriesStrip, renderStaminaBar, updateStaminaBar, tabs } from '@/framework/kit';
import type { CharacteristicsValues, IconButtonHandle, RecoveriesStripHandle, StaminaBarValues } from '@/framework/kit';
import { openFormEditor } from '@/authoring/FormModal';
import { firstControlOf, focusControl, formOpenerOf, type FormOpener } from '@/framework/chrome/focusHandoff';
import { FeatureConfig } from '@model/FeatureConfig';
import { FEATURE_TYPE_RE } from '@/services/typeAdapters';
import { actionTypeOf } from '@/elements/feature/renderFeature';
import type { ActionType } from '@/elements/feature/renderFeature';
import { FeatureElementView } from '@/elements/feature/view';
import { ResourcePanel } from '@/elements/resource/panel';
import type { ResourceSlice } from '@/elements/resource/panel';
import { SurgePanel } from '@/elements/surges/panel';
import type { SurgeSlice } from '@/elements/surges/panel';
import { ConditionsPanel } from '@/elements/conditions/panel';
import { resolveDuration } from '@/elements/conditionDuration';
import type { CharacteristicProvider } from '@/framework/roll/binding';
import type { CharacteristicName } from '@/framework/roll/types';
import type { SessionStore } from '@/framework/session';
import { resolveHeroDefinition } from './resolve';
import type { ResolvedHeroDefinition } from './resolve';
import { deriveHeroStats } from './deriveHeroStats';
import type { DerivedStats } from './deriveHeroStats';
import { HeroModel } from './model';
import type { Condition } from './model';

const READ_ONLY_TOOLTIP = 'Read-only in this context';
/** #181: why the Stamina bar is read-only with no usable max (Draw Steel's own capitalised terms, so a constant). */
const NO_MAX_REASON = "Max Stamina is not set, so Stamina cannot be changed here. Fix the hero's class, or add max_stamina to the block.";
const RESPITE_LABEL = 'Respite: Restore Stamina + Recoveries; clear Surges, temp Stamina, and end-of-encounter conditions';
/** #181: with no usable max Respite leaves Stamina alone, so its label does not promise it. */
const RESPITE_NO_MAX_LABEL =
	'Respite: Restore Recoveries; clear Surges, temp Stamina, and end-of-encounter conditions. Stamina stays as it is: max Stamina is not set';

/** SC-141 fix round (M3): display text for the compact row's action-type chip, keyed to
 *  `actionTypeOf`'s spine vocabulary (renderFeature.ts). `main` reads "Main action" so a
 *  hand-authored `ability_type: Main action` renders byte-identically to before. */
const ACTION_TYPE_LABELS: Record<ActionType, string> = {
	main: 'Main action',
	maneuver: 'Maneuver',
	triggered: 'Triggered action',
	move: 'Move action',
	none: 'No action',
	villain: 'Villain action',
	trait: 'Trait',
};

interface AbilityEntry {
	raw: string | Record<string, unknown>;
	config?: FeatureConfig;
	issue?: string;
}

type AbilityTab = 'all' | 'signature' | 'heroic' | 'triggered';

interface AbilityRowHandle {
	rowEl: HTMLElement;
}

/** GH #381: `LaterEdit.snapshot` of everything an Undo or the Stamina window can change. */
function snapshotStamina({ state }: HeroModel): () => void {
	const { current, temp } = state.stamina;
	const { recoveries } = state;
	return () => {
		Object.assign(state.stamina, { current, temp });
		if (recoveries === undefined) delete state.recoveries;
		else state.recoveries = recoveries;
	};
}

export class HeroSheetView extends ElementView<HeroModel> {
	private resolved: ResolvedHeroDefinition = { kits: [], issues: [] };
	private stats!: DerivedStats;
	private provider!: CharacteristicProvider;

	// -- stamina region --
	private staminaBarEl: HTMLElement | null = null;
	private recStrip: RecoveriesStripHandle | null = null;

	// -- panels (real HeroPanel<S> instances, §2.1) --
	private resourcePanel: ResourcePanel | null = null;
	private surgePanel: SurgePanel | null = null;
	private conditionsPanel: ConditionsPanel | null = null;
	private conditionsStatusEl: HTMLElement | null = null;

	// -- header --
	private respiteHandle: IconButtonHandle | null = null;
	/** SC-644: the header's button row and the "Edit definition" button in it (null while the setting is off), kept so a flip of
	 *  `authoringControls` adds or removes just that button on a sheet that is already open. */
	private actionsEl: HTMLElement | null = null;
	private editDefinitionBtn: { buttonEl: HTMLElement; owner: Component } | null = null;

	// -- abilities --
	private abilities: AbilityEntry[] = [];
	private abilityRows: AbilityRowHandle[] = [];

	constructor(
		cx: RenderContext,
		private readonly def: ElementDefinition<HeroModel>,
	) {
		super(cx);
		// SC-644: ds-hero opts out of the pipeline's pencil (noAuthoringButton) and draws its own "Edit definition" button, so the pipeline's
		// rebuild of the chrome does not reach it. Re-render of the whole sheet is expensive (see renderCharacteristicsRegion): only the button moves.
		watchPrefs(cx.prefs, this, ['authoringControls'], () => this.syncEditDefinition());
		watchPrefs(cx.prefs, this, ['staminaRecoveryPopover'], (_key, on) => this.recStrip?.setPopoverEditor(on)); // GH #241: as on the stamina bar
	}

	private get readOnly(): boolean {
		return !this.cx.host.canPersist;
	}

	protected async onMount(root: HTMLElement, model: HeroModel): Promise<void> {
		// Task 8's view-level resolution + derived stats (spec §3.5) — awaited here so
		// every region below renders off already-settled numbers/names; degrades per-ref
		// (resolved.issues), never throws (resolve.ts's own contract).
		this.resolved = await resolveHeroDefinition(model.defn, this.cx.compendium);
		this.stats = deriveHeroStats(model.defn, this.resolved);
		// Recon delta 1: the bridge feature/view.ts already defines — this sheet builds
		// the provider once from the AUTHORED characteristics (spec §3.1: characteristics
		// live in the definition, not derived) and hands it to every ability card.
		this.provider = { get: (ch: CharacteristicName) => model.defn.characteristics[ch] };
		// Abilities[] resolution is THIS task's job (spec §3.5) — eager for the compact
		// row's name/cost/type + the tabs filter; the heavy full-card DOM stays lazy
		// (renderAbilityRow's expand toggle).
		// SC-141: `allSettled`, not `all` — `resolveAbility` catches every failure mode of
		// its own, so a rejection here should be unreachable; belt-and-suspenders (mirroring
		// resolve.ts's identical defense for class/ancestry/kits) because `Promise.all`
		// would propagate ONE bad entry out of `onMount` and the pipeline would replace the
		// ENTIRE hero sheet with an error card. One bad ability must only ever cost its own
		// row.
		const settled = await Promise.allSettled((model.defn.abilities ?? []).map((raw) => this.resolveAbility(raw)));
		this.abilities = settled.map((outcome, i) => {
			if (outcome.status === 'fulfilled') return outcome.value;
			const raw = (model.defn.abilities ?? [])[i];
			const reason = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason);
			return { raw, issue: `Could not read this ability — ${reason}` };
		});

		// A dedicated child carries the `.dse-hero` class (the pipeline's own `root`
		// already carries `data-dse-element="hero"` — this mirrors every other element's
		// convention of scoping its CSS off a CHILD of the pipeline root, e.g.
		// ResourcePanel's `root.addClass('dse-res')` runs on the region div THIS view
		// creates and hands it, never on the pipeline root itself).
		const sheet = root.createDiv({ cls: 'dse-hero' });
		this.renderHeader(sheet, model);
		this.renderRefIssues(sheet);

		const grid = sheet.createDiv({ cls: 'dse-hero__grid' });
		this.renderCharacteristicsRegion(grid, model);
		this.renderStaminaRegion(grid, model);
		this.renderResourceRegion(grid, model);
		this.renderSurgeRegion(grid, model);
		this.renderConditionsRegion(grid, model);
		this.renderSkillsRegion(grid, model);
		this.renderAbilitiesRegion(sheet);
	}

	// ---------------------------------------------------------------- header

	private renderHeader(root: HTMLElement, model: HeroModel): void {
		const header = root.createDiv({ cls: 'dse-hero__header' });
		const titleWrap = header.createDiv({ cls: 'dse-hero__title' });
		titleWrap.createEl('h2', { cls: 'dse-hero__name', text: model.defn.name });

		// RR §13: echelon derives from level (1-3/4-6/7-9/10) — mirrors
		// deriveHeroStats.ts's private echelonForLevel (not exported; duplicated here as
		// the same 4-line citation rather than widening that file's exports for one call).
		const level = model.defn.level;
		const echelon = level >= 10 ? 4 : level >= 7 ? 3 : level >= 4 ? 2 : 1;
		const metaBits = [`Lvl ${level}`, `Echelon ${echelon}`];
		if (this.resolved.ancestry) metaBits.push(this.resolved.ancestry.name);
		titleWrap.createDiv({ cls: 'dse-hero__meta', text: metaBits.join(' · ') });

		const classBits: string[] = [];
		if (this.resolved.class) {
			classBits.push(model.defn.subclass ? `${this.resolved.class.name} (${model.defn.subclass})` : this.resolved.class.name);
		}
		if (this.resolved.kits.length > 0) {
			const noun = this.resolved.kits.length === 1 ? 'kit' : 'kits';
			classBits.push(`${this.resolved.kits.map((k) => k.name).join(', ')} ${noun}`);
		}
		if (classBits.length > 0) titleWrap.createDiv({ cls: 'dse-hero__class-line', text: classBits.join(' · ') });

		const actions = header.createDiv({ cls: 'dse-hero__actions' });
		this.respiteHandle = iconButton(
			actions,
			{
				icon: 'sparkles',
				// SC-324: label IS the hover tooltip (one aria-label) — leads with the name.
				label: this.readOnly
					? labelWithReason('Respite', READ_ONLY_TOOLTIP)
					: this.usableMax() === null
						? RESPITE_NO_MAX_LABEL
						: RESPITE_LABEL,
				text: 'Respite',
				variant: 'ghost',
				disabled: this.readOnly,
				onClick: () => this.respite(),
			},
			this,
		);

		// Recon delta 5: reuse D9's openFormEditor for the definition half. Only shown
		// when writable (mirrors the pipeline's OWN generic affordance, which this
		// element suppresses via noAuthoringButton — definition.ts) and when the
		// authoringControls pref is on; degrades to absent (never a dead-end click) when
		// cx.validation isn't threaded (bare test/harness contexts).
		this.actionsEl = actions;
		// The previous render's button went with its DOM; its owner goes now.
		if (this.editDefinitionBtn) this.removeChild(this.editDefinitionBtn.owner);
		this.editDefinitionBtn = null;
		this.syncEditDefinition();
	}

	/** SC-644: draws or removes the "Edit definition" button so it matches the gate (writable, validation threaded, `authoringControls` on). */
	private syncEditDefinition(): void {
		const actions = this.actionsEl;
		if (!actions) return;
		const want = !this.readOnly && !!this.cx.validation && this.isAuthoringControlsOn();
		if (want && !this.editDefinitionBtn) {
			// Its own owner, so removing the button detaches its listeners now rather than when the whole sheet unloads.
			const owner = this.addChild(new Component());
			const { buttonEl } = iconButton(
				actions,
				{
					icon: 'settings',
					label: 'Edit definition',
					variant: 'ghost',
					onClick: (evt) => this.editDefinition(formOpenerOf(evt)),
				},
				owner,
			);
			this.editDefinitionBtn = { buttonEl, owner };
		} else if (!want && this.editDefinitionBtn) {
			const { buttonEl, owner } = this.editDefinitionBtn;
			this.editDefinitionBtn = null;
			// Same hand-back as the pipeline's chrome rebuild (SC-644): a reader on the button keeps keyboard focus inside the sheet (removing
			// the focused button leaves nothing else holding it). Focus on anything else, and adding the button, never move focus.
			const doc = buttonEl.ownerDocument;
			const hadFocus = doc.activeElement === buttonEl;
			this.removeChild(owner);
			buttonEl.remove();
			const root = actions.closest<HTMLElement>('[data-dse-element]');
			if (hadFocus && root) focusControl(firstControlOf(root), false);
		}
	}

	/** Mirrors pipeline.ts's own defensive `isAuthoringControlsOn` (not exported): a
	 *  bare PreferenceStore that never `describe()`d the full catalog would throw on
	 *  `.get('authoringControls')` — treat "not registered" as "off". */
	private isAuthoringControlsOn(): boolean {
		if (!this.cx.prefs.descriptors().some((d) => d.key === 'authoringControls')) return false;
		return this.cx.prefs.get('authoringControls') === true;
	}

	private editDefinition(opener: FormOpener | null): void {
		const validation = this.cx.validation;
		if (this.readOnly || !validation) return;
		// The FULL current source (defn + state), not just the definition text: the
		// form's `working` object is seeded from this whole parse, and `state` — hidden
		// from the FORM FIELDS (definition.ts's authoring.fields) but NOT stripped from
		// the schema — rides through untouched on Save (FormModal.ts's currentBody()
		// re-runs def.parse/def.serialize over `working`, which still carries the
		// original `state` value). Handing it only the defn half would instead make
		// HeroModel.parse seed FRESH DEFAULTS for state on Save — silently resetting
		// play state on every definition edit (task-7-review.md's flagged footgun).
		// SC-519: read the model after any pending write is flushed, so the form and that write cannot cross.
		this.openAfterPendingWrite(() =>
			openFormEditor(this, this.cx, this.def, this.model.serializeStateSplice(), validation, opener),
		);
	}

	private renderRefIssues(root: HTMLElement): void {
		if (this.resolved.issues.length === 0) return;
		const wrap = root.createDiv({ cls: 'dse-hero__issues' });
		for (const issue of this.resolved.issues) {
			const notice = wrap.createDiv({ cls: 'dse-hero-ref-issue', text: issue.reason });
			notice.setAttribute('data-field', issue.field);
			notice.setAttribute('data-code', issue.code);
		}
	}

	/** #181: the max Stamina this sheet can use: a finite number above 0, else null (the class does not resolve, or `max_stamina` is
	 *  0 or less, or not finite such as `.inf`). With null, Stamina is not changed from this sheet's bar, its window, Respite or Catch
	 *  Breath. */
	private usableMax(): number | null {
		const max = this.stats.maxStamina.value;
		return max !== null && Number.isFinite(max) && max > 0 ? max : null;
	}

	private respite(): void {
		if (this.readOnly) return;
		const model = this.model;
		const max = this.usableMax();
		if (max !== null) model.state.stamina.current = max;
		model.state.stamina.temp = 0;
		const recMax = this.stats.recoveriesMax.value;
		if (recMax !== null) model.state.recoveries = recMax;
		model.state.surges = 0;
		// spec §3.2/OD-8: clear end-of-encounter conditions only (save-ends/EoT survive
		// a respite — only EoE is scoped "clear" by the header action). SC-186:
		// resolveDuration prefers the first-class `duration` field and falls back to the
		// legacy `effect`-string parse, so hand-authored `effect: eoe` YAML keeps working
		// unchanged alongside conditions the new modal writes as `duration: 'eoe'`.
		model.state.conditions = (model.state.conditions ?? []).filter((c) => resolveDuration(c) !== 'eoe');

		this.refreshStaminaRegion(model);
		this.surgePanel?.updatePanel(this.surgeSlice(model));
		this.refreshConditionsRegion(model);
		void this.persist();
	}

	// ---------------------------------------------------------------- characteristics

	private renderCharacteristicsRegion(container: HTMLElement, model: HeroModel): void {
		const region = this.region(container, 'characteristics', 'Characteristics');
		const values: CharacteristicsValues = model.defn.characteristics;
		// SC-152 round 3: same shared row as the statblock and ds-char — one renderer
		// for the same five numbers, following the same two shape prefs. The sheet
		// does NOT subscribe them to a remount here: a hero sheet re-render is
		// expensive (stamina steppers, tabs, session state) and these prefs change
		// from the settings tab, whose preview re-mounts on its own; the next
		// note render picks the shape up.
		renderCharacteristicsRow(region, values, { split: charsAreSplit(this.cx.prefs) });
	}

	// ---------------------------------------------------------------- stamina

	/**
	 * SC-132: the sheet's stamina region is now the Steel cluster and nothing else.
	 *
	 * THE `− 24 +` STEPPER ROW IS GONE. Scott, reviewing the round-5 boards: "All 3
	 * layouts in the hero sheet show a counter editor. Is that expected? If it is, the
	 * counter value is duplicative with the value-max display and thats wasting screen
	 * real estate." It was expected — and it was here for a reason: the sheet's bar was
	 * mounted `canPersist: false`, so the stepper was the ONLY way to change Stamina on
	 * the sheet. Deleting the row therefore has to come with its replacement, which is
	 * the line below: the bar mounts with the host's real `canPersist`, so clicking it
	 * opens the same StaminaEditModal the standalone element uses, and the recovery
	 * markers underneath became a value control in the same pass (Model M).
	 *
	 * This is the one theme-agnostic change in SC-132 — a deleted node is deleted under
	 * Legacy too — so it is also the only part of the redesign that moves a frozen shot.
	 *
	 * #181: with no usable max (`usableMax`) the bar is read-only, whatever the host: the window's
	 * clamp, heals and preview all need a max. A line under the bar and its Recoveries strip says why.
	 */
	private renderStaminaRegion(container: HTMLElement, model: HeroModel): void {
		const region = this.region(container, 'stamina', 'Stamina');

		const noMax = this.usableMax() === null;
		const canEdit = !this.readOnly && !noMax;
		this.staminaBarEl = renderStaminaBar(region, this.staminaValues(model), {
			canPersist: canEdit,
			owner: this,
			onClick: canEdit ? () => this.openStaminaModal() : undefined,
			readOnlyTooltip: this.readOnly ? READ_ONLY_TOOLTIP : NO_MAX_REASON,
		});

		const recMax = this.stats.recoveriesMax.value;
		if (recMax !== null) this.renderRecoveries(region, model, recMax);
		// After the strip: the strip closes the bar's plate, so nothing may sit between them.
		if (noMax) region.createDiv({ cls: 'dse-hero__stamina-reason', text: NO_MAX_REASON });
	}

	/** The sheet's write path for Stamina, now that the stepper row is gone: the same
	 *  unified modal the standalone `ds-stamina` element opens (D2 §3.5b), fed a
	 *  throwaway `StaminaBar` view-model that is copied into HeroState by Apply (GH #381).
	 *
	 *  Why a bridge object and not the hero model: `StaminaEditModal` is typed against
	 *  the `StaminaBar` MODEL, and re-typing it against a union of two element models
	 *  would push element shapes into a shared view. The bridge is a handful of numbers
	 *  in and the same numbers out, and it keeps the modal's SC-133 math — pinned by 27
	 *  tests — untouched.
	 *
	 *  RECOVERIES ARE BRIDGED IN FULL, and the review that caught this is worth
	 *  recording. A first cut bridged only {max, current, temp} and reasoned that the
	 *  modal's Spend Recovery would therefore "stay closed on the sheet". It does not:
	 *  the button is rendered unconditionally, and the modal's `recoveriesTracked` flag
	 *  gates only the DECREMENT and the ran-out disable. So a hero could press Spend
	 *  Recovery three times, heal to full, and still have every Recovery — at
	 *  `floor(max/3)` rather than the sheet's derived rate. Pre-SC-132 the sheet could
	 *  not reach this modal at all (its bar mounted `canPersist: false`), so that was a
	 *  regression this branch would have introduced.
	 *
	 *  Two things therefore cross the bridge that a `StaminaBar` cannot derive:
	 *    * `recoveryValue` — the sheet's comes from deriveHeroStats, where kits and
	 *      class features move it; without the override the modal would heal the book
	 *      rate while the Catch Breath button two inches away healed the real one;
	 *    * `spendRecovery: false` when the sheet tracks NO pool at all (no `recoveries_max`
	 *      authored and none from the class), because a control that spends from nothing
	 *      is the same bug again. */
	private openStaminaModal(): void {
		const max = this.usableMax();
		if (max === null) return; // #181: defensive, the click is not wired without one
		const model = this.model;
		const recoveriesMax = this.stats.recoveriesMax.value;
		const tracked = recoveriesMax !== null;
		const bridge = new StaminaBar(
			false,
			false,
			max,
			model.state.stamina.current,
			model.state.stamina.temp,
			1,
			'default',
			tracked ? (model.state.recoveries ?? 0) : undefined,
			tracked ? recoveriesMax : undefined,
		);
		this.openEditWindow(
			(apply) =>
				new StaminaEditModal(this.cx.app, bridge, true, model.defn.name, apply, {
					recoveryValue: this.stats.recoveryValue.value ?? undefined,
					recoveryValueUnknown: this.stats.recoveryValue.value === null,
					spendRecovery: tracked,
				}),
			{
				change: () => {
					model.state.stamina.current = bridge.current_stamina;
					model.state.stamina.temp = bridge.temp_stamina;
					if (tracked) model.state.recoveries = bridge.recoveries ?? 0;
				},
				snapshot: () => snapshotStamina(model),
				refresh: () => this.refreshStaminaRegion(model),
			},
		);
	}

	/** The bar's numbers. An unavailable max goes in as NaN so the bar writes "?" (#181); a typed 0 stays 0. */
	private staminaValues(model: HeroModel): StaminaBarValues {
		return { current: model.state.stamina.current, temp: model.state.stamina.temp, max: this.stats.maxStamina.value ?? NaN };
	}

	/** SC-132: the shared kit strip (framework/kit/RecoveriesStrip.ts), the same widget
	 *  the standalone element mounts. This view keeps what it owns: HeroState, the
	 *  derived stats, and the persist path. */
	private renderRecoveries(container: HTMLElement, model: HeroModel, recMax: number): void {
		this.recStrip = renderRecoveriesStrip(container, {
			max: recMax,
			canPersist: !this.readOnly,
			owner: this,
			onSetRemaining: (n) => this.setRecoveries(n),
			onCatchBreath: () => this.catchBreath(),
			popoverEditor: this.cx.prefs.get('staminaRecoveryPopover'),
			readOnlyTooltip: READ_ONLY_TOOLTIP,
		});
		this.updateRecoveries(model);
	}

	private updateRecoveries(model: HeroModel): void {
		if (!this.recStrip) return;
		const remaining = model.state.recoveries ?? 0;
		const { dying, winded } = this.woundState(model);
		// SC-428: the same shared predicate + reason as the standalone bar.
		const blocked = this.catchBreathBlock(model);
		this.recStrip.update({
			remaining,
			wound: dying ? 'dying' : winded ? 'winded' : null,
			catchBreathDisabled: this.readOnly || blocked !== null,
			catchBreathReason: blocked,
		});
	}

	/** SC-428: why Catch Breath is unavailable (null = available). Same inputs the heal itself
	 *  uses (catchBreath below), so the gate and the press cannot disagree. */
	private catchBreathBlock(model: HeroModel): string | null {
		const max = this.usableMax();
		return catchBreathBlockedReason({
			remaining: model.state.recoveries ?? 0,
			dying: this.woundState(model).dying,
			recoveryValue: max === null ? null : this.stats.recoveryValue.value, // null (no usable max) reads "unknown", not 0
			current: model.state.stamina.current,
			max: max ?? model.state.stamina.current, // not read when max is null: the null recovery value blocks first
		});
	}

	/** SC-132 Model M: the markers SET the count, and every mutation posts an undo
	 *  toast (Scott: "I dont want a missclick to be super punishing"). */
	private setRecoveries(next: number): void {
		const model = this.model;
		const before = model.state.recoveries ?? 0;
		if (next === before) return;
		model.state.recoveries = next;
		this.refreshStaminaRegion(model);
		void this.persist();
		this.offerUndo(`Recoveries: ${before} → ${next}`, {
			change: () => (model.state.recoveries = before),
			snapshot: () => snapshotStamina(model),
			refresh: () => this.refreshStaminaRegion(model),
		});
	}

	/** RR §8: winded = at half Stamina max or below; dying = at 0 (implies winded too;
	 *  display takes dying priority — same convention as StaminaBar's isDying/isWinded). */
	private woundState(model: HeroModel): { dying: boolean; winded: boolean } {
		const current = model.state.stamina.current;
		const windedThreshold = this.stats.windedThreshold.value;
		const dying = current <= 0;
		const winded = windedThreshold !== null && current <= windedThreshold;
		return { dying, winded };
	}

	/** RR §8 "Catch Breath": -1 recovery, heal recoveryValue Stamina (clamped to max).
	 *  FOLLOWUPS #27-fix-round: the heal-amount math is the shared recoveryHealAmount
	 *  helper (also used by stamina-bar/view.ts's Catch Breath and StaminaEditModal's
	 *  Spend Recovery). */
	private catchBreath(): void {
		const model = this.model;
		const remaining = model.state.recoveries ?? 0;
		const max = this.usableMax();
		const recoveryValue = this.stats.recoveryValue.value;
		// Defensive: the button is disabled too. The null checks repeat catchBreathBlock's own, for the types.
		if (max === null || recoveryValue === null || this.catchBreathBlock(model) !== null) return;

		const beforeStamina = model.state.stamina.current;
		const healed = recoveryHealAmount(recoveryValue, model.state.stamina.current, max);
		model.state.recoveries = remaining - 1;
		model.state.stamina.current += healed;

		this.refreshStaminaRegion(model);
		void this.persist();
		this.offerUndo(`Caught breath: +${healed} Stamina, −1 Recovery`, {
			change: () => {
				model.state.recoveries = remaining;
				model.state.stamina.current = beforeStamina;
			},
			snapshot: () => snapshotStamina(model),
			refresh: () => this.refreshStaminaRegion(model),
		});
	}

	/** Targeted refresh (F1 §6): the bar/stepper/recoveries badge, PLUS the conditions
	 *  region's adjacent wound badge — a stamina change re-derives winded/dying, which
	 *  is surfaced next to the conditions strip (spec §3.2's layout puts WINDED● beside
	 *  the bar; this sheet also echoes it by the conditions area so "conditions" reads
	 *  as the hero's full status, not just the authored list). */
	private refreshStaminaRegion(model: HeroModel): void {
		if (this.staminaBarEl) updateStaminaBar(this.staminaBarEl, this.staminaValues(model));
		this.updateRecoveries(model);
		this.refreshConditionsRegion(model);
	}

	// ---------------------------------------------------------------- resource

	private renderResourceRegion(container: HTMLElement, model: HeroModel): void {
		const region = this.region(container, 'resource', 'Heroic Resource');
		const host: PanelHost = { readOnly: this.readOnly, roll: this.cx.roll };
		this.resourcePanel = new ResourcePanel(this.cx, host);
		this.addChild(this.resourcePanel);
		this.resourcePanel.mountPanel(region, this.resourceSlice(model), (patch) => {
			if (patch.current !== undefined) this.model.state.resource = patch.current;
			this.resourcePanel?.updatePanel(this.resourceSlice(this.model));
			void this.persist();
		});
	}

	private resourceSlice(model: HeroModel): ResourceSlice {
		const derived = this.stats.resource.value;
		return { type: derived.type, current: model.state.resource ?? 0, min: derived.min, gainHint: derived.gainHint };
	}

	// ---------------------------------------------------------------- surges

	private renderSurgeRegion(container: HTMLElement, model: HeroModel): void {
		const region = this.region(container, 'surges', 'Surges');
		const host: PanelHost = { readOnly: this.readOnly, roll: this.cx.roll };
		this.surgePanel = new SurgePanel(this.cx, host);
		this.addChild(this.surgePanel);
		this.surgePanel.mountPanel(region, this.surgeSlice(model), (patch) => {
			if (patch.surges !== undefined) this.model.state.surges = patch.surges;
			this.surgePanel?.updatePanel(this.surgeSlice(this.model));
			void this.persist();
		});
	}

	/** AR "Surges": each = +highest characteristic damage (spec §1.4). */
	private surgeSlice(model: HeroModel): SurgeSlice {
		const c = model.defn.characteristics;
		const highest = Math.max(c.might, c.agility, c.reason, c.intuition, c.presence);
		return { surges: model.state.surges ?? 0, highestCharacteristic: highest };
	}

	// ---------------------------------------------------------------- conditions

	private renderConditionsRegion(container: HTMLElement, model: HeroModel): void {
		const region = this.region(container, 'conditions', 'Conditions');
		this.conditionsStatusEl = region.createDiv({ cls: 'dse-hero__wound-badge' });
		const host: PanelHost = { readOnly: this.readOnly, roll: this.cx.roll };
		this.conditionsPanel = new ConditionsPanel(this.cx, host);
		this.addChild(this.conditionsPanel);
		this.conditionsPanel.mountPanel(region, model.state.conditions ?? [], (patch) => {
			const next = (patch as Condition[] | undefined) ?? [];
			this.model.state.conditions = next;
			this.conditionsPanel?.updatePanel(next);
			void this.persist();
		});
		this.refreshConditionsRegion(model);
	}

	/** recon delta 7: `model.state` (a `{conditions}` ConditionHolder) is handed to the
	 *  LOOSENED ConditionsPanel/ConditionsModal (SC-186) verbatim — never conformed
	 *  to a fabricated Hero/CreatureInstance shape. */
	private refreshConditionsRegion(model: HeroModel): void {
		this.conditionsPanel?.updatePanel(model.state.conditions ?? []);
		if (!this.conditionsStatusEl) return;
		const { dying, winded } = this.woundState(model);
		this.conditionsStatusEl.setText(dying ? 'Dying' : winded ? 'Winded' : '');
		this.conditionsStatusEl.toggleClass('dse-hero__wound-badge--active', dying || winded);
	}

	// ---------------------------------------------------------------- skills

	private renderSkillsRegion(container: HTMLElement, model: HeroModel): void {
		const region = this.region(container, 'skills', 'Skills');
		// Decision (spec §2.3/plan-18 Task 9 brief): skills are display-oriented and out
		// of Task 1's extraction scope — rendered directly here, no SkillsPanel.
		const chips = region.createDiv({ cls: 'dse-hero__skill-chips' });
		for (const skill of model.defn.skills ?? []) {
			chips.createSpan({ cls: 'dse-hero__skill-chip', text: skill });
		}
	}

	// ---------------------------------------------------------------- abilities

	private renderAbilitiesRegion(root: HTMLElement): void {
		const region = this.region(root, 'abilities', 'Abilities');

		if (this.abilities.length === 0) {
			region.createDiv({ cls: 'dse-hero__abilities-empty', text: 'No abilities.' });
			return;
		}

		// OD-5: a cost/type tabs filter — a SELECTOR over one shared row list (not one
		// content panel per tab): each ability row is a single DOM node owning its own
		// lazy-mounted card, and the kit's one-panel-per-tab shape would otherwise force
		// duplicating that node into whichever tabs it matches.
		tabs(
			region,
			{
				tabs: [
					{ id: 'all', label: 'All' },
					{ id: 'signature', label: 'Signature' },
					{ id: 'heroic', label: 'Heroic' },
					{ id: 'triggered', label: 'Triggered' },
				],
				selected: 'all',
				persist: { session: this.cx.session, blockKey: this.cx.host.blockKey(), slot: 'abilities.tab' },
				onSelect: (id) => this.filterAbilityRows(id as AbilityTab),
			},
			this,
		);

		const listEl = region.createDiv({ cls: 'dse-hero__ability-list' });
		this.abilityRows = this.abilities.map((entry, index) => this.renderAbilityRow(listEl, entry, index));
	}

	private filterAbilityRows(tab: AbilityTab): void {
		this.abilityRows.forEach((row, i) => {
			const rowTab = this.abilityTab(this.abilities[i]);
			row.rowEl.hidden = !(tab === 'all' || rowTab === tab);
		});
	}

	/** spec §1.1: Signature (at-will) vs heroic (resource-costed) vs triggered (its own
	 *  action-type spine entry, renderFeature.ts's actionTypeOf). Unresolved entries
	 *  (no config) can't be classified — they stay visible only under "All". */
	private abilityTab(entry: AbilityEntry): AbilityTab | null {
		if (!entry.config) return null;
		if (actionTypeOf(entry.config) === 'triggered') return 'triggered';
		return entry.config.feature.cost ? 'heroic' : 'signature';
	}

	private renderAbilityRow(listEl: HTMLElement, entry: AbilityEntry, index: number): AbilityRowHandle {
		const rowEl = listEl.createDiv({ cls: 'dse-hero__ability-row' });
		const headEl = rowEl.createDiv({ cls: 'dse-hero__ability-row-head' });

		if (!entry.config) {
			headEl.createSpan({ cls: 'dse-hero__ability-name', text: this.abilityRawLabel(entry.raw) });
			rowEl.createDiv({ cls: 'dse-hero__ability-issue', text: entry.issue ?? 'Unresolved ability.' });
			return { rowEl };
		}

		const feature = entry.config.feature;
		const name = feature.name ?? '(unnamed ability)';
		headEl.createSpan({ cls: 'dse-hero__ability-name', text: name });
		if (feature.cost) headEl.createSpan({ cls: 'dse-hero__ability-cost', text: String(feature.cost) });
		const actionLabel = this.abilityActionLabel(entry.config);
		if (actionLabel) headEl.createSpan({ cls: 'dse-hero__ability-type', text: actionLabel });

		const bodyEl = rowEl.createDiv({ cls: 'dse-hero__ability-body' });
		bodyEl.hidden = true;
		let mounted = false;
		const toggle = iconButton(
			headEl,
			{
				icon: 'chevron-down',
				label: `Expand ${name}`,
				variant: 'ghost',
				onClick: () => {
					const willShow = bodyEl.hidden;
					bodyEl.hidden = !willShow;
					toggle.setLabel(willShow ? `Collapse ${name}` : `Expand ${name}`);
					if (willShow && !mounted) {
						mounted = true;
						void this.mountAbilityCard(bodyEl, entry.config as FeatureConfig, index);
					}
				},
			},
			this,
		);
		toggle.buttonEl.addClass('dse-hero__ability-toggle');

		return { rowEl };
	}

	/** SC-141 fix round (M3): the compact row's action-type chip, off the SAME
	 *  `actionTypeOf` spine the tabs filter and the full card already use — so the chip and
	 *  the Signature/Heroic/Triggered tabs can never disagree.
	 *
	 *  It used to read `feature.ability_type` raw, which no compendium ability has: steel-etl
	 *  writes the action type as `usage: '[Maneuver](scc.v1:…)'` and sets no `ability_type`
	 *  at all, so every real corpus ability rendered a chip-less row (only hand-authored
	 *  inline abilities, i.e. every fixture in this repo, carried one — the same
	 *  fixture-shape-vs-corpus-shape blind spot as FOLLOWUPS #53 / plan 25). `actionTypeOf`
	 *  already reads `usage` first and falls back to `ability_type`, so this is one call.
	 *
	 *  The raw `ability_type` survives only as a last resort, for an authored value
	 *  `actionTypeOf` can't map to a spine token (it returns undefined rather than guess) —
	 *  showing the author's own words beats showing nothing. */
	private abilityActionLabel(config: FeatureConfig): string | undefined {
		const act = actionTypeOf(config);
		if (act) return ACTION_TYPE_LABELS[act];
		const authored = config.feature.ability_type;
		return authored ? String(authored) : undefined;
	}

	private abilityRawLabel(raw: string | Record<string, unknown>): string {
		if (typeof raw === 'string') return raw;
		return typeof raw.name === 'string' ? raw.name : '(inline ability)';
	}

	/** spec §3.5: `abilities[]` SCC codes are left unresolved by Task 8 and resolved
	 *  HERE, lazily per-row on expand — mirrors resolve.ts's ladder (never throws; every
	 *  failure mode becomes `issue`) but for the `feature` family. Called eagerly (in
	 *  parallel) for every entry at mount so the COMPACT row can show a name/cost/type —
	 *  only the full card's DOM stays deferred to first expand (mountAbilityCard). */
	private async resolveAbility(raw: string | Record<string, unknown>): Promise<AbilityEntry> {
		if (typeof raw === 'object') {
			try {
				return { raw, config: FeatureConfig.readYaml(stringifyYaml(raw)) };
			} catch (error) {
				return { raw, issue: error instanceof Error ? error.message : String(error) };
			}
		}
		const trimmed = raw.trim();
		// SC-141: ONE try around the whole ladder. `resolveSlug` used to sit outside it, so a
		// throw from the index (the one call here that walks the whole vault index) escaped
		// `resolveAbility` entirely and rejected the mount's `Promise.all`.
		try {
			const compendium = this.cx.compendium;
			if (!compendium || !compendium.available) {
				return { raw, issue: 'Compendium not installed — run "Sync compendium" to resolve this ability.' };
			}
			let code: string;
			if (/^scc(\.v\d+)?:/.test(trimmed)) {
				code = trimmed.replace(/^scc(\.v\d+)?:/, '').split('#')[0].trim();
			} else if (trimmed.includes('/')) {
				code = trimmed;
			} else {
				const candidates = compendium.resolveSlug(trimmed, FEATURE_TYPE_RE);
				if (candidates.length === 0) return { raw, issue: `No compendium entry matches "${trimmed}".` };
				if (candidates.length > 1) {
					return { raw, issue: `"${trimmed}" is ambiguous — paste a full code: ${candidates.join(', ')}` };
				}
				code = candidates[0];
			}
			const entity = await compendium.getEntity(code);
			// SC-141: name the code and both plausible causes. The old text ("sync
			// compendium?") only offered one of them, which reads as an accusation against a
			// compendium that is in fact fine whenever the real problem is a typo'd or
			// placeholder code (e.g. an un-filled `mcdm.heroes.v1/.../into-the-fray`).
			if (!entity) {
				return {
					raw,
					issue: `Not found in the compendium: "${code}" — the compendium may not be synced (run "Sync compendium"), or the code may be wrong.`,
				};
			}
			const parsed = await entity.model();
			if (!(parsed instanceof FeatureConfig)) {
				return {
					raw,
					issue: `"${entity.name}" (${code}) resolved to ${entity.file.path}, but that file has no ability content the plugin can render (type: ${entity.type || 'unknown'}) — re-sync the compendium.`,
				};
			}
			return { raw, config: parsed };
		} catch (error) {
			return { raw, issue: error instanceof Error ? error.message : String(error) };
		}
	}

	/** Mounts the REAL migrated Feature/Ability view (recon delta 1), lifecycle-parented
	 *  to this sheet (`this.addChild`, mirrors RefUnwrapView.mountBase), and hands it the
	 *  hero's CharacteristicProvider via the EXISTING bridge method — the sheet does not
	 *  reimplement featureRollHooks/renderFeature. */
	private async mountAbilityCard(body: HTMLElement, config: FeatureConfig, index: number): Promise<void> {
		const rowCx = this.abilityRenderContext(index);
		const view = new FeatureElementView(rowCx);
		this.addChild(view);
		view.setCharacteristicProvider(this.provider);
		await view.mount(body, config);
	}

	/** A per-row RenderContext: same services, except a NAMESPACED SessionStore (each
	 *  `renderFeature` call restarts its own rollable-effect ordinal at 0, so two ability
	 *  rows sharing the sheet's one blockKey would otherwise collide on
	 *  `roll.history.0`/`roll.lastInput.0`). `roll` passes through unwrapped — OD-6 ("the
	 *  sheet only supplies context and reacts") means the sheet does not react to roll
	 *  results at all; surges are spent only via the SurgePanel's own stepper. */
	private abilityRenderContext(index: number): RenderContext {
		const ns = `ability-${index}`;
		const baseSession = this.cx.session;
		const session: SessionStore = {
			get: (blockKey, slot) => baseSession.get(blockKey, `${ns}::${slot}`),
			set: (blockKey, slot, value) => baseSession.set(blockKey, `${ns}::${slot}`, value),
			clear: () => baseSession.clear(),
		};
		return { ...this.cx, session };
	}

	// ---------------------------------------------------------------- shared

	private region(container: HTMLElement, id: string, title: string): HTMLElement {
		const region = container.createDiv({ cls: `dse-hero__region dse-hero__region--${id}` });
		region.setAttribute('data-dse-hero-region', id);
		region.createEl('h3', { cls: 'dse-hero__region-title', text: title });
		return region;
	}
}
