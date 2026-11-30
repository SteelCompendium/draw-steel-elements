# Initiative Tracker

The Initiative Tracker helps manage combat encounters efficiently. It provides an interactive interface to track heroes, enemy groups, their health, conditions, and turn order.

The Initiative Tracker uses YAML-defined data to represent the state of an encounter, including heroes, enemy groups, and the villain's power level. The YAML codeblock is where the initial encounter data is configured, but it will also be where state is persisted for easy transfer to other systems via whatever file-sync solution you use.

![initiative-tracker](Media/initiative-tracker.gif)

Running a fight start to finish, with pictures:
[Run an encounter](running-an-encounter.md).

## Quick Start Example

```
~~~ds-initiative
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
~~~
```

In the above example, there are two Heroes and one Enemy Group (Initiative Groups) named "Mordor Forces," which contains 4 Orcs and 1 Troll. The Villain Power starts at `5`.

## How to Use

To use the Initiative Tracker, you need to include a code block with the `ds-initiative` language identifier (or the shorter `ds-it` / `ds-init`) in your Obsidian note. Inside this code block, you define your encounter data in YAML format.

To save the typing, type **`/ds`** in the editor and pick *Initiative tracker* for a
filled-in example.

In the plugin settings, you can configure a [default image](settings.md#initiative-tracker) to use if none is provided.

### Code Block Structure

```
~~~ds-initiative # Your encounter data here
heroes:
  - name: "Aragorn"
    max_stamina: 120
enemy_groups:
  - name: "Orc Horde"
    creatures:
      - name: "Orc Warrior"
        max_stamina: 50
        amount: 3
malice:
  value: 2
~~~
```

## Encounter Data Format

The encounter data consists of three main sections, plus an optional title:

0. **Name** (optional): a title for the encounter, shown above the Heroes.
1. **Heroes**: Player characters participating in the encounter.
2. **Enemy Groups**: Groups of enemies, each containing one or more types of creatures.
3. **Malice**: The current villain power level.

### Name

- `name` (string, optional): the encounter's title, e.g. `name: "Ambush at the Ford"`. It
	is shown as a heading at the top of the tracker, and as part of the one-line form when the
	tracker is collapsed. Leave it out for an untitled encounter. You can also set it from the
	tracker itself: see [Naming the encounter](#naming-the-encounter). Resetting the
	encounter's state never clears it.

```yaml
name: "Ambush at the Ford"
heroes:
  - name: "Aragorn"
    max_stamina: 120
```

### Heroes

#### Hero Fields

- `name` (string, required): The name of the hero.
- `max_stamina` (number, required): The maximum health points (stamina) of the hero.
- `statblock` (string or object, optional): A reference to a statblock file or an inline statblock object. If provided, `name`, `max_stamina`, and `image` will be populated from the referenced statblock if they are not explicitly set.
- `current_stamina` (number, optional): The current health points of the hero. Defaults to `max_stamina` if not provided.
- `temp_stamina` (number, optional): Temporary health points (stamina). Defaults to `0`.
- `image` (string, optional): Path to the hero's image.
- `conditions` (list of strings, optional): List of condition keys affecting the hero.
- `has_taken_turn` (boolean, managed): Indicates if the hero has taken their turn. Managed by the tracker.

#### Example

```yaml
heroes:
  - name: "Gandalf"
    max_stamina: 100
    current_stamina: 85
    temp_stamina: 5
    image: "images/gandalf.png"
    conditions:
      - "blinded"
```

### Enemy Groups

An enemy group represents a collection of creatures that act together in the initiative order.

#### Enemy Group Fields

- `name` (string, required): The name of the enemy group.
- `creatures` (list of creatures, required): List of creature definitions.
- `is_squad` (boolean, optional): Indicates if the creatures in this group are a squad of minions. Defaults to `false`.
- `minion_stamina_pool` (number, managed): The current combined stamina pool of the group's minion squad. Managed by the tracker. A group holding **more than one** squad keeps each squad's pool on the minion creature itself (see the creature field of the same name) and leaves this one unset.
- `has_taken_turn` (boolean, managed): Indicates if the group has taken a turn. Managed by the tracker.
- `selectedInstanceKey` (string, managed): The key of the currently selected creature instance. Managed by the tracker.

#### Creatures

Each creature in the creatures list has the following fields:

- `name` (string, required): The name of the creature.
- `max_stamina` (number, required): The maximum health points of the creature.
- `statblock` (string or object, optional): A reference to a statblock file or an inline statblock object. If provided, `name`, `max_stamina`, and `image` will be populated from the referenced statblock if they are not explicitly set.
- `amount` (number, optional): The number of instances of this creature. Leave it out for a single creature (a block that already lists `instances` uses their count). If you change it by hand in a block that already tracks instances, the existing creatures keep their stamina and conditions: raising it adds new creatures at the end (full stamina, no conditions) and lowering it removes creatures from the end of the list. A squad's shared minion stamina pool is not changed.
- `instances` (list of CreatureInstance, managed): List of creature instances. Managed by the tracker.
- `image` (string, optional): Path to the creature's image.
- `squad_role` (string, optional): If this Enemy Group is a squad, the creature's role in it — `minion` (a squad sharing one stamina pool), `captain` (attached to one squad), or `attached` (travelling with the squad, not currently its captain). Every creature in a squad group must declare one.
- `captain_of` (string, optional): For a `captain` in a group holding **more than one** squad, the `name` of the minion creature they lead. Omit it in a one-squad group — a captain with no `captain_of` leads the group's first squad.
- `minion_stamina_pool` (number, managed): A `minion` creature's own shared stamina pool, used when the group holds more than one squad. Managed by the tracker; a one-squad group keeps its pool on the enemy group instead, so existing encounters are unchanged.
- `actions` (object, managed): A `minion` creature's shared squad action checklist (`move`, `main`, `maneuver`, `second_move`, `triggered`). Managed by the tracker; see [Action Checklist](#action-checklist).

#### Creature Instance Fields

- `id` (number, managed): Unique identifier for the instance.
- `current_stamina` (number, managed): Current stamina of the instance.
- `temp_stamina` (number, managed): Current temporary stamina of the instance.
- `isDead` (boolean, managed): Indicates if the creature instance is dead.
- `conditions` (list of strings, managed): Conditions affecting the instance.

#### Example

```yaml
enemy_groups:
  - name: "Goblin Gang"
    creatures:
      - name: "Goblin"
        max_stamina: 30
        amount: 5
        image: "images/goblin.png"
  - name: "Undead Horde"
    is_squad: true
    creatures:
      - name: "Skeleton"
        max_stamina: 10
        amount: 10
        image: "images/skeleton.png"
        squad_role: minion
```

In this example, "Goblin Gang" is a regular enemy group, while "Undead Horde" is a minion group consisting of 10 Skeletons.

### Referencing Statblocks

You can reference existing statblocks to populate creature or hero data (Name, Max Stamina, and Image). This is done using the `statblock` field.

The reference supports multiple formats:

1. **Compendium code**: `scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker` —
   resolved against your [synced compendium](compendium-sync.md), so it doesn't depend on
   where the file sits in your vault.
2. **Full Path from vault root**: `Homebrew/monsters/MonsterName.md` (with or without `.md`)
3. **Path inside your compendium folder**: `DS Compendium/monster/goblin/statblock/goblin-stinker`
   (with or without `.md`)
4. **File Name**: `MonsterName` (with or without `.md`) looks for `MonsterName.md` anywhere in the vault 
5. **Link**: `[[MonsterName]]` will use the first found link matching the name.  
 
**Important:** if using File Name or Link and there are multiple files with the same name, the chosen one is not guaranteed. To ensure the correct file, specify the full path or the compendium code.

When a statblock is referenced by path, name or link, the plugin will look for the first Draw Steel Element code block (`ds-statblock` or similar) in that file and use its data.

**Example using references:**

```yaml
...
enemy_groups:
  - name: "Dragon Encounter"
    creatures:
      - statblock: "Thorn Dragon"
        amount: 1
      - statblock: "scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker"
        amount: 5
```

In this case, the `Thorn Dragon`'s name, max stamina (or stamina), and image will be automatically loaded. You can still override these values by explicitly providing them in the YAML.

### Minions and Captains

Minions are groups of weaker creatures that share a combined stamina pool and act together in combat. They are managed differently from regular creatures in the Initiative Tracker.

To define a minion group, set the `is_squad` field to `true` in the enemy group definition.  In a `creature` object, set the `squad_role` field to `minion`.

**More than one squad per group.** A squad group may hold several `minion` creatures, and each one is its own squad with its own stamina pool — the shape published encounters use when a single group fields, say, two squads of the same minion (Delian Tomb, Encounter W1). Nothing changes for a group with one squad: its pool stays where it always was, on the enemy group.

**Captains.** Add another `creature` to the group with `squad_role: captain`. The tracker marks the captain's roster cell with a crown badge and a forged frame, pulls it to the front of the squad, and calls out "Captain down" when the captain drops to 0 — the moment the rules allow a replacement.

**Changing the captain.** Click a creature's cell to open it, then click the badge beside its name: the captain's badge reads **Captain** and relieves them; any other non-minion creature's reads **Make captain** and promotes it (naming the squad, when the group holds more than one). A relieved captain becomes `squad_role: attached` and stays in the group. Minions are never captain candidates — the rules require a non-minion creature.

**The "With Captain" Stamina bonus (SC-195).** "While a minion squad has a captain, each minion in the squad gains the benefits noted at the 'With Captain' entry on their stat block" (Draw Steel Monsters). When that benefit is a Stamina bonus, the tracker applies it automatically: with a live captain bound, the pool's per-minion Stamina is `base + N`, so the shared pool is `(base + N) × squad size` instead of the plain `base × squad size`. The bonus is per-minion and conditional — a squad whose captain is down, relieved, or never had one gets the plain pool.

- **Where N comes from.** If the minion creature's `statblock:` reference resolves to a stat block whose "With Captain" entry matches the shape `+N bonus to Stamina` (the shape every Stamina-flavored entry in the Monsters book uses), the tracker parses N automatically. Any other shape ("Gain an edge on strikes", a speed/damage bonus, …) is left alone — the tracker only ever acts on a Stamina bonus, silently ignoring everything else (it still displays on the statblock element's own "With Captain" cell).
- **`with_captain_stamina` (number, optional).** An explicit override on the minion `creature` entry, for a ref-less/homebrew squad or to override a statblock's string. Wins over a parsed value when both are present:
  ```yaml
  creatures:
    - name: "Hobgoblin Recruit"
      max_stamina: 9
      amount: 6
      squad_role: minion
      with_captain_stamina: 4
    - name: "Hobgoblin Captain"
      max_stamina: 30
      amount: 1
      squad_role: captain
  ```
- **What triggers a recompute.** The pool's current AND max both move by `N × the number of minions currently alive`, applied only at the moment the bonus turns on or off: a captain is promoted or relieved, a captain's Stamina drops to 0 (down), or a down captain is healed back above 0 while still bound. A promote immediately followed by a relieve (with no deaths in between) nets to zero. The current value is never allowed to go below 0. Minion deaths never shrink the pool's max on their own (the death ladder is a fixed, absolute count from the pool's own high-water mark) — only a bonus on/off crossing moves it.
- **Where it shows.** The pool's numbers (`current/max (per-minion)`) already reflect the bonus — there's no separate arithmetic shown on the row. The captain's own badge carries the "why": its word extends to **"Captain +N Sta"** while the bonus is active (the crown glyph and colour stay secondary channels, never the only signal).

