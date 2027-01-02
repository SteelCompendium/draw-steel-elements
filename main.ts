import {App, Notice, Plugin, TFile, TFolder, normalizePath} from 'obsidian';
import type {Editor, MarkdownFileInfo, MarkdownView} from 'obsidian';
import {DseSettingTab} from "@views/SettingsTab";
import {LegacyCompendiumModal} from "@views/LegacyCompendiumModal";
import {OldCompendiumFolderModal} from "@views/OldCompendiumFolderModal";
import {DSESettings, migrateSettings} from "@model/Settings";
import {DESTINATION_CHANGED_AFTER_MOVE_NOTICE, DESTINATION_CHANGED_NOTICE, DESTINATION_REFUSED_NOTICE, FOLDER_CHANGED_IN_DOWNLOAD_NOTICE, FOLDER_CHANGED_NOTICE, destinationIsFileNotice, folderTrashedNotice, isVaultRootFolder, isVaultRootPath, resolveCompendiumDestination} from "@model/CompendiumDestination";
import {CompendiumSyncService, syncFailedNotice, SyncOptions, SyncReport} from "@/data/CompendiumSyncService";
import {CompendiumMigrationService} from "@/data/CompendiumMigration";
import type {MigrationPlan, MigrationReport} from "@/data/CompendiumMigration";
import {MigrationStateStore} from "@/data/migrationState";
import {CompendiumMigrationModal} from "@views/CompendiumMigrationModal";
import {ManifestStore} from "@/data/manifest";
import { FRAMEWORK_V2_DEPENDENCY_SCHEMAS } from '@/framework/dependencySchemas';
import type { DependencySchema } from '@/framework/dependencySchemas';
import "./styles-source.css";

// F1 (Plan 02, Task 10) — Element Framework v2 wiring. The framework's ElementRegistry and its
// registerMarkdownCodeBlockProcessor wiring (registerFrameworkElements, D1 Task 1) own every
// `ds-*` code-block processor.
import { createValidationService } from '@/framework/validation';
import type { ValidationService } from '@/framework/validation';
import { createSessionStore } from '@/framework/session';
import type { SessionStore } from '@/framework/session';
import { createThemeService, registerThemeServiceForApp } from '@/framework/seams/theme';
import type { ThemeService } from '@/framework/seams/theme';
import { createPreferenceStore, registerPrefsForApp } from '@/framework/seams/prefs';
import type { PreferenceStore, PrefsStorage } from '@/framework/seams/prefs';
import { activePrefDescriptors, EXPERIMENTAL_PREF_KEYS } from '@/prefs/catalog';
import { isExperimental, readExperimentalSetting, setExperimental } from '@/framework/experimental';
import { createReferenceService } from '@/framework/seams/refs';
import type { ReferenceService } from '@/framework/seams/refs';
import { createRollService } from '@/framework/roll/service';
import type { RollService } from '@/framework/roll/service';
import { createElementRegistry } from '@/framework/registry';
import type { ElementRegistry } from '@/framework/registry';
import { ElementPipeline } from '@/framework/pipeline';
import { registerFrameworkElements } from '@/framework/registerFrameworkElements';
import type { ViewRegistry } from '@/framework/host/viewRegistry';
import { registerDseSidebar, sendToSidebar, unregisterDseSidebar } from '@/framework/sidebar/registration';
import { listFences } from '@/framework/sidebar/anchor';
import { openManagedModal } from '@/framework/kit';
import type { DseModal } from '@/framework/kit';
import { registerInsertCommands } from '@/authoring/insert';
import { DsElementSuggest } from '@/authoring/suggest';
import { DsSchemaSuggest } from '@/authoring/schemaSuggest';
import { registerCompendiumInsertCommands } from '@/authoring/compendiumInsert';
import { createCompendiumIndex } from '@/services/CompendiumIndex';
import type { CompendiumIndex } from '@/services/CompendiumIndex';
import { horizontalRuleElement } from '@/elements/horizontal-rule/definition';
import { skillsElement } from '@/elements/skills/definition';
import { staminaBarElement } from '@/elements/stamina-bar/definition';
import { negotiationElement } from '@/elements/negotiation/definition';
import { initiativeElement } from '@/elements/initiative/definition';
import { featureElement } from '@/elements/feature/definition';
import { featureblockElement } from '@/elements/featureblock/definition';
import { statblockElement } from '@/elements/statblock/definition';
import { counterElement } from '@/elements/counter/definition';
import { valuesRowElement } from '@/elements/values-row/definition';
import { characteristicsElement } from '@/elements/characteristics/definition';
import { rollElement } from '@/elements/roll/definition';
import { sccElement } from '@/elements/scc/definition';
import { encounterElement } from '@/elements/encounter/definition';
import { setEncounterSidebarHandoff } from '@/elements/encounter/view';
import { montageElement } from '@/elements/montage/definition';
import { projectElement } from '@/elements/project/definition';
import { partyElement } from '@/elements/party/definition';
import { conditionsElement } from '@/elements/conditions/definition';
import { resourceElement } from '@/elements/resource/definition';
import { surgesElement } from '@/elements/surges/definition';
import { tokensElement } from '@/elements/tokens/definition';
import { heroElement } from '@/elements/hero/definition';
import { SccResolver } from '@/refs/SccResolver';
import { SccRefProvider } from '@/refs/SccRefProvider';
import { sccPostProcessor } from '@/refs/rewriteSccAnchors';
import type { SccAnchorResolver } from '@/refs/rewriteSccAnchors';
import { registerSccLinkClickHandling, createSccClickActions } from '@/refs/sccLinkClickHandler';
import { createSccLinkCm6Extension } from '@/refs/sccLinkCm6';

// `DependencySchema` + `FRAMEWORK_V2_DEPENDENCY_SCHEMAS` now live in
// `@/framework/dependencySchemas` (D9 Task 4): `DsSchemaSuggest` needs the same data to
// resolve `$ref`s for autocomplete, and importing it here would cycle back through
// schemaSuggest.ts's import of this file. Re-exported below so existing
// `import { FRAMEWORK_V2_DEPENDENCY_SCHEMAS } from 'main'` call sites (tests,
// visual-harness) are unaffected.
export type { DependencySchema };
export { FRAMEWORK_V2_DEPENDENCY_SCHEMAS };

/** Service bundle F1 §2.2's onload block assembles: ValidationService, SessionStore,
 *  and the three seam defaults (ThemeService / PreferenceStore / ReferenceService). */
export interface ElementFrameworkV2Services {
	validation: ValidationService;
	session: SessionStore;
	theme: ThemeService;
	prefs: PreferenceStore;
	refs: ReferenceService;
	roll: RollService;
}

/** The framework v2 bundle constructed in `onload` and dropped in `onunload`. */
export interface ElementFrameworkV2 {
	services: ElementFrameworkV2Services;
	registry: ElementRegistry;
	pipeline: ElementPipeline;
}

/**
 * F1 §2.3 (registry wiring) / §5 (dependency-schema registration) — constructs the
 * framework v2 service bundle plus an empty `ElementRegistry` and an `ElementPipeline`
 * built from those services, and registers `dependencySchemas` into the new
 * `ValidationService`.
 *
 * A standalone factory (App/Plugin/settings in, bundle out) rather than inline in
 * `onload`, so it is directly unit-testable without driving the full plugin lifecycle
 * (compendium sync service, settings tab, etc.).
 *
 * **Resilience (Task-1 review requirement):** each dependency schema is registered
 * inside its own try/catch. A malformed schema must never crash plugin `onload` — it
 * degrades gracefully (console.warn + a user-visible `Notice`) instead of throwing,
 * and every other schema / the rest of the bundle is unaffected.
 *
 * This function itself registers NO elements: the returned `registry` is always empty here.
 * `onload()` populates it (`registerFrameworkElementDefinitions`) and wires it into Obsidian
 * (`registerFrameworkElements`) as its own explicit steps, right after calling this factory.
 */
