# Development

## Prerequisites

| Tool | Version | Source |
|------|---------|--------|
| Node.js | >= 22.15 | `package.json` engines field |
| npm | (bundled with Node) | |
| Obsidian | >= 1.13.0 | `manifest.json` minAppVersion (SC-131: the declarative settings API the settings tab is built on landed in 1.13.0) |
| devbox (optional) | any | `devbox.json` pins Node 24, Xvfb (needed by `npm run e2e` and `npm run obsidian-lifecycle`), `gh` and `jq`. Plain Node per the row above works too |

## Setup

1. Clone the repo:
   ```sh
   git clone https://github.com/SteelCompendium/draw-steel-elements.git
   cd draw-steel-elements
   ```

2. Install dependencies (`npm ci` installs exactly what `package-lock.json` says, as CI does):
   ```sh
   npm ci
   ```

3. Start dev build (watch mode):
   ```sh
   npm run dev
   ```

4. Symlink or copy the repo directory into your Obsidian vault's `.obsidian/plugins/draw-steel-elements/` directory. The dev build produces `main.js` and `styles.css` in the repo root.

5. Enable the plugin in Obsidian Settings > Community Plugins.

## Common Workflows

### Making changes

1. Run `npm run dev` to start the watcher.
2. Edit source files. esbuild rebuilds on save.
3. In Obsidian, toggle the plugin off and on (or reload) to pick up changes.

### Type checking

```sh
npm run tsc
```

Runs `tsc --noEmit` for the plugin and again for `e2e/`. This is also a hard gate in CI
(`plugin-ci.yml`).

### Production build

```sh
npm run build
```

Runs type checking first (`tsc --noEmit`), then builds minified output without sourcemaps.

### Build without type check

```sh
npm run build-no-check
```

Skips `tsc` and just runs esbuild in production mode. Plugin CI, `npm run obsidian-lifecycle`,
`npm run obsidian-shots` and `npm run docs-shots` use it.

### Adding a new element

[`src/elements/counter/`](../src/elements/counter/) is a small persisted element to copy from.

1. Create `src/elements/<name>/definition.ts` exporting an `ElementDefinition`: `id`, `name`,
   `aliases` (`ds-*`, the first one is canonical), `shape` (`static`, `interactive` or
   `persisted`), `parse`, `createView`, and `serialize` (required when `persisted`). Optional:
   `schema`, `chrome` (hover menu and collapse), `authoring`, `deferred` / `hidden`. The type
   in `src/framework/registry.ts` documents every field.
2. Create `view.ts` with an `ElementView` subclass that implements `onMount` (and `onUpdate`
   if the default rebuild is not enough).
3. If the element parses into a model, add `model.ts` with `parse` (and `serialize`). A write
   should not add default keys the user never wrote, or drop keys it does not know; see
   "Writes add no default keys" in [architecture.md](architecture.md) and
   `src/elements/counter/model.ts`.
4. Add `example.yaml` and pass it as `authoring.example`. It is also the visual harness fixture
   and the body of the Obsidian screenshot notes. For validation, add `schema.yaml` and pass it
   as `schema`.
5. Register the definition in `main.ts`'s `registerFrameworkElementDefinitions()`. The code
   block processors, the insert command and the `/ds` entry follow from the registry, and so do
   in-block field suggestions when the definition has a `schema` (or
   `authoring.suggestSchema`).
6. Add the id and its first alias to `visual-harness/aliases.json`, and the fixture to
   `FIXTURES` in `visual-harness/entry.ts`. If the directory name differs from the id, also
   add it to `DIRNAME_OVERRIDES` in `visual-harness/notes-gen.mjs`.
7. Add styles in `styles-source.css`, scoped under `[data-dse-element="<id>"]`. Take font sizes
   from the `--dse-fs-*` scale ([font-sizes.md](font-sizes.md)). For the standard card frame,
   add the id to the selector lists that already name `counter`.
8. Add tests under `test/`. Several existing tests list or count every element (for example
   `test/dom/framework/plugin-wiring.test.ts` and `test/dom/authoring/insertMatrix.test.ts`);
   run `npx jest` and add the new id, row or count where they fail. Cover the element in `e2e/`
   (see [`e2e/README.md`](../e2e/README.md)): unless it is `hidden`, its insert command needs a
   row in `e2e/manifest/authoring-commands.ts`, a row in `ELEMENTS` in
   `e2e/driver/authoringTrips.ts` and a scenario in
   `e2e/specs/authoring/insert-commands.e2e.ts` (for a `deferred` element: `gate-on.e2e.ts` in the
   same folder, plus `GATE_ON_COMMANDS` in the manifest), even if the element has no controls. If it has
   controls, give each a `data-dse-control` id, a manifest row and a scenario.
9. Add user docs in `docs/` and a `mkdocs.yml` nav entry (not for a `deferred` element).

## Testing

- **Jest (unit + jsdom):** `npm test` (or `npx jest`). Two projects: `unit` (node) and `dom` (jsdom). Test
  files are `*.test.ts` under `test/unit` and `test/dom`. Run one project with
  `npx jest --selectProjects unit` (or `dom`), or one file with `npx jest <path>`.
- **Real-Obsidian functional tests:** `npm run e2e` drives a real Obsidian headlessly with real
  input and asserts the note file; per-control coverage manifests are gated. See `e2e/README.md`.
