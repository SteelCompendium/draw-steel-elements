// visual-harness/entry.ts — F4 harness page logic (Plan 11). Mounts DSE elements through
// the REAL ElementPipeline, mirroring the test/dom/elements/*.test.ts makeDeps/makeHost
// convention, driven by URL params. Bundled by visual-harness/esbuild.mjs with `obsidian`
// aliased to ./shim/obsidian.ts; under jest `obsidian` maps to the test mock instead, so
// test/dom/visual-harness/fixtures.test.ts imports this module directly (the browser boot
// below is inert there — jsdom has no #mount).
import '../test/setup/polyfills';
import '../test/setup/dom-setup';

import { ElementPipeline } from '../src/framework/pipeline';
import type { ElementPipelineDeps } from '../src/framework/pipeline';
import type { BlockHost } from '../src/framework/host/BlockHost';
import { createElementRegistry } from '../src/framework/registry';
import type { ElementRegistry } from '../src/framework/registry';
import { createThemeService, DEFAULT_THEME_ID, registerThemeServiceForApp } from '../src/framework/seams/theme';
import type { ThemeServiceInternal, DseThemeId } from '../src/framework/seams/theme';
import { createPreferenceStore, registerPrefsForApp } from '../src/framework/seams/prefs';
import { createRollService } from '../src/framework/roll/service';
import type { PrefsStorage } from '../src/framework/seams/prefs';
import { DSE_PREF_DESCRIPTORS } from '../src/prefs/catalog';
import { createReferenceService } from '../src/framework/seams/refs';
import { createValidationService } from '../src/framework/validation';
import { createSessionStore } from '../src/framework/session';
import { setChromeMobileOverride } from '../src/framework/chrome/platform';
import { DEFAULT_SETTINGS } from '../src/model/Settings';
import { setExperimental } from '../src/framework/experimental';
import { registerFrameworkElementDefinitions, FRAMEWORK_V2_DEPENDENCY_SCHEMAS } from '../main';
import { INTERNAL_DISPLAY_ELEMENTS } from '../src/elements/display';
import { SccResolver } from '../src/refs/SccResolver';
import { createCompendiumIndex } from '../src/services/CompendiumIndex';
import { App, Plugin } from '../test/mocks/obsidian-core';
import { isChromeSurface, mountChromeSurface } from './chromeSurfaces';

// Fixtures — D9 (Plan 15 Task 2): single-sourced from each element's own
// authoring.example (src/elements/<id>/example.yaml), esbuild/jest `.yaml` text loader.
import characteristicsDefault from '../src/elements/characteristics/example.yaml';
import counterDefault from '../src/elements/counter/example.yaml';
import featureDefault from '../src/elements/feature/example.yaml';
import featureblockDefault from '../src/elements/featureblock/example.yaml';
import horizontalRuleDefault from '../src/elements/horizontal-rule/example.yaml';
import initiativeDefault from '../src/elements/initiative/example.yaml';
import negotiationDefault from '../src/elements/negotiation/example.yaml';
import negotiationEnded from '../src/elements/negotiation/fixture-ended.yaml';
import rollDefault from '../src/elements/roll/example.yaml';
import skillsDefault from '../src/elements/skills/example.yaml';
import staminaBarDefault from '../src/elements/stamina-bar/example.yaml';
import statblockDefault from '../src/elements/statblock/example.yaml';
import valuesRowDefault from '../src/elements/values-row/example.yaml';
import encounterDefault from '../src/elements/encounter/example.yaml';
import montageDefault from '../src/elements/montage/example.yaml';
// SC-191 impl spec §F — the four post-slice-1 fixtures, each proving one board/outcome-band
// state the `default` (empty, no entries) fixture can't: `mid` (live, brink), `done` (Total
// Success, tensed tails), `failed` (Total Failure, margin under 2), `old-shape` (the
// pre-SC-191 shape verbatim — the migration's shot, §B.4).
import montageMid from '../src/elements/montage/fixture-mid.yaml';
import montageDone from '../src/elements/montage/fixture-done.yaml';
import montageFailed from '../src/elements/montage/fixture-failed.yaml';
import montageOldShape from '../src/elements/montage/fixture-old-shape.yaml';
import projectDefault from '../src/elements/project/example.yaml';
import partyDefault from '../src/elements/party/example.yaml';
import conditionsDefault from '../src/elements/conditions/example.yaml';
import resourceDefault from '../src/elements/resource/example.yaml';
import surgesDefault from '../src/elements/surges/example.yaml';
import tokensDefault from '../src/elements/tokens/example.yaml';
import heroDefault from '../src/elements/hero/example.yaml';
// D6 Task 6 (plan 16, spec §2) — the first three displayFamily() instances. Task 7 adds
// the remaining seven.
import kitDefault from '../src/elements/display/kit/example.yaml';
import conditionDefault from '../src/elements/display/condition/example.yaml';
import treasureDefault from '../src/elements/display/treasure/example.yaml';
import ancestryDefault from '../src/elements/display/ancestry/example.yaml';
import cultureDefault from '../src/elements/display/culture/example.yaml';
import careerDefault from '../src/elements/display/career/example.yaml';
import classDefault from '../src/elements/display/class/example.yaml';
import titleDefault from '../src/elements/display/title/example.yaml';
import perkDefault from '../src/elements/display/perk/example.yaml';
import complicationDefault from '../src/elements/display/complication/example.yaml';
// D6 Task 8 (plan 16, spec §3) — genericCard()'s only instance: ds-rule (model-less,
// reference-only, raw-markdown inline fallback per OD-D6-7).
import ruleDefault from '../src/elements/display/rule/example.yaml';

// SC-362 — the harness compendium's seed files: REAL md-dse notes (the jsdom corpus,
// `test/fixtures/md-dse/`, byte-identical to the data-unified release for these two),
// single-sourced the same way the statblock corpus yaml is, via the `.md` text loader.
import mdDseRuleOpportunityAttack from '../test/fixtures/md-dse/rule/combat/opportunity-attack.md';
import mdDseConditionBleeding from '../test/fixtures/md-dse/condition/bleeding.md';
// SC-391 -- one real md-dse note per prose type (the jsdom corpus, byte-identical to the
// data-unified release), so each `prose/<type>` fixture photographs a real entry by SCC code.
import mdDseSkillAlchemy from '../test/fixtures/md-dse/skill/crafting/alchemy.md';
import mdDseSkillGroupCrafting from '../test/fixtures/md-dse/skill/group/crafting.md';
import mdDseMonsterGoblin from '../test/fixtures/md-dse/monster/group/goblin.md';
import mdDseSaintAtossa from '../test/fixtures/md-dse/religion/saint/atossa-the-shepherd.md';
import mdDseGodAdun from '../test/fixtures/md-dse/religion/god/adun.md';
import mdDseChapterCombat from '../test/fixtures/md-dse/chapter/combat.md';
import mdDseChapterSummonerClass from '../test/fixtures/md-dse/chapter/the-summoner-class.md';
import mdDseProjectBuildAirship from '../test/fixtures/md-dse/project/build-airship.md';
import mdDseMovementClimbOrSwim from '../test/fixtures/md-dse/movement/climb-or-swim.md';
import mdDseNegotiationDiscovery from '../test/fixtures/md-dse/negotiation/discovery.md';
import proseDefault from '../src/elements/display/prose/example.yaml';

// SC-102 fix round (task-3 review M-1): the CORPUS-SHAPED villain statblock — the shape
// steel-etl ACTUALLY emits (`cost: Villain Action N` + the lone-dash `usage: '-'` + no
// `ability_type`), as opposed to the hand-authored `ability_type: Villain Action N` every
// other villain fixture here carries. Before the fix round the villain action type was a
// NO-OP on all 156 shipped villain actions while the suite showed it working; this fixture
// makes the sweep forever render what the pipeline emits. Single-sourced with
// statblock.test.ts's DOM catcher (both import this same file). Deliberately a SEPARATE
// fixture rather than an edit to the existing statblock fixtures: adding an ability to
// those would change the FROZEN statblock shots. Its own shots
// (`statblock-villain-corpus--*`) are new filenames — invisible to the freeze baseline by
// construction (sha256sum -c only checks names it lists), widen-eligible later.
import statblockVillainCorpus from '../test/fixtures/statblock/villain-corpus.yaml';

// FOLLOWUPS #56 / SC-128: the CORPUS-SHAPED ROLELESS statblock — a card whose role maps to
// nothing, which no fixture here had ever rendered. That gap is exactly WHY #56 went
// unseen: SC-103 suppressed `.dse-sb > .dse-hr` ungated while its replacement notch was
// [data-dse-role]-gated, so a roleless card lost band, notch AND divider at once, and no
// camera could see it. steel-etl really emits this shape (5 of 512 statblocks in
// data-unified: the 4 summoner Champions + Noncombatant), so the fixture is trimmed from a
// real one rather than invented. Single-sourced with statblock.test.ts's roleless catcher.
import statblockRolelessCorpus from '../test/fixtures/statblock/roleless-corpus.yaml';

// SC-390: the CORPUS-SHAPED BEASTHEART COMPANION statblock — text stats ("= yours", "1 + M"),
// a Skills cell and an empty `ev` (no EV chip), none of which any other fixture here renders.
// It is the REAL emitted `ds-sb` block of the panther, byte-for-byte. Single-sourced with
// statblock.test.ts's companion catcher. Its shots (`statblock-companion-corpus--*`) are new
// filenames — a freeze WIDENING, invisible to the baseline until applied.
import statblockCompanionCorpus from '../test/fixtures/statblock/companion-corpus.yaml';

// SC-406: the harness renders every element and the sidebar/pin chrome, so the 7.0.0 release gate
// (src/framework/experimental.ts, default OFF) is switched ON — no fixture or shot moves.
setExperimental(true);

// SC-108 / FOLLOWUPS #37 (design recon 2026-08-02): a second, harness-local fixture for
// featureblock's advancement-band gate (view.ts's `run.level > 0` branch), which had never
// been rendered by any fixture. Verbatim from test/dom/elements/featureblock.test.ts's
// proven `WITH_ADVANCEMENT` constant — not sourced from example.yaml, since this is a
// harness-only variant, not the single-sourced authoring example (D9). Deliberately carries
// no top-level `level`/`ev` so the shot proves the advancement band in isolation.
const featureblockAdvancement = `type: featureblock
featureblock_type: Fixture
name: Tiered Idol
features:
  - type: feature
    feature_type: trait
    name: Base Glow
    effects:
      - effect: Sheds light 2.
  - type: feature
    feature_type: trait
    name: Blinding Flare
    level: 3
    effects:
      - effect: Each enemy within 3 squares is dazzled.
  - type: feature
    feature_type: trait
    name: Searing Beam
    level: 3
    effects:
      - effect: One enemy within 5 squares takes 5 fire damage.
  - type: feature
    feature_type: trait
    name: Solar Crown
    level: 6
    effects:
      - effect: Allies within 2 squares gain an edge.
`;

// SC-123: a featureblock carrying the LOOSE-STAT HEADER (.dse-fb__stats). Neither
// shipped fixture has one — the angulotl example declares no stamina/size/stats and
// the advancement variant deliberately carries none — so the region the new
// `fbStats` preference reflows had never been photographed at all, in any theme.
// Shape copied verbatim from test/dom/elements/featureblock.test.ts's proven
// WITH_STATS constant (the same shape SettingsPreview's featureblock uses), not
// invented here. Harness-local, like featureblockAdvancement above: it is a
// coverage variant, not the single-sourced authoring example (D9).
const featureblockStats = `type: featureblock
featureblock_type: Fixture
name: Bloodstone of Yendral
level: 2
ev: "6"
stamina: "30"
size: "2"
stats:
  - name: Speed
    value: "0"
  - name: Stability
    value: "3"
  - name: Free Strike
    value: "2"
features:
  - type: feature
    feature_type: trait
    name: Hungering Pulse
    icon: ⭐️
    effects:
      - effect: Each enemy within 2 squares takes 2 corruption damage.
  - type: feature
    feature_type: trait
    name: Blood Debt
    icon: ❇️
    cost: 3 Malice
    effects:
      - effect: The bloodstone drains one adjacent creature, which takes 5 corruption
          damage and is weakened (save ends).
`;

// SC-121 Batch 4 / batch-1 review M-4: no fixture anywhere renders a CHECKED checkbox, so
// Batch 1's themed `input[type=checkbox]:checked` rule (accent fill + accent border) was
// asserted only in rule text. This variant of the negotiation fixture pre-checks state in
// BOTH places the element draws a checkbox: `hasBeenAppealedTo` on a motivation (the
// Motivations details list, and the `--used` line class in the argument panel) and
// `currentArgument.motivationsUsed` / `lieUsed` (the "Appeals to Motivation" + modifier
// checkboxes). Keys are camelCase because NegotiationData's own serializer round-trips the
// class instance verbatim (model.ts) — that IS the persisted shape. A separate fixture, not
// an edit to example.yaml: example.yaml is the single-sourced AUTHORING example (D9) and
// its shots are freeze-pinned, so a checked-state variant belongs beside it, not inside it.
// SC-132: the stamina family had exactly ONE fixture — a healthy bar, no recoveries —
// so the subject of the whole redesign (the winded/dying state ladder, the recoveries
// strip, the temp plate against a real max) had no shot coverage at all. Three variants
// close that, and the numbers are the hero example's so the sheet and the standalone
// element can be compared side by side: max 48, winded at <= 24, 10 recoveries.
const staminaBarRecoveries = `max_stamina: 48
current_stamina: 31
temp_stamina: 4
recoveries: 6
recoveries_max: 10
`;
const staminaBarWinded = `max_stamina: 48
current_stamina: 18
temp_stamina: 0
recoveries: 4
recoveries_max: 10
`;
const staminaBarDying = `max_stamina: 48
current_stamina: -6
temp_stamina: 0
recoveries: 1
recoveries_max: 10
`;

const negotiationChecked = `name: "Convincing Frodo to remember the taste of strawberries"
initial_interest: 3
initial_patience: 3
motivations:
  - name: "Higher Authority"
    reason: "It's Frodo's duty to destroy the ring"
    hasBeenAppealedTo: true
  - name: "Peace"
    reason: "The Shire is life"
pitfalls:
  - name: "Power"
    reason: "The ring is too powerful to ignore"
currentArgument:
  motivationsUsed:
    - "Higher Authority"
  pitfallsUsed: []
  lieUsed: true
  reusedMotivation: true
  sameArgumentUsed: false
i5: "Remembers the taste of strawberries and cream!"
i4: "Remembers the taste of strawberries"
i3: "Remembers the taste of unripe strawberries"
i2: "Remembers the smell of strawberries"
i1: "Doesn't remember the taste of strawberries"
i0: "Thinks you're after the ring; becomes hostile"
`;

// SC-117 Batch 6 (catalog D9): `.dse-section--spend` never renders in the sweep —
// renderFeature.ts's `isSpend` gate only fires when an effect's RAW `cost` field starts
// with "Spend" (Draw Steel's "Spend Heroic Resource"/"Spend a Recovery" grammar, RR §—),
// and no fixture anywhere uses that wording. SC-236: DERIVED from featureDefault (same
// convention as featureCollapsed below) rather than hand-copied — a hand-copy would have
// silently kept the `ability_type: Villain Action 1` line SC-236 round 2 deleted from the
// real file. The Special effect's cost is the only field that differs from the
// single-sourced default (D9-elsewhere: the authoring example, which stays byte-identical
// and freeze-pinned); the guard throws at harness load if example.yaml's shape ever stops
// containing the line this replaces, so a future edit can't silently leave featureSpend
// stale.
// Line-ending agnostic (the lookahead matches an optional trailing \r before the line's
// own end, so it never consumes/replaces the line terminator itself) — a CRLF checkout
// (`.gitattributes` normalizes on commit, but a local working tree can still be CRLF)
// must not make this guard throw on an otherwise-unchanged file.
const FEATURE_SPEND_FROM = /^ {4}cost: 2 Malice(?=\r?$)/m;
const FEATURE_SPEND_TO = '    cost: Spend Heroic Resource';
const featureSpend = (() => {
	const derived = featureDefault.replace(FEATURE_SPEND_FROM, FEATURE_SPEND_TO);
	if (derived === featureDefault) {
		throw new Error(
			`featureSpend: expected featureDefault (example.yaml) to contain a line matching ${FEATURE_SPEND_FROM} to replace with ${JSON.stringify(
				FEATURE_SPEND_TO,
			)} — example.yaml's shape changed; update this derivation.`,
		);
	}
	return derived;
})();

// SC-102 part 2 (Task 4, S-5 = (a), the recommended option), reworded by SC-236: a REAL
// standalone villain card. `src/elements/feature/example.yaml` (the `feature` element's
// D9 single-sourced authoring example) used to be a permanent FALSE villain (D5): it
// carried `ability_type: Villain Action 1` alongside `usage: Main action`, and a real
// usage line always wins, so it rendered — correctly — as a main-action card while still
// claiming (via the chip) to be a villain action. SC-236 round 2 deleted that
// `ability_type` line from the D9 example. This harness-local literal (SC-108's pattern,
// `featureblockAdvancement` above) is the same shape MINUS `usage`, so `actionTypeOf`
// falls through to the real `ability_type` ladder and resolves 'villain' — it stays
// because it is the only STANDALONE villain feature card (spine-less crest + eyebrow
// tint, no bar, per D3). Other fixtures also carry a villain-shaped `ability_type` and
// exercise this same rung (`src/elements/statblock/example.yaml`,
// `test/fixtures/statblock/human-bandit-chief.yaml`, `SettingsPreview.ts`), but only
// nested inside a statblock, never as a standalone feature card — this fixture is what
// that shape looks like on its own. Real corpus villain actions signal via `cost`, not
// `ability_type` — see `statblockVillainCorpus` above for that shape. New shot names
// (`feature-villain--*`) cannot collide with a frozen name (`sha256sum -c` only checks
// names the baseline lists), so this fixture is invisible to the freeze check by
// construction.
const featureVillain = `type: feature
feature_type: ability
name: Rally the Line
ability_type: Villain Action 2
flavor: A booming command echoes across the battlefield.
keywords:
  - Command
distance: Aura 5
target: Each ally in the aura
effects:
  - effect: Each affected ally can shift 2 squares as a free action.
`;

