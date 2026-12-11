# Draw Steel Elements Plugin for Obsidian

Statblocks, ability cards, initiative, negotiation and montage trackers, a Stamina bar and a
synced copy of the Draw Steel Compendium, all inside your Obsidian vault.

_The Draw Steel Elements Obsidian Plugin is an independent product published under the DRAW STEEL Creator License and is not affiliated with MCDM Productions, LLC. DRAW STEEL © 2024 MCDM Productions, LLC._

## What do you want to do?

<div class="grid cards" markdown>

-   **[Get set up](getting-started.md)**

    Install the plugin, sync the compendium and make your first element, in about fifteen
    minutes. No YAML or markdown knowledge needed.

-   **[Run a fight](running-an-encounter.md)**

    Build an encounter from compendium monsters, then run it with the initiative tracker.

-   **[Track my hero](hero-suite.md)**

    A session note with a Stamina bar, a Counter and your Characteristics.

-   **[Use official monsters and abilities](compendium-sync.md)**

    Download the compendium into your vault and drop any entry into a note.

-   **[Make my own monster](customizing-a-monster.md)**

    Copy a compendium creature, change it, and it's yours.

-   **[Roll dice on ability cards](rolling.md)**

    Turn on rolling and click a power roll.

-   **[Understand the text in a block](yaml-basics.md)**

    YAML in 5 minutes, and what to do when a card says something is wrong.

-   **[Change how things look](styling-statblocks.md)**

    Presets and display settings for statblocks, and a tour of [Settings](settings.md).

-   **[Build a character sheet in Canvas](canvas-character-sheet.md)**

    Lay your hero's pieces out on an Obsidian Canvas.

-   **[Fix something that isn't working](troubleshooting.md)**

    A block that shows as plain code, an error card, a compendium that won't show up.

-   **[See what works and what doesn't yet](known-limitations.md)**

    Every element's known limits in one place, so you don't have to guess.

-   **[Upgrade from an older version](migrating-to-7.md)**

    Read this before your first sync if you have used the plugin before.

</div>

New words? [Words used in these docs](glossary.md) explains block, fence, alias, Reading
view and the rest in a sentence each.

## What it looks like

**Works in Reading view and Live Preview.** In Reading view an element is always drawn. In
Live Preview it is drawn whenever your cursor is outside the block. Requires **Obsidian
1.13.0 or newer**.

??? example "See what the blocks look like"

    ![A statblock, an ability card and an initiative tracker drawn inside an Obsidian note](Media/sample.png)

## Elements

Every element is a fenced code block whose language is one of its block names. The extra
names are shorter aliases for the same element: use whichever you like. The fastest way to
make one is to type `/ds` in a note and pick it from the list
([Writing and editing blocks](writing-blocks.md)).

### Content you write or reference

| Element | Block names | What it is |
|---|---|---|
| **[Statblock](statblock.md)** | `ds-statblock`, `ds-sb` | A full creature statblock: characteristics, stats, traits, abilities and villain actions. The body can be your own YAML, or a reference to a compendium creature. |
| **[Ability card (feature)](Features.md)** | `ds-feature`, `ds-ft`, `ds-feat` | One ability, trait, test or custom power roll, drawn as a card with its power-roll tiers. |
| **[Featureblock](featureblock.md)** | `ds-featureblock`, `ds-fb` | A group of features shown together: Malice features, Dynamic Terrain and similar. |
| **[Compendium reference](compendium-reference.md)** | `ds-scc` | Draws an entry from your synced compendium. The body is the entry's code and nothing else, so the card always shows the version you have synced. |
| **[Horizontal rule](horizontal-rule.md)** | `ds-hr`, `ds-horizontal-rule` | A section divider styled like the ones in the book. |

### Running the game

| Element | Block names | What it is |
|---|---|---|
| **[Initiative tracker](initiative-tracker.md)** | `ds-initiative`, `ds-it`, `ds-init`, `ds-initiative-tracker` | Run an encounter: heroes and enemy groups, turn order, Stamina, conditions, minion pools, the Malice pool with its log, and a per-actor action checklist. |
| **[Negotiation tracker](negotiation-tracker.md)** | `ds-negotiation`, `ds-nt`, `ds-negotiation-tracker` | Run a negotiation: interest and patience, motivations and pitfalls, and the argument power roll. |
| **[Montage Test tracker](gm-trackers.md)** | `ds-montage` | Successes, failures, rounds and who used which skill during a montage test. |

### Your hero

| Element | Block names | What it is |
|---|---|---|
| **[Stamina bar](stamina-bar.md)** | `ds-stamina-bar`, `ds-stamina`, `ds-stam` | Current, maximum and temporary Stamina, with an optional Recoveries row, a Catch Breath button, and the Winded and Dying states. |

### Character sheet pieces

These suit a [character sheet in Canvas](canvas-character-sheet.md). On a Canvas they are
**read-only**: good for a sheet you look at, not one you click.

| Element | Block names | What it is |
|---|---|---|
| **[Characteristics](characteristics-element.md)** | `ds-characteristics`, `ds-char` | The five characteristic scores. |
| **[Skills](skills-element.md)** | `ds-skills` | Your hero's skills, standard and custom, in one list. |
| **[Values row](values-row-element.md)** | `ds-values-row`, `ds-vr`, `ds-value-row` | A row of named values, such as Size, Speed and Stability. |
| **[Counter](counter.md)** | `ds-counter`, `ds-ct` | A named number you step up and down, with an optional minimum and maximum. |

## The compendium

[Compendium sync](compendium-sync.md) manages a local, up-to-date copy of the
[Draw Steel Compendium](https://steelcompendium.io/compendium) in your vault. Once it is
synced, a [`ds-scc` block](compendium-reference.md) draws most entries in it, and the body
is just the entry's code. Statblocks (including beastheart companions), features,
featureblocks, kits and the prose entries (skills, skill groups, saints, gods, chapters,
projects, movement, negotiation and monster-group lore) all draw.

Upgrading from before 7.0.0? The compendium tree was reorganized, and the plugin can move
your existing copy to the new paths so Obsidian keeps your links working. See
[Migrating from 5.x to 7.0.0](migrating-to-7.md) and
[the migration map's review report](compendium-migration-map.md).

## Shared behavior

- [The element menu, and collapsing a block](common-element-fields.md): the hover menu every
  element carries, and the three fields that control folding.
- [Settings](settings.md): appearance, fonts, statblock layout presets, rolling, and the
  defaults every element starts from.
- [Per-block overrides, print and narrow panes](advanced-usage.md): the `prefs:` line that
  changes one block's look.
