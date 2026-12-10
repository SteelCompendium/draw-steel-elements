# Roll Dice on Ability Cards

Turn on rolling and every ability card gets a dice button. One click rolls the power roll,
adds your edges, banes and bonuses, and lights up the tier you got.

![Rolling a power roll twice on an ability card: the dice button is pressed, a result appears under the tiers, and the matching tier row is highlighted](Media/feature-roll.gif)

| | |
|---|---|
| **Where it works** | Ability cards ([Feature](Features.md)), the abilities inside a [Statblock](statblock.md), the features inside a [Featureblock](featureblock.md), and the same cards drawn by a [compendium reference](compendium-reference.md) |
| **Turn it on** | **Settings → Draw Steel Elements → Rolling → Enable rolling** (it starts off) |
| **What gets saved** | Nothing. Results are never written to your note |
| **Needs a plugin?** | No. The community Dice Roller plugin is an optional extra |

## Turn rolling on

1. Open **Settings → Draw Steel Elements** and choose **Rolling**.
2. Switch on **Enable rolling**.

Cards that are already open in a note pick up the change straight away.

<!-- SC419-MEDIA: rolling-settings.png | The Rolling settings page: Enable rolling, Roller and Click ability to roll | kind:'settings', page:'Rolling' -->

The Rolling page has three settings:

| Setting | What it does |
|---|---|
| **Enable rolling** | Adds the dice button to rendered ability cards. Off by default |
| **Roller** | **Draw Steel native** (the plugin's own dice) or **Dice Roller plugin** (see [Use the Dice Roller plugin](#use-the-dice-roller-plugin)) |
| **Click ability to roll** | On by default. Clicking a tier row rolls too. The dice button always works, whatever this says |

## Roll an ability

1. Find the power roll on the card. Its header names the roll, for example **Power Roll + Reason**.
2. Click the **dice button** in that header, or click any tier row.
3. The roll strip opens under the tiers and rolls at once.

The result card under the tiers reads, for example, **Tier 2 · 14**, with a line that shows
every number that went into the total:

```text
2d10 [6, 4] = 10, +2 characteristic, +2 edge → 14
```

- The tier row that matches your total is highlighted and the other rows are dimmed. Hover a
  row to read it in words: "Rolled result — 14" on the match, "Not rolled" on the others.
- Press **Reroll** to roll again with the same modifiers. Press **Clear** to remove the
  result and the lit row.
- A natural 19 or 20 is always tier 3. On a main-action power roll it reads
  **Critical! · 22** and adds "Natural 19–20: you gain an additional main action this turn."
  If the ability has a `crit` line, that row lights up too.

<!-- SC419-MEDIA: rolling-result-card.png | An ability card after a roll, with the result card, Reroll and Clear buttons under the lit tier row | kind:'note' (open the card with rolling enabled, then click the dice button) -->

## Add edges, banes and bonuses

The roll strip has a **Roll** button and a **Modifiers** section. Modifiers starts closed.
Its header already tells you what is set, in words (for example "Reason +2, 1 edge"), so
closed never hides anything. Click the header to open it.

| Control | What it does |
|---|---|
| Characteristic stepper (**Might**, **Reason**, …) | Your score, from −5 to +5. It only appears when the roll line names a characteristic |
| **Edges** and **Banes** steppers | How many you have. Two or more counts as a double. Edges and banes cancel each other |
| **Skill applies (+2)** | Adds 2 |
| **Main action — natural 19–20 is a critical hit** | Only for power rolls. Already ticked when the ability's usage is a main action |
| **Reset modifiers** | Puts everything back to its starting state. Greyed out when there is nothing to reset |

A line under the steppers says what your edges and banes do right now: **No edges or banes**,
**Edge +2**, **Bane −2**, **Double edge — tier ↑**, **Double bane — tier ↓** or
**Edges & banes cancel**.

<!-- SC419-MEDIA: rolling-modifiers-open.png | The roll strip with Modifiers open: characteristic stepper, Edges and Banes steppers, the two checkboxes and Reset modifiers | kind:'note' (card with rolling enabled, click the dice button, then open Modifiers) -->

Your last modifiers for each ability are remembered until you close Obsidian. They are never
saved in the note.

### The rules the roller follows

- A roll is 2d10 plus your characteristic and any bonus.
- Tier 1 is 11 or lower, tier 2 is 12–16, tier 3 is 17 or higher.
- One edge is +2 and one bane is −2. A **double** edge or bane shifts the tier up or down
  by one instead.
- Each side is capped at 2 *before* they cancel, so 3 edges and 1 bane is a single edge.
- A natural 19–20 (the two dice added up, before any bonus) is always tier 3, even with a
  double bane.
- Only a natural 19–20 on a **main-action power roll** is a critical hit.

## Make your own card roll

The dice button appears on any effect that has a `roll:` line or tier lines. The text of the
`roll:` line also tells the roller what to offer:

```yaml title="Inside the block"
effects:
  - roll: Power Roll + Reason     # (1)!
    tier1: 4 psychic damage
    tier2: 7 psychic damage
    tier3: 10 psychic damage
```

1. The first of **might**, **agility**, **reason**, **intuition** or **presence** in this
   line becomes the characteristic stepper. With no characteristic, a number at the end
   (`Power Roll + 2`) is added for you as a bonus. If the line has the word **test**
   (`Might test`), it rolls as a test, which can't be a critical hit.

A complete card you can paste into a note:

````markdown
```ds-feature
name: Mind Spike
keywords:
  - Magic
  - Ranged
usage: Main action
distance: Ranged 8
target: One creature
effects:
  - roll: Power Roll + Reason
    tier1: 4 psychic damage
    tier2: 7 psychic damage
    tier3: 10 psychic damage
```
````

The full list of fields is on the [Feature](Features.md) page.

## Use the Dice Roller plugin

If you have the community [Dice Roller](https://github.com/javalent/dice-roller) plugin
installed and enabled, set **Roller** to **Dice Roller plugin**. It then throws the raw
dice, and the result card adds "rolled with Dice Roller". The Draw Steel maths (tiers,
edges, banes, crits) is always done by this plugin. If Dice Roller is missing, switched off
or fails, the next roll quietly uses the built-in dice.

## What works and what doesn't yet

**Works**

- Cards in Reading view and Live Preview.
- Rolling on a [Canvas](canvas-character-sheet.md). Rolling never writes to the note, so a
  read-only card can still roll.
- Statblock abilities, featureblock features, and cards drawn from the compendium.
- Switching the setting on or off while a note is open.

**Doesn't work yet, or works differently than you might expect**

- **Rolling is off until you turn it on.** Cards look the same as before until then.
- **Only power rolls and tests roll.** The roller makes the 2d10 roll and shows the tier. It
  does not roll the damage: read the damage off the lit tier row.
- **Results are not kept.** They live in memory for the session and are gone when you
  restart Obsidian. There is no roll history to scroll back through.
- **Your characteristic is typed in by hand.** Cards don't know who is rolling, so set the
  stepper to your score.
- **A named characteristic wins over a number.** If the roll line has both
  (`Power Roll + Reason + 2`), only the characteristic stepper is offered; add the extra 2
  to the stepper, or tick **Skill applies (+2)** if it is a skill.
- **Only the first characteristic is used.** `Power Roll + Might or Agility` offers
  **Might**.
- **Click ability to roll is a setting.** With it off, only the dice button rolls.

## See also

- [Settings → Rolling](settings.md#rolling): the three settings
- [Feature](Features.md): writing an ability card
- [Statblock](statblock.md): abilities inside a creature
