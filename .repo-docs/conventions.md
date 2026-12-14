# Conventions

## File and Directory Naming

- **Directories:** PascalCase for feature modules (`Features/`, `StaminaBar/`, `Counter/`), camelCase for some (`featureblock/`, `negotiation/`, `statblock/`)
- **TypeScript files:** PascalCase for classes and components (`FeatureProcessor.ts`, `StaminaBarView.ts`), camelCase for non-class modules (`common.ts`, `initiativeProcessor.ts`)
- **Vue files:** PascalCase (`HorizontalRule.vue`, `StaminaBar.vue`, `CollapsibleHeading.vue`)
- **Schema files:** PascalCase with `Schema` suffix (`ComponentWrapperSchema.yaml`, `SkillsSchema.yaml`)

## Code Style

- **Formatter:** None configured (no Prettier)
- **Linter:** ESLint with `@typescript-eslint`
- **Config:** `eslint.config.mjs` (flat config; `eslint.review.config.mjs` is the review mirror)
- **Key rules** (`npm run lint` = `eslint src main.ts e2e test visual-harness tools scripts jest.config.ts` and the root `*.mjs`):
  - `src/` and `main.ts`: `eslint-plugin-obsidianmd` `recommended` (0.6.0, pinned) plus typescript-eslint's type-checked rules, against `tsconfig.json`. `ui/sentence-case` is the plugin default (off). `obsidianmd/prefer-file-manager-trash-file` is off for `main.ts` only (SC-653 D2: the folder trash must never delete for good).
  - `e2e/`: typescript-eslint's recommended type-checked rules; the `obsidianmd/*` rules do not apply (Node-side test code), and `await-thenable`, `require-await` and the `no-unsafe-*` rules are off (wdio chainables, page-side values).
  - Disable comments, in every linted directory: a directive for any rule on the plugin's restricted list (`obsidianmd/*` except `no-misused-promises`, `no-console`, `no-restricted-globals`, `no-alert`, `no-eval`, `@typescript-eslint/no-deprecated`, `@typescript-eslint/no-explicit-any`, the sdl `no-inner-html` / `no-document-write`, ...) is an error, and every directive needs a `-- reason` (`RESTRICTED_DISABLES` in `eslint.config.mjs`). `test/`, `visual-harness/`, `tools/`, `scripts/`, `jest.config.ts` and the root configs get only this guard. Obsidian's review rejected 7.0.0 for disable comments (SC-736): fix the code instead.
  - `npm run lint:review` (`eslint.review.config.mjs`): a local mirror of Obsidian's community-plugin review. It ignores this repo's per-directory offs, and only a restricted disable or an unsafe DOM write (`no-unsanitized`) is an error; everything else is a warning. Not a CI gate: run it before a release (0 errors required).

- **EditorConfig:** `.editorconfig`
  - Indent: 4 spaces
  - Line endings: CRLF
  - Charset: UTF-8
  - Final newline: yes

## TypeScript Configuration

- **Path aliases:** `@/*` -> `src/*`, `@model/*` -> `src/model/*`, `@utils/*` -> `src/utils/*`, `@views/*` -> `src/views/*`, `@drawSteelAdmonition/*`, `@drawSteelComponents/*`
- **Strict null checks:** enabled
- **No implicit any:** enabled
- **Module:** ESNext, target ES6
- **Vue:** `vue-tsc` used for type checking Vue SFCs

## Vue Conventions

- **API:** Composition API only (`__VUE_OPTIONS_API__` set to `false`)
- **Dependency injection:** Obsidian plugin, app, and context provided via Vue's `provide`/`inject`
- **Component props:** Model data passed as props from `genericComponentProcessor`

## Naming Conventions

- **Classes:** PascalCase (`FeatureProcessor`, `ReferenceResolver`, `DrawSteelAdmonitionPlugin`)
- **Interfaces:** PascalCase, descriptive (`DSESettings`, `ValidationResult`, `ValidationError`)
- **Methods:** camelCase (`postProcess`, `resolveReferences`, `downloadAndExtractRelease`)
- **Constants:** UPPER_SNAKE_CASE (`DEFAULT_SETTINGS`)
- **Code block tags:** lowercase with hyphens, `ds-` prefix (`ds-feature`, `ds-stamina-bar`)
- **CSS classes:** lowercase with hyphens, `ds-` prefix (`ds-container`, `ds-multiline`, `ds-vue-wrapper`)
- **Font sizes come from the `--dse-fs-*` role scale — a hardcoded `font-size` is
  prohibited.** Nine role tokens (`heading`/`subheading`/`numeral`/`body`/`control`/
  `secondary`/`label`/`caption`/`micro`), all `em` ratios so the plugin never states an
  absolute size and never fights the user's theme. Pick the role that says what the text
  IS, never how big it should look. Obsidian's absolute `--font-ui-*` interface sizes are
  on the same prohibition (they track a different slider from note text, which is how sizes
  drift apart). Full rules, the per-role table, and what the scale does NOT replace:
  [font-sizes.md](font-sizes.md). Gated by
  `test/unit/build/fontSizeContract.test.ts`, which also forbids inline `style.fontSize`
  from TypeScript.
- **CSS browser support floor is Chromium 106** (the oldest Electron a supported Obsidian
  desktop still ships). Any above-floor feature needs a floor-safe fallback, and a
  `var()`-bearing `color-mix()` needs an `@supports` **gate** around the enhanced
  declaration — a static twin authored merely *above* it does not survive, because the
  declaration parses and then fails at computed-value time (SC-171). `styles-source.css`'s
  "SUPPORT FLOOR" note is the authority; `test/unit/build/cssSupportFloor.test.ts` gates it.

## Commit Messages

Based on observed patterns, commits use short descriptive sentences without conventional commit prefixes:

```
Removes legacy link
Initial pass on splitting up css
Corrects issue where double-clicking on an Element in reading mode will open edit mode
Checkpoint: basic functionality for initiative tracker
Featureblocks are feature complete
```

Release commits follow the pattern: `Prepares for release '<version>'`