/** F1's original in-memory PrefsStorage stub — still the DEFAULT for
 *  initializeElementFrameworkV2 so tests/harnesses that don't care about
 *  persistence are unchanged. Production onload injects the real adapter below. */
export const IN_MEMORY_PREFS_STORAGE: PrefsStorage = {
	get: async () => undefined,
	set: async () => {},
};

/** PrefsStorage with an unload-time escape hatch for the trailing debounce. */
export interface FlushablePrefsStorage extends PrefsStorage {
	/** Write any pending debounced save NOW (fire-and-forget; onunload calls this). */
	flush(): void;
}

/**
 * D4 §5.2 — the real PrefsStorage: the store's sparse snapshot lands on
 * `plugin.settings.prefs` synchronously; the actual `saveData` write is DEBOUNCED
 * (250 ms trailing) so a preset batch-write or a toggle flurry costs one disk write.
 * Structural param (settings + saveSettings) keeps it unit-testable without a Plugin.
 */
export function createSaveDataPrefsStorage(
	plugin: { settings: DSESettings; saveSettings(): Promise<void> },
	debounceMs = 250,
): FlushablePrefsStorage {
	let timer: number | null = null;
	const write = (): void => {
		timer = null;
		plugin.saveSettings().catch((error) => {
			console.error('Draw Steel Elements: failed to save preferences', error);
		});
	};
	return {
		get: async () => plugin.settings.prefs,
		set: async (prefs) => {
			plugin.settings.prefs = prefs;
			if (timer !== null) window.clearTimeout(timer);
			timer = window.setTimeout(write, debounceMs);
		},
		flush: () => {
			if (timer === null) return;
			window.clearTimeout(timer);
			write();
		},
	};
}

export function initializeElementFrameworkV2(
	app: App,
	plugin: Plugin,
	settings: Readonly<DSESettings>,
	dependencySchemas: readonly DependencySchema[] = FRAMEWORK_V2_DEPENDENCY_SCHEMAS,
	prefsStorage: PrefsStorage = IN_MEMORY_PREFS_STORAGE,
	// F2 §4.3(a) fix wave: the live SccResolver, threaded into the pipeline's
	// ElementPipelineServices so every RenderContext carries it (view.ts's
	// renderMarkdown calls rewriteSccAnchors when present). Optional — undefined for
	// every test/harness caller that doesn't construct a SccResolver; the pipeline and
	// renderMarkdown both no-op the rewrite pass in that case.
	sccAnchors?: SccAnchorResolver,
	// D6 Task 11 (spec §6/§1.2): the typed-model CompendiumIndex, threaded into the
	// pipeline's ElementPipelineServices symmetric with sccAnchors above — every
	// RenderContext carries it as cx.compendium (RefUnwrapView/CardLayout's by-SCC
	// hybrid render, Task 3/9). Optional — undefined for every test/harness caller
	// that doesn't construct one; the pipeline and RefUnwrapView both degrade to a
	// "compendium not installed" card in that case.
	compendium?: CompendiumIndex,
): ElementFrameworkV2 {
	const validation = createValidationService();
	const session = createSessionStore();
	// D4 (Plan 13 Task 1): production injects the saveData-backed adapter
	// (createSaveDataPrefsStorage); the default stays in-memory for tests/harnesses.
	const prefs = createPreferenceStore(prefsStorage);
	// D4 (Plan 13 Task 2): the full preference catalog — every bundle (plugin,
	// tests, visual harness) gets the same descriptor set. describe() is
	// idempotent-safe for late persisted loads (persistedSnapshot re-apply).
	// SC-406: with the experimental switch off the catalog omits `authoringControls` and
	// `printPreview` (activePrefDescriptors) — so the Authoring page / Print preview row do
	// not render and a per-block `prefs:` naming either is rejected as unknown.
	prefs.describe(activePrefDescriptors());
	// SC-406: ...and a value already stored for either must survive an unrelated pref save
	// (persist() only rebuilds from described keys), so turning the switch back on finds it.
	if (!isExperimental()) prefs.retainUndescribed(EXPERIMENTAL_PREF_KEYS);
	// SC-112 (Plan 23 Task 2) — mirrors the ThemeService registration immediately
	// below: register the live PreferenceStore against `app` so DseModal.open()
	// can look it up and stamp css-bearing prefs (font/scale custom properties) on
	// the modal's dialog root via reflectCss(). No unregister: superseded by the
	// next onload's fresh App/store pair.
	registerPrefsForApp(app, prefs);
	// D3 §2.2 (Plan 10 Task 2): the ThemeService is PreferenceStore-backed — the
	// active theme IS the persisted `theme` pref. The plugin owns the service's
	// single long-lived upstream subscription, so prefs must be built first.
	const theme = createThemeService(prefs, plugin);
	// SC-104 / FOLLOWUPS #31 — Gap A: register the live service against `app` so
	// DseModal.open() (kit/managedModal.ts, constructed with only `app` at 6 of 7
	// call sites) can look it up and stamp data-dse-theme on the modal's dialog
	// root. No unregister: superseded by the next onload's fresh App/service pair.
	registerThemeServiceForApp(app, theme);
	const refs = createReferenceService(app, settings);
	// D5 (Plan 14 Task 2): the roll seam — native RNG by default; the rollerEngine
	// pref + live capability detection can delegate raw dice to the Dice Roller
	// plugin (framework/roll/diceBridge.ts). Constructed after prefs (it reads them).
	const roll = createRollService(prefs, app);

	for (const { id, schema } of dependencySchemas) {
		try {
			validation.addDependencySchema(id, schema);
		} catch (error) {
			console.warn(
				`Draw Steel Elements: failed to register framework dependency schema "${id}"; continuing without it.`,
				error,
			);
			new Notice(
				`Draw Steel Elements: a validation schema failed to load (${id}). Some elements may show reduced error detail.`,
			);
		}
	}

	const registry = createElementRegistry();
	const pipeline = new ElementPipeline({
		app, plugin, settings, theme, prefs, refs, validation, session, roll, sccAnchors, compendium,
	});

	return {
		services: { validation, session, theme, prefs, refs, roll },
		registry,
		pipeline,
	};
}

/**
 * D1 Task 1 (F1 §2.3 "incremental migration switch") — registers every Framework-v2
 * element definition into `registry`. The first entry is Horizontal Rule (F1 §6 step 1);
 * D1 Task 2 appends Skills (F1 §6 step 3, first *interactive* element); D1 Task 3 appends
 * Stamina Bar (F1 §6 step 4, first *persisted* element — and the last Vue element, so
 * after this registration no `.vue` file is imported anywhere at runtime); Plan 05 Task 5
 * appends Negotiation (F1 §6 step 8, retiring NegotiationTrackerProcessor); Plan 06 Task 5
 * appends Initiative (F1 §6 step 9, retiring InitiativeProcessor); Plan 07 Task 1 appends
 * Feature (F1 §6 step 5, retiring FeatureProcessor — its sub-views stay for
 * Featureblock/Statblock); Plan 07 Task 2 appends Featureblock (F1 §6 step 6, retiring
 * FeatureblockProcessor — its sub-views likewise stay for Statblock); Plan 07 Task 4
 * appends Counter (F1 §6 step 7, retiring CounterProcessor + the legacy
 * Counter/CounterView); Plan 07 Task 5 appends Values Row + Characteristics (F1 §6
 * step 2, retiring ValuesRowProcessor + CharacteristicsProcessor — their Views stay,
 * reused by the element views). With those two, the D-wave element migration is
 * COMPLETE: all 11 migrated elements are registered here. Plan 14 Task 5 appends Roll
 * (D5 §5) — the 12th element and the first NEW element born on the framework (not a
 * migration). D6 Task 6 (plan 16, spec §2) appends the first three
 * `displayFamily()` instances — Kit/Condition/Treasure — the 13th-15th elements and the
 * first reference-capable (`withReference`-wrapped) display-family elements.
 * SC-149 (2026-08-10) then REPLACED those ten typed display registrations with a single
 * catch-all `ds-scc` (see the comment at the registration site below) — they were never
 * released, so the public surface is one element, not eleven.
 * Kept as a standalone function (same rationale as `initializeElementFrameworkV2`) so it
 * is testable without the full plugin lifecycle.
 */
