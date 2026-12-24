# Statblock

Put a monster, a villain or an NPC in your notes as a proper Draw Steel statblock: header,
stats, characteristics, abilities and villain actions, all laid out for use at the table.

| | |
|---|---|
| **Block name** | `ds-statblock`. The shorter name that does the same thing: `ds-sb` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Statblock** |
| **Where your changes go** | Nowhere. The card only shows what the block says |
| **Needs the compendium?** | Only if you point it at an official creature ([Compendium reference](compendium-reference.md)) |

<div class="grid cards" markdown>

-   **[Use it in a note](#use-it-in-a-note)**

    What is on the card, and what you can do with it.

-   **[Set it up](#set-up-a-statblock)**

    Write a creature, or point at one in the compendium.

-   **[Field reference](#field-reference)**

    Every line the block understands, in tables.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

Want to start from an official monster and change it? Follow
[Customize a monster](customizing-a-monster.md).

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `stat` and pick **Statblock**. (Or open the
   command palette, ++ctrl+p++ / ++cmd+p++, and run **Insert Draw Steel: Statblock**.)
3. Switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a Mac).

You get a finished example creature, the Human Bandit Chief. Change the words, then look
again.

## Use it in a note

![A statblock for the Human Bandit Chief: the header with name, keywords, level and EV, a row of Size, Speed, Stamina, Stability and Free Strike, the characteristics, a list of ability cards, and a Villain Actions band at the bottom](Media/statblock.png)

From top to bottom:

1. **The header.** A small label (**Monster**), the **name**, the **keywords** under it,
   the **Level** at the top right, then the creature's organization and role (for example
   **Leader**, or **Horde Controller**), and its **EV**.
2. **Five stat boxes:** Size, Speed, Stamina, Stability and Free Strike.
3. **Immunity, Weakness and Movement.** A creature with a `with_captain` line also gets a
   **With Captain** box, and one with `skills` gets a **Skills** box.
4. **The five characteristics:** Might, Agility, Reason, Intuition and Presence.
5. **The abilities and traits.** Each is a card like the [ability card](Features.md). A
   villain action is marked **Villain Action 1**, **2** or **3**.

### Roll an ability

Turn on rolling in the settings and every power roll on the card gets a dice button. See
[Roll dice on ability cards](rolling.md).

### Keep the header in view

As you scroll down a long statblock, a slim bar with the creature's name, role and key stats
pins itself to the top of the pane once the real header has scrolled away. It appears only on
screen: never in print, in a PDF, or on a Canvas. You can turn it off, and choose whether it
carries a second line of stats, in
[Settings → Statblock display](settings.md#statblock-display).

### Fold it up

Hover the card and use the small panel at its top-right corner to collapse it to one line:
"Statblock: Human Bandit Chief". See
[The element menu, and collapsing a block](common-element-fields.md).

### Change how it looks

How a statblock is laid out is a setting, not something you write into the block: ability
cards or a flat list, comfortable or compact, one column or two, how the keyword band and the
characteristics are drawn, and whether villain actions get their own band. There are three
one-click presets. See [Style your statblocks](styling-statblocks.md) or
[Settings → Statblock display](settings.md#statblock-display).

---

## Set up a statblock

!!! tip "Never written YAML before?"
    The text inside the block is called **YAML**. You only need three rules for this page:

    1. Each line is a **name, a colon, a space, and a value**: `stamina: 120`.
    2. A line starting with **`-`** begins a new item in a list (a new keyword, a new
       ability).
    3. **Indentation matters.** Lines pushed in by the same number of spaces belong
       together. Copy an existing creature and change it, rather than typing one from
       scratch.

    The longer version, with pictures: [YAML in 5 minutes](yaml-basics.md).

The plugin draws whatever you give it. A line you leave out shows a placeholder instead of an
error, so you can start small and fill the creature in as you go.

### 1. Who it is

```yaml title="Inside the block"
name: Human Bandit Chief   # (1)!
level: 3
organization: Leader       # (2)!
role: ""                   # (3)!
keywords:                  # (4)!
  - Human
  - Humanoid
ev: "20"                   # (5)!
```

1. The creature's name, shown as the title.
2. Minion, Horde, Platoon, Elite, Solo, Leader, Champion, Companion or Retainer. It is shown before the role.
3. Ambusher, Artillery, Brute, Controller, Defender, Harrier, Hexer, Mount or Support.
   Leaders and Solos usually leave it empty (`""`). The header then reads just "Leader".
4. A list, one keyword per line, each starting with `-`. They are shown under the name.
5. The Encounter Value. Quotes are optional here.

### 2. The numbers

```yaml title="Inside the block"
size: 1M          # (1)!
speed: 5
stamina: "120"    # (2)!
stability: 2
free_strike: 5
```

1. A size such as `1T`, `1S`, `1M`, `1L` or `2`.
2. Quotes are optional here too: `stamina: 120` works.

### 3. Immunities, weaknesses and movement

```yaml title="Inside the block"
immunities:        # (1)!
  - Corruption 4
  - psychic 4
weaknesses:
  - holy 5
movement: climb, fly    # (2)!
with_captain: +1 bonus to Stamina    # (3)!
skills:                 # (4)!
  - Alertness
```

1. Lists, like `keywords`. Each entry is shown as you write it.
2. Written as one line of text.
3. For minions: what each minion gains while a captain leads the squad. It gets its own
   **With Captain** box.
4. A list. Companions use it. It gets its own **Skills** box.

Anything you leave out shows as **-** in its box.

### 4. The characteristics

```yaml title="Inside the block"
might: 2
agility: 3
reason: 2
intuition: 3
presence: 2
```

Numbers, positive or negative. `2`, `+2` and `"+2"` mean the same thing. They are drawn
as +2, +3 and so on. A missing one shows **N/A**.

### 5. The abilities and traits

Everything the creature can do goes in a list called `features`. Each item is written exactly
like an [ability card](Features.md), so look there for every field.

```yaml title="Inside the block"
features:
  - name: Kneel, Peasant!     # (1)!
    keywords:
      - Melee
    usage: Maneuver
    distance: Melee 1
    target: One enemy
    effects:
      - roll: Power Roll + 2
        tier1: Push 1; M < 1 prone
        tier2: Push 2; M < 2 prone
        tier3: Push 4; M < 3 prone
  - name: End Effect          # (2)!
    effects:
      - effect: At the end of each of their turns, the bandit chief can take 5 damage to end one effect on them that can be ended by a saving throw.
```

1. A feature with keywords, a usage, a distance or a target is an **ability**.
2. A feature with none of those is a **trait**.

### 6. Or point at the compendium { #use-a-creature-from-the-compendium }

Instead of writing the creature, the whole block can be a reference to one in your
[synced compendium](compendium-sync.md):

````markdown
```ds-statblock
scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker
```
````

The card is looked up every time the note is drawn, so it always shows the version you last
synced. The code can be written with or without `scc.v1:`, as a link in double square brackets
(<code>&#91;&#91;Goblin Stinker&#93;&#93;</code>), or as a vault path starting with `@`. A block is either a
reference or the fields above, not both.

The easy way to get a code is **Insert Draw Steel: compendium reference**. For a creature it
writes a `ds-sb` block with the code in it. See [Compendium reference](compendium-reference.md).
To get an editable copy of a creature instead, use **Insert Draw Steel: compendium block
(snapshot)**, then follow [Customize a monster](customizing-a-monster.md).

### Putting it together

This is the example `/ds` writes. (`/ds` starts the block with `ds-sb`, the short name. Both
names work.) Copy it with the button in its top-right corner and paste it into a note.

````markdown
```ds-sb
type: statblock
name: Human Bandit Chief
level: 3
organization: Leader
role: ""
keywords:
  - Human
  - Humanoid
ev: "20"
stamina: "120"
immunities:
  - Corruption 4
  - psychic 4
speed: 5
size: 1M
stability: 2
free_strike: 5
might: 2
agility: 3
reason: 2
intuition: 3
presence: 2
features:
  - type: feature
    feature_type: ability
    name: Whip and Magic Longsword
    icon: 🗡
    ability_type: Signature Ability
    keywords:
      - Magic
      - Melee
      - Strike
      - Weapon
    usage: Main action
    distance: Melee 2
    target: Two enemies or objects
    effects:
      - roll: Power Roll + 2
        tier1: 8 damage; pull 1
        tier2: 12 damage; pull 2
        tier3: 15 damage; pull 3
      - name: Effect
        effect: Any target who is adjacent to the bandit chief after the power roll is
          resolved takes 3 corruption damage.
      - cost: 2 Malice
        effect: This ability targets one additional target.
  - type: feature
    feature_type: ability
    name: Kneel, Peasant!
    icon: 🗡
    keywords:
      - Melee
    usage: Maneuver
    distance: Melee 1
    target: One enemy
    effects:
      - roll: Power Roll + 2
        tier1: Push 1; M < 1 prone
        tier2: Push 2; M < 2 prone
        tier3: Push 4; M < 3 prone
      - cost: 2 Malice
        effect: The ability takes the Area keyword, loses the Melee keyword, and is a 1
          burst that targets each enemy in the area.
  - type: feature
    feature_type: ability
    name: Bloodstones
    icon: ❗️
    keywords:
      - Magic
    usage: Triggered action
    distance: Self
    target: Self
    trigger: The bandit chief makes a power roll.
    effects:
      - name: Effect
        effect: The bandit chief takes 5 corruption damage and increases the outcome of
          the power roll by one tier. This damage can't be reduced in any way.
  - type: feature
    feature_type: trait
    name: End Effect
    icon: ⭐️
    effects:
      - effect: At the end of each of their turns, the bandit chief can take 5 damage to
          end one effect on them that can be ended by a saving throw. This
          damage can't be reduced in any way.
  - type: feature
    feature_type: trait
    name: Supernatural Insight
    icon: ⭐️
    effects:
      - effect: The bandit chief ignores concealment if it's granted by a supernatural
          effect.
  - type: feature
    feature_type: ability
    name: Shoot!
    icon: ☠️
    ability_type: Villain Action 1
    keywords:
      - Area
    usage: "-"
    distance: 10 burst
    target: Each artillery ally in the area
    effects:
      - name: Effect
        effect: Each target makes a ranged free strike.
  - type: feature
    feature_type: ability
    name: Form Up!
    icon: ☠️
    ability_type: Villain Action 2
    keywords:
      - Area
    usage: "-"
    distance: 10 burst
    target: Each ally in the area
    effects:
      - name: Effect
        effect: Each target shifts up to their speed. Additionally, until the end of the
          encounter, while the bandit chief or any ally is adjacent to a target,
          they have damage immunity 2.
  - type: feature
    feature_type: ability
    name: Lead From the Front
    icon: ☠️
    ability_type: Villain Action 3
    keywords:
      - "-"
    usage: "-"
    distance: Self
    target: Self
    effects:
      - name: Effect
        effect: The bandit chief shifts up to 10 squares regardless of their speed.
          During or after this movement, they can use their Whip and Magic
          Longsword against up to four targets. Additionally, one ally adjacent
          to each target can make a free strike against that target.
```
````

---

## Field reference

**Needed?** says whether you have to write the field. **Recommended** means the card shows a
placeholder without it (the placeholder is in the table). Nothing here is checked: the card
draws what you give it. A field the plugin doesn't know is ignored without a warning, so a
misspelled name just shows nothing.

### The creature

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The creature's name. Missing: **Unnamed Creature** | Recommended | `name: Goblin Stinker` |
| `type` | Always `statblock`. The plugin fills it in, and `/ds` writes it | No | `type: statblock` |
| `level` | The creature's level. Missing: **Level N/A** | Recommended | `level: 3` |
| `organization` | Minion, Horde, Platoon, Elite, Solo, Leader, Champion, Companion or Retainer. Shown before the role | Recommended | `organization: Horde` |
| `role` | Ambusher, Artillery, Brute, Controller, Defender, Harrier, Hexer, Mount or Support. May be `""`. With neither role nor organization the header says **No Role** | Recommended | `role: Controller` |
| `keywords` | A list of keywords, shown under the name | Recommended | `keywords:` then `- Goblin` |
| `ev` | Encounter Value. Missing: **EV N/A**. An empty `ev: ""` hides the EV chip | Recommended | `ev: "6"` |
| `stamina` | The creature's maximum Stamina. Missing: **-** | Recommended | `stamina: "12"` |
| `size` | Size category, such as `1M` for Medium. Missing: **-** | Recommended | `size: 1S` |
| `speed` | Movement speed. Missing: **-** | Recommended | `speed: 5` |
| `stability` | Stability. Missing: **-** | Recommended | `stability: 0` |
| `free_strike` | The free strike value. Missing: **-** | Recommended | `free_strike: 2` |
| `might`, `agility`, `reason`, `intuition`, `presence` | The five characteristics. Missing: **N/A** | Recommended | `might: -2` |
| `immunities` | A list of immunities. Missing: **-** | No | `immunities:` then `- Magic 2` |
| `weaknesses` | A list of weaknesses. Missing: **-** | No | `weaknesses:` then `- holy 1` |
| `movement` | Movement types, as text. Missing: **-** | No | `movement: climb, fly, swim` |
| `with_captain` | What minions gain with a captain. Adds a **With Captain** box | No | `with_captain: +1 bonus to Stamina` |
| `skills` | A list of skills. Adds a **Skills** box | No | `skills:` then `- Alertness` |
| `features` | The abilities and traits ([how to write them](Features.md#field-reference)) | No | |

Every block can also start collapsed (`collapsed: true`) or refuse to collapse
(`collapsible: false`), and `prefs:` can pin one block's look. Both are explained in
[The element menu, and collapsing a block](common-element-fields.md) and
[Per-block overrides, print and narrow panes](advanced-usage.md).

??? note "Older blocks: `roles` and `ancestry`"
    Statblocks written before 7.0.0 used `roles:` (a list) and `ancestry:` (a list) instead
    of `role`, `organization` and `keywords`. They still draw, sorted into the new fields the
    way the compendium's own reader sorts them. Each one writes a deprecation warning to
    Obsidian's developer console, and it is ignored for any part where the new key is also
    present. Support for `roles` and `ancestry` is removed in 8.0.0. The
    [migration guide](migrating-to-7.md) has the conversion rule and a worked example.

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- A statblock inside a callout, and as a reference to the compendium.
- Rolling on the abilities, once you turn it on. See
  [Roll dice on ability cards](rolling.md).
- Collapsing, printing and PDF export.
- A statblock on a [Canvas](canvas-character-sheet.md). It draws; the pinned header is off
  there.
- The [initiative tracker](initiative-tracker.md) can read a creature's name and Stamina from
  a statblock you point it at.

**Doesn't work yet, or works differently than you might expect**

- **No autocomplete inside this block.** Typing a field name doesn't suggest anything yet.
  Copy the examples on this page.
- **Nothing checks your values.** `organization: Banana` is drawn as written, and a
  misspelled field name is ignored without an error. If part of the card is missing, check
  the spelling.
- **A role the plugin doesn't know is drawn without a role icon.** The nine roles above, and
  Leader, Solo and Minion in `organization`, get an icon. Anything else (a homebrew role)
  draws fine and just has no icon.
- **A reference can't be edited.** To change an official creature, take a snapshot instead.
  See [Customize a monster](customizing-a-monster.md).
- **A statblock you write yourself says "Monster"** in its header label. One from the
  compendium (or a snapshot of one) says **Companion**, **Retainer** or **Summon** where
  that fits.
- **A mistake in the YAML shows an error card**, titled "Statblock: failed to render", with
  the reason under it, instead of the creature. See [YAML in 5 minutes](yaml-basics.md).

## See also

- [Customize a monster](customizing-a-monster.md): the homebrew loop
- [Ability card](Features.md): every field of an ability
- [Compendium reference](compendium-reference.md): official creatures in your notes
- [Run an encounter](running-an-encounter.md): use creatures in the initiative tracker
- [Style your statblocks](styling-statblocks.md)