// SC-232 r7 survey a1/a2 / round 8a W1 — the harness had NO fixture carrying
// `metadata` (the by-SCC sync's own field): every existing `feature` fixture is either
// hand-authored with no `metadata` block or an ability, so the left-deck provenance
// line (`renderFeature.ts` `leftDeckOf`) had never rendered in a single shot before this
// ticket, and Scott's own example ("Determination" trait missing its lower-left
// "Human") was invisible to the harness. These two are TRIMMED, not hand-invented —
// `metadata` is copied verbatim from the real synced entity
// (`.superpowers/sdd/sc232-cardname-scale/r7-survey/md-dse/determination.md` /
// `feature_ability_tactician_level-1_mark.md`, fetched from `data-unified` 2026-09-27),
// same convention as `featureVillain` above (harness-local literal, not an edit to the
// frozen D9 example). New capture ids (`feature-trait-provenance--*`,
// `feature-ability-provenance--*`) — a freeze WIDENING, not a move of any existing id.
const featureTraitProvenance = `type: feature
feature_type: trait
name: Determination
cost: 2 Points
metadata:
  ancestry: human
  cost: 2 Points
  name: Determination
  scc: mcdm.heroes.v1/feature.trait.human/determination
  type: trait
effects:
  - effect: A tolerance for pain and distress allows you to push through difficult situations. If you are frightened, slowed, or weakened, you can use a maneuver to immediately end one of those conditions.
`;

const featureAbilityProvenance = `type: feature
feature_type: ability
name: Mark
flavor: You draw your allies' attention to a specific foe—with devastating effect.
keywords:
  - Ranged
usage: Maneuver
distance: Ranged 10
target: One creature
metadata:
  class: tactician
  level: "1"
  name: Mark
  scc: mcdm.heroes.v1/feature.ability.tactician.level-1/mark
  type: ability
effects:
  - effect: The target is marked by you until the end of the encounter, until you are dying, or until you use this ability again.
`;

// SC-107: the sheet's `.dse-hero__grid` had no dedicated fixture exercising a SPARSE
// region next to a fuller one — `default` (heroDefault, src/elements/hero/example.yaml)
// is a level-3 hero with a condition already on it, so its Conditions region is never the
// short one. This harness-local variant (same convention as featureVillain above, not an
// edit to the frozen D9 example) drops to a single skill and zero active
// conditions — a level-1 hero fresh out of session zero — so the Conditions region renders
// only its header + an empty-state line while Skills renders one chip: the shortest
// possible content next to another short-but-not-identical region, in the same grid row.
// Same ancestry/class/kit/ability refs as heroDefault to keep this an isolated
// skills/conditions change, nothing else. SC-156 replaced that pair of ability refs — in
// BOTH fixtures at once, so they stay identical — with the real corpus codes
// (fury.level-1 brutal-slam + thunder-roar). The harness mounts hero with NO compendium
// (SC-362's `HARNESS_COMPENDIUM` seeds only the by-SCC fixtures that declare it, and holds
// neither fury ability), so these rows degrade to hero's own per-ref issue row
// (`.dse-hero__ability-issue`, "not installed") here; the codes are real so a vault with the
// compendium synced resolves them.
const heroSparse = `name: Wren Larkspur
level: 1
ancestry: scc.v1:mcdm.heroes.v1/ancestry/dwarf
class:   scc.v1:mcdm.heroes.v1/class/fury
subclass: berserker
kits:    [scc.v1:mcdm.heroes.v1/kit/mountain]
characteristics: { might: 2, agility: 2, reason: -1, intuition: 0, presence: 1 }
skills:  [Endurance]
abilities:
  - scc.v1:mcdm.heroes.v1/feature.ability.fury.level-1/brutal-slam
  - scc.v1:mcdm.heroes.v1/feature.ability.fury.level-1/thunder-roar
max_stamina: 48
recoveries_max: 10
resource: { type: Ferocity, min: 0 }
state:
  stamina: { current: 31, temp: 0 }
  resource: 4
  surges: 1
  recoveries: 6
  victories: 2
  conditions: []
`;

// SC-146 FIX ROUND 1, I3 (review's "right tier") — the review's own root-cause finding:
// the original commit shipped a fully green battery with a Critical defect (C1, gridc
// inverted under Steel) because NOTHING in the shot/freeze/parity/jest battery ever
// rendered a non-default statblock pref (`ls visual-harness/shots | grep -E
// 'featstyle|columns|stats|ledger|gridc'` returned nothing). These four re-use the
// default statblock's own DOM (so no new content to author or freeze-collide with) and
// add a per-block `prefs:` override map — the same reserved key
// (src/framework/prefOverrides.ts) an author can already put in a real vault note — so
// every combo the sweep already shoots (steel × dark/light + steel-print) now
// exists for each of the four surfaces this fix round touched. New filenames, so they
// are invisible to the freeze baseline by construction (sha256sum -c only checks names
// it lists) unless deliberately widened.
const statblockStatsLedger = `prefs:\n  sbStats: ledger\n${statblockDefault}`;
const statblockStatsGridc = `prefs:\n  sbStats: gridc\n${statblockDefault}`;
const statblockFeatstyleFlat = `prefs:\n  sbFeatureStyle: flat\n${statblockDefault}`;
const statblockColumnsWide = `prefs:\n  sbColumns: wide\n${statblockDefault}`;
// SC-146 ROUND 2, item 1 — the FOURTH secondary-stat cell. Scott's round-2 note asked what
// sits beside Movement in the second row of the secondary block ("movement (and something
// else?)"); the answer is `With Captain`, which the plugin renders whenever the field is
// present (statblock/view.ts renderMeta) and which NO fixture anywhere carried, so the
// 2x2-full case had never been photographed. Worth its own entry rather than a probe: the
// site cannot supply this picture at all — its statblock generator drops `with_captain`
// before render (verified across every captained minion page in v2/docs/Browse), so the
// three-cell layout is the only one the site can ever show. Same prefs-prefix convention as
// the four above; `sbStats: ledger` because that is the mode under review.
const statblockWithCaptain = `prefs:\n  sbStats: ledger\nwith_captain: Strike +2\n${statblockDefault}`;

// SC-169: the AUTHORED-collapsed form of each of the three prototype elements — the
// reserved top-level `collapsed:` key (src/framework/chrome/collapsedKey.ts), which the
// pipeline pops before schema validation and before def.parse. Prefixing the existing
// single-sourced example is deliberate: the collapsed one-line form must be derived from
// the SAME content the expanded golden shows, so a reviewer can read the two shots as a
// before/after of one block rather than of two different creatures.
const statblockCollapsed = `collapsed: true\n${statblockDefault}`;
const heroCollapsed = `collapsed: true\n${heroDefault}`;
const staminaBarCollapsed = `collapsed: true\n${staminaBarDefault}`;

// SC-169 round 2 (Scott's ruling 2 + the ds-stamina backward-compat requirement). Two
// fixtures for the two legacy spellings, on the one element that has always owned them as
// real model fields:
//   `collapse_default: true`  — the key an existing vault note already uses. It used to
//     start the old "Stamina Bar" disclosure header closed; with that header gone (ruling
//     3) it must still start the ELEMENT collapsed, now via the panel. This fixture is the
//     picture of that promise being kept.
//   `collapsible: false`      — no collapse control at all, and (with no other menu item)
//     no panel either. On this element the flag used to be dead weight; it is honoured now.
const staminaBarCollapseDefault = `collapse_default: true\n${staminaBarWinded}`;
const staminaBarNotCollapsible = `collapsible: false\n${staminaBarWinded}`;

// SC-169 ROUND 3 (the rollout) — three more authored-collapsed fixtures, one per ANCHOR
// SHAPE the rollout introduced, so the collapsed bar is photographed on each rather than
// only on the three prototype elements:
//   kit       — the nested `.dse-card` frame all eleven display families share, reached
//               through withReference/RefUnwrapView;
//   feature   — a static card whose FRAME IS ITS ROOT (the other anchor shape);
//   encounter — a large persisted GM tracker, the case where folding actually buys a reader
//               something, and the one whose summary carries computed detail (EV).
// Same single-sourcing rule as the prototype three: prefix the existing example, so the
// collapsed shot and the expanded golden are the same block.
const kitCollapsed = `collapsed: true\n${kitDefault}`;
const featureCollapsed = `collapsed: true\n${featureDefault}`;
const encounterCollapsed = `collapsed: true\n${encounterDefault}`;

// SC-154 / SC-162 — the default fixture (Frodo/Sam vs. Orcs/Troll) seeds an `image:` on
// every actor, so the plugin's real look for an IMAGELESS combatant — the surface SC-162
// exists to fix, and the surface most encounter/initiative notes actually start from
// before anyone bothers pointing `image:` at a token file — had never been photographed.
// No `image:` field anywhere here: every hero and creature falls through to
// InitiativeView.renderPortrait's fallback (shield glyph for heroes, skull for enemies).
// Samwise's name is also deliberately long — the row-rhythm defect class SC-154 audited
// (name column width vs. the portrait/stat columns either side of it) needs a name that
// actually threatens to wrap, which neither existing initiative fixture's names do.
const initiativeNoImages = `heroes:
  - name: "Frodo Baggins"
    max_stamina: 80
  - name: "Samwise Gamgee of the Fellowship of the Ring"
    max_stamina: 90
enemy_groups:
  - name: "Mordor Forces"
    creatures:
      - name: "Orc"
        max_stamina: 40
        amount: 4
      - name: "Troll"
        max_stamina: 150
        amount: 1
malice:
  value: 5
`;

// SC-154 — the MID-FIGHT tracker state: the command bar carrying real content. The
// `default` fixture is round 1 with an empty Malice log, which is the one state where a
// control cluster looks tidy no matter how bad its layout is: no log entries behind the
// disclosure, no multi-digit round. This one is round 3 with a real spend/gain history
// (the log's own `max-height: 6em` scroll is reachable) and a pool that has moved off its
// starting value — the state the bar layout was chosen on (round 3's A/B, Scott's pick
// 2026-08-20) and the state its narrow/log-open regression shots ride.
const initiativeControls = `heroes:
  - name: "Frodo Baggins"
    max_stamina: 80
    image: "images/frodo.png"
  - name: "Samwise Gamgee"
    max_stamina: 90
    image: "images/sam.png"
enemy_groups:
  - name: "Mordor Forces"
    creatures:
      - name: "Orc"
        max_stamina: 40
        amount: 4
        image: "images/orc.png"
      - name: "Troll"
        max_stamina: 150
        amount: 1
        image: "images/troll.png"
round: 3
malice:
  value: 7
  log:
    - round: 1
      amount: 3
      label: "Round gain"
    - round: 2
      amount: -5
      label: "Troll: Sweeping Club"
    - round: 3
      amount: 4
      label: "Feytouched"
`;

// SC-182 — the REALISTIC skills state the layouts are judged on. The D9 `default`
// fixture (2 skills + 1 custom) is the palette's minimal example and shows a list that
// is almost all catalog; a real hero owns ~6-10 skills spread unevenly across groups,
// which is exactly the scan ("which ones do I have?") the overhaul is for. Eight
// built-ins across four groups (crafting deliberately owns ZERO — a layout must keep
// an unowned group readable, not just skip it), one custom skill merged into a built-in
// group and one landing in the "Custom Skills" bucket, so every grouping rule renders.
// Harness-local (same convention as heroSparse/featureVillain — not an edit to the D9
// example); new shot names (`skills-hero-picks--*`) cannot collide with a frozen name.
const skillsPicksBody = `skills:
  - climb
  - endurance
  - hide
  - sneak
  - track
  - alertness
  - magic
  - history
custom_skills:
  - name: Falconry
    has_skill: true
    skill_group: exploration
    description: "Train and fly a falcon."
  - name: Sailing
    has_skill: true
    description: "Crew and pilot a ship."
`;
// SC-182 — every layout at the SAME hero-picks content, so all skills shots are one
// character. Round 3 flipped the bare-block default to `ledger` (Scott: "land it. Set
// the default to `ledger`"), so `hero-picks` now pins the CLASSIC checklist via an
// explicit `style: list` — keeping its screen bytes (and skills-narrow's) continuous
// with the rounds-1/2 "before" captures, and keeping it distinct from `ledger` (which
// is byte-identical to what a bare block renders at this content). The `-hidden` twins
// are the `only_show_selected: true` form — the state the menu panel's eye toggle flips
// to at runtime — photographed per layout because hiding changes each layout's
// silhouette differently (ledger niches shrink; chip fields reduce to the forged few).
const skillsHeroPicks = `style: list\n${skillsPicksBody}`;
const skillsLedger = `style: ledger\n${skillsPicksBody}`;
const skillsChips = `style: chips\n${skillsPicksBody}`;
const skillsLedgerHidden = `style: ledger\nonly_show_selected: true\n${skillsPicksBody}`;
const skillsChipsHidden = `style: chips\nonly_show_selected: true\n${skillsPicksBody}`;

// SC-183 — the tracker with real stamina STATES. The other three initiative fixtures
// are all full-health, which is the one state where a stamina redesign cannot be
// judged: no winded/dying frame, no temp plate, no wound, no pool damage. This one is
// the mid-fight roster the SC-183 instruments were designed against, one row per state
// the SC-132 cluster distinguishes:
//   - Frodo: winded (34/80 ≤ half) WITH temp stamina (the bolted-on cap + the base-max
//     index mark that appears when temp widens the scale);
//   - Samwise: DYING (-12/90 — the wound growing leftward from the zero bulkhead);
//   - Orcs: mixed damage across the instance grid (healthy / winded / at-death's-door),
//     so the cell minis differ per cell; Troll winded;
//   - a minion SQUAD with a wounded shared pool, one DEAD minion (the cell that keeps
//     its textual DEAD readout and mounts no gauge) and a captain.
//
// SC-183 ROUND 2 additions, each because a round-2 surface is invisible without it:
//   - `has_taken_turn` on Frodo and on the Mordor Forces group — the turn-economy
//     candidates (§11) are ENTIRELY about the difference between "has gone" and "has
//     not", so a fixture where nobody has gone photographs none of them;
//   - real `conditions` on both heroes and on the selected orc — the WINDED/DYING chip
//     now sits on the conditions row, and a chip beside an EMPTY row would not show the
//     thing under review (does the word crowd the icons?);
//   - `actions` part-spent on Frodo — the action pips' pressed state is half of what the
//     candidates are being judged on.
//
// SC-572: Goblin #4 carries a (coloured) condition so the minion pool modal's host-leak sweep mounts a
// `.condition-icon` button. It must stay on #4: #1 is the default-selected instance, so a condition there
// would draw in the tracker's detail row and move the frozen `initiative-fight*` print PNGs.
const initiativeFight = `heroes:
  - name: "Frodo Baggins"
    max_stamina: 80
    current_stamina: 34
    temp_stamina: 10
    image: "images/frodo.png"
    has_taken_turn: true
    conditions:
      - key: "slowed"
      - key: "frightened"
    actions:
      main: true
      maneuver: false
      move: true
      triggered: false
  - name: "Samwise Gamgee"
    max_stamina: 90
    current_stamina: -12
    image: "images/sam.png"
    conditions:
      - key: "prone"
enemy_groups:
  - name: "Mordor Forces"
    has_taken_turn: true
    creatures:
      - name: "Orc"
        max_stamina: 40
        amount: 3
        image: "images/orc.png"
        instances:
          - id: 1
            current_stamina: 36
            conditions:
              - key: "grabbed"
          - id: 2
            current_stamina: 17
          - id: 3
            current_stamina: 4
      - name: "Troll"
        max_stamina: 150
        amount: 1
        image: "images/troll.png"
        instances:
          - id: 1
            current_stamina: 70
  - name: "Goblin Squad"
    is_squad: true
    minion_stamina_pool: 9
    creatures:
      - name: "Goblin"
        max_stamina: 4
        amount: 5
        squad_role: minion
        instances:
          - id: 1
          - id: 2
            isDead: true
          - id: 3
          - id: 4
            conditions:
              - key: "bleeding"
                color: "crimson"
          - id: 5
      - name: "Goblin Captain"
        max_stamina: 40
        amount: 1
        squad_role: captain
        instances:
          - id: 1
            current_stamina: 18
round: 3
malice:
  value: 7
`;

// SC-377 — a NAMED encounter: the mid-fight `fight` fixture under an authored `name:`. Long
// enough to wrap in a 300px sidebar leaf (see the `initiative-named-narrow` NARROW_SHOTS entry).
const initiativeNamed = `name: "Ambush at the Ford of Bruinen, Crossing Guard Edition"\n` + initiativeFight;

// SC-183 round 3 — a FULL ROSTER, which is the only scale the turn indicator can
// honestly be judged at. Scott's stated goal for it is "to quickly and easily see who
// has taken their turn within a round at a glance"; a two-hero fixture cannot show
// whether a mark is scannable down a column, so this one is five heroes with three
// spent and two still to go, deliberately NOT alternating (2 gone, 1 to go, 1 gone,
// 1 to go) so the eye has to find the pattern rather than being handed it. Mixed
// stamina states ride along so the rebalanced row composition is visible at every
// state in one shot. Harness-local, new names — cannot collide with a frozen shot.
const initiativeRoster = `heroes:
  - name: "Frodo Baggins"
    max_stamina: 80
    current_stamina: 34
    temp_stamina: 10
    image: "portraits/1.svg"
    has_taken_turn: true
    conditions:
      - key: "slowed"
    actions:
      main: true
      maneuver: false
      move: true
      triggered: false
  - name: "Samwise Gamgee"
    max_stamina: 90
    current_stamina: -12
    image: "portraits/2.svg"
    has_taken_turn: true
    conditions:
      - key: "prone"
  - name: "Meriadoc Brandybuck"
    max_stamina: 72
    current_stamina: 72
    image: "portraits/3.svg"
  - name: "Peregrin Took"
    max_stamina: 68
    current_stamina: 51
    image: "portraits/4.svg"
    has_taken_turn: true
    actions:
      main: true
      maneuver: true
      move: false
      triggered: false
  - name: "Aragorn son of Arathorn"
    max_stamina: 120
    current_stamina: 44
    image: "portraits/5.svg"
enemy_groups:
  - name: "Mordor Forces"
    has_taken_turn: true
    creatures:
      - name: "Orc"
        max_stamina: 40
        amount: 3
        image: "portraits/6.svg"
        instances:
          - id: 1
            current_stamina: 36
          - id: 2
            current_stamina: 17
          - id: 3
            current_stamina: 4
round: 3
malice:
  value: 7
`;