export function registerFrameworkElementDefinitions(registry: ElementRegistry): void {
	registry.register(horizontalRuleElement);
	registry.register(skillsElement);
	registry.register(staminaBarElement);
	registry.register(negotiationElement);
	registry.register(initiativeElement);
	registry.register(featureElement);
	registry.register(featureblockElement);
	registry.register(statblockElement);
	registry.register(counterElement);
	registry.register(valuesRowElement);
	registry.register(characteristicsElement);
	registry.register(rollElement);
	// SC-149 (2026-08-10, Scott's pre-release ruling): the PUBLIC compendium-reference
	// surface is ONE catch-all element, `ds-scc` — body = an SCC code, renders whatever
	// that code is. The eleven D6 display elements (`ds-kit`, `ds-condition`,
	// `ds-treasure`, `ds-ancestry`, `ds-culture`, `ds-career`, `ds-class`, `ds-title`,
	// `ds-perk`, `ds-complication`, `ds-rule`) are deliberately NOT registered: they never
	// shipped in a release, and Scott declined to make typed display elements (and their
	// inline YAML shapes) a maintained public commitment. They survive as internal
	// machinery — `ds-scc` mounts their card views by resolved type, and the visual harness
	// registers them into its own registry (see src/elements/display/index.ts).
	// `ds-rule` joined them in the SC-149 fix round — it renders any code through its
	// model-less generic card with no type dispatch at all (a statblock code yields an
	// empty card, silently), so leaving it public would have kept the exact failure mode
	// `ds-scc` exists to prevent. See src/elements/display/index.ts.
	registry.register(sccElement);
	// D8 Task 4 (spec §2) — hard-gated on F2 OD-1 + D6 (both landed); the "Open in
	// sidebar" hand-off (spec §2.4/OD-5, encounter/view.ts's setEncounterSidebarHandoff
	// seam) is wired by Task 10 alongside the rest of the sidebar registration sweep.
	registry.register(encounterElement);
	// D8 Task 6 (spec §4) — Montage Test tracker: negotiation-sibling, no compendium dep,
	// no hard gate (unlike encounter's F2 OD-1 + D6 dependency).
	registry.register(montageElement);
	// D8 Task 7 (spec §5) — Project/Downtime tracker: self-contained, OPTIONAL compendium
	// dep (goal_code resolves live via CompendiumIndex.getEntity when wired; inline
	// fallback otherwise) — no hard gate, unlike encounter's F2 OD-1 + D6 dependency.
	registry.register(projectElement);
	// D8 Task 8 (spec §6) — Party tracker: self-contained, no compendium dep. The hub
	// other subsystems read from (encounter's hero_count/hero_level, initiative's
	// heroes[] seed, victory payouts from encounter/montage) — no hard gate.
	registry.register(partyElement);
	// D7 Task 2 (spec §4.4) — Conditions strip: the first hero-suite element and the
	// first real HeroPanel consumer (Task 1 only extracted the contract); reuses the
	// initiative tracker's ConditionManager/ConditionsModal (SC-186) verbatim (§2.4),
	// no compendium dep, no hard gate.
	registry.register(conditionsElement);
	// D7 Task 3 (spec §4.1) — Heroic resource tracker: class-aware via the static
	// RESOURCE_BY_CLASS map (resourceByClass.ts), no compendium dep, no hard gate.
	registry.register(resourceElement);
	// D7 Task 5 (spec §4.3) — Surge tracker: the smallest hero-suite standalone
	// proving-ground, no compendium dep, no hard gate.
	registry.register(surgesElement);
	// D7 Task 6 (spec §4.5, OD-3) — Hero Tokens party pool: the canonical, self-contained
	// party-wide pool a table keeps; no cross-block wiring to ds-party's own hero_tokens
	// stepper or a future ds-hero's tokens_ref read-through (deferred), no hard gate.
	registry.register(tokensElement);
	// D7 Task 9 (spec §3.2/§3.3, OD-5/6/8, recon delta 1/5/7) — the flagship: composes
	// the four hero-suite panels above + the extracted kit cores (Task 1) + the existing
	// setCharacteristicProvider roll bridge + D9's openFormEditor for the definition
	// half. 31 -> 32.
	registry.register(heroElement);
}

/**
 * SC-646 — the catch for every place that starts a sync: `syncCompendium` itself and the three
 * fire-and-forget async callbacks (the legacy-folder choice and the migration window's two syncs).
 * Once `CompendiumSyncService.sync` has been called, any failure is already reported
 * (Notice + console.error) and rethrown by design, so there is nothing to add. A failure BEFORE
 * that point (the prelude, the checks at the trash click, settling the migration state) has no other
 * reporter, so it is logged here and gets the same Notice (GH #147).
 */
function reportUnlessSyncReported(error: unknown, syncStarted: boolean): void {
	if (syncStarted) return;
	console.error('Draw Steel Elements: compendium sync could not start:', error);
	new Notice(syncFailedNotice(error), 8000);
}
/** SC-646 — the catch for the migration entry points (`finishRemaining`, the migrate command): no Notice reports these. */
function logMigrationFailure(error: unknown): void {
	console.error('Draw Steel Elements: the compendium migration could not continue:', error);
}

export default class DrawSteelAdmonitionPlugin extends Plugin {
    settings: DSESettings;
    /** F1 (Plan 02, Task 10) scaffold + D1 (migrated elements): framework v2 service
     *  bundle + registry (populated via `registerFrameworkElementDefinitions` — the
     *  single source of truth for which elements have migrated) + pipeline. Undefined
     *  before `onload` runs and after `onunload` drops it. */
    frameworkV2?: ElementFrameworkV2;

    /** SC-340: the owner of every reading-mode view (read by the real-Obsidian lifecycle gate). */
    viewRegistry: ViewRegistry | null = null;

    /** F2 §4.4: the SCC (Steel Compendium Classification) resolver backing
     *  SccRefProvider — kept as its own plugin field (not just closed over) because
     *  Task 12's post-processor reuses it directly. */
    sccResolver: SccResolver;

    /** F2 Task 10: the compendium manifest-diff bookkeeping (Task 8) and the
     *  network+zip sync engine (Task 9/10) that consumes it. Both plugin fields
     *  (not just closed over) so `syncCompendium`/`syncOptions` and any future
     *  Settings-tab operational section (Task 11) can reuse them directly. */
    manifestStore: ManifestStore;
    syncService: CompendiumSyncService;

    /** SC-125: the pre-7.0.0 → 7.0.0 path migration (rename-only, never deletes).
     *  A plugin field for the same reason the two above are — the manual command,
     *  the first-sync prompt and any future settings affordance all reach it. */
    migrationService: CompendiumMigrationService;

    /** GH #270: set by `onunload`, so that no sync or migration window opens after it (`openSyncWindow`). */
    private unloaded = false;

    /** D6 Task 2/10/11 (spec §6): the typed-model accessor over `sccResolver`'s read seam,
     *  backing the render pipeline's `cx.compendium` seam (Task 3/9's by-SCC hybrid
     *  render), the compendium search modal + insert commands below, and D8's encounter
     *  builder later. Kept as its own plugin field for the same reason `sccResolver` is
     *  (a future consumer reusing it directly). Constructed right after `sccResolver`
     *  below — before `initializeElementFrameworkV2` — so it can be threaded into that
     *  call and reach every RenderContext. */
    compendiumIndex: CompendiumIndex;

    /** D4: the debounced saveData adapter behind the PreferenceStore; flushed on unload. */
    private prefsStorage?: FlushablePrefsStorage;

    /** SC-131: the declarative settings tab, kept so onload can `update()` it once the
     *  PreferenceStore exists (registration happens before the framework is built). */
    private settingTab!: DseSettingTab;

