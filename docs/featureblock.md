# Featureblock

Show a titled group of abilities and traits together: a Malice list, a piece of dynamic
terrain, a fixture, a set of options. A featureblock is a header, some flavor text, an
optional row of stats, and a stack of ability cards.

![A featureblock for Angulotl Malice: the title with a Malice Features label, an italic line of flavor text, and three traits, each with its icon on the left and its Malice cost on the right](Media/featureblocks.png)

| | |
|---|---|
| **Block name** | `ds-featureblock`. The shorter name that does the same thing: `ds-fb` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Featureblock** |
| **Where your changes go** | Nowhere. The card only shows what the block says |
| **Needs the compendium?** | Only if you point it at an entry ([Compendium reference](compendium-reference.md)) |

<div class="grid cards" markdown>

-   **[Use it in a note](#use-it-in-a-note)**

    What is on the card, and what you can do with it.

-   **[Set it up](#set-up-a-featureblock)**

    Write one, a part at a time.

-   **[Field reference](#field-reference)**

    Every line the block understands, in tables.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `feature` and pick **Featureblock**. (Or open
   the command palette, ++ctrl+p++ / ++cmd+p++, and run **Insert Draw Steel: Featureblock**.)
3. Switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a Mac).

You get a working example, the Angulotl Malice list. Change the words, then look again.

## Use it in a note

From top to bottom:

1. **The header.** A small label (for example **Malice Features**) above the **name**. If you
   give a level or an EV, they sit at the top right as **Level N** and **EV N**.
2. **The flavor text**, in italics.
3. **A row of stats**, if you wrote any: Stamina and Size first, then your own.
4. **The features.** Each is an [ability card](Features.md): its icon on the left, the name,
   the cost on the right, then its text and any power roll tiers.

### Roll the dice

Turn on rolling in the settings and every power roll on a feature gets a dice button. See
[Roll dice on ability cards](rolling.md).

### Fold it up

Hover the card and use the small panel at its top-right corner to collapse it to one line.
The folded line shows the name and how many features it holds. See
[The element menu, and collapsing a block](common-element-fields.md).

### Change how it looks

Whether features are cards or a flat list, and how the stat row is laid out, are settings.
See [Settings → Featureblock display](settings.md#featureblock-display).

---

## Set up a featureblock

!!! tip "Never written YAML before?"
    The text inside the block is called **YAML**. You only need three rules for this page:

    1. Each line is a **name, a colon, a space, and a value**: `cost: 3 Malice`.
    2. A line starting with **`-`** begins a new item in a list (a new feature, a new stat).
    3. **Indentation matters.** Lines pushed in by the same number of spaces belong
       together. Copy an existing featureblock and change it, rather than typing one from
       scratch.

    The longer version, with pictures: [YAML in 5 minutes](yaml-basics.md).

### 1. Title and flavor

```yaml title="Inside the block"
featureblock_type: Malice Features   # (1)!
name: Angulotl Malice                # (2)!
flavor: At the start of any angulotl's turn, you can spend Malice to activate
  one of the following features.     # (3)!
```

1. The small label above the name. It can be anything: "Malice Features", "Dynamic Terrain",
   "Fixture".
2. The title.
3. A long value can continue on the next line if that line is indented.

### 2. Stats (optional)

```yaml title="Inside the block"
level: 2          # (1)!
ev: "6"           # (2)!
stamina: 40       # (3)!
size: 1M
stats:            # (4)!
  - name: Reach
    value: 3 squares
```

1. Shown at the top right as **Level 2**.
2. Shown at the top right as **EV 6**.
3. `stamina` and `size` are the first two cells of the stat row.
4. Your own cells: each has a `name` and a `value`, and is shown as "Reach: 3 squares".

### 3. The features

Each item under `features:` is written exactly like an [ability card](Features.md). Give each
one an `icon` (an emoji), a `cost` and some `effects`.

```yaml title="Inside the block"
features:
  - name: Leapfrog          # (1)!
    icon: ⭐️                # (2)!
    cost: 3 Malice
    effects:
      - effect: Until the end of the round, when an angulotl moves through an inactive angulotl's space, the inactive angulotl can use a free triggered action to jump 3 squares.
```

1. One feature. A feature with no keywords, usage, distance or target is drawn as a trait.
2. The icon is shown on the left of the feature's name. Only a featureblock shows it.

### 4. Or point at the compendium

Instead of writing the featureblock, the whole block can be a reference to one in your
synced compendium:

````markdown
```ds-featureblock
scc.v1:mcdm.monsters.v1/monster.angulotl/angulotl-malice
```
````

The card is looked up each time the note is drawn, so it follows the compendium. The code can
be written with or without `scc.v1:`, as a link in double square brackets, or as a vault path
starting with `@`. A block is either a reference or the fields above, not both. **Insert Draw
Steel: compendium reference** writes one for you. See
[Compendium reference](compendium-reference.md).

### Putting it together

This is the example `/ds` writes. (`/ds` starts the block with `ds-fb`, the short name. Both
names work.) Copy it with the button in its top-right corner and paste it into a note.

````markdown
```ds-featureblock
type: featureblock
featureblock_type: Malice Features
name: Angulotl Malice
flavor: At the start of any angulotl's turn, you can spend Malice to activate
  one of the following features.
features:
  - type: feature
    feature_type: trait
    name: Leapfrog
    icon: ⭐️
    cost: 3 Malice
    effects:
      - effect: Until the end of the round, when an angulotl moves through an inactive
          angulotl's space, the inactive angulotl can use a free triggered
          action to jump 3 squares.
  - type: feature
    feature_type: trait
    name: Resonating Croak
    icon: ❇️
    cost: 5 Malice
    effects:
      - effect: Each angulotl in the encounter puffs out their throat and starts loudly
          droning. Any non-angulotl adjacent to an angulotl makes an **Intuition
          test.**
        tier1: 5 sonic damage; slowed (EoT)
        tier2: 4 sonic damage
        tier3: No effect.
  - type: feature
    feature_type: trait
    name: Rainfall
    icon: 🌀
    cost: 7 Malice
    effects:
      - effect: An angulotl calls clouds to cover the encounter map and unleash rain
          until the end of the round. Any creature or object that is exposed to
          the sky is wet until the end of the encounter.
```
````

---

## Field reference

**Needed?** says whether you have to write the field. The plugin draws whatever you give it.
A field it doesn't know is ignored without a warning, so a misspelled name just shows
nothing.

### The featureblock

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The title. Missing: an empty title | Recommended | `name: Angulotl Malice` |
| `type` | Always `featureblock`. The plugin fills it in, and `/ds` writes it | No | `type: featureblock` |
| `featureblock_type` | The small label above the name (such as "Malice Features"). If it holds a role word, such as "Hazard Hexer", it is shown at the top right as the role instead | No | `featureblock_type: Dynamic Terrain` |
| `level` | Shown at the top right as **Level N** | No | `level: 2` |
| `ev` | Encounter Value. Shown at the top right as **EV N** | No | `ev: "6"` |
| `flavor` | Italic text under the title (Markdown) | No | `flavor: Rain falls.` |
| `stamina` | First cell of the stat row | No | `stamina: 40` |
| `size` | Second cell of the stat row | No | `size: 1M` |
| `stats` | Your own stat cells, each with a `name` and a `value` | No | `stats:` then `- name: Reach` and `value: 3 squares` |
| `features` | The list of features ([how to write them](Features.md#field-reference)) | No | |

??? note "Features grouped by level"
    A feature can carry a `level` of its own (`level: 2`). Features with a level, written one
    after another, are grouped under a **Level 2 Advancement** heading. The compendium uses
    this for fixtures and retainers. You will rarely need it by hand.

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- A featureblock inside a callout, and as a reference to the compendium.
- Rolling on the features, once you turn it on. See
  [Roll dice on ability cards](rolling.md).
- Collapsing, printing and PDF export.

**Doesn't work yet, or works differently than you might expect**

- **No autocomplete inside this block.** Typing a field name doesn't suggest anything yet.
  Copy the examples on this page.
- **Nothing checks your values.** A misspelled field name is ignored without an error. If part
  of the card is missing, check the spelling.
- **`icon` is an emoji you type yourself.** There is no icon picker, and a feature with no
  `icon` gets an empty space on its left.
- **A reference can't be mixed with fields.** Either the whole body is a code, or it is the
  fields above.
- **A mistake in the YAML shows an error card**, titled "Featureblock: failed to render", with
  the reason under it. See [YAML in 5 minutes](yaml-basics.md).

## See also

- [Ability card](Features.md): every field of a feature
- [Statblock](statblock.md): a whole creature
- [Compendium reference](compendium-reference.md)
- [Settings → Featureblock display](settings.md#featureblock-display)