### Malice

#### Fields

- `value` (number, required): The current villain power level.
- `round_gain` (number, optional): Malice automatically added to the pool (and logged)
	each time you press "Advance round". Leave unset for no auto-gain — there's no
	built-in default, since the amount depends on your table/adventure. Trigger-based
	gains (e.g. a monster feature that grants +3 Malice) stay manual via the quick-add
	below instead. A negative `round_gain` is applied too, but the pool never goes below 0.
- `log` (list, managed): The spend/gain log (`{round, amount, label}`, oldest first).
	Managed by the tracker — populated by "Advance round" (when `round_gain` is set) and
	the quick-add control. Capped at the 50 most recent entries; older entries drop off
	automatically. `amount` is the change the pool actually made (negative for a spend), so
	each entry records what the pool really did (the −/+ stepper changes Malice without a log
	entry, so the log is not a running total). When the pool stopped at 0 and made a smaller change than was
	asked for (the typed amount, or `round_gain`), the entry also has `requested`, the amount
	asked for (`{round, amount, label, requested}`); an entry that was not capped has no
	`requested` key.

#### Example

```yaml
malice:
  value: 3
  round_gain: 2
```

## Interacting with the Tracker

Once your encounter is defined, the Initiative Tracker provides an interactive UI in your note.

### Naming the encounter

