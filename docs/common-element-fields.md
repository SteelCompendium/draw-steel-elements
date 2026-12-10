# The element menu, and collapsing a block

Almost every element the plugin draws (statblocks, ability cards, the trackers) carries the
same small menu, and the same way of folding itself down to one line. This page explains
both.

## The menu

Move your mouse over an element and a small panel of icon buttons appears at its **top right
corner**, sitting just above the card's edge:

- **Collapse** (a chevron pointing up) is always there, and is always the rightmost button.
  Hover it to see its name, for example "Collapse Statblock".

Some elements add buttons of their own. They sit to the *left*, so the collapse chevron
never moves:

| Element | Its own buttons |
|---|---|
| [Initiative tracker](initiative-tracker.md) | **Reset turns (this round)** and **Reset encounter state** |
| [Montage test tracker](gm-trackers.md) | **Reset progress** |

The panel is invisible until you point at the element, so it stays out of your way while
you're reading. Two exceptions, both deliberate:

- **On phones and tablets** there is no mouse to point with, so the panel is always visible.
- **When you print** (or export a PDF) the panel is not there at all.

You can also reach it from the keyboard: Tab into an element and the panel appears.

## Collapsing

Click the collapse chevron and the whole element folds down to a single line: its type, its
name, and an expand button (a chevron pointing down) on the right.

<!-- SC419-MEDIA: common-fields-collapsed.png | Four collapsed elements stacked, each one line with its type, name or number, and an expand chevron on the right: a statblock, a Stamina bar, a montage tracker and a Skills block | kind:'note', source:browser, bodies with collapsed: true -->

What each line shows:

| Element | The one line | Example |
|---|---|---|
| Statblock | type and name | Statblock: Human Bandit Chief |
| Ability card | type and name | Feature: Coverage Strike |
| Featureblock | type, name and how many features it holds | Featureblock: Malice Features (4) |
| Compendium reference | the entry's type and real name | Kit: Panther |
| Initiative tracker | type, title, the round, and heroes against enemy groups | Initiative: Ambush at the Ford (round 2 · 2v1) |
| Negotiation tracker | type, name, and the Interest and Patience levels | Negotiation: Trade Talks (Interest 3 · Patience 4) |
| Montage test tracker | type, title, the round and successes against the limit | Montage: Cross the Ashfall Wastes (round 2 · 3/6) |
| Stamina bar | type and Stamina | Stamina (15/20) |
| Characteristics | type and the five scores, in order | Characteristics (2/3/2/3/2) |
| Skills | type and how many are selected | Skills (12 selected) |
| Values row | type and how many values | Values (3 values) |
| Counter | type, name and the value | Counter: Health (10/20) |

Elements that have a name show it. Elements that don't, such as a standalone Stamina bar,
show the number that matters instead. In the initiative line, `2v1` means two heroes
against one enemy group.

While an element is collapsed the hover menu is hidden: the expand button on the line is the
only control, so there is never a second, differently-placed way to open it back up.

**Nothing is lost when you collapse.** The element is still there, just hidden, so expanding
it is instant and any state (a half-filled tracker, a scrolled statblock) is exactly where you
left it.

### What is remembered, and where

Collapsing something by clicking is remembered **for the rest of your Obsidian session** and
is **never written into your note**. Restart Obsidian and everything is back to whatever the
note (or your settings) says it should be.

If you want a block to *start* collapsed every time, that is a field you write in the block —
see below.

### Printing

Collapsing is a reading convenience, not a content decision, so it never reaches paper:

- a collapsed element **prints in full**;
- the menu panel is **absent** from print and from an exported PDF.

## The three fields

You can set any of these on the block itself, as a top-level line:

| Field              | Type      | What it does                                                                               | Required | Default |
|--------------------|-----------|--------------------------------------------------------------------------------------------|----------|---------|
| `collapsible`      | `boolean` | If `false`, the element can't be collapsed at all — no collapse control is shown.           | No       | `true`  |
| `collapsed`        | `boolean` | If `true`, the element starts collapsed when you open the note.                             | No       | `false` |
| `collapse_default` | `boolean` | Exactly the same as `collapsed`, in an older spelling. Kept so existing notes keep working. | No       | `false` |

For example:

````markdown
```ds-statblock
collapsed: true
type: statblock
name: Human Bandit Chief
...
```
````

`collapsed` and `collapse_default` mean the same thing. If a block sets both, `collapsed`
wins.

If you collapse or expand a block by clicking, **your click wins** over what the block says,
for the rest of the session.

If `collapsible: false` would leave the menu with nothing in it, no menu is shown either — the
element renders exactly as it would have before this feature existed.

### Setting it once for your whole vault

Rather than writing the fields into every block, you can set the default on the
**[Element defaults](settings.md#element-defaults)** settings page — **Collapsible by default**
and **Start collapsed**. A field written in a block always beats the setting.

## Which elements have this

Every element that draws a card: statblocks, ability cards and featureblocks, the compendium
reference block, the stamina bar, skills, characteristics, values row, counter, and every
tracker (initiative, negotiation, montage).

One element deliberately doesn't, because there would be nothing to fold or nowhere to put
the menu: the [horizontal rule](horizontal-rule.md) (`ds-hr`).

### Blocks that aren't a list of fields

A [compendium reference](compendium-sync.md#referencing-a-compendium-entry-in-your-notes)
block has no list of `field: value` lines to add one more to — its body is only the entry's
code.

The three fields still work — write them as the **first lines of the block**, above the code:

````markdown
```ds-scc
collapsed: true
mcdm.heroes.v1/kit/panther
```
````

They are read and removed before the rest of the block is, so the code is still the whole
reference. (Collapsing one shows the entry's real name — "KIT: Panther" — not the code.) In a
block that *is* a list of fields, a collapse field can go anywhere in the list, like any
other field.

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the menu panel shows above the block as it
  does in Reading view.
- Printing and PDF export. A collapsed element prints in full, and the menu never prints.

**Doesn't work yet, or works differently than you might expect**

- **Clicking to collapse isn't saved in your note.** It lasts until you restart Obsidian.
  To start a block collapsed every time, write `collapsed: true` in it.
- **Changing "Start collapsed" in Settings doesn't fold blocks already on screen.** It
  applies to blocks drawn after the change, such as when you reopen the note.
- **The horizontal rule has no menu and can't be collapsed.**

## See also

- [Settings → Element defaults](settings.md#element-defaults): set collapsing once for
  your whole vault.
- [Words used in these docs](glossary.md)
