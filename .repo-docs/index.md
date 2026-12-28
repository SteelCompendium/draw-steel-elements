---
repo: draw-steel-elements
type: tool
status: active
tech:
  - TypeScript
  - esbuild
  - Obsidian Plugin API
  - AJV
  - Jest
updated: 2026-12-24
---

# Draw Steel Elements

An Obsidian plugin that renders Draw Steel TTRPG (by MCDM Productions) content as interactive, styled elements inside Obsidian notes. Users write YAML inside fenced code blocks (e.g. ` ```ds-feature `) and the plugin renders them as rich UI components: statblocks, initiative trackers, negotiation trackers, ability cards, skill lists, and more.

**This repo is not:** a data source for Draw Steel content (that lives in `data-unified`), the SDK for parsing Draw Steel data models (that lives in `data-sdk-npm`), or the compendium website (that lives in `v2`).

## Quick Reference

| Action | Command |
|--------|---------|
| Install dependencies | `npm ci` |
| Run locally (watch mode) | `npm run dev` |
| Run tests | `npm test` |
| All checks before a PR | see [development.md](development.md#checks-before-a-pull-request) |
| Functional tests in a real Obsidian | `npm run e2e` (see `e2e/README.md`) |
| Write-lifecycle scenarios in a real Obsidian | `npm run obsidian-lifecycle` (see `visual-harness/README.md`) |
| Screenshots, then the byte check | `npm run shots`, then `npm run freeze` (see `visual-harness/README.md`) |
| Build for production | `npm run build` |
| Type check only | `npm run tsc` |
| Prepare release | see [ci-cd.md](ci-cd.md#release-process) |

| Resource | URL |
|----------|-----|
| Docs site | https://steelcompendium.io/draw-steel-elements/ |
| Issue tracker | https://github.com/SteelCompendium/draw-steel-elements/issues |
| Bug report form | https://docs.google.com/forms/d/e/1FAIpQLSc6m-pZ0NLt2EArE-Tcxr-XbAPMyhu40ANHJKtyRvvwBd2LSw/viewform |
| GitHub | https://github.com/SteelCompendium/draw-steel-elements |

## Repo Structure

```
draw-steel-elements/
├── main.ts                          # Plugin entry point: services, element registration, commands
├── esbuild.config.mjs               # Production and watch build (YAML loader, CSS copy, bundle checks)
├── eslint.config.mjs                # Lint rules (eslint.review.config.mjs mirrors Obsidian's review)
├── jest.config.ts                   # The `unit` (node) and `dom` (jsdom) test projects
├── manifest.json                    # Obsidian plugin manifest (versions.json maps version to minimum app)
├── styles-source.css                # All plugin CSS (bundled and copied to styles.css on build)
├── justfile                         # Recipes: build, switch_to_pr, prep_release (version files only)
├── mkdocs.yml                       # User docs site config (deployed to gh-pages)
├── CONTRIBUTING.md                  # What a pull request needs
├── CHANGELOG.md                     # Release history
├── assets/fonts/                    # Sources and licences of the fonts embedded in the stylesheet
├── docs/                            # User-facing documentation (MkDocs source)
│   ├── Media/                       # Screenshots and images
│   └── *.md                         # Guides and element pages
├── overrides/                       # MkDocs theme overrides
├── src/
│   ├── framework/                   # Element Framework v2
│   │   ├── registry.ts              # ElementDefinition and ElementRegistry
│   │   ├── pipeline.ts              # Parse, validate, resolve, mount; one error card
│   │   ├── view.ts                  # ElementView base class (lifecycle and persist)
│   │   ├── chrome/                  # Element hover menu, collapse, focus hand-off
│   │   ├── host/                    # BlockHosts, view adoption, Live Preview handling
│   │   ├── kit/                     # Shared UI parts (stepper, tabs, divider, modals)
│   │   ├── roll/                    # Dice engine and RollService
│   │   ├── seams/                   # Theme, preference and reference services
│   │   └── sidebar/                 # Sidebar view (held back behind `experimental`)
│   ├── elements/                    # One directory per element: definition.ts, view.ts, example.yaml
│   │   ├── counter/                 # ds-counter: a small persisted element to copy from
│   │   ├── scc/                     # ds-scc: whole-block compendium reference
│   │   ├── display/                 # Card layouts ds-scc draws (not code-block languages)
│   │   └── shared/                  # Reference wrapper, card layout, default-key handling
│   ├── authoring/                   # Insert commands, /ds, autocomplete, form editor (held back), compendium search
│   ├── services/                    # CompendiumIndex and the SCC type adapters
│   ├── refs/                        # scc.v1: resolution, link rewriting and click handling
│   ├── prefs/                       # Preference catalog, font stacks, scale ranges
│   ├── data/                        # Compendium sync, manifest and layout migration
│   ├── views/                       # Obsidian modals and the settings tab
│   ├── model/                       # Data model classes and shared schemas (model/schemas/)
│   ├── utils/                       # Small helpers (conditions, skills data, images)
│   ├── drawSteelAdmonition/         # What is left of the old processors: EncounterData.ts, negotiation/ sub-views
│   └── types/                       # Type declarations
├── test/                            # Jest: unit/, dom/, fixtures/, mocks/, fakes/, setup/
├── e2e/                             # Functional tests in a real Obsidian (see e2e/README.md)
├── visual-harness/                  # Screenshots, byte freeze, parity, write-lifecycle gate (see its README.md)
├── scripts/                         # Build checks and Xvfb / CDP helpers
├── tools/                           # Compendium migration map generator and verifier
├── demo-vault/                      # Obsidian vault for manual testing
└── .github/workflows/
    ├── ci.yml                       # User docs deployment to gh-pages
    └── plugin-ci.yml                # Type check, lint, jest, build, parity, e2e, shots and freeze, lifecycle
```

## Reading Guide by Role

### Human Roles

| Role | Start here | Then read |
|------|-----------|-----------|
| **Contributor (sending a PR)** | [CONTRIBUTING.md](../CONTRIBUTING.md) | [development.md](development.md) (checks before a PR), [troubleshooting.md](troubleshooting.md) (running the checks) |
| **New to this repo** | This file | [project.md](project.md) |
| **Developer** | [development.md](development.md) | [architecture.md](architecture.md), [conventions.md](conventions.md) |
| **Architect** | [architecture.md](architecture.md) | [integration.md](integration.md), [decisions/](decisions/) |
| **PM / Scrum Master** | [project.md](project.md) | [integration.md](integration.md), [decisions/](decisions/) |
| **DevOps / SRE** | [ci-cd.md](ci-cd.md) | [architecture.md](architecture.md) |
| **QA / Tester** | [development.md](development.md) | [troubleshooting.md](troubleshooting.md) |

### Agent Roles

| Agent Role | Start here | Then read |
|------------|-----------|-----------|
| **Code review** | [conventions.md](conventions.md) | [architecture.md](architecture.md), [troubleshooting.md](troubleshooting.md) |
| **CSS / styling work** | [font-sizes.md](font-sizes.md) | [conventions.md](conventions.md) (support floor), the workspace `DESIGN.md` |
| **Bug fix / debug** | [troubleshooting.md](troubleshooting.md) | [development.md](development.md), [architecture.md](architecture.md) |
| **Feature implementation** | [architecture.md](architecture.md) | [conventions.md](conventions.md), [development.md](development.md), [decisions/](decisions/) |
| **PR review** | [conventions.md](conventions.md) | [architecture.md](architecture.md), [troubleshooting.md](troubleshooting.md) |
| **Security audit** | [architecture.md](architecture.md) | [integration.md](integration.md), [ci-cd.md](ci-cd.md), [troubleshooting.md](troubleshooting.md) |
| **Dependency update** | [integration.md](integration.md) | [architecture.md](architecture.md), [ci-cd.md](ci-cd.md) |
| **Documentation** | This file | [project.md](project.md), [architecture.md](architecture.md) |
| **CI/CD / DevOps** | [ci-cd.md](ci-cd.md) | [development.md](development.md), [integration.md](integration.md) |
| **Onboarding / Q&A** | This file | [project.md](project.md), [development.md](development.md) |

## Current Status

- **Health:** active development
- **Releases:** see [CHANGELOG.md](../CHANGELOG.md)
- **Known limitations:** see [`docs/known-limitations.md`](../docs/known-limitations.md)

## Documents in This Directory

| File | Description |
|------|-------------|
| [project.md](project.md) | Product context, domain concepts, and glossary |
| [architecture.md](architecture.md) | System components, data flow, and design decisions |
| [development.md](development.md) | Setup, workflows, testing, the checks to run before a pull request, and debugging |
| [integration.md](integration.md) | Upstream/downstream dependencies and cross-repo workflows |
| [ci-cd.md](ci-cd.md) | CI pipeline, release process, and branch strategy |
| [conventions.md](conventions.md) | Code style, naming, and commit conventions |
| [font-sizes.md](font-sizes.md) | The `--dse-fs-*` type-size role scale — **read before writing any CSS that sets a size** (hardcoded `font-size` is prohibited and gated) |
| [troubleshooting.md](troubleshooting.md) | Known issues, common errors, prohibitions, and problems running the checks (stale `main.js`, exit codes, jest timeouts) |
| [decisions/](decisions/) | Architecture decision records and project decision log |
