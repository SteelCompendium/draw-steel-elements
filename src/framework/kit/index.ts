// Plan 08 Task 5 — the kit barrel: one ergonomic import surface for the whole D2
// widget kit. Consumers write `import { iconButton, stepper, … } from "@/framework/kit"`
// (tsconfig has no `@framework` alias — `@/*` -> `src/*` is the path; jest mirrors it).
//
// Explicit named re-exports (not `export *`) so this file IS the kit's public API
// list — adding a widget means adding it here deliberately. Types re-export via
// `export type` (isolatedModules). test/dom/kit/kit-index.test.ts pins completeness.

// -- Stable control ids (SC-408) --
export { CONTROL_ATTR, stampControl } from './controlId';

// -- Control primitives (D2 §2.1/2.2/2.5/2.10, Task 2) --
export { iconButton, buttonRow, setPressedState } from './iconButton';
export type {
	IconButtonOptions,
	IconButtonHandle,
	IconButtonVariant,
	ButtonRowHandle,
} from './iconButton';
export { stepper } from './stepper';
export type { StepperOptions, StepperHandle } from './stepper';
export { labelWithReason, tooltip } from './tooltip';
export type { DseTooltipOptions } from './tooltip';
export { divider } from './divider';
export type { DividerOptions, DividerHandle } from './divider';

// -- Containers (D2 §2.3/2.4/2.6, Task 3) --
export { collapsible } from './collapsible';
export type { CollapsibleOptions, CollapsibleHandle } from './collapsible';
// SessionPersist lives in framework/session (Plan 09 Task 0 — neutral home beside
// SessionStore) but stays part of the kit's import surface: it is the accessor
// callers hand to collapsible/tabs.
export type { SessionPersist } from '../session';
export { tabs } from './tabs';
export type { TabSpec, TabsOptions, TabsHandle } from './tabs';
export { DseModal, openManagedModal } from './managedModal';

// -- Card grammar (D2 §2.7/2.8/2.9, Task 4) --
export { cardHead } from './cardHead';
export type { CardHeadOptions, CardHeadSlot, CardHeadHandle } from './cardHead';
export { powerRollPanel, tierBadge } from './powerRollPanel';
export type {
	PowerRollTier,
	PowerRollRow,
	RenderMdCallback,
	PowerRollPanelOptions,
	PowerRollPanelHandle,
} from './powerRollPanel';
export { crest } from './crest';
export type { CrestSize, CrestOptions, CrestHandle } from './crest';
// SC-379: the numbered-seal radiogroup (negotiation's Patience + Interest tracks).
export { track } from './track';
export type { TrackOptions, TrackHandle } from './track';
export { statTiles } from './statTiles';
export type { StatTile } from './statTiles';

// -- Rolling (D5 §3.5/§4, Plan 14) --
export { rollBar } from './rollBar';
export type { RollBarState, RollBarOptions, RollBarHandle } from './rollBar';
export { rollResultCard } from './rollResultCard';
export type { RollResultCardOptions, RollResultCardHandle } from './rollResultCard';

// -- Hero panel contract + panel render cores (D7 §2.1/§2.3, Task 1) --
export { HeroPanel } from './HeroPanel';
export type { PanelHost } from './HeroPanel';
export { maxText, renderStaminaBar, updateStaminaBar } from './StaminaBarPanel';
export type { StaminaBarValues, StaminaBarRenderOptions } from './StaminaBarPanel';
// -- SC-132: the stamina cluster's shared parts (the gauge, the recoveries strip and
// the undo toast) — one implementation for the element, the hero sheet and both modals.
export {
	GAUGE_CLS,
	renderStaminaGauge,
	setStaminaGaugeDelta,
	staminaGaugeGeometry,
	staminaState,
	updateStaminaGauge,
} from './staminaGauge';
export type {
	StaminaGaugeGeometry,
	StaminaGaugeOptions,
	StaminaGaugeValues,
	StaminaState,
} from './staminaGauge';
export { RECOVERY_GROUP_SIZE, markerTarget, renderRecoveriesStrip } from './RecoveriesStrip';
export type {
	RecoveriesStripHandle,
	RecoveriesStripOptions,
	RecoveriesStripState,
	WoundState,
} from './RecoveriesStrip';
export { UNDO_NOTICE_MS, undoNotice } from './undoNotice';
export type { UndoNoticeHandle } from './undoNotice';
export { renderCharacteristicsRow, formatCharacteristic, charsAreSplit } from './CharacteristicsGrid';
export type { CharacteristicsValues, CharacteristicsRowOptions } from './CharacteristicsGrid';
export { buildConditionIcons } from './conditionIcons';
export type { ConditionIconEntry, ConditionIconInput, ConditionIconsOptions } from './conditionIcons';

// The F1-era helpers (mountCollapsibleHeading / mountComponentWrapper) are gone —
// retired by Plan 09 Task 10 once every element had moved onto the D2 widgets above.
