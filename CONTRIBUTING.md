# Contributing to Draw Steel Elements

Thanks for helping. This page covers what a pull request (PR) needs so it can be merged
quickly.

## Base your PR on `develop`

**Open your PR against `develop`, not `main`.** GitHub's default branch is `main`, which
holds released code only, so a new PR targets `main` unless you change it. When you open the
PR, set the **base** dropdown on the compare page to `develop`.

If you already opened a PR against `main`, you can change it in place. On the PR page click
**Edit** (or **Edit title**) next to the title, choose `develop` in the base-branch dropdown
and confirm with **Change base**. With the GitHub CLI: `gh pr edit <number> --base develop`.
If GitHub then reports conflicts, rebase your branch onto `upstream/develop` (see Set up).

## Set up

You need Node.js 22.15 or newer (see `engines` in `package.json`) and npm. The repo also
ships a `devbox.json` (Node 24 and Xvfb) if you use [devbox](https://www.jetify.com/devbox);
it is optional.

1. Fork the repo on GitHub and clone your fork.
2. Add the main repo as `upstream` and start your branch from its `develop`. A fork made
   with GitHub's default "Copy the main branch only" has no `develop`, which is why the
   branch comes from `upstream`:

   ```sh
   git remote add upstream https://github.com/SteelCompendium/draw-steel-elements.git
   git fetch upstream
   git switch --no-track -c my-change upstream/develop
   ```

3. `npm ci` installs the exact dependencies from `package-lock.json`.
4. `npm run dev` builds in watch mode and writes `main.js` and `styles.css` in the repo root.
5. To try the plugin, link or copy the repo into a test vault's
   `.obsidian/plugins/draw-steel-elements/` folder and enable it. Details are in
   [`.repo-docs/development.md`](.repo-docs/development.md).

## One commit, linked to its issue

- Make **one commit per PR**. Push your branch to your fork with `git push -u origin my-change`.
  If a review asks for changes, amend the commit (`git commit --amend`) and run
  `git push --force-with-lease` rather than adding fix-up commits.
- Link the issue in the PR description, for example `Fixes #123`. If there is no issue for
  your change yet, open one first and describe what you want to change.

## Run these checks before you open the PR

Run all eight from the repo root. Each one must pass. The first four take a few minutes.
`npm run e2e` takes about 6 to 12 minutes, `npm run shots` about 12, `npm run obsidian-lifecycle` about 35,
`npm run freeze` a few seconds.

CI runs seven of the eight on every pull request (`test` runs the first four, `e2e`, and `shots-freeze` runs
`shots` and `freeze`). **`npm run obsidian-lifecycle` is not a CI job yet**, so nobody else runs it for you
(issue #333 tracks adding it): run it yourself and say in the PR that you ran it and its result, or that
you could not (macOS and Windows).

| Command | Passing looks like |
|---|---|
| `npm run tsc` | no errors, exit code 0 |
| `npm run lint` | `0 errors`, exit code 0 (a warning may be listed; it does not fail the check) |
| `npm run lint:review` | `0 errors`, exit code 0; warnings are allowed (see below) |
| `npx jest` (or `npm test`) | every suite passes: no `failed` in the `Test Suites:` or `Tests:` summary lines, exit code 0 |
| `npm run e2e` | `OBSIDIAN-E2E done: ... 0 failed ...` and `coverage: Y/Y pairs`, exit code 0 |
| `npm run obsidian-lifecycle` | `OBSIDIAN-LIFECYCLE done: 64/64 ok, 0 failed`, exit code 0. It is 64 scenarios and about 35 minutes. `npm run obsidian-lifecycle -- --part=N/7` runs one of its seven parts (N is 1 to 7; CI will run them as a matrix, #333); each prints `done: n/n ok, 0 failed` |
| `npm run shots` | exit code 0 and no `FAIL` line. It writes about 650 PNGs to `visual-harness/shots/` (gitignored) |
| `npm run freeze` | `freeze OK (N/N ...)`, exit code 0. Run it right after a full `npm run shots` |

`lint:review` mirrors the automated scan Obsidian runs on community plugins. Plugin CI runs
it and fails on errors only. Please do not add new warnings in `src/` or `main.ts` either:
the maintainer has to clear them before a release.

Do not judge a gate by piping it into `tail` or by echoing `$?` inside a wrapper: both can
report success for a failing run. [`.repo-docs/troubleshooting.md`](.repo-docs/troubleshooting.md)
explains this, the stale `main.js` that makes jest fail, and jest timeouts on a loaded
machine.

Four lifecycle scenarios have failed on GitHub's runners without a product cause, which is why it is not
a CI job yet. If exactly one of them fails for you and your change does not touch that area, run that
part once more and report both results in the PR. See
[`.repo-docs/troubleshooting.md`](.repo-docs/troubleshooting.md).

### What `e2e`, `obsidian-lifecycle`, `shots` and `freeze` need (Linux)

- **Node and npm**: Node 22.15 or newer (see Set up), then `npm ci`.
- **Xvfb**, the virtual display `e2e` and `obsidian-lifecycle` start for themselves; they stop
  with an error without it. Use `devbox shell` (the repo's `devbox.json` provides it) or install your
  distribution's package (`sudo apt install xvfb` on Debian and Ubuntu).
- **Playwright's Chromium**, for `shots` (and `parity`): `npx playwright install --with-deps chromium`.
  `--with-deps` installs system libraries with apt. Without apt, run `npx playwright install chromium`
  and install the libraries yourself.
- **Downloads on the first run.** None needs an account or a token. They are cached, so a
  second run does not download them again.
  - `npm run e2e` drives a real Obsidian and is written for Linux. It downloads Obsidian 1.14.4 (about 1 GB on disk) under `~/.cache/dse-e2e-obsidian`.
  - `npm run obsidian-lifecycle`: Obsidian 1.15.1, app and installer (365 MB), under the same
    `~/.cache/dse-e2e-obsidian`, fetched for you with `obsidian-launcher`. 1.15.1 is the newest
    public Obsidian release. It is pinned in `visual-harness/obsidian-lifecycle.pin.mjs`, so you
    and the maintainer (and CI, once #333 adds the lifecycle jobs) run the same Obsidian whatever is installed on your machine. It does not read or
    change your installed Obsidian. `npm run obsidian-lifecycle -- --obsidian=installed` uses the
    Obsidian installed on your machine instead (`/usr/bin/obsidian` and the newest
    `~/.config/obsidian/obsidian-<x.y.z>.asar`); CI will never do that, so use it to investigate, not as
    your result.
  - `npm run shots`: Obsidian's `app.css` (8.8 MB) and the Noto Color Emoji font (10.6 MB), each
    checked against a pinned sha256, into `visual-harness/dist/` (gitignored).
    `npm run host-css` and `npm run emoji-font` fetch them ahead of time, while you are online.
    `shots` draws text with the fonts in `visual-harness/fonts/`, not your machine's, so the
    PNG bytes are the same on any Linux machine.
- **Disk**: `shots` leaves about 273 MB of PNGs in `visual-harness/shots/`.

`npm run freeze` compares the print PNGs from the last `npm run shots` with
`visual-harness/freeze/baseline.sha256`. After a narrowed shots run
(`npm run shots -- --element=...`) use `npm run freeze -- --allow-missing`.

### macOS and Windows

Run `npm run tsc`, `npm run lint`, `npm run lint:review` and `npx jest`, and say in the PR
which of the other four you could not run. CI runs seven of the eight on every PR; the one it does not
run is `npm run obsidian-lifecycle`, so say in the PR that you could not run it.

- `npm run e2e` and `npm run obsidian-lifecycle` are written for Linux (Xvfb and a Linux Obsidian build).
  On macOS and Windows `npm run obsidian-lifecycle` stops with exit code 2 ("the pinned Obsidian
  is the Linux build").
- `npm run shots` is not supported on Windows (`visual-harness/shoot.mjs` builds a `file://`
  URL that is not Windows-safe; not tried on a Windows machine). On macOS it prints
  `shots fonts: NOT PORTABLE` and carries on, but the harness itself says the PNG bytes cannot match
  the Linux baseline, so `npm run freeze` means nothing there. Use CI's result.

The options of `npm run e2e` are in [`e2e/README.md`](e2e/README.md). The flags, caches and
what is frozen for `obsidian-lifecycle`, `shots` and `freeze` are in
[`visual-harness/README.md`](visual-harness/README.md).

### If `shots-freeze` fails on your PR

The check `shots-freeze` fails when a PR changes the bytes of a print screenshot
(`*--steel-print.png`, `*--steel-realprint.png`), which is intended: a change to print output has to be approved.

- If you did not mean to change print output, find the cause. The failed run's artifact
  `shots-freeze-out-<attempt>` holds the changed PNGs.
- If you did, do not edit `visual-harness/freeze/baseline.sha256`. Say in the PR that the
  print output changes and why. A maintainer decides, and updates the baseline.
- If your PR adds a fixture, its new print PNGs are not in the baseline yet. The check still
  passes and prints a warning. The maintainer adds the lines.

## Leave these to the maintainers

- **Do not edit `CHANGELOG.md`.** Maintainers add entries at release.
- **Do not change versions**: leave the `version` field in `package.json`, and `manifest.json`
  and `versions.json`, alone.
- Releases and tags are made by the maintainer only.

## More

[`.repo-docs/index.md`](.repo-docs/index.md) is the map of the developer docs, including
[architecture](.repo-docs/architecture.md) and [conventions](.repo-docs/conventions.md).
