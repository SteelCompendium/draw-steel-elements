# F4 visual harness

Renders each DSE element through the real `ElementPipeline` in Chromium and screenshots it,
so agents (and humans) can see the plugin without opening Obsidian. Close-enough fidelity
by design: Obsidian default-theme variables are vendored in `vars.css`; final visual QA is
still real Obsidian. Spec: workspace `docs/superpowers/dse-overhaul/F4-visual-harness-spec.md`.

## Use

    npm run shots                                  # full sweep: every capture id ×
                                                   # steel-dark/steel-light + steel-print
                                                   # + steel-realprint + 2 galleries
    npm run shots -- --element=statblock --bg=dark # narrowed
    npm run shots -- --readonly                    # read-only affordance variants
    npm run shot-url -- https://steelcompendium.io/v2/ visual-harness/shots/v2-home.png
    npm run freeze                                 # after a FULL shots run: byte check of the print PNGs
    npm run obsidian-lifecycle -- --part=7/7       # one of seven parts of the real-Obsidian gate (below)

(node via the workspace devbox: `devbox run -- bash -c "cd <this repo> && npm run shots"`.)

Output: `visual-harness/shots/<element>--steel-<bg>.png`, `<element>--steel-print.png`,
`<element>--steel-realprint.png`, `gallery--steel-<bg>.png`. Deterministic names — diff
before/after by filename. Narrowing with `--bg=` excludes both print shots — they're only
part of full (unnarrowed) sweeps. A failed mount saves `…--ERROR.png` and exits 1: fix
before trusting any shot. An unrecognized `--element=`/`--bg=` value is a different failure
mode — no shots are attempted, the offending value is named on stderr, and it exits 2.

**SC-170 — the TWO print classes, and the assertions between them.** `--steel-print` is the
on-screen preview **twin** (`?print=1` stamps `data-dse-print="on"`; the medium stays
`screen`). `--steel-realprint` is real paper: no attribute, Playwright
`emulateMedia({ media: 'print' })` — what Obsidian's Ctrl-P / "Export to PDF" actually
renders. Nothing in the battery emulated the print medium before SC-170, so real print had
**zero** byte coverage, and it was carrying the full Steel plate into every PDF. Both
classes are the **frozen class**: `npm run freeze` checks every `*--steel-print.png` and
`*--steel-realprint.png` against `freeze/baseline.sha256` (see "Freeze" below). They are
**not** byte-identical to each other: SC-170 through SC-202 r6b asserted that, and r6c
replaced it, because the twin is screen-media rendering with the print attribute set while
paper is real print-media rendering over a different ambient DOM. After each unnarrowed
sweep `shoot.mjs` instead runs the **print-twin delta** (`assertPrintTwinDelta`): per capture
id the same DOM, no horizontal or size drift, vertical drift under 24 px, and a
computed-style diff in which only properties the pinned app.css's own `@media print` block
declares (and can reach plugin DOM) may differ. It exits 1 naming the offenders. That
assertion, not either class on its own, is the regression gate for a Steel rule reaching
paper.

It also asserts **coverage**: a capture that produced one print class and not the other
fails the run. Both halves exist because they catch different things — the delta catches
a Steel rule reaching paper, coverage catches a sweep loop that never shot the realprint
combo at all (which otherwise looks like a clean run with two fewer files). Both read the
list of captures **this run** wrote, not the directory, so a narrowed run can neither
re-assert nor be reassured by leftovers from an earlier sweep.

