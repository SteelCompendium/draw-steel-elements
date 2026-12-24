# Project Context

## Product Overview

Draw Steel Elements is an Obsidian community plugin that brings Draw Steel TTRPG content to life inside Obsidian vaults. Players and GMs write YAML inside fenced code blocks and the plugin renders styled, interactive elements: ability cards with power rolls, creature statblocks, initiative trackers for combat, negotiation trackers, stamina bars, and more. The plugin also syncs a compendium of pre-built Draw Steel reference notes from GitHub releases into the vault.

The problem it solves: Draw Steel content is complex and structured (abilities have tiers, creatures have stats, encounters have initiative order). Plain markdown can't express this well. This plugin provides first-class rendering and interaction for Draw Steel game mechanics inside the note-taking tool many TTRPG players already use.

## Domain Context

This is a TTRPG (tabletop role-playing game) tool. The mental models needed:

- **Draw Steel** is a tactical TTRPG by MCDM Productions. It uses Power Rolls (2d10 + modifier) with three tier outcomes, hero characteristics (Might, Agility, Reason, Intuition, Presence), and structured combat with initiative, stamina, and conditions.
- **Obsidian** is a note-taking app that renders markdown. Plugins extend it by registering code block processors that intercept fenced code blocks and render custom HTML/DOM.
- **Code block processors** are the core extension mechanism. A block like ` ```ds-feature ` runs the plugin's element pipeline with the Feature element's definition, which parses the YAML content and renders styled HTML.

## Key Concepts

| Concept | Description |
|---------|-------------|
| **Element** | A rendered UI component produced from a `ds-*` code block. The plugin registers multiple elements (feature, statblock, initiative, etc.) |
| **Element definition** | The `ElementDefinition` that declares one element: id, `ds-*` aliases, parse step and view. The framework registers a code block processor for each alias. See [architecture.md](architecture.md). |
| **Feature** | A Draw Steel ability, test, resistance roll, or other power-roll-based game mechanic. Rendered with tier outcomes (11 or lower, 12-16, 17+). |
| **Featureblock** | A titled group of features with optional stats, for example a Malice list, a piece of dynamic terrain or a fixture. |
| **Statblock** | A creature or NPC stat block showing characteristics, abilities, stamina, and other combat stats. |
| **Initiative Tracker** | Interactive encounter manager for combat. Tracks turn order, stamina, conditions, and supports referencing statblocks from other notes. |
| **Negotiation Tracker** | Interactive tracker for Draw Steel's negotiation subsystem. Tracks patience, interest, motivations, pitfalls, and arguments. |
| **Stamina Bar** | Visual health bar component showing current/max stamina with temporary stamina support. |
| **Power Roll** | Draw Steel's core dice mechanic: 2d10 + modifier with three tier outcomes. |
| **Compendium** | A synced set of pre-built markdown notes with Draw Steel reference content (from `data-unified` releases). |
| **Reference Resolution** | The ability to reference content from other notes, by SCC code, `@path` or `[[wikilink]]`, where an element accepts it. See [integration.md](integration.md). |
| **ComponentWrapper** | The shared `collapsible` / `collapse_default` fields (a model class and schema) that the skills and stamina bar models carry. |

## Glossary

| Term | Meaning |
|------|---------|
| `ds-*` | Prefix for all plugin code block languages (e.g., `ds-ft`, `ds-sb`, `ds-it`) |
| DSE | Draw Steel Elements (this plugin) |
| SCC | Steel Compendium Classification -- hierarchical ID system (`source/type/item`, written `scc.v1:source/type/item` in notes) used across data repos |
| SDK | `steel-compendium-sdk` / `data-sdk-npm` -- TypeScript library for parsing Draw Steel data models |
| Tier | Power roll outcome bracket: Tier 1 (11-), Tier 2 (12-16), Tier 3 (17+) |
| Stamina | Draw Steel's health system (not HP). Creatures have max stamina and can gain temporary stamina. |
| Condition | Status effects in Draw Steel (bleeding, dazed, frightened, etc.) applied during combat |
| Vault | An Obsidian workspace directory containing markdown notes |
| Minion | A weak creature type in Draw Steel that shares a stamina pool with other minions |

## Audiences

| Audience | How they use it |
|----------|-----------------|
| **Draw Steel GMs** | Run encounters using initiative tracker, display statblocks, reference compendium content |
| **Draw Steel Players** | View ability cards, track character stamina, reference skills |
| **Plugin Developers** | Extend or contribute to the plugin codebase |
| **Compendium Authors** | Create Draw Steel content in markdown that leverages the plugin's rendering |

## Feature Inventory

### Shipped

- Feature element (`ds-feature`, `ds-feat`, `ds-ft`) -- ability/power roll rendering with tier outcomes
- Featureblock element (`ds-featureblock`, `ds-fb`) -- grouped features with optional stats
- Statblock element (`ds-statblock`, `ds-sb`) -- creature/NPC stat blocks
- Initiative tracker (`ds-initiative`, `ds-initiative-tracker`, `ds-init`, `ds-it`) -- interactive combat tracker with conditions, stamina, minion pools
- Negotiation tracker (`ds-negotiation`, `ds-negotiation-tracker`, `ds-nt`) -- interactive negotiation subsystem tracker
- Montage test tracker (`ds-montage`)
- Stamina bar (`ds-stamina-bar`, `ds-stamina`, `ds-stam`) -- visual health bar with temp stamina
- Characteristics element (`ds-characteristics`, `ds-char`) -- hero stat display
- Counter element (`ds-counter`, `ds-ct`) -- generic counter
- Skills element (`ds-skills`) -- skill list with collapsible groups
- Values row (`ds-values-row`, `ds-value-row`, `ds-vr`) -- key-value display row
- Horizontal rule (`ds-hr`, `ds-horizontal-rule`) -- Draw Steel styled divider
- Compendium reference (`ds-scc`) -- draws the compendium entry an SCC code names
- Compendium sync -- fetches `data-unified` releases into the vault without touching the user's own files
- `scc.v1:` links that open the matching note or the website
- Cross-note reference resolution (`@path` and `[[wikilink]]` syntax)
- Dice rolling on ability cards (off until turned on in Settings)
- Authoring help: insert commands, `/ds`, field suggestions inside a block, compendium search and insert
- Settings for fonts, sizes and statblock layout; most layout settings can be overridden per block with `prefs:` (fonts and sizes cannot)
- JSON Schema validation (AJV) for element YAML
- Mobile support

### Held back

Built, but off unless `data.json` holds `"experimental": true` (see "7.0.0 release gate" in [AGENTS.md](../AGENTS.md)).
They are not part of the shipped plugin.

- Encounter builder (`ds-encounter`), project tracker (`ds-project`), party tracker (`ds-party`)
- Hero suite: `ds-hero`, `ds-conditions` / `ds-cond`, `ds-resource`, `ds-surges`, `ds-tokens`
- Standalone dice roll (`ds-roll`, `ds-r`, `ds-power-roll`)
- Sidebar view, the edit pencil and form editor, and Print preview

### Known Limitations

The user-facing list is [`docs/known-limitations.md`](../docs/known-limitations.md). The ones that shape development:

- Live Preview draws a block only when the cursor is outside it, and not inside a plain (non-callout) quote
- A block inside a list item draws but cannot save
- On a Canvas, elements are read-only

## Constraints and Risks

- **Obsidian API dependency**: Plugin is tightly coupled to Obsidian's `Plugin`, `MarkdownPostProcessorContext`, and vault APIs. API changes in Obsidian can break functionality.
- **SDK dependency**: The `steel-compendium-sdk` (version pinned in `package.json`) defines data model schemas. Major SDK version bumps are breaking changes (as seen in v4.0.0).
- **Real-Obsidian behaviour**: jsdom has no layout and no real editor, so Jest alone does not prove a change. The real-Obsidian gates (`npm run e2e`, `npm run obsidian-lifecycle`) and the screenshot checks cover that; see [development.md](development.md#checks-before-a-pull-request).
- **Licensing**: Published under MIT. Content is under the DRAW STEEL Creator License and is not affiliated with MCDM Productions.