    async onload() {
        await this.loadSettings();
        // SC-406: the 7.0.0 release gate — `"experimental": true` in data.json (absent =
        // off), read ONCE here and queried everywhere else through framework/experimental.ts.
        // Must be set before anything below consults it (the pref catalog, the registry's
        // discovery surfaces, the sidebar registration).
        setExperimental(readExperimentalSetting(this.settings));
        // SC-131: kept as a field because the settings tab is DECLARATIVE now. Obsidian
        // calls getSettingDefinitions() once at registration to build the settings search
        // index, and that happens here — before initializeElementFrameworkV2 below, so
        // the PreferenceStore does not exist yet and the six descriptor-driven pages
        // would be missing from both the index and the rendered tab. `update()` after the
        // framework is up re-reads the definitions with prefs in hand.
        this.settingTab = new DseSettingTab(this.app, this);
        this.addSettingTab(this.settingTab);

        // F2 §4.4 (fix wave: constructed BEFORE initializeElementFrameworkV2, not after
        // — the pipeline built inside that call needs the resolver already in hand to
        // thread it into every RenderContext as cx.sccAnchors, F2 §4.3(a)). Watchers +
        // the RefProvider registration stay below, alongside the rest of the framework
        // v2 wiring they depend on.
        this.sccResolver = new SccResolver(this.app, this.settings);

        // D6 Task 11 (spec §6): CompendiumIndex depends only on app + sccResolver, so it
        // is constructed right here — before initializeElementFrameworkV2 — and threaded
        // into that call below as the `compendium` dep (mirrors sccAnchors just above).
        // registerWatchers() + the search-modal/insert-command registration stay below,
        // alongside the rest of the wiring that depends on frameworkV2/syncService.
        this.compendiumIndex = createCompendiumIndex(this.app, this.sccResolver);

        // F1 (Plan 02, Task 10): construct the framework v2 bundle — see the function doc.
        this.prefsStorage = createSaveDataPrefsStorage(this);
        const frameworkV2 = initializeElementFrameworkV2(
            this.app,
            this,
            this.settings,
            this.frameworkV2DependencySchemas(),
            this.prefsStorage,
            this.sccResolver,
            this.compendiumIndex,
        );
        this.frameworkV2 = frameworkV2;
        // The PreferenceStore now exists — re-read the settings definitions so the
        // descriptor-driven pages appear (see addSettingTab above).
        this.settingTab.update();

        // F2 Task 10: the compendium sync engine. ManifestStore is pure vault-file
        // bookkeeping (Task 8); CompendiumSyncService's default `requestUrlFn` param
        // is the real `requestUrl` (Task 9's forward-compat ctor stub, wired live here).
        this.manifestStore = new ManifestStore(this.app, this.manifest.id);
        this.syncService = new CompendiumSyncService(this.app, this.manifestStore);
        // SC-125: shares the manifest store because a completed migration ADOPTS the
        // moved files into it — otherwise the next sync would treat 2,000 renamed
        // files as user content squatting on compendium paths and skip every one.
        this.migrationService = new CompendiumMigrationService(
            this.app, this.manifestStore, new MigrationStateStore(this.app, this.manifest.id));
        // SC-710: a real Sync ends the migration's claim on the paths it moved (see `beforeManifestSave`).
        this.syncService.beforeManifestSave = () => this.migrationService.forgetMovedPaths();
        this.syncService.movedPaths = () => this.migrationService.movedPaths();
        // GH #277: after a Sync into a new Destination, offer to trash the old folder's untouched compendium files.
        this.syncService.afterSyncLeftOldRoot = (report, newRoot) => this.offerTrashOldRoot(report, newRoot);

        // F2 §4.4: the scc resolver's RefProvider, registered onto the framework's
        // ReferenceService (F1 §3.7 seam — see src/refs/SccRefProvider.ts). Later-
        // registered providers are consulted before built-ins, so this transparently
        // supersedes the seam's reserved "scc" placeholder.
        this.sccResolver.registerWatchers(this);
        frameworkV2.services.refs.register(new SccRefProvider(this.app, this.sccResolver));

        // F2 §4.3(b): vault-wide reading-mode pass rewriting scc.v1: anchors in
        // compendium note bodies. First line inside is a querySelector early-exit,
        // so non-compendium notes pay ~nothing. F1's pipeline may take ownership
        // of this registration later (F2 §4.4) — keep sccPostProcessor the seam.
        this.registerMarkdownPostProcessor(sccPostProcessor(this.sccResolver));

        // SC-135 phase 1 (option C) + phase 1b: delegated click resolution for scc.v1:
        // links on the surfaces the rewrite above never reaches. ONE shared actions object
        // (open the note / open the web fallback / notify unresolved) is routed to via two
        // mechanisms: the DOM listener below (real <a> anchors — Reading-view popovers,
        // third-party renders, any rendered ds-* element card) and the CM6 extension
        // registered further down (Live Preview + Source mode, where CM6 renders no <a>
        // for a link at all — confirmed against real Obsidian; see
        // src/refs/sccLinkClickHandler.ts and src/refs/sccLinkCm6.ts for the respective
        // rationale). Popout windows: the DOM listener attaches per-window
        // (workspace.on('window-open')); the CM6 extension needs no such handling —
        // registerEditorExtension below applies it to every editor instance app-wide.
        const sccClickActions = createSccClickActions(this.app);
        registerSccLinkClickHandling(this, this.app.workspace, this.sccResolver, sccClickActions);
        this.registerEditorExtension(createSccLinkCm6Extension(this.sccResolver, sccClickActions));

        // D1 Task 1 (F1 §2.3): populate the framework registry with the element definitions,
        // then wire Obsidian's registerMarkdownCodeBlockProcessor for each of their aliases.
        registerFrameworkElementDefinitions(frameworkV2.registry);
        this.viewRegistry = registerFrameworkElements(this, frameworkV2, {
            viewAdoption: this.settings.viewAdoption !== false,
        });

        // SC-406: the sidebar (leaf, ribbon icon, its three commands, the encounter hand-off,
        // and — in pipeline.ts — the Pin/Unpin menu items) exists only with the experimental
        // switch on; deferred to 7.1.0. Off ⇒ nothing here runs, so `registerView` is never
        // called and there is no `ItemView` for a stale workspace leaf to bind to.
        if (isExperimental()) {
            // D8 Task 2 (spec §1) — minimal wire proving the sidebar host/view registers
            // through production onload; full command/ribbon polish is Task 10.
            // D8 Task 3: refs/validation threaded in too, so SidebarPanel's in-place
            // onUpdate refresh (spec §1.6) is live in production, not just in a harness that
            // opts in — see DseSidebarServices's field doc.
            const dseSidebarServices = {
                app: this.app,
                plugin: this,
                pipeline: frameworkV2.pipeline,
                registry: frameworkV2.registry,
                refs: frameworkV2.services.refs,
                validation: frameworkV2.services.validation,
                prefs: frameworkV2.services.prefs,
            };
            registerDseSidebar(this, dseSidebarServices);

            // D8 Task 10 (spec §2.4/OD-5) — wires the encounter builder's "Open in sidebar"
            // hand-off (encounter/view.ts's setEncounterSidebarHandoff seam, left null by
            // Task 4 so the button degrades to a Notice instead of a silent no-op before this
            // wiring existed) to the SAME sendToSidebar/dseSidebarServices bundle every other
            // sidebar entry point uses — one production wiring, not a second bespoke path.
            // Cleared in onunload (below) so a stale plugin-instance closure can never survive
            // a reload/disable and fire against a torn-down services bundle.
            setEncounterSidebarHandoff((filePath, alias, cursorLine) =>
                sendToSidebar(dseSidebarServices, filePath, alias, cursorLine),
            );

            // D8 Task 3 (spec §1's canonical use) — a thin, initiative-specific "send to
            // sidebar" affordance proving sendToSidebar(services, path, alias) end to end
            // through production wiring: the generic "Send block to sidebar" command
            // (registerDseSidebar, above) requires the cursor to sit inside the block, but the
            // running-session tracker is meant to be grabbed from anywhere in the note — so
            // this one only needs an active file, not a cursor position. Scans for whichever
            // of initiative's FOUR aliases (ds-it/ds-init/ds-initiative/ds-initiative-tracker)
            // actually appears in the note — hardcoding the canonical "ds-initiative" would
            // silently no-op on a note written with a different alias (e.g. the visual-harness
            // fixture uses ds-it); listFences' emptiness IS the signal, no extra plumbing
            // needed. Falls back to the canonical alias so sendToSidebar's own
            // "no matching block" no-op still applies when the note has none of them at all.
            // The full per-block context-menu sweep for every element is Task 10's job.
            this.addCommand({
                id: 'send-initiative-to-sidebar',
                name: 'Send initiative tracker to sidebar',
                editorCheckCallback: (checking: boolean, editor: Editor, ctx: MarkdownView | MarkdownFileInfo) => {
                    const file = ctx.file;
                    if (!file) return false;
                    if (!checking) {
                        void (async () => {
                            const content = await this.app.vault.cachedRead(file);
                            const alias =
                                initiativeElement.aliases.find((a) => listFences(content, a).length > 0) ??
                                initiativeElement.aliases[0];
                            await sendToSidebar(dseSidebarServices, file.path, alias, editor.getCursor().line);
                        })();
                    }
                    return true;
                },
            });
        }

        // D9 (Plan 15 Task 3): authoring scaffolders — one Insert command per element and a
        // /ds EditorSuggest, both pure loops over the registry (no per-element code). Editor
        // surfaces only: insert-at-cursor, never a rewrite.
        registerInsertCommands(this, frameworkV2.registry);
        this.registerEditorSuggest(new DsElementSuggest(this.app, frameworkV2.registry));

        // D9 (Plan 15 Task 4): key/enum autocomplete inside an already-open ds-* fence —
        // the inverse trigger of DsElementSuggest above (that one suppresses itself inside
        // any fence; this one only fires inside a ds-* fence). Registered as a second,
        // independent EditorSuggest.
        this.registerEditorSuggest(new DsSchemaSuggest(this.app, frameworkV2.registry));

        // D6 Task 10/11 (spec §4): the compendium search modal + insert commands, over the
        // typed-model accessor constructed above (right after sccResolver) and already
        // threaded into the render pipeline as cx.compendium. Only needs syncService
        // (the "sync now" affordance inside the search modal's empty state), which is in
        // hand by this point.
        this.compendiumIndex.registerWatchers(this);
        registerCompendiumInsertCommands(this, this.compendiumIndex, this.syncService);

        this.addCommand({
            id: 'sync-compendium',
            name: 'Sync compendium',
            callback: () => {
                // SC-646: empty on purpose. A failure was already reported: by
                // CompendiumSyncService.sync (the "compendium sync failed" Notice and its
                // console.error; it rethrows by design), or by syncCompendium's own catch.
                this.syncCompendium().catch(() => {});
            },
        });
        // SC-406 (Scott, 2026-10-16): the legacy `download-data-md-dse` alias ("Sync compendium
        // (legacy alias)") is gone — removed outright, not gated. A hotkey bound to it goes
        // silent; two sync entries in the palette was the worse trade. See migrating-to-7.md.
        // SC-125: the manual door into the same migration the first 7.0.0 sync offers.
        // Always available — a user who declined the prompt, stopped a run half-way, or
        // restored an old compendium folder from a backup can run it whenever. Idempotent
        // by construction: files already at their 7.0.0 paths are not in the plan.
        this.addCommand({
            id: 'migrate-compendium-layout',
            name: 'Migrate compendium from the pre-7.0.0 layout',
            callback: () => { this.migrateCompendium().catch(logMigrationFailure); },
        });
    }