The title sits at the top of the tracker. Click it (or Tab to it and press Enter) to edit:
type a name and press **Enter** or click away to save, or press **Escape** to leave it as it
was. "Click away" means a click anywhere else: on another part of the tracker, on another
Draw Steel card in the same note, on the same tracker in a second pane, or on the note itself.
Clearing the field removes the title. An untitled tracker shows a small, quiet "Untitled
encounter" prompt in that spot (on screen only — it never prints). If you write the name by
hand, `name: 1984` or `name: true` is kept as the text "1984" / "true". In a read-only view
(canvas, for example) the title is plain text, or absent if the encounter has none.

### The turn mark

Heroes and enemy groups share one turn mark, in three states: an **empty engraved ring**
(has not acted), a **struck steel seal** bearing a diamond (has acted), and a **ghosted seal**
while you hover to toggle it. The shapes differ, so the state never depends on colour alone.

### Heroes

- **Turn Indicator**: Click a hero's **portrait** to mark whether they have taken their
	turn — the ring in the portrait's lower-right corner becomes a struck steel seal once they
	have. (With portraits turned off there is no picture to click, so the same ring/seal
	next to the name takes over as the control instead.)
- **Stamina Management**: Click on the hero's stamina display to open a modal where you can:
	- Apply damage or healing.
	- Adjust temporary stamina points.