// SC-183 round 3 / GH #67 — TWO MINION SQUADS IN ONE GROUP, the Delian Tomb W1 shape the
// issue is filed on ("Four flows of the river (minion squad)" twice, in group 3). Before
// this round `parse` rejected this outright (a squad group was capped at two creatures
// and one minion type), so no fixture could exist. It also carries the two creatures the
// change-captain affordance needs: a captain attached to the first squad by `captain_of`,
// and an `attached` creature — a promotable candidate with no squad of its own.
const initiativeSquads = `heroes:
  - name: "Frodo Baggins"
    max_stamina: 80
    current_stamina: 62
    image: "portraits/1.svg"
enemy_groups:
  - name: "Water Wolves"
    is_squad: true
    creatures:
      - name: "Flow of the River"
        max_stamina: 6
        amount: 4
        image: "portraits/1.svg"
        squad_role: minion
        minion_stamina_pool: 15
        actions:
          move: true
          main: false
          maneuver: true
          second_move: false
          triggered: false
        instances:
          - id: 1
          - id: 2
          - id: 3
          - id: 4
      - name: "Sudden Downpour"
        max_stamina: 6
        amount: 4
        image: "portraits/2.svg"
        squad_role: minion
        minion_stamina_pool: 24
        instances:
          - id: 1
          - id: 2
          - id: 3
          - id: 4
      - name: "Essence of Change"
        max_stamina: 90
        amount: 1
        image: "portraits/6.svg"
        squad_role: captain
        captain_of: "Flow of the River"
        instances:
          - id: 1
            current_stamina: 71
      - name: "Water Wierd"
        max_stamina: 45
        amount: 1
        image: "portraits/3.svg"
        squad_role: attached
        instances:
          - id: 1
            current_stamina: 45
round: 2
malice:
  value: 4
`;

// SC-195 — a captained squad with an ACTIVE "With Captain" Stamina bonus (Hobgoblin
// Recruit, the corpus's own example: 9 Stamina, "+4 bonus to Stamina" — Draw Steel
// Monsters:12653). D2: the pool numbers already fold the bonus in silently — 65/78 (13)
// is CORRECT, not 65/54 (9) — and the captain badge's WORD is where the "why" lives
// ("Captain +4 Sta"). One minion's worth of damage taken (78 - 65 = 13) so the bar shows
// a real fill, not a full-health squad. `selectedInstanceKey` opens the detail row on the
// CAPTAIN by default (rather than the group's usual first-instance default, the minion),
// so this one fixture also documents the full un-truncated badge word — the roster
// cell's own copy of that word is narrower than "Captain +4 Sta" and ellipsizes.
const initiativeCaptainBonus = `heroes:
  - name: "Frodo Baggins"
    max_stamina: 80
    current_stamina: 62
    image: "portraits/1.svg"
enemy_groups:
  - name: "Hobgoblin Squad"
    is_squad: true
    selectedInstanceKey: "1-1"
    creatures:
      - name: "Hobgoblin Recruit"
        max_stamina: 9
        amount: 6
        image: "portraits/2.svg"
        squad_role: minion
        with_captain_stamina: 4
        minion_stamina_pool: 65
        minion_stamina_pool_max: 78
        captain_bonus_active: true
        instances:
          - id: 1
          - id: 2
          - id: 3
          - id: 4
          - id: 5
          - id: 6
      - name: "Hobgoblin Captain"
        max_stamina: 30
        amount: 1
        image: "portraits/6.svg"
        squad_role: captain
        instances:
          - id: 1
            current_stamina: 22
round: 1
malice:
  value: 3
`;

// SC-393 -- the initiative tracker's two explicit states for a Stamina it does not have, and the rows it refuses. All four fixtures
// resolve bare-path statblock NOTES seeded by the `statblocks` harness mode (HARNESS_STATBLOCKS, below), shaped like the compendium's own
// notes (`stamina: = yours`, `metadata.scc`).
//   not-set        a beastheart companion and a summoner champion under HEROES: "Stamina not set", the badge quotes the statblock, an empty
//                  grey bar, a Set max Stamina button; Kaela, beside them, is an ordinary hero with a number;
//   not-set-live   the same companion AFTER Set max Stamina (the note then carries `max_stamina: 40`): a live row;
//   refused-companion / refused-minion   a beastheart companion, and a summoner's minion squad, wrongly listed under ENEMY GROUPS: their
//                  rows name them and say why not, with no controls, while the goblins beside them run as usual;
//   rival-squad    the Rival Summoner's `6 | 6 | 6` Ceaseless Mournlings x 3: read as 6 per minion, a pool of 18.
const initiativeNotSet = `heroes:
  - name: "Kaela"
    max_stamina: 40
    current_stamina: 31
  - statblock: Wolf
  - statblock: Aspect
enemy_groups:
  - name: "Goblin Gang"
    creatures:
      - name: "Goblin"
        max_stamina: 10
        amount: 2
malice:
  value: 2
`;
const initiativeNotSetLive = `heroes:
  - name: "Kaela"
    max_stamina: 40
    current_stamina: 31
  - statblock: Wolf
    max_stamina: 40
    current_stamina: 40
enemy_groups:
  - name: "Goblin Gang"
    creatures:
      - name: "Goblin"
        max_stamina: 10
        amount: 2
malice:
  value: 2
`;
const initiativeRefusedCompanion = `heroes:
  - name: "Kaela"
    max_stamina: 40
    current_stamina: 31
enemy_groups:
  - name: "Wolf"
    creatures:
      - statblock: Wolf
        amount: 1
  - name: "Goblin Gang"
    creatures:
      - name: "Goblin"
        max_stamina: 10
        amount: 3
malice:
  value: 2
`;
const initiativeRefusedMinion = `heroes:
  - name: "Kaela"
    max_stamina: 40
    current_stamina: 31
enemy_groups:
  - name: "Gorrre"
    is_squad: true
    creatures:
      - statblock: Gorrre
        amount: 3
        squad_role: minion
  - name: "Goblin Gang"
    creatures:
      - name: "Goblin"
        max_stamina: 10
        amount: 3
malice:
  value: 2
`;
const initiativeRivalSquad = `heroes:
  - name: "Kaela"
    max_stamina: 40
    current_stamina: 31
enemy_groups:
  - name: "Rival's Echoes"
    is_squad: true
    creatures:
      - statblock: Mournling
        amount: 3
        squad_role: minion
malice:
  value: 4
`;

// SC-202 r3 fix round (HIGH-1) — a real gallery node for `.dse-md-inline > ul`
// (`renderFeature.ts`'s `md()` helper wraps EVERY markdown-rendered feature section body in
// this class): the Effect field's own markdown carries a two-bullet list, which no fixture
// anywhere rendered before this round, so the review's own HIGH-1 finding (this block's own
// re-grounding anchor used to silently restore a 1em margin `.dse-md-inline > ul`'s
// deliberate `margin-block: 0` design zeroed out) had nothing to be shot against. Harness-
// local literal (same convention as `featureVillain` above), not an edit to the frozen D9
// example.
const featureEffectList = `type: feature
feature_type: ability
name: Coverage Strike
keywords:
  - Attack
  - Weapon
usage: Main action
distance: Melee 1
target: One creature
effects:
  - name: Effect
    effect: |-
      Choose one:

      - Deal damage equal to your Might score.
      - Push the target 2 squares.
`;

// SC-202 r3 fix round (MED-3) — shaped like the real shipped
// `data-unified/en/unified/md-dse/title/fleet-admiral.md:24-29` (the review's own Item 11
// find: a nested list IS live in shipped content, through `titleLayout`'s
// `useSourceBody: true`) — a top-level bullet whose own sub-items are a NESTED `<ul>`, the
// shape no fixture anywhere rendered before this round. Harness-local literal, not an edit
// to the frozen D9 `title` example (`titleDefault`).
const titleNested = `content: |-
    *Your mastery over the weather is total.*

    - **Weather Wizard.** Once per session, you can call upon one of the following effects for up to 1 hour:
      - *Calm* — the wind stills and the sky clears.
      - *Fog* — a heavy mist reduces visibility to 2 squares.
      - *High Winds* — ranged attacks beyond short range take a bane.
      - *Light Winds* — a favorable breeze speeds sailing and flight.
      - *Storm* — driving rain and lightning make the area difficult terrain.
echelon: "4"
name: Weather Wizard
scc: mcdm.heroes.v1/title/weather-wizard
type: title
`;

// SC-202 r3 fix round (MED-4) — shaped like the real shipped
// `data-unified/en/unified/md-dse/treasure/leveled/weapon/scorpion-tails.md:42` (the
// review's own Item 11 find: a bare "---" thematic break IS live in shipped content,
// through `treasureLayout`'s `useSourceBody: true`) — a bare markdown `<hr>` between two
// paragraphs, the shape no fixture anywhere rendered before this round. Harness-local
// literal, not an edit to the frozen D9 `treasure` example (`treasureDefault`).
const treasureHr = `content: |-
    *A pair of enchanted twin blades, each ending in a barbed, scorpion-like tip.*

    **Effect:** While wielding both blades, your attacks deal an extra 2 damage.

    ---

    **Scorpion Tail (2nd Echelon):** Once per turn when you hit with both blades, the target is grabbed.
echelon: "1"
name: Scorpion Tails
scc: mcdm.heroes.v1/treasure.leveled.weapon/scorpion-tails
treasure_type: weapon
type: treasure
`;

// SC-202 r4 — the ONLY combination no existing fixture carries: a real heading + `**bold**`/
// `*italic*` + a classed `.internal-link` + a classed `.external-link`, all inside one
// plugin body. Perk's OWN default already has a real h6 + `**bold**` + an UNCLASSED
// scc-link (`src/elements/display/perk/example.yaml`) — this fixture deliberately does NOT
// duplicate that; it exists only to reach `.internal-link`/`.external-link`, which the
// corpus never naturally produces in the harness (see the styles-source.css block's own
// "the harness never wires a real SccAnchorResolver" note) — literal HTML anchors carrying
// every CLASS/ATTRIBUTE `rewriteSccAnchors` (src/refs/rewriteSccAnchors.ts) actually sets
// (fix round, independent review LOW-3 — `class="external-link ds-scc-web"` +
// `target="_blank"` + `rel="noopener"` + `data-scc` for the web branch,
// `class="internal-link"` + `data-scc` + `rel="noopener"` for the vault branch), not a
// stand-in shape. The one thing NOT reproduced is the internal link's real `href`/
// `data-href` value (a genuine vault linkpath, which only a real resolver can compute) —
// `href="#"` stays a harness-local placeholder; nothing this round samples selects on it.
// `rule` (`genericCard()`'s whole-raw-string body, no `content:`
// key) was tried FIRST and rejected: a bare top-level YAML scalar treats any `#`-led line as
// a COMMENT (`parseYaml`'s own `yaml` package, verified against the real parser, not
// assumed) — stripping a `#`/`##`/`### ` heading line entirely and, worse, collapsing the
// remaining text to a single-line scalar that `detectWholeBlockRef`'s own bare-code-sugar
// rule then treats as a WHOLE-BLOCK REFERENCE, mounting `RefUnwrapView`'s "Compendium not
// installed" degrade instead of the card at all. `perk` has a real `content: |-` YAML KEY
// wrapping a literal block scalar, which does not interpret `#` as a comment — the correct,
// tested vehicle. Harness-local literal, new fixture id (`perk/links`), not an edit to the
// frozen D9 `perk` example.
const perkLinks = `content: |-
    An envoy's oath binds them to your service.

    ## Envoy's Charge

    The bond is **permanent** unless *both* parties agree to end it. See <a href="https://steelcompendium.io/scc/mcdm.heroes.v1/rule.general/supernatural/" class="external-link ds-scc-web" target="_blank" rel="noopener" data-scc="mcdm.heroes.v1/rule.general/supernatural">the Steel Compendium's own entry</a> for the supernatural trait, or your own <a href="#" class="internal-link" data-href="rule/adjacent" data-scc="mcdm.heroes.v1/rule/adjacent" rel="noopener">campaign notes on envoys</a> for house rules.
flavor: An envoy's oath binds them to your service.
name: Envoy's Charge
scc: mcdm.heroes.v1/perk/envoys-charge
type: perk
`;

// SC-318 r1 survey side finding LOW (folded): no fixture anywhere renders h1-h6 in one card
// body, or the blockquote-h6 ability-header shape 20 shipped complication/title/treasure
// files use (r1 survey Q1/Q2). `perk`'s `content: |-` literal-block-scalar key is the same
// safe vehicle `perkLinks` above uses — a bare top-level YAML scalar would treat a leading
// `#` as a COMMENT (see that fixture's own comment) — so this is a new `perk` fixture, not
// an edit to the frozen D9 example. The h1 leads with a paragraph before it (exercises
// GROUP 1's adjacency margin-top bump, SC-318 round 2); h2-h6 follow directly on each
// other's heels (exercises the UNconditional 1-body-em base case instead). The blockquote
// h6 restates the real shipped shape (`> ###### <name>`, e.g.
// title/arena-fighter's/treasure/scorpion-tails' ability headers).
const perkHeadings = `content: |-
    A ladder of every heading level, in one card body, for SC-318's own fixture coverage.

    # Heading One

    ## Heading Two
    ### Heading Three
    #### Heading Four
    ##### Heading Five
    ###### Heading Six

    > ###### Ability Header
    > A blockquote-h6 ability header, the shape complication/title/treasure ship.
flavor: An h1-h6 ladder in one card body, plus a blockquote-h6 ability header.
name: Heading Ladder
scc: mcdm.heroes.v1/perk/heading-ladder
type: perk
`;

export const FIXTURES: Record<string, Record<string, string>> = {
	ancestry: { default: ancestryDefault },
	career: { default: careerDefault },
	characteristics: { default: characteristicsDefault },
	class: { default: classDefault },
	complication: { default: complicationDefault },
	condition: {
		default: conditionDefault,
		// SC-362 — the same card reached by reference; see FIXTURE_COMPENDIUM / HARNESS_COMPENDIUM.
		'by-scc': 'scc.v1:mcdm.heroes.v1/condition/bleeding',
	},
	conditions: { default: conditionsDefault },
	counter: { default: counterDefault },
	culture: { default: cultureDefault },
	encounter: { default: encounterDefault, collapsed: encounterCollapsed },
	feature: {
		default: featureDefault,
		spend: featureSpend,
		villain: featureVillain,
		collapsed: featureCollapsed,
		list: featureEffectList,
		'trait-provenance': featureTraitProvenance,
		'ability-provenance': featureAbilityProvenance,
	},
	featureblock: {
		default: featureblockDefault,
		advancement: featureblockAdvancement,
		stats: featureblockStats,
	},
	hero: { default: heroDefault, sparse: heroSparse, collapsed: heroCollapsed },
	'hero-tokens': { default: tokensDefault },
	'heroic-resource': { default: resourceDefault },
	// SC-128 variant note — the site ships TWO ◆ rules and this fixture covers ONE of them
	// by design, because only one of them is a standalone rule:
	//   variant 1 ORNATE (fading lines + two seed dots + haloed 9px ◆, site `.md-typeset hr`)
	//     → THIS fixture. `horizontal-rule--steel-{dark,light}.png` are its permanent shots.
	//   variant 2 PLAIN (the same 9px ◆ seated on a solid 1px line, no dots, no fade, site
	//     `.sb__head::after` + the band's border-bottom) → NOT a standalone element anywhere.
	//     It is the statblock head band's bottom edge, shipped by SC-103, and its permanent
	//     coverage is `statblock--*` (and the featureblock twin's `featureblock--*`).
	// The element takes no config (definition.ts `parse: () => undefined`), so there is no
	// second fixture to add here — a variant-2 entry would render an identical DOM.
	'horizontal-rule': { default: horizontalRuleDefault },
	initiative: {
		default: initiativeDefault,
		'no-images': initiativeNoImages,
		controls: initiativeControls,
		fight: initiativeFight,
		named: initiativeNamed,
		roster: initiativeRoster,
		squads: initiativeSquads,
		'captain-bonus': initiativeCaptainBonus,
		'not-set': initiativeNotSet,
		'not-set-live': initiativeNotSetLive,
		'refused-companion': initiativeRefusedCompanion,
		'refused-minion': initiativeRefusedMinion,
		'rival-squad': initiativeRivalSquad,
	},
	kit: { default: kitDefault, collapsed: kitCollapsed },
	montage: {
		default: montageDefault,
		mid: montageMid,
		done: montageDone,
		failed: montageFailed,
		'old-shape': montageOldShape,
	},
	negotiation: { default: negotiationDefault, checked: negotiationChecked, ended: negotiationEnded },
	party: { default: partyDefault },
	perk: { default: perkDefault, links: perkLinks, headings: perkHeadings },
	project: { default: projectDefault },
	roll: { default: rollDefault },
	rule: {
		default: ruleDefault,
		// SC-362 — the opportunity-attack rule reached by reference (the body of `default` is
		// byte-identical to this note's); adds the SC-272 eyebrow "Combat" and the real title.
		'by-scc': 'scc.v1:mcdm.heroes.v1/rule.combat/opportunity-attack',
	},
	skills: {
		default: skillsDefault,
		'hero-picks': skillsHeroPicks,
		// SC-182: the shipped `style:` layouts (capture ids `skills-ledger--*` /
		// `skills-chips--*` stay stable with the round-1 review shots) + their
		// hidden-unowned twins.
		ledger: skillsLedger,
		chips: skillsChips,
		'ledger-hidden': skillsLedgerHidden,
		'chips-hidden': skillsChipsHidden,
	},
	'stamina-bar': {
		default: staminaBarDefault,
		recoveries: staminaBarRecoveries,
		winded: staminaBarWinded,
		dying: staminaBarDying,
		collapsed: staminaBarCollapsed,
		'collapse-default': staminaBarCollapseDefault,
		'not-collapsible': staminaBarNotCollapsible,
	},
	statblock: {
		default: statblockDefault,
		'villain-corpus': statblockVillainCorpus,
		'roleless-corpus': statblockRolelessCorpus,
		'companion-corpus': statblockCompanionCorpus,
		// SC-146 FIX ROUND 1, I3 — see the block comment above FIXTURES.
		'stats-ledger': statblockStatsLedger,
		'stats-gridc': statblockStatsGridc,
		'featstyle-flat': statblockFeatstyleFlat,
		'columns-wide': statblockColumnsWide,
		'with-captain': statblockWithCaptain,
		collapsed: statblockCollapsed,
	},
	surges: { default: surgesDefault },
	title: { default: titleDefault, nested: titleNested },
	treasure: { default: treasureDefault, hr: treasureHr },
	'values-row': { default: valuesRowDefault },
	// SC-391 -- the internal prose family (`ds-prose`), LAST so no gallery section above it
	// moves (the host-leak sweeps tag the first node of each kind in DOM order). `default` is
	// the inline body; every other fixture is one prose type reached BY SCC CODE, the way
	// `ds-scc` renders it (shots `prose-<fixture>--*`). `chapter` is the compact card,
	// `chapter-empty` the title-only one.
	prose: {
		default: proseDefault,
		skill: 'scc.v1:mcdm.heroes.v1/skill.crafting/alchemy',
		'skill-group': 'scc.v1:mcdm.heroes.v1/skill.group/crafting',
		monster: 'scc.v1:mcdm.monsters.v1/monster.group/goblin',
		saint: 'scc.v1:mcdm.heroes.v1/religion.saint/atossa-the-shepherd',
		god: 'scc.v1:mcdm.heroes.v1/religion.god/adun',
		chapter: 'scc.v1:mcdm.heroes.v1/chapter/combat',
		'chapter-empty': 'scc.v1:mcdm.summoner.v1/chapter/the-summoner-class',
		project: 'scc.v1:mcdm.heroes.v1/project/build-airship',
		movement: 'scc.v1:mcdm.heroes.v1/movement/climb-or-swim',
		negotiation: 'scc.v1:mcdm.heroes.v1/negotiation/discovery',
	},
};