    /**
     * Dependency schemas registered into the framework v2 `ValidationService` at load
     * (F1 §5). Protected + overridable purely so tests can drive a malformed-schema
     * scenario through the REAL `onload` lifecycle (see the Task 10 test) — production
     * always uses `FRAMEWORK_V2_DEPENDENCY_SCHEMAS`.
     */
    protected frameworkV2DependencySchemas(): readonly DependencySchema[] {
        return FRAMEWORK_V2_DEPENDENCY_SCHEMAS;
    }

    onunload() {
        this.unloaded = true;
        // F1 §4.5 cleanup semantics: SessionStore is the only framework v2 service
        // with explicit unload-time state to clear (plugin-scoped Map, "cleared when
        // the plugin unloads"). The rest (ValidationService/ThemeService/
        // PreferenceStore/ReferenceService/ElementRegistry/ElementPipeline) carry no
        // module-global state — they're constructed fresh in onload — so dropping the
        // reference is enough. SC-340: every reading-mode view IS now stored on the
        // plugin, via `viewRegistry` (a `plugin.addChild`) — its own `unload()`
        // (Component cascade) unloads every owned view before this method runs.
        this.frameworkV2?.services.session.clear();
        // D4: don't lose a pref change made in the last 250 ms before unload.
        this.prefsStorage?.flush();
        this.prefsStorage = undefined;
        this.frameworkV2 = undefined;
        // SC-340 fix round 1: drop the reference now that the registry (a plugin child)
        // has already unloaded — a stale plugin instance (reload/disable/re-enable) must
        // never read a torn-down registry as if it were still live.
        this.viewRegistry = null;

        // D8 Task 10 (Task 4 review carry-forward): drop the encounter hand-off closure
        // over this instance's dseSidebarServices — a stale plugin instance (reload/
        // disable/re-enable) must never fire against a torn-down services bundle. Encounter
        // views that outlive this unload (unlikely — the framework's own unload sweeps
        // them) degrade back to Task 4's "not wired in this build" Notice, same as before
        // Task 10 wired this at all.
        setEncounterSidebarHandoff(null);
        // SC-184 — same reasoning: the chrome menu's "Pin to sidebar" item holds a
        // reference to THIS instance's dseSidebarServices via registration.ts's own
        // late-bound seam; drop it so a stale instance never fires against a torn-down
        // bundle.
        unregisterDseSidebar();
    }

    /** F2 Task 10 — the sync options derived from live settings; also Task 11's
     *  Settings-tab handle for a "sync now" affordance.
     *
     *  SC-643: `root` is the RESOLVED Destination folder (an empty/whitespace-only field is the
     *  default folder, D1) and the result is `null` when the setting resolves to the vault
     *  root or outside the vault (D2) — never a root the sync engine may treat as "the
     *  compendium". The stored setting is not rewritten. */
    syncOptions(): SyncOptions | null {
        const destination = resolveCompendiumDestination(this.settings.compendiumDestinationDirectory);
        if (destination.kind !== 'folder') return null;
        return {
            root: destination.path,
            releaseTag: this.settings.compendiumReleaseTag || undefined,
            locale: this.settings.compendiumLocale,
        };
    }

    /** SC-643 (D2): `syncOptions()`, or — when the Destination folder is refused — the
     *  Notice naming the setting and `null`, so every entry point bails before it looks
     *  anything up, opens a window or writes.
     *  #273 (SC-700): a Destination that is an existing file, or sits under one (`Notes.md`,
     *  `Notes.md/sub`), is refused here too, with a Notice that names the file, before the
     *  release is downloaded. */
    private requireSyncOptions(): SyncOptions | null {
        const options = this.syncOptions();
        if (options === null) {
            new Notice(DESTINATION_REFUSED_NOTICE, 8000);
            return null;
        }
        const segments = options.root.split('/');
        for (let i = 1; i <= segments.length; i++) {
            const path = segments.slice(0, i).join('/');
            if (this.app.vault.getAbstractFileByPath(normalizePath(path)) instanceof TFile) {
                new Notice(destinationIsFileNotice(path), 8000);
                return null;
            }
        }
        return options;
    }