- **Conditions**: Add or remove conditions affecting the hero.

### Enemy Groups

- **Turn Indicator**: An enemy group has no portrait to click, so its turn control is the
	ring/seal button next to its name (the same mark the heroes use).
- **Creature Grid**:
	- **Selection**: Click on a creature instance to view its details.
	- **Health Management**:
		- **Regular Creatures**: Double-click on a creature instance to open the health management modal.
		- **Minions**: Click on the stamina display of the minion group to open the Minion Stamina Pool modal.

### Stamina Pool Modal for Minions

The Stamina Pool modal for Minions allows you to manage the combined stamina of a minion group.  This modal works similarly to the Stamina Modals for normal creatures, but has some additional functionality.

When the Stamina Pool of minions gets reduced to thresholds that would kill a minion, the modal will allow the user to select which minion to kill.  The modal has some guardrails in place to help ensure the Director is following minion rules, but its not perfect and there is some flexibility. 

Damage that is more than the squad has left (an area attack that overkills, say) simply kills every minion still standing. A dead minion stays dead: healing the squad can't lift the pool above what the living minions are worth, and the modal tells you that limit instead of applying the heal.

When a group holds more than one minion squad, the window's title names the squad you opened ("Wolves - Dire Wolf - Minion Stamina Pool"). Squads of the same creature are numbered in the order the tracker lists them, top to bottom: "River - Flow of the River (squad 1) - Minion Stamina Pool", then "(squad 2)".

