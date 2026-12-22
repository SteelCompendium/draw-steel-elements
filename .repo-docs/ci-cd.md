# CI/CD

## Pipeline Overview

| Trigger | What it does | Config file |
|---------|-------------|-------------|
| Push to `main` or `master` | Builds and deploys MkDocs documentation to gh-pages | `.github/workflows/ci.yml` |
| Push to `main` or `develop`, and every pull request | **Plugin CI**: the `test`, `e2e` and `shots-freeze` jobs below. The lifecycle jobs (`lifecycle-part`, `lifecycle`) are held, #333 | `.github/workflows/plugin-ci.yml` |

Plugin builds and releases are done locally via the justfile; CI does not publish them.

### Plugin CI: `test` job

Steps run in this order, and every one is a hard gate (no `continue-on-error`):

1. `npm ci`
2. `npm run tsc` (type check, including `e2e/`)
3. `npm run lint`
4. `npm run lint:review` -- mirrors Obsidian's automated community-plugin review. It **fails on
   errors only** (disabling a restricted rule, unsafe `innerHTML`); warnings are printed in the
   log but do not fail the step, and there is no `--max-warnings` cap.
5. `npm test -- --ci` (jest)
6. `npm run build-no-check` (the bundle must build)
7. `node visual-harness/obsidian-lifecycle.mjs --check-parts`: every lifecycle scenario is in exactly one
   of the seven parts (exit 2 names the id that is not). A scenario in no part is normally caught one step
   earlier: `test/unit/build/lifecycleParts.test.ts` runs the same check in the jest step (5), so `test` goes red
   there and this step is skipped (measured on GitHub, run 50555807434)
8. Playwright Chromium install, then `npm run parity` (Steel theme parity against the committed
   site baseline)

### Plugin CI: `e2e` job

Runs the full `npm run e2e -- --shards=4` in a real Obsidian on `ubuntu-24.04`, in parallel with
`test`. See `e2e/README.md` (CI section) for the cache, timeouts and failure artifact.

### Plugin CI: `shots-freeze` job

`npm run shots` with `DSE_SHOTS_STRICT=1`, then `npm run freeze` (320 print PNGs byte-identical to
`visual-harness/freeze/baseline.sha256`). One job because the PNGs are about 270 MB. Measured on
GitHub: 9m55s to 11m30s. The sweep runs on the vendored fonts in `visual-harness/fonts/`, so the bytes
equal the maintainer's (656 of 656 PNGs identical on two different runner VMs). Before the sweep the job puts the lifecycle-pinned Obsidian
app asar (25 MB, fetched with obsidian-launcher) in `~/.config/obsidian/`, because strict mode fails when the
host-copy pin has nothing to compare against. Cache: `visual-harness/dist/obsidian-1.13.7.asar.gz` and
`visual-harness/dist/emoji-font/NotoColorEmoji.ttf` under `shots-pinned-downloads-<hash of the two pin files>`
(both are sha256-verified whatever the cache holds). On failure it uploads `shots-freeze-out-<run attempt>` (14 days):
`shots.log`, any `--ERROR.png`, and the PNGs that changed with `freeze-lines.txt`.

### Plugin CI: lifecycle is not a CI job yet (held, #333)