    /** GH #277: see `OldCompendiumFolderModal`. Nothing happens unless the user picks "Move them to trash". */
    private offerTrashOldRoot(report: SyncReport, newRoot: string): void {
        const left = report.leftInOldRoot;
        if (left === undefined || Object.keys(left.files).length === 0) return;
        this.openSyncWindow(() => new OldCompendiumFolderModal(this.app, left.root, newRoot, Object.keys(left.files).length, left.maybeEdited, () => {
            void (async () => {
                // The Destination may have been set back to the old folder while the window was open: its files are
                // then the next Sync's to look at, not the trash's. A Destination that is refused now gets the refusal
                // Notice, as a Sync would. A Destination moved to yet another folder needs no check here: the service
                // never trashes a path the current sync record (the manifest, not the setting) tracks.
                const latest = this.requireSyncOptions();
                if (latest === null) return;
                // without case, as the service's tracked-path checks: on macOS and Windows "ds compendium" IS "DS Compendium"
                if (normalizePath(latest.root).toLowerCase() === normalizePath(left.root).toLowerCase()) {
                    new Notice(DESTINATION_CHANGED_NOTICE, 8000);
                    return;
                }
                const busyNotice = this.syncService.busyNotice(); // read now: the other operation can end during the await
                const result = await this.syncService.trashOldRootFiles(left);
                if (result === null) {
                    new Notice(busyNotice);
                    // GH #146: no later Sync offers these files again, so the window that just closed opens again at once,
                    // to be answered when the other operation is done.
                    this.offerTrashOldRoot(report, newRoot);
                    return;
                }
                const n = (count: number, one: string, many: string): string => (count === 1 ? `1 ${one}` : `${count.toLocaleString('en-US')} ${many}`);
                if (result.trashed + result.changed + result.failed + result.noCopy === 0) {
                    new Notice(`Draw Steel Elements: nothing in "${left.root}" needed moving to the trash.`, 8000);
                    return;
                }
                new Notice(
                    (result.trashed > 0
                        ? `Draw Steel Elements: moved ${n(result.trashed, 'old compendium file', 'old compendium files')} from "${left.root}" to the trash.`
                        : `Draw Steel Elements: nothing was moved from "${left.root}".`) +
                    (result.changed > 0 ? ` Kept ${n(result.changed, 'file that changed or moved', 'files that changed or moved')} after the Sync.` : '') +
                    (result.noCopy > 0 ? ` Kept ${n(result.noCopy, 'file', 'files')} whose new copy in the Destination is missing.` : '') +
                    (result.failed > 0 ? ` ${n(result.failed, 'file', 'files')} could not be moved; see the developer console.` : ''),
                    8000);
            })().catch((error: unknown) => {
                console.error('Draw Steel Elements: moving the old compendium folder to the trash failed:', error);
                new Notice('Draw Steel Elements: moving the old compendium files to the trash failed. See the developer console.', 8000);
            });
        }));
    }

