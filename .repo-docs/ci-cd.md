# CI/CD

## Pipeline Overview

| Trigger | What it does | Config file |
|---------|-------------|-------------|
| Push to `main` or `master` | Builds and deploys MkDocs documentation to gh-pages | `.github/workflows/ci.yml` |
| Push to `main` or `develop`, and every pull request | **Plugin CI**: the `test` job and the `e2e` job below | `.github/workflows/plugin-ci.yml` |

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
7. Playwright Chromium install, then `npm run parity` (Steel theme parity against the committed
   site baseline)

### Plugin CI: `e2e` job

Runs the full `npm run e2e -- --shards=4` in a real Obsidian on `ubuntu-24.04`, in parallel with
`test`. See `e2e/README.md` (CI section) for the cache, timeouts and failure artifact.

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