export interface HarnessParams {
	element?: string;
	fixture: string;
	theme: DseThemeId;
	bg: 'dark' | 'light';
	print: boolean;
	readonly: boolean;
	gallery: boolean;
	/** SC-142 phase 2a: a gallery of just these element ids, in this order (`gallery=a,b,c`
	 *  rather than `gallery=1`). Used by the docs camera for the README's montage image —
	 *  the full 40-element gallery is 24 000 px tall, which is review evidence, not a
	 *  picture anyone puts at the top of a README. `gallery=1` is unchanged (every id), so
	 *  the F4 sweep's frozen `gallery--steel-*` shots cannot move. */
	galleryIds?: string[];
	/** SC-512 / SC-513 / SC-527: extra sections appended AFTER every gallery section, wire format
	 *  `element:fixture,element:fixture` (e.g. `galleryExtra=roll`). Only the host-leak sweeps send it
	 *  (button, input, checkbox and prose; no capture does). SC-512: a SECOND `ds-roll` strip whose
	 *  modifier the sweep changes with a real click, so the roll Reset is compared while enabled (the
	 *  gallery's first strip stays at its authored values, its Reset disabled). SC-513: `feature`,
	 *  `featureblock`, `statblock` and the gate-only `hero:probe-inline-abilities`, whose click-created
	 *  controls (ability roll strips, hero ability bodies) the sweeps mount by real click. SC-527 (button
	 *  sweep only): six more sections, `initiative,negotiation,negotiation,montage,montage,hero` (ids may
	 *  repeat), appended last, which the sweep clicks into states a control kind reaches only after a click
	 *  (pressed / spent / armed / disabled); it addresses them by `data-dse-harness-index`. Absent on every
	 *  capture URL, so `gallery=1` - and the `gallery--steel-*` shots - mount exactly the sections they
	 *  always did. Each extra section carries `data-dse-harness-extra="<element>"` (an attribute no CSS
	 *  keys on) so the sweep can address it. */
	galleryExtra?: { element: string; fixture: string }[];
	/** SC-121 Batch 4: constrain #mount to this many CSS px (narrow-width coverage). */
	width?: number;
	/**
	 * SC-160: turn #mount into a fixed-height SCROLL CONTAINER `scroll` CSS px tall and
	 * scroll it to `scrollTo` before the shot.
	 *
	 * The sticky mini-header is the first surface in this repo whose whole behaviour is
	 * "what happens once you have scrolled", and the harness had no way to express that:
	 * the page is one long document and every capture is an element screenshot of #mount
	 * at rest. Making #mount itself the scroller is the smallest honest version — it is a
	 * REAL scroll container, so `position: sticky` resolves against it exactly as it
	 * resolves against Obsidian's preview scroller or a sidebar leaf, and the element
	 * screenshot of a fixed-height clipped box captures precisely the scrolled view. No
	 * faked state, no attribute stamped by the camera.
	 */
	scroll?: number;
	/** SC-160: how far to scroll that container before the shot (0 = the unscrolled twin). */
	scrollTo?: number;
	/** SC-411: `experimental=0` switches the 7.0.0 release gate OFF for this mount, so the
	 *  deferred chrome (the "Pin to sidebar" item) is absent from a docs GIF's hover/focus
	 *  frames. Absent = the harness default (ON), so no `npm run shots` capture moves. */
	experimental?: boolean;
	/** SC-123: preference values to apply BEFORE the mount (pref-variant coverage).
	 *  Wire format is the compact `key:value,key:value` of the `prefs` query param. */
	prefs?: Record<string, string>;
	/** SC-169: mount several elements in a column, NO gallery headings — the only way to
	 *  photograph the menu panel of one element overlapping the element above it. Wire
	 *  format `element:fixture,element:fixture`. */
	stack?: { element: string; fixture: string }[];
	/** SC-169: padding (CSS px) around #mount. The chrome panel is positioned ABOVE the
	 *  element's top edge, so without breathing room the `#mount` locator screenshot
	 *  clips it right off the frame. */
	pad?: number;
	/** SC-169: force the `Platform.isMobile` branch of the chrome (always-visible panel +
	 *  reserved top space) without a mobile Obsidian. */
	mobile?: boolean;
	/**
	 * SC-169 round 3: after everything has mounted, CLICK each element's collapse control.
	 *
	 * The rollout put the panel on thirty-one elements, and photographing a collapsed one
	 * used to require its own `collapsed: true` fixture — thirty-one near-duplicate fixture
	 * constants for one line of output each. This does it from the camera instead, and it
	 * does it by driving the REAL control rather than stamping `data-dse-collapsed` on the
	 * root: a shot taken this way proves the toggle works, not merely that the CSS for the
	 * attribute exists. (The authored-`collapsed:` path keeps its own fixtures — that is a
	 * different claim, about the YAML key, and it is worth its own pictures.)
	 */
	collapse?: boolean;
	/**
	 * SC-202 r6b — turn Obsidian's real, pinned `app.css` ON for this navigation (the
	 * `#dse-obsidian-app-css` link in index.html, disabled by default) and reproduce the
	 * real DOM chain around `#mount` (`wrapMountInMarkdownRendered`'s ancestor, promoted
	 * here from a sweep-only helper to the page's own default behaviour — see
	 * `applyRealObsidianCascade` below).
	 *
	 * Optional and defaulting to `false` so every existing `HarnessParams` literal
	 * (tests, the other cameras) keeps compiling unchanged. `shoot.mjs`'s `snap()` sets
	 * `sheet=1` for the screen (dark/light) combos AND the print-preview twin (SC-202 r6c:
	 * "the print preview inside the app" IS a screen-media capture, per the ruling's option
	 * C) — never for realprint, which forces the sheet on unconditionally itself, in
	 * `applyRealPrintCascade`, regardless of this flag (real paper is never optional about
	 * it). The six host-leak sweeps (+ the token-override probe) also request it on their
	 * own navigation, then flip `#dse-obsidian-app-css`'s own `.disabled` themselves via
	 * `page.evaluate` for their bare-vs-host comparison — see shoot.mjs's own comments.
	 */
	sheet?: boolean;
	/**
	 * SC-422 — mount one of the plugin's CHROME surfaces (the Compendium search modal rows, the
	 * settings preview caption, the sidebar header / empty message) through its real production
	 * code instead of an element. Only the `text scale OK` gate in shoot.mjs requests it; it is
	 * never in the shot manifest, so no PNG and no frozen byte exists for it.
	 */
	surface?: string;
}

/** SC-123: `kwUsage:text,sbCharBox:on` → `{ kwUsage: 'text', sbCharBox: 'on' }`.
 *  Deliberately string-only: every pref a shot needs to vary is an `attr`-bearing
 *  enum whose values are strings, and keeping the wire format flat keeps the shot
 *  URL readable in a failure message. */
function parsePrefParam(raw: string | null): Record<string, string> | undefined {
	if (!raw) return undefined;
	const out: Record<string, string> = {};
	for (const part of raw.split(',')) {
		const at = part.indexOf(':');
		if (at <= 0) continue;
		out[part.slice(0, at).trim()] = part.slice(at + 1).trim();
	}
	return Object.keys(out).length > 0 ? out : undefined;
}

/** SC-169: `statblock:default,hero:collapsed` → [{element,fixture},…]. A bare `element`
 *  with no colon means the `default` fixture. */
function parseStackParam(raw: string | null): { element: string; fixture: string }[] | undefined {
	if (!raw) return undefined;
	const out = raw
		.split(',')
		.map((part) => part.trim())
		.filter(Boolean)
		.map((part) => {
			const at = part.indexOf(':');
			return at < 0
				? { element: part, fixture: 'default' }
				: { element: part.slice(0, at).trim(), fixture: part.slice(at + 1).trim() };
		});
	return out.length > 0 ? out : undefined;
}

/**
 * The theme ids this harness can actually RENDER. Steel is the only one the plugin
 * registers a value layer for; a snippet id (the DseThemeId union is still open, D3 §6)
 * would need its own stylesheet, which the harness never loads — it would stamp
 * data-dse-theme="<id>", match no rule, and quietly shoot the unscoped base.
 *
 * SC-144 review F1: the first cut of this coercion passed any non-empty value straight
 * through while the comment claimed it clamped, so `?theme=legacy` still produced a
 * legacy-stamped root long after the theme was removed. This file's whole job is to stop
 * the camera silently shooting the wrong look, so the clamp is real now: an unrecognised
 * (or retired) id resolves to the default rather than being honoured.
 */
const RENDERABLE_THEMES: readonly DseThemeId[] = ['steel'];

function coerceTheme(raw: string | null): DseThemeId {
	return raw !== null && RENDERABLE_THEMES.includes(raw) ? raw : DEFAULT_THEME_ID;
}

export function parseParams(search: string): HarnessParams {
	const q = new URLSearchParams(search);
	const width = Number(q.get('width'));
	const scroll = Number(q.get('scroll'));
	const scrollTo = Number(q.get('scrollTo'));
	const pad = Number(q.get('pad'));
	return {
		scroll: Number.isFinite(scroll) && scroll > 0 ? scroll : undefined,
		// 0 is a MEANINGFUL value here (the unscrolled twin), so this cannot use the
		// `> 0 ? … : undefined` shape the width/scroll clamps use.
		scrollTo: Number.isFinite(scrollTo) && scrollTo >= 0 ? scrollTo : undefined,
		element: q.get('element') ?? undefined,
		fixture: q.get('fixture') ?? 'default',
		// SC-144: the `theme` param is still ACCEPTED (the camera keeps sending
		// `theme=steel`) but it can no longer select a different look — see coerceTheme.
		theme: coerceTheme(q.get('theme')),
		bg: q.get('bg') === 'light' ? 'light' : 'dark',
		print: q.get('print') === '1',
		readonly: q.get('readonly') === '1',
		gallery: (q.get('gallery') ?? '') !== '',
		// `gallery=1` keeps its exact meaning (all ids, unfiltered); anything else is a
		// comma-separated subset. Unknown ids are dropped by the FIXTURES lookup below.
		galleryIds:
			(q.get('gallery') ?? '1') === '1'
				? undefined
				: (q.get('gallery') ?? '')
						.split(',')
						.map((s) => s.trim())
						.filter(Boolean),
		galleryExtra: parseStackParam(q.get('galleryExtra')),
		width: Number.isFinite(width) && width > 0 ? width : undefined,
		prefs: parsePrefParam(q.get('prefs')),
		experimental: q.get('experimental') === '0' ? false : undefined,
		stack: parseStackParam(q.get('stack')),
		pad: Number.isFinite(pad) && pad > 0 ? pad : undefined,
		mobile: q.get('mobile') === '1',
		collapse: q.get('collapse') === '1',
		// SC-202 r6b: absent/anything-but-'1' means false — every pre-existing URL (the
		// print/realprint combos included) keeps the sheet off exactly as before.
		sheet: q.get('sheet') === '1',
		surface: q.get('surface') ?? undefined,
	};
}

/**
 * SC-121 Batch 4 (batch-3 review L-5): narrow-width captures. The harness page is a fixed
 * 900px viewport, so nothing in the sweep has ever rendered an element at the width of an
 * Obsidian SIDEBAR leaf (~300px) — where a wide markdown table or a multi-column row can
 * clip or collapse. Each entry re-shoots an existing element/fixture with #mount pinned to
 * `width`, under its own `id` so it never collides with the full-width golden. Declared on
 * the page (not in shoot.mjs) so the manifest stays the sweep's single source of truth.
 */
export const NARROW_SHOTS: { id: string; element: string; fixture: string; width: number }[] = [
	// The perk's "Familiar Statblock" is the plugin's only 5-column markdown pipe-table
	// (Batch 3 C-6 gave `table:not([class])` its baseline styling, incl. `overflow: hidden`
	// for the radius). 300px = Obsidian's default right-sidebar leaf width, the narrowest
	// place a reading-mode element realistically renders.
	{ id: 'perk-narrow', element: 'perk', fixture: 'default', width: 300 },
	// SC-132: the stamina cluster's RAIL form. The rail is not a separate design — it is
	// the standalone element's narrow form, selected by a container query on the element
	// root at 400px — so 300px (Obsidian's default right-sidebar leaf) is well inside it.
	// Without this entry the rail branch ships unshot.
	{ id: 'stamina-rail', element: 'stamina-bar', fixture: 'recoveries', width: 300 },
	// SC-132: the NARROWEST hero sheet this repo can produce. The sheet's grid gives
	// characteristics its 370px max-content and stamina the remainder, so 660px is where
	// the stamina region bottoms out at ~240px — the width the cluster's crest step-down
	// and the RECOVERIES eyebrow's stand-down were both measured against. The default
	// sweep shoots the sheet at 760px, which is the comfortable case.
	{ id: 'hero-narrow', element: 'hero', fixture: 'default', width: 660 },
	// SC-154 — encounter's 5-column roster table (Name/Role/Organization/Count/EV) had
	// NO narrow-width coverage at all before this fix: at 300px its natural content
	// width silently pushed Count/EV off the visible edge with no scroll affordance
	// (fixed: `.dse-enc__roster` now scrolls). This is the regression shot for that —
	// and for the root `padding: var(--dse-pad)` add, visible as the card content no
	// longer sitting flush against the mount edge at any width.
	{ id: 'encounter-narrow', element: 'encounter', fixture: 'default', width: 300 },
	// SC-154 — same padding regression coverage for the initiative tracker, plus (at
	// this width) the malice round-control buttons, which used to wrap their own TEXT
	// across 2-4 lines regardless of width (the `.dse-init__round`/`-reset`/`-advance`
	// fix below) — narrow is exactly where a leftover regression would be easiest to
	// miss since the sidebar-scoped override also touches this row.
	{ id: 'initiative-narrow', element: 'initiative', fixture: 'default', width: 300 },
	// SC-162 — the imageless-combatant fixture (shield/skull fallback glyphs) at the
	// width where the plugin's own narrow row-wrap (info stacks above stamina) is most
	// likely to crowd a 60px-square fallback the same way it used to crowd a real
	// portrait image.
	{ id: 'initiative-no-images-narrow', element: 'initiative', fixture: 'no-images', width: 300 },
	// SC-154 — the command bar's one-column branch (its @container query stacks the
	// grid below a 520px band), on the mid-fight `controls` fixture so the collapsed
	// log chip, the wrapped quick-add and the round buttons are all present. The
	// full-width bar is covered by the element sweep's `initiative-controls--*`.
	{ id: 'initiative-controls-narrow', element: 'initiative', fixture: 'controls', width: 300 },
	// SC-182 — the DEFAULT checklist at a sidebar leaf, on the realistic fixture: the
	// apples-to-apples "before" for the two styled narrow twins below (their full-width
	// "before" is the element sweep's own `skills-hero-picks--*`).
	{ id: 'skills-narrow', element: 'skills', fixture: 'hero-picks', width: 300 },
	// SC-182 round 2 — the two shipped `style:` layouts at the sidebar width (ids stable
	// with the round-1 review shots; the layouts became YAML fixtures when the hidden
	// review pref was deleted, so these moved from PREF_SHOTS to plain narrow entries).
	// The ledger's single-column branch and the chips' tighter wrap are both width
	// behaviours, which is exactly what this list exists to photograph.
	{ id: 'skills-ledger-narrow', element: 'skills', fixture: 'ledger', width: 300 },
	{ id: 'skills-chips-narrow', element: 'skills', fixture: 'chips', width: 300 },
	// SC-183 — the mid-fight stamina fixture at the two constrained widths the tracker
	// really renders at: 500px (a split-pane note — the width where the plate's identity
	// lane starts wrapping its action toggles) and 300px (the sidebar leaf). The
	// full-width plate is covered by the element sweep's `initiative-fight--*`.
	{ id: 'initiative-fight-500', element: 'initiative', fixture: 'fight', width: 500 },
	{ id: 'initiative-fight-narrow', element: 'initiative', fixture: 'fight', width: 300 },
	// SC-377 — the encounter title at sidebar width (a long name wraps; never overflows).
	{ id: 'initiative-named-narrow', element: 'initiative', fixture: 'named', width: 300 },
	// SC-183 round 3 — the LAYOUT REBALANCE evidence (Scott: "the hero portrait is too
	// small and the stamina bar is lower than it needs to be"), at the three widths the
	// tracker really renders at. `roster` is five heroes, so the rebalanced row rhythm is
	// judged as a column and not as one card; the full-width twin is the element sweep's
	// own `initiative-roster--*`.
	{ id: 'initiative-roster-500', element: 'initiative', fixture: 'roster', width: 500 },
	{ id: 'initiative-roster-narrow', element: 'initiative', fixture: 'roster', width: 300 },
	// SC-183 round 3 / GH #67 — the two-squad group at a split-pane width, where a group
	// that now holds four creature entries (two squads + a captain + an attached
	// candidate) is most likely to crowd its roster grid.
	{ id: 'initiative-squads-500', element: 'initiative', fixture: 'squads', width: 500 },
	// SC-191 slice 2 — the montage board's re-lay to one band per hero (`.dse-mt`'s own
	// `@container dse-mt (max-width: 420px)`, impl spec §A/§F), on the `mid` fixture so a
	// live board (past/current cells, a note mark, the outcome band's brink alert) is what
	// narrows rather than the empty `default` grid.
	{ id: 'montage-narrow', element: 'montage', fixture: 'mid', width: 300 },
	// SC-379 — the negotiation card at sidebar width: the Patience strip re-lays to label +
	// readout over a full-width rail of seals, the Interest rows tighten and the current row
	// stacks its "now" tag under the offer (`.dse-nt`'s own `@container dse-nt (max-width:
	// 420px)`). The `checked` fixture so the argument area shows pressed state too. NOTE the
	// sweep's 900x1200 viewport (shoot.mjs) crops element shots taller than 1200 CSS px — the
	// same truncation `montage-narrow` already has (SC-349 owns the harness fix) — so this
	// capture pins the standing region and the top of the argument area.
	{ id: 'negotiation-narrow', element: 'negotiation', fixture: 'checked', width: 300 },
	// SC-284 — `.dse-head`'s new narrow (stacked) form (§2.7 `@container dse-head`
	// regression coverage, beyond montage above): the DEFAULT statblock fixture fills
	// all three right-rail slots (Level/org-role/EV — statblockHeaderParts), the
	// consumer the ticket's "wraps one word per line" symptom was reported against
	// (SC-191's mocks had to hide the crest + both count chips by hand to compensate).
	// #356: also the shot of the two stat rows folded 3 + 2 (screen combos only; its print twins keep one row).
	{ id: 'statblock-narrow', element: 'statblock', fixture: 'default', width: 300 },
	// The `stats` featureblock fixture fills two right-rail slots (Level/EV) — a
	// SECOND, independent consumer whose head sits as a plain block child (not
	// montage/negotiation's flex-row `.dse-head` embedding), so the two entries
	// together cover both the `.dse-head`-is-a-block-child and
	// `.dse-head`-is-a-flex-item shapes at the narrow width.
	{ id: 'featureblock-narrow', element: 'featureblock', fixture: 'stats', width: 300 },
];

