# Reference or Copy?

Once you have [synced the compendium](compendium-sync.md), two commands put an entry in
your note. They make **opposite promises**, so pick on purpose.

| | **Insert Draw Steel: compendium reference** | **Insert Draw Steel: compendium block (snapshot)** |
|---|---|---|
| What lands in your note | A code: one short line inside a block | The entry's full text, as YAML |
| When the compendium updates | Your card updates too | Your copy stays as you left it |
| Can you edit it? | No. It isn't in your note | Yes. That is the point |
| What it works for | Anything the plugin can draw | Statblocks, features and featureblocks only |
| Use it for | Official content you just want to read | Homebrew, reskins, "the same but nastier" |

Neither is better. **Reference** the monsters you run as written. **Copy** the ones you
intend to change.

## A reference

1. Put your cursor where you want the entry, in **Editing view**.
2. Open the command palette, ++ctrl+p++ / ++cmd+p++, and run
   **Insert Draw Steel: compendium reference**.
3. Search for the entry and press ++enter++.

The block that lands in your note holds the entry's code and nothing else:

````markdown
```ds-scc
mcdm.heroes.v1/kit/panther
```
````

For a statblock, an ability card or a featureblock the plugin uses that element's own block
name instead, with the same code inside (`ds-sb`, `ds-feature` or `ds-featureblock`):

````markdown
```ds-sb
mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker
```
````

Things to know:

- **It always shows the version you have synced.** The block looks the code up every time
  the note draws. Sync again and the card changes.
- **The code is stable. The card is not.** Layouts change as the plugin develops, so don't
  build anything that depends on a card's exact shape.
- **No synced copy, no card.** If the code isn't in your vault, the block says so and offers
  a link to the entry on steelcompendium.io.
- **Not every kind of entry has a card yet.** What `ds-scc` can draw, and what it can't yet,
  is on [Compendium reference](compendium-reference.md).

While the search list is open, how you pick an entry changes what you get:

| Pick it with | You get |
|---|---|
| ++enter++ or a click | The reference block above |
| ++shift++ held down | An inline link for a sentence: [Compendium links](compendium-links.md) |
| ++ctrl++ (++cmd++ on a Mac) held down | The entry's code copied to your clipboard, written `scc:` followed by the code. Nothing is inserted |

## A copy (snapshot)

1. Put your cursor where you want the creature, in **Editing view**.
2. Open the command palette and run **Insert Draw Steel: compendium block (snapshot)**.
3. Search for the entry and press ++enter++.

The whole entry lands in your note as YAML you can edit. That is the starting point for
homebrew: take a goblin, raise its Stamina, give it a new ability, rename it, and it's yours.
[Customize a monster](customizing-a-monster.md) walks through it.

Things to know:

- **It never follows the compendium again.** Your edits are the whole point, so a sync
  would never overwrite them. A sync only ever touches files the plugin itself installed,
  and your note is not one of them.
- **Only three kinds can be copied:** statblocks, features and featureblocks. The
  search for this command lists only those. Everything else is reference-only.
- **A few `metadata:` lines come along.** Most of the compendium's `metadata:` block is
  left out of the copy, because editing it changes nothing on the card. The few lines the
  card does read, such as the entry's code, are kept. Leave those alone.

## Which one do I want?

- **I only need to read it at the table.** Reference.
- **I want it to stay up to date.** Reference.
- **I want to change a number, an ability or a name.** Copy.
- **I want to mention it in a sentence.** An [inline link](compendium-links.md).
- **I started with a reference and now want to change it.** Run the snapshot command for the
  same entry, then delete the reference block.

## What works and what doesn't yet

**Works**

- Both commands, in Reading view and Live Preview. In Live Preview a block is drawn when
  your cursor is outside it.
- Inserting inside a callout or under a list item. Every line of the block keeps its
  prefix.

**Doesn't work yet, or works differently than you might expect**

- **A copy of a kit, a condition or a rule isn't offered.** Only statblocks, features and
  featureblocks can be copied. Use a reference for the rest.
- **A reference can't be edited.** To change anything, make a copy.
- **A copy doesn't update.** If the compendium fixes a typo in the entry, your copy keeps the
  old text.
- **No inserts inside another block or the note's properties.** The cursor has to be
  outside any block, and below the properties at the top of the note.

## See also

- [Compendium sync](compendium-sync.md): download the compendium and keep it up to date
- [Compendium reference](compendium-reference.md): what a `ds-scc` block draws
- [Compendium links](compendium-links.md): inline links to entries
- [Customize a monster](customizing-a-monster.md): the homebrew loop, step by step
- [Writing and editing blocks](writing-blocks.md): the other insert commands
