# CI/CD

## Pipeline Overview

| Trigger | What it does | Config file |
|---------|-------------|-------------|
| Push to `main` or `develop` | Builds and deploys MkDocs documentation to gh-pages | `.github/workflows/ci.yml` |
| Push to `main` or `develop`, and every pull request | **Plugin CI**: four gates, the `test`, `e2e`, `shots-freeze` and `lifecycle` jobs below (`lifecycle` sums up the `lifecycle-part` matrix) | `.github/workflows/plugin-ci.yml` |

The maintainer releases the plugin by hand (see [Release Process](#release-process)); CI does not publish it.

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
app asar (25 MB, fetched with obsidian-launcher) in `~/.config/obsidian/`: the host-copy pin compares with
exactly that version, and strict mode fails when it has nothing to compare against. Cache: `visual-harness/dist/obsidian-1.13.7.asar.gz` and
`visual-harness/dist/emoji-font/NotoColorEmoji.ttf` under `shots-pinned-downloads-<hash of the two pin files>`
(both are sha256-verified whatever the cache holds). On failure it uploads `shots-freeze-out-<run attempt>` (14 days):
`shots.log`, any `--ERROR.png`, and the PNGs that changed with `freeze-lines.txt`.

### Plugin CI: lifecycle jobs (`lifecycle-part`, `lifecycle`)

`lifecycle-part` is a matrix of seven cells. Each runs `npm run obsidian-lifecycle -- --part=N/7` (N = 1 to 7) on its own
`ubuntu-24.04` runner; the parts are the table in `visual-harness/lifecycle-parts.mjs`. The matrix lists part numbers only,
so a table of another length turns every cell red (exit 2) instead of skipping scenarios. `fail-fast` is off, so every cell
reports.

- **Obsidian:** the version pinned in `visual-harness/obsidian-lifecycle.pin.mjs` (app and installer 1.15.1), the one a
  local run downloads.
- **Cache:** `~/.cache/dse-lifecycle-obsidian` (about 365 MB) under
  `dse-lifecycle-obsidian-<os>-<arch>-<app>-<installer>-launcher-<launcher version>`. Every cell restores it; only cell 1
  saves it, on a miss and when the download is complete.
- **Timeouts and concurrency:** 15 minutes on the scenario step inside a 20-minute job. A new push to a pull request cancels
  that PR's cells in progress; pushes to `main` / `develop` are never cancelled.
- **A red cell:** read its log. A `FAIL:` line is a failed scenario (exit 1). An `OBSIDIAN-LIFECYCLE environment:` line
  with no `done:` line is exit 2: the run could not be set up (the download, Xvfb or Obsidian, or no first animation frame
  within 30 s of the plugin loading). Both are red.
- **Artifact:** on failure or cancellation a cell uploads `lifecycle-out-part<N>-<run attempt>` (14 days): its log, and the
  FAIL screenshots when a scenario failed. `<id>-FAIL.png` is the page at the moment the first check failed, before the
  scenario cleaned up. `<id>-FAIL-2.png` and up (five pictures at most) are further failing cells. `<id>-FAIL-end.png` is
  the page after the scenario. A check that looks at a cleanup (a modal left open) shows the page after it. The `FAIL:`
  line names each file, or says `no shot of the failing state`. Only the main window is in the picture, not a popout.
- **Times on GitHub:** 3.8 to 7.9 minutes per cell (40 runs of each part). The matrix takes as long as its longest cell, about
  7.5 to 8 minutes when all seven start at once, and a run uses about 42 runner-minutes.

The `lifecycle` aggregate fails unless every cell succeeded (a skipped or cancelled cell fails it too), and its name does not
change when the number of parts does. Measured on GitHub with a deliberately failing scenario (run 50555779604): only that
cell went red, the other six ran to the end, `lifecycle` went red, and the failing cell's artifact held its log and the FAIL
screenshot.

The jobs were held back for a while because four scenarios were flaky on GitHub's runners (`G-S7a` #331, `G-S61` #254,
`G-S115` #237, `G-S83` #332). All four are fixed, and before the jobs came back (#333) each part ran 40 times on GitHub
(runs 51166776363 and 51180180602): 279 of 280 cells were green and none of the four recurred.

`G-S11` (part 2, #347), the red cell of that sample, is fixed too (harness only; no plugin change). The plugin writes the
anchor into the note first and opens the sidebar after it (on GitHub runners the panel is there 4 to 12 ms later, 280 pins);
the harness read the sidebar at once. It now waits until the sidebar holds a panel (`t.sidebarPanel()`), and after any failed
scenario the runner closes the sidebar, so one failure no longer fails later sidebar scenarios (unless the sidebar opens
only after that clean-up).

No lifecycle scenario is known to be flaky. The samples do not rule out rarer flakes: 0 reds in 40 runs of a part still allows
a true rate of up to 7.2% (95%, one-sided).

None of the jobs retries anything. A red job stays red until its log is read.

### Check names to require

For branch protection: `test`, `e2e` and `shots-freeze`; `lifecycle` (the aggregate, never the `lifecycle-part (N)` cells) may
now be made a required check too. Requiring a check is a repository setting that the maintainer changes; no PR or workflow
file sets it. `lifecycle` has not been made required.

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

Commits use Conventional Commit prefixes; see [conventions.md](conventions.md#commit-messages).

## Release Process

### Prepare the release commit

1. Run `just prep_release <version>`. It writes the version into `package.json`, `package-lock.json`,
   `manifest.json` and `versions.json` (a new row mapping the version to `minAppVersion`), then checks
   that the four agree (`scripts/check-versions.mjs`; jest runs the same check). It commits, tags, pushes
   and publishes nothing. It refuses anything but `x.y.z`, and a version that is not higher than the
   current one. Without `just`, run `npm version <version>`: `.npmrc` turns off npm's own commit and
   tag (`git-tag-version=false`).
2. In `CHANGELOG.md`, promote the `## Unreleased` header to `## <version>`.
3. Run the checks ([development.md](development.md#checks-before-a-pull-request)).
4. Commit the four version files and `CHANGELOG.md` as `chore(release): prepare <version>`.
5. Land it on `develop` and wait for Plugin CI to be green on that commit.

### Publish it

The maintainer only. Every release needs the maintainer's explicit go. `<sha>` below is the full id of
the release commit.

1. Make a clean clone and check out the release commit. Check that `origin/develop` is that commit and
   that the manifest has the right version:

   ```sh
   git checkout --detach <sha>
   git rev-parse origin/develop   # prints <sha>
   jq -r .version manifest.json   # prints <version>
   ```

2. Build in that clone: `npm ci && npm run build`.
3. Publish. GitHub creates the tag; the title and the tag have no `v`.

   ```sh
   gh release create <version> main.js manifest.json styles.css --target <sha> --title <version> --latest --notes-file <file>
   ```

4. Check that it is not a pre-release and has the three files, and that it is the latest release:

   ```sh
   gh release view <version> --json isPrerelease,assets
   gh api repos/SteelCompendium/draw-steel-elements/releases/latest --jq .tag_name   # prints <version>
   ```

5. Only then fast-forward `main` to the release commit: `git push origin <sha>:main` (never force it).
   Obsidian reads `manifest.json` on `main` and downloads the release with that version, so the release
   must exist first.

### Release candidates (BRAT only)

A release candidate published as a normal release once reached real users through Obsidian's updater.
Testers install one with the BRAT plugin. The maintainer only, with an explicit go, as for a release.

- Never bump or commit an rc version, and never move `main`.
- In a clean clone of the `develop` commit to test, build, and set the version in a scratch copy of
  `manifest.json`. That copy is the one you upload:

  ```sh
  npm ci && npm run build
  mkdir rc
  jq '.version = "<x.y.z-rc.N>"' manifest.json > rc/manifest.json
  jq -r .version rc/manifest.json   # prints <x.y.z-rc.N>
  gh release create <x.y.z-rc.N> main.js rc/manifest.json styles.css --target <develop sha> --title "<x.y.z-rc.N> (beta, BRAT only)" --prerelease --latest=false --notes-file <file>
  ```

- Afterwards, this must still print the stable version:

  ```sh
  gh api repos/SteelCompendium/draw-steel-elements/releases/latest --jq .tag_name
  ```

- Obsidian's own updater does not move a release candidate to the final release, so the notes tell
  testers to update through BRAT.

### Versioning

- Semver without `v` prefix (e.g., `5.1.1`, not `v5.1.1`)
- Tag name = release name = version string (an rc adds a suffix to the name)
- Obsidian reads the version in `manifest.json` on `main` to check for updates, and downloads the release
  with that version

## Environments

| Environment | Description |
|-------------|-------------|
| Local dev | `npm run dev` in a symlinked Obsidian vault plugin directory |
| Docs site | https://steelcompendium.io/draw-steel-elements/ (MkDocs Material on gh-pages) |
| Distribution | GitHub Releases (Obsidian community plugin registry fetches from here) |

## Secrets and Configuration

- No secrets required for CI (MkDocs deployment uses `GITHUB_TOKEN` from Actions)
- The plugin's compendium sync calls the GitHub API without a token
