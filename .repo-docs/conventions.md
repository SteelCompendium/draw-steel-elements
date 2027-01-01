# Conventions

## File and Directory Naming

- **Directories:** lowercase (`drawSteelAdmonition/` is an older exception); element directories are kebab-case (`src/elements/stamina-bar/`, `src/elements/values-row/`)
- **TypeScript files:** PascalCase where a file is named after its one main class (`CompendiumIndex.ts`, `ReadingModeBlockHost.ts`), camelCase otherwise (`renderFeature.ts`, `common.ts`). The rule is not strict: some files holding one class are camelCase (`pipeline.ts`, `viewRegistry.ts`, `manifest.ts`). An element directory uses the fixed names `definition.ts`, `view.ts` and `model.ts`
- **Schema files:** `schema.yaml` beside its element; the shared ones in `src/model/schemas/` are PascalCase with a `Schema` suffix (`ComponentWrapperSchema.yaml`, `SkillsSchema.yaml`)

## Code Style

- **Formatter:** None configured (no Prettier)
- **Linter:** ESLint with `@typescript-eslint`
- **Config:** `eslint.config.mjs` (flat config; `eslint.review.config.mjs` is the review mirror)
- **Key rules** (`npm run lint` = `eslint src main.ts e2e test visual-harness tools scripts jest.config.ts` and the root `*.mjs`):
  - `src/` and `main.ts`: `eslint-plugin-obsidianmd` `recommended` (0.6.0, pinned) plus typescript-eslint's type-checked rules, against `tsconfig.json`. `ui/sentence-case` is the plugin default (off). `obsidianmd/prefer-file-manager-trash-file` is off for `main.ts` only (SC-653 D2: the folder trash must never delete for good).
  - `e2e/`: typescript-eslint's recommended type-checked rules; the `obsidianmd/*` rules do not apply (Node-side test code), and `await-thenable`, `require-await` and the `no-unsafe-*` rules are off (wdio chainables, page-side values).
  - Disable comments, in every linted directory: a directive for any rule on the plugin's restricted list (`obsidianmd/*` except `no-misused-promises`, `no-console`, `no-restricted-globals`, `no-alert`, `no-eval`, `@typescript-eslint/no-deprecated`, `@typescript-eslint/no-explicit-any`, the sdl `no-inner-html` / `no-document-write`, ...) is an error, and every directive needs a `-- reason` (`RESTRICTED_DISABLES` in `eslint.config.mjs`). `test/`, `visual-harness/`, `tools/`, `scripts/`, `jest.config.ts` and the root configs get only this guard. Obsidian's review rejected 7.0.0 for disable comments (SC-736): fix the code instead.
  - `npm run lint:review` (`eslint.review.config.mjs`): a local mirror of Obsidian's community-plugin review. It ignores this repo's per-directory offs, and only a restricted disable or an unsafe DOM write (`no-unsanitized`) is an error; everything else is a warning. Plugin CI runs it and fails on errors; 0 errors are also required before a release. It also lints `e2e/` with the rules `recommended` withholds from test paths, because the live review reports them there. To keep those findings down, e2e code imports Node built-ins only through `e2e/driver/node.ts`, takes the settings folder name from `CONFIG_DIR` in `e2e/driver/env.ts`, logs with `console.debug`, waits with `browser.pause`, and awaits `el.getElement()` rather than the chainable.

- **EditorConfig:** `.editorconfig`
  - Indent: 4 spaces
  - Line endings: LF (Git stores LF too, see `.gitattributes`)
  - Charset: UTF-8
  - Final newline: yes

## TypeScript Configuration

- **Path aliases:** `@/*` -> `src/*`, `@model/*` -> `src/model/*`, `@utils/*` -> `src/utils/*`, `@views/*` -> `src/views/*`, `@drawSteelAdmonition/*`
- **Strict null checks:** enabled
- **No implicit any:** enabled
- **Module:** ESNext, target ES6

There is no UI framework: elements build their DOM with Obsidian's `createEl` / `createDiv`
on the Element Framework (see [architecture.md](architecture.md)). Vue 3 was used from
2025-08 and removed in 2026-07; see [decisions/](decisions/).

## Naming Conventions

- **Classes:** PascalCase (`ElementPipeline`, `CompendiumIndex`, `DrawSteelAdmonitionPlugin`)
- **Interfaces:** PascalCase, descriptive (`DSESettings`, `ValidationResult`, `ValidationError`)
- **Methods:** camelCase (`onMount`, `resolveReferences`, `syncCompendium`)
- **Constants:** UPPER_SNAKE_CASE (`DEFAULT_SETTINGS`)
- **Code block tags:** lowercase with hyphens, `ds-` prefix (`ds-feature`, `ds-stamina-bar`)
- **CSS classes:** `dse-` prefix with `__` parts (`dse-counter`, `dse-counter__name`, `dse-error-card`); a few older `ds-` classes remain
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

Commits use Conventional Commit prefixes (`feat`, `fix`, `docs`, `test`, `ci`, `chore`, `revert`), often with a scope and the issue number:

```
fix(initiative): the Stamina and Conditions windows name the creature they are for (#343)
docs(rolling): the Rolling settings screenshot is back (#288)
chore(release): prepare 7.0.7
```