/**
 * SC-117 Batch 6 (catalog consumer #16): `.dse-pr__row[aria-checked='true']` never
 * renders in the sweep — negotiation's power-roll radiogroup (powerRollPanel's ONLY
 * `selectable: true` call site, ArgumentView.buildPowerRoll) only reaches a checked
 * state on real user selection; no `selected` prop exists to express it statically in a
 * fixture. Each entry re-shoots an existing element/fixture with a REAL click on
 * `click` (the production affordance — the row's own button) performed by shoot.mjs
 * between mount-done and the screenshot, under its own `id` so it never collides with
 * the resting golden. Declared on the page (not shoot.mjs), same convention as
 * NARROW_SHOTS.
 */
export const INTERACTION_SHOTS: {
	id: string;
	element: string;
	fixture: string;
	click: string;
	/** SC-191 slice 4 — a click that opens a `kit/managedModal` (`DseModal`) appends its
	 *  DOM to `document.body`, a SIBLING of `#mount`, not a descendant — the ordinary
	 *  `#mount`-only element screenshot every other interaction shot uses cannot capture
	 *  it. `fullPage: true` routes this one entry through `page.screenshot({fullPage:
	 *  true})` instead (shoot.mjs), the same branch `gallery` shots already use, so the
	 *  modal's own DOM is included. */
	fullPage?: boolean;
	/** SC-279 — further clicks fired in order AFTER `click` (a multi-step interaction: launch →
	 *  expand → adjust). Each is a Playwright selector; use `>> nth=0` where several match. */
	thenClicks?: string[];
	/** SC-279 — preferences applied to the harness PreferenceStore before mount (the PREF_SHOTS
	 *  wire format), for a state that exists only under a pref (e.g. `rollingEnabled`). */
	prefs?: Record<string, string>;
	/** SC-279 — narrow-axis width, routed exactly like NARROW_SHOTS' (e.g. the 300px sidebar leaf). */
	width?: number;
	/** SC-279 — pin `Math.random` (0.5 → each d10 is a 6) before the clicks, so a shot that ROLLS
	 *  is byte-stable run to run. Applied after load, so it never reaches a shot without the flag. */
	fixedDice?: boolean;
	/** SC-279 — screen combos only (dark/light). A click target that is `.dse-btn` (or lives in a
	 *  print-hidden strip) does not exist under print media, and Playwright's click throws
	 *  "Element is not visible" there. `fullPage` implies this already. */
	screenOnly?: boolean;
}[] = [
		// Selects the mid tier (12-16, data-tier="mid") — feature/statblock/featureblock/
		// kit's power-roll panels are all static (`selectable` defaults false), so
		// negotiation is the only element anywhere this state can be reached from. The
		// `button.` prefix is load-bearing: negotiation ALSO mounts a second, always-static
		// powerRollPanel (LearnMoreView's rules-text panel, a `<div>` row) with the same
		// `data-tier="mid"`, so an unscoped selector hits two elements.
		{
			id: 'negotiation-pr-checked',
			element: 'negotiation',
			fixture: 'default',
			click: "button.dse-pr__row[data-tier='mid']",
		},
		// SC-379 — appealing to the FIRST motivation chip (Higher Authority) proves the tier
		// rows recompute on the spot: the tiers must show the motivation table (0/+1/+1/+1
		// Interest) with no write echo, the chip pressed + checked, and the same-argument
		// modifier greyed with its "not while a Motivation is appealed to" why-hint. The
		// `button.` + `:first-of-type` pair picks the first chip of the Appeals row only.
		{
			id: 'negotiation-appeal',
			element: 'negotiation',
			fixture: 'default',
			click: "button.dse-nt__chip[data-kind='motivation']:first-of-type",
		},
		// SC-154 — the command bar's Malice-log drawer OPEN: the state that proves the
		// list drops onto its own full-width line UNDER the strip instead of displacing
		// the Malice column. Only reachable by a real toggle of the collapsible's
		// header (the kit button), same as a user's click.
		{
			id: 'initiative-log-open',
			element: 'initiative',
			fixture: 'controls',
			click: 'button.dse-init__malice-log-heading',
		},
		// SC-183 — a NON-DEFAULT creature selected: clicking Orc #3 (4/40, at death's
		// door) proves the detail row rebuild carries the stamina instrument (creature
		// coordinate model, no dying reserve), the selection ring on the clicked cell,
		// and the two staying in sync — the state the resting shot can never show
		// because the default selection is always the first instance.
		// (`data-instance-key` is only unique WITHIN a group — CB-6's own contract — so
		// the selector pins the first enemy group's entry too.)
		{
			id: 'initiative-cell-selected',
			element: 'initiative',
			fixture: 'fight',
			click: '.dse-init__group--enemies .dse-init__entry:first-of-type .dse-init__cell[data-instance-key="0-3"]',
		},
		// SC-191 slice 3 — the cheat-sheet strip PINNED open: both collapsibles default
		// closed, so the resting `montage-mid` shot never shows the flipped tier table, the
		// shipped badges, or the gold pip. `.dse-mt__strip` scopes the click to the strip's
		// OWN header (the guide panel mounts a second `.dse-collapse__header` on the same
		// page), same convention as negotiation-pr-checked's `button.` scoping prefix.
		{
			id: 'montage-strip-pinned',
			element: 'montage',
			fixture: 'mid',
			click: '.dse-mt__strip .dse-collapse__header',
		},
		// SC-191 slice 3 — the foot rules guide OPEN: the collapsed-by-default state (ledger
		// 2026-08-28) is the resting shot; this is the "check it once at the beginning"
		// state Scott asked for, with the strip left closed so the guide's un-deduped
		// "Each test" table (the full four-tier book table) is what the shot proves.
		{
			id: 'montage-guide-open',
			element: 'montage',
			fixture: 'mid',
			click: '.dse-mt__guide .dse-collapse__header',
		},
		// SC-191 slice 4 — the "Log an action…" sheet OPEN: the resting `montage-mid`
		// shot never shows the modal (spec §F). The bottom action row's own accent
		// button is the target — `mid` isn't complete (successes 5 < success_limit 6),
		// so the row renders. `fullPage` (see the type doc above): the sheet is a
		// `kit/managedModal`, appended to `document.body`, outside `#mount`.
		{
			id: 'montage-sheet-log',
			element: 'montage',
			fixture: 'mid',
			click: '.dse-mt__actionrow button[aria-label="Log an action…"]',
			fullPage: true,
		},
		// SC-279 — THE ROLL STRIP. The resting `roll` shot shows the collapsed row; these are the
		// states only a click reaches. All screen-only + fixed dice (the strip is print-hidden, and
		// a result card would otherwise differ run to run). Selectors are scoped to the strip's own
		// disclosure header (a ds-roll block has no other collapsible; a card has many).
		// ds-roll with "Modifiers" expanded: captions over each stepper, the worded net line, the
		// two labelled checkboxes, "Reset modifiers" (disabled — the authored seeds are in place).
		{
			id: 'roll-expanded',
			element: 'roll',
			fixture: 'default',
			click: '.dse-rollbar__mods > .dse-collapse__header',
			screenOnly: true,
			fixedDice: true,
		},
		// …and at the sidebar leaf width: fields flow one per line, Edges + Banes stay paired.
		{
			id: 'roll-expanded-narrow',
			element: 'roll',
			fixture: 'default',
			width: 300,
			click: '.dse-rollbar__mods > .dse-collapse__header',
			screenOnly: true,
			fixedDice: true,
		},
		// An ability card with rolling ON, after the FIRST click on the head dice icon: it rolls at
		// once and reveals the strip COLLAPSED beneath the result card.
		{
			id: 'feature-rolled',
			element: 'feature',
			fixture: 'default',
			prefs: { rollingEnabled: 'true' },
			click: '.dse-roll-btn >> nth=0',
			screenOnly: true,
			fixedDice: true,
		},
		// …then the Modifiers disclosure expanded.
		{
			id: 'feature-rolled-expanded',
			element: 'feature',
			fixture: 'default',
			prefs: { rollingEnabled: 'true' },
			click: '.dse-roll-btn >> nth=0',
			thenClicks: ['.dse-rollbar__mods > .dse-collapse__header >> nth=0'],
			screenOnly: true,
			fixedDice: true,
		},
		// …at the sidebar leaf width.
		{
			id: 'feature-rolled-expanded-narrow',
			element: 'feature',
			fixture: 'default',
			prefs: { rollingEnabled: 'true' },
			width: 300,
			click: '.dse-roll-btn >> nth=0',
			thenClicks: ['.dse-rollbar__mods > .dse-collapse__header >> nth=0'],
			screenOnly: true,
			fixedDice: true,
		},
		// …and with a modifier set: 1 edge + Skill checked, then rolled again with them. The
		// summary on the header and the net line both say it in words.
		{
			id: 'feature-rolled-modified',
			element: 'feature',
			fixture: 'default',
			prefs: { rollingEnabled: 'true' },
			click: '.dse-roll-btn >> nth=0',
			thenClicks: [
				'.dse-rollbar__mods > .dse-collapse__header >> nth=0',
				'.dse-rollbar button[aria-label="Increase Edges"] >> nth=0',
				'.dse-rollbar__check--skill >> nth=0',
				'.dse-rollbar button[aria-label="Roll"] >> nth=0',
			],
			screenOnly: true,
			fixedDice: true,
		},
	];

/**
 * SC-123: PREFERENCE-VARIANT captures. Every presentation preference before this
 * ticket was a CSS reflow of DOM the default sweep already photographed, so the
 * sweep never needed to vary one — but a preference nobody shoots is a preference
 * nobody reviews, and three of SC-123's ports (the characteristics split, the
 * boxed letter, the villain band) change the DOM itself. Each entry re-shoots an
 * existing element/fixture with `prefs` applied to the harness PreferenceStore
 * before mount, under its own `id` so it can never collide with — or overwrite —
 * the default-value golden the freeze baseline pins. Declared on the page (not in
 * shoot.mjs), same convention as NARROW_SHOTS / INTERACTION_SHOTS.
 *
 * One entry per NON-DEFAULT value of each new preference: the default value is
 * already the whole rest of the sweep.
 */
export const PREF_SHOTS: {
	id: string;
	element: string;
	fixture: string;
	/** Optional as of the SC-183 promotion round: a shot kept alive under its own id for
	 *  review-history continuity (e.g. `initiative-mark-seal`) after its preference was
	 *  promoted to unconditional and deleted has nothing left to vary. */
	prefs?: Record<string, string>;
	/** SC-183: optional narrow-axis override, routed through snap() exactly like
	 *  NARROW_SHOTS' width — a preference whose whole point is a layout needs its
	 *  narrow branch photographed under the same pref. */
	width?: number;
}[] = [
	// Keyword display (`kwUsage`) — the chip band's other three presentations.
	{ id: 'statblock-kwusage-text', element: 'statblock', fixture: 'default', prefs: { kwUsage: 'text' } },
	{ id: 'statblock-kwusage-grid', element: 'statblock', fixture: 'default', prefs: { kwUsage: 'grid' } },
	{ id: 'statblock-kwusage-ledger', element: 'statblock', fixture: 'default', prefs: { kwUsage: 'ledger' } },
	// Distance + target (`distTarget`) — the rail's other two.
	{ id: 'statblock-disttarget-text', element: 'statblock', fixture: 'default', prefs: { distTarget: 'text' } },
	{ id: 'statblock-disttarget-ledger', element: 'statblock', fixture: 'default', prefs: { distTarget: 'ledger' } },
	// Characteristics (`sbCharLine`/`sbCharBox`) — the three split-DOM shapes. The
	// fourth combination (two + onword) is the site's own quirk: identical to two +
	// on, so shooting it would pin a duplicate picture rather than a behaviour.
	{ id: 'statblock-charline-two', element: 'statblock', fixture: 'default', prefs: { sbCharLine: 'two' } },
	{ id: 'statblock-charbox-on', element: 'statblock', fixture: 'default', prefs: { sbCharBox: 'on' } },
	{ id: 'statblock-charbox-onword', element: 'statblock', fixture: 'default', prefs: { sbCharBox: 'onword' } },
	// Villain actions (`sbVillain`) — on the CORPUS-shaped fixture, the only one whose
	// villain actions carry the shape steel-etl really emits (see the import above).
	{
		id: 'statblock-villain-banded',
		element: 'statblock',
		fixture: 'villain-corpus',
		prefs: { sbVillain: 'banded' },
	},
	// Featureblock display — the option list on the three-option angulotl example, the
	// stat line on the (new) stats-bearing fixture above.
	{
		id: 'featureblock-featstyle-flat',
		element: 'featureblock',
		fixture: 'default',
		prefs: { fbFeatureStyle: 'flat' },
	},
	{
		id: 'featureblock-stats-ledger',
		element: 'featureblock',
		fixture: 'stats',
		prefs: { fbStats: 'ledger' },
	},
	// SC-145: `authoringControls` ("Show edit button on rendered blocks") had NO harness
	// coverage before this ticket — the default sweep always renders with it off, so the
	// generic reading-mode pencil (D9 Plan 15 Task 5, pipeline.ts) was never photographed
	// at all, in either its pre-fix (outside the card) or post-fix (inside the card)
	// shape. One entry per element family the fix touches: `complication` is Scott's own
	// bad-placement screenshot on the ticket (a DisplayCardView card — the pencil used to
	// land as a stray `root` sibling below `.dse-card`); `counter` is the
	// already-correct family (root itself is the card) — a non-regression witness;
	// `statblock` is the OTHER previously-broken family this audit found (nested
	// `.dse-sb`, not called out in the ticket's screenshots but the same bug);
	// `horizontal-rule` proves the `noAuthoringButton` opt-out renders NO pencil at all.
	{ id: 'complication-edit-btn', element: 'complication', fixture: 'default', prefs: { authoringControls: 'true' } },
	{ id: 'counter-edit-btn', element: 'counter', fixture: 'default', prefs: { authoringControls: 'true' } },
	{ id: 'statblock-edit-btn', element: 'statblock', fixture: 'default', prefs: { authoringControls: 'true' } },
	{
		id: 'horizontal-rule-edit-btn',
		element: 'horizontal-rule',
		fixture: 'default',
		prefs: { authoringControls: 'true' },
	},
	// SC-183 promotion round — the portrait's turn-mark. Round 3 built four candidates
	// behind a hidden `initPortrait` review switch, judged at ROSTER scale (the whole job
	// of the indicator is an at-a-glance scan) on the five-hero `roster` fixture (3 spent,
	// 2 to go). Scott picked `seal` (2026-08-23: "Seal option looks good. I like that."):
	// the mark is unconditional now and the review switch is deleted, so this shot is a
	// plain roster capture kept under its own id for continuity with the review history.
	{ id: 'initiative-mark-seal', element: 'initiative', fixture: 'roster' },
	// SC-183 round 3 — PORTRAITS OFF over the promoted layout: the one configuration in
	// which a portrait-only turn control would disappear, so the checkbox has to come back
	// (styles-source §12c). A shot, not just a test, because "the control is gone" is
	// exactly the class of regression a human notices instantly and a selector does not.
	{ id: 'initiative-portraits-off', element: 'initiative', fixture: 'roster', prefs: { portraits: 'off' } },
];