    /**
     * F2 Task 10 — the command/settings-button entry point. OD-6: on a genuinely
     * first sync (no manifest for THIS folder: none at all, or one written for another
     * Destination, SC-706) where the configured root already holds files, ask before
     * touching anything (SC-653): "Existing compendium folder found" (Keep everything /
     * move the folder to the vault's `.trash`, never a permanent delete) when the folder
     * looks like a compendium, otherwise "This folder already has files in it" (Cancel /
     * Sync into, no trash). A folder with no files syncs with no window (SC-701). Every
     * other call goes straight to `syncService.sync` (itself non-destructive by
     * construction — see CompendiumSyncService.applySync, Task 9).
     *
     * SC-243/O2/B1/B3: busy-locked for its WHOLE span, prelude included — the token is
     * acquired here, before `reconcile`/manifest-load/migration-detection ever run, and
     * released in `finally` on every exit path (success, a thrown error from the
     * prelude or from `sync`, and hand-off to the migration/legacy-folder modal alike).
     * A second call arriving while this one is in flight (double-click, either
     * `addCommand`, a modal callback re-entering this method — it never does, but the
     * guard is here regardless) gets `null` back from `beginOperation` and bails
     * immediately with the ticket's exact-wording Notice, never touching the vault.
     * The two direct `syncService.sync(...)` calls below hand this SAME token through
     * (`heldToken`) so `sync()` never tries to acquire its own and refuse itself
     * (B3's no-self-deadlock requirement) — see `CompendiumSyncService.beginOperation`'s
     * doc for the full reasoning. By the time a user acts on the `LegacyCompendiumModal`/
     * `CompendiumMigrationModal` further down, this method has already returned and
     * released the lock, so those are correctly their own, independently-guarded busy
     * spans (O2's "later syncs from modal callbacks... are busy for their own
     * duration") — SC-243 fix round 1 (review L1) made `LegacyCompendiumModal`'s choice
     * and `syncAnyway` acquire their OWN token and hand it into `sync(options, token)`
     * the same lock-first way (trash/markSettled happens under the lock too, not just
     * the sync), and `syncAfter` does the same since GH #146.
     */
    async syncCompendium(): Promise<void> {
        // SC-643: a Destination folder that is the vault root is refused before anything
        // else — no busy lock, no lookup, no window, no write, no trash.
        const options = this.requireSyncOptions();
        if (options === null) return;
        const token = this.syncService.beginOperation('sync');
        if (token === null) {
            new Notice(this.syncService.busyNotice());
            return;
        }
        let syncStarted = false;
        try {
            // SC-125: adopt anything a previous (possibly interrupted) migration moved
            // BEFORE any sync reads the manifest — otherwise those files look like user
            // content squatting on compendium paths and get skipped forever.
            await this.migrationService.reconcile(options.root);
            const manifest = await this.manifestStore.load();
            // SC-125 (review H2): the offer is also owed when the user declined it or
            // stopped a run part-way. After a partial run the manifest is no longer null,
            // so the manifest-absence arm alone could never re-offer.
            const migrationPending = await this.migrationService.isPending();
            // SC-706: a manifest written for ANOTHER Destination says nothing about this folder.
            // For the first-sync check below it counts as no manifest: the new folder's files were
            // not installed by the plugin, and a sync into it asks first (when it holds files).
            const manifestHere = manifest !== null && typeof manifest.root === 'string'
                && normalizePath(manifest.root) === normalizePath(options.root);
            if (!manifestHere || migrationPending) {
                const root = this.app.vault.getAbstractFileByPath(normalizePath(options.root));
                // SC-125 trigger, stated exactly. The offer appears when:
                //   (a) no sync manifest exists (7.0.0+ has never synced here) OR the user
                //       has an outstanding declined/incomplete migration; AND
                //   (b) the configured root is a folder that already has children; AND
                //   (c) at least LEGACY_DETECTION_THRESHOLD files under it sit at exact
                //       pre-7.0.0 compendium paths — or, when (a) is an outstanding
                //       migration, even ONE such file, since a partly-finished run can
                //       leave fewer than the threshold behind.
                // A fresh install fails (b) (no folder at all, or an empty one) and would
                // fail (c) anyway. A vault that finished migrating and synced fails all three.
                // SC-643 (D3): never the vault root, even if a path got here despite the
                // resolver (the window below would offer to trash it).
                if (root instanceof TFolder && isVaultRootFolder(root)) {
                    new Notice(DESTINATION_REFUSED_NOTICE, 8000);
                    return;
                }
                if (root instanceof TFolder && root.children.length > 0) {
                    const detection = this.migrationService.detect(options.root);
                    if (detection.isLegacyLayout || (migrationPending && detection.legacyPaths > 0)) {
                        // GH #271: when every old file is blocked by a file already at its new path, there is
                        // nothing to move and nothing a sync could make impossible, so the sync carries on below:
                        // into the first-sync window, or straight into the sync when this folder has a manifest.
                        const outcome = await this.offerMigration(options.root);
                        if (outcome !== 'nothing-to-move') return;
                    } else if (migrationPending) {
                        // Nothing left to migrate — stop re-offering and carry on.
                        await this.migrationService.markSettled(options.root);
                    }
                    if (manifestHere) {
                        syncStarted = true;
                        await this.syncService.sync(options, token);
                        return;
                    }
                    // SC-653: a folder with no FILE in it (empty, or only empty subfolders: SC-701)
                    // has nothing to ask about — it syncs below like any first sync. One that holds
                    // files gets a window: "Existing compendium folder found" (trash offered) only
                    // when it looks like a compendium, otherwise "This folder already has files in
                    // it" with no trash button. Both entry paths come through here: no manifest at
                    // all, and a manifest written for ANOTHER Destination (SC-706) — so a move to
                    // the parent (`Notes/DS Compendium` -> `Notes`) gets the no-trash window.
                    const folder = this.migrationService.assessFolder(options.root);
                    if (folder.filesInRoot === 0) {
                        syncStarted = true;
                        await this.syncService.sync(options, token);
                        return;
                    }
                    // LegacyCompendiumModal's onChoice callback is declared `(trashOldRoot:
                    // boolean) => void` (fire-and-forget from the modal's own click handler,
                    // never awaited there either) -- an `async` callback passed directly
                    // trips `no-misused-promises`. Wrap in an async IIFE instead, ending in a
                    // `.catch` (SC-646: `reportUnlessSyncReported`) so nothing is left unhandled:
                    // same fire-and-forget execution/ordering as before.
                    //
                    // SC-243 fix round 1 (review L1): lock-first. This callback fires well
                    // after `syncCompendium`'s own span has released the lock (the modal was
                    // just opened, awaiting a click), so it is correctly its own busy span —
                    // but trashing `root` is destructive and `root` is the SAME folder a
                    // concurrently-started sync (hotkey/command palette while the modal sits
                    // open) would be writing into. Acquiring the lock here, before the folder is
                    // checked and the trash is handed to `sync()`, closes that window: a sync already
                    // in flight refuses this choice (Notice, no trash, no second run) instead of losing
                    // the root out from under the running sync.
                    this.openSyncWindow(() => new LegacyCompendiumModal(this.app, options.root, folder, (trashOldRoot) => {
                        // SC-646: see `reportUnlessSyncReported` for the catch at the end.
                        let syncStarted = false;
                        (async () => {
                            const trashToken = this.syncService.beginOperation('sync');
                            if (trashToken === null) {
                                new Notice(this.syncService.busyNotice());
                                return;
                            }
                            try {
                                // SC-643 (D2): the setting may have been changed to the vault root
                                // while this window sat open — refuse before trashing anything.
                                const latest = this.requireSyncOptions();
                                if (latest === null) return;
                                // SC-643 (review L1): the window named `options.root`. If the setting
                                // now points somewhere else, that answer no longer describes what a
                                // sync would write into — trash nothing and sync nothing; the user
                                // runs Sync again and gets the first-sync check for the new folder.
                                if (latest.root !== options.root) {
                                    new Notice(DESTINATION_CHANGED_NOTICE, 8000);
                                    return;
                                }
                                // #268: the trash waits inside `sync` until the new release is downloaded and
                                // read (`beforeApply`), so a failed lookup or download leaves the folder as it was.
                                let trashOld: (() => Promise<boolean>) | undefined;
                                // SC-653: only a folder that looked like a compendium when the window
                                // opened was ever offered the trash; the other window cannot ask for it.
                                if (trashOldRoot && folder.looksLikeCompendium) {
                                    // SC-643 (D3): the vault root is never handed to the trash,
                                    // whatever path got us here.
                                    if (isVaultRootFolder(root)) {
                                        new Notice(DESTINATION_REFUSED_NOTICE, 8000);
                                        return;
                                    }
                                    // SC-653 (review LOW-1): the window described the folder as it was when it
                                    // opened. Something outside Obsidian (a sync, a file manager, a git pull) can
                                    // change it while the window sits open, and a rename moves the captured folder
                                    // in place. So at the click: the folder must still be at the path the window
                                    // named, and must still look like a compendium with no more other files than
                                    // the window said. Otherwise nothing is moved or synced.
                                    const folderIfUnchanged = (): TFolder | null => {
                                        const now = this.app.vault.getAbstractFileByPath(normalizePath(options.root));
                                        const again = this.migrationService.assessFolder(options.root);
                                        return !(now instanceof TFolder) || now.path !== normalizePath(options.root) || root.path !== now.path
                                            || !again.looksLikeCompendium
                                            || again.filesInRoot - again.compendiumFiles > folder.filesInRoot - folder.compendiumFiles
                                            ? null : now;
                                    };
                                    if (folderIfUnchanged() === null) {
                                        new Notice(FOLDER_CHANGED_NOTICE, 8000);
                                        return;
                                    }
                                    trashOld = async () => {
                                        // #268: the download takes a while, so the folder is looked at again right before the move.
                                        // The folder found NOW is the one moved, never the object captured when the window opened.
                                        const current = folderIfUnchanged();
                                        if (current === null) {
                                            new Notice(FOLDER_CHANGED_IN_DOWNLOAD_NOTICE, 8000);
                                            return false;
                                        }
                                        // SC-653 (D2): never a permanent delete. `fileManager.trashFile`
                                        // follows Obsidian's "Deleted files" option, and under "Permanently
                                        // delete" that is `vault.delete` — this folder could hold the user's
                                        // own notes. `vault.trash(folder, false)` always moves it into the
                                        // vault's own `.trash` folder (a plain rename that never overwrites;
                                        // on any failure it throws and nothing is removed). Obsidian's review
                                        // lint warns about this call (`prefer-file-manager-trash-file`); that one
                                        // warning is expected and stays (`npm run lint:review` lists it; the rule
                                        // is off for main.ts in eslint.config.mjs, with the reason).
                                        await this.app.vault.trash(current, false);
                                        new Notice(folderTrashedNotice(options.root), 8000);
                                        return true;
                                    };
                                }
                                syncStarted = true;
                                await this.syncService.sync(latest, trashToken, trashOld);
                            } finally {
                                this.syncService.endOperation(trashToken);
                            }
                        })().catch((error: unknown) => reportUnlessSyncReported(error, syncStarted));
                    }));
                    return;
                }
            }
            syncStarted = true;
            await this.syncService.sync(options, token);
        } catch (error: unknown) {
            reportUnlessSyncReported(error, syncStarted);
            throw error;
        } finally {
            this.syncService.endOperation(token);
        }
    }

    /**
     * SC-125 — the manual command. Same engine and same dialog as the first-sync
     * offer, reachable at any time.
     */
    async migrateCompendium(): Promise<void> {
        const options = this.requireSyncOptions();
        if (options === null) return;
        await this.offerMigrationLocked(options.root);
    }

    /**
     * GH #146: `offerMigration` under the busy lock, so that no Sync writes into the folder while it is being
     * checked, and a second press during the check opens no second window. Returns false only when another
     * operation already holds the lock; the user has been told then. Not for `syncCompendium`, which holds the
     * lock itself.
     */
    private async offerMigrationLocked(root: string): Promise<boolean> {
        const token = this.syncService.beginOperation('migrate');
        if (token === null) {
            new Notice(this.syncService.busyNotice());
            return false;
        }
        try {
            await this.offerMigration(root);
            return true;
        } finally {
            this.syncService.endOperation(token);
        }
    }