- **Real-Obsidian write-lifecycle gate:** `npm run obsidian-lifecycle` (66 scenarios, about 35 minutes;
  `-- --part=N/7` runs one of its seven parts). CI runs it as the `lifecycle` check. It downloads and launches the Obsidian pinned in
  `visual-harness/obsidian-lifecycle.pin.mjs` (1.15.1), not the one installed on your machine;
  `-- --obsidian=installed` uses the installed one. See `visual-harness/README.md`.
- **Screenshots and the byte check:** `npm run shots` renders every element in Chromium (about 12 minutes);
  `npm run freeze` then checks the print PNGs against `visual-harness/freeze/baseline.sha256`. See `visual-harness/README.md`.

### Checks before a pull request

Run these from the repo root and fix anything red before you open the PR. Plugin CI runs all of these on
every PR (see [ci-cd.md](ci-cd.md)). `npm run e2e`, `npm run obsidian-lifecycle`, `npm run shots` and `npm run freeze` need a Linux machine (below).

| Check | Command | What passing looks like |
|-------|---------|-------------------------|
| Type check | `npm run tsc` | No errors, exit code 0. Covers `src/` and `e2e/` (`tsc --noEmit` plus `tsc --noEmit -p e2e`). |
| Lint | `npm run lint` | 0 errors, exit code 0. A warning may be listed (there is one today); it does not fail the check. |
| Obsidian review mirror | `npm run lint:review` | The summary reads `N problems (0 errors, M warnings)` and the exit code is 0. Warnings are allowed (there are some today) and do not fail the check; any error does. Please do not add new warnings in `src/` or `main.ts`: the maintainer has to clear them before a release. It mirrors the scan Obsidian runs on community plugins, which rejects a release on errors such as disabling a restricted lint rule or assigning unsafe HTML to `innerHTML`. |
| Unit and DOM tests | `npx jest` | Every suite passes: neither the `Test Suites:` line nor the `Tests:` line of the summary contains `failed`, and the exit code is 0. (A suite that cannot load, for example on a broken import, appears only on the `Test Suites:` line.) A few `skipped` tests and one skipped suite are normal. |
| Real-Obsidian e2e | `npm run e2e` | The summary line reads `OBSIDIAN-E2E done: N/M ok, 0 failed, K known-bug, coverage: Y/Y pairs` (near the end of the output; a line or two may follow it). The two things that matter are `0 failed` and `Y/Y` (every manifest control and interaction pair is driven). Known-bug tests are expected failures and count as ok. |
| Real-Obsidian lifecycle | `npm run obsidian-lifecycle` | `OBSIDIAN-LIFECYCLE done: 66/66 ok, 0 failed`, exit code 0. About 35 minutes; `-- --part=N/7` (N = 1 to 7) runs one part and prints `done: n/n ok, 0 failed`. |
| Screenshot sweep | `npm run shots` | Exit code 0 and no `FAIL` line (about 12 minutes; 656 PNGs in `visual-harness/shots/`). |
| Freeze (byte check) | `npm run freeze` | `freeze OK (N/N frozen print PNGs byte-identical ...)`, exit code 0. Run it right after a full `npm run shots`; after a narrowed shots run add `--allow-missing`. |

Notes on running them:

- **`npm run e2e` is written for Linux.** It starts its own virtual display (Xvfb, so `xvfb` must be
  installed, or use `devbox shell`), downloads a pinned Obsidian on the first run (about 1 GB on disk, cached under
  `~/.cache/dse-e2e-obsidian`) and exits 2 when there is no Xvfb. On macOS or Windows, skip it and say so in the
  PR: CI runs the full suite on every pull request. The same goes for `npm run obsidian-lifecycle` (it
  downloads Obsidian 1.15.1, 365 MB, into the same cache) and for `npm run shots` and `npm run freeze` (the PNG bytes are
  only comparable on Linux, and `shots` needs Playwright's Chromium: `npx playwright install --with-deps chromium`;
  it also fetches two pinned files, Obsidian's `app.css` and an emoji font, into `visual-harness/dist/`).
  [`CONTRIBUTING.md`](../CONTRIBUTING.md) lists what each needs and what to do on macOS and Windows. A full run takes about 6 to 12 minutes on 4 cores. Options (`--element`, `--only`, `--shards`) are in `e2e/README.md`; a partial run does not apply
  the coverage gate, so it is not a substitute for the full run.
- **Read the tool's own summary line and its exit code.** Do not pipe a check into `tail` or `tee` and then
  trust what you see; see "A failing check looks green" in [troubleshooting.md](troubleshooting.md).
- **Delete a built `main.js` before running jest.** A leftover `main.js` in the repo root can make jest test
  old code (see [troubleshooting.md](troubleshooting.md)). `npm run e2e`, `npm run dev` and
  `npm run obsidian-lifecycle` all write one, so delete it again when you go back to jest after any of them.
- **A fresh clone has no `node_modules`.** A missing install shows up as `command not found` or module-not-found
  errors from `tsc`, `jest` or `esbuild`: run `npm ci`. Run it again after a rebase that changed
  `package.json` or `package-lock.json`; stale `node_modules` can produce phantom `tsc` errors.

## Debugging

- Plugin logs to the browser console. Open Obsidian's DevTools (Ctrl+Shift+I / Cmd+Option+I).
- Look for `Draw Steel Elements:` prefixed log messages.
- Schema validation errors are displayed inline in the rendered element container.
- Reference resolution failures show the attempted paths in the error message.

### Useful debug steps

1. Open DevTools console in Obsidian.
2. Filter for `Draw Steel` or `DSE` in console output.
3. A block that failed to draw shows an error card (`.dse-error-card`) naming the stage: parse, schema, reference or render.
4. For reference resolution issues, check that the target file exists at the expected path or in the compendium directory.