/**
 * SC-160: SCROLL-STATE captures — the sticky mini-header.
 *
 * Every other list above photographs an element AT REST. This one exists because the
 * surface under review only exists while the reader is scrolled: `#mount` becomes a real
 * `overflow-y: auto` box `scroll` px tall, the page scrolls it to `scrollTo`, waits for
 * the reveal to settle, and the existing `#mount` element screenshot then captures
 * exactly the clipped, scrolled view. Same "own id, own manifest array" convention as
 * NARROW_SHOTS / INTERACTION_SHOTS / PREF_SHOTS, so every name is new and the freeze
 * baseline is untouched by construction.
 *
 * `scroll: 560` is the visible window; `scrollTo: 320` clears the statblock's head band
 * (~150px) with room to spare, so the bar is fully revealed and there is card body
 * beneath it to prove the bar is painting OVER content rather than sitting in flow.
 *
 * `scrollToPrint` (optional): print/realprint use this distance instead of `scrollTo`,
 * defaulting to `scrollTo` when unset (every entry but one today). It exists because the
 * scroll distance a screen combo needs to clear the head band is a SCREEN fact — a
 * Steel-only, `:not([data-dse-print="on"])` name-size rule (SC-232) can grow the band on
 * screen without moving it in print at all, and `settleScroll` applies to every combo
 * uniformly. Without a print-specific override, growing `scrollTo` to satisfy the screen
 * combos scrolls the PRINT combos further than the frozen `*--steel-print.png`/
 * `-realprint.png` bytes were captured at — a scoping leak into print, caught by
 * check-freeze.sh, not a legitimate rebaseline (nothing about print's own layout moved).
 */
export const SCROLL_SHOTS: {
	id: string;
	element: string;
	fixture: string;
	scroll: number;
	scrollTo: number;
	/** print/realprint scroll distance, if it must differ from `scrollTo` (screen). */
	scrollToPrint?: number;
	width?: number;
	prefs?: Record<string, string>;
}[] = [
	// The default state: sticky on, secondary stats on — what a fresh install renders.
	{ id: 'statblock-sticky', element: 'statblock', fixture: 'with-captain', scroll: 560, scrollTo: 320 },
	// The same scroll position BEFORE scrolling — the "no bar until you need it" twin, and
	// the control that proves the anchor reserves no flow space (the card must lay out
	// byte-identically to the ordinary `statblock--*` capture).
	{ id: 'statblock-sticky-unscrolled', element: 'statblock', fixture: 'with-captain', scroll: 560, scrollTo: 0 },
	// The sub-toggle off: row 1 only.
	{
		id: 'statblock-sticky-nometa',
		element: 'statblock',
		fixture: 'with-captain',
		scroll: 560,
		scrollTo: 320,
		prefs: { sbStickyMeta: 'off' },
	},
	// The parent off: scrolled past the header with NO bar at all. Deliberately a separate
	// picture from the unscrolled twin — they look similar and mean different things, and
	// this is the one that would go wrong if the reveal rule lost its pref guard.
	{
		id: 'statblock-sticky-off',
		element: 'statblock',
		fixture: 'with-captain',
		scroll: 560,
		scrollTo: 320,
		prefs: { sbSticky: 'off' },
	},
	// Sidebar-leaf width (the same 300px NARROW_SHOTS uses): the container-query compact
	// treatment — no second row, no stat pills, just the truncating name + role.
	// scrollTo 450 on SCREEN only (scrollToPrint keeps the sibling entries' 320): SC-232's
	// card-head NAME type scale grew the main head band's name at this width on screen (a
	// narrow container query steps it down to the ability-card size, still bigger than
	// before — the name column is crowded by the crest/right-rail at 300px, so "Human
	// Bandit Chief" wraps several lines even after the step-down). The band's measured
	// bottom edge is ~366px at this fixture/width on screen; 450 clears it with a margin
	// in the same spirit as the sibling entries' own "room to spare" (proven empirically:
	// settleScroll's own `--stuck` wait passes at every candidate from 420 up, chosen with
	// headroom rather than the tightest value that works). Print/realprint never see
	// SC-232's screen-only name rule, so the band there is UNCHANGED — scrollToPrint keeps
	// them at the original 320 so `*--steel-print.png`/`-realprint.png` stay frozen.
	{
		id: 'statblock-sticky-narrow',
		element: 'statblock',
		fixture: 'with-captain',
		scroll: 560,
		scrollTo: 450,
		scrollToPrint: 320,
		width: 300,
	},
];

/**
 * SC-169: ELEMENT-CHROME captures. The standard menu panel is hover-revealed, positioned
 * OUTSIDE the container (above its top edge), and its mobile form is chosen by
 * `Platform.isMobile` — none of which any existing capture list can express:
 *   - NARROW_SHOTS varies width, PREF_SHOTS varies preferences, INTERACTION_SHOTS fires
 *     one CLICK. A hover is not a click (clicking the collapse toggle would photograph
 *     the collapsed form, not the panel).
 *   - the panel of ONE element overlapping the element ABOVE it can only be photographed
 *     with two elements mounted in a column, which no list could ask for.
 *   - `#mount`'s screenshot is clipped to its own box, so a panel that deliberately
 *     overflows the top edge needs `pad`.
 * Each entry gets its own `id`, so every file it writes is a NEW name — invisible to the
 * freeze baseline by construction (`sha256sum -c` only checks the names it lists).
 */
export const CHROME_SHOTS: {
	id: string;
	stack: { element: string; fixture: string }[];
	/** CSS selector inside #mount that shoot.mjs hovers before the shot. */
	hover?: string;
	/** Force the mobile branch. */
	mobile?: boolean;
	/** Padding (CSS px) around #mount so the above-the-edge panel stays in frame. */
	pad?: number;
	prefs?: Record<string, string>;
}[] = [
	// (1) The panel itself, on the element with the most chrome: `authoringControls` ON,
	// so the panel carries TWO items and the right-to-left growth is visible.
	{
		id: 'chrome-hover-statblock',
		stack: [{ element: 'statblock', fixture: 'default' }],
		hover: '[data-dse-element="statblock"]',
		pad: 56,
		prefs: { authoringControls: 'true' },
	},
	// (2) The default one-item panel, on a second family (and `ds-hero` sets
	// noAuthoringButton, so this is also the "chrome does not duplicate an element's own
	// edit affordance" witness).
	{
		id: 'chrome-hover-hero',
		stack: [{ element: 'hero', fixture: 'default' }],
		hover: '[data-dse-element="hero"]',
		pad: 56,
	},
	// (2b) SC-182 — the first VIEW-contributed panel item (ElementView.chromeItems):
	// ds-skills' show/hide-unowned eye toggle, left of the collapse control. On the
	// ledger fixture so the panel is judged against the layout it will actually be used
	// with; authoringControls stays off, so the two buttons in frame are exactly the
	// toggle + collapse.
	{
		id: 'chrome-skills-menu',
		stack: [{ element: 'skills', fixture: 'ledger' }],
		hover: '[data-dse-element="skills"]',
		pad: 56,
	},
	// (2c) SC-377 — the tracker's panel: the two reset items (icon-only, distinct glyphs)
	// left of the collapse toggle, on the mid-fight fixture they are used with.
	{
		id: 'chrome-initiative-menu',
		stack: [{ element: 'initiative', fixture: 'fight' }],
		hover: '[data-dse-element="initiative"]',
		pad: 56,
	},
	// (3) OWNERSHIP — the shot the design decision hangs on. Two elements vertically
	// adjacent; the LOWER one is hovered, so its panel is painted on top of the upper
	// element. If the attachment styling does not read, it reads here.
	{
		id: 'chrome-stacked-hover',
		stack: [
			{ element: 'stamina-bar', fixture: 'default' },
			{ element: 'stamina-bar', fixture: 'winded' },
		],
		hover: '[data-dse-harness-index="1"] [data-dse-element]',
		pad: 24,
	},
	// (4) All three prototype elements in their authored-collapsed form, so the three
	// summary shapes (name / name / key-data) can be compared in one image.
	{
		id: 'chrome-collapsed-trio',
		stack: [
			{ element: 'hero', fixture: 'collapsed' },
			{ element: 'statblock', fixture: 'collapsed' },
			{ element: 'stamina-bar', fixture: 'collapsed' },
		],
		pad: 24,
	},
	// (5) MOBILE — panel always visible, extra top space above each element, no hover.
	{
		id: 'chrome-mobile',
		stack: [
			{ element: 'stamina-bar', fixture: 'default' },
			{ element: 'stamina-bar', fixture: 'winded' },
		],
		mobile: true,
		pad: 24,
	},
	// (6) SC-169 round 2 — PLACEMENT CONSISTENCY (Scott's first ruling). Three DIFFERENT
	// element families in one frame with every panel visible at once, which is the only way
	// a difference in the offset from the card's right edge is visible rather than
	// remembered between two shots. Mobile mode is the reveal mechanism purely because it is
	// the one that shows all three simultaneously — it changes opacity and the root's top
	// margin, never the panel's own placement rules, which are the thing under review.
	// `authoringControls` ON so the two-item and one-item panels are both represented (the
	// hero sheet opts out of the generic pencil), proving the right edge is what is pinned
	// and the panel grows leftward from it.
	// The NUMBERS behind this picture are asserted in test/dom/framework/chromePlacement.test.ts.
	{
		id: 'chrome-placement-trio',
		stack: [
			{ element: 'statblock', fixture: 'default' },
			{ element: 'hero', fixture: 'sparse' },
			{ element: 'stamina-bar', fixture: 'winded' },
		],
		mobile: true,
		pad: 24,
		prefs: { authoringControls: 'true' },
	},
	// (7) SC-169 round 2 — THE BORDER PROOF (Scott's second ruling: "the panel should not
	// cover the Element's border"). A WINDED stamina bar, whose plate draws a 1px AMBER
	// frame, hovered so the panel is up. The panel's bottom edge now stops on the frame's
	// border-box top instead of 1px inside it, so the amber line runs unbroken beneath the
	// whole panel. Tight `pad` and a single element so the top-right corner is large in
	// frame — this shot exists to be looked at closely.
	{
		id: 'chrome-border-winded',
		stack: [{ element: 'stamina-bar', fixture: 'winded' }],
		hover: '[data-dse-element="stamina-bar"]',
		pad: 40,
		prefs: { authoringControls: 'true' },
	},
	// (8) The DYING twin — a 1px RED frame. Same proof, the other state colour, because the
	// two colours have different luminance against the plate and a crop that hides in one
	// can be obvious in the other.
	{
		id: 'chrome-border-dying',
		stack: [{ element: 'stamina-bar', fixture: 'dying' }],
		hover: '[data-dse-element="stamina-bar"]',
		pad: 40,
	},
	// (9) SC-169 round 2 — the two LEGACY collapse spellings on `ds-stamina`, side by side:
	// `collapse_default: true` (top) must start collapsed through the panel now that the old
	// "Stamina Bar" header is gone, and `collapsible: false` (bottom) must render no panel
	// and no collapse at all. One frame, because the pair is the backward-compatibility
	// claim and it is only convincing together.
	{
		id: 'chrome-legacy-keys',
		stack: [
			{ element: 'stamina-bar', fixture: 'collapse-default' },
			{ element: 'stamina-bar', fixture: 'not-collapsible' },
		],
		pad: 24,
	},
	// (10) SC-169 ROUND 3 — the panel on a WAVE-1 card family. `ds-kit` stands for all eleven
	// display families: they share one view (DisplayCardView), one anchor (`.dse-card`) and
	// one chrome slot (the displayFamily factory's), so a panel that is right here is right on
	// all of them — and this is the nested-anchor-through-RefUnwrapView path, which is how
	// every reference-capable family reaches the pipeline. `authoringControls` ON so the
	// two-item panel and the relocated pencil are both in frame.
	{
		id: 'chrome-hover-card',
		stack: [{ element: 'kit', fixture: 'default' }],
		hover: '[data-dse-element="kit"]',
		pad: 56,
		prefs: { authoringControls: 'true' },
	},
	// (11) SC-169 ROUND 3 — the collapsed bar across the rollout's three anchor shapes in one
	// frame: a display card (nested `.dse-card`), a static card whose frame IS its root
	// (feature), and a large GM tracker (encounter, the case where folding earns its keep).
	// Read alongside `chrome-collapsed-trio`, which is the same picture for the prototype
	// three; together they are every summary shape — name-only, name+detail, detail-only.
	{
		id: 'chrome-collapsed-rollout',
		stack: [
			{ element: 'kit', fixture: 'collapsed' },
			{ element: 'feature', fixture: 'collapsed' },
			{ element: 'encounter', fixture: 'collapsed' },
		],
		pad: 24,
	},
];

/* SC-183 round 3 — REAL PORTRAIT PIXELS for the round-3 review fixtures.
   Every initiative fixture before this round rendered SHIELD/SKULL fallbacks: the mock
   vault's `getResourcePath` returns `app://vault/<path>`, which no browser can load, so
   every `<img>` fired its error handler and SC-162's fallback capsule took over. That is
   fine for the layout fixtures — and it is exactly what the frozen print shots contain,
   so it must not change for them — but it makes the round-3 turn-mark candidates
   unjudgeable: three of the four act ON the picture (a seal pressed into its corner, a
   portcullis over it, a desaturation of it), and a monochrome shield glyph has nothing to
   desaturate.

   So: an inline SVG bust per hero, distinct in hue and value, served as a data: URI —
   and served ONLY for paths under `portraits/`, which no pre-round-3 fixture uses. Every
   existing fixture keeps its `images/…` paths and therefore keeps its fallback capsules,
   byte for byte. */