    /**
     * Build the dry-run plan and put it in front of the user.
     *
     * Review H2: this never chains into a sync on its own while a move is still possible.
     * A sync creates every destination and so makes the remaining moves impossible — that
     * is a decision only the user gets to make, from a button that says so. Declining or
     * dismissing leaves the compendium untouched, stopping half-way keeps the moves already
     * made, and each of these re-arms the offer.
     *
     * Returns 'nothing-to-move' only when the plan moves no file because every old file's
     * 7.0.0 path is already taken, and a Notice explains why nothing moves. A caller that
     * was about to sync may then go on, since no move is left for the sync to make
     * impossible (GH #271). That case does NOT settle the folder: a declined or stopped
     * migration stays owed, so each Sync plans again and offers the move as soon as a
     * blocking file is gone. Every other outcome returns 'handled'.
     */
    private async offerMigration(root: string): Promise<'nothing-to-move' | 'handled'> {
        // SC-643 (D3): the vault root is never the migration root, whatever reached here.
        if (isVaultRootPath(root)) {
            new Notice(DESTINATION_REFUSED_NOTICE, 8000);
            return 'handled';
        }
        const notice = new Notice('Draw Steel Elements: checking the compendium layout…', 0);
        let plan: MigrationPlan;
        try {
            plan = await this.migrationService.plan(
                root, (done, total) => notice.setMessage(
                    `Draw Steel Elements: checking the compendium layout… ${done}/${total}`));
        } catch (error: unknown) {
            // Review L5: a throwing plan used to escape into a discarded promise, so the
            // user saw the "checking…" notice hang and then nothing at all.
            const message = error instanceof Error ? error.message : String(error);
            console.error('Draw Steel Elements: could not plan the compendium migration:', error);
            new Notice(`Draw Steel Elements: could not check the compendium layout — ${message}`, 8000);
            return 'handled';
        } finally {
            notice.hide();
        }

        if (plan.renames.length === 0) {
            if (plan.detection.filesInRoot === 0 || plan.blocked.length === 0) {
                await this.migrationService.markSettled(root);
                new Notice(plan.detection.filesInRoot === 0
                    ? `Draw Steel Elements: nothing to migrate — "${root}" is empty.`
                    : 'Draw Steel Elements: nothing to migrate — no pre-7.0.0 compendium files found.', 6000);
                return 'handled';
            }
            // GH #271: old-layout files whose new paths are all taken are not "no files found". The planner
            // blocks a file only when its 7.0.0 path is in the vault already or claimed by an earlier rename,
            // and with no rename planned nothing was claimed.
            const n = plan.blocked.length;
            new Notice(n === 1
                ? 'Draw Steel Elements: nothing to migrate — one pre-7.0.0 compendium file stays where it is, ' +
                  'because its 7.0.0 path is already taken.'
                : `Draw Steel Elements: nothing to migrate — ${n} pre-7.0.0 compendium files stay where they are, ` +
                  'because their 7.0.0 paths are already taken.',
                10000);
            return 'nothing-to-move';
        }

        const declined = () => {
            (async () => {
                await this.migrationService.markDeclined(root);
                new Notice(
                    'Draw Steel Elements: compendium left as it is, and NOT synced — syncing now ' +
                    'would create the new files and make the move impossible. You will be asked ' +
                    'again next time you sync.', 10000);
            })().catch((error: unknown) => console.error('Draw Steel Elements: could not record the declined compendium migration:', error));
        };

        this.openSyncWindow(() => new CompendiumMigrationModal(this.app, plan, {
            // GH #146: a run holds the busy lock until its last file is done, even after its window is closed.
            run: (onProgress, shouldAbort, linksAutomatic) => {
                const token = this.syncService.beginOperation('migrate');
                if (token === null) {
                    new Notice(this.syncService.busyNotice());
                    return null;
                }
                return this.migrationService.execute(plan, { onProgress, shouldAbort, linksAutomatic })
                    .finally(() => this.syncService.endOperation(token));
            },
            decline: declined,
            // SC-243 fix round 1 (review L1, owner FOLD): same lock-first pattern as the
            // legacy-modal choice above. `markSettled(root)` itself isn't destructive, but
            // acquiring before it (rather than only before `sync()`) means a concurrent
            // sync's refusal is reported honestly up front, instead of settling migration
            // state and only then discovering the sync itself was refused.
            syncAnyway: () => {
                // SC-646: see `reportUnlessSyncReported` for the catch at the end.
                let syncStarted = false;
                (async () => {
                    const anywayToken = this.syncService.beginOperation('sync');
                    if (anywayToken === null) {
                        new Notice(this.syncService.busyNotice());
                        return;
                    }
                    try {
                        const latest = this.requireSyncOptions();
                        if (latest === null) return;
                        // GH #278: the window was about `root`. If the setting names another folder now, sync nothing
                        // and settle nothing here: the next Sync checks that folder for itself, and `root` is still
                        // offered the move if the setting comes back to it.
                        if (latest.root !== root) {
                            new Notice(DESTINATION_CHANGED_NOTICE, 8000);
                            return;
                        }
                        // SC-710: adopt what the interrupted run moved BEFORE the Sync; the Sync then
                        // forgets the migration's list (`beforeManifestSave`), so anything still
                        // un-adopted here would stay legacy for good.
                        await this.migrationService.reconcile(latest.root);
                        await this.migrationService.markSettled(root);
                        syncStarted = true;
                        await this.syncService.sync(latest, anywayToken);
                    } finally {
                        this.syncService.endOperation(anywayToken);
                    }
                })().catch((error: unknown) => reportUnlessSyncReported(error, syncStarted));
            },
            finishRemaining: (report) => {
                (async () => {
                    // GH #146: refused, and the summary has closed: say what is still to go, and how to go on.
                    if (!(await this.offerMigrationLocked(root))) this.announceMigration(report);
                })().catch(logMigrationFailure);
            },
            syncAfter: (report) => {
                this.announceMigration(report);
                const latest = this.requireSyncOptions();
                if (latest === null) return;
                if (latest.root !== root) { // GH #278: as in `syncAnyway`
                    new Notice(DESTINATION_CHANGED_AFTER_MOVE_NOTICE, 8000);
                    return;
                }
                // SC-710: reconcile first (the Sync forgets the migration's list), then sync. A failure of
                // `sync` is reported by `sync` itself (SC-646); one before it by the catch below.
                let syncStarted = false;
                (async () => {
                    // GH #146: the lock before the reconcile: another operation can have started while the summary was open.
                    const token = this.syncService.beginOperation('sync');
                    if (token === null) {
                        new Notice(this.syncService.busyNotice());
                        return;
                    }
                    try {
                        await this.migrationService.reconcile(latest.root);
                        syncStarted = true;
                        await this.syncService.sync(latest, token);
                    } finally {
                        this.syncService.endOperation(token);
                    }
                })().catch((error: unknown) => reportUnlessSyncReported(error, syncStarted));
            },
            dismissed: (report) => {
                if (report === null) { declined(); return; }
                this.announceMigration(report);
            },
            failed: (error) => {
                const message = error instanceof Error ? error.message : String(error);
                console.error('Draw Steel Elements: the compendium migration failed:', error);
                new Notice(
                    `Draw Steel Elements: the compendium migration stopped on an error — ${message}. ` +
                    'Files already moved stayed moved; run the migration command again to finish, ' +
                    'and do not sync first.', 12000);
            },
        }));
        return 'handled';
    }

    /** GH #270: the sync and migration windows close with the plugin. One that was about to open when the plugin was
     *  turned off (the layout check before it takes a while) does not open at all.
     *  Closing one this way counts as dismissing it: at the migration preview that records "Not now" and shows its
     *  Notice, and a run in progress stops after its file in flight and still says how many files moved. */
    private openSyncWindow(factory: () => DseModal): void {
        if (this.unloaded) return;
        openManagedModal(this, factory);
    }

    /** One Notice after a migration run, pointing at the report note for the detail. */
    private announceMigration(report: MigrationReport): void {
        const tail = report.reportNotePath !== null
            ? ` Full details: "${report.reportNotePath}".`
            : '';
        // #339: "updated" only when the links setting was on at the move; with nothing moved, no word about links.
        const links = report.migrated.length === 0 ? ''
            : report.linksAutomatic === true ? ' Links in your notes were updated by Obsidian.'
            : ` Some links in your notes may need fixing${report.reportNotePath !== null ? ': see the report note' : ''}.`;
        new Notice(
            report.aborted
                ? `Draw Steel Elements: stopped after moving ${report.migrated.length} file(s); ` +
                  `${report.remaining} still to go. Run "Migrate compendium from the pre-7.0.0 ` +
                  `layout" to finish before syncing.${tail}`
                : `Draw Steel Elements: ${report.migrated.length} compendium file(s) moved to the ` +
                  `7.0.0 layout.${links}${tail}`,
            10000);
    }

    async loadSettings() {
        this.settings = migrateSettings(await this.loadData());
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }
}
