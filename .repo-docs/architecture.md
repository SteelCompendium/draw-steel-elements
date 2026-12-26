# Architecture

## System Overview

Every `ds-*` element is declared as an `ElementDefinition` in `src/elements/` and rendered
by **Element Framework v2** (`src/framework/`): a registry, a render pipeline and a view
base class. The definition says how to parse the block's YAML and which view draws it; the
framework does the rest. There is one rendering strategy. Vue 3 was used from 2025-08 and
removed in 2026-07 (see `decisions/`); the remaining hand-written processors moved onto the
framework right after that.

```
┌───────────────────────────────────────────────────────────────────────────┐
│ Obsidian                                                                  │
│                                                                           │
│  note with ```ds-* blocks (Reading view, Live Preview)                    │
│        │                                                                  │
│        ▼                                                                  │
│  main.ts (plugin entry, onload)                                           │
│    ├── initializeElementFrameworkV2      services + registry + pipeline   │
│    ├── registerFrameworkElementDefinitions        src/elements/*          │
│    ├── registerFrameworkElements   one code block processor per alias     │
│    ├── compendium    SccResolver, CompendiumIndex, sync, migration        │
│    ├── authoring     insert commands, /ds, field suggestions              │
│    └── sidebar       only with `experimental` on                          │
└───────────────────────────────────────────────────────────────────────────┘
```

## Components

### Plugin Entry (`main.ts`)

- **Responsibility:** Loads settings and reads the `experimental` switch, adds the settings
  tab, builds the framework service bundle (`initializeElementFrameworkV2`) and the
  compendium services (`SccResolver`, `CompendiumIndex`, `CompendiumSyncService`,
  `CompendiumMigrationService`), populates the registry
  (`registerFrameworkElementDefinitions`), wires it into Obsidian
  (`registerFrameworkElements`), and registers the `scc.v1:` link handling, the authoring
  commands and suggesters, the sync and migrate commands and, with `experimental` on, the
  sidebar. `onunload` clears `SessionStore` and flushes pending preference writes.
- **Depends on:** `src/framework/*`, `src/elements/*`, `src/authoring/*`, `src/refs/*`,
  `src/services/*`, `src/data/*`, `src/views/*`, `src/model/*`, `src/prefs/*`, `src/utils/*`
- **Depended on by:** Obsidian app (plugin lifecycle)

### What is left of the old processors

No element renders through a hand-written processor any more. What remains:

- `src/drawSteelAdmonition/EncounterData.ts`: the encounter data types and helpers that the
  initiative, conditions and stamina code import.
- `src/drawSteelAdmonition/negotiation/`: sub-views that `NegotiationView` mounts.

### Framework v2 (`src/framework/`)

Element Framework v2 took over Vue's role (declarative components, structured lifecycle,
one error boundary) with a small, Obsidian-decoupled-where-possible layer purpose-built
for this plugin. Element authors declare an `ElementDefinition`; the framework handles
everything else (parsing, validation, ref resolution, mounting, error rendering,
lifecycle cleanup, persistence write-back).

| File | Responsibility |
|------|-----------------|
| `experimental.ts` | SC-406 — the 7.0.0 release gate: `"experimental": true` in `data.json` (absent = off), undocumented, not in the Settings UI or `DEFAULT_SETTINGS`. Read ONCE in `main.ts onload` (`setExperimental(readExperimentalSetting(settings))`, right after `loadSettings`); every other module asks `isExperimental()`. **Default is OFF** — so tooling that never loads a `data.json` (the docs/harness build) sees the shipped state; tests (`test/setup/experimental-on.ts`, `test/mocks` `Plugin.loadData`), the visual harness (`visual-harness/entry.ts`) and the lifecycle/camera scratch vaults (`data.json`) opt IN so no fixture or gate moves — except `npm run docs-shots`: its Obsidian half (`obsidian-camera.mjs --docs`) forces the switch OFF (`seedExperimental(file, false)`) so docs images depict the shipping product, and its browser half (harness, ON) is guarded by `visual-harness/docs-deferred-guard.cjs`, which rejects a manifest entry for a `deferred` element. OFF: the nine `ElementDefinition.deferred` elements (`ds-encounter`/`project`/`party`/`conditions`/`resource`/`surges`/`tokens`/`roll`/`hero`) are effectively `hidden` (`isDefinitionHidden`: `/ds`, Insert commands) and `ElementPipeline.run` renders `renderDeferredCard` for them before touching the block's source (no parse, view, write or anchor); the sidebar (`registerDseSidebar`, ribbon, the three commands, the encounter hand-off, the Pin/Unpin menu items) is not registered; `activePrefDescriptors()` omits `authoringControls` and `printPreview`. The legacy `download-data-md-dse` alias is removed outright (not gated). |
| `registry.ts` | `ElementRegistry` — pure in-memory `id`/alias → `ElementDefinition` lookup. No Obsidian coupling; unit-testable without a real `Plugin`. Rejects duplicate ids/aliases and `shape: "persisted"` definitions missing `serialize`. |
| `pipeline.ts` | `ElementPipeline` — the render pipeline: parse → validate (AJV) → resolve refs → `createView` → mount, behind **one** error boundary (`renderErrorCard`, four failure stages: `parse`/`schema`/`reference`/`render`). Constructed once per plugin load with the service bundle; `run()` executes once per rendered block instance. |
| `view.ts` | `ElementView<M>` — abstract view lifecycle base (extends Obsidian `Component`). Owns DOM (`rootEl`) and the current model; subclasses implement `onMount` (required) and optionally `onUpdate`. Implements the debounced (~400ms) `persist()` write-behind path for `shape: "persisted"` elements, flushed on unload. Re-exports `HeroPanel<S>`, which lives in `kit/HeroPanel.ts`. |
| `context.ts` | `RenderContext` — the immutable per-block-instance DTO the pipeline builds and hands to `createView`/views: `app`, `plugin`, `settings`, `host`, `mode`, and the service seams (`theme`, `prefs`, `refs`, `session`, plus the optional `roll` — a real `RollService` since D5, supplied by the pipeline; see "Rolling" below). Frozen at construction. |
| `host/BlockHost.ts` | The `BlockHost` interface — the single seam between a mounted `ElementView` and *where* it lives (`containerEl`, `canPersist`, `replaceSource()`, `addChild()`, `getBlockInfo()`, `blockKey()`). `RenderMode` is `"reading" \| "live-preview" \| "sidebar"`. |
| `host/ReadingModeBlockHost.ts` | The `BlockHost` for blocks drawn by Obsidian's code block processors, in Reading view and in Live Preview (`mode` is `'reading'` in both). Fixes two legacy bugs of the former `src/utils/CodeBlocks.ts`'s approach (that file was deleted in SC-454): atomic read-modify-write via `Vault.process` (no lost updates from concurrent edits) and fence-language preservation on write-back (no silent alias-to-canonical rewriting). SC-343: keeps a durable identity (last known body/line/language), splices at the section range only when the live content there still holds that body, otherwise re-locates the block by body (nearest line; identical twins by distance), and drops an unplaceable write via `droppedWriteNotice.ts`. SC-340: registry-owned — `rebind(el, ctx)` re-points the host at the section that just adopted its view; `notePersistIntent()` only refreshes the host's durable position (`readSection()`), called at `persist()` time, ~400ms before the write — the claim ticket itself is recorded by `ViewRegistry.noteWrite` inside `replaceSource`, immediately before the `Vault.process` call, so the echo rebuild it causes can claim its own view back. SC-544: `replaceSource` first writes every other pending view of the note (`ViewRegistry.flushPendingWrites`, synchronous, before its own `readSection()`), so a second click inside the first block's debounce is placed through an element still on its own block. |
| `host/droppedWriteNotice.ts` | SC-343: the dropped-write Obsidian Notice ("…was not saved — the block changed on disk first."), at most one per note per 5 s, plus a `console.warn` on every drop. |
| `host/viewRegistry.ts` | SC-340 — `ViewRegistry`: a plugin-scoped `Component` that OWNS every reading-mode `ElementView`, so a view can outlive the section it was drawn in. `own()` takes a freshly mounted view; `noteWrite()` records a claim ticket (body + timestamp) before a write; `claim(docId, sourcePath, body)` hands back the one live, unclaimed view whose recent own write produced exactly that body (newest matching ticket wins — a multiple-candidate match is recorded in `stats.ambiguous` but still resolved, never refused on that alone), refusing only on a same-docId+position collision (§6.2); `release()` unloads a view for real (its registered flush-on-unload runs after callbacks registered later, e.g. a modal's close — Components unload children LIFO). `stats` (`claims`/`misses`/`releases`/`ambiguous`/`collisions`) is what the gate and `liveEntries()` (`app.plugins.plugins['draw-steel-elements'].viewRegistry`) inspect. Kill switch: `enabled` (`viewAdoption !== false` in `data.json`, default ON, not in Settings UI). |
| `host/adoptView.ts` | SC-340 — `adoptView(registry, entry, el, ctx)`: re-points the host at the new section and moves the view's root into the new (still-detached) `el` SYNCHRONOUSLY, so Obsidian measures/inserts the section with its real content. The root carries `data-dse-moving` (`MOVING_ATTR`) for the exact duration of the move — Chromium fires a focused input's `blur`/`change` DURING `appendChild` itself, while the node is still connected, so `!el.isConnected` alone can't catch it; a control (the kit stepper) that must not commit a half-typed draft on that blur checks the marker via `closest()` instead. `captureFocus`/`restoreFocusWhenConnected` save and restore focus + caret across the move (5000 ms backstop; never steals focus back if the user has already clicked elsewhere). If a hovering pointer was on the root before the move (asked as `[data-dse-element]:hover`: a popout document is in quirks mode, where a bare `:hover` matches links only), the root gets `data-dse-chrome-hold` after it, which keeps the chrome panel revealed until the next `mousemove` or `mouseover` (`mouseover` because a wheel scroll moves the card from under a still pointer without a `mousemove`; it also ends when the pointer leaves the window, or after 10 s; GitHub #332; a Live Preview pane rebuilds the card instead, and `livePreviewChromeHold.ts` gives the new root the same hold, #334). |
| `host/pressCarry.ts` | GitHub #342 / #368 — `PressCarry` (`ViewRegistry.presses`): a mouse or Space press whose card is redrawn before it comes up still counts. See "A press across a redraw" below. |
| `host/draftBoxes.ts` | GitHub #370 — `DraftBoxes`, opt-in per view (the project's roll form, the party's "Victories to award"): what is typed or ticked in a box no write carries is kept when the card is drawn again. A view calls `keep(name, box, owner)` as it builds a box and `reset(...names)` in the button that uses it. A new view takes over from the one card of the same block in the same Reading view, editor or embed, only while that view is loaded, or after that until the next timer unless its card has no place any more (the note left the pane); identical blocks that cannot be told apart get fresh boxes. The rules are in the file header. |
| `host/remountReused.ts` | SC-481 — `ReusedElementRemounter`: when a block with identical twins is written, Obsidian hands the written block's OLD rendered element to the next identical block below it and calls no processor for it, so the element keeps the writer's live view (wrong value at the twin, a click writes the writer's block, and the element is emptied once the writer is adopted). Every processor call now (a) `remountVacated`: draws a fresh view into the element the adoption left, if Obsidian still resolves a section for it, and (b) `reconcile(sourcePath)`: releases and redraws any live view of the note whose element now sits on a plain, closed fence whose body is not the view's `knownBody` (`ReadingModeBlockHost.reusedBlockBody`, read-only; an element still on the line the view's last write landed at is its own block waiting for its rebuild, and a quote/callout window is read for the fence inside it by the one shared test `fenceOnElement`, which `remountVacated` uses too; Live Preview callout widgets get no section and no processor call after a write, so they are judged from the editor instead: see `host/livePreviewReconcile.ts`). `reconcile(sourcePath, within?)` takes the editor view of an editor update (SC-537): then only the views drawn inside that editor are judged, a callout widget by the section that editor reports for it. Scoped by path, not docId: Live Preview gives every widget its own random docId. The claim collision guard (`viewRegistry.ts`) compares the line the winner's write LANDED at (`lastWriteLineStart`), not a live read of an element Obsidian may have reused. Gate: lifecycle G-S53. |
| `host/livePreviewReconcile.ts` | SC-537 — `livePreviewReconcileExtension(remounter)`: one CodeMirror `EditorView.updateListener` (registered with `plugin.registerEditorExtension` in `registerFrameworkElements.ts`). With two identical callouts in Live Preview, after a write to the upper one Obsidian hands its OLD widget (and the writer's live view) to the lower slot without calling a processor, and a callout widget's `getSectionInfo` is null, so SC-481's processor-time `reconcile` never sees it. On every doc-changing, scroll (`viewportChanged`) and selection (`selectionSet`) update (a twin whose widget was off screen, or raw source, when the write landed is handed the writer's widget too, and CodeMirror attaches it later in such an update) the listener takes the note path from `editorInfoField` and runs `reconcile(path, update.view)`: the views inside that editor whose widget is a Live Preview callout are judged by `ReadingModeBlockHost.reusedBlockBody(linesOf, scope)`, with the callout section CodeMirror reports (`posAtDOM`) over the update's own document text, and a view whose widget now sits on another block is released (`reused-by-twin`) and redrawn from that block, before the user can click it. Plain Live Preview widgets, Reading views and other panes are not judged here (the `lastWriteLine` skip and the SC-455 ordinal rule are unchanged; each pass reads a callout's block list once, `quoteOrdinal`'s `cache`, because the pass now runs on every scroll). Gate: lifecycle G-S57 (2 callouts, form Save, 3 callouts, two blocks per callout, nested, far apart, a title click right after the write). |
| `host/replugRemount.ts` | SC-545 — a plugin off/on with a note open in Live Preview. Obsidian answers the processors' (un)registration (`post-processor-change`) by re-rendering Reading views and rebuilding Live Preview CODE-BLOCK widgets, but a Live Preview callout (`.cm-embed-block.cm-callout`) or embed (`.internal-embed`) widget is reused while its text is unchanged and keeps its cached DOM, so no processor runs for it: the card in it is the OLD instance's (its view unloaded, its `registerDomEvent` listeners gone, owned by no live `ViewRegistry`) and a click did nothing. **A (normal path):** `ViewRegistry.onunload` calls `stashForReplug(entries)` (after every view has unloaded and flushed), which leaves on each live card's element in such a widget `{ v: 1, ctx, alias, body }` under the key `__dseReplugV1` plus `data-dse-replug`; the new instance's `ReplugRemounter.run()` (from `workspace.onLayoutReady`, registered in `registerFrameworkElements.ts`) empties each marked element (`replaceChildren` removes the old root and with it the click shield's listeners) and draws a fresh card with `ReusedElementRemounter.mount`, using the widget's own `ctx` so the new render child is bound to the widget. **The stash is a cross-version contract** (an update: the old build writes, the new one reads): the key carries the version, it holds only Obsidian-owned objects and plain data (never a reference into the instance that wrote it), and `readReplugStash` validates the shape — a stash it cannot read is dropped and the note is left to B. **B (fallback, rare):** after A settles, a view that still has a raw DSE fence or a DSE card no live view owns inside a callout/embed widget (a write that was pending at disable, a note opened while the plugin was off, the first update from a build without the stash, and an embed whose card Obsidian replaced with the raw fence while the plugin was off: seen on some toggles at SC-545 r4, not reproduced in the r5 re-review's 18 toggles, trigger not identified, and the embed's renderer does not listen to `post-processor-change`; nothing redraws it after enable) is rebuilt with `setViewData(getViewData(), true)` + its ephemeral state, then the pixel `scrollTop` is put back (measured 0 px shift in a tall note, 476 px without it); this costs the note's undo history and redraws every widget, so a normal off/on must never reach it (asserted). **Off-page cards (SC-545 r4):** a card CodeMirror had taken out of the page at the toggle (about a screen or more from the visible part of the note; its widget keeps its DOM, detached) is stashed too (a detached root is judged by the widget classes alone) and is drawn when the editor puts that DOM back: `livePreviewReconcileExtension(remounter, replug)` calls `ReplugRemounter.remountReattached(update.view.dom)` on every doc/viewport/selection update, which is one `querySelector` when nothing is marked (about 4-7 µs; no measurable change in a 300-keystroke or scroll loop). **Not covered:** cards on a canvas and in hover popovers (not markdown leaves); during the one-time update from a build that never stashed, a card that is off the page stays dead until the note is reopened (B sees only what is in the page, and no rebuild is run at scroll time). `dispose()` (plugin unload) makes a run that is still in flight harmless: the emptied elements are marked again for the next instance. Gate: lifecycle G-S63 (phases a-h), jest `test/dom/framework/replugRemount.test.ts`. |
| `host/livePreviewFocusCarry.ts` | SC-602 — keyboard focus across an element's OWN save in Live Preview. `carryOwnSaveFocus(entry)` (called from `ViewRegistry.beforeRelease`, plus a CodeMirror `ViewPlugin` for the identical-twin hand-off) remembers the focused control (`captureControlFocus`) and arms a one-shot successor request (`armSuccessorFocus`, SC-518's machinery in `chrome/focusHandoff.ts`) keyed by the block the write landed in; the new mount's `claimChromeFocus` focuses the control's successor. See "Keyboard focus across an own save in Live Preview" below. |
| `host/livePreviewStateCarry.ts` | SC-605 — a view's opt-in session state across its OWN save in Live Preview. `carryOwnSaveState(entry)` (same capture points as the focus carry above: `ViewRegistry.beforeRelease` + a CodeMirror update limited to Obsidian's `setViewData` transaction) calls the old view's `carryState()` and stores it, keyed by the block the write landed in and scoped to the pane/embed; `pipeline.ts` calls `takeCarriedState` before `view.mount` and hands it to the new view's `receiveCarriedState()`. Only the initiative tracker implements the seam today (its Malice quick-add draft). See "View state across an own save in Live Preview" below. |
| `host/livePreviewChromeHold.ts` | GitHub #334 — the menu panel stays under a resting pointer across a card's OWN save in Live Preview. `carryOwnSaveChromeHold(entry)` (same capture points as the two carries above) records that the old root was under a hovering pointer, keyed by the written block and scoped to the pane or embed, one-shot, gone after `CARRY_TTL_MS`; a `wheel` or a window `mouseleave` before the claim drops it. The pipeline's `takeChromeHold` puts `adoptView`'s `data-dse-chrome-hold` on the new root before mount. Until that root has its own panel, a mouse event only records where the pointer is (a moving pointer may be moving on the pencil); once mounted, or failed, the pipeline calls `settleChromeHold`, which ends the hold if there is no panel or the recorded point is not on the card. After that the first mouse event ends it, as for a moved card. Unload ends running holds too (`endAllChromeHolds`). |
| `chrome/windowHandoff.ts` | SC-608 (initiative), SC-650 (montage: Log an action, its edit sheet, Add a hero, Remove a hero (SC-690), Set limits) — shared by both; an element brings its `families` and optional nearest-equivalent `fallbacks` (montage's `focusRules.ts`), and builds its `WindowRootRecord.content` from `normalizeBlockText`. A window (modal) an element opened is still closed when its view unloads (F1 §4.5), and that is what an outside edit that redraws the block does (Reading view, Live Preview; the pinned sidebar refreshes the view in place instead, see `InitiativeView.update` / `MontageView.update`; every other element's windows take the shared rule in `ElementView.refreshFromOutside` (SC-662), see `integration.md` "What a refresh may not lose"). The unloading view calls `handOffAfterOutsideClose` once the window has closed. It finds the NEW root at the slot the window opened in (same `sourcePath`, same pane / embed, same position among that pane's roots of the element, plus the root count then; not the block key, whose fence line an edit above moves; roots publish a record with `publishWindowRoot`, and roots of unloading views are ignored), looking at once and then watching the document for 3 s (Reading view draws the new section first, Live Preview closes first), and waits one task for the pipeline's chrome panel. The Notice "The note changed outside, so this window closed without saving" shows once, only when the successor's disk content differs from the closing view's (`InitiativeView.diskContent()`: the note's own text of the block when the host knows it, `lastKnownBody`, so a YAML comment counts; else the model's serialization; updated at every flush through the `setSerializer` override). Focus does NOT depend on that check: it goes to `controlSuccessor` of the token taken when the window opened (`controlFocus.ts`, SC-588), only while focus is free in the root's own document or sits on the dying view's own control, never after the user moved focus elsewhere, and not when the pane's root count changed since the window opened (SC-650: when no root sits at the slot's position and the count changed, because the edit deleted a block above and changed this one, the Notice shows once for a root of the same note that is NEW since the window opened (`WindowSlot.before`) and differs from the closing view's content AND from the content of every root present when the window opened (`WindowSlot.beforeContents`: a callout rebuilt as a whole gives a sibling a new root with its old content); never for an untouched neighbour, so an own save is silent; focus is not moved and the watch goes on) (an edit inserted or removed a tracker, so the position no longer says which is ours; an unpublished error card at a changed slot counts as found, so the Notice is not held up). After the first success the watch stays armed for `HANDOFF_SETTLE_MS` (1500 ms, extended by each success) and re-claims each later redraw of a Sync burst while focus is on `<body>`. The watch belongs to the plugin (`owner`: a child Component, so unloading the plugin cancels it; none starts when the plugin is not loaded). A window opened with the mouse (no token) gets the Notice only; no successor (note closed, block deleted) gets nothing. The initiative tracker's sidebar path: a refresh while a window is open keeps the window and the model when the incoming block equals what the view last loaded or wrote (`disk.ser`, not the live model, which can be ahead of the disk by an unwritten edit), and otherwise closes it (same Notice and focus) before the rebuild, because the window's callbacks hold the old model's objects (before SC-608 the Apply was written into a model nobody serialized). The montage's window sits in its own child component, which unloads (and closes the window) BEFORE the view's own registrations run and also whenever a write rebuilds the card (`update()` unloads the view's children), so `openTrackedModal` makes that component note the window (`closingWindow`: token plus the view's disk content) and close it, the view's own unload registration starts the hand-off from the note, and the end of a rebuild drops it (a write's own window is not an outside close). The montage publishes its root at the END of `onMount` (a card still drawing its brief is not a successor). Gate: `test/dom/elements/initiative-outside-edit.test.ts` (O01..O26, O20b, O20c), `sidebarInitiative.test.ts` (SC-608, S01..S08), e2e `INIT-W01..W13`; montage: `test/dom/elements/montage-outside-edit.test.ts` (OW01..OW30, OW18b..i), e2e `MONT-OW01..OW09`. SC-656 (negotiation, NO window): the same hand-off for an outside redraw while a control of the card has focus, only when focus was INSIDE the card at the moment of the change. Reading view unloads the old view after the new section is drawn (700 ms on a slow redraw) with the old root already out of the document, so the view records `atChange` (token + `WindowSlot`) at the vault's `modify` for its note (`focusNow()`: only when the root is connected with focus inside; no timer). At unload: Live Preview (root still connected, focus on it) uses the live `FocusMemory` kept by `rememberFocus(owner, root, elementId)` (focusin sets it; a focusout clears it one microtask later only when the card is still in the document and focus is not inside it again); Reading view uses `atChange` alone, so a card that scrolled out of the page keeps no claim. `atChange` describes one change and the redraw right behind it, so it is dropped by a `pointerdown` / `keydown` made OUTSIDE the card while the card is still in the page, and by any `wheel` while it is (capture listeners on the card's own document; input inside the card, or while the old root is already out of the page, is the redraw's own gap and keeps it) and by a `focusout` that leaves the card while it is still in the page (checked one microtask later): a re-render with no modify (`previewMode.rerender`) then finds nothing. In the silent path `focusSuccessor` falls to the card root (`tabindex=-1`) when the chosen control cannot take focus (an outside `collapsed: true` hides it). The view's unload passes it to `handOffAfterOutsideRedraw`, which is `handOffAfterOutsideClose` with `silent: true` (no Notice) and an optional `carry` handed to the claimed successor's `WindowRootRecord.receive` (only while the root count is unchanged), before focus follows. The view skips it when `ownSaveCarried(root)` (`host/livePreviewFocusCarry.ts`: the SC-602 carry armed for this release, i.e. the view's own save is being redrawn; Reading view adopts its own write and never unloads there). The chosen tier is view state: the unload carries `{tier, key}` with `NegotiationData.argumentKey()` (standing, the argument's fields, spent flags, motivation / pitfall names); the redrawn card keeps the tier only when its own key is the same (an argument completed elsewhere moves the standing, so the tier is dropped). The pinned sidebar refreshes the card in place, so `NegotiationView.update(model)` captures focus and tier itself when handed a model other than the one on screen. Gate: `test/dom/elements/negotiation-outside-edit.test.ts` (OE01..OE33), e2e `NEGO-O01..O19`. |
| `host/SidebarBlockHost.ts` | The `BlockHost` for a block pinned in the sidebar (`mode: "sidebar"`, held back behind `experimental`). See `integration.md` → "Sidebar host (D8)". |
| `host/previewScrollPin.ts`, `host/livePreviewScrollHold.ts`, `host/hoverLinks.ts` | Registered by `registerFrameworkElements.ts`. `previewScrollPin` keeps Reading view's scroll position across Obsidian's rebuild after a write; `livePreviewScrollHold` keeps a Live Preview pane's reading position when a write redraws a DSE block; `hoverLinks` records which link a hover preview was opened for, so a card in a heading or block preview can tell where it sits in the note. |
| `seams/theme.ts` | `ThemeService` — stamps `data-dse-theme="<active>"` on every element root, token → CSS var resolution (`cssVar()`). Steel is the only shipped theme; token names are in `framework/tokens.ts` and their values in `styles-source.css`. |
| `seams/prefs.ts` | `PreferenceStore` — a typed preference store (`DsePrefs`; this file declares only `theme`, `src/prefs/catalog.ts` adds the rest) backed by an injected `PrefsStorage` adapter, with `reflect()` stamping any `attr`-bearing preference as `data-dse-<attr>` on element roots and writing any `css`-bearing preference (SC-112) as an inline `--dse-*` custom property (`reflectCss()` is the css-only twin for roots outside the pipeline, e.g. managed modals). The preference catalog, settings tab, and per-block overrides are D4's scope — see "Preferences (`src/prefs/`, D4)" below. |
| `seams/refs.ts` | `ReferenceService` — a provider chain (`RefProvider`). Ships `at-path` (`@Creatures/Goblin`) and `wikilink` (`[[Thorn Dragon]]`) providers, which read the target file's first `ds-*` block (`src/utils/firstDsBlock.ts`), plus an always-failing `scc`/`scc.vN:` placeholder that `main.ts` supersedes by registering `SccRefProvider` (`src/refs/`). `resolveDeep()` walks arbitrary parsed YAML. |
| `session.ts` | `SessionStore` — plugin-scoped, in-memory, best-effort UI state (e.g. collapse open/closed) keyed by `(blockKey, slot)`. Cleared on plugin `onunload`. Pure — no Obsidian imports. Never used for document state. |
| `validation.ts` | `ValidationService` — a plugin-scoped AJV wrapper (2019 dialect, `ajv-keywords` + `ajv-errors`) that compiles and caches one validator per element id. One instance per plugin load, dropped on unload — no module-global singleton. |
| `registerFrameworkElements.ts` | The framework → Obsidian wiring loop: for every `ElementDefinition` currently in the registry, registers one `plugin.registerMarkdownCodeBlockProcessor` per alias, each invoking `pipeline.run(def, source, new ReadingModeBlockHost(...))`. A one-shot pass over `registry.all()` at call time — called once from `main.ts onload`, after the registry is populated. SC-340: constructs and returns the plugin's one `ViewRegistry` (`{ viewAdoption }` option); each processor call first asks it to CLAIM the write behind the incoming render before falling back to a fresh `pipeline.run` — a claim ADOPTS the live view (`adoptView.ts`) instead of building a new one. `main.ts` holds the returned registry on `plugin.viewRegistry`. |
| `kit/` | Reusable, mostly presentational DOM helpers (`stepper`, `tabs`, `divider`, `collapsible`, `managedModal` and others). The calling `ElementView` owns state and lifecycle-binds listeners via `owner.registerDomEvent`. |
| `chrome/` | The hover menu panel, whole-element collapse and focus hand-off that an element opts into with `ElementDefinition.chrome`. |

### Elements (`src/elements/`)

The elements `main.ts` registers. **Held back** means `deferred: true`: without
`experimental` the block draws an inert "not available in this release" card.

| Element | Directory | `shape` | Aliases | Notes |
|---------|-----------|---------|---------|-------|
| Horizontal Rule | `horizontal-rule/` | `static` | `ds-hr`, `ds-horizontal-rule` | No model (`parse` returns `undefined`); `onMount` draws the kit `divider`. `noClickShield: true`. |
| Skills | `skills/` | `interactive` | `ds-skills` | Per-group and whole-element collapse state lives in `SessionStore`, never written back to the note (no `serialize`). `model.ts` wraps `@model/Skills` verbatim. |
| Stamina Bar | `stamina-bar/` | `persisted` | `ds-stam`, `ds-stamina`, `ds-stamina-bar` | Edits write back via `ElementView.persist()` → `serialize()` → `host.replaceSource()`. `serialize()` reuses `@model/StaminaBar`'s own field/order shape (`stringifyYaml(model).trim()`) to stay byte-compatible with the legacy write path for every key the block declared; since SC-466 it omits a default key (collapsible, collapse_default, current/temp_stamina, height, style) the source never declared and that is still at its parsed default (SC-482 moved this onto the shared `shared/undeclaredDefaults.ts`, below). |
| Negotiation Tracker | `negotiation/` | `persisted` | `ds-nt`, `ds-negotiation`, `ds-negotiation-tracker` | Plan 05 (F1 §6 step 8): `NegotiationView` re-expresses the deleted `NegotiationTrackerProcessor`'s orchestration and REUSES the sub-views still under `src/drawSteelAdmonition/negotiation/`; the ones that write take an injected `persist: () => void` instead of calling the former `CodeBlocks.updateNegotiationTracker` (deleted in SC-454). No schema (the legacy element never had one). Active tab is `SessionStore` state; rendering never writes (the legacy processor persisted during render — deliberately dropped). Since SC-482 `serialize()` omits every key the source never declared and that is still at its parsed default (current_patience / current_interest while unchanged, motivations / pitfalls `[]`, currentArgument, i5..i0, and each Motivation's / Pitfall's own absent name / reason / hasBeenAppealedTo); a block that declares every key serializes byte-identically to the legacy writer. SC-641: the defaults are Patience 5 / Interest 2, so a name-only block driven to Interest 0 writes `current_interest: 0`; Reset falls back to `initial_* ?? default` per field and writes no new key. |
| Initiative Tracker | `initiative/` | `persisted` | `ds-it`, `ds-init`, `ds-initiative`, `ds-initiative-tracker` | No schema (its own parse validates). `resolveRefs.ts` fills heroes and creatures from `statblock:` references. |
| Montage Test Tracker | `montage/` | `persisted` | `ds-montage` | Board, guide and outcome sub-views, with its own windows. |
| Feature | `feature/` | `static` | `ds-ft`, `ds-feat`, `ds-feature` | Accepts a whole-block reference. `renderFeature.ts` is the shared ability card; `rollController.ts` adds rolling. |
| Featureblock | `featureblock/` | `static` | `ds-fb`, `ds-featureblock` | Accepts a whole-block reference. |
| Statblock | `statblock/` | `static` | `ds-sb`, `ds-statblock` | Accepts a whole-block reference. |
| Counter | `counter/` | `persisted` | `ds-ct`, `ds-counter` | No schema. Keeps the user's unknown keys on write. |
| Characteristics | `characteristics/` | `static` | `ds-char`, `ds-characteristics` | |
| Values Row | `values-row/` | `static` | `ds-vr`, `ds-value-row`, `ds-values-row` | `noClickShield: true`. |
| Compendium reference | `scc/` | `static` | `ds-scc` | Body is one SCC code; mounts the view of whatever type the code resolves to. No `view.ts`. |
| Roll | `roll/` | `interactive` | `ds-roll`, `ds-r`, `ds-power-roll` | Held back. |
| Encounter Builder | `encounter/` | `persisted` | `ds-encounter` | Held back. |
| Project Tracker | `project/` | `persisted` | `ds-project` | Held back. |
| Party Tracker | `party/` | `persisted` | `ds-party` | Held back. |
| Conditions | `conditions/` | `persisted` | `ds-conditions`, `ds-cond` | Held back. |
| Heroic Resource | `resource/` | `persisted` | `ds-resource` | Held back. Element id `heroic-resource`. |
| Surges | `surges/` | `persisted` | `ds-surges` | Held back. |
| Hero Tokens | `tokens/` | `persisted` | `ds-tokens` | Held back. Element id `hero-tokens`. |
| Hero Sheet | `hero/` | `persisted` | `ds-hero` | Held back, and `hidden: true` (not offered by insert commands or `/ds`). |

`display/` holds the card layouts that `ds-scc` draws (not registered as code block
languages), and `shared/` holds the reference wrapper (`withReference.ts`), the card layout
engine and the default-key handling below.

**Writes add no default keys the user never wrote (SC-466 / SC-482).** Several parsers fill
defaults into the model (counter `min_value` / `value_height` / `name_height` / `current_value`;
project `accrued` / `rolls` / `current_respite`; montage `rounds` / limits / `successes` /
`failures` / `current_round`; party `members: []`; encounter `party: {}` / `monsters: []`;
negotiation, above; stamina bar, above). `src/elements/shared/undeclaredDefaults.ts` is the one
mechanism: `recordingDefaults(parse, keys)` reads which of `keys` the source left absent
(a key present with value `undefined`, or a null/blank body, counts as absent) BEFORE the inner
parse runs — party and encounter fill the incoming `data` in place — and snapshots the value the
parse filled in; `omitUntouchedDefaults(model, dto?)` drops each recorded key whose value still
JSON-equals its snapshot (so a derived default, or an array/object default mutated in place, is
compared by value). The record is a module-private `WeakMap` keyed by the parsed instance (never
an own property, so `stringifyYaml` cannot write it), and a model the plugin built itself has no
record and serializes whole. When filtering leaves no keys at all, `stringifyOmittingUntouched` writes an empty body only if
the source body was null/blank (montage, project); a mapping source is written as `{}` because
counter, negotiation, party and encounter cannot re-parse an empty body. Every key the source declared is written (even at its default),
key order is unchanged, and a re-parse records afresh. Initiative (SC-485) applies the same
rule per nested object (top, hero, group, creature, authored instance): its `parse` reads which
keys each object left absent before filling them, snapshots at the end of `parse` AND of
`resolveRefs` (statblock-merged `name` / `max_stamina` / `image` / `with_captain` and the stamina
derived from them are fills too), and `serialize` walks a nested DTO. A squad's pool and its
captain-bonus trio (`minion_stamina_pool_max`, `captain_bonus_active`, `captain_bonus_n`) are
written all-or-nothing, because a written pool stops re-parse from re-deriving the trio. An absent
`instances` list is written whole once it changes. Hero still writes its parser defaults
(deliberate). The encounter view's render-time `_computed` write is a separate question (SC-486).

Initiative Stamina (SC-393): Stamina is read through ONE place, `src/model/StatblockStamina.ts` (the tracker's `resolveRefs`/`model.ts` and
the encounter builder both import it): a number, `N | N[ | N]` (N per minion, every cell equal), or
TEXT (`= yours`, `SPECIAL`). Text, a hand-typed `max_stamina: 0` and a statblock the tracker cannot read give an entry NO `max_stamina`
plus a "not set" record (`staminaNotSetOf`, a module-private WeakMap in `elements/initiative/model.ts`, never an own property, so it is
never written); `view.ts` draws that as the badge + Set max Stamina block (`stateRows.ts`). `setMaxStamina` is the only writer: it makes
`max_stamina` the user's key (written) and adopts what it derives (a hero's current Stamina, the instances, a squad's pool) as parser
defaults through `adoptAsDefault` (`shared/undeclaredDefaults.ts`), so the write adds one key. Non-finite numbers (`.nan`) never survive
`parse` (`repairNonFinite`), and the guards in `EncounterData.ts`'s pool helpers stop NaN at the source. A statblock whose SCC code is hero
side (`src/model/HeroSide.ts`: `monster.companion.|champion.|retainer.|summon.|minion.summoner.`) is REFUSED in an Enemy group
(`markRefused`/`refusalOf`/`liveCreatures`): the row shows the message, the creature is never filled, and ONLY that creature is
set aside: the rest of its group, a squad's other minions and captain included, keeps running (a squad with no live minion is drawn
as an ordinary group by `InitiativeView.isSquad`). `setCreatureExclusion` hands the predicate to `EncounterData.ts`, so the squad
helpers (`minionCreatures`, `captainOfSquad`) and `resetEncounter` skip a refused creature, and `clearTurnState` (Advance round,
Reset turns) does too: nothing changes its entry. Parse still resizes and fills the live copy, but `serialize` writes a refused entry from `authoredCreatures` (a deep copy taken before parse touches it), so it is persisted exactly as the note had it. A squad group with two or more minion entries and any `statblock:` ref defers its pool init and orphan-bonus reconcile from `parse` to `resolveRefs` phase 3 (`deferSquadDerivations`), after refusals are known, so a captain binds to the first LIVE minion. An authored `max_stamina` is usable iff a finite positive integer (number or
string form); anything else is "not set" quoting the value (`readAuthoredMax`). Summoner-minion squads have no home on the hero side yet (SC-715), so the one exception to the refusal is SC-733: `heroSideRefusalKind(scc, authoredMax)` (`HeroSide.ts`, which the tracker's `resolveRefs` and the builder both call) lifts it for a `summoner-minion` kind (`monster.minion.summoner.*` and `monster.retainer.summoner.minion.*`) whose entry has an authored `max_stamina` that `readAuthoredMax` accepts: the Summoner book's minions-into-monsters conversion always sets a new Stamina. Parse leaves `max_stamina` only when it is accepted, so `resolveRefs` passes the entry's own value; the builder passes none and keeps refusing. Every other kind stays refused whatever `max_stamina` it has.

An element directory has `definition.ts` (the `ElementDefinition`, registered in
`main.ts`'s `registerFrameworkElementDefinitions`), usually `view.ts` (the `ElementView`
subclass) and `example.yaml`, and, depending on the element, `model.ts`
(`parse`/`serialize`) and `schema.yaml`.

### Steel card compositions (`CardLayout.steel`, plan 24 / SC-100; de-branched by SC-144)

The display-card family (the twelve D6 reference cards — kit, condition, treasure,
ancestry, culture, career, class, title, perk, complication, rule, prose — all rendered by the
shared `DisplayCardView` driven by a declarative `CardLayout<M>`,
`src/elements/shared/CardLayout.ts`) builds its DOM from a declarative layout. Most
families build one shape; a family may opt into a richer, composed shape instead.

**History worth knowing, because the shape of the code still reflects it.** SC-100 added
this as a THEME-aware seam: the composition rendered only under the Steel theme, the other
theme got the base DOM, and a mounted view subscribed to `cx.theme.onChange` so flipping
the picker swapped branches live. SC-144 dropped the legacy theme, which collapsed all of
that — with one theme, the branch is a static property of the layout. It is now a plain
"does this layout have a composition" check, and the subscription, its re-entrancy guard
and the tear-down/re-render path are gone.

- **The slot.** `CardLayout<M>` has an optional `steel?: SteelCardComposition<M>`
  (eyebrow + crest for the shared `cardHead`, an optional `crestSize`, and ordered
  `SteelBand`s — each band an optional small-caps head plus its own `render()` into a
  positioned container). Every display layout declares one today (kit was the first). Absent ⇒
  the view never takes the composition branch.
- **Branch condition.** `DisplayCardView.computeBranch()` is `layout.steel ? 'steel' :
  'base'`, evaluated once at mount. The base branch is the pre-seam `onMount` body **moved
  verbatim** (same statements, same order) — it is the old code relocated, not a copy, so
  the base DOM cannot drift.
- **The branch cannot change at runtime.** Nothing re-renders a mounted card on a theme
  event, and the view registers no theme subscription at all. If you ever need one back,
  note what it cost the first time: a re-enterable `onMount` stacks one leaked closure per
  `update()` call unless it is guarded.
- **`cardEl` still matters.** `renderBranch()` tracks the `.dse-card` node it created,
  because SC-145's authoring pencil anchors to it (`authoringAnchor()`) rather than to the
  element root — the pencil would otherwise render outside the card's border.
- **The two invariants** (contract-tested in
  `test/dom/elements/displayCardBranch.test.ts`):
  1. Branch selection follows the layout, not the theme: a layout with `steel` renders the
     composition, one without renders the base DOM, and neither changes with the active
     theme id (including a hand-set snippet id).
  2. No theme subscription is ever registered, for either kind of layout, across mount and
     repeated `update()` calls.
- **Print never branches the render** — `data-dse-print` stays a pure CSS attribute over
  whatever DOM was built. Corollary, and the one that costs money: a composition for a
  family necessarily changes that family's frozen `*--steel-print.png`, which needs its own
  sanctioned single-line rebaseline sign-off (see the workspace `dse-verify` skill's freeze
  section; SC-100's `kit--steel-print.png` was the first). Since SC-144, `steel-print` is
  the ONLY frozen class, so this is the whole freeze exposure of a composition.
- **First consumer: kit** (`kitLayout.steel`, `src/elements/display/layouts.ts`): crest +
  kind-eyebrow head via `cardHead`, a boxed Equipment band, "Kit Bonuses" as two rows of
  four **fixed-slot** stat tiles via the generic `statTiles()` primitive
  (`src/framework/kit/statTiles.ts`, its own `.dse-tiles*` class grammar — an absent bonus
  renders its slot as an em dash, never an omitted cell), then the signature ability
  through the existing `renderFeatureList` sub-render (deliberately richer than the site's
  tile). The other display layouts have since added their own compositions. (SC-149 did not change any of
  this: the display families' LAYOUTS are all still live — they are what `ds-scc` renders
  once it resolves a code — only their ten typed code-block languages were retired.)
- **Dark-mode material rule** (SC-100 visual-gate finding — read before styling any sunken
  surface inside a Steel card): the site's "rich" dark tiles carry **no gradient of their
  own**; the richness is the parent card's diagonal gradient bleeding through
  **translucent-black** fills (`.sc-card__stat` `rgba(0,0,0,.25)` dark / `.04` light;
  `.sc-kit__equip` `rgba(0,0,0,.22)` dark / `.04` light). Two selectors
  (`.dse-tiles__cell`, `.dse-kit__equip`) carry the site's literal translucent-black
  values with light-mode twins. **SC-117 closed the general case:** the shared
  `--dse-surface-sunken` token used to resolve under Steel dark to a **6%-white wash** (and
  under Steel light to opaque `#eaeeef`) — the opposite direction, occluding the card
  gradient on all 13 of its declaration sites — and now resolves to the site's own
  `rgba(0,0,0,.18)` dark / `rgba(0,0,0,.02)` light. The four surfaces whose site value
  differs from `.18` carry their own literal, SC-100-style: `--distance`/`--target` cells
  `.2/.03`, `.dse-sb__item` `.22/.03`, `.dse-sb__kv` `.16/.024`. The rule for any NEW sunken
  surface inside a Steel card: reach for the token, and only hardcode a literal when the
  site measurably uses a different step of its ladder.

### The action-type accent: crest glyph + usage text, no spine; the nested-card frame stays (SC-558; was plan 25 / SC-101–103)

The plugin used to draw a coloured 3px left bar on every ability/feature card, keyed off
`[data-dse-act]`. **SC-558 (Scott's pick A, 2026-11-10) removed it everywhere, screen and print**,
together with its padding lane, its rounded-end rules, the standalone suppression, the flat-mode
hides and the print `print-color-adjust` arms (the same ticket removed the tier-row, montage-strip,
featureblock-advancement, error-card and dead statblock-role stripes; DESIGN.md rule 7). The action
type is now carried by the crest glyph's silhouette (`crestIconFor`) and the usage text. **Kept:**
`data-dse-act` and the `--dse-act` alias (the crest glyph tints from them), and the nested-card
**frame** the bar used to be the left edge of. Read this before touching `.dse-feature[data-dse-act]`,
`renderFeature.ts`'s `actionTypeOf`, or the statblock/featureblock head band. The frame the site
draws, and the plugin's mirror of it:

| context | selector (site) | selector (plugin, Steel) | frame? |
|---|---|---|---|
| standalone ability/feature card | `.sc-ability` (no `border-left` anywhere; `--act` only tints the crest + eyebrow) | `[data-dse-theme='steel'][data-dse-element='feature']` (top-level card; its NESTED cards get a screen-only arm, SC-168) | top-level card: no frame |
| nested in a statblock or featureblock list | `[data-sb-featstyle="card"] .sb__feat` / `[data-fb-featstyle="card"] .fb__feat` (byte-identical recipe in both sheets; the site still draws its `border-left` there, SC-564) | `[data-dse-theme='steel'] :is(.dse-sb, .dse-fb) .dse-feature__nested > .dse-feature` (ONE shared rule, not a per-family fork) | a full per-option card (fill, `9px` radius, real list `gap`, `.85rem` left padding) |
| kit / display-card family (`CardLayout`'s `.dse-card`) | — | untouched by the rules above (anchored on `.dse-sb`/`.dse-fb`/`[data-dse-element='feature']`, none of which `.dse-card` carries) | no frame — the frame rules cannot match `.dse-card` (pinned structurally in `steelMaterial.test.ts`). The kit's print shots did move in SC-558, but only because its unframed signature ability lost the old spine and its padding lane, not because a frame reached it |

The frame is **structure tier** (`[data-dse-theme='steel']`, no print exclusion — "print follows
structure"; only the nested card's *fill* is `:not([data-dse-print="on"])`, matching the site's own
`@media print` which keeps the radius/padding and drops only the background). The fail-safe: the
frame keys on `.dse-feature`, never on `[data-dse-act]`, so an option whose action type doesn't map
still gets its card. Full selectors, fixture-shaped fill values and the flat-mode interaction:
`styles-source.css` (inline comments there are the authoritative reference, this section is the map).

**A future contributor's most likely mistake:** styling only the featureblock (or only the
statblock) when a new nested-card concern comes up. Don't — it's one mechanism for both
families (`:is(.dse-sb, .dse-fb)`), and `test/dom/theme/steelMaterial.test.ts` pins the shape
so a per-family fork fails loudly.

**The `villain` action type (SC-102).** `ActionType` (`src/elements/feature/renderFeature.ts`)
is `'main' | 'maneuver' | 'triggered' | 'move' | 'none' | 'trait' | 'villain'` — the 7th and
newest member. `actionTypeOf` resolves it in this order: `isTrait()` → `trait`; a real
(non-blank, non-dash) `usage` line wins outright; otherwise a `cost` field starting with
"villain action" (`isVillainCost`, links stripped, case-insensitive) → `villain`; otherwise the
`ability_type` string ladder (villain matched **before** the generic "action" catch-all, since
"Villain Action 1" contains "action"). `crestIconFor` maps it to Lucide's `skull`. Token:
`--dse-act-villain` — `none` in the unscoped base, `#e0584b` in Steel dark (the site's literal, scheme-
invariant — it is **not** re-listed in the Steel-light block on purpose, matching the site
having no light variant), `#b03a2e` in both print blocks (a deliberate ink-economy darkening
with no site value behind it). Full token-block-by-block reasoning and the guard-test
arithmetic: workspace `docs/superpowers/dse-overhaul/D3-token-map.md`.

**Why the classifier reads `cost`, not `ability_type` (the compendium-format archaeology).**
steel-etl emits every villain action as `cost: "Villain Action N"` + the lone-dash
`usage: "-"` and **no `ability_type` field at all** — `ability_type: Villain…` occurs zero
times anywhere in `data-unified`. `isVillainCost` mirrors steel-etl's own classifier verbatim
(`HasPrefix(lower(trim(linkText(cost))), "villain action")`, `statblock_page.go`/
`featureblock_page.go`), including the markdown-link strip. Exactly **two** compendium shapes
have ever existed for villain actions (verified against `data-unified` history):

- **Legacy (vaults synced before the 2026-07-16 regen):** villain actions ship as **body
  markdown only** — a `> ☠️ **Name ([Villain Action](scc…) N)**` blockquote callout, no
  structured YAML feature at all. There is nothing to classify; these notes render as plain
  prose, unchanged, until the user re-syncs (which 7.0.0 already prompts for).
- **Current (2026-07-16 regen onward):** `cost: "Villain Action N"` + `usage: '-'`, no
  `ability_type` — the shape `isVillainCost` classifies.

No intermediate shape ever existed (`usage: Villain` / `ability_type: Villain` both have zero
hits in the whole history), so `cost` + the `ability_type` fallback (for hand-authored notes,
e.g. this element's own `example.yaml`) cover the entire structured universe — no compatibility
branch was needed. `renderFeature.ts`'s `isVillainCost` doc comment carries this same note.

**The statblock/featureblock diamond notch (SC-103).** The ◆ divider
(`kit/divider.ts`) mounts as a real, theme-agnostic DOM node — `statblock/view.ts` inserts it
unconditionally after the characteristics strip, and three test files assert it. Until SC-144
it **could not move or disappear in TS** without breaking the legacy theme; that constraint is
now lifted (with legacy gone, the node's only job is to be hidden under Steel), but **nothing
here has acted on it** — moving or deleting the node is a DOM change with its own freeze
exposure and belongs to its own ticket. Steel currently
hides it (`[data-dse-theme='steel'] .dse-sb[data-dse-role] > .dse-hr { display: none }` / the
`.dse-fb` twin) and paints the site's real notch — `.sb__head::after` / `.fb__head::after`, a 9px
role-hued diamond straddling the head band's bottom edge — as a Steel-scoped `::after` on
`.dse-sb[data-dse-role] > .dse-head` / `.dse-fb > .dse-head` instead (`position: relative` +
the `::after`, both structure tier so the notch's *placement* reaches print; the band's own
background/border stay `:not([data-dse-print="on"])`). This is the general pattern for any
future "the site draws X where the plugin's DOM node lives at Y" fix: hide the old node under
Steel, paint the site's version as new Steel-scoped CSS on an existing anchor — never relocate
or delete the shared DOM node itself.

Villain-action **banding** (the site's grouping of villain actions into their own collapsible
section, `.sb__band--villain`) was not part of this work; it was built later as the
`sbVillain` preference (SC-123, default `banded`; see "Preferences" below).

### Preferences (`src/prefs/`, D4)

Descriptor-driven: one `PrefDescriptor` list drives storage, CSS reflection, the
settings tab, and per-block overrides — adding a pref means adding a descriptor, not
hand-wiring four call sites.

- **Catalog** (`src/prefs/catalog.ts`): owns the `DsePrefs` module-augmentation (F1's
  `seams/prefs.ts` ships only the built-in `theme` key), `DSE_PREF_DESCRIPTORS`, the
  finalized `PrefUi` shape (group/label/help/control/options — F1 left `ui` `unknown`),
  and the statblock preset bundles (`SB_PRESETS`; `deriveSbPreset` re-derives "Custom"
  the moment any one member diverges — a preset is never itself stored). Defaults
  reproduce today's look byte-for-byte (`catalog.test.ts` guards it).
- **Storage chain**: `DsePreferenceStore` (`seams/prefs.ts`) holds live values and calls
  out to an injected `PrefsStorage` adapter. Production's adapter
  (`main.ts createSaveDataPrefsStorage`) mirrors the snapshot onto `plugin.settings.prefs`
  synchronously, then debounces the `saveData` disk write 250ms (`flush()` forces it on
  unload). The snapshot is **sparse** — only values differing from their descriptor
  default are written (`DSESettings.prefs: Partial<DsePrefs>`) — so new prefs and default
  changes are migration-free. `DSESettings.settingsVersion` (currently 3) is bumped for
  *structural* changes only, via `migrateSettings()`.
- **Reflection**: `reflect(root, owner)` stamps every `attr`-bearing descriptor as
  `data-dse-<attr>="<value>"` and keeps it live. The pipeline (`framework/pipeline.ts`)
  calls it once per block, after `def.createView()` and before `view.mount()`. `theme` is
  deliberately attr-less in the catalog: `ThemeService.apply()` is the sole writer of
  `data-dse-theme` (D3 §7.1); double-stamping here would race.
  **`css`-bearing descriptors (SC-112)** are the second, independent reflection channel —
  same principle, different sink: a descriptor may carry
  `css: { varName: '--dse-…', toCss(value) }`, and the same `reflect()` subscription writes
  `toCss(value)` as an **inline custom property on the element root**
  (`style.setProperty(varName, …)`); a `toCss` return of `null` calls `removeProperty`
  instead, so **defaults are inert** — a root at defaults carries no inline style and the
  stylesheet's `:root` values win (the freeze bar). A descriptor may carry `attr`, `css`,
  both, or neither. The Typography prefs (six `font<Slot>` keys whose `''` sentinel means
  "Default (Obsidian vault fonts)" → `null`, plus `textScale`/`cardScale` whose site-ported
  `snap()` maps the 1.0 default → `null`) are all css-bearing and attr-less. Adding a
  font/scale pref is still just adding a descriptor — no new wiring. Managed modals
  (`framework/kit/managedModal.ts`) call `reflectCss()`, the css-only twin — deliberately
  not `reflect()`, since modals must not receive the element-root attr stamps; per-block
  `prefs:` overrides reject attr-less keys (`prefOverrides.ts`), so css-bearing prefs are
  global-only by design.
- **Settings tab** (`src/views/SettingsTab.ts`): builds a model, grouping descriptors by
  `PrefUi.group` in `GROUP_ORDER` with one row per descriptor — no per-pref branching;
  `src/views/settingsDeclarative.ts` turns it into Obsidian's declarative settings pages.
  `ui.advanced` rows move to the section's nested "Advanced" page (the section reset still
  resets them), and the `'font'` control renders a curated dropdown
  led by the uniform "Default (Obsidian vault fonts)" option, a "Custom…" free-text entry
  (sanitized via `prefs/fontStacks.ts`), and a user-activation "List installed fonts"
  affordance (`queryLocalFonts`, feature-detected — curated+Custom is the unconditional
  fallback). Sliders (`textScale`/`cardScale`) use `prefs/scale.ts`'s ranges/step/snap
  (the snap is a port of the site's; the ranges mirror the site's except Card size, 30%–120% since SC-683
  against the site's 80%–120%, so its thumb at 100% is off-centre).
  `onChange` calls `prefs.set()` directly (no Apply button): `set()` notifies `reflect()`'s
  subscribers synchronously, so open elements reflow live behind the dialog. Per-group and
  whole-tab reset actions write descriptor defaults (sparse storage then drops them). The
  Statblock display group also renders the preset dropdown and a live preview
  (`SettingsPreview.ts`), both wholly derived, never persisted. SC-123 added a
  **Featureblock display** section (`fbFeatureStyle`/`fbStats`) and the advanced
  Statblock-display rows `sbCharLine`/`sbCharBox`/`sbVillain`; `kwUsage`/`distTarget` are in
  the **Feature display** section (SC-193). The preview's SUBJECT follows the section — a
  featureblock or a feature card under those pages, the canned statblock everywhere else.
- **Conditional-DOM preferences (SC-123)** — the one class of pref that is NOT a pure CSS
  reflow, and the reason it exists. Three keys change what the statblock view BUILDS:
  `sbCharLine`/`sbCharBox` (the merged `"Might +2"` text node vs the site's
  `.dse-sb__char-box`/`-v`/`-l` split) and `sbVillain` (villain actions inline vs lifted
  into one kit `collapsible()` band). Their defaults (`two`, `off`, `banded`) match the
  website. Consequences: the view subscribes those three keys to a remount (the D5
  rolling-pref mechanism, `src/elements/statblock/view.ts`), and all three descriptors carry
  **`perBlock: false`** — a per-block `prefs:` map warns and ignores them (SC-123 fix round,
  review M-1). The rejection is structural, not stylistic: `applyPrefOverrides` runs after
  the view mounted and re-stamps the ATTRIBUTE only, so an honoured override would dress the
  global DOM shape in a local attribute — measured as a characteristics cell reading
  `"+2Might"` (global `two`, block `one`) and, for `sbVillain`, a silent no-op with the band
  still built. Adding another conditional-DOM pref means repeating both moves: subscribe the
  key to a remount and mark it `perBlock: false`.
- **Per-block `prefs:` overrides** (`framework/prefOverrides.ts`): a reserved `prefs:`
  map, presentation keys only. `extractPrefOverrides` pops it off the parsed YAML BEFORE
  schema validation and `def.parse`; three classes are dropped with a `console.warn`, not
  an error card — unknown keys, attr-less keys (behavioral, or SC-112's css-bearing
  typography; those use the block's own `collapsible:`/`collapse_default:`, which the
  chrome reads from the raw keys — `chrome/collapsedKey.ts` `extractCollapseKeys`), and
  `perBlock: false` keys (the conditional-DOM trio above). `applyPrefOverrides` pins the override AFTER
  `reflect()` runs, so it wins on any later global change (listener-order precedence, no
  F1 signature change). For `shape: "persisted"` elements, `withPrefOverrides` wraps
  `def.serialize` to re-emit the author's whole `prefs:` value on every write-back (SC-652:
  applied overrides, the dropped classes above, SC-406 gated keys, even a value that is not a
  map — anything the read removed comes back by value) — content-preserving but re-stringified
  (key order/values intact, formatting may normalize); blocks with no `prefs:` key are
  untouched. The same holds for a non-boolean `collapsed:` / `collapsible:` / `collapse_default:`
  the framework claims: warned about and not applied on read, kept on write. A serializer that
  splices raw source (`ds-hero`) already carries the line, so the wrapper skips a body that
  declares it (no second `prefs:`).
- **Deliberate deferrals** (cataloged, not built): `sbChars` (needs D2-level statblock DOM
  changes) and `cardStyle` (needs a designed compact card treatment). Rationale +
  open-decisions table: workspace repo `docs/superpowers/dse-overhaul/D4-preferences-spec.md`.

### Rolling (`src/framework/roll/`, D5)

Interactive Draw Steel dice rolling, split pure-engine / service on purpose:

- **Engine** (`engine.ts` `resolveRoll` + `types.ts`, `parse.ts`): pure and total — no
  Obsidian, no DOM, no `Math.random` (dice come from an injected `DiceSource`). This is
  the ONE module where tier/crit/edge-bane resolution happens; D7/D8 import it rather
  than re-derive the math. Edges/banes cap each side at 2 FIRST, then cancel (rulebook
  "Rolling With Edges and Banes"); natural 19–20 is always tier 3; crits require
  power-roll mode + a main action. `parse.ts parseRollExpression` maps the ability
  YAML's free-text `roll:` strings to a partial roll shape, leniently (garbage ⇒ bare
  power roll), as a pure module export — not a service method.
- **Service** (`service.ts` `RollService`, the `cx.roll` seam): owns the RNG source and
  delegation. An optional field on `RenderContext`, supplied by the pipeline
  (`main.ts` constructs it after prefs); views null-check it and degrade to a static
  card. `roll()` uses native `Math.random` d10s, or — when the `rollerEngine` pref is
  `dice-roller` — the Dice Roller community-plugin bridge (`diceBridge.ts`):
  capability-detected over `app.plugins` per roll (never version-detected, no import,
  no dependency), per-die `1dN` formulas so the faces stay exact, and null/throw on ANY
  failure falls back to native — the bridge can never break rolling. The bridge only
  supplies faces; they replay into `resolveRoll`, so the math ownership rule holds.
- **Pref gates** (`src/prefs/catalog.ts`, "Rolling" group): `rollingEnabled` (master,
  default `false` — defaults render zero roll UI on ability cards), `rollClickToRoll`
  (default `true`, click a tier row to roll; moot until the master is on), and
  `rollerEngine` (`native` default / `dice-roller`). The `ds-roll` element (held back
  behind `experimental`) ignores `rollingEnabled`: authoring the block is its own opt-in.
- **UI composition** (`kit/rollBar.ts`, `kit/rollResultCard.ts`,
  `kit/powerRollPanel.ts`; `src/elements/feature/rollController.ts` for the shared
  feature grammar, `src/elements/roll/` for the standalone element): the panel's
  roll-result highlight is a separate `data-dse-roll-result="active|dimmed"` attribute
  channel, deliberately disjoint from Negotiation's selectable rows (`role="radio"` +
  `aria-checked`) — roll highlighting never touches selection semantics, so it works on
  static panels.
- **State**: session-only. Callers (not the service) write `SessionStore` slots
  `roll.lastInput.<n>` / `roll.history.<n>` (`<n>` = per-block rolling-effect ordinal;
  history capped at the last 10 results), keyed by `blockKey` — best-effort, so key
  drift after note edits just means a cold bar. Rolling NEVER writes the note;
  read-only hosts roll fine.
- **Deliberate deferrals**: a history popover UI (recording already ships), note-pin
  persistence for `ds-roll`, and two-sided opposed-roll compare. (The `CharacteristicProvider`
  hook in `binding.ts` is used by the held-back hero sheet.) Spec + open-decision
  rationale: workspace repo `docs/superpowers/dse-overhaul/D5-rolling-interactivity-spec.md`.

### Authoring (`src/authoring/`, D9)

Four generators over the registry, no per-element code: register an `ElementDefinition` and
authoring support (insert command, `/ds` scaffold, in-fence autocomplete, form editor) comes
free, derived from `def.schema`/`def.authoring`.

- **`authoring` contract** (`framework/registry.ts`): the one additive touch D9 makes to F1's
  `ElementDefinition` — an optional `AuthoringHint` (`example`/`sdkModel`/`fields`/
  `suggestSchema`). Absence
  changes nothing (every tool falls back to the schema); presence enriches (a curated starter
  body, the SDK model the deferred text importer would route to, per-field form UI overrides).
- **Insert commands** (`insert.ts`) and **`/ds`** (`suggest.ts`, an `EditorSuggest`): both build
  their scaffold via `scaffold.ts` (`buildScaffold` — curated `authoring.example` else a
  schema-walked stub, cursor at the first body character) and only ever `replaceSelection`/
  `replaceRange` over the trigger token — INSERT ONLY, never a range-replace over existing
  content. SC-675: both (and the compendium reference / snapshot inserts) go through
  `blockInsert.ts` (`insertBlock`/`planBlockInsert`), which gives the block its own lines (text
  before the cursor stays above it, text after the cursor / selection moves below it) and puts the
  cursor line's prefix on every inserted line: the quote markers (`blockPrefix.ts`'s
  `quoteMarkersOf` + `addBlockPrefix`, SC-455) plus a list item's continuation indentation, always written as spaces (a tab counts to the
  next multiple of 4 under an ordered item and as 2 columns under a bullet, as Obsidian's Reading view reads nesting, measured; Live Preview draws a tab-indented block body as a parse error), and a quote
  opened after the list marker (`- > [!note]`) (a
  list-indented fence is a shape the SC-455 write path cannot address, so such a block draws but
  its controls cannot save yet). One `replaceSelection`/`replaceRange`, no blank lines added.
  SC-687: `insertBlock` also REFUSES (nothing written, cursor and selection kept, no undo entry, one
  Notice, returns false) when the position is inside an existing fenced block or the note's
  properties: `fenceScan.ts`'s `placeOfLine` / `insertRefusal`, a text-only scan (the metadata cache
  lags the editor) that sees backtick and tilde fences of any language, quoted and list-indented ones
  (the indentation `planBlockInsert` writes; a fence 4+ columns past the item's text column, or at the top
  level, is an indented code block and no fence), an unclosed fence to the end of the note, and the
  properties as Obsidian's editor reads them (line 0 exactly `---` up to the first later line of `---` and
  whitespace; only a CLOSED pair counts, an unclosed line-0 `---` refuses nothing, O8). Inside a quoted fence
  a line without the whole `>` prefix ends the fence only when it is blank or a fence line after its own (fewer) markers (measured); fences under list items are read with CommonMark's tab stops for the line and the item's text column (`listItemOf.readColumn`), not the 2-per-tab the insert WRITES under a bullet;
  with several cursors any selection range with an end inside refuses. Before the marker of an opening line and at the end of a closing line the
  block lands above / below and is allowed. The two compendium commands also check when they start,
  before the search opens. `/ds` suppresses itself inside any already-open fence (`fenceScan.ts`'s
  top-down `scanFenceState`, shared with the in-fence suggester below), but that scan does not see
  list-indented fences, the properties or an opening line (SC-676): a `/ds` pick there reaches
  `insertBlock` and is refused at the write (the pick path then closes the list, so a second Enter shows no second Notice).
- **In-fence autocomplete** (`schemaSuggest.ts`): key/enum completion inside an open `ds-*`
  fence only, top-level keys only (an indented line suppresses suggestion, never resolves
  against the wrong scope). Schema shapes (`allOf`/`$ref` resolved against the same
  `FRAMEWORK_V2_DEPENDENCY_SCHEMAS` AJV registers) come from `schemaShape.ts`'s
  `shapeFromSchemaYaml` — the SAME resolver `formModel.ts` uses for form fields, so the two
  never drift.
- **Form editor** (`FormModal.ts`/`formModel.ts`; held back behind `experimental`, together
  with the `authoringControls` pref): one modal for every element — schema fields
  render as `Setting` controls (schemaless, or a complex array/object/`$ref` field, falls back
  to a raw-YAML textarea), reachable from a reading-mode pencil the pipeline stamps only when
  `cx.host.canPersist` AND the `authoringControls` pref (default OFF) is on.
  `ValidationService` is passed to the modal explicitly as a constructor argument — NOT read
  off `cx`, which carries no validation seam. Save hard-fails closed (disabled while the
  working data is invalid, OD-6) and writes through `host.replaceSource` — the SAME path
  persisted elements use, no parallel writer. The live preview mounts through a
  `canPersist: false` host stamped `data-dse-readonly`; a reserved `prefs:` override map is
  popped before validation/preview and re-emitted on Save via the pipeline's own
  `withPrefOverrides` wrapper.
- **`example.yaml`** (`src/elements/<id>/example.yaml`): one YAML body per element is the
  SINGLE source for the curated `authoring.example` scaffold, the F4 visual-harness fixture
  (`visual-harness/entry.ts`), and the F5 Obsidian-camera notes (`visual-harness/notes-gen.mjs`
  reads it straight off disk) — no second hand-maintained fixture. Validity-gated by
  `test/dom/visual-harness/fixtures.test.ts`, which mounts every fixture through the real
  pipeline and asserts no error card.
- **Deliberate deferrals**: the SDK-reader text importer (not built; `authoring.sdkModel` is
  declared for it) and the CM6 inline-validation squiggle linter (§5.2 — a
  bigger, riskier CM6 surface than the `EditorSuggest`-based tools above). Spec + open-decision
  rationale: workspace repo `docs/superpowers/dse-overhaul/D9-authoring-ux-spec.md`.

### Models (`src/model/`)

- **Responsibility:** TypeScript data model classes. An element's `model.ts` (or its
  `definition.ts`) turns the YAML the pipeline has already parsed into one of them.
- **Pattern:** Several have a static `parse(data)` that builds the object from parsed YAML;
  `NegotiationData` uses its constructor, and the feature, featureblock and statblock configs
  wrap SDK objects (`readYaml`). Some models use the SDK (`steel-compendium-sdk`) for parsing.
- **Schemas:** YAML-format JSON Schemas, checked by `framework/validation.ts`'s
  `ValidationService`. An element's own schema is `src/elements/<name>/schema.yaml`;
  `src/model/schemas/` holds the shared `component-wrapper` schema (registered once, through
  `framework/dependencySchemas.ts`) and the skills and stamina bar schemas.

### Utilities (`src/utils/`)

| Utility | Purpose |
|---------|---------|
| `Conditions.ts` | Draw Steel condition definitions. |
| `SkillsData.ts` | Draw Steel skill definitions. |
| `Images.ts` | Image handling utilities. |
| `common.ts` | Shared utility functions. |
| `grayMatterStub.ts` | Stands in for `gray-matter` in the bundle (see `esbuild.config.mjs`). |
| `firstDsBlock.ts` | Reads and parses the first `ds-*` block of a vault file, for reference resolution. |

### Views (`src/views/`)

- **Responsibility:** Obsidian modal dialogs for interactive elements.
- **Key modals:** `ConditionsModal` (SC-186 — manage an actor's active conditions: add
  via autocomplete, delete, and an inline Duration/Color/Effect editor per row; replaced
  the older two-modal `ConditionSelectModal`/`CustomizeConditionModal` pair),
  `MinionStaminaPoolModal` (manage minion shared stamina), `StaminaEditModal` (edit
  stamina values), `ResetEncounterModal` (reset initiative tracker), `SettingsTab`
  (plugin settings UI).

## Data Flow

### Code Block Rendering

```
User writes ```ds-stam YAML``` in a note
        │
        ▼
Obsidian detects registered language tag (registerFrameworkElements wiring loop)
        │
        ▼
ElementPipeline.run(def, source, new ReadingModeBlockHost(...))
        │
        ├── A held-back element (`experimental` off): renderDeferredCard, stop
        ├── Step 1: build RenderContext (services + host); stamp
        │           data-dse-element, arm click shield on root
        ├── Step 2: parse    — parseYaml(source), pop `prefs:`           ─┐
        ├── Step 3: validate — ValidationService (AJV), if def.schema     │ any throw here
        ├── Step 4/5: def.parse() → model, then def.resolveRefs(model)    │ → renderErrorCard
        │            if declared. (With autoResolveRefs: true, references │   (stage-tagged; a
        │            in the raw data are resolved before def.parse().)   ─┘   parse() throw is `render`)
        ▼
def.createView(cx) → ElementView; theme.apply() + prefs.reflect() stamped on root
        │
        ▼
view.mount(root, model) → subclass onMount() builds DOM
        │
        ▼
Rendered element visible in Reading view or Live Preview
(shape: "persisted" elements: user edits → view.persist() → serialize(model) →
 host.replaceSource() → debounced ~400ms write-behind to the note)
```

**Write → adopt → release (SC-340):** a write records a claim ticket
(`ViewRegistry.noteWrite`, called from inside `host.replaceSource`) immediately BEFORE the
`Vault.process` call that causes it, because Obsidian reruns the code-block processor for
the new section during/just after that call (`notePersistIntent()` is a separate, earlier
step — it only refreshes the host's durable position at `persist()` time, ~400ms before the
write). The new section's processor asks `registry.claim(docId,
sourcePath, body)`: if the newest matching, unclaimed, live-at-that-position ticket is
found, `adoptView()` re-points the host at the new section and moves the view's DOM root
into the new (still-detached) `el` synchronously — the root carries `data-dse-moving` for
the exact duration of that move, so a control that must ignore the resulting blur (e.g. the
kit stepper, mid a half-typed draft) can tell it apart from a real one. The OLD render
child's unload is then a no-op (the view has moved on); the CURRENT render child's unload
is what actually releases the view — it flushes any pending write, then unloads. A write
that misses (no matching ticket, or a same-docId+position collision) falls back to a fresh
`pipeline.run`, exactly as before SC-340. `viewAdoption: false` in `data.json` (the hidden
kill switch, default ON) makes every claim miss, restoring the pre-SC-340 behavior.

**A press across a redraw (#342, #368):** Chromium sends no `click` to a button that left the page between button down and button up (or Space down and Space up), even for an instant, and a save's redraw does exactly that (Reading view, embeds and hover previews move the card; Live Preview draws a new one). `ViewRegistry.own` hands each card to `host/pressCarry.ts`, which, at a primary MOUSE press, notes the block (`ReadingModeBlockHost.drawnPosition`), the pane or embed and the control, and watches for the pressed node being removed. After the release (one `setTimeout(0)`, so the browser's own click comes first), if the node left the page and no trusted click reached a card, it finds the one visible card drawn from the same block (`isDrawnFrom`; waiting up to 500 ms) and, when the same control of it is under the release point, dispatches one `click` with `detail` 1. In every other case there is no click: released elsewhere, the control or the card's text changed, the row or cell around it keyed differently (`data-detail-key`, `data-instance-key`, `data-captain-for`, `data-hero`, `data-round`, `data-dse-focus-at`; a new keyed row element needs its attribute added to `ROW_KEY`), the block gone, or two candidates. In the text, only a run with no letter and no `#` (a bare value) may differ, and not even that when the card had an edit of its own on the way. What this cannot tell apart: rows named only by a number that carry no key, and rows that read and are keyed alike. Nothing about saving changes. Touch needs none of it (the browser picks a tap's target at the end of the tap). **Space (#368)** goes through the same tracker, for the controls the browser clicks when the key comes up: `button`, `summary`, checkbox and radio, at a first key down without Ctrl, Alt or Meta, and only when no key handler of the control prevented that key down (it acted then). Focus stands in for the hit test: at delivery the same control of the redrawn card has it, or nothing has it (`body`: the redraw dropped it). There is no click once focus went to another control, another key went down (modifiers alone excepted), the pointer was pressed or the window lost focus. A key repeat on the new button can make the browser click it itself; nothing is added then. The added click is `el.click()` (`detail` 0, a keyboard press, as the browser's own), sent from a task of its own so the redraw's focus restore (`adoptView.ts`) has run. A card nested in a card is watched by the outer one only. Enter clicks at the key down and loses nothing. Not covered: the pinned sidebar card. Lifecycle G-S342 pins both.

**Identical twin blocks (SC-481):** Obsidian matches the new sections to the old ones by their text, so with two or three blocks of the same text a write to the upper one leaves its old element at the twin's place, with no processor call. `host/remountReused.ts` redraws that element from the block it now sits on (adoption path and every other path, Reading view and Live Preview plain widgets; Live Preview callout widgets, which get no processor call, by an editor update listener, `host/livePreviewReconcile.ts`, SC-537), and the claim guard reads the winner's line from where its write landed, so the writer is adopted on the first click (`registerFrameworkElements.ts` runs both steps after the claim). Lifecycle G-S53 (Reading view, plain Live Preview) and G-S57 (Live Preview callouts) pin it. In an embed or hover preview the handed card can read the same as the block it lands on (both were brought to one number), so its record of its own last write counts only on the block it was written on (`ReadingModeBlockHost.ownWrite`, GH #378; lifecycle G-S378). In an embed or preview of part of a note the handed card is also drawn again from that block (`movedToTwin`, GH #378, #376), so that its clicks are saved there too; an open block form stays open.

**An edit follows its block (#367):** another card's save (or the card's own earlier one) makes Obsidian draw a block again from a note that does not hold the card's unsaved edit yet. `ViewRegistry.unsavedEdit` asks every view of the note with an edit not on disk (live, or released and in `leaving` until its write settles) whether the block being drawn is the one that edit is of, by place and never by text alone (`ReadingModeBlockHost.isEditedBlock`), in the same Reading view, editor or embed (a pane keeps a hidden editor beside its Reading view, so the pane is not enough). The place is the block's number among the note's fenced blocks, and it counts only while the note's outline (the blocks' languages and the number of lines between them, `placeIn`) is the one the edits began with. Block bodies are free to change, so other cards' saves do not matter. After an outside edit that adds or removes a block or a line, identical blocks can no longer be told apart: there is no hand-over and the pin is the section's own, as in a card without #367 (only `claim` still differs while the card's write runs, see `isTwin` below). The same holds for a block `listFences` does not list. Two blocks swapped from outside with the same spacing leave the outline as it was; a write taken over from another card that then lands in the other place, or is refused, is not carried into this one. A live card whose element was dropped or handed to an identical twin is moved to the block's new element (`adoptEdit`) and writes at once, and the element it left is redrawn. That redraw and the ones that follow from it take back no card that has left an element (`leftBehind`), so a wrong answer about a place cannot move cards to and fro for ever. A card Obsidian had already thrown away (Live Preview) hands its unsaved body to the new card (`takeOverEdit` → `continueFrom`); the old view does the one write, the new one only shows it, and its own later edits wait for that write (`takePin` places them where it landed, or as without #367 when an outside edit has moved the block since, `landedPinHolds`; a failed one leaves the note's body and the new card is drawn again, unless it has an edit of its own that carries the lost one). A card with nothing unsaved that now sits on an edited block is redrawn by `ReusedElementRemounter.reconcile`, and `claim` does not give a view an identical twin's section, nor any section but its own block's while its write is still running (`isTwin`). A refused write never follows the element to a twin, and a card whose write was refused is drawn again when its block holds another body than the one it knows. `viewAdoption: false` turns it off. No unsaved edit anywhere in the note means no position is read. Gate: lifecycle G-S367, `test/dom/framework/edit-follows-block.test.ts`.

**Two quick clicks on identical blocks (SC-544):** the SC-481 / SC-537 redraws fix the card a twin is HANDED, but a click on the middle of three identical blocks within the upper's 400 ms debounce has an edit of its own still waiting when the upper's write lands. The rebuild after that write hands the waiting view's element to the next twin, and the debounced flush then resolved its block through that element at flush time (`readSection` -> `posAtDOM` / `getSectionInfo`), so the +1 was written into the twin below ([6,5,6] instead of [6,6,5]); SC-537's check cannot see it (the waiting view still holds the twins' common text). `ReadingModeBlockHost.replaceSource` therefore calls `ViewRegistry.flushPendingWrites(sourcePath, entry)` synchronously, before its own section read: every OTHER live view of the note with an edit still in its debounce (`ElementView.flushPendingWrite()`, a no-op when nothing is scheduled) writes now. Each of them reads its section before any `Vault.process` of that round runs, so every pending edit is placed while its element still sits on its own block; the `Vault.process` calls then chain. It covers the view's own debounced flush and the block edit form's Save (same method), Reading view, Live Preview plain fences and Live Preview callouts, one pane or two. The siblings are written in the order their views were mounted (the registry's order), once each, and the writer's own write comes last: a sibling's own `replaceSource` calls `flushPendingWrites` again, and the registry's re-entrancy guard (reset in a `finally`) makes that nested call return at once, so it never flushes the writer's own waiting view and the writes are not reversed (the `Vault.process` calls then chain). In Live Preview the two writes land about 2 ms apart and Obsidian brings them into the editor as one change, so one Ctrl+Z after two quick clicks reverts both (base: one step per write). Not covered: a non-DSE edit (typing in a twin, an outside edit) inside the 400 ms window, and a click in the ~10 ms between a write and its rebuild (SC-549); a block form opened while another twin's write is still pending (its Save lands in the twin below; exists on base, SC-552). The sidebar host (`SidebarBlockHost.replaceSource`) does not flush: its card pins one block, whose `_dse_anchor` line makes it differ from every twin, so its write cannot shift a twin's element (measured, SC-544 r2). Lifecycle G-S61 pins it.

**Plugin off/on with a note open in Live Preview (SC-545):** see the `host/replugRemount.ts` row of the host table. Reading views and Live Preview code-block widgets are redrawn by Obsidian itself; callout and embed widgets are not, so the unloading instance stashes each card's widget context and the next instance redraws it at layout-ready (A), and rebuilds a note only if a block is still undrawn (B).

**Keyboard focus across an own save in Live Preview (SC-602):** in Reading view a view's own write is ADOPTED (`viewRegistry.claim` + `adoptView`): the same root moves into the new section and `adoptView` puts focus back. Live Preview never adopts — every CodeMirror code-block widget gets its own random docId, so `claim` misses and the redraw is a fresh mount (new root, new view). The old root, with the pressed control in it, is removed by CodeMirror's DOM update and focus falls to `<body>`. Funky timing: Obsidian releases the old widget's render child INSIDE its Live Preview StateField, while the new editor state is computed, before any ViewPlugin runs and before the DOM update (measured on 1.14.4 and 1.15.1); that is the only moment the old root still holds focus, so `ViewRegistry.release` announces itself through `beforeRelease` first. The capture arms only when focus is inside a root in `.cm-content`, that root's view has an unconsumed own-write claim ticket (an outside edit has none), and the ticket has not armed before. The request is keyed by `lastWriteLineStart` (the block the write landed in; an identical twin's live `blockKey()` can already report the twin's line), is scoped to the pane, and is one-shot (claimed once, it is spent). A mouse press never focused the control, so nothing is armed. Reading view and the sidebar are never armed. If a future Obsidian unloads the widget after the DOM removal, nothing is armed and focus falls to `<body>` as before; the e2e INIT-L / CTR-L / CALL-L04 tests go red. `writtenBlockKey` rewrites the trailing `::<line>` of `ReadingModeBlockHost.blockKey()` (pinned in `livePreviewFocusCarry.test.ts`).

**View state across an own save in Live Preview (SC-605):** the same redraw also drops state a view holds that is not note content. `ElementView` has an opt-in seam for it: `carryState?(): unknown` (read while the old root is still in the document, `undefined` = nothing to carry) and `receiveCarriedState?(state: unknown): void` (called on the NEW view before `mount()`, so `onMount` builds with it; validate the shape, it is `unknown`). Only the initiative tracker opts in today: it carries its Malice quick-add draft (`QuickAddDraft`: amount, label, caret), which SC-589 already keeps on the view across Reading-view rebuilds, so every derived thing (hint, Add enabled, validation styling) is recomputed by `buildMaliceQuickAdd` exactly as there. `livePreviewStateCarry.ts` does the hand-off: capture at SC-602's capture points (the `beforeRelease` hook, plus the editor-update path for an identical twin), but armed by the own-write claim ticket ALONE, not by focus, because the press that saves is usually a mouse click and nothing holds focus then; an outside edit has no ticket, so it carries nothing. The carry is keyed by `writtenBlockKey`, scoped to the pane/embed of the old root, one-shot, and expires after `CARRY_TTL_MS` (1500 ms); a capture with nothing to carry drops an older unclaimed one. The claim sits in `pipeline.ts` BEFORE `view.mount` (the redraw's root is already connected there, measured 16/16, so there is no empty first frame); if a future Obsidian changes that ordering, nothing is carried and behaviour is as before SC-605 (e2e INIT-L09..L13/L15/L17 go red). Known, not observed: a hidden `display:none` copy of the written block mounted first would take the carry. Not carried: another copy's own draft (an identical twin, the same note in a second pane) when a sibling copy saves (SC-620). Reading view and the sidebar are never armed (no `.cm-content`; Reading view adopts the view, so its draft never leaves it, and SC-589 covers the sidebar).

**A pinned position: the block edit form on one of several identical blocks (SC-552, SC-549):** SC-544 flushes writes that are WAITING; an open form (or a click whose write is still in its debounce) is a different kind of waiting, and a write that lands above it - another block's click, an outside edit, Sync - makes Obsidian hand the form's rendered element to the identical block below it, or throw it away (two identical blocks, or the last of them). Save used to read its block through that element (`readSection`), so the edit landed one block down, and with the element thrown away the view unloaded and the form closed by itself with nothing saved. Opening the form "after the other writes" (flush, then open) was measured wrong: the clicked view itself sits on the block below once the write settles. So the form pins its block instead: `FormModal`'s constructor (it runs in the pencil's click handler, before any rebuild) asks the host for `BlockHost.pinPosition()` - the note text its section was read from and its own fence line (`BlockPin`) - and Save passes it as `replaceSource(body, { pin })`. Inside `Vault.process`, `ReadingModeBlockHost.pinnedTarget` maps the pinned line through whatever the note has become (`host/lineMap.ts`: common head and tail lines, then a Myers line diff, giving up past `LINE_MAP_MAX_EDITS` = 400) and accepts it only when a fence of the host's language opens there (a closed fence, or the trailing fence that never closes - the same rule as `locateUnterminatedTrailingFence`) with the body the host knows. No search by body (twins cannot be told apart that way, SC-480): a position, with today's placement as the fallback, so a pin that cannot be placed is no new refusal. It covers outside edits and Sync (in-app or on disk) of other blocks and text inserted above, but not an outside edit of the form's OWN block (the pin is refused and the fallback may write a twin; a global "pin or nowhere" rule was left to SC-556). **A form can outlive its view (narrows F1 §4.5, "the form closes when its view unloads"):** `openFormEditor` no longer uses `openManagedModal`: when the owner view unloads, a form that holds a pin and whose host offers `keepFormOpenOn()` (Reading view: the `ViewRegistry`, once the section's render child is gone, the note is still shown in some pane and the registry is still loaded) stays open, hung on a child `Component` of that registry which is removed again when the form closes (nothing builds up across forms); unloading the plugin still closes it, and so does the note leaving the screen (its pane closed or navigated away: the form closes with its view as F1 §4.5 says). That form saves strictly (`pinOnly`): a pin that cannot be placed writes nothing, shows the dropped-write Notice ("the block changed on disk first") and leaves the form open, because the block may be gone and the fallback would write the twin that is left. Forms that were not kept open, and the sidebar's (no `pinPosition`), keep today's behaviour; SC-523's own Live Preview self-close (the form's OWN click still pending) is unchanged. **SC-549 (wide):** the first `notePersistIntent` of a pending round also pins the card's block (`pendingPin`, not re-pinned by later clicks of the round), and the view's own `fromView` write uses and clears it, so a + followed within 400 ms by typing in the note or an outside edit above lands in the block clicked. Gate: lifecycle G-S64 (the plugin's 400 ms timer held and fired by hand; phases (a)-(q)), `test/dom/framework/twin-reuse.test.ts` (SC-552 block), `reading-mode-host-pin.test.ts`, `lineMap.test.ts`.

### Compendium Sync

```
User runs the "Sync compendium" command
        │
        ▼
main.ts syncCompendium (may first offer the layout migration, or ask about a
        │                folder that already has files)
        ▼
CompendiumSyncService.sync asks the GitHub API for the data-unified release
        │
        ▼
Downloads md-dse-unified-{locale}.zip and unzips it in memory
        │
        ▼
applySync compares it with compendium-manifest.json: creates and updates
        │  synced files, leaves the user's own and edited files alone, and trashes
        │  unmodified synced files that the release removed
        ▼
Saves the new manifest
```

## Key Design Decisions

| Decision | Rationale |
|----------|-----------|
| One rendering strategy (Framework v2) | Framework v2 replaced Vue (2026-04-06 revert). Every element gets the same lifecycle, state, persistence and error handling. |
| One error boundary per Framework v2 render (`renderErrorCard`) | One visual + copy standard for a failed block, stage-tagged (`parse`/`schema`/`reference`/`render`). |
| `ReferenceService`/`ValidationService` are plugin-scoped | Built once per plugin load and handed to the pipeline, with no module-global state. |
| Multiple code block aliases per element | Convenience for users: `ds-ft`, `ds-feat`, `ds-feature` all work. Short aliases for frequent use, full names for readability. |
| esbuild, no framework compilation step | Fast builds. YAML loaded as raw strings via a custom loader plugin; CSS is a single `styles-source.css` import bundled by esbuild and copied to `styles.css` (no per-component style extraction, unlike the removed Vue SFC pipeline). |
| Per-load `ValidationService` | One per plugin load, compile-and-cache per element id, dropped on unload — no module-global singleton. |
| One host for Reading view and Live Preview | Obsidian calls the same code block processors in both, so `ReadingModeBlockHost` serves both; the `host/livePreview*.ts` files handle what CodeMirror does differently. |
| SDK as devDependency | `steel-compendium-sdk` is bundled at build time by esbuild, not needed at runtime as a separate package. |

## Dependencies

| Package | Why |
|---------|-----|
| `ajv` / `ajv-errors` / `ajv-keywords` | Runtime YAML schema validation for element inputs (`ValidationService`). |
| `obsidian` (dev) | Obsidian Plugin API types and runtime APIs |
| `steel-compendium-sdk` (dev) | Draw Steel data model parsing (bundled at build time) |
| `esbuild` (dev) | Fast bundler producing `main.js` |
| `fflate` (dev) | Zip extraction for compendium downloads (bundled; SC-328 — JSZip's legacy-browser polyfills injected a dynamic `<script>` element, rejected by Obsidian's community-plugin review) |
| `jest` / `ts-jest` (dev) | Test framework: `unit` (node) and `dom` (jsdom) Jest projects |

Vue (`vue`, `@vue/compiler-sfc`, `unplugin-vue`, `vue-tsc`) was removed in D1 (2026-07) —
see `decisions/2026-04-06-revert-vue-3-adoption.md`.

## Extension Points

- **Adding an element:** declare it in `src/elements/<name>/`, then register it in
  `main.ts`'s `registerFrameworkElementDefinitions()`. The steps are in
  [development.md](development.md#adding-a-new-element).

- **Adding a schema:** put it in `src/elements/<name>/schema.yaml` and pass it as
  `def.schema`; `ValidationService` validates it. A schema that other schemas reference with
  `$ref` goes in `src/framework/dependencySchemas.ts`.

## Constraints

- Must work in Obsidian's sandboxed plugin environment (no direct filesystem access, use
  Vault API).
- Output must be CJS format (`format: "cjs"`) for Obsidian compatibility.
- Target ES2018 for broad Obsidian version support.
- `obsidian`, `electron`, and CodeMirror packages are external (provided by the host
  app).
