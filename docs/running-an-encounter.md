# Run an Encounter

From "I want a fight here" to running it at the table. The **initiative tracker** does the
work: you tell it who is in the fight, and it keeps turn order, Stamina, conditions, minion
squads and Malice for you.

New to the plugin? Start with [Getting started](getting-started.md). Want every button and
field? See the [Initiative tracker](initiative-tracker.md) page. This page walks through one
fight in order.

The example below pulls its monsters from the compendium, so it needs the compendium
synced first (**Settings → Draw Steel Elements → Compendium → Sync**). Without a sync the
tracker shows an error card saying the reference is not available in this vault. You can
always type a creature out instead, with a `name` and `max_stamina`.

## 1. Set up the fight

In **Editing view**, type `/ds` and pick **Initiative tracker**. You get a worked example to
edit. Replace it with your party and the monsters in the fight:

````markdown
```ds-initiative
name: Ambush at the ford
heroes:
  - name: Aria
    max_stamina: 60
  - name: Brom
    max_stamina: 80
enemy_groups:
  - name: Goblin ambushers
    is_squad: true
    creatures:
      - statblock: scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-runner
        amount: 6
        squad_role: minion
  - name: The dragon
    creatures:
      - statblock: scc.v1:mcdm.monsters.v1/monster.dragon.statblock/crucible-dragon
        amount: 1
malice:
  value: 3
```
````

A creature with a `statblock:` line takes its name, Stamina and image from that statblock, so
you don't type them. You don't have to type the codes by hand either:

- Run **Insert Draw Steel: compendium reference** from the command palette and search for the
  creature. Copy the line it writes, delete the block, and paste the line after
  `statblock: scc.v1:`. The `scc.v1:` in front is needed: without it the tracker can't find
  the creature.
- Or hold ++ctrl++ (++cmd++ on a Mac) when you pick a search result. That copies the code
  with `scc:` already in front, ready to paste after `statblock: `.

Switch to **Reading view** and the fight is ready.

## 2. Run it

![The initiative tracker with two heroes, the Malice bar, and an enemy group of four orcs and a troll](Media/initiative-tracker.png)

At the table, from the top of the tracker:

### Turns

- **Heroes:** click the hero's **portrait** when they've gone. The turn mark sits in the
  portrait's lower-right corner.
- **Enemy groups:** click the **ring next to the group's name**.

An empty ring means *not yet*. A solid seal with a diamond means *has acted*.

### Actions

Every hero and creature row has four small buttons in its top-right corner: **Main**,
**Maneuver**, **Move** and **Triggered**. Hover a button to see its name. Click one as it's
used, and click again to undo. It's a memory aid: nothing else in the tracker reads it.

### Stamina

Click any **Stamina number** for the damage and healing window. Nothing is saved until you
press the button in its bottom-right corner.

![The Stamina window](Media/initiative-tracker-stamina-modal.png)

### Conditions

The small **+** under a name opens the **Conditions** window. Type to add one, or use
**Add custom: …** for a condition the list doesn't have. Click the trash can to remove one.
For a quick removal, skip the window and click the condition's own icon on the row.

![Adding a condition, start to finish](Media/initiative-tracker-conditions.gif)

### Minion squads

A squad shares one Stamina pool. Double-click a minion's cell, or open a minion and click the
pool's Stamina number. The **Minion Stamina Pool** window tells you how many minions the
damage kills and asks **which ones**. Damage beyond what is left kills the remaining minions.
Healing can't bring a dead minion back: the pool never goes above what the living minions
are worth.

![The minion stamina pool](Media/minion-stamina-pool-modal.png)

### Malice

The Malice bar sits between the heroes and the enemy groups.

- Use **−** and **+** around the number to change the pool.
- For a one-off ("3, Feytouched"), type the amount and a label in the quick-add and click
  **Add**.
- The log lists every gain and spend. A per-round gain, if you set one up, is added for you
  when you advance the round.

## 3. End the round

Two buttons look alike and do different jobs:

| | **Advance round** | **Reset turns (this round)** |
|---|---|---|
| Where | The button beside the "Heroes" heading | The tracker's menu: hover it and use the icon panel above its top-right corner |
| Clears every turn mark and all four action buttons | Yes | Yes |
| Moves the round counter on | Yes | No |
| Adds the per-round Malice | Yes, if you set one up | No |
| Use it when | The round has really ended | You mis-clicked, or want to replay the round from the top |

!!! info "Triggered clears with the rest"
    **Triggered** is once per round, so leave it ticked until the round ends. Both buttons
    above clear it along with **Main**, **Maneuver** and **Move**. Nothing clears a button
    just because someone's turn ended.

## 4. After the fight

Everything you did was saved in your note, so the finished fight stays there as a record. To
run the same encounter again, choose **Reset encounter state** in the tracker's menu. It
clears Stamina changes, conditions, turn marks and action buttons, puts the round back to 1,
and sets Malice to 0 with an empty log. Your per-round Malice gain is kept. It asks you to
confirm.

## See also

- [Initiative Tracker](initiative-tracker.md): every field and control
- [Montage Test tracker](gm-trackers.md): for a montage test
- [Negotiation tracker](negotiation-tracker.md): for the fights that aren't fights
