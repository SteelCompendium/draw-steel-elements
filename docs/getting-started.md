# Getting Started

This walks you from an empty vault to running a fight, in about fifteen minutes. It assumes
you have never written YAML or markdown. You won't have to type any here. Every step ends
with something you can see.

If you used the plugin before 7.0.0, read
[Migrating from 5.x to 7.0.0](migrating-to-7.md) first. Your first sync offers to move your
old compendium files, and taking that offer is what keeps your existing links working.

## 1. Install the plugin

You need **Obsidian 1.13.0 or newer**. Obsidian updates itself, so you almost certainly
have it. Check under **Settings → General → Current version** if you want to be sure.

1. Open **Settings → Community plugins**.
2. If Obsidian says *Restricted mode is on*, click **Turn on community plugins**.
3. Click **Browse**, search for **Draw Steel Elements**, and click **Install**.
4. Click **Enable**.

That's it. There is nothing to configure yet.

## 2. Look at your note two ways

You look at a note in one of two views, and the plugin's elements work in both.

- **Reading view** is the view where elements are **always drawn**: statblocks, ability
  cards, trackers. Use it to check your work.
- **Editing view** is where you change the note. Its usual mode, **Live Preview**, draws an
  element when your cursor is outside the block and shows the text you wrote when your
  cursor is inside it. **Source mode**, the other mode, always shows text and never draws
  an element.

++ctrl+e++ (++cmd+e++ on a Mac) switches between Reading view and Editing view. You will use
it constantly.

Here is the same note three ways. In **Source mode** you see the text you wrote:

![The same note in Source mode, showing the text of the block: the line ds-statblock, a compendium code and the closing fence](Media/tutorial-source-mode.png)

In **Reading view** you see what that text draws:

![The same note in Reading view, showing a goblin statblock drawn from that text](Media/tutorial-reading-mode.png)

In **Live Preview**, with your cursor outside the block, it is drawn too. The small code
button at its top-right corner takes you back to the text:

![A note in Live Preview: a heading and a line of text, then a goblin statblock drawn below them. A small code button sits at the block's top-right corner](Media/getting-started-live-preview.png)

If you ever see grey text where you expected a card, one of three things is going on:

- You are in **Source mode**. Switch to Live Preview or Reading view.
- You are in Live Preview with your cursor **inside** the block. Move the cursor out of it.
- The name after the backticks is misspelled. See [YAML in 5 minutes](yaml-basics.md#mistakes-that-dont-show-an-error-card).

!!! info "A few places Live Preview doesn't draw a block"
    Live Preview doesn't draw a block inside a plain quote (a line that starts with `>` but
    isn't a callout), and a block inside a list item draws but can't save your clicks. Reading
    view is fine for the first one. The details are in
    [Blocks inside callouts and quotes](writing-blocks.md#blocks-inside-callouts-and-quotes).

## 3. Download the compendium

The plugin can keep a copy of the official
[Draw Steel Compendium](https://steelcompendium.io/compendium) inside your vault: every
monster, kit, ability and rule. You can then drop any of it into your notes.

1. Open **Settings → Draw Steel Elements → Compendium**.
2. Click **Sync**.

![The Compendium settings page](Media/compendium.png)

It downloads into a folder called **DS Compendium**. Your own notes are never touched. The
plugin only ever updates files it installed itself.

**If you used the plugin before 7.0.0**, this first sync stops and offers to move your old
compendium files to their new locations first. **Say yes.** Obsidian updates the links in
your notes as it moves the files: without asking when *Automatically update internal links*
is on, and otherwise it asks first. It also makes a
backup of anything you edited before it starts. The full story, including what the dialog
shows you before anything happens, is in
[Migrating from 5.x to 7.0.0](migrating-to-7.md#your-links-to-compendium-notes-keep-working).

## 4. Make your first element

Open any note, switch to **Editing view** (++ctrl+e++), and type:

```
/ds
```

A list of everything the plugin can draw appears. Keep typing to narrow it: `/dsstat` for a
statblock, `/dsinit` for an initiative tracker. Pick one with the arrow keys and
++enter++.

The plugin writes a complete, working example into your note. Switch to Reading view
(++ctrl+e++) and the element is drawn. An ability card, for example, looks like this:

![A power-roll ability card](Media/simple_feature_power_roll.png)

Now go back to Editing view and change something, such as a name or a number. Return to
Reading view. That is the whole authoring loop: **edit the text, look at the card**.

!!! note "What a code block is"
    The lines with three backticks around them are how Obsidian marks off a chunk of
    special text. The plugin reads what is inside and draws something in its place. You
    never have to write those lines yourself, because `/ds` does it for you. The text
    inside is called **YAML**. [YAML in 5 minutes](yaml-basics.md) explains it.

## 5. Drop a monster into a note

You don't have to type a monster out. With the compendium synced:

1. Put your cursor where you want the monster, in **Editing view**.
2. Open the command palette with ++ctrl+p++ (++cmd+p++ on a Mac).
3. Type **Insert Draw Steel** and pick **Insert Draw Steel: compendium reference**.

![The command palette, filtered to the Draw Steel commands](Media/tutorial-command-palette.png)

4. Search for the creature you want and press ++enter++.

![Searching the compendium for a goblin](Media/tutorial-compendium-search.png)

The plugin writes three short lines into your note. In Reading view they become the whole
statblock, like the one you saw in step 2.

**Nothing was copied into your note but a code.** That is deliberate. The card always shows
the currently synced version of that monster, so when the compendium is updated, your notes
are too. If you would rather have your *own* copy to change, that is the
[Customize a monster](customizing-a-monster.md) guide.

## 6. Run a fight

The initiative tracker runs an encounter: turn order, Stamina, conditions, Malice.

1. In Editing view, type `/ds` and pick **Initiative tracker**. You get a worked example
   with two heroes and a group of enemies.
2. Switch to Reading view.

![The initiative tracker](Media/initiative-tracker.png)

Now play with it. It is all clickable:

- **Click a hero's portrait** to mark that they have taken their turn. An enemy group has
  no portrait, so click the **ring next to its name**.
- **Click a Stamina number** to open the damage and healing window.
- **Click the + under a name** to add a condition.
- **Malice** has its own bar, with **−** and **+** around the current value, a quick-add
  and a log.
- **Advance round** clears the turn marks and moves to the next round.

Everything you click is written back into the note, so closing Obsidian and coming back
later picks up exactly where you left off.

To replace the example heroes with your party, go back to Editing view and edit the names
and numbers. They read exactly as they look. The full field list is in
[Initiative tracker](initiative-tracker.md).

## Where to go next

- **[Run an encounter](running-an-encounter.md)**: set up the fight from compendium
  monsters, then run it with the tracker.
- **[Track your hero](hero-suite.md)**: a Stamina bar, a Counter and your Characteristics.
- **[Customize a monster](customizing-a-monster.md)**: the homebrew loop.
- **[Style your statblocks](styling-statblocks.md)**: make cards look the way you like.
- **[YAML in 5 minutes](yaml-basics.md)**: read the text inside a block without fear.
- **[Writing and editing blocks](writing-blocks.md)**: `/ds`, the insert commands and
  autocomplete in full.
- **[Settings](settings.md)**: a tour of every page.
- **[All elements](index.md#elements)**: the full catalog.
- **[Words used in these docs](glossary.md)**: block, fence, alias and the rest.

Something not rendering? It is nearly always the view (see
[step 2](#2-look-at-your-note-two-ways)) or an unsynced compendium (**Settings → Draw Steel
Elements → Compendium → Sync**).
