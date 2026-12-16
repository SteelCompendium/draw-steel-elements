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

Run all five from the repo root. Each one must pass.

| Command | Passing looks like |
|---|---|
| `npm run tsc` | no errors, exit code 0 |
| `npm run lint` | `0 errors`, exit code 0 (a warning may be listed; it does not fail the check) |
| `npm run lint:review` | `0 errors`, exit code 0; warnings are allowed (see below) |
| `npx jest` (or `npm test`) | every suite passes: no `failed` in the `Test Suites:` or `Tests:` summary lines, exit code 0 |
| `npm run e2e` | `OBSIDIAN-E2E done: ... 0 failed ...` and `coverage: Y/Y pairs`, exit code 0 |

`lint:review` mirrors the automated scan Obsidian runs on community plugins. Plugin CI runs
it and fails on errors only. Please do not add new warnings in `src/` or `main.ts` either:
the maintainer has to clear them before a release.

`npm run e2e` drives a real Obsidian and is written for Linux: it starts its own virtual
display (Xvfb) and downloads a pinned Obsidian version on the first run (about 1 GB on disk, cached under
`~/.cache/dse-e2e-obsidian`). If
you are on macOS or Windows and cannot run it, say so in the PR. CI runs the full e2e suite
on every PR, so it will still be checked. See [`e2e/README.md`](e2e/README.md) for the
options.

Do not judge a gate by piping it into `tail` or by echoing `$?` inside a wrapper: both can
report success for a failing run. [`.repo-docs/troubleshooting.md`](.repo-docs/troubleshooting.md)
explains this, the stale `main.js` that makes jest fail, and jest timeouts on a loaded
machine.

## Leave these to the maintainers

- **Do not edit `CHANGELOG.md`.** Maintainers add entries at release.
- **Do not change versions**: leave the `version` field in `package.json`, and `manifest.json`
  and `versions.json`, alone.
- Releases and tags are made by the maintainer only.

## More

[`.repo-docs/index.md`](.repo-docs/index.md) is the map of the developer docs, including
[architecture](.repo-docs/architecture.md) and [conventions](.repo-docs/conventions.md).