![minion-stamina-pool-modal](Media/minion-stamina-pool-modal.png)

### Action Checklist

Each hero and each creature instance shows a small [Main] [Maneuver] [Move] [Triggered]
checklist below its name — click a chip to toggle it on/off as that actor spends the
action during their turn. "Triggered" is per-round rather than per-turn (a creature gets
at most one triggered action each round), so it clears on "Advance round" but not on
"Reset turns (this round)". The checklist is purely a bookkeeping aid; nothing else in
the tracker reads it.

**Minion squads share one checklist.** Minions act together, and the rules give them a
narrower turn than everyone else: "each minion can take only a move action and a main
action, a move action and a maneuver, or two move actions" — never a main action *and* a
maneuver. So a `minion` creature in a squad group shows one [Move] [Main | Maneuver |
Second move] [Triggered] checklist for the whole squad (on whichever of its minions you
have open), and Main, Maneuver and Second move are mutually exclusive — pressing one
releases the other two. Triggered stays, because minions can still make opportunity
attacks. A group holding several squads gets one checklist per squad. The captain (and
any attached creature) keeps the ordinary four-toggle checklist — "a captain … isn't
limited in their action options as minions are."

### The Command Bar (Malice)

The Malice controls sit in a single full-width bar between the Heroes and the Enemy
Groups: the pool stepper and the log disclosure on the left, the quick-add on the right,
and the log's drawer opening full-width beneath the bar. In a narrow pane (a split view)
the bar stacks into a single column. The round counter and *Advance round*
live on the Heroes heading line instead (see below).

**Adjusting the pool**: the pool is a stepper — a **−** and a **+** button always shown on
either side of the current Malice value.
Malice never goes below 0: **−** is disabled at 0, a spend (or a negative `round_gain`) stops
at 0, and a hand-edited negative `value` counts as 0. The log records the change that really
happened (see below).

**Malice log**: Click "Malice log · N entries" to open a small read-only list of every
gain/spend (`R<round>: +/-<amount> — <label>`), most recent additions preserved, oldest
entries dropped once the log exceeds 50 entries. Printed handouts always show the log
open. The amount is what the pool actually did, and a line the pool capped at 0 also shows
what was asked for: from Malice 2, a quick-add of −5 reads `R2: -2 — Spend (-5, capped at 0)`,
and from 0 a negative `round_gain` of −3 reads `R3: 0 — Round gain (-3, capped at 0)` (a change
of zero reads `0`, not `+0`).

**Quick-add**: Enter an amount and a label (e.g. "3" / "Feytouched") and click "Add" — or
press **Enter** in either field — to log a manual, trigger-based Malice gain (or spend,
using a negative amount) without waiting for a round to advance. Amounts are whole numbers.
If the amount is missing ("Amount required"), is not a whole number such as `1.5` or `1e2`
("Whole numbers only"), is zero ("Not zero"), or the label is empty ("Label required"),
nothing is added: the offending field is focused, gets a heavier edge, and the reason shows
in the field and on a line under the row until you start typing.

### Round / Turn Controls

The round counter and the **Advance round** button sit on the same line as the "Heroes"
heading (they wrap onto the next line in a narrow pane). The other round control lives in the
tracker's **menu** — hover the tracker and look at the small icon panel above its top-right
corner. The two are **not** interchangeable:

- **"Reset turns (this round)"** (menu, circular-arrow icon): Clears every turn indicator and
	per-actor action checklist (Main/Maneuver/Move/Triggered) back to unmarked, **without**
	advancing the round counter or granting any configured Malice round gain. No confirmation —
	a brief notice says it happened. Use this for a mid-round correction — e.g. undoing a
	misclick, or re-running the current round from the top.
- **"Advance round"** (button by the Heroes heading): The full round-boundary transition —
	increments the round counter, clears every turn indicator and action checklist (same as
	"Reset turns"), and (if a Malice round gain is configured) adds it to the villain power
	pool and logs it. Use this when the round has actually ended.

### Reset Encounter State

