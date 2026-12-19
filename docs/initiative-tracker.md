# Initiative Tracker

Run a fight at the table. The initiative tracker keeps turn order, Stamina, conditions,
minion squads and Malice for you, and saves every change back into your note.

![The initiative tracker in use: the encounter is named, two heroes are marked as having acted, Malice goes up by two, a Malice gain is logged, and the round advances](Media/initiative-tracker.gif)

| | |
|---|---|
| **Block name** | `ds-initiative`. Shorter names that do the same thing: `ds-it`, `ds-init`, `ds-initiative-tracker` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Initiative tracker** |
| **Where your changes go** | Into the block itself. Close the note, come back tomorrow, and the fight is where you left it |
| **Needs the compendium?** | Only if you pull monsters from it ([Sync the compendium](compendium-sync.md), [Compendium reference](compendium-reference.md)) |

<div class="grid cards" markdown>

-   **[Use it at the table](#use-it-at-the-table)**

    Turns, Stamina, conditions, minion squads, Malice and rounds.

-   **[Set up an encounter](#set-up-an-encounter)**

    Put in your heroes and your monsters, one step at a time.

-   **[Field reference](#field-reference)**

    Every line the block understands, in tables.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

Want the whole thing in order, from an empty note to the last round? Follow
[Run an encounter](running-an-encounter.md).

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `init` and pick **Initiative tracker**.
   (Or open the command palette, ++ctrl+p++ / ++cmd+p++, and run
   **Insert Draw Steel: Initiative tracker**.)
3. Switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a Mac).

You now have a working example fight with two heroes and a group of monsters. Click
around: nothing you do can break it. When you're ready to put in your own party, go to
[Set up an encounter](#set-up-an-encounter).

---

## Use it at the table

![An initiative tracker with a title, two heroes, the Malice bar, and an enemy group of four orcs and a troll](Media/initiative-tracker.png)

From top to bottom:

1. **The title** of the encounter.
2. **Heroes**. The round counter and the **Advance round** button sit on the same line as
   the "Heroes" heading.
3. **The Malice bar**: the Malice pool, its log, and a quick-add.
4. **Enemy groups**. Each group lists its creatures as a grid of small cells. Click a cell
   to open that creature's details above the grid.

Every hero, and every creature you open, has the same row:

- a **portrait** on the left (a hero's portrait is also its turn button);
- the **name**, with a small **+** button under it for conditions, and a small **book**
  button after it when the hero or creature comes from a statblock
  ([Open a statblock](#open-a-statblock));
- **four small action buttons** in the row's top-right corner;
- a **Stamina bar**, with the Stamina number (for example **80 / 80**) at its right end.

!!! info "The fight is saved in your note"
    The tracker writes its state (Stamina, conditions, turns, Malice, the round) back into
    the block's text. Close Obsidian and reopen it, or open the note on another device that
    syncs your vault, and the fight is exactly where you left it.

Clicking a creature shows its details. That choice is remembered until you restart Obsidian
and is never written into your note.

### Mark who has acted

Each hero and each enemy group has a **turn mark**:

- an **empty ring** means *has not acted yet*;
- a **solid seal with a diamond on it** means *has acted*;
- while you hover over it, the mark shows a **faded seal**, a preview of what a click does.

The shapes are different, so you can tell them apart without relying on color.

- **Heroes**: click the hero's **portrait**. The mark sits in the portrait's lower-right corner.
- **Enemy groups**: an enemy group has no portrait, so click the **ring next to the group's
  name**.

If you turn portraits off (**Settings → Draw Steel Elements → Appearance → Initiative
portraits**), there is no picture to click: each hero gets the same ring next to its name
instead.

### Change Stamina (damage, healing, temporary Stamina)

**Click the Stamina number** at the right end of a hero's row. For a creature, either
**double-click its cell** in the group's grid, or click the cell once and then click the
Stamina number in the details row that opens.

![The Stamina window for Frodo Baggins: an Apply box with Damage and Healing buttons on the left, the Stamina and Temporary Stamina steppers in the middle, Kill and Full Heal on the right, Reset at the bottom left and the apply button at the bottom right](Media/initiative-tracker-stamina-modal.png)

The window has three parts. **Nothing is saved until you press the button in the
bottom-right corner.** That button's label tells you what it will do (for example
"Lose 7 Stamina"); while nothing has changed it reads **No Stamina Change**. **Reset**
(bottom left) undoes what you've set up so far, and closing the window saves nothing.

**To apply damage or healing:**

1. Type the amount in the **Apply** box.
2. Click **Damage** or **Healing**. Damage uses up temporary Stamina first, then Stamina.
3. Press the bottom-right button.

**To set a number directly:** use the **−** and **+** buttons beside the Stamina value (one
point at a time), or type a new value into the box. **Temporary Stamina** has its own **−**
and **+** and its own box underneath.

**Quick buttons** on the right:

| Button | What it does |
|---|---|
| **Kill** | Creatures: sets Stamina to 0. Heroes: sets Stamina to minus half their maximum. Removes all temporary Stamina. |
| **Full Heal** | Sets Stamina back to the maximum and removes all temporary Stamina. |
| **Heal Recovery Value** (heroes) | Heals one third of the hero's maximum Stamina. The tracker does not keep count of a hero's Recoveries, so this spends none. The first time you press it in a Stamina window, it asks you to confirm that; **Cancel** (or ++escape++) changes nothing. |
| **Spend Recovery** (creatures) | Always greyed out: creatures have no Recoveries in Draw Steel. Hover it to see the reason. |

### When a creature has no Stamina number

Some statblocks don't carry a number. A beastheart companion's Stamina says `= yours` and a
summoner champion's says `SPECIAL`: either one has the same maximum as the hero it belongs
to, which the statblock can't know. The tracker never guesses (and never shows `NaN`). Put
that statblock under **heroes**, and its row reads **Stamina not set: statblock says "= yours"**:

- The turn mark, conditions and actions still work.
- The Stamina bar is empty and grey, and there is no Stamina number to click.
- **Set max Stamina** asks for a whole number above 0 and writes `max_stamina:` onto that
  entry in your note. Nothing is asked until you press it. On a Canvas, where the note can't
  be edited, the badge shows without the button.
- Or type it yourself: add `max_stamina: 40` to the entry. A number you write always wins
  over the statblock.

A `max_stamina` you wrote that isn't a whole number above 0 (`0`, `-3`, `60.5`, `lots`) is
the same row, and the badge quotes what you wrote: **Stamina not set: max_stamina says
"0"**. Your own line stays in the note until you set a real number. A number in quotes
(`"60"`) or in scientific form (`1e3`) is fine: it is read as 60 and 1000.

A minion statblock may write its Stamina as `5 | 5` or `6 | 6 | 6`, one number for each
minion that its cost summons. The tracker reads that as `5` or `6` **per minion**, so a squad
of three minions written `6 | 6 | 6` has a pool of 18.

### Minion squads

A minion squad shares **one Stamina pool** for the whole squad. To change it, double-click
any minion's cell, or open a minion and click the pool's Stamina number. The **Minion
Stamina Pool** window opens.

![The Minion Stamina Pool window for the Skeleton Horde: the pool's Stamina, an "Apply … damage to … minions" row, and a checkbox for each skeleton](Media/minion-stamina-pool-modal.png)

It works like the ordinary Stamina window, with one extra job: when damage takes the pool
past the point where a minion dies, it tells you how many die and asks **which ones**,
with a checkbox per minion. It has some guardrails to help you follow the minion rules,
but it is not strict, and you can override it.

- **Overkill**: damage greater than what the squad has left kills every minion still
  standing.
- **Dead minions stay dead.** Healing can't raise the pool above what the living minions
  are worth. If you try, the window tells you the limit instead of applying the heal.
- **Several squads in one group**: the window's title names the squad you opened, for
  example "Wolves - Dire Wolf - Minion Stamina Pool". Squads of the same creature are
  numbered top to bottom: "River - Flow of the River (squad 1) - Minion Stamina Pool", then
  "(squad 2)".

### Captains

A squad can have a **captain** (see [Minion squads and captains](#4-minion-squads-and-captains)
to set one up). The captain's cell shows a **crown badge** and a heavier frame, and it is
moved to the front of the squad. When the captain drops to 0 Stamina, the tracker says
**"Captain down"**: in the rules, that's the moment a replacement can step in.

**To change the captain:** open a creature (click its cell), then click the badge beside its
name.

- The current captain's badge reads **Captain**. Clicking it relieves them. They stay in the
  group as an ordinary creature (`squad_role: attached`).
- Any other creature that isn't a minion shows **Make captain**. Clicking it promotes that
  creature. If the group has more than one squad, the badge names the squad.
- **Captain? 2 squads** (or **Captain down? 2 squads**, or a higher number) means the note
  doesn't say which of the squads with that name this captain leads, as in notes written by
  earlier versions. The captain leads all of those squads, as before, until you pick one with
  the buttons beside the badge, such as **Lead only Flow of the River (squad 1)**. If you
  relieve this captain, or make someone else captain of one of those squads, this captain
  no longer leads any of them. The badge shows a Stamina bonus (below) only when all of
  those squads have the same one.
- Minions can never be captain: the rules require a creature that isn't a minion.

**The "With Captain" Stamina bonus.** In Draw Steel, "while a minion squad has a captain,
each minion in the squad gains the benefits noted at the 'With Captain' entry on their stat
block". When that benefit is extra Stamina, the tracker adds it for you:

- With a captain in place and standing, each minion is worth its base Stamina **plus the
  bonus**, so the pool is bigger. With no captain, or a captain who is down or relieved,
  the pool is the normal size.
- The pool's numbers already include the bonus. The captain's badge explains it: while the
  bonus is active it reads **Captain +N Sta** (the crown is only a second hint, never the
  only one).
- The bonus switches on or off only when something changes: a captain is promoted or
  relieved, the captain drops to 0, or a downed captain is healed back above 0. Each time,
  the pool's current and maximum Stamina both move by the bonus times the number of minions
  still alive. Promoting and then relieving a captain, with no deaths in between, cancels
  out. The pool never goes below 0, and minion deaths on their own never shrink the pool's
  maximum.
- Where the number comes from is covered under
  [Minion squads and captains](#4-minion-squads-and-captains) in the setup half.

### Creatures that belong to a hero

A beastheart companion, a summoner champion, a retainer, a summon or a summoner's minion is
played by a hero's player, so it can't be an **enemy**. If a statblock like that is listed
under **enemy_groups**, its row shows its name, its [statblock button](#open-a-statblock)
and a message instead of any Stamina, turn or condition controls. For example: *Wolf is a
beastheart companion. It belongs to a hero, so it can't be an enemy. Move it under heroes.*

- Only that creature's row is refused. The rest of the encounter works as usual, and so does
  the rest of its group: in a minion squad, the squad's other minions and its captain keep
  running without it.
- Nothing in the refused entry is changed. Not by its row, and not by **Advance round**,
  **Reset turns** or **Reset encounter state** either.
- The statblock's compendium code decides which side it is on (`monster.companion.`,
  `monster.champion.`, `monster.retainer.`, `monster.summon.` and `monster.minion.summoner.`
  are the hero side). The Rival Summoner and its own summons are enemies. A statblock you
  wrote inline in your note has no code and isn't checked.
- A companion, champion, retainer or summon can go under **heroes**. **A summoner minion
  doesn't belong under heroes:** a squad can only live in an enemy group, and heroes are
  single characters, so it would be drawn as one creature with one minion's Stamina.
- **A summoner minion is an enemy when you give it its own `max_stamina:`.** The Summoner book
  lets a Director turn a summoner's minions into enemies, and that conversion always sets a new
  Stamina. A summoner minion in an enemy group whose entry has a `max_stamina:` line (a whole
  number above 0) is tracked like any enemy minion: that number is each minion's Stamina, the
  squad's pool is that number times `amount`, and a captain's bonus works as usual. Without
  that line, or with one that means "not set" (`0`, a negative number, a decimal, text), the
  row says so. This applies to summoner minions only (this includes a retainer's summoner
  minions): a companion, champion, retainer or summon with a `max_stamina:` is still refused. The encounter builder never writes
  `max_stamina:` for these, so it still leaves them out.

### Open a statblock

When a hero or creature comes from a `statblock:` line
([how to write one](#3-monsters-from-the-compendium-or-from-your-own-notes)), a small book
button sits after its name: on each hero's row, and on the row of the creature you open
from a group's grid (the grid's cells have no button). Click it to open that statblock's
note in a new tab, for example to look up an ability. The tracker stays open in its own tab.
The modifier shortcuts work as they do on an Obsidian link; only a plain click differs,
opening a new tab instead of the current one:

| Click | Opens in |
|---|---|
| Plain click | A new tab |
| ++ctrl++ / ++cmd++ + click, or middle-click | A new tab (the same as a plain click) |
| ++ctrl+alt++ / ++cmd+alt++ + click | A split beside the current one |
| ++ctrl+alt+shift++ / ++cmd+alt+shift++ + click | A new window |

- The Stamina window (click a Stamina number, or double-click a creature) has an **Open
  statblock** button at the bottom too, and so does a minion squad's Stamina pool window,
  where it opens the minions' statblock (the captain has its own button on its row).
  **Open statblock** closes the window like ++escape++ does: an amount you typed but did
  not apply is dropped.
- If the statblock's note was deleted after the tracker loaded, a message says so and
  nothing is opened. A Stamina window stays open, with anything you typed in it.
- Opening a statblock changes nothing in your note. It works on a Canvas too.
- A hero or creature with no `statblock:` line has no book button, and neither has one whose
  statblock is written out in the block itself instead of naming a note.

### Tick off actions as they're used

The four small buttons in the top-right corner of every hero and creature row are an
**action checklist**. From left to right: **Main** (crossed swords), **Maneuver** (a
wrench), **Move** (footprints) and **Triggered** (a lightning bolt). Hover a button to see
its name. Click one when that actor uses the action; click again to undo.

- **Advance round** and **Reset turns (this round)** both clear all four buttons for every
  actor. Marking someone's turn as done does not clear them.
- **Triggered** is a once-per-round action (a creature gets at most one triggered action
  each round), so leave it ticked until the round ends.
- The checklist is only a memory aid. Nothing else in the tracker reads it.

**Minion squads share one checklist.** In the rules, "each minion can take only a move
action and a main action, a move action and a maneuver, or two move actions". So an open
minion shows one checklist for the whole squad: **Move**, then **Main**, **Maneuver** and
**Second move** (only one of these three can be on at a time; pressing one releases the
others), then **Triggered** (minions can still make opportunity attacks). A group with
several squads gets one checklist per squad. A captain, and any other creature travelling
with the squad, keeps the ordinary four-button checklist: "a captain … isn't limited in
their action options as minions are".

### Conditions

Click the **+** under a hero's or creature's name to open the **Conditions** window. It
lists only the conditions that are active right now.

![Adding the Bleeding condition to a hero: open the Conditions window, type "Ble", press Enter, close the window, and the condition's icon appears on the hero's row](Media/initiative-tracker-conditions.gif)

**Add a condition**

1. Click **+ Add condition**, or just start typing a condition's name.
2. Type to narrow the list, then pick one with ↑ / ↓ and ++enter++, or click it.
3. Not in the list (a homebrew condition, say)? The last row is always
   **Add custom: …**, which adds whatever you typed.

The search box stays open, so you can add several in a row.

![The Conditions window with its search list open: Bleeding, Dazed, Frightened, Grabbed, Prone, Restrained, Slowed and Taunted](Media/initiative-tracker-add-conditions.png)

**Change how a condition looks or how long it lasts**

Click the **cog** on a condition's row. An editor opens underneath it with four settings.
Changes apply straight away; there is no Save button.

- **Icon**: pick a suggested icon, or search Obsidian's icons by name. This works for
  standard and custom conditions. **Default** puts the original icon back (custom
  conditions default to a dashed circle).
- **Duration**: End of Turn, Save Ends, End of Encounter, or Until Removed (the default).
- **Color**: pick a swatch (Red, Amber, Green, Blue or Purple; hover one to see its name,
  and a check mark shows which is selected), or use the eyedropper for any color.
  **Default** removes the color. A color you typed into the note yourself shows as the
  selected custom color, and the eyedropper opens at it.
- **Effect**: an animated effect on the condition's icon.

Your choices apply only to that condition on that hero or creature, and are saved in the
note.

**Remove a condition**

- In the window: click the **trash can** on its row.
- Faster: click the condition's icon **on the tracker row itself**. Each icon there is a
  remove button, so you don't need to open anything.

When you're done, click **Done** or close the window. Everything was already applied as you
went.

### Malice

The Malice controls sit in one bar between the heroes and the enemy groups: the pool and
its log on the left, the quick-add on the right. The log opens full-width under the bar. In
a narrow pane (a split view, for example) the bar stacks into a single column.

- **The pool**: a **−** and **+** on either side of the current value. Malice never goes
  below 0, so **−** is greyed out at 0.
- **Quick-add**: for a one-off gain or spend, type an amount and a label (for example
  `3` and `Feytouched`) and click **Add**, or press ++enter++ in either box. Use a negative
  amount to spend. This also adds a line to the log.
- **The log**: click **Malice log · N entries** to open a list of every gain and spend.

??? note "How the log reads, and why it can differ from the pool"
    - Each line reads `R<round>: <amount> — <label>`, for example `R2: +3 — Feytouched`.
    - The amount is what the pool **actually** did. If the pool stopped at 0, the line also
      shows what was asked for. From Malice 2, a quick-add of −5 reads
      `R2: -2 — Spend (-5, capped at 0)`. From 0, a negative round gain of −3 reads
      `R3: 0 — Round gain (-3, capped at 0)` (a change of zero reads `0`, not `+0`).
    - The **−** / **+** buttons change Malice without adding a log line, so the log is not
      a running total.
    - The log keeps the 50 most recent entries; older ones drop off.
    - A printed tracker always shows the log open.

??? note "If Add does nothing"
    Amounts must be whole numbers. Nothing is added when the amount is missing
    ("Amount required"), isn't a whole number such as `1.5` or `1e2` ("Whole numbers only"),
    is zero ("Not zero"), or the label is empty ("Label required"). The box with the problem
    is focused and gets a heavier edge, and the reason shows in the box and on a line under
    the row until you start typing.

You can also have Malice go up by itself every round: see [Malice](#5-malice) in the setup
half.

### End a round, or fix a mistake mid-round

There are two different controls. They are **not** interchangeable.

| | **Advance round** | **Reset turns (this round)** |
|---|---|---|
| Where | The button next to the "Heroes" heading (in a narrow pane it wraps onto the next line) | The tracker's menu: hover the tracker and use the small panel of icon buttons above its top-right corner (a circular-arrow icon) |
| Clears every turn mark and action checklist | Yes | Yes |
| Moves the round counter on | Yes | No |
| Adds the per-round Malice | Yes, if you set one up (hover the button to see how much) | No |
| Use it when | The round has really ended | You mis-clicked, or want to replay the current round from the top |

**Reset turns** asks no question; a short notice confirms it happened.

### Start the encounter over

In the tracker's menu (the same icon panel), choose **Reset encounter state** (an eraser
icon) and confirm.

!!! warning "This can't be undone"
    Resetting clears every Stamina change, condition, turn mark and the Malice pool. The
    encounter's title is kept.

The menu's items don't appear where the tracker can't save, such as on a
[Canvas](canvas-character-sheet.md).

### Name the encounter

Click the title at the top (or Tab to it and press ++enter++), type a name, and press
++enter++ or click anywhere else to save. ++escape++ leaves it as it was. Clearing the box
removes the title.

- With no title, the tracker shows a quiet **Untitled encounter** prompt in that spot. It's
  on screen only and never prints.
- The title also shows when the tracker is [collapsed](common-element-fields.md) to one line.
- Resetting the encounter never clears the title.
- Where the tracker can't save (on a Canvas, for example) the title is plain text, or absent
  if there isn't one.

---

## Set up an encounter

Everything you saw above comes from a few lines of text inside the block. Switch to
**Editing view** to change them, and back to **Reading view** to see the result. While you
type, Obsidian suggests the fields this block accepts (see
[Autocomplete inside a block](writing-blocks.md#autocomplete-inside-a-block)).

!!! tip "Never written YAML before?"
    The text inside the block is called **YAML**. You only need three rules for this page:

    1. Each line is a **name, a colon, a space, and a value**: `max_stamina: 60`.
    2. A line starting with **`-`** begins a new item in a list (a new hero, a new
       creature).
    3. **Indentation matters.** Lines pushed in by the same number of spaces belong
       together. Copy an existing hero or creature and change it, rather than typing one
       from scratch.

    The longer version, with pictures: [YAML in 5 minutes](yaml-basics.md).

### 1. Your heroes

Each hero needs a name and its maximum Stamina.

```yaml title="Inside the block"
heroes:
  - name: Aria          # (1)!
    max_stamina: 60     # (2)!
  - name: Brom          # (3)!
    max_stamina: 80
```

1. A `-` starts a new hero. Quotes around the name are optional.
2. Indented to line up with `name`, so it belongs to Aria.
3. The second hero: another `-` at the same indentation as the first.

Add `image:` to give a hero a portrait. It can be a file in your vault
(`image: Portraits/aria.png`), an image embed in quotes (<code>image: "!&#91;&#91;aria.png&#93;&#93;"</code>), or a web address. If the
picture can't be found, or you leave it out, the tracker uses the default image from
**Settings → Draw Steel Elements → [Initiative tracker](settings.md#initiative-tracker)**.

### 2. The enemies

Monsters go into **enemy groups**. A group takes its turn together and has a list of
**creatures**; `amount` is how many of that creature there are. Leave it out for a
single creature.

```yaml title="Inside the block"
enemy_groups:
  - name: Goblin Gang       # (1)!
    creatures:
      - name: Goblin        # (2)!
        max_stamina: 30
        amount: 5           # (3)!
      - name: Goblin Boss
        max_stamina: 60
        amount: 1
```

1. The group's name, shown as its heading.
2. Each creature in the group starts with its own `-`, indented under `creatures:`.
3. Five goblins: the grid gets five cells, `Goblin #1` to `Goblin #5`.

**Changing `amount` later** keeps the creatures you already have: raising it adds new ones
at the end (full Stamina, no conditions); lowering it removes them from the end. A minion
squad's shared pool is not changed.

### 3. Monsters from the compendium, or from your own notes

Instead of typing a creature's name and Stamina, point it at a statblock with `statblock:`.
The tracker copies the **name**, **Stamina** and **image** from it.

=== "From the compendium"

    ```yaml title="Inside the block"
    enemy_groups:
      - name: Goblin ambush
        creatures:
          - statblock: scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker
            amount: 5
    ```

    The long line is the monster's **compendium code**. You don't need to type it: run
    **Insert Draw Steel: compendium reference** from the command palette, find the monster,
    and hold ++ctrl++ (++cmd++ on a Mac) as you pick it. That copies the code; paste it
    after `statblock:`. You need the [compendium synced](compendium-sync.md) for this to
    work.

=== "From a note in your vault"

    ```yaml title="Inside the block"
    enemy_groups:
      - name: Dragon Encounter
        creatures:
          - statblock: "Thorn Dragon"
            amount: 1
    ```

    The tracker finds the note and uses the first Draw Steel block in it (a
    `ds-statblock`, for example).

You can write the reference in any of these ways:

| Write | Example | Notes |
|---|---|---|
| A compendium code | `scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker` | Works wherever the file sits in your vault. Must start with `scc.v1:` (or `scc:`) |
| The full path from your vault's top folder | `Homebrew/monsters/MonsterName.md` | `.md` is optional |
| A path inside your compendium folder | `DS Compendium/monster/goblin/statblock/goblin-stinker` | `.md` is optional |
| Just the file name | `MonsterName` | Looks for `MonsterName.md` anywhere in the vault; `.md` is optional |
| A link | <code>&#91;&#91;MonsterName&#93;&#93;</code> | Uses the first file that matches |

!!! warning "Two files with the same name"
    With a file name or a link, if your vault has more than one file of that name, there's
    no telling which one the tracker picks. Use the full path or the compendium code to be
    sure.

Anything you write yourself wins over the statblock. To rename a monster or change its
Stamina, add `name:` or `max_stamina:` next to `statblock:`. Heroes accept `statblock:`
too.

### 4. Minion squads and captains

A **minion squad** is a group of weaker creatures sharing one Stamina pool. To make one:

- add `is_squad: true` to the enemy group, and
- give **every** creature in it a `squad_role`: `minion` for the minions, `captain` for
  their captain.

```yaml title="Inside the block"
enemy_groups:
  - name: Hobgoblin squad
    is_squad: true                # (1)!
    creatures:
      - name: Hobgoblin Recruit
        max_stamina: 9
        amount: 6
        squad_role: minion        # (2)!
        with_captain_stamina: 4   # (3)!
      - name: Hobgoblin Captain
        max_stamina: 30
        amount: 1
        squad_role: captain       # (4)!
```

1. Makes this group a squad.
2. Six recruits sharing one pool of 9 × 6 = 54 Stamina.
3. Optional: the extra Stamina each minion gets while the captain is in place. Usually you
   can leave it out (see below).
4. The captain. A creature travelling with the squad that is *not* currently the captain is
   `attached`. You'll rarely type that yourself: relieving a captain writes it for you.

**Where the "With Captain" bonus comes from.** If the minion has a `statblock:` reference,
and that statblock's "With Captain" entry reads `+N bonus to Stamina` (the wording every
Stamina bonus in the Monsters book uses), the tracker reads N from it for you. Any other
"With Captain" benefit (an edge on strikes, a speed or damage bonus) is left alone. It still
shows on the statblock itself. Write `with_captain_stamina:` to set or override the number,
for example for a homebrew squad with no statblock. It wins over the statblock's value.

**Several squads in one group.** A squad group can hold more than one `minion` creature:
each one is its own squad with its own pool. Published encounters do this when one group
fields, say, two squads of the same minion (Delian Tomb, Encounter W1). If the group has
more than one squad, give each captain `captain_of:` with the `name` of the minion creature
they lead. For a minion with only a `statblock:`, use the name its statblock gives it. With
only one squad, leave it out: a captain without `captain_of` leads the group's first squad.

If two squads share a name, a `captain_of:` with that name leads both. For a captain who leads
just one of them, give that squad a `squad_id:` you choose, and put the id in `captain_of:`.
Here the Warden leads only the second squad:

```yaml title="Inside a squad group"
- {name: Flow, max_stamina: 3, amount: 4, squad_role: minion}
- {name: Flow, max_stamina: 3, amount: 4, squad_role: minion, squad_id: west}
- {name: Warden, max_stamina: 40, squad_role: captain, captain_of: west}
```

When squads share a name, making a captain from the tracker writes the `squad_id` for you.

### 5. Malice

```yaml title="Inside the block"
malice:
  value: 3          # (1)!
  round_gain: 2     # (2)!
```

1. Malice at the start of the fight.
2. Optional: Malice added (and logged) every time you press **Advance round**.

There's no built-in default for `round_gain`, because it depends on your table and the
adventure. Leave it out and Malice only changes when you change it. A negative
`round_gain` works too, but Malice never goes below 0. One-off gains (a monster feature
that grants 3 Malice, say) are for the [quick-add](#malice) at the table.

### 6. A title (optional)

```yaml title="Inside the block"
name: Ambush at the Ford
```

Put it on its own line at the top of the block. You can also set it at the table: see
[Name the encounter](#name-the-encounter). A title that looks like a number or a yes/no
(`name: 1984`, `name: true`) is kept as text.

### Putting it together

This is the example `/ds` writes. It uses the short block name `ds-it`; the longer names work
too. Copy it with the button in its top-right corner and paste it into a note.

````markdown
```ds-it
name: "The Ford of Bruinen"
heroes:
  - name: "Frodo Baggins"
    max_stamina: 80
    image: "images/frodo.png"
  - name: "Samwise Gamgee"
    max_stamina: 90
    image: "images/sam.png"
enemy_groups:
  - name: "Mordor Forces"
    creatures:
      - name: "Orc"
        max_stamina: 40
        amount: 4
        image: "images/orc.png"
      - name: "Troll"
        max_stamina: 150
        amount: 1
        image: "images/troll.png"
malice:
  value: 5
```
````

Two heroes, and one enemy group, "Mordor Forces", with four orcs and a troll. Malice starts
at 5.

---

## Field reference

**Needed?** says whether you have to write the field. "Tracker" means the tracker writes and
updates it as you play: you don't need to type it, and it's safest not to edit it by hand.

### The whole encounter

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The encounter's title | No | `name: Ambush at the Ford` |
| `heroes` | The list of heroes | Yes | see [Heroes](#heroes) |
| `enemy_groups` | The list of enemy groups | Yes | see [Enemy groups](#enemy-groups) |
| `malice` | The Malice pool. Starts at 0 if missing | No | `malice:` then `value: 3` indented under it |
| `round` | The round counter (round 1 if missing) | Tracker | `round: 3` |

### Heroes

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The hero's name | Yes, unless `statblock` gives it | `name: Aria` |
| `max_stamina` | Maximum Stamina: a whole number above 0, written `60` or `"60"`. Anything else is the "not set" row ([details](#when-a-creature-has-no-stamina-number)) | Yes, unless `statblock` gives it | `max_stamina: 60` |
| `statblock` | Copies name, Stamina and image from a statblock ([how to write it](#3-monsters-from-the-compendium-or-from-your-own-notes)), and adds a [button that opens it](#open-a-statblock). Heroes take companions, champions, retainers and summons here | No | `statblock: "Aria"` |
| `current_stamina` | Stamina right now. Starts at `max_stamina` | No | `current_stamina: 45` |
| `temp_stamina` | Temporary Stamina. Starts at 0 | No | `temp_stamina: 5` |
| `image` | Portrait: a vault path, an image embed, or a web address | No | `image: Portraits/aria.png` |
| `conditions` | Active conditions ([details](#conditions-on-a-hero-or-creature)) | No | `conditions:` then `- dazed` |
| `has_taken_turn` | Whether the hero has acted this round | Tracker | `has_taken_turn: true` |
| `actions` | The action checklist | Tracker | |

### Enemy groups

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The group's name | Yes | `name: Goblin Gang` |
| `creatures` | The list of creatures ([details](#creatures)) | Yes | |
| `is_squad` | `true` makes the group a minion squad. Off if missing | No | `is_squad: true` |
| `minion_stamina_pool` | The squad's shared Stamina, for a group with **one** squad. (A group with several squads keeps each pool on its minion creature instead, and leaves this unset) | Tracker | |
| `has_taken_turn` | Whether the group has acted this round | Tracker | |
| `selectedInstanceKey` | A creature whose details are shown first (`0-2` is #2 of the group's first creature). Older versions of the plugin wrote it; the tracker no longer does. **Reset encounter** removes it | No | `selectedInstanceKey: 0-2` |

### Creatures

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The creature's name | Yes, unless `statblock` gives it | `name: Goblin` |
| `max_stamina` | Maximum Stamina of one creature (of each minion, in a squad). Same rule as a hero's ([details](#when-a-creature-has-no-stamina-number)) | Yes, unless `statblock` gives it | `max_stamina: 30` |
| `amount` | How many of this creature. Leave it out for a single creature | No | `amount: 5` |
| `statblock` | Copies name, Stamina and image from a statblock, and adds a [button that opens it](#open-a-statblock) | No | `statblock: scc.v1:mcdm.monsters.v1/…` |
| `image` | Portrait: a vault path, an image embed, or a web address | No | `image: tokens/goblin.png` |
| `squad_role` | In a squad: `minion`, `captain` or `attached`. Every creature in a squad needs one | In a squad | `squad_role: minion` |
| `captain_of` | For a captain in a group with **several** squads: the `name` of the minion creature they lead, or its `squad_id` when two squads share a name | No | `captain_of: Dire Wolf` |
| `squad_id` | On a minion: an id you choose for its squad, for `captain_of` to name. Unique in the group, and not another squad's `name` | No | `squad_id: west` |
| `with_captain_stamina` | On a minion: extra Stamina per minion while a captain leads the squad. Wins over the statblock's value | No | `with_captain_stamina: 4` |
| `instances` | One entry per creature, with its own Stamina and conditions ([details](#fields-the-tracker-writes-for-you)) | Tracker | |
| `minion_stamina_pool` | On a minion, in a group with several squads: that squad's own shared Stamina | Tracker | |
| `actions` | On a minion: the squad's shared checklist (`move`, `main`, `maneuver`, `second_move`, `triggered`) | Tracker | |

### Malice

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `value` | Current Malice. A negative number counts as 0 | Yes | `value: 5` |
| `round_gain` | Malice added on every **Advance round**. No default | No | `round_gain: 2` |
| `log` | The gain/spend log, oldest first, at most 50 entries. Each entry has `round`, `amount` (what the pool actually did) and `label`, plus `requested` when the pool stopped at 0 | Tracker | |

### Conditions on a hero or creature

The simplest form is just the condition's name:

```yaml title="Inside the block"
conditions:
  - dazed
  - slowed
```

Capital letters don't matter, and a space, hyphen, underscore or dot between words counts
the same: `High Ground`, `high_ground` and `high-ground` are the same condition
(`highground` is not). This is for keys of plain words (a-z, digits, accents); any other key,
such as `火傷`, only ignores capital letters. The note keeps the spelling you wrote.

The Conditions window may write a longer form for one condition, with these fields:

| Field | What it is | Example |
|---|---|---|
| `key` | The condition's name | `key: bleeding` |
| `icon` | An Obsidian icon name, to replace the default icon | `icon: flame` |
| `color` | Any color: a name, `#abc`, `rgb(0 128 128)`, `oklch(0.6 0.1 180)` | `color: teal` |
| `duration` | `eot` (end of turn), `save-ends`, or `eoe` (end of encounter). Missing means until removed | `duration: save-ends` |
| `effect` | An animation on the icon: `blink`, `glow`, `glow-pulse`, `breathing` or `blur-pulse` | `effect: glow` |

A color you write yourself shows up as the selected custom color in the Conditions window.
A blank `icon:` means the default icon.

### Fields the tracker writes for you

??? note "Creature instances, and the captain-bonus bookkeeping"
    You never need to type these. They're listed so the block's text makes sense when you
    look at it.

    **`instances`** (on each creature): one entry per creature.

    | Field | What it is |
    |---|---|
    | `id` | The creature's number in the group |
    | `current_stamina` | Its Stamina right now |
    | `temp_stamina` | Its temporary Stamina |
    | `isDead` | Whether it is dead |
    | `conditions` | Its active conditions |
    | `actions` | Its action checklist |

    **On a minion creature, once a captain bonus has applied:** `minion_stamina_pool_max`
    (the pool's maximum), `captain_bonus_active` (whether the bonus is in the pool right now)
    and `captain_bonus_n` (the bonus per minion that was added). Editing these by hand can
    put the pool's numbers out of step.

---

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- A tracker inside a callout. Clicking saves back into the callout. See
  [Blocks inside callouts and quotes](writing-blocks.md#blocks-inside-callouts-and-quotes).
- Printing and PDF export. The Malice log prints open; the "Untitled encounter" prompt
  doesn't print.
- Field suggestions while you type, including inside each hero and each creature. See
  [Autocomplete inside a block](writing-blocks.md#autocomplete-inside-a-block).

**Doesn't work yet, or works differently than you might expect**

- **On a Canvas the tracker is read-only.** It draws, but you can't click to change it.
  See [Build a character sheet in Canvas](canvas-character-sheet.md).
- **Inside a list item, nothing saves.** A tracker indented under a `-` or `1.` bullet
  draws, but clicks aren't saved (a notice tells you). Move it out of the list, or into a
  callout.
- **The tracker doesn't count a hero's Recoveries.** **Heal Recovery Value** heals without
  spending one. Keep track of Recoveries on the hero's [Stamina bar](stamina-bar.md).
- **Only Stamina "With Captain" bonuses are automatic.** Other "With Captain" benefits are
  yours to remember.
- **Summoner minions can't be tracked yet, unless you give them their own `max_stamina:`.** A
  summoner's minions belong to a hero, and the tracker has no place for a hero's squad. Listed
  under enemy groups without a `max_stamina:` line, their row says so
  ([details](#creatures-that-belong-to-a-hero)).
- **`statblock:` takes text only.** It must be a code, path, file name or link. You can't
  write a whole statblock inside it.

## See also

- [Run an encounter](running-an-encounter.md): a whole fight, start to finish
- [Statblock](statblock.md): writing your own monsters for `statblock:` to point at
- [The element menu, and collapsing a block](common-element-fields.md)
- [Settings → Initiative tracker](settings.md#initiative-tracker): the default portrait
