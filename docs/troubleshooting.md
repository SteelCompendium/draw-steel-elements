# Something Isn't Working

Find the symptom that matches what you see, then follow the steps under it. If none fits,
[What works and what doesn't yet](known-limitations.md) lists the limits we already know about.

<div class="grid cards" markdown>

-   **[My block shows as plain code](#my-block-shows-as-plain-code)**

    Grey text where a card should be.

-   **[A card says "failed to render"](#a-card-says-failed-to-render)**

    An error card instead of the element.

-   **[A card says the compendium isn't there](#a-card-says-the-compendium-isnt-there)**

    "Compendium not installed" or "Not installed locally".

-   **[My clicks aren't saved](#my-clicks-arent-saved)**

    A notice says a change was not saved, or nothing happens when you click.

</div>

## My block shows as plain code

You see grey text with your block's lines in it, and no card. The plugin never saw the
block, or Obsidian isn't drawing it right now. Go down this list in order:

1. **Check which view you are in.** In **Source mode** you only ever see text. Switch to
   **Reading view** with ++ctrl+e++ (++cmd+e++ on a Mac), or turn Source mode off. See
   [the two ways to look at a note](getting-started.md#2-look-at-your-note-two-ways).
2. **In Live Preview, move your cursor out of the block.** Live Preview shows the text
   while your cursor is inside the block, and draws the card when it is outside.
3. **Check the name after the three backticks.** A misspelled name (`ds-statbock`) is just
   code to Obsidian. The names are listed on the [home page](index.md#elements). Copy one
   from there, or let `/ds` write the block for you
   ([Writing and editing blocks](writing-blocks.md)).
4. **Check the plugin is switched on.** Open **Settings → Community plugins** and make
   sure **Draw Steel Elements** is on. The plugin needs Obsidian 1.13.0 or newer.
5. **Check the closing fence.** If the closing three backticks are missing, Obsidian treats
   the rest of your note as code.
6. **Is the block in a plain quote?** A line that starts with `>` but isn't a callout isn't
   drawn in Live Preview. Use a callout, or switch to Reading view. See
   [Blocks inside callouts and quotes](writing-blocks.md#blocks-inside-callouts-and-quotes).

## A card says "failed to render"

That is an **error card**. It means the plugin found your block but couldn't draw it. Your
note is not changed. The card's title reads **`<Element>: failed to render (<stage>)`**, and
the line under it says what's wrong.

Find the line in the table that looks like yours:

| What the card says | What it usually means | What to do |
|---|---|---|
| Title ends in **(parse)** | The text isn't valid YAML: a missing space after a colon (*Implicit keys need to be on a single line*), crooked indentation, or a Tab | Check each line against the [YAML rules](yaml-basics.md#when-something-goes-wrong). Copy a working example from the element's page and change it |
| **The block did not match its schema:** and a list such as **max_stamina must be a whole, positive number.** | A value is the wrong kind, such as a word where a number goes | Fix the field the line names. The element's field table shows what it wants |
| **`max_stamina is required - please specify the maximum stamina value for this stamina bar`** | A needed field is missing | Add the line. The **Needed?** column in the element's field table shows what a block must have |
| **`type: must be object`** | The block isn't a list of `name: value` lines. Usually a colon with no space after it in a one-line block, like `max_stamina:20` | Add the space after the colon |
| **Hero 'Aria' is missing or has an invalid 'max_stamina' field.** (initiative tracker) | A hero or creature needs a name and a whole-number `max_stamina` | Add the missing line, or point it at a statblock that has them |
| **Failed to resolve hero (or creature) statblock reference …** (initiative tracker) | The note or code after `statblock:` couldn't be found | Check the spelling and the full path. A compendium code must start with `scc.v1:` (or `scc:`). [Sync the compendium](compendium-sync.md), then hold ++ctrl++ (++cmd++ on a Mac) as you pick the creature in **Insert Draw Steel: compendium reference** to copy it with the prefix |
| **Unknown SCC code** followed by a code | The code isn't in your synced compendium | Sync again, or copy the code with **Insert Draw Steel: compendium reference** |
| **Invalid skill …** **Must be one of the official Draw Steel skills** (Skills) | A name in `skills:` isn't on the official list | Use the official name, or put it in `custom_skills`, as the card says |
| **Reference nesting too deep** | References inside references go too far | Remove a level of nesting |

Why the stage word matters, and how to read a card, is in
[YAML in 5 minutes](yaml-basics.md#when-something-goes-wrong).

??? note "A mistake that shows no error at all"
    A misspelled field name is **ignored**, not reported. The card draws, but that setting
    stays at its default. If a change isn't showing up, compare the spelling with the
    element's field table. The Skills block is the exception: it shows an error card that
    names the line it doesn't know. See
    [Mistakes that don't show an error card](yaml-basics.md#mistakes-that-dont-show-an-error-card).

## A card says the compendium isn't there

Two messages mean the same thing: the entry isn't in the copy of the compendium in your vault.

- **Compendium not installed — run "Sync compendium" to render references.** Nothing is
  synced yet. Run **Sync compendium** from the command palette, or press **Sync** in
  **Settings → Draw Steel Elements → Compendium**.
- **Not installed locally.** The compendium is synced, but this entry isn't in it. Sync
  again for a newer release. If it still shows, check the code for a typo: a wrong code
  looks the same. The **View on steelcompendium.io** link on the card opens the entry on the
  website when the code is right.

See [Sync the compendium](compendium-sync.md) and
[Compendium reference](compendium-reference.md#when-you-see-a-message-instead-of-a-card).

## My clicks aren't saved

- **A notice says "a change to a block … was not saved — the block changed on disk first."**
  The note changed underneath the block before your click was written (an undo, an edit in
  another pane, or a sync). Click again. The plugin shows this instead of overwriting the newer text.
- **A notice says "blocks inside lists can't be edited yet."** The block sits indented under
  a `-` or `1.` bullet. It draws, but it can't save. Move it out of the list, or into a
  callout.
- **The card shows a "Read-only" badge and nothing responds.** It's on an Obsidian
  **Canvas**, where elements are read-only. To change a number, double-click the card and
  edit the text. Keep elements you play with in ordinary notes. See
  [Build a character sheet in Canvas](canvas-character-sheet.md).

## Still stuck?

- Open [Words used in these docs](glossary.md) if a term here is new.
- Start over from a working example: type `/ds` in a note, pick the element, and change one
  thing at a time.
- Check the element's own page. Each one ends with
  **What works and what doesn't yet**.
