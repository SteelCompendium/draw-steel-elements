# Words Used in These Docs

Short answers, in alphabetical order. Words from Obsidian and words from Draw Steel are
mixed together, because you meet both on the same pages.

**Alias (block name)**
:   One of the names a block can go by. `ds-statblock` and `ds-sb` draw the same element, so
    each is an alias of the other. Use whichever you like. The full lists are on the
    [home page](index.md#elements).

**Block**
:   A chunk of your note that the plugin draws as something: a statblock, a tracker, a
    Stamina bar. Technically it is a code block (see **Fence**) whose first line
    starts with `ds-`.

**Callout**
:   Obsidian's boxed note, written with `> [!note]`. A Draw Steel block can sit inside
    one. See [Writing and editing blocks](writing-blocks.md#blocks-inside-callouts-and-quotes).

**Canvas**
:   Obsidian's free-form board of cards. Draw Steel blocks can be shown there, but they are
    read-only. See [Build a character sheet in Canvas](canvas-character-sheet.md).

**Captain**
:   A creature that leads a minion squad. See the [initiative tracker](initiative-tracker.md#captains).

**Collapse**
:   Folding an element down to a single line so it takes less room. See
    [The element menu and collapsing](common-element-fields.md).

**Command palette**
:   Obsidian's search box for commands, opened with ++ctrl+p++ (++cmd+p++ on a Mac). Every
    Draw Steel element has an **Insert Draw Steel: …** command in it.

**Compendium**
:   The official [Draw Steel Compendium](https://steelcompendium.io/compendium): every
    monster, kit, ability and rule, as notes. The plugin can keep a copy in your vault. See
    [Compendium sync](compendium-sync.md).

**Compendium code (SCC)**
:   The short address of one compendium entry, such as `mcdm.heroes.v1/kit/panther`. SCC
    stands for Steel Compendium Classification. A block that holds a code shows the
    version you have synced.

**Director**
:   The Draw Steel name for the player who runs the game (the GM). The trackers in these
    docs are mostly the Director's tools.

**Editing view**
:   Obsidian's view for changing a note. It has two modes: Live Preview
    and Source mode.

**Element**
:   One kind of thing the plugin can draw: a statblock, an initiative tracker, a counter.
    Each has its own page in these docs.

**Element menu**
:   The small panel of icon buttons that appears at the top-right corner of an element when
    you point at it. See [The element menu and collapsing](common-element-fields.md).

**Error card**
:   The small card the plugin draws instead of an element when it can't read a block. Its
    title says what failed. See [YAML in 5 minutes](yaml-basics.md#when-something-goes-wrong).

**Fence (code block)**
:   The three backticks above and below a block of text. Obsidian calls what's between them
    a code block. The word after the opening backticks, such as `ds-statblock`, is what
    tells the plugin to draw it. Typing `/ds` writes the fence for you.

**Field**
:   One named line inside a block, like `max_stamina: 60`. Each element page has a table of
    its fields.

**Live Preview**
:   The default way Obsidian shows a note you are editing. The plugin's blocks are drawn
    when your cursor is outside the block, and turn back into text when you move the cursor
    into it. See [Getting started](getting-started.md#2-look-at-your-note-two-ways).

**Malice**
:   The Director's resource pool in Draw Steel. The [initiative tracker](initiative-tracker.md#malice)
    keeps it.

**Minion squad**
:   A group of weaker creatures that share one Stamina pool. See the
    [initiative tracker](initiative-tracker.md#minion-squads).

**Properties**
:   The block of notes-about-the-note at the very top of an Obsidian note (also called
    frontmatter). Blocks can't be inserted there.

**Reading view**
:   Obsidian's view for reading a note. It is the view where the plugin's elements are
    always drawn. Switch to it with ++ctrl+e++ (++cmd+e++ on a Mac).

**Reference**
:   A block that points at a compendium entry and shows it, without copying it into your
    note. It updates when you sync. The opposite is a snapshot.

**Snapshot**
:   A full copy of a compendium statblock, ability or featureblock, pasted into your note
    as text you can change. It doesn't update when you sync. See
    [Customize a monster](customizing-a-monster.md).

**Source mode**
:   The mode of Editing view that always shows the raw text, never a drawn element.

**Stamina**
:   A creature's or hero's hit points in Draw Steel. See the [Stamina bar](stamina-bar.md).

**Sync**
:   Downloading the compendium into your vault, or updating the copy already there. See
    [Compendium sync](compendium-sync.md).

**Vault**
:   Your Obsidian folder of notes. The plugin keeps its compendium copy inside it, in a
    folder called `DS Compendium` unless you rename it.

**YAML**
:   The way the text inside a block is written: `name: value` lines and `-` lists. See
    [YAML in 5 minutes](yaml-basics.md).