**Adding a sweep loop: go through `snap(page, combo, params, captureId)`.** The combo —
not the call site — decides the print medium, the `print=1` param, the `--readonly`
param/suffix and the output filename, so a new loop cannot forget any of them. The one
loop that predated this rule (SC-160's `scrollShots`) shot five `*--steel-realprint.png`
files under screen media before the assertion above caught it. Consequence worth knowing:
under `--readonly` the gallery captures are now `gallery--steel-<bg>--readonly.png` rather
than silently overwriting the plain gallery goldens with read-only renders.

**SC-144 — there is no theme axis.** Steel is the only theme, and `--theme=` is gone. The
`steel-` prefix stays in every filename (the frozen `*--steel-print.png` baseline is keyed
on it), and `entry.ts` still accepts a `theme=` query param — it just can't select a
different look.

One-time setup: `npx playwright install chromium`.

## Pieces

- `entry.ts` — mounts elements per URL params
  (`?element=&fixture=&theme=&bg=&print=1&readonly=1&gallery=1&width=<px>&prefs=k:v,k:v`) through the real
  pipeline + seams; element list comes from `main.ts`'s
  `registerFrameworkElementDefinitions` (can't drift). `width=` pins `#mount` to a fixed
  CSS width — the NARROW-shot axis (`NARROW_SHOTS`, published on the manifest and swept by
  `shoot.mjs` as `<id>--<combo>`): the fixed 900px page could never show what an element
  does at Obsidian sidebar-leaf width, where wide markdown tables and multi-column rows
  break (SC-121 Batch 4). `INTERACTION_SHOTS` (same manifest/sweep convention, own `<id>`)
  re-shoots an element/fixture after one real click on a production affordance — for a
  state (e.g. a radiogroup selection) no static fixture can express (SC-117 Batch 6).
  `PREF_SHOTS` (SC-123, third list, same convention) re-shoots an element/fixture with
  `prefs=` applied to the harness PreferenceStore BEFORE the mount — one entry per
  NON-DEFAULT value of a presentation preference. Every pref before SC-123 was a CSS
  reflow of DOM the default sweep already photographed; three of SC-123's ports change
  the DOM itself (the characteristics split, the boxed letter, the villain band), and a
  preference nobody shoots is a preference nobody reviews.
- The **harness compendium** (SC-362, `entry.ts`: `HARNESS_COMPENDIUM` / `FIXTURE_COMPENDIUM` /
  `attachHarnessCompendium`). By-SCC bodies (`scc.v1:…`) need `cx.compendium` and
  `cx.sccAnchors`, which the harness used to mount without. It now seeds REAL md-dse notes
  (`test/fixtures/md-dse/`, via the `.md` text loader) into the mock vault at their synced
  paths and runs the production `SccResolver` + `createCompendiumIndex` over them. Wiring is
  **per fixture** — mode `none` (default; every pre-existing fixture, whose frozen DOM must
  not move) | `fixtures` | `anchors-only` — declared in `FIXTURE_COMPENDIUM`, keyed
  `<element>/<fixture>`; today `rule/by-scc` and `condition/by-scc`. **The seeded file set is
  part of the frozen contract:** it decides whether an in-body link renders as a vault link or
  a web link, so adding a file can move the frozen by-SCC shots. `mountFromParams` fails a
  shot that renders a `.dse-ref-notice` (unresolved code, web card, "Compendium not
  installed"), which no error-card check caught. SC-469 reuses the seam for the ds-scc
  degrade cards (`fixtures` + an unseeded code → web card; `anchors-only` → not installed);
  those fixtures are not here, and need an `expectNotice` opt-out first.
- `shim/obsidian.ts` — browser `obsidian` module: jest-free mock core + real Lucide icons +
  `marked` markdown + toast Notice. Aliased in by `esbuild.mjs` for this bundle only.
- `vars.css` — vendored Obsidian default-theme variables (only what `styles-source.css` uses).
- `../src/elements/<id>/example.yaml` — D9 (Plan 15 Task 2): single-sourced fixture body,
  shared with `authoring.example` on each element's definition; code-fence bodies
  validity-gated by `test/dom/visual-harness/fixtures.test.ts`.
- `dist/`, `shots/` — generated, git-ignored.
- `settings-evidence.mjs`, `sc184-evidence.mjs` — ad-hoc, hand-run evidence cameras for one
  fix round each (SC-131, SC-184), reusing `obsidian-camera.mjs`'s spawn/attach/CDP
  boilerplate for a handful of scenarios the regular ground-truth sweep doesn't cover.
  Neither is wired into `package.json`, `npm run obsidian-shots`, or any gate — not dead
  code, just not part of the standing battery; see each file's own header for its scenario
  list and usage.

`test/dom/visual-harness/fixtures.test.ts` is jest's gate on this harness — it imports
`entry.ts` under jest, where `obsidian` maps to the TEST mock, not `shim/obsidian.ts`. Touching
the shim doesn't move that gate at all, so after editing `shim/obsidian.ts` re-run
`npm run shots` yourself — CI's `shots-freeze` job would catch one, but only after you push.

**Fixture-authoring convention (plan 25 / SC-102 H-1 lesson).** A hand-authored fixture can
pass every gate — tsc, jest, freeze, parity, a clean visual read — while the shipped content it
claims to represent is still broken. SC-102's `feature`/`statblock` fixtures used
`ability_type: Villain Action N` to exercise the villain classifier; every gate was green, but
the real compendium pipeline (steel-etl) never emits `ability_type` for a villain action at all
— it emits `cost: "Villain Action N"` + `usage: '-'`, so all 156 real villain actions in the
books were still rendering with no spine, no crest, nothing. The fixture was corpus-**shaped**
in the loose sense (a plausible villain ability) but not corpus-**exact** (the literal field
shape the pipeline produces). **When a feature is classified from a pipeline-emitted field**
(anything the classifier reads off parsed YAML — `cost`, `usage`, `ability_type`, etc., not a
DOM/CSS structural concern), its fixture needs to be corpus-shaped: copy the field shape
verbatim from a real `data-unified` source file (or as close as the harness's hand-authored
fixtures get — a literal transcription, not an invented approximation), not just "shaped like
a plausible example." A hand-authored approximation is fine for structural/CSS fixtures (kit,
statblock layout, etc.) where there's no derivation logic to fool — it is NOT fine for
anything a classifier branches on.

## Lifecycle gate: `npm run obsidian-lifecycle` (GitHub #323, SC-719)

`obsidian-lifecycle.mjs` drives a real, headless Obsidian over CDP through the 66 write-lifecycle scenarios jest cannot reproduce. It starts its own Xvfb display. A full run takes about 35 minutes, so the scenarios are split into seven parts (the table is `visual-harness/lifecycle-parts.mjs`). CI runs one part per job (`lifecycle-part`, summed up by the check `lifecycle`; see [`.repo-docs/ci-cd.md`](../.repo-docs/ci-cd.md)) and retries nothing. No lifecycle scenario is known to be flaky (`G-S11`, #347, is fixed; see [`.repo-docs/troubleshooting.md`](../.repo-docs/troubleshooting.md)). One case can fail `G-S61` with no product cause: a single write of the note that stalls for more than 1000 ms (its catch-up cap). Passing: `OBSIDIAN-LIFECYCLE done: n/n ok, 0 failed` and exit code 0 (66/66 for a full run). Arguments need their `=`: a bare `--part`, `--only` or `--obsidian`, an empty value or an unknown flag is a usage error (exit 2).

- **First scenario:** a run starts its first scenario only after the window's first animation frame (it waits up to 30 s for one after the plugin has loaded; a timeout is exit 2). On a cold machine the page is scriptable seconds before the window can paint, and Obsidian's Reading view draws in `requestAnimationFrame` (#331).
- **`--part=N/7`:** run part N (`N/T` must have T equal to the number of parts, 7). Measured here: parts 1 to 7 have 21 / 16 / 9 / 4 / 7 / 4 / 5 scenarios and take about 3 to 6.5 minutes each.
- **`--check-parts`:** print the table and check it against the scenario list without launching anything (CI runs it in the `test` job: `lifecycleParts.test.ts` in the jest step runs the same check, so a scenario in no part turns `test` red there and the later `--check-parts` step is skipped).
- **The part table is a drift guard.** Every run, in every mode, checks the table before it starts anything: a scenario in no part, a scenario in two parts, a part id that is no scenario, or an empty part is exit 2 naming the id. **When you add a scenario, add its id to exactly one part in `lifecycle-parts.mjs`**, or every run exits 2. The CI matrix lists part numbers only, never scenario ids.
- **FAIL screenshots (#324):** a failed scenario keeps its scratch dir and prints the files in its `FAIL:` line. `shots/<id>-FAIL.png` is taken the moment the first check fails, before any cleanup: the harness holds every later CDP command until the picture is done (5 s at most). `-FAIL-2.png` and up (five pictures at most) are further failing cells, and `<id>-FAIL-end.png` is the page after the scenario. Pictures are written only for a check whose text is in the final error, so a wait that is swallowed on purpose leaves no file. The harness keeps the first 40 in memory per scenario; after that no more are taken. For an error that is not a check (a `TypeError`, a rejected `t.cdp.call`), the picture is taken when a list receives it, which can be after that cell's own cleanup. A `FAIL:` line that says `no shot of the failing state` means the error did not come from a check and reached no list, or the picture itself failed. Only the main window is in the picture, not a popout.
- **Writing a scenario:** fail through `t.expect` or `t.waitFor`, and `throw t.fail(message)` instead of `throw new Error(message)`. Collect failures in `t.problems()` (each push is one failing cell) or `t.cellProblems()` (the whole list is one cell), not in `[]`. A list that the scenario reads back and may retry stays `[]`. Otherwise the picture is taken too late or not at all. A helper that records a trial and then cleans up takes the code that judges the record as a callback and runs it before the cleanup, with `judgeNow` (a throw of that code still reaches the call site after the cleanup). A check that looks at the cleanup itself (a modal left open) stays after it. Clean up through `t.reset` or `t.ev`, never with `fs`: a file written from Node does not wait for the picture.
- **A scenario that pins a block to the sidebar:** after the pin, call `t.sidebarPanel(label)` once the anchor is on disk and before you read the sidebar. The plugin writes the anchor first and opens the sidebar after it (#347).
- **`--only=<id,id,...>`:** named scenarios (not together with `--part`).
- **Default Obsidian:** the version pinned in `visual-harness/obsidian-lifecycle.pin.mjs` (app 1.15.1 + installer 1.15.1, Electron 43 / Chrome 150: the newest public release; 1.16.x is Insiders-only and cannot be downloaded without a paid login, so it cannot be the same for everyone). The harness fetches it through obsidian-launcher (about 365 MB, no token) into `$OBSIDIAN_CACHE`, default `${XDG_CACHE_HOME:-~/.cache}/dse-e2e-obsidian` (the cache `npm run e2e` uses; e2e keeps its own pin, 1.14.4), and launches that binary and asar with `--no-sandbox` and a private `HOME`: nothing is read from `/usr/bin/obsidian` or `~/.config/obsidian`, and nothing is written there. Offline with the pin not cached, it exits 2 and prints the command that fetches it. The run fails before any scenario if the running version differs from the pin. The harness is Linux-only (Xvfb); on another system the default mode exits 2.
- **`--obsidian=installed`:** the machine's own Obsidian: `/usr/bin/obsidian` (or `DSE_LIFECYCLE_BIN`) and the NEWEST `~/.config/obsidian/obsidian-<x.y.z>.asar`, chosen by a real semver compare (so `1.16.1` beats `1.9.0`). Setting `DSE_LIFECYCLE_BIN` or `DSE_LIFECYCLE_ASAR` without the flag selects this mode too (`--obsidian=pinned` with either set is exit 2). The run prints which mode it chose and why. CI never runs this mode.
- **`DSE_LIFECYCLE_ASAR=<x.y.z>`** (installed mode): launch exactly that version, for example `DSE_LIFECYCLE_ASAR=1.15.1 node visual-harness/obsidian-lifecycle.mjs --only=G-S108,G-S112,G-S115`.
  If `~/.config/obsidian/obsidian-<x.y.z>.asar` is not installed the run fails at start-up, before Obsidian is launched, with a message that lists the versions that are installed. The value must be a plain `x.y.z`. If the version Obsidian reports at start-up differs from the pin (a file named for one version that holds another), the run fails before any scenario, naming both.
- **Other environment variables:** `OBSIDIAN_CACHE` (where the pin is cached), `XVFB_BIN` (an Xvfb binary), `DSE_LIFECYCLE_PORT` (a fixed CDP port; unset, the OS picks a free one), `DSE_LIFECYCLE_BUNDLE` (a directory holding `main.js`, `styles.css`, `manifest.json`; default: this repo), `DSE_LIFECYCLE_SHOT_LOG=1` (print every screenshot taken for a failed check, also the swallowed ones, with its time).
- The run prints the asar it chose (`OBSIDIAN-LIFECYCLE asar: obsidian-1.15.1.asar (pinned by visual-harness/obsidian-lifecycle.pin.mjs: app 1.15.1 + installer 1.15.1; cache hit in <dir>)`) and, once Obsidian is up, the version that is running (`OBSIDIAN-LIFECYCLE start: obsidian 1.15.1 [pinned app 1.15.1 + installer 1.15.1, cache hit], ...`).
- Scenarios whose expectation depends on the Obsidian version read it as `t.obsidianVersion`. G-S112 (a hover preview of a heading of a CRLF note) is one: Obsidian 1.15.1 starts such a preview's part with a stray LF and 1.16.1 does not (measured on those two; the 1.16.0 boundary the check uses is assumed, not measured), so its
  first check is exact for the running version. The default pin (1.15.1) runs the 1.15 slice; the 1.16 slice runs only with `--obsidian=installed` on a machine that has 1.16 (an Insiders build). Nothing in CI covers it.
- **History.** Before #323 this gate used the Obsidian installed on the maintainer's machine, an installer 1.1.16 (Electron 21, Chrome 106), so every number measured before then is from Chrome 106. The pinned Obsidian runs Chrome 150. Two assertions changed for it: G-S52 (d) compares the fractional growth of the embed with the whole-pixel `scrollTop` within 1 px (Chrome 106 landed on 109 px of an actual 109.55, Chrome 150 on 110), and `t.ev` keeps its promise in a per-call CDP object group (a promise it held in the default group was collected on Electron 43).

## Fonts (#323)

Chromium on Linux draws text through its bundled fontconfig, and that reads the **host's**
configuration: which system fonts exist (`system-ui`, Obsidian's print stack ending in
`'Arial'`, the mono digits) and the rendering parameters (subpixel `rgba` moves every
screen-media glyph). Left alone, the same tree rendered different bytes on a maintainer's
machine and on GitHub's runner (only 134 of 280 frozen hashes matched), so the freeze check
could only run where the baseline was made. `shoot.mjs` therefore launches Chromium on **its
own** fontconfig, and hands it to the browser as the whole `FONTCONFIG_*` environment (a
`FONTCONFIG_FILE` exported in your shell is ignored):

- **The vendored set** — 12 files, 5.5 MB, in `fonts/` (DejaVu Sans / Sans Mono / Serif,
  Liberation Sans / Serif; `fonts/README.md` lists each file's version, source, sha256 and
  licence) plus `fonts/fonts.conf.in`, rendered to `dist/fonts.conf` at every start. A
  missing, altered or unlisted file fails the run (any file in `fonts/` other than the README,
  `SHA256SUMS`, the template and `LICENSE-*.txt` counts as a font, whatever its extension, and so
  does a stray file in `dist/emoji-font/`).
- **The emoji font, fetched not vendored** — Noto Color Emoji is 10.6 MB, so
  `emoji-font.pin.mjs` pins one upstream release file (URL + sha256) and `emoji-font.mjs`
  fetches it into the gitignored `dist/emoji-font/` on first use (verified cache hit, else
  download + verify + atomic store; wrong bytes are never used). `npm run emoji-font` primes
  it while online. Without it the 10 `featureblock*--steel-dark/light.png` shots draw the
  ⭐ / ❇ icons as boxes: that is a warning in a default run (exit 0, the start line says
  `emoji UNAVAILABLE`) and a **failure** under `DSE_SHOTS_STRICT=1`.
- **The locale is fixed too** — `text-transform: uppercase` follows the browser's locale, and
  under `tr_TR` / `az_AZ` it draws `PREREQUİSİTE`, which moves PNG bytes like a font would. The
  browser is launched with `LANG=LC_ALL=C.UTF-8`, an empty `LANGUAGE` and `--lang=en-US`, whatever
  your shell has.
- **Proof it is in force** — Chromium falls back to the host config without a word when it
  cannot load ours, so right after launch the harness asks the browser what each family
  really draws with (and that emoji resolve to the emoji font, and that text is grayscale);
  a mismatch exits 1. One of the families is a **sentinel**, `dse-hermetic-sentinel`, that only
  `fonts/fonts.conf.in` defines (strongly bound to DejaVu Serif): the six real families can give
  the same answers on a host config as on ours (GitHub's runner does), so only the sentinel proves
  the harness file was actually loaded. The first line says which set is active, e.g. `shots fonts: harness
  fontconfig (12 vendored files sha256-verified + emoji pinned-cache, rgba none)`.
- **Linux only.** On macOS/Windows Chromium has no fontconfig: the line says `NOT PORTABLE`
  and the bytes cannot match the Linux baseline there; use the CI result. (`parity`,
  `docs-shots`, `shot-url` and the Obsidian camera still read the host's fonts.)
- **The byte check** is `npm run freeze`, described next.

## Freeze: `npm run freeze` (#323)

**What is frozen.** Every `*--steel-print.png` (the on-screen print twin) and `*--steel-realprint.png`
(real `@media print`) that a full `npm run shots` writes: 320 files today. `freeze/baseline.sha256`
(in this repo, next to `freeze/check.mjs`) lists one `<sha256>  <name>` line per file. It is versioned
with the fixtures, so a branch that moves the bytes carries the baseline change in the same diff.

**Running it.** After a full `npm run shots`, run `npm run freeze`. Passing: `freeze OK (N/N frozen print PNGs byte-identical ...)`, exit code 0.
A full `npm run shots` (no arguments) deletes the `*--steel-print.png` and `*--steel-realprint.png` files the last run left in
`shots/` just before its first capture (#330), so a capture that no longer exists shows up as `missing` instead of passing on
its old PNG. A run with any argument (`--element=`, `--bg=`, ...) leaves them in place; the other files in `shots/` are never deleted.
A full run stopped partway leaves the set incomplete, and `npm run freeze` then lists the rest as `missing`: run it again in full.

| Case | Result |
|---|---|
| a listed file has different bytes | exit 1, the names are listed |
| a listed file was not produced | exit 1 in a full run; `--allow-missing` makes it "not produced, not fatal" (and says so) for a narrowed `--element=` run |
| `--allow-missing`, and not one baseline file was produced | exit 2, `nothing was checked` (never `freeze OK`) |
| a produced frozen-class file has no line | exit 0, counted and named; under GitHub Actions also a `::warning::` (a new fixture) |
| no shots directory, or an unreadable, malformed, empty or duplicated baseline | exit 2 |

`--print-lines` prints paste-ready `<sha256>  <name>` lines for the mismatched and the unbaselined
files (the summary goes to stderr) and never writes anything. `--collect=<dir>` copies the
mismatched PNGs and those lines into `<dir>` (CI uploads it). The header of `freeze/check.mjs` has the full semantics.

**Never edit an existing baseline line to make a mismatch go away.** A changed line is a
rebaseline: it needs the maintainer's explicit approval, and the commit that changes it cites
that approval. Adding a line for a new fixture is a widening and needs none (the unbaselined list
names the files). A contributor's PR that moves print bytes says so and why; the maintainer decides.

**A Playwright / Chromium bump is a rebaseline event.** The frozen bytes are a function of the
browser build as well as the fonts, so bumping `playwright` (a `npm update`, a Dependabot PR, an edit
of the `^` range in `package.json`) can move frozen PNGs with no change to the plugin: `shots-freeze`
goes red with `FREEZE VIOLATED` on files nobody touched. Treat that like any other change to an
existing baseline line: the maintainer's explicit approval, and the commit cites it. Which Chromium
you and CI get is decided by `npm ci` (the committed `package-lock.json`, currently Playwright
1.61.1 / chromium-1228), **not** by the `^1.61.1` range in `package.json`, so a plain
`npm ci` never moves it; only a lockfile change does.

**Why the bytes are the same on every Linux machine:** see "Fonts" above. On macOS and Windows they are not, so the freeze check
means nothing there; use the CI result (`shots-freeze`).

## Strict mode: `DSE_SHOTS_STRICT=1` (#323)

`DSE_SHOTS_STRICT=1 npm run shots` turns the soft-degrading paths into failures. CI runs it; it is off by default.
It fails (exit 1, with a `shots strict: FAIL (...)` line) on:

- an app.css source whose bytes are not the pinned ones (accepted: `pinned-fetch`, `pinned-cache`, and `installed-pinned`, the
  installed Obsidian when it IS the pinned version and its sheet hash-verifies; rejected: `installed-fallback`, nothing resolved);
- the pinned emoji font being unavailable (the message names `npm run emoji-font`);
- any sweep that printed `SKIPPED`;
- running anywhere but Linux (the PNG bytes cannot be the frozen ones there);
- the host-copy pin printing `PARTIAL`: no readable app asar of the pinned Obsidian (see "Button host-copy pin"), so the
  button host model was never compared with Obsidian. The run stops there and the message names what to provide.

What CI provides so that none of these trips: network access for the two pinned downloads (cached with `actions/cache`, and sha256-verified whatever the cache holds), and the
app asar the lifecycle gate is pinned to, fetched with obsidian-launcher into `~/.config/obsidian/`. A full strict run ends with one
line, `shots strict: OK (0 skipped gates; app.css pinned-cache; emoji font pinned-cache; host-copy pin OK)`.
The last field says what happened to the host-copy pin: `host-copy pin OK`, or `not run (narrowed run: --element=<id>)`
(the pin only runs in a sweep without `--element`), or `not run (no OK line was printed by an unnarrowed run)`.
A local run without that asar still passes with `PARTIAL` unless strict is on.

## Button host-copy pin (SC-205, #349)

`shoot.mjs` keeps a hand-made copy of the button rules and tokens in Obsidian's `app.css`. Every run without `--element`
compares it with the **pinned** Obsidian, the app version in `obsidian-lifecycle.pin.mjs` (the one CI has), not the newest
one installed. It reads `~/.config/obsidian/obsidian-<pin>.asar`, else the `e2e`/`obsidian-lifecycle` cache
(`$OBSIDIAN_CACHE`, default `~/.cache/dse-e2e-obsidian`, under `obsidian-app/`), and downloads nothing.

- A difference fails the run: `HOST COPY DRIFTED`.
- Neither file readable: `host-copy pin PARTIAL`, with the command that fetches it.
- A **newer** installed Obsidian that differs from the copy is only reported (`OBSIDIAN HOST COPY NOTICE`).

## v1 limits (spec §"Out of scope")

Static states only in THIS (browser) camera — no hover/focus scripting, default Obsidian
theme only (the Linux pixel gate is `npm run freeze`, above). **Modals, the settings tab, sidebar leaves and canvas
are covered by the Obsidian camera instead** (SC-121 Batch 4, catalog D-5..D-8): this page
vendors only the Obsidian variables `styles-source.css` reads, not Obsidian's own
`.modal-container`/`.modal`/`.setting-item`/canvas chrome, so a browser shot of those
surfaces would pin a box that does not exist in the product. See "Obsidian camera" below.

One narrow exception (SC-117 Batch 6, catalog consumer #16): `INTERACTION_SHOTS` on the
manifest re-shoots an existing element/fixture with a single REAL click performed by
`shoot.mjs` on a production affordance, between mount-done and the screenshot — for states
(e.g. a radiogroup selection) that exist entirely within this page's own DOM but have no
static-fixture expression. Not general scripting: one click, declared per entry, same
"own id, never overwrites the resting golden" discipline as `NARROW_SHOTS`.

Steel shots show the **fallback-hex palette**: `styles-source.css` chains its
Steel vars as `var(--sc-*, #hex)`, and `vars.css` deliberately doesn't vendor `--sc-*` (that
palette lives in the v2 site's snippet), so every Steel shot renders the inline hex fallbacks
— the no-palette-snippet default-install look. The harness can't show Steel-with-`--sc-*`, so
validate Steel design work against these fallback values.

## Obsidian app.css pin (SC-202 r6a)

`visual-harness/shoot.mjs` resolves the real Obsidian `app.css` the six host-leak/link-token
sweeps inject **itself**, at startup, before launching a browser (`fetch-obsidian-app-css.mjs`'s
`ensurePinnedObsidianAppCss()`, imported and awaited directly — not an npm lifecycle hook,
fix round MED-4: every invocation of this file, `npm run shots` or `node
visual-harness/shoot.mjs` directly or under `--ignore-scripts`, gets the same sheet or the
same loud failure). It fetches the pinned release asset, verifies it against the committed
`visual-harness/obsidian-app-css.pin.mjs` (version + sha256 — never the CSS itself, per the
2026-09-02 phase-2 ruling), and writes `visual-harness/dist/obsidian-app.css` (gitignored)
plus `dist/obsidian-app.css.meta.json` recording which sheet actually ended up there — and
`shoot.mjs`'s own sweeps re-hash those bytes against that meta (and, for anything claiming
pinned equivalence, against the pin itself) before ever injecting them, so a stale or
tampered `dist/obsidian-app.css` fails loudly rather than gating "OK" over the wrong sheet.
Run `npm run host-css` by hand to pre-warm the cache (e.g. before going offline) — it's the
identical resolve step, just without the browser sweep after it.

**Idempotent and cache-first, with one self-heal.** A cached `visual-harness/dist/obsidian-
<ver>.asar.gz` (gitignored) is reused with no network — but the WHOLE chain (`.asar.gz` ->
gunzip -> `app.css`) is re-verified against the pin every run, cached or fresh. A cached
copy that FAILS verification (a truncated download, corruption) is not an immediate failure:
the cache is deleted and ONE fresh fetch is attempted before giving up. A FRESH fetch
(cached-then-retried, or fetched directly) that fails verification IS a loud failure
(`process.exit(1)`, with a remedy line). Delete the cached `.asar.gz` yourself at any time to
force a clean re-fetch.

**A 404/403/5xx is a WRONG PIN, not "offline" — and is a loud failure, never a fallback.**
Only a genuine connection-level failure (DNS, connection refused/reset, timeout — `fetchImpl`
itself throwing) is treated as offline. A completed HTTP error response means the pin names
a version with no public release asset (SC-202 r6a hit exactly this with its first pin
candidate, 1.14.0) and exits 1 rather than silently gating "whatever happens to be
installed" while still claiming to test the pin.

**Offline fallback, decoupled from SC-205's own version floor.** If the fetch is genuinely
unreachable and no cache exists, the recipe looks for ANY real, parseable-version installed
Obsidian (see `fetch-obsidian-app-css.mjs`'s `isEligibleInstalledAsar`). If that installed
version happens to equal the pin, its `app.css` is verified against the pin and used as a
REAL gate (`source: "installed-pinned"` — an offline dev running exactly the pinned Obsidian
does not lose the gate). Otherwise it falls back to whatever IS installed with a clear
WARNING naming the sheet actually in use (`source: "installed-fallback"`) — that run's
host-leak results are informative, not a verified gate against the pin. If neither a fetch
nor any eligible installed Obsidian exists, nothing is written (a stale sheet from an earlier
run is deleted, not left behind) and the sweeps print `SKIPPED (no resolved Obsidian app.css
sheet)` — never a failure for lacking one.

**Warn-on-drift.** Every `npm run shots` (or direct `node visual-harness/shoot.mjs`) also
hashes the INSTALLED Obsidian's `app.css` (if any eligible one, same rule as the fallback
above) and prints ONE `OBSIDIAN APP.CSS PIN DRIFT` line if it differs from the pin — this is
expected on any machine whose Obsidian has self-updated past the pinned version, and the
gate keeps running against the pin regardless.

**Bumping the pin** (decisions.md: "a deliberate act with its own sanctioned rebaseline" once
the real sheet is actually turned on in the harness — SC-202 round 6b onward):

1. Confirm the target version has a real public release asset — enumerate
   `https://api.github.com/repos/obsidianmd/obsidian-releases/releases` and check for the
   exact `v<ver>` tag with a desktop `obsidian-<ver>.asar.gz` asset (not every version that
   self-updates onto a dev's machine gets one — Obsidian's Insider/beta channel can run
   ahead of what's published there; SC-202 r6a hit exactly this with 1.14.0).
2. Fetch that asset, gunzip it, and extract `app.css` with `readAsarFile` from
   `obsidian-host-pin.mjs` (reuse, don't fork) — or simply delete the cached `.asar.gz` and
   run `npm run host-css` against a pin file edited to the candidate version/URL first, then
   read the resulting mismatch error: with the `.asar.gz` check first, the FIRST failure
   names the gz hash, not the app.css hash — a second pass (after fixing `asarGzSha256`, or
   dropping it temporarily) is needed to learn the real `app.css` hash.
3. Update `visual-harness/obsidian-app-css.pin.mjs`'s `OBSIDIAN_APP_CSS_PIN` (version, both
   hashes, source URL) and its header comment (append to the pin-history block, don't
   overwrite it).
4. Run the full battery. If the real sheet is already turned on in the harness at that point,
   expect frozen/shot bytes to move and follow the freeze-delta sanction flow (dse-verify
   skill → "Freeze semantics"; the rebaseline is a maintainer-approved commit to
   `freeze/baseline.sha256`); while the sheet is off (r6a/r6b's own scope), a pin bump
   should move zero shot/frozen bytes.
5. **SC-127 (added r7): regenerate the print preview's "light island."** The `.theme-dark
   [data-dse-element][data-dse-print="on"]…` host block in `styles-source.css` (between its
   own `/* SC-127 LIGHT ISLAND — GENERATED … BEGIN/END */` markers) is a MACHINE-GENERATED
   copy of every `--*` token this pin's sheet resolves differently under `.theme-dark` vs
   `.theme-light` — bumping the pin without regenerating leaves it stale, and
   `visual-harness/shoot.mjs`'s own `assertSc127LightIslandPinned` in-run guard (`npm run
   shots`) will fail loudly (`SC-127 LIGHT ISLAND DRIFTED`) if you forget. Run `npm run
   gen-light-island` (`visual-harness/obsidian-light-island.mjs` — its own header has the
   full design rationale) right after step 3 above and commit the regenerated block in the
   SAME commit as the pin bump. This necessarily moves twin bytes (every capture with a
   print-on root) — expected, not a leak; sanction and rebaseline it like any other
   Steel-visible change.

## Obsidian camera (ground truth)

    npm run obsidian-shots                                    # every element × steel × dark/light
    npm run obsidian-shots -- --element=statblock --bg=dark   # narrowed

Spawns a REAL, second Obsidian instance (scratch `--user-data-dir` + CDP port 9223 by
default — your own Obsidian is untouched; a window appears on the desktop during the run; a
short warm-up launch runs first if the scratch dir has no self-updated app asar yet, since
the system-installed Obsidian is Electron-106-era and auto-updates on first launch) against
the git-managed `demo-vault/`. One spawn/attach for the whole sweep: it opens a generated
note per element (`demo-vault/Harness/` — git-ignored, regenerated every run by
`notes-gen.mjs` from the per-element `example.yaml` bodies + `aliases.json`) and screenshots the rendered element
over CDP, once per plugin-theme (`steel` — single-valued since SC-144) × chrome-bg
(`dark`/`light`) combo. Before quitting it restores plugin theme=`steel` / chrome=`dark` so
the vault's persisted state matches the committed baseline.

Beyond the element×theme×bg sweep it takes a set of **special captures** — surfaces the
sweep structurally cannot reach, each steel/dark only (existence/behaviour proofs, not
visual combo sweeps), each selectable as its own `--element=` value:

| `--element=` | What it proves |
|---|---|
| `by-scc-kit` | a by-SCC `ds-scc` block (a kit code) recursing into a real nested `ds-feature` card |
| `sidebar-initiative` | the dedicated "Send initiative tracker to sidebar" command |
| `sidebar-hero` / `sidebar-statblock` / `sidebar-scc` / `sidebar-negotiation` | the GENERIC "Send block to sidebar" command — and narrow-width behaviour in a real 300px leaf |
| `modal-stamina` / `modal-stamina-recovery` / `modal-conditions` / `modal-form` | the four interactive modals, opened by clicking their REAL affordances |
| `modal-montage-edit` / `modal-montage-limits` | the montage Log an action… sheet opened from a recorded cell (edit mode), and the ⋯ "Set limits…" modal (SC-334). Every modal capture also FAILS if its `.dse-modal__body` scrolls sideways, naming the overflowing elements — the class of bug that clipped the sheet's right edge |
| `settings` | the plugin settings tab, over a 2nd CDP connection to Obsidian 1.13's Settings POPOUT window |
| `canvas` | the canvas read-only quarantine (`data-dse-readonly` asserted, not just eyeballed) |

`npm run obsidian-shots` runs `notes-gen.mjs` and a `build-no-check` build before the camera
itself — no separate setup step. Output: `shots/<element>--obsidian-<theme>-<bg>.png`, named
to diff directly against the browser harness's `<element>--<theme>-<bg>.png`. Browser shots
iterate fast; Obsidian shots are the ground truth. Same failure contract as `shots`: a
per-combo failure saves `<element>--obsidian-<theme>-<bg>--ERROR.png`, the sweep continues,
and the run exits 1 listing every failure; a bad `--element=`/`--theme=`/`--bg=` value exits
2 before anything spawns. Needs a display (`:1` by default) and the system Obsidian
installed — local tool, not CI.

### Known deltas vs. browser shots

Verified by comparing F4 and F5 shots of the same element side by side:

- **Card body font**: real Obsidian renders it in a serif font; the browser harness's
  vendored `--font-text` (`vars.css`) is a sans stack, so browser shots read sans where
  ground truth is serif.
- **Chip/metric styling**: minor spacing/sizing differences from Obsidian's own base CSS —
  the harness only vendors the subset `styles-source.css` reads, not Obsidian's full
  default theme.
- **Steel fallback palette**: both cameras show Steel's fallback-hex values (no `--sc-*`
  variable is defined in either the harness's `vars.css` or `demo-vault/`) — not a fidelity
  delta, just confirmation the two cameras agree here.

## `npm run docs-shots` — the published screenshots (SC-142)

The images in `README.md` and `docs/**` are not hand-taken screenshots any more. One command
regenerates all of them from the real plugin:

    npm run docs-shots                          # everything (~4 min)
    npm run docs-shots -- --only=statblock.png  # one image
    npm run docs-shots -- --browser-only        # skip the Obsidian half (no display used)
    npm run docs-shots -- --only=counter.gif --check-stable   # an animated GIF: capture twice, compare

**Run it before every release** (it is a step in the README's Release checklist). Docs images
went stale silently for two years because nothing could regenerate them; now the fix is a
command, and a review of the diff.

### How it is wired

- `docs-manifest.mjs` — **the single source of truth**: one entry per file in `docs/Media`.
  Add an entry, reference `docs/Media/<out>` from the doc, re-run. Nothing else knows about
  docs images. Entries also declare what is deliberately NOT regenerable (`DOCS_MANUAL` —
  just the favicon, a brand asset: since SC-411 the animated GIFs are manifest entries too),
  which the run prints at the end along with any Media file the manifest doesn't declare.
- `docs-shots.mjs` — the runner. Element cards go through this harness's own page (fast, no
  display); everything else goes to `obsidian-camera.mjs --docs`.
- **The 7.0.0 `experimental` switch (SC-407):** the Obsidian half (`--docs`) runs with it OFF,
  so deferred elements would show their placeholder card. The browser half renders through
  `entry.ts`, which turns it ON — so `docs-deferred-guard.cjs` makes the runner refuse (before
  capturing anything) a browser entry whose `element` / `gallery` id is a `deferred`
  definition. The deferred set is read from `src/elements/*/definition.ts`, not hard-coded.
- `obsidian-camera.mjs --docs` — the same camera, same CDP plumbing, writing to `docs/Media`
  instead of `shots/`. Kinds: `note`, `settings` (with an optional page to navigate into),
  `modal` (real affordance clicks, with `pre:` clicks for controls that only exist after
  another one is used), `sidebar` (via the real command), `canvas`.
  A `note` entry's `mode` is `preview` (Reading view, the default), `live` (Live Preview: the editor
  with `source: false`, cursor on the first line, so a block below it is drawn) or `source` (Source
  mode); `frame: 'leaf'` clips the whole editor pane instead of the element.
- A browser entry can also be a `stack` (`['statblock:default', 'skills:default']`, several elements
  in one image) with `collapse: true` (click each element's real collapse control first). The deferred
  guard checks every id in a stack.

Two properties are deliberate:

- **It writes nowhere near `shots/`.** The `shots` / freeze / parity gates cannot move when
  a docs image does, and vice versa. That includes failures: a failed docs entry's error
  window shot (and the "plugin not loadable" shot) goes to `visual-harness/dist/docs-errors/`
  (`docs-<out>--ERROR.png`, git-ignored), never `shots/`.
- **A docs image can show content no fixture has.** A manifest entry may carry its own note
  `body` or `canvas` JSON, written into the git-ignored `demo-vault/Harness/` under a
  `docs-` prefix. Adding a *fixture* for a docs image would move the `shots` count and the
  frozen baseline, which is a gate change for a picture — this avoids that entirely.

### The display: Xvfb, not yours

Real Obsidian needs an X display. The runner starts its **own Xvfb** (a framebuffer X server
that renders into memory, from this repo's devbox `xvfb` package), points the camera at it,
and kills it afterwards. Consequences worth knowing:

- Nothing appears on screen and no window steals focus.
- **Your own Obsidian can stay open.** The camera spawns its own instance against its own
  scratch `--user-data-dir` on its own display; `:1` is never touched. (This is the one real
  operational difference from `npm run obsidian-shots`, which still uses `:1` by default.)
- It picks a free display number (`:99` upward) and only uses it once its own Xvfb reports it is listening
  (`-displayfd`, `scripts/xvfb-owned.mjs`), so parallel runs don't collide, even when started at the same instant.
  Holds once every worktree is on SC-546 or later. Until then, an un-rebased lifecycle or docs-shots run started in the
  same instant can still land on a new run's display, so rebase before running either concurrently.
- If Xvfb is missing, the runner tries `devbox install` and, failing that, prints the exact
  fallback: quit Obsidian, then `DSE_DOCS_DISPLAY=:1 DSE_DOCS_NO_XVFB=1 npm run docs-shots`.

### Framing rules

Docs images are a publishing surface, so the framing differs from review evidence: Obsidian's
dark chrome (the docs site is mkdocs-material `slate`), a 12px pad around the subject, and 2x
(retina) capture — dropping to 1x automatically for anything that would otherwise ship a
PNG over ~900 kB (a full statblock is 3 600 CSS px tall; at 2x it is a 2.5 MB download).

### Animated GIFs (SC-411)

Every interactive element's docs page shows a GIF, and none of them is a screen recording: a
GIF is a **scripted interaction** declared in the manifest, replayed against the real plugin and
encoded from the captured frames. A hand-recorded GIF goes stale on the next landing, exactly
what the manifest was built to end for stills; this extends the same rule to motion.

```js
{
  out: 'initiative-tracker.gif', kind: 'gif',
  source: 'browser',                 // or 'obsidian'
  element: 'initiative',             // REQUIRED, both sources (the deferred guard keys on it)
  fixture: 'default',                // browser (+ width?, prefs?)   |  obsidian: body: … or note: …
  seed: 7,                           // optional: seeds Math.random (dice)
  dpr: 2,                            // 2 unless over the byte budget, then 1
  cursor: true,                      // synthetic pointer overlay; false turns it off
  viewport: { width, height },       // window / page size (must hold the card, and for Obsidian
                                     // the centred modal too)
  steps: [ { click: '.dse-init__title-text', hold: 500 }, … ],
}
```

**Steps** are `action → settle → capture one frame` (unless `capture: false`):

| step | meaning |
|---|---|
| `{ hold }` | capture the current state (the resting first frame, the last frame) |
| `{ click: sel }` | move the synthetic cursor to `sel`, then a **real** pointer click (Playwright `locator.click()`; Obsidian CDP `Input.dispatchMouseEvent` move/press/release) — not `el.click()`, which fires no pointer, hover or focus events |
| `{ hover: sel }` | move both cursors only (hover-revealed UI); the real pointer is *not* parked for this frame |
| `{ type: text, into?: sel, select?: true, every?: n }` | focus `into` (or use the focused element), select-all first when `select`, send real key events; `every: n` captures one frame per `n` characters (a typing animation). The synthetic cursor then steps off the field (its tip goes to the field's bottom-right corner), so it never covers the typed value |
| `{ press: key }` | a real key event: `Enter`, `Escape`, `Tab`, `Backspace`, the arrows, `Control+A`; same cursor rule when a text field is focused |
| `{ waitFor: sel }` | wait until `sel` exists (e.g. a modal's body after a click) |
| `write: true` | modifier on `click` / `type` / `press`: **wait for the block write** before capturing, then for quiet (no further write for 450 ms, just over the 400 ms persist debounce, so a straggler cannot satisfy the next step's wait). No write within 5 s fails the entry — the script is wrong or the product is |
| `hold: ms` | how long the frame stays on screen (default 500); consecutive identical frames are merged and their holds added |
| `capture: false`, `what: '…'` | act without capturing; a label for logs and `frames.json` |

`write: true` means different things in the two cameras, because the two hosts differ. Browser:
the harness host's `replaceSource` bumps `window.__dseHarnessWrites` (a no-op write otherwise),
and the step waits for the counter. Obsidian: the step polls `app.vault.adapter.read(note)`
until the note's text changes, then waits ~500 ms for the section re-render and view adoption.

**Selectors** resolve **inside the element root** (`#mount` in the browser, the active leaf's
`[data-dse-element]` in Obsidian), so they can never hit a second copy, and must match
**exactly one node** (an ambiguous selector fails loudly instead of clicking the first of
four), and are waited for at most 5 s in both drivers (a stale selector fails in 5 s, not Playwright's 30). The prefix `modal:` resolves inside `.dse-modal`, which Obsidian appends to `<body>`.
Use DSE classes and `aria-label`s (what the tests and the lifecycle gate already treat as
contract); avoid positional `:nth-child` for content — `:has()` on a stable child
(`.dse-init__entry:has(button[aria-label="Toggle turn taken: Frodo Baggins"]) …`) names a row
by what it holds.

**Validation is at load.** `docs-gif.mjs` rejects an unknown step or entry key — and an entry
key the entry's own camera does not read (browser reads `fixture` / `width` / `bg`, Obsidian
`note` / `body`; both read `prefs`, `seed`, `dpr`, `cursor`, `viewport`), so nothing is accepted
and silently ignored — `write` on a step that cannot write (`hover`, `waitFor`, a capture-only
step), a malformed selector prefix, a missing `element`, and a script that captures nothing —
before anything launches. Selector *syntax* is not parsed at load (that needs a CSS parser); a
bad selector fails at its step, in 5 s. The deferred
guard (`docs-deferred-guard.cjs`) refuses a gif entry for a deferred element from either
source.

**Two drivers, one interpreter.** `runGifSteps(driver, entry)` knows nothing about the camera;
`createPageDriver` (Playwright, the browser half) and `createCdpDriver` (raw CDP,
`obsidian-camera.mjs --docs`) implement the same small interface. Obsidian captures start from
a **fresh scratch note** (`Harness/docs-<out>-<n>.md`, deleted afterwards): the trackers write
into the note they live in, and a second capture must begin from the same text *and* the same
session state. A `note:` entry copies the generated Harness note's text instead of mutating it.

**Frames and size.** Each frame is a full fixed-size screenshot; the GIF is cut from the union
of every frame's element rect (plus any open modal, plus the element chrome) + 12 px, so one
fixed crop shows the whole animation. `gif-encode.mjs` (`gifenc` + `pngjs`, exact-pinned
devDependencies, pure JS, no ffmpeg) uses one global 255-colour palette learned from *sampled*
pixels, transparent-diff frames (`dispose=1`) and merges identical frames. The budget is
1,000,000 B per GIF: 2x, falling back to 1x when over (the PNG rule); a GIF still over at 1x
is printed `OVER BUDGET`. Review frames land in `visual-harness/dist/docs-gif-frames/<out>/NN.png`
with a `frames.json` (holds, rects, sha256s) — git-ignored, never `docs/Media`.

#### `--check-stable`: a GIF must be a regeneration target

    npm run docs-shots -- --only=<x>.gif --check-stable

Captures the entry **twice** (a fresh Chromium, or a fresh scratch note in the same Obsidian),
asserts the same frame count and byte-identical frames (compared inside the GIF's crop, so the
Obsidian window title — the scratch note's name — cannot fail it), and checks the encoder
produced the same GIF. On a mismatch it prints the frame indices, the differing pixel count and
the max channel delta, keeps the second run's frames next to the first's (`<out>.run2/`, removed by the next run of that entry), and
exits 1. Nothing is written to `docs/Media`. A GIF that fails it is not a regeneration target.

#### The determinism knobs, and why each exists

All are runner-side; none touches product code. Rates are measured (SC-411 r1 spike, r2):

| hazard | what neutralises it | measured without it |
|---|---|---|
| raster noise on antialiased edges after an interaction repaint (browser) | `chromium.launch({ args: ['--disable-partial-raster'] })` | 1 run in 6 differed by 1 px; 13/13 identical with it |
| CSS transitions / animations (browser) | `screenshot({ animations: 'disabled' })` | differed at a focus-ring frame |
| CSS transitions / animations / caret blink (Obsidian) | freeze CSS (`transition: none; animation: none; caret-color: transparent`) injected for the run | 1 capture in 3 differed by 8 px (focused textarea ring); 5/5 identical with it |
| hover state and hover-revealed chrome | the **real** pointer is parked in a corner outside the element before every capture (the synthetic cursor is DOM, so its position is deterministic) | hover chrome / tooltips appeared in frames |
| Obsidian aria-label tooltips, notices | `.tooltip` / `.notice` removed before every capture (they are timer-driven) | tooltips ("Advance round") appeared in frames |
| `:focus-visible` on a modal's autofocused button (Obsidian) | a focused button-like control is blurred before every capture (text entry stays focused — its ring is part of a typing frame); Chromium paints the ring from process-wide input history, so it is not reproducible | the montage sheet's "Success" chip had its ring in a lone `--only` run and not in a full `docs-shots` run (and in the first capture after launch but not a second): 1,935 px |
| the file explorer / ribbon beside the note (Obsidian) | both side panels collapsed for the capture (restored after) | a strip of the vault's file list in the clip |
| dice (`Math.random`) | `seed:` installs a seeded PRNG before the page runs (init script / `Runtime.evaluate`) | rolls differ every run |
| fonts | `await document.fonts.ready` before each capture | — |
| write timing | `write: true` waits for the write, never a sleep | — |
| deferred chrome | browser GIFs mount with `experimental=0` (harness param): the "Pin to sidebar" item that hover reveals does not exist in any frame | chrome strip with a deferred item |

Obsidian self-updates its app asar on warm-up, so GIF bytes can move *across Obsidian releases*
(the PNGs already do); stability is defined per environment. In one environment the GIFs and the
element PNGs regenerate byte-identically; the Obsidian *leaf* shots can differ by sub-visible
raster noise (`tutorial-source-mode.png`: lone runs match each other but can differ from the
committed file, and full runs vary from run to run — on the base branch too: SC-424, a
pre-existing bug), so a full `npm run docs-shots` can leave that one PNG changed. Restore it with `git checkout -- docs/Media/tutorial-source-mode.png`; never commit it.
