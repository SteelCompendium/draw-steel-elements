## What changed and how I tested it

<!-- A few sentences: what this changes and why, and how you tried it. -->

Fixes #

## Checklist

See [CONTRIBUTING.md](https://github.com/SteelCompendium/draw-steel-elements/blob/develop/CONTRIBUTING.md).

- [ ] This PR's base branch is `develop` (not `main`)
- [ ] It is linked to its issue above
- [ ] It is one commit
- [ ] `npm run tsc`, `npm run lint`, `npm run lint:review` (0 errors), `npx jest`, `npm run e2e`, `npm run obsidian-lifecycle`, `npm run shots` and `npm run freeze` pass. If you could not run one (for example on macOS or Windows), say which here. CI runs all but `npm run obsidian-lifecycle` (not a CI job yet, #333): say here that you ran it and its result.
- [ ] I did not edit `CHANGELOG.md`, `manifest.json`, `versions.json` or the `version` in `package.json`