`npm run obsidian-lifecycle` is run locally ([development.md](development.md#checks-before-a-pull-request)); no job in
`plugin-ci.yml` runs it. The `test` job still runs its `--check-parts` drift guard (step 7 above), and `shots-freeze`
still reads its Obsidian pin.

Why: while the jobs were on the PR branch (`lifecycle-part` matrix, `lifecycle` aggregate), `lifecycle` was red in 6 of
28 unplanted runs on GitHub's `ubuntu-24.04` runners (about 202 cell-runs), each time on one of four scenarios and not
because of the change under test: `G-S7a` twice (#331, since fixed: the harness now waits for the window's first animation frame), `G-S61` twice (#254), `G-S115` cell (g) once (#237, since fixed), `G-S83`
`form lp` once (#332). The runners were not slower in the red runs. Over the same runs `shots-freeze` was red 0 of 29
and `test` 0 of 17. CI has no retries, so a check that is red about one run in five for reasons unrelated to the
change was left out.

Since then all four are fixed: `G-S115` (#237), `G-S83` (#332), `G-S61` (#254) and `G-S7a` (#331).

To add the jobs back (#333, once a sample of 40 to 60 runs of each part is clean),
revert the one commit titled `ci: hold the lifecycle jobs until the flaky scenarios are fixed (#323)`. It touches only
`.github/workflows/plugin-ci.yml`. Then make the aggregate `lifecycle` a required check, never the cells.

What the held jobs did, as measured while they were on the branch: `lifecycle-part` ran `npm run obsidian-lifecycle -- --part=N/7` for N = 1 to 7, one runner each, in a real Obsidian
that the harness downloads: the version pinned in `visual-harness/obsidian-lifecycle.pin.mjs` (1.15.1). Measured job
times: 3.8 to 7.7 minutes per cell, about 7.7 minutes for the whole matrix (the longest cell). Cache:
`~/.cache/dse-lifecycle-obsidian` (365 MB) under
`dse-lifecycle-obsidian-<os>-<arch>-<app>-<installer>-launcher-<launcher version>`, saved by cell 1 only. `fail-fast` is off, so
every cell reports. On failure a cell uploads `lifecycle-out-part<N>-<run attempt>` (14 days): its log and the FAIL screenshots.

The `lifecycle` aggregate was the one check to require for this gate: it fails unless every cell succeeded (skipped and cancelled
cells fail it too), and its name does not change when the number of parts does. Measured on GitHub with a deliberately
failing scenario (run 50555779604): only that cell went red, the other six ran to the end, `lifecycle` went red, and the
failing cell's artifact held its log and the FAIL screenshot. The cache is saved by cell 1 on a miss only (no "Cache save
failed" annotations from the other six), and the `shots-freeze` job's asar download worked on the first PR run
(24.7 MB, `host-copy pin OK`).

None of the jobs retries anything. A red job stays red until its log is read.

### Check names to require

The names of the checks, for branch protection (a repository setting, changed by the maintainer, not by a PR): `test`, `e2e`, `shots-freeze`.
When #333 adds the lifecycle jobs, also require `lifecycle` (the aggregate), never the `lifecycle-part (N)` cells.

Run the same checks locally before opening a PR; the list and what passing looks like are in [development.md](development.md#checks-before-a-pull-request).

## Build Process

Local build commands:

```sh
# Development (watch mode, sourcemaps, no minification)
npm run dev

# Production (type check + minified bundle, no sourcemaps)
npm run build

# Production without type check
npm run build-no-check
```

esbuild produces a single `main.js` (CJS format) and copies the bundled `main.css`
(from `main.ts`'s `styles-source.css` import — Vue was removed in D1, 2026-07; there is
no more per-component SFC-style extraction step) to `styles.css`.

## Build Artifacts

| Artifact | Description |
|----------|-------------|
| `main.js` | Bundled plugin code (CJS). Uploaded to GitHub releases. |
| `styles.css` | Plugin styles (copied from `main.css` by esbuild plugin). Uploaded to GitHub releases. |
| `manifest.json` | Obsidian plugin manifest with version info. Uploaded to GitHub releases. |

## Branch Strategy

- **`main`** -- GitHub's default branch; released code only
- **`develop`** -- integration branch; **pull requests target `develop`** (see
  [`CONTRIBUTING.md`](../CONTRIBUTING.md))
- **Feature branches** -- named by feature (e.g., `initiative`, `featureblocks`, `negotiation`)
- **`gh-pages`** -- auto-deployed docs site

## Commit Conventions

Commits use informal descriptive messages. No strict conventional commits format is enforced. Examples from history:

```
Removes legacy link
Initial pass on splitting up css
Prepares for release '5.1.1'
Corrects issue where double-clicking on an Element in reading mode will open edit mode
```

## Release Process

### Using the justfile (recommended)

```sh
just release <version>
```

This recipe:
1. Updates `version` in `manifest.json` and `package.json`
2. Runs `npm run build-no-check` (production build)
3. Commits all changes
4. Pushes to origin
5. Creates a GitHub release with tag `<version>`, uploading `main.js`, `manifest.json`, `styles.css`

### Manual release

1. Update version in `manifest.json` and `package.json` (semver without `v` prefix)
2. Update `CHANGELOG.md`
3. Run `npm run build`
4. Create a GitHub release:
   - Tag matches the version in `manifest.json`
   - Upload `main.js`, `manifest.json`, `styles.css` as binary attachments

### Versioning

- Semver without `v` prefix (e.g., `5.1.1`, not `v5.1.1`)
- Tag name = release name = version string
- Obsidian uses `manifest.json` version to check for updates

## Environments

| Environment | Description |
|-------------|-------------|
| Local dev | `npm run dev` in a symlinked Obsidian vault plugin directory |
| Docs site | https://steelcompendium.io (MkDocs Material on gh-pages) |
| Distribution | GitHub Releases (Obsidian community plugin registry fetches from here) |

## Secrets and Configuration

- No secrets required for CI (MkDocs deployment uses `GITHUB_TOKEN` from Actions)
- The `CompendiumDownloader` supports an optional GitHub token for authenticated API requests but does not require one
