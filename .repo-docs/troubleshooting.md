# Troubleshooting

## Do NOT

- **Do not use Live Preview mode.** The plugin only renders in Reading mode. Live Preview uses a different CodeMirror 6 rendering pipeline that the plugin does not support.
- **Do not store homebrew content in the compendium download directory.** The `CompendiumDownloader` deletes the entire destination directory before extracting a new release. Default directory: `DS Compendium`.
- **Do not use the `v` prefix in version tags.** The manifest, package.json, and GitHub release tags all use bare semver (e.g., `5.1.1`).
- **Do not register schemas that are validated directly** in `initializeSchemas()`. Only register dependency schemas that other schemas reference via `$ref`.

## Running the checks

Problems with `tsc`, `lint`, `lint:review`, `jest`, `e2e`, `obsidian-lifecycle`, `shots` and `freeze` themselves (the list is in
[development.md](development.md#checks-before-a-pull-request)), not with the plugin.

### Jest fails with "X is not a function" on code you just changed

**Cause:** a stale `main.js` in the repo root. `main.js` is a build artifact (git-ignored). Tests that
import the plugin entry point through a relative path (`visual-harness/entry.ts` imports `../main`) get
`main.js` rather than `main.ts` when both exist, because jest tries the `.js` extension first. So jest tests
the bundle you built last, not your source. Some tests (`test/unit/build/`) run a production build, so one jest
run can leave a `main.js` behind for the next.

**Fix:** delete the build output, then re-run jest:

```sh
rm -f main.js styles.css
npx jest
```

If a failure names a function or option you only just added, suspect this first.

### A failing check looks green

**Cause:** you read the wrong exit code. In a shell, a pipeline reports the status of its **last** command, so
`npx jest 2>&1 | tail -5` exits 0 whatever jest did (`tail` succeeded), and `npm run lint | tee lint.log` does
the same. Some wrappers also report a misleading status: with devbox, `devbox run -- bash -c 'false; echo rc=$?'`
prints `rc=0`, so an echoed `$?` inside a `bash -c '...'` string cannot be trusted there.

**Fix:** make the check the last (or only) command and read the process's own exit code and summary line. In
a plain shell, redirect to a file instead of piping, and read the file afterwards:

```sh
npx jest > jest.log 2>&1; echo "exit code: $?"
tail -n 20 jest.log
```

Inside a wrapper such as `devbox run`, put the commands in a small script file (the script can record its own
`$?`) and run `devbox run -- bash script.sh`, or run the check bare and read `devbox run`'s own exit status. Whatever you use, also read the tool's own summary
(`Test Suites:` and `Tests:` with no `failed`, `N problems (0 errors ...)`, `OBSIDIAN-E2E done: ... 0 failed ...`): do not infer a pass
from the absence of red text.

### Jest reports "Exceeded timeout of 30000 ms" or a test passes alone but fails in the full run

**Cause:** treat it as a real hang until proven otherwise. Jest's per-test timeout is 30 s (`testTimeout` in
`jest.config.ts`, applied to both projects), about 6 times what these tests take alone, so load alone rarely
reaches it, though a very busy machine (other builds, a running e2e, a small CI runner) can. It is a hang
detector, not a performance budget.

**Fix:** re-run the failing file alone first (`npx jest <path>`). If it passes alone and a full run on a
quiet machine is green, it was load. If it also times out alone, treat it as a real hang. To reproduce a
load-shaped failure on purpose, pin jest to one CPU while keeping its workers: `taskset -c 0 npx jest -w 11`
(Linux; the `-w` matters, because with one visible core jest otherwise runs in band and never slows anything
down). Do not lower a test's timeout below 30 s, and do not read the wall clock in a test whose result
depends on elapsed time: use jest fake timers and advance the clock by literal amounts.

### `command not found`, or module-not-found errors from `tsc`, `jest` or `esbuild`

**Cause:** no `node_modules` (a fresh clone or worktree), or stale ones after the dependencies changed.

**Fix:** `npm ci`.

### `npm run e2e` exits 2 straight away

**Cause:** an environment problem: no Xvfb on the machine, a build failure, an unknown `--only` id, or a `.only` / `.skip` / `xit` / `xdescribe` left in a
spec (the output names the `file:line`). The exit
code is 2 for usage and environment errors, 1 for failed tests.

**Fix:** read the first lines of its output. Install Xvfb (or use `devbox shell`, which provides it); on macOS or
Windows run the other four checks and leave e2e to CI.

### `npm run obsidian-lifecycle` exits 2: the pinned Obsidian is not cached and there is no network

**Cause:** the default mode needs Obsidian 1.15.1 (app and installer), and downloads it once. Offline with an empty cache,
it stops before any scenario and prints the command that fetches it.

**Fix:** go online and run what it prints, `npx obsidian-launcher download desktop -v 1.15.1 -i 1.15.1 -c <cache dir>`
(the cache dir is `~/.cache/dse-e2e-obsidian` unless `OBSIDIAN_CACHE` is set), or just run `npm run obsidian-lifecycle` again online.
Always pass `-i`: without it the launcher picks the earliest installer. `-- --obsidian=installed` runs the Obsidian installed on your machine instead.

### `npm run obsidian-lifecycle` exits 2 naming a scenario id

**Cause:** the part table (`visual-harness/lifecycle-parts.mjs`) does not match the scenario list: a scenario in no part or in two parts,
an id that is not a scenario, or an empty part. In CI the first sign is a red `test` job at the jest step
(`test/unit/build/lifecycleParts.test.ts`), or at its `--check-parts` step.

**Fix:** put the id in exactly one part, or remove the stale id. `npm run obsidian-lifecycle -- --check-parts` checks it without launching anything.

### `npm run obsidian-lifecycle` fails one scenario that your change does not touch

**Cause:** one scenario has failed on GitHub's runners without a product cause and is not fixed yet (CI had the lifecycle
jobs on a branch for a while; they were red in 6 of 28 runs, on this one and on `G-S61` (#254), `G-S115` (#237) and
`G-S83` (#332), all three fixed since, which is why lifecycle is not a CI job yet, #333):

| Scenario | Part | Failure | Issue |
|---|---|---|---|
| `G-S7a` | 1 | `no Increase button on counter #1`, a few seconds after start | #331 |

`G-S61` (part 4, #254) is fixed: do not re-run a red away, it is a result. The one known exception is a single write of the
note that stalls for more than 1000 ms, which fails it by its catch-up cap.

**Fix:** if exactly one of these fails and your change does not touch that area, run that part once more with
`npm run obsidian-lifecycle -- --part=N/7` (N from the table) and report both results in the PR, with the issue
number. Any other failing scenario, or two failing in one run, is a result: read its log. Do not edit the scenario
to make it pass.

### `npm run shots` warns `emoji UNAVAILABLE`, or fails with `shots strict: FAIL (the pinned emoji font is unavailable ...)`

**Cause:** the emoji font (Noto Color Emoji, 10.6 MB) is fetched on first use and is not cached, and there is no network. Without it the
10 `featureblock*--steel-dark/light.png` shots draw their icons as boxes. A default run only warns; strict mode (CI) fails.

**Fix:** go online and run `npm run emoji-font`. `npm run host-css` does the same for Obsidian's `app.css`.

### `npm run freeze` fails after I changed nothing

**Cause:** check these in order. (1) The shots were not from a FULL `npm run shots`: a narrowed run (`--element=`, `--bg=`) leaves
the listed files unproduced, which fails; run the full sweep, or use `npm run freeze -- --allow-missing` for a narrowed run. (2) The shots on disk
are from before your last change or from another branch: run `npm run shots` again. (3) Playwright's Chromium differs from the lockfile's:
run `npm ci` and `npx playwright install chromium`. (4) You are not on Linux: the bytes cannot match (see "macOS and Windows" in
[`CONTRIBUTING.md`](../CONTRIBUTING.md)). The first lines of the `npm run shots` output show `shots fonts: harness fontconfig ... (12 vendored files ...)` when the vendored fonts are in force; if it
says `NOT PORTABLE` you are not on Linux.

**Fix:** the freeze output names the files. Do not edit `visual-harness/freeze/baseline.sha256` to make them match: if the change to print output is intended, say so in the PR and let the maintainer decide.

## Known Issues

- **No Live Preview support** -- Elements only render in Reading mode. This is the primary known limitation.
- **Double-click to edit** -- Fixed in v5.1.1. Previously, double-clicking a rendered element in Reading mode would switch to edit mode.
- **Compendium re-download required on breaking SDK updates** -- When the SDK version has breaking changes, users must re-download the compendium. The old compendium directory is deleted.

## Common Errors

### "Reference file (path) not found"

**Cause:** The `@path` or `[[wikilink]]` reference in element YAML points to a file that doesn't exist.

**Fix:** Check that:
1. The file exists at the exact path specified
2. The file exists in the compendium directory (`DS Compendium/` by default)
3. The file name matches (case-sensitive on some platforms)
4. The `.md` extension is included or the file is discoverable without it

### "No Draw Steel Elements code block (ds-*) found in [file]"

**Cause:** A reference points to a note, but that note doesn't contain any `ds-*` code block.

**Fix:** Ensure the referenced note contains a fenced code block with a `ds-*` language tag.

### "DSE Release asset 'repo.zip' not found"

**Cause:** The GitHub release for `data-md-dse` doesn't have a `repo.zip` asset attached.

**Fix:** Check the release on GitHub. The compendium downloader specifically looks for an asset named `repo.zip`.

### Schema validation errors displayed inline

**Cause:** The YAML in a code block doesn't conform to the expected schema.

**Fix:** Check the element's documentation in `docs/` for the expected YAML structure. The error message shows the validation path and issue.

### Plugin fails to load a component

**Cause:** YAML parsing error or model constructor error.

**Fix:** The error is displayed inline with the message prefix "The Draw Steel Elements plugin failed to load the [Component Name]". Check the YAML syntax and required fields.