function harnessPortrait(hue: number): string {
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">` +
		`<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
		`<stop offset="0" stop-color="hsl(${hue},52%,44%)"/>` +
		`<stop offset="1" stop-color="hsl(${hue + 26},44%,18%)"/>` +
		`</linearGradient></defs>` +
		`<rect width="120" height="120" fill="url(#g)"/>` +
		`<circle cx="60" cy="44" r="20" fill="hsl(${hue + 14},38%,84%)"/>` +
		`<path d="M20 120c3-25 19-36 40-36s37 11 40 36z" fill="hsl(${hue + 14},38%,84%)"/>` +
		`<path d="M0 0h120v6H0z" fill="hsla(0,0%,100%,0.35)"/>` +
		`</svg>`;
	return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

/** `portraits/<n>.svg` → a real picture. Paths outside `portraits/` are untouched. */
export const HARNESS_PORTRAITS: Record<string, string> = {
	'portraits/1.svg': harnessPortrait(210),
	'portraits/2.svg': harnessPortrait(20),
	'portraits/3.svg': harnessPortrait(132),
	'portraits/4.svg': harnessPortrait(330),
	'portraits/5.svg': harnessPortrait(46),
	'portraits/6.svg': harnessPortrait(268),
};

/**
 * SC-362 — the harness compendium: REAL md-dse files at the paths a sync writes them
 * (`<compendiumDestinationDirectory>/<rel>`), read through the production `SccResolver` +
 * `createCompendiumIndex` over the harness's mock vault. That is what lets a by-SCC body
 * (`scc.v1:…`) resolve to its real card in a browser shot, which it never could while the
 * harness mounted every element with no `cx.compendium` / `cx.sccAnchors`.
 *
 * THE SEEDED SET IS PART OF THE FROZEN CONTRACT. It decides whether an in-body
 * `scc.v1:` link renders as a vault link (`internal-link`, the target is seeded) or a web
 * link (`.ds-scc-web`, it is not). Adding a file here can therefore change the bytes of
 * every frozen by-SCC shot (`rule-by-scc--*`, `condition-by-scc--*`) — seed only what a
 * fixture needs, and treat any change here as a freeze event. The files themselves are the
 * jsdom suites' corpus (`test/fixtures/md-dse/`), so an edit there for another ticket moves
 * these shots too.
 */
export const HARNESS_COMPENDIUM: Record<string, string> = {
	'rule/combat/opportunity-attack.md': mdDseRuleOpportunityAttack,
	'condition/bleeding.md': mdDseConditionBleeding,
};

/**
 * SC-393 -- the bare-path statblock notes the `initiative/not-set*`, `refused-*` and `rival-squad` fixtures reference (`statblock: Wolf`),
 * seeded by the `statblocks` mode into the vault ROOT. Shaped like the compendium's own notes: a `ds-statblock` block with the real
 * statblock's `stamina` text and `metadata.scc`. Each note carries the real SCC code of the statblock it stands for.
 */
export const HARNESS_STATBLOCKS: Record<string, string> = Object.fromEntries(
	(
		[
			['Wolf', 'Wolf', '= yours', 'mcdm.beastheart.v1/monster.companion.beastheart.statblock/wolf'],
			['Aspect', "Demon Lord's Aspect", 'SPECIAL', 'mcdm.summoner.v1/monster.champion.summoner.demon.statblock/demon-lords-aspect'],
			['Gorrre', 'Gorrre', '17 | 17', 'mcdm.summoner.v1/monster.minion.summoner.fey.statblock/gorrre'],
			[
				'Mournling',
				'Ceaseless Mournling',
				'6 | 6 | 6',
				'mcdm.summoner.v1/monster.rival.2nd-echelon.summoner.minion.statblock/ceaseless-mournling',
			],
		] as const
	).map(([file, name, stamina, scc]) => [
		`${file}.md`,
		['```ds-statblock', `name: ${JSON.stringify(name)}`, `stamina: ${stamina}`, 'metadata:', `  scc: ${scc}`, '```', ''].join('\n'),
	]),
);

/**
 * SC-391 -- the prose fixtures' entries (one real note per prose type), seeded ONLY in the
 * `prose` mode below, on top of HARNESS_COMPENDIUM. Kept out of HARNESS_COMPENDIUM itself so
 * the two frozen by-SCC shots' contract (exactly the two files above) cannot move.
 */
export const PROSE_COMPENDIUM: Record<string, string> = {
	'skill/crafting/alchemy.md': mdDseSkillAlchemy,
	'skill/group/crafting.md': mdDseSkillGroupCrafting,
	'monster/group/goblin.md': mdDseMonsterGoblin,
	'religion/saint/atossa-the-shepherd.md': mdDseSaintAtossa,
	'religion/god/adun.md': mdDseGodAdun,
	'chapter/combat.md': mdDseChapterCombat,
	'chapter/the-summoner-class.md': mdDseChapterSummonerClass,
	'project/build-airship.md': mdDseProjectBuildAirship,
	'movement/climb-or-swim.md': mdDseMovementClimbOrSwim,
	'negotiation/discovery.md': mdDseNegotiationDiscovery,
};


/**
 * How a mount sees the compendium:
 *  - `none` (the default, and every pre-SC-362 fixture): no `compendium`, no `sccAnchors` —
 *    exactly the old harness, so no existing shot's DOM moves (wiring it globally changes
 *    the DOM of 18 fixtures, several of them frozen).
 *  - `fixtures`: resolver + index over `HARNESS_COMPENDIUM` — a seeded code renders its
 *    card; a code that is not seeded falls through to the web card (`sccWebFallback`).
 *  - `prose` (SC-391): `fixtures` plus PROSE_COMPENDIUM -- the by-SCC prose-card fixtures.
 *  - `statblocks` (SC-393): ONLY seeds the vault with HARNESS_STATBLOCKS (bare-path statblock notes in the vault root, shaped
 *    like the compendium's own); no resolver, no index, no `sccAnchors`, so the tracker resolves `statblock: Wolf` the way it does for
 *    a hand-made vault note.
 *  - `anchors-only`: the resolver without the index — `RefUnwrapView` stops at "Compendium
 *    not installed". Together with `fixtures` and an unseeded code this is the seam SC-469
 *    reuses for the ds-scc degrade cards (no such fixture is added here).
 */
export type HarnessCompendiumMode = 'none' | 'fixtures' | 'prose' | 'anchors-only' | 'statblocks';

/** `${element}/${fixture}` → mode. Absent = `none`. Only the by-SCC fixtures declare one. */
export const FIXTURE_COMPENDIUM: Record<string, HarnessCompendiumMode> = {
	'rule/by-scc': 'fixtures',
	'condition/by-scc': 'fixtures',
	// SC-393 -- the initiative tracker's "Stamina not set" and refused rows resolve bare-path statblock notes.
	'initiative/not-set': 'statblocks',
	'initiative/not-set-live': 'statblocks',
	'initiative/refused-companion': 'statblocks',
	'initiative/refused-minion': 'statblocks',
	'initiative/rival-squad': 'statblocks',
	// SC-391 -- every prose fixture but the inline `default` resolves a real entry by code.
	'prose/skill': 'prose',
	'prose/skill-group': 'prose',
	'prose/monster': 'prose',
	'prose/saint': 'prose',
	'prose/god': 'prose',
	'prose/chapter': 'prose',
	'prose/chapter-empty': 'prose',
	'prose/project': 'prose',
	'prose/movement': 'prose',
	'prose/negotiation': 'prose',
};

/**
 * Wire `mode` onto `deps` (mutates; call BEFORE `new ElementPipeline(deps)` so the
 * pipeline's services pick it up, and keep `makeHarnessDeps()`'s signature untouched).
 */
export function attachHarnessCompendium(deps: ElementPipelineDeps, mode: HarnessCompendiumMode): void {
	if (mode === 'none') return;
	const app = deps.app as unknown as App;
	if (mode === 'statblocks') {
		for (const [rel, text] of Object.entries(HARNESS_STATBLOCKS)) app.vault.setFile(rel, text);
		return;
	}
	for (const [rel, text] of Object.entries(HARNESS_COMPENDIUM)) {
		app.vault.setFile(`${deps.settings.compendiumDestinationDirectory}/${rel}`, text);
	}
	if (mode === 'prose') {
		for (const [rel, text] of Object.entries(PROSE_COMPENDIUM)) {
			app.vault.setFile(`${deps.settings.compendiumDestinationDirectory}/${rel}`, text);
		}
	}
	const resolver = new SccResolver(app as never, deps.settings);
	deps.sccAnchors = resolver;
	if (mode === 'fixtures' || mode === 'prose') deps.compendium = createCompendiumIndex(app as never, resolver);
}

/** The mode for a set of mount targets: the shared mode if every target declares the same
 *  one (a lone fixture, or a stack of identical ones), else `none` — a mixed stack must not
 *  change an undeclared fixture's DOM, and a by-SCC card in it then fails loudly. */
export function harnessCompendiumModeFor(
	targets: readonly { element: string; fixture: string }[],
): HarnessCompendiumMode {
	const modes = new Set(
		targets.map(({ element, fixture }) => {
			// mountOne falls back to the element's default fixture when `fixture` is not one of its
			// own (after its `probeSource` step, whose gate-only sources are not in FIXTURES and so
			// take the default's mode here).
			const effective = FIXTURES[element]?.[fixture] !== undefined ? fixture : 'default';
			return FIXTURE_COMPENDIUM[`${element}/${effective}`] ?? 'none';
		}),
	);
	return modes.size === 1 ? [...modes][0] : 'none';
}

/** Real service instances — the same convention as the dom tests' makeDeps(). */
export function makeHarnessDeps(): { deps: ElementPipelineDeps; theme: ThemeServiceInternal } {
	const app = new App();
	// Seed the default token image so Images.resolveImageSourceOrDefault's fallback
	// resolves for fixtures with images (e.g. initiative) — avoids CB-14 unhandled
	// rejections during render (same seeding as test/dom/elements/initiative.test.ts's
	// makeEnv()).
	app.vault.setFile(DEFAULT_SETTINGS.defaultImagePath, '');
	// SC-183 round 3 — the round-3 fixtures' real portraits (see HARNESS_PORTRAITS).
	for (const path of Object.keys(HARNESS_PORTRAITS)) app.vault.setFile(path, '');
	const realResourcePath = app.vault.getResourcePath.bind(app.vault);
	app.vault.getResourcePath = (file: { path: string }): string =>
		HARNESS_PORTRAITS[file.path] ?? realResourcePath(file as never);
	const plugin = new Plugin(app);
	const storage: PrefsStorage = { get: async () => undefined, set: async () => {} };
	const prefs = createPreferenceStore(storage);
	prefs.describe(DSE_PREF_DESCRIPTORS);
	const theme = createThemeService(prefs, plugin as never);
	// SC-191 slice 4 — the FIRST harness capture to open a `kit/managedModal`
	// (`montage-sheet-log`, entry.ts INTERACTION_SHOTS). `DseModal.open()` looks the live
	// ThemeService/PreferenceStore up by `this.app` via these exact seams (managedModat.ts's
	// own doc: "graceful no-op when nothing is registered — bare test/harness Apps") — real
	// Obsidian gets this for free from main.ts's onload, which the harness never runs, so
	// without these two calls every modal the harness ever opens renders unthemed (no
	// data-dse-theme, so every Steel-scoped rule — which is nearly all of styles-source.css
	// — never matches). Registering here is a pure ADDITION with no consumer before this
	// slice: no prior harness capture opened a modal.
	registerThemeServiceForApp(app as never, theme);
	registerPrefsForApp(app as never, prefs);
	const refs = createReferenceService(app as never, DEFAULT_SETTINGS);
	const validation = createValidationService();
	// Mirrors main.ts's initializeElementFrameworkV2: element schemas (e.g. Skills,
	// Stamina Bar) $ref the shared component-wrapper dependency schema, which is only
	// ever registered at real plugin onload — without it, validation fails with
	// "can't resolve reference ...component-wrapper-1.0.0".
	for (const { id, schema } of FRAMEWORK_V2_DEPENDENCY_SCHEMAS) {
		validation.addDependencySchema(id, schema);
	}
	const session = createSessionStore();
	return {
		deps: {
			app: app as never,
			plugin: plugin as never,
			settings: DEFAULT_SETTINGS,
			theme,
			prefs,
			refs,
			validation,
			session,
			roll: createRollService(prefs),
		},
		theme,
	};
}

/**
 * SC-149 — the harness's registry is the PUBLIC registry plus the eleven internal
 * display-family definitions. `main.ts` stopped registering `ds-kit` & co. (they are no
 * longer public code-block languages; `ds-scc` is the one public reference element), but
 * they are still the card renderers `ds-scc` mounts by resolved type, and the harness
 * photographs each of them directly through its own fixture — so the harness registers
 * them itself. Their ids and aliases are unchanged, which is what keeps every existing
 * shot name (and the FROZEN gallery's `<id> (<alias>)` headings) byte-identical.
 *
 * There is deliberately NO `scc` fixture (SC-469 owns it). `ds-scc` renders nothing
 * without a compendium, and by default this harness mounts with none (`HarnessCompendiumMode`
 * `none`), so a `ds-scc` body would render the "Compendium not installed" NOTICE
 * (`.dse-ref-notice`, friendlyErrors) — not an error card. `mountFromParams` counts a notice
 * as a failed shot too since SC-362, unless a fixture one day declares it expected.
 * By-SCC cards are covered through the typed keys instead (`rule/by-scc`, `condition/by-scc`).
 * `ds-scc`'s own coverage is the jsdom suite (test/dom/elements/sccElement.test.ts), which
 * has a real CompendiumIndex over the md-dse fixtures.
 */
export function registerHarnessElementDefinitions(registry: ElementRegistry): void {
	registerFrameworkElementDefinitions(registry);
	for (const el of INTERNAL_DISPLAY_ELEMENTS) registry.register(el);
}

export function makeHarnessHost(
	containerEl: HTMLElement,
	opts: { readonly: boolean; language: string },
): BlockHost {
	return {
		mode: 'reading',
		// sourcePath '' mirrors the canvas quarantine → the read-only affordance shows.
		sourcePath: opts.readonly ? '' : 'Harness.md',
		containerEl,
		canPersist: !opts.readonly,
		addChild: (child: unknown) => child,
		getBlockInfo: () => ({ language: opts.language, lineStart: 0, lineEnd: 0 }),
		replaceSource: async () => {
			// SC-411: the docs GIF runner's `write: true` steps wait on this counter, so a
			// scripted interaction that was meant to write (and did not) fails loudly. The
			// write itself is still a no-op here.
			if (typeof window !== 'undefined') window.__dseHarnessWrites = (window.__dseHarnessWrites ?? 0) + 1;
			return true;
		},
		blockKey: () => `Harness.md::${opts.language}::0`,
	} as BlockHost;
}

/**
 * SC-326 r3 — GATE-ONLY sources, deliberately NOT in `FIXTURES` (so no shot, no manifest entry,
 * no freeze line): `?element=montage&fixture=probe-rounds-<N>` is a genuine N-round montage —
 * five heroes, an entry for every hero in every round before the current one (varied results,
 * skills and notes), `current_round: N` — rendered by the real element, so the in-run
 * `assertMontageBoardScroll` gate measures the SHIPPED board (track list included) instead of a
 * hand-built copy of it.
 */
function probeSource(id: string, fixtureName: string): string | undefined {
	// SC-513 - a gate-only hero whose abilities RESOLVE. The gallery's own hero (heroDefault) lists
	// SCC codes that the harness cannot resolve (no compendium), so its rows render as issue rows with
	// no expand toggle and the click-to-mount ability body is unreachable. Same hero, with the two
	// refs swapped for inline abilities: the feature example (a power roll, so a rolling sweep can also
	// launch its strip) and a signature strike. Sent only by the host-leak sweeps via `galleryExtra`.
	if (id === 'hero' && fixtureName === 'probe-inline-abilities') return heroInlineAbilities();
	const m = /^probe-rounds-(\d+)$/.exec(fixtureName);
	if (id !== 'montage' || !m) return undefined;
	const rounds = Math.max(2, Number(m[1]));
	const heroes: [string, string[]][] = [
		['Kira', ['Nature', 'Alertness']],
		['Bram', ['Endurance', 'Lift']],
		['Osric', ['Climb']],
		['Yenna', ['Lead', 'Persuade']],
		['Talin', ['Navigate', 'Track']],
	];
	const results = ['success', 'success', 'failure', 'assist', 'success', 'failure', 'success'];
	const lines = [`title: Long March ${rounds}`, `rounds: ${rounds}`, 'success_limit: 90', 'failure_limit: 60', 'participants:'];
	for (const [name, skills] of heroes) lines.push(`  - name: ${name}`, `    skills_used: [${skills.join(', ')}]`);
	lines.push('entries:');
	let k = 0;
	for (let r = 1; r < rounds; r++) {
		for (const [name, skills] of heroes) {
			lines.push(`  - hero: ${name}`, `    round: ${r}`, `    result: ${results[k % results.length]}`, `    skill: ${skills[k % skills.length]}`);
			if (k % 9 === 4) lines.push('    note: Took the long way round.');
			k++;
		}
	}
	lines.push(`current_round: ${rounds}`);
	return lines.join('\n');
}

/** SC-513 - heroDefault with its two unresolvable SCC ability refs replaced by inline abilities. */
function heroInlineAbilities(): string {
	const indent = (yaml: string): string =>
		yaml
			.trimEnd()
			.split('\n')
			.map((line, i) => (i === 0 ? `  - ${line}` : `    ${line}`))
			.join('\n');
	const strike = [
		'name: Brutal Strike',
		'usage: Main action',
		'distance: Melee 1',
		'target: One creature',
		'effects:',
		'  - roll: Power Roll + Might',
		'    tier1: 3 damage',
		'    tier2: 6 damage',
		'    tier3: 9 damage',
	].join('\n');
	const inline = `abilities:\n${indent(featureDefault)}\n${indent(strike)}\n`;
	const out = heroDefault.replace(/^abilities:.*\n(?:\s+- scc[^\n]*\n)+/m, inline);
	if (out === heroDefault) throw new Error('SC-513: heroDefault abilities block not found');
	return out;
}

async function mountOne(
	pipeline: ElementPipeline,
	registry: ElementRegistry,
	mount: HTMLElement,
	id: string,
	fixtureName: string,
	params: HarnessParams,
	errors: string[],
	extra = false,
): Promise<void> {
	const def = registry.get(id);
	// Elements with a single fixture fall back to it in gallery sweeps.
	const fixtures = FIXTURES[id] ?? {};
	const source = fixtures[fixtureName] ?? probeSource(id, fixtureName) ?? fixtures['default'];
	if (!def || source === undefined) {
		errors.push(`unknown element/fixture: ${id}/${fixtureName}`);
		return;
	}
	const section = mount.createDiv({ cls: 'dse-harness-section' });
	// SC-169: a stable per-section address so a stacked capture can name WHICH element to
	// hover ("the lower one"). No CSS keys on it, so it renders nothing.
	section.setAttribute('data-dse-harness-index', String(mount.children.length - 1));
	// SC-512: marks a `galleryExtra` section (see HarnessParams.galleryExtra); no CSS keys on it.
	if (extra) section.setAttribute('data-dse-harness-extra', id);
	if (params.gallery) section.createEl('h2', { text: `${id} (${def.aliases[0]})` });
	const container = section.createDiv();
	const host = makeHarnessHost(container, { readonly: params.readonly, language: def.aliases[0] });
	try {
		await pipeline.run(def, source, host);
	} catch (e) {
		errors.push(`${id}/${fixtureName}: ${String(e)}`);
	}
	if (params.print) {
		for (const el of Array.from(container.querySelectorAll<HTMLElement>('[data-dse-element]'))) {
			el.setAttribute('data-dse-print', 'on');
		}
	}
}

/**
 * SC-202 r6b — the page's OWN default cascade for a screen-combo capture: Obsidian's real,
 * pinned `app.css` (the `#dse-obsidian-app-css` link index.html ships disabled) turned ON,
 * and `#mount` wrapped in the real reading-view ancestor a codeblock processor's `el`
 * always sits inside in a vault. Promoted here from `shoot.mjs`'s own
 * `wrapMountInMarkdownRendered` (rounds 2-5's sweep-only helper) so every screen-combo
 * navigation gets it — the sweeps stop calling it themselves (see shoot.mjs).
 *
 * The single wrapper div (rather than the full multi-level
 * `.view-content > .markdown-reading-view > .markdown-preview-view.markdown-rendered`
 * chain a real vault has) is deliberate, not a shortcut: rounds 2-5 already proved every
 * `.markdown-rendered …` rule these sweeps sample matches with just this one ancestor in
 * place (a CDP re-measurement in a real vault this round, `sc202-r6b-report.md` §1,
 * confirms the SAME class list on the SAME single element — no rule any of this file's
 * gates compare against ever needed the deeper levels). Body itself carries no extra
 * `mod-*`/`is-*` class here: the same live measurement showed the real `<body>` carries
 * several (`mod-linux`, `is-frameless`, `show-ribbon`, …), but all of them are WINDOW-CHROME
 * state (frameless title bar, ribbon visibility, split-pane side) — none appear in app.css
 * paired with a `.markdown-rendered`/table/list/input/checkbox selector this file's sweeps
 * or any capture ever samples (grepped; see the report), and five rounds of clean sweeps
 * already ran without them. `theme-dark`/`theme-light` (the one body class that DOES gate
 * real rules) was already here.
 *
 * Idempotent: safe to call twice on the same `doc` with the same or a different `sheetOn`
 * (a direct test caller's own concern, not a real navigation's — every real capture is a
 * fresh `page.goto`), so a stale wrapper from an earlier call in the same document is
 * removed before a `sheetOn: false` call and never doubled before a `sheetOn: true` one —
 * see `unwrapHarnessCascade` below, shared with `applyRealPrintCascade`'s own DIFFERENT
 * shape so the two can never be confused with each other or left half-applied.
 *
 * SC-202 r6c — this function is now the SCREEN-media cascade specifically (the plain
 * dark/light combos AND the print-preview TWIN, both real reading-view captures under
 * `media: screen`); real paper gets its own `applyRealPrintCascade` below, selected by
 * `mountFromParams` on `matchMedia('print').matches` — see that function's own comment for
 * why a query flag would have been the wrong signal.
 */
/**
 * SC-202 r6b fix round (independent review MED-2) — clearing `.disabled` starts a REAL,
 * asynchronous fetch + parse of a 637 KB `file://` stylesheet; it does not synchronously
 * attach one. Debugged live: `link.disabled === false` with `link.sheet === null` (still
 * loading) was reproducible on ordinary navigations, screen-combo captures included, not
 * only the sweeps' own toggle — meaning a screenshot or a sample taken right after
 * `mountFromParams` resolved could, before this fix, race the stylesheet and capture
 * `vars.css`'s fallback instead of the real sheet. So this now WAITS for the link to
 * report a real `CSSStyleSheet` (its `load`/`error` events, backed by a poll in case an
 * event already fired before the listener attached, or never fires at all in some
 * engine) before returning — every downstream await (a screenshot, `setHostSheetEnabled`'s
 * own sentinel, a jest caller) is guaranteed the sheet is genuinely live, not merely
 * requested. No-op (resolves immediately) when the link is already attached and loaded.
 * jsdom never fires `load` for a `file://`-backed `<link>` (nothing under this repo's own
 * tests requests `sheet: true`), so the 3s ceiling is a safety net, not a real-world
 * budget — a genuine local load is single-digit milliseconds.
 *
 * SC-202 r6c: factored out of `applyRealObsidianCascade` so `applyRealPrintCascade` (real
 * paper, which the ruling's option C needs the sheet ON for unconditionally) shares the
 * exact same wait, rather than a second copy drifting from it.
 */
async function ensureSheetLinkLoaded(link: HTMLLinkElement): Promise<void> {
	if (link.sheet != null) return;
	await new Promise<void>((resolve) => {
		let settled = false;
		const done = () => {
			if (settled) return;
			settled = true;
			resolve();
		};
		link.addEventListener('load', done, { once: true });
		link.addEventListener('error', done, { once: true });
		const poll = (): void => {
			if (settled) return;
			if (link.sheet != null) {
				done();
				return;
			}
			window.setTimeout(poll, 10);
		};
		window.setTimeout(poll, 10);
		window.setTimeout(done, 3000);
	});
}

/**
 * SC-202 r6c — undo whichever DOM-chain wrap (`applyRealObsidianCascade`'s single-div
 * SCREEN shape or `applyRealPrintCascade`'s nested `.print > .markdown-preview-view`
 * REAL-PAPER shape) an earlier call against this SAME `doc` may have left — a direct test
 * caller's own concern, not a real navigation's (every real capture is a fresh
 * `page.goto`). Detected by the `data-dse-harness-wrap` marker each shape's OUTERMOST
 * element carries, never by pattern-matching the class list, so the two shapes (and any
 * future third one) can never be confused with each other — a screen-shape wrap and a
 * print-shape wrap share the `markdown-preview-view markdown-rendered` classes but are NOT
 * the same DOM, and unwrapping the wrong shape's way would corrupt the tree.
 */
function unwrapHarnessCascade(mount: HTMLElement): void {
	const wrap = mount.closest<HTMLElement>('[data-dse-harness-wrap]');
	if (!wrap) return;
	wrap.parentElement?.insertBefore(mount, wrap);
	wrap.remove();
}

async function applyRealObsidianCascade(doc: Document, sheetOn: boolean): Promise<void> {
	const link = doc.getElementById('dse-obsidian-app-css') as HTMLLinkElement | null;
	if (link) {
		link.disabled = !sheetOn;
		if (sheetOn) await ensureSheetLinkLoaded(link);
	}
	const mount = doc.getElementById('mount');
	if (!mount) return;
	const wrapped = mount.parentElement?.getAttribute('data-dse-harness-wrap') === 'screen';
	if (sheetOn && !wrapped) {
		unwrapHarnessCascade(mount); // in case a REAL-PAPER wrap is what's actually there
		const wrap = createDiv({
			cls:
				'markdown-preview-view markdown-rendered node-insert-event allow-fold-headings ' +
				'allow-fold-lists show-indentation-guide show-properties',
		});
		wrap.setAttribute('data-dse-harness-wrap', 'screen');
		mount.parentElement?.insertBefore(wrap, mount);
		wrap.appendChild(mount);
	} else if (!sheetOn && wrapped) {
		unwrapHarnessCascade(mount);
	}
}

/**
 * SC-202 r6c — option C: `--steel-realprint` becomes Obsidian's REAL Export-to-PDF/Ctrl-P
 * path, not a second screen rendering. Measured live over CDP (a scratch Obsidian 1.13.7,
 * `workspace:export-pdf` driven end to end — the save dialog is the one step a script
 * cannot click through, so it was stubbed to resolve instantly with a canned path; every
 * OTHER step, including the actual `webContents.printToPDF()` call and the resulting PDF
 * bytes, ran unmodified) against this round's `feature`/`statblock` fixtures. Obsidian's
 * own `printToPdf()` (app.js, minified but legible):
 *
 *   1. `window.open('about:blank', '_blank', 'popup,hide=true')` — a SEPARATE top-level
 *      window/document, not the workspace window's own DOM.
 *   2. Relays every `<style>`/`<link rel=stylesheet>` from the main document's `<head>`
 *      into the popup's (app.css, no theme/snippet in a default vault, then the plugin's
 *      own inline `<style>` — the SAME two-sheet order §1's screen-cascade measurement
 *      found) and copies the popup's own `<body>` class list from the main window's.
 *   3. `sleep(200)`, then `body.removeClass('theme-dark'); body.addClass('theme-light')`
 *      — UNCONDITIONALLY, even starting from a dark vault (measured: the popup's body
 *      class list carries every window-chrome class the main window's does, MINUS
 *      `is-focused`, PLUS `is-popout-window` and `theme-light` — never `theme-dark`).
 *   4. `body.createDiv('print')`, then inside it a SINGLE
 *      `markdown-preview-view markdown-rendered show-properties` wrapper around the
 *      rendered note (measured: NOT the screen cascade's own class list above — no
 *      `node-insert-event`/`allow-fold-headings`/`allow-fold-lists`/
 *      `show-indentation-guide`, because those come from the WORKSPACE reading pane's own
 *      MarkdownRenderer call, a different code path `printToPdf()` never takes).
 *
 * `body.theme-light` and the app.css link are handled here, directly (this function is
 * `mountFromParams`'s entire realprint-mode branch); the `.print` DOM chain is built the
 * same way `applyRealObsidianCascade` builds its own single-div one, sharing
 * `ensureSheetLinkLoaded`/`unwrapHarnessCascade`. `data-dse-print="on"` itself is NOT
 * stamped here — the plugin's OWN `watchPrintMedia` (src/framework/printMedia.ts) does
 * that, live, off `matchMedia('print')`, which is already true by the time this runs
 * (`shoot.mjs`'s `snap()` calls `page.emulateMedia({media:'print'})` BEFORE `page.goto`) —
 * reusing the real mechanism rather than faking its outcome is the whole point of making
 * this surface true.
 *
 * Window-chrome classes (`mod-linux`, `is-frameless`, `is-popout-window`, …) are
 * deliberately NOT reproduced on `doc.body` here, same call `applyRealObsidianCascade`
 * made for the screen cascade and for the same reason: grepped against app.css, none of
 * them pairs with any `.markdown-rendered`/table/list/input/checkbox/prose selector this
 * file's sweeps or captures ever samples (`.is-popout-window` re-checked this round: two
 * `.mod-macos`-scoped window-chrome hits only), and they are OS/window-manager-specific —
 * baking Linux-only classes into every future realprint shot would be reproducing an
 * artifact of THIS machine, not of Obsidian's export.
 */
async function applyRealPrintCascade(doc: Document): Promise<void> {
	const link = doc.getElementById('dse-obsidian-app-css') as HTMLLinkElement | null;
	if (link) {
		link.disabled = false;
		await ensureSheetLinkLoaded(link);
	}
	const mount = doc.getElementById('mount');
	if (!mount) return;
	const wrapped = mount.parentElement?.parentElement?.getAttribute('data-dse-harness-wrap') === 'realprint';
	if (wrapped) return;
	unwrapHarnessCascade(mount); // in case a SCREEN wrap is what's actually there
	const inner = createDiv({ cls: 'markdown-preview-view markdown-rendered show-properties' });
	mount.parentElement?.insertBefore(inner, mount);
	inner.appendChild(mount);
	const outer = createDiv({ cls: 'print' });
	outer.setAttribute('data-dse-harness-wrap', 'realprint');
	inner.parentElement?.insertBefore(outer, inner);
	outer.appendChild(inner);
}

export async function mountFromParams(
	doc: Document,
	params: HarnessParams,
): Promise<{ errors: string[] }> {
	// SC-202 r6c — real print is detected off `matchMedia('print')`, the SAME signal the
	// plugin's own `watchPrintMedia` uses, rather than a new query flag: `shoot.mjs`'s
	// realprint combo is the only one that ever calls `page.emulateMedia({media:'print'})`,
	// and it does so BEFORE `page.goto` (so the root sees it at mount time), which means
	// this is already true by the time `mountFromParams` runs for that one combo and false
	// for every other — a flag would just be restating what the browser already knows, one
	// more thing to keep in sync. jsdom's own `matchMedia` (when present at all) never
	// matches anything unless a test installs its own driver (same convention
	// `print-media.test.ts` already uses for the plugin's side of this), so a direct test
	// caller gets the screen-cascade branch by default.
	const isRealPrint = doc.defaultView?.matchMedia?.('print')?.matches === true;
	doc.body.classList.remove('theme-dark', 'theme-light');
	// SC-411: the module switches the release gate ON at load (above); only `experimental=0`
	// (the docs GIFs) turns it back off. Always written, so a direct test caller cannot
	// inherit a previous call's OFF.
	setExperimental(params.experimental !== false);
	// Real paper forces `theme-light` UNCONDITIONALLY (measured — `applyRealPrintCascade`'s
	// own comment), even though this combo's OWN `bg` is 'dark': that mismatch is the
	// point, proving the force holds regardless of the starting theme.
	const bgClass = isRealPrint || params.bg === 'light' ? 'theme-light' : 'theme-dark';
	doc.body.classList.add(bgClass);
	if (isRealPrint) await applyRealPrintCascade(doc);
	else await applyRealObsidianCascade(doc, params.sheet === true);
	// SC-169: chosen BEFORE any element mounts — the chrome reads it once, at mount time.
	// Always written (not only when true) so a direct test caller cannot inherit a
	// previous call's mobile mode.
	setChromeMobileOverride(params.mobile === true ? true : undefined);
	const registry = createElementRegistry();
	registerHarnessElementDefinitions(registry);
	const { deps, theme } = makeHarnessDeps();
	theme.setActive(params.theme);
	const errors: string[] = [];
	// SC-362: the target list is resolved up front (it is also what mounts, below) so the
	// compendium mode can be attached BEFORE the pipeline is built.
	const targets: { element: string; fixture: string; extra?: boolean }[] = params.stack
		? params.stack
		: params.gallery
			? [
					...(params.galleryIds ?? Object.keys(FIXTURES))
						.filter((id) => FIXTURES[id])
						.map((id) => ({ element: id, fixture: params.fixture })),
					// SC-512 - appended last, so every gallery section keeps its place and the sweep's
					// first-node-per-kind tagging still lands on the original sections.
					...(params.galleryExtra ?? []).map((t) => ({ ...t, extra: true })),
				]
			: [{ element: params.element ?? 'feature', fixture: params.fixture }];
	attachHarnessCompendium(deps, harnessCompendiumModeFor(targets));
	// SC-123: pref-variant captures. Applied BEFORE the pipeline runs, so a preference
	// that changes DOM SHAPE (the characteristics split, the villain band) is built the
	// right way on first paint rather than through a remount — the store is per-mount
	// here, so this can never leak into another shot.
	//
	// SC-145: `parsePrefParam` (above) always yields STRING values (it parses a
	// `key:value,…` query param) — every PREF_SHOTS entry before this ticket varied a
	// string-enum pref (kwUsage/distTarget/sbCharLine/…), so the raw string passed
	// straight through undetected. `authoringControls` is the first BOOLEAN pref a shot
	// varies, and the pipeline's own gate (`isAuthoringControlsOn`, framework/pipeline.ts)
	// is a strict `=== true` — the un-coerced string `'true'` would silently fail that
	// check and produce an authoringControls-OFF shot with no error, no button, and no
	// hint anything was wrong. Coerce the two literal boolean spellings; every existing
	// string-enum pref value ('text'/'grid'/'two'/…) is untouched by this.
	for (const [key, rawValue] of Object.entries(params.prefs ?? {})) {
		const value: unknown = rawValue === 'true' ? true : rawValue === 'false' ? false : rawValue;
		try {
			await deps.prefs.set(key as never, value as never);
		} catch (e) {
			errors.push(`unknown pref: ${key}=${rawValue} (${String(e)})`);
		}
	}
	const pipeline = new ElementPipeline(deps);
	const mount = doc.getElementById('mount');
	if (!mount) return { errors: [...errors, 'no #mount element'] };
	mount.empty();
	// Narrow captures pin #mount's own box; the shot is the #mount locator, so this is
	// what makes the element lay out at sidebar width. Always reset it (the page is
	// re-navigated per shot, but mountFromParams is also called directly by tests).
	mount.style.width = params.width ? `${params.width}px` : '';
	// SC-419: the harness CSS caps #mount at 760px (vars.css), so a `width` above that never took effect and
	// the docs' side-by-side statblock came out single-column. A wider request lifts the cap; no narrower
	// capture (every shot in the sweep) is affected. Reset like the width.
	mount.style.maxWidth = params.width && params.width > 760 ? 'none' : '';
	// SC-160: the scroll-state captures. Always RESET both properties — the page is
	// re-navigated per shot, but mountFromParams is also called directly by tests, where a
	// leftover scroller would silently change what the next mount lays out in.
	mount.style.height = params.scroll ? `${params.scroll}px` : '';
	mount.style.overflowY = params.scroll ? 'auto' : '';
	// SC-169: the chrome panel overflows the element's TOP edge, and the shot is the
	// #mount locator — without padding the camera clips the very thing under review.
	mount.style.padding = params.pad ? `${params.pad}px` : '';
	if (isChromeSurface(params.surface)) {
		// SC-422: a chrome surface replaces the element mount (see chromeSurfaces.ts).
		await mountChromeSurface(params.surface, { deps, pipeline, registry, mount, errors });
		return { errors };
	}
	for (const target of targets) {
		await mountOne(pipeline, registry, mount, target.element, target.fixture, params, errors, target.extra);
	}
	// SC-169 round 3 — `collapse=1`: fold every mounted element via its own control. Done
	// AFTER the whole stack has mounted so the clicks cannot race a later element's async
	// mount, and reported as an error if an element that should have one has no control —
	// a silently-expanded element in a "collapsed forms" shot is the failure this guards.
	if (params.collapse) {
		for (const root of Array.from(mount.querySelectorAll<HTMLElement>('[data-dse-chrome]'))) {
			const toggle = root.querySelector<HTMLElement>('.dse-chrome [data-dse-chrome-item="collapse"]');
			if (!toggle) {
				errors.push(`collapse=1: ${root.getAttribute('data-dse-element')} has no collapse control`);
				continue;
			}
			toggle.click();
			if (root.getAttribute('data-dse-collapsed') !== 'on') {
				errors.push(`collapse=1: ${root.getAttribute('data-dse-element')} did not collapse`);
			}
		}
	}
	// Error cards the pipeline rendered (parse/schema/render failures) count as failures.
	for (const card of Array.from(mount.querySelectorAll('.dse-error-card'))) {
		errors.push(`error card: ${(card.textContent ?? '').slice(0, 160)}`);
	}
	// SC-362: a reference that did not resolve to its card renders a NOTICE, not an error
	// card — `.dse-ref-notice` ("Compendium not installed", "Unknown SCC code") or its
	// `.dse-ref-web-card` form (a well-formed code absent from the vault falls back to the
	// web card, even for a typed family). Neither is a pipeline failure, so without this a
	// by-SCC shot of a typo'd or unseeded code would photograph the notice and read green.
	// No fixture expects one today; SC-469's degrade-card fixtures are the first that will,
	// and will need an opt-out here (do not loosen this check for them).
	for (const notice of Array.from(mount.querySelectorAll('.dse-ref-notice'))) {
		errors.push(`reference notice (unresolved by-SCC card): ${(notice.textContent ?? '').slice(0, 160)}`);
	}
	if (params.scroll !== undefined) await settleScroll(mount, params.scrollTo ?? 0, errors);
	return { errors };
}

/**
 * SC-160 — scroll the mount and WAIT for the sticky state to settle before the camera
 * fires.
 *
 * IntersectionObserver delivers asynchronously, so a bare `scrollTop = n` followed by the
 * boot's two rAF ticks is a race: sometimes the bar is revealed in the shot, sometimes it
 * is not, and a golden that flickers is worse than no golden. Poll for the state the
 * scroll should have produced instead. The stuck class is written by the observer
 * regardless of the `sbSticky` preference (the pref is CSS-only), so this is the right
 * wait even for the sticky-OFF capture — which is the point: that shot proves the CSS is
 * off, not that the observer never ran.
 *
 * A scroll of 0 is the unscrolled twin and has nothing to wait for.
 */
async function settleScroll(mount: HTMLElement, scrollTo: number, errors: string[]): Promise<void> {
	mount.scrollTop = scrollTo;
	if (scrollTo === 0) return;
	const deadline = Date.now() + 2000;
	while (Date.now() < deadline) {
		if (mount.querySelector('.dse-sb__sticky--stuck')) return;
		await new Promise((resolve) => window.setTimeout(resolve, 25));
	}
	// Loud, not silent: a scroll capture that never reached the stuck state would
	// otherwise photograph the resting card under a name promising the opposite.
	errors.push(`scroll capture: no .dse-sb__sticky--stuck after scrolling to ${scrollTo}px`);
}

declare global {
	interface Window {
		__dseHarnessManifest?: {
			elements: { id: string; fixtures: string[] }[];
			narrowShots: { id: string; element: string; fixture: string; width: number }[];
			interactionShots: { id: string; element: string; fixture: string; click: string }[];
			prefShots: {
				id: string;
				element: string;
				fixture: string;
				prefs?: Record<string, string>;
			}[];
			scrollShots: {
				id: string;
				element: string;
				fixture: string;
				scroll: number;
				scrollTo: number;
				scrollToPrint?: number;
				width?: number;
				prefs?: Record<string, string>;
			}[];
			chromeShots: typeof CHROME_SHOTS;
		};
		__dseHarnessDone?: { errors: string[] };
		/** SC-411: number of `replaceSource` calls the harness host has received. */
		__dseHarnessWrites?: number;
	}
}

// Browser boot — inert under jest (jsdom's default document has no #mount).
if (typeof window !== 'undefined') {
	window.__dseHarnessManifest = {
		elements: Object.keys(FIXTURES).map((id) => ({ id, fixtures: Object.keys(FIXTURES[id]) })),
		narrowShots: NARROW_SHOTS,
		interactionShots: INTERACTION_SHOTS,
		prefShots: PREF_SHOTS,
		scrollShots: SCROLL_SHOTS,
		chromeShots: CHROME_SHOTS,
	};
	if (document.getElementById('mount')) {
		void mountFromParams(document, parseParams(window.location.search)).then(async (r) => {
			// Two rAF ticks so late theme re-stamps/layout settle before the camera fires.
			await new Promise((res) => window.requestAnimationFrame(() => window.requestAnimationFrame(res)));
			window.__dseHarnessDone = r;
		});
	}
}
