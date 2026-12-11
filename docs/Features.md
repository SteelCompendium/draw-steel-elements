# Ability Card (Feature)

Show one ability, trait or power roll as a card: its name, cost, keywords, range, target and
every effect, with the power roll's three tiers laid out clearly.

![An ability card for Coverage Strike: a cost of 5 Malice and a Main Action label at the top right, keywords, Distance and Target, a Trigger, an Effect, a power roll with three tiers and a crit line, a Special clause, and a nested trait](Media/feature.png)

| | |
|---|---|
| **Block name** | `ds-feature`. Shorter names that do the same thing: `ds-ft`, `ds-feat` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Feature** |
| **Where your changes go** | Nowhere. The card only shows what the block says |
| **Needs the compendium?** | Only if you point it at an entry ([Compendium reference](compendium-reference.md)) |

<div class="grid cards" markdown>

-   **[Use it in a note](#use-it-in-a-note)**

    What is on the card, and what you can do with it.

-   **[Set it up](#set-up-a-card)**

    Write an ability one part at a time.

-   **[Field reference](#field-reference)**

    Every line the block understands, in tables.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

Abilities also appear inside a [Statblock](statblock.md) and a
[Featureblock](featureblock.md). They are written the same way, so everything on this page
applies there too.

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `feat` and pick **Feature**. (Or open the
   command palette, ++ctrl+p++ / ++cmd+p++, and run **Insert Draw Steel: Feature**.)
3. Switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a Mac).

You get a working example ability, Coverage Strike. Change the words, then look again.

## Use it in a note

The card is the one in the picture above. From top to bottom:

1. **The header.** A small label says whether it is an **Ability** or a **Trait**, then the
   name. The `cost` sits at the top right (for example **5 Malice**), with the kind of
   action under it (**Main Action**, **Maneuver**, **Triggered Action**, **Move Action**,
   **No Action**).
2. **The flavor line**, in italics.
3. **Keywords** as small chips, then **Distance** and **Target** in two boxes.
4. **Trigger**, if the ability has one.
5. **The effects**, in the order you wrote them. Each is a titled box. A power roll shows
   three rows labelled **≤11**, **12-16** and **17+**, and a **crit** row if the ability has
   one.
6. **Nested abilities**, if an effect grants one. They are drawn as smaller cards inside
   the effect.

An **ability** is a feature with keywords, a usage, a distance or a target. A feature with
none of those is drawn as a **trait**.

### Roll the dice

Turn on rolling in the settings and every power roll on the card gets a dice button. See
[Roll dice on ability cards](rolling.md).

### Fold it up

Hover the card and use the small panel at its top-right corner to collapse it to one line.
See [The element menu, and collapsing a block](common-element-fields.md).

### Change how it looks

How keywords, distance and target are laid out is a setting, not something you write into
the block. See [Settings → Feature display](settings.md#feature-display).

---

## Set up a card

!!! tip "Never written YAML before?"
    The text inside the block is called **YAML**. You only need three rules for this page:

    1. Each line is a **name, a colon, a space, and a value**: `cost: 5 Malice`.
    2. A line starting with **`-`** begins a new item in a list (a new keyword, a new
       effect).
    3. **Indentation matters.** Lines pushed in by the same number of spaces belong
       together. Copy an existing ability and change it, rather than typing one from
       scratch.

    The longer version, with pictures: [YAML in 5 minutes](yaml-basics.md).

### 1. Name, cost and flavor

```yaml title="Inside the block"
name: Magma Titan                # (1)!
cost: 9 Essence                  # (2)!
flavor: Their body swells with lava, mud, and might.   # (3)!
```

1. The card's title.
2. Shown at the top right. For a hero ability it is the resource you spend. For a monster
   it can be "2 Malice".
3. Optional, shown in italics under the title.

### 2. How it is used

```yaml title="Inside the block"
keywords:            # (1)!
  - Earth
  - Magic
  - Ranged
usage: Main action   # (2)!
distance: Ranged 10  # (3)!
target: One creature or object
trigger: The target takes damage.   # (4)!
```

1. A list: one keyword per line, each starting with `-`.
2. Draw Steel's action types: `Main action`, `Maneuver`, `Triggered action`,
   `Free triggered action`, `Move action` or `No action`. The card shows a tidy label for
   each.
3. How far it reaches, or the area it covers: `Melee 1`, `Ranged 10`, `3 burst`.
4. Only for triggered actions. It gets its own **Trigger** box above the effects.

### 3. What it does

Each item under `effects:` is one box on the card, drawn top to bottom in the order you
write them. An effect can be plain text, a named effect with a cost, a power roll, or a
mix.

```yaml title="Inside the block"
effects:
  - effect: Each ally within 3 squares of the target gains a +2 bonus to speed until the end of their next turn.   # (1)!
  - name: Malice Boost    # (2)!
    cost: 3 Malice
    effect: Each ally within 3 of a target has their speed increased by 2 until the end of their next turn.
  - roll: Power Roll + Reason    # (3)!
    tier1: You teleport the target up to 4 squares.
    tier2: You teleport the target up to 6 squares.
    tier3: You teleport the target up to 8 squares.
```

1. An effect with only text has no title.
2. With a `name`, the box gets a title. A `cost` is shown after it in brackets:
   **Malice Boost (3 Malice)**.
3. A power roll. `roll` is the heading of the box, and the three tiers are the rows.

An effect can have text **and** tiers together: for example a test that says what to roll,
then what happens at each tier.

```yaml title="Inside the block"
effects:
  - name: Effect
    effect: Targets make a Might test.
    tier1: 3 sonic damage; slide 1; shift 1
    tier2: 6 sonic damage; slide 3; shift 3
    tier3: 8 sonic damage; slide 5; shift 5
```

### 4. Long text and lists

For text that runs over several lines, or has a list in it, start the value with `>-` and
indent the lines under it. Lines that follow each other are joined into one, so put a
**blank line** between paragraphs and before every bullet. A line that starts with `- `
after a blank line is a bullet, as in the example below.

````markdown
```ds-feature
type: feature
feature_type: ability
name: Magma Titan
cost: 9 Essence
flavor: Their body swells with lava, mud, and might, towering over their enemies.
keywords:
  - Earth
  - Fire
  - Magic
  - Ranged
  - Void
usage: Main action
distance: Ranged 10
target: One creature or object
effects:
  - name: Effect
    effect: >-
      Until the start of your next turn, the target has the following benefits:

      - Their size and stability increase by 2, with any size 1 target becoming
      size 3. Each creature who is within the target's new space slides to the
      nearest unoccupied space, ignoring stability. If the target doesn't have
      space to grow, they grow as much as they can and become restrained until
      the effect ends.

      - They have fire immunity 10.

      - Their strikes deal extra fire damage equal to twice your Reason score.

      - When the target force moves a creature or object, the forced movement
      distance gains a +2 bonus.

      - They can use their highest characteristic instead of Might for Might
      power rolls.
  - roll: Power Roll + Reason
    tier1: You teleport the target up to 4 squares.
    tier2: You teleport the target up to 6 squares.
    tier3: You teleport the target up to 8 squares.
  - name: Persistent 2
    effect: The effect lasts until the start of your next turn. Additionally, at the
      start of your turn, the target can spend 2 Recoveries.
```
````

The text in `effect`, the tiers, `flavor`, `trigger`, `keywords`, `distance` and `target` is
**Markdown**, so `**bold**`, `*italic*` and links work.

### 5. An ability inside an effect

An effect can hand out another ability. Put it under `features:`. It is drawn as a smaller
card inside the effect's box.

```yaml title="Inside the block"
effects:
  - name: Aftermath
    effect: The target gains the following trait.
    features:                  # (1)!
      - name: Scorched Ground
        effects:
          - effect: Squares next to the target count as difficult terrain.
```

1. A list of abilities, written exactly like the card itself.

### 6. Or point at the compendium

Instead of writing the ability, the whole block can be a reference to one in your synced
compendium:

````markdown
```ds-feature
scc.v1:mcdm.heroes.v1/feature.ability.fury.level-1/brutal-slam
```
````

The card is looked up each time the note is drawn, so it follows the compendium. A block is
either a reference or the fields above, not both. The code can be written with or without
`scc.v1:`, as a link in double square brackets, or as a vault path starting with `@`. The
easy way to get one is **Insert Draw Steel: compendium reference** (see
[Compendium reference](compendium-reference.md)).

### Putting it together

This is the example `/ds` writes. (`/ds` starts the block with `ds-ft`, the short name. Both
names work.) Copy it with the button in its top-right corner and paste it into a note.

````markdown
```ds-ft
type: feature
feature_type: ability
name: Coverage Strike
cost: 5 Malice
flavor: A sweeping flourish of steel.
keywords:
  - Attack
  - Weapon
usage: Main action
distance: Melee 1
target: One creature
trigger: A creature ends its turn adjacent to the target.
effects:
  - name: Effect
    effect: The primary effect text.
  - roll: Power Roll + Might
    tier1: Tier one outcome.
    tier2: Tier two outcome.
    tier3: Tier three outcome.
    crit: Crit outcome.
  - name: Special
    cost: 2 Malice
    effect: Special clause text.
  - name: Aftermath
    effect: Wrapper text.
    features:
      - type: feature
        feature_type: trait
        name: Inner Feature
        effects:
          - name: Inner Effect
            effect: Inner effect text.
```
````

### Just a power roll

You can use a feature card as a stand-alone power roll. No name is needed beyond what you want
to see in the title:

````markdown
```ds-feature
name: A simple power roll
effects:
  - roll: 2d10 + 5
    tier1: 2 damage
    tier2: 4 damage
    tier3: 7 damage
```
````

![A card called A simple power roll, with the roll "2d10 + 5" and three tier rows: 2 damage at 11 or lower, 4 damage at 12 to 16, and 7 damage at 17 or more](Media/simple_feature_power_roll.png)

---

## Field reference

**Needed?** says whether you have to write the field. The plugin draws whatever you give it.
A field it doesn't know is ignored without a warning, so a misspelled name just shows
nothing.

### The ability

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The title of the card | No | `name: Magma Titan` |
| `type` | Always `feature`. The plugin fills it in, and `/ds` writes it | No | `type: feature` |
| `feature_type` | `ability` or `trait`. The card works this out for itself (see below), so this line is only a label | No | `feature_type: ability` |
| `cost` | Shown at the top right. Also used for villain actions (see below) | No | `cost: 5 Malice` |
| `ability_type` | A second label, such as `Signature Ability`, shown as **Signature** | No | `ability_type: Signature Ability` |
| `flavor` | Italic text under the title | No | `flavor: A sweeping flourish of steel.` |
| `keywords` | A list of keywords, drawn as chips | No | `keywords:` then `- Magic` |
| `usage` | The kind of action: `Main action`, `Maneuver`, `Triggered action`, `Free triggered action`, `Move action`, `No action`. A lone `-` means "none" and shows nothing | No | `usage: Maneuver` |
| `distance` | Range or area | No | `distance: Ranged 5` |
| `target` | Who or what it hits | No | `target: All enemies` |
| `trigger` | What sets off a triggered action. Gets its own **Trigger** box | No | `trigger: The target takes damage.` |
| `effects` | The list of effects ([details](#effects)) | No | |
| `indent` | Moves the card in from the left, 1 to 6 steps | No | `indent: 1` |
| `icon` | An emoji. Only a [Featureblock](featureblock.md) shows it | No | `icon: ⭐️` |
| `metadata` | Extra labels (see below) | No | |

**Ability or trait?** A feature with no keywords, no usage, no distance and no target is
drawn as a trait. Anything else is an ability.

**Villain actions.** In the books, a villain action has `cost: Villain Action 1` (or 2, 3)
and `usage: "-"`. Writing `ability_type: Villain Action 1` with `usage: "-"` works too. The
card is then marked as a villain action, and a statblock can gather these into one band
([Settings → Statblock display](settings.md#statblock-display)).

??? note "What `metadata` can do"
    `metadata` is a group of extra labels: `key: value` lines indented under it (no `-`).
    The card reads a few of them:

    - `level` (for example `level: 3`) adds **Level 3** to the header.
    - `class`, `ancestry` or `kit` (the first one found), plus `subclass`, add a line of
      where the ability comes from, such as "Fury · Berserker". Words joined with
      hyphens are shown with capitals and spaces.

    The compendium fills these in. You rarely need to write them.

### Effects

Each item under `effects:` is one box. All fields are optional. Text in them is Markdown.

| Field | What it is | Example |
|---|---|---|
| `name` | The title of the box | `name: Persistent 2` |
| `cost` | Shown after the name, in brackets | `cost: 3 Malice` |
| `effect` | The text | `effect: The target is slowed (EoT).` |
| `roll` | The heading of the power roll. See [Roll dice on ability cards](rolling.md) for how rolling reads it | `roll: Power Roll + Reason` |
| `tier1` | The result at 11 or lower. Also accepted: `t1` | `tier1: 4 damage` |
| `tier2` | The result at 12 to 16. Also accepted: `t2` | `tier2: 6 damage` |
| `tier3` | The result at 17 or higher. Also accepted: `t3` | `tier3: 9 damage` |
| `crit` | The result on a natural 19 or 20. Also accepted: `critical` | `crit: 9 damage; push 2` |
| `features` | A list of abilities this effect grants | see [step 5](#5-an-ability-inside-an-effect) |

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- A card inside a callout, and as a reference to the compendium.
- Rolling, once you turn it on. See [Roll dice on ability cards](rolling.md).
- Collapsing, printing and PDF export.
- Abilities nested inside other abilities, and inside statblocks and featureblocks.

**Doesn't work yet, or works differently than you might expect**

- **No autocomplete inside this block.** Typing a field name doesn't suggest anything yet.
  Copy the examples on this page.
- **Nothing checks your values.** `usage: Banana` is drawn as written, and a misspelled field
  name is ignored without an error. If a part of the card is missing, check the spelling.
- **`feature_type` doesn't change the card.** Whether it reads as an ability or a trait comes
  from the fields it has.
- **`icon` only shows in a featureblock.** On a card of its own, the icon follows the action
  type.
- **Text with a colon and a space in it needs quotes.** `effect: Spend 2: gain 1` is a
  YAML mistake. Write `effect: "Spend 2: gain 1"`. See [YAML in 5 minutes](yaml-basics.md).
- **A reference can't be mixed with fields.** Either the whole body is a code, or it is the
  fields above.

## See also

- [Roll dice on ability cards](rolling.md)
- [Statblock](statblock.md): abilities inside a creature
- [Featureblock](featureblock.md): a titled group of abilities
- [Customize a monster](customizing-a-monster.md)
- [Settings → Feature display](settings.md#feature-display)
