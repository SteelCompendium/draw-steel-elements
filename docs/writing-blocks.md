# Writing and Editing Blocks

Every Draw Steel element is a fenced code block whose language is a `ds-` name, with YAML
inside it. You don't have to remember the names or the fields. The plugin can write the
block for you, and for some elements it completes the fields as you type.

This page is the one place for the ways to put a block into a note and to edit it: `/ds`,
the Insert commands, autocomplete, and blocks inside callouts and lists.

- Never done this before? [Getting started](getting-started.md) walks the whole loop with
  screenshots.
- Never seen YAML? [YAML in 5 minutes](yaml-basics.md) explains the text inside a block.
- Not sure what a word means? [Words used in these docs](glossary.md).

## Insert a block

### Type `/ds`

In the editor, type **`/ds`** on an empty line. A list of every element appears, each with
its name and its block name. Keep typing to narrow it (`/dsstat`, `/dsinit`, and so on): the
list matches the element's name or any of its block names. Pick one with the arrow keys and
++enter++, or click it. The `/ds` is replaced with a complete, filled-in example block you
can edit.

The list does not appear while your cursor is inside a code block (under a list item too), on
the line that opens one, or in the note's properties, so typing `/ds` there never rewrites them.

### Or use the command palette

Every element also has its own command: open the
[command palette](https://help.obsidian.md/Plugins/Command+palette) with ++ctrl+p++
(++cmd+p++ on a Mac) and search for **Insert Draw Steel:**. The block is inserted at your
cursor. The commands are:

| Command | Writes |
|---|---|
| **Insert Draw Steel: Statblock** | a [statblock](statblock.md) |
| **Insert Draw Steel: Feature** | an [ability card](Features.md) |
| **Insert Draw Steel: Featureblock** | a [featureblock](featureblock.md) |
| **Insert Draw Steel: SCC reference** | a compendium reference block (`ds-scc`) |
| **Insert Draw Steel: Horizontal rule** | a [horizontal rule](horizontal-rule.md) |
| **Insert Draw Steel: Initiative tracker** | an [initiative tracker](initiative-tracker.md) |
| **Insert Draw Steel: Negotiation tracker** | a [negotiation tracker](negotiation-tracker.md) |
| **Insert Draw Steel: Montage Test tracker** | a [montage test tracker](gm-trackers.md) |
| **Insert Draw Steel: Stamina bar** | a [Stamina bar](stamina-bar.md) |
| **Insert Draw Steel: Characteristics** | a [Characteristics](characteristics-element.md) block |
| **Insert Draw Steel: Skills** | a [Skills](skills-element.md) block |
| **Insert Draw Steel: Values row** | a [values row](values-row-element.md) |
| **Insert Draw Steel: Counter** | a [counter](counter.md) |
| **Insert Draw Steel: compendium reference** | searches the compendium and writes a reference ([below](#insert-draw-steel-compendium-reference)) |
| **Insert Draw Steel: compendium block (snapshot)** | searches the compendium and writes an editable copy ([below](#insert-draw-steel-compendium-block-snapshot)) |

Both routes insert; neither ever overwrites text you already wrote.

The block always gets lines of its own. If there is text before the cursor, the block starts on the
next line; if there is text after the cursor, it moves to a line below the block (a `/ds` pick keeps
the text after it the same way). Inside a callout every line of the block keeps the callout's `>`,
and inside a list item every line is indented under the item. The same goes for the
two compendium commands (**compendium reference** and **compendium block (snapshot)**). (A block inside a list item
draws, but can't save yet, see [Blocks inside callouts and quotes](#blocks-inside-callouts-and-quotes) below.)

With several cursors (Alt-click in the editor), each cursor gets its own block, laid out for its own line:
its own line break, its own callout or list prefix, the text after it moved below it. One undo takes all of them back.

### Not inside another block or the properties

With the cursor inside an existing block (on any line of it, whatever the language, in a callout or
under a list item too), or inside the note's properties at the top, nothing is inserted and a message
tells you so: *"The cursor is inside another block, so nothing was inserted"* (or *"…inside the note's
properties…"*). Move the cursor to a line outside the block or below the properties and run the
command again. This holds for the insert commands and for the two compendium commands
(they say so before the search opens); the `/ds` list does not appear there. The start of the
block's opening line and the end of its closing line count as outside: there the new block lands above
or below the existing one. With several cursors, one of them inside a block or the properties is enough to refuse.

## Autocomplete inside a block

With your cursor inside a block, start typing a field name and Obsidian suggests the fields
that element accepts. Fields already written there are left out, so picking one never writes a
duplicate. After a field that only allows certain values (for example `style:`
in a [skills block](skills-element.md#layouts-style)), the suggestions become that field's
allowed values.

Pick a suggestion with Enter or a click. The cursor lands right after it and the list closes, even when
you had typed nothing yet, so the next Enter starts a new line. With the cursor in the middle of a word,
the suggestion replaces the whole word: with the cursor between `max` and `_stamina` in `max_stamina: 30`,
picking `max_stamina` gives `max_stamina: 30`.

Fields inside another field are suggested too. Inside a hero in an initiative block, for example, you get
`max_stamina`; inside a Skills block's `custom_skills` entry, `name` and `has_skill`.

Nothing is suggested where the plugin can't tell which field you are in: inside `{ }` or `[ ]`, in
`|` or `>` text, after a Tab, on an oddly indented line, or in a list of plain words (a condition
name, a skill name).

In a block [inside a callout or a quote](#blocks-inside-callouts-and-quotes), or indented under a list item, you get the
same suggestions. Keep the line inside the block: start it with the `>`, or indent it as far as the list item's text.

!!! note "Only three elements have field suggestions"
    Autocomplete works in the [initiative tracker](initiative-tracker.md), the
    [Stamina bar](stamina-bar.md) and [Skills](skills-element.md). In the other elements
    nothing is suggested yet, so copy an example from the element's page instead.

## Insert content from the compendium

Once you have [synced the compendium](compendium-sync.md) there are two commands, and the
difference between them matters.

### Insert Draw Steel: compendium reference

Searches the compendium and inserts a small block that *points at* the entry:

````markdown
```ds-scc
mcdm.heroes.v1/kit/panther
```
````

Nothing is copied into your note but the code, so the card always shows the currently
synced version of that entry. This is what you want for official content you just need to
look at. For a statblock, an ability or a featureblock, the block uses that element's own
name (`ds-sb`, `ds-feature`, `ds-featureblock`) instead of `ds-scc`.

While the search list is open, hold ++shift++ when you pick an entry to insert an inline
link instead, or ++ctrl++ (++cmd++ on a Mac) to copy just the code.

### Insert Draw Steel: compendium block (snapshot)

Searches statblocks, features and featureblocks, and pastes the entry's YAML into
your note as an editable copy.

**Why you'd want that:** it's the starting point for homebrew. Drop in a goblin, change its
Stamina, give it a new ability, rename it — and it's yours. Most of the compendium's `metadata:`
block is left out of the copy, because editing it changes nothing on the card. A few
`metadata:` lines stay, because the card reads them (the entry's code, for one). Leave those
alone. A snapshot deliberately does *not* keep up with the compendium afterwards; your edits
are the whole point, and a sync that overwrote them would defeat it. If you want content that
keeps updating, use **Insert Draw Steel: compendium reference** instead.

Snapshots are offered for statblocks, features and featureblocks only.

Not sure which command to use? [Reference or copy?](reference-vs-snapshot.md) explains the
choice.

## Blocks inside callouts and quotes

A block can sit inside a callout or a quote — every line of it starts with `>`:

````markdown
> [!note] Camp
> Rest by the fire.
> ```ds-stamina-bar
> max_stamina: 30
> current_stamina: 12
> ```
````

Clicking its controls saves the change back into your note, and the `>` stays on every line.
Nothing else in the callout or the note is touched.

**What works**

- A block in a callout (`> [!note]`), in a plain quote (`> text`), and in a callout inside a
  callout (`> > `). The space after the `>` is optional.
- Several blocks in the same callout, even identical ones.
- **Reading view** and **Live Preview** (for callouts).
- A list inside a callout (`> - item` with the block indented under it), in Reading view.

**What doesn't work yet**

- **A block inside a list item** — the code fence indented under `- item` or `1. item`, with no `>`
  in front. It draws, but it can't save: clicking a control shows a notice saying the change was
  not saved, and your note stays as it was. Move the block out of the list (or into a callout) to
  edit it. The same goes for a fence indented by a few spaces outside a list.
- **Live Preview doesn't draw Draw Steel blocks inside a plain quote** (`> text`) at all; Obsidian
  shows the raw text there. Use a callout, or switch to Reading view.

One thing to expect in Live Preview: clicking a control in a block inside a callout also opens that
callout as its source text, which is how Obsidian treats any click inside a callout. The change is
saved; move the cursor out of the callout and the block is drawn again.

## Per-block appearance overrides (advanced)

Most appearance settings are global (see [Settings](settings.md)). A single block can pin
its own look with a `prefs:` line. That is covered in
[Per-block appearance overrides](advanced-usage.md#per-block-appearance-overrides).