Choose **"Reset encounter state"** (menu, eraser icon) to clear all "state" data from the
tracker after a confirmation. All state will be lost including current stamina, conditions,
turn tracker, and villain power; the encounter's `name` is kept. **Warning: this is a
destructive operation**

(Both menu items are omitted in read-only views.)

### Stamina Management

![initiative-tracker-stamina-modal.png](Media/initiative-tracker-stamina-modal.png)

#### Adjusting Stamina Incrementally

- Use the **"+"** and **"-"** buttons next to the stamina value to increment or decrement by 1.
- Alternatively, edit the stamina value directly in the input field.

#### Applying Specific Damage or Healing

1. **Enter Amount**: Input the amount in the "Apply" field.
2. **Click "Damage" or "Healing"**:
	- **Damage**: Reduces temporary stamina first, then reduces current stamina.

#### Managing Temporary Stamina

- Use the **"+"** and **"-"** buttons next to the temporary stamina value.
- Edit the temporary stamina value directly in the input field.

#### Quick Modifiers

- **Kill**: Sets current stamina to zero (creatures) or negative half maximum stamina (heroes), removes all temporary stamina.
- **Full Heal**: Restores current stamina to maximum.
- **Heal Recovery Value** (heroes): Increases current stamina by one-third of the maximum stamina. The
  tracker keeps no Recoveries pool for a hero, so this spends no Recovery; the first time you press it in
  an editor window, you are asked to confirm that. Cancel (or Escape) leaves everything as it was.
- **Spend Recovery** (creatures): Disabled — creatures have no Recoveries in Draw Steel. Hover it for the reason.

### Conditions

Conditions represent status effects affecting heroes or creatures, such as "dazed" or "slowed".

![Adding a condition to a hero](Media/initiative-tracker-conditions.gif)

![initiative-tracker-add-conditions](Media/initiative-tracker-add-conditions.png)

Click the "+" icon in the conditions section to open the **Conditions** manager for
that hero or creature. It shows exactly what's currently active — not a catalog to pick
from:

Adding a Condition:

- Click "+ Add condition" (or just start typing a condition's name) to open the type-ahead search.
- Type to filter the known conditions, then press ↑/↓ and Enter (or click a match) to
	add it.
- If nothing matches — a bespoke condition from a homebrew statblock, for example — the
	list always ends with an **"Add custom: ..."** row that adds whatever you typed.
- The search box stays open afterward, so you can add several conditions in a row.

Customizing a Condition:

- Click the "cog" icon on a condition's row to open its Icon / Duration / Color / Effect editor
	inline, under the row.
- **Icon:** choose a suggested icon or search Obsidian’s available icons by name. This works for both standard and custom conditions. **Default** restores the original icon (a dashed circle for custom conditions); it is the selected choice whenever the condition shows its default icon, including a note that has a blank `icon:`. The choice applies only to this condition on this actor and is saved with the note.
- **Color:** choose a red, amber, green, blue, or purple swatch, or use the eyedropper for a custom color. A color you wrote by hand in the note (a name like `teal`, `#abc`, `rgb(0 128 128)`, `oklch(0.6 0.1 180)`) is the selected custom color, and the eyedropper's chooser opens at it. Hover a swatch to see its color name; a check mark marks the selected swatch. **Default** (the first choice) takes the color off again, so the condition goes back to no color; it is the selected choice whenever the condition has no color.
- Duration is End of Turn, Save Ends, End of Encounter, or Until Removed (the default).
- Changes apply immediately — there's no separate Save button.

Removing a Condition:

- Inside the manager: click the trash icon on the condition's row.
- Or skip the manager entirely: click the condition's own icon directly in the tracker
	row (each condition icon is itself a remove button) — the fastest way to clear a
	single condition without opening anything.

When you're done, click "Done" (or just close the modal) — every change was already
applied as you made it.

### Data Persistence

All interactions with the tracker update the underlying YAML data in the code block. This ensures that your encounter state is preserved even after closing and reopening the note.
