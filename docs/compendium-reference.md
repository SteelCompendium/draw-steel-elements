# Compendium Reference

Show any entry from the synced Draw Steel compendium in your note: a kit, a condition, a rule,
a monster, an ability. You write one line, the code of the entry, and the plugin draws the
card.

![A compendium reference drawn as a card: the Panther kit, with its equipment, its kit bonuses and its signature ability](Media/scc-reference.png)

| | |
|---|---|
| **Block name** | `ds-scc` (no shorter name) |
| **Fastest way to make one** | Run **Insert Draw Steel: compendium reference** from the command palette, search, and pick an entry |
| **Where your changes go** | Nowhere. The block holds only the code, so the card always shows the entry as you last synced it |
| **Needs the compendium?** | Yes. [Sync it first](compendium-sync.md) |

<div class="grid cards" markdown>

-   **[Use it in a note](#use-it-in-a-note)**

    What gets drawn, and what each message means.

-   **[Set it up](#set-up-a-reference)**

    Find a code and write the block.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

Want a copy you can change instead? That is a snapshot: see
[Reference or copy?](reference-vs-snapshot.md).

## Make one in 30 seconds

1. [Sync the compendium](compendium-sync.md) if you haven't yet.
2. In a note in **Editing view**, open the command palette (++ctrl+p++ / ++cmd+p++) and run
   **Insert Draw Steel: compendium reference**.
3. Type part of a name, pick the entry with ↑ / ↓ and ++enter++.
4. Switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a Mac). The card is there.

## Use it in a note

A reference block is read-only: you can't edit the card, because it isn't in your note.
What you can do:

- **Collapse it.** The card folds down to one line with the entry's real name, such as
  "KIT: Panther", not the code. See
  [The element menu, and collapsing a block](common-element-fields.md).
- **Click the links inside it.** Words in a card that point at other compendium entries are
  links. They open the entry in your vault, or on steelcompendium.io if it isn't synced.
- **Roll on it.** A card with a power roll rolls once you turn rolling on. See
  [Roll dice on ability cards](rolling.md).

### What gets drawn

`ds-scc` draws these kinds of entry:

- **Statblocks:** monsters, retainers, summoned creatures, and beastheart companions (a
  companion's card shows its skills and its level 1 abilities).
- **Abilities, traits and other features**, and **featureblocks** (including dynamic
  terrain).
- **Kits, conditions, rules, ancestries, cultures, careers, classes, titles, perks,
  complications and treasures.**
- **Skills, skill groups, saints, gods, projects, movement, negotiation and monster-group
  lore.** These are plain prose. They draw as a card with the entry's name, a small label
  for what it is ("Skill", "Skill group", "Saint", "God", "Monster group", "Project",
  "Movement", "Negotiation") and its full text, links included.
- **Chapters**, shown compact: the chapter's name, its first paragraph and an **Open
  chapter** link to the synced note, because a chapter can run to many pages. A chapter
  with no text of its own is just its name.

**What a card looks like is not a promise.** The layout changes as the plugin grows. The code
you write is stable; the card it produces is not specified.

### When you see a message instead of a card

| What you see | What it means | What to do |
|---|---|---|
| **Compendium not installed — run "Sync compendium" to render references.** | The plugin can't find any synced compendium entry in your vault | Run **Sync compendium** (see [Compendium sync](compendium-sync.md)) |
| **Not installed locally.** with a **View on steelcompendium.io** link and "Run "Sync compendium" to embed it here." | The compendium is synced, but this entry isn't in your vault. It may be newer than your sync, or the code may have a typo. With the web fallback on, the plugin can't tell which | Sync again, check the code against the link, or open the link to read the entry on the website |
| **Unknown SCC code** followed by the code | Same situation, with **Fall back to steelcompendium.io links** turned off in [Settings → Links](settings.md#links) | Sync again, or fix the code |
| "**…**" **has no renderer in this plugin** | The entry is a kind the plugin can't draw yet | Nothing to fix. Read it in the synced note instead |
| "**…**" **found but not renderable** … **re-sync** | The synced file is from an older compendium release | Sync again |

![A card reading "Not installed locally." with a "View on steelcompendium.io" link and the line Run "Sync compendium" to embed it here.](Media/scc-not-installed.png)

If the body of the block isn't a single code, you get a short message that starts with what is
wrong and ends with "Run "Insert Draw Steel: compendium reference" to search the compendium and
write the block for you." The messages are the checks in
[Set up a reference](#set-up-a-reference) below.

## Set up a reference

There is no YAML in this block. The whole body is **one line: the code of the entry**.

### 1. Get the code

A code names one entry, in three parts: `source/type/item`.

```text
mcdm.heroes.v1/kit/panther
```

You don't have to type one. Ways to get it:

- **Insert Draw Steel: compendium reference** writes the whole block for you.
- In the same search window, hold ++ctrl++ (++cmd++ on a Mac) as you pick an entry. That
  copies the code, as `scc:` followed by the code, and shows a "Copied" notice. If the
  clipboard refuses the copy, the notice says so instead. Open the search again to retry.
- Hold ++shift++ as you pick an entry to insert an inline link for a sentence instead of a
  block, for example `[Panther](scc.v1:mcdm.heroes.v1/kit/panther)`. See
  [Compendium links](compendium-links.md).
- On steelcompendium.io, the code is the tail of an entry's address:
  `https://steelcompendium.io/scc/` followed by the code.

In the search window, type words from the name. Add `type:kit` or `source:mcdm.heroes.v1`
to narrow the list. Each result shows the entry's name, its type, its source and its code.
If nothing is synced yet, the list shows a single **Sync compendium…** row instead.

### 2. Write the block

````markdown
```ds-scc
mcdm.heroes.v1/kit/panther
```
````

Both `mcdm.heroes.v1/kit/panther` and `scc.v1:mcdm.heroes.v1/kit/panther` work (`scc:` works
as well). The block is a reference, so the card always shows the version you last synced.

The command above writes a `ds-scc` block for most entries. For a statblock, an ability or a
featureblock it writes that element's own block (`ds-sb`, `ds-feature` or `ds-featureblock`)
with the same code inside. They draw the same card. You can also type `/ds` and pick
**SCC reference** to get a block with an example code to replace. See
[Writing and editing blocks](writing-blocks.md).

### 3. Start it folded (optional)

Put `collapsed: true` on the line above the code:

````markdown
```ds-scc
collapsed: true
mcdm.heroes.v1/kit/panther
```
````

The plugin reads that line first and then treats the rest as the code.

### What the block accepts

The body must be one code and nothing else. The plugin refuses these, with a message that
starts as shown:

| You wrote | The message starts | Write instead |
|---|---|---|
| An empty block | **Empty block.** | A code |
| A link in double square brackets, or an `@` path | **Wikilink and @path references are not supported here** | The code. (`ds-statblock`, `ds-feature` and `ds-featureblock` do accept those) |
| An inline link such as `[Panther](scc.v1:mcdm.heroes.v1/kit/panther)` | **That is an inline link, not a block body** | Just the code. Inline links belong in a sentence |
| A code inside backticks, or a pasted code fence | **Remove the backticks** | The bare code |
| Several lines, such as YAML | **This block has more than one line** | One line with one code |
| A short name such as `panther` | `panther` **is not a full SCC code** | The full `source/type/item` code |
| `scc.v2:` or another prefix | **is not a supported SCC reference** | `scc.v1:` or no prefix |

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- A reference inside a callout. See
  [Blocks inside callouts and quotes](writing-blocks.md#blocks-inside-callouts-and-quotes).
- Collapsing, with the entry's name on the folded line.
- Rolling on ability cards inside a reference, once rolling is on.
- Printing and PDF export.

**Doesn't work yet, or works differently than you might expect**

- **It needs a synced compendium.** Without one you get a message, not the entry. The
  website link in the message always works.
- **One code, one line.** No several entries in one block, no extra fields. To show two
  entries, use two blocks.
- **You can't edit the card.** To change a monster or an ability, take a snapshot. Snapshots
  exist for statblocks, abilities and featureblocks only. See
  [Reference or copy?](reference-vs-snapshot.md).
- **Projects are plain text for now.** They draw as a prose card, without a project layout.
- **Entries of a brand-new kind may show "no renderer".** Anything the compendium adds that
  the plugin hasn't learned to draw gets that message until the plugin catches up.
- **A typo looks like an entry that isn't synced.** With the website fallback on, a wrong
  code shows the "Not installed locally." card and a link that leads nowhere.

## See also

- [Compendium sync](compendium-sync.md): download and update the compendium
- [Compendium links](compendium-links.md): links to entries inside a sentence
- [Reference or copy?](reference-vs-snapshot.md): when to reference and when to snapshot
- [Statblock](statblock.md), [Feature](Features.md), [Featureblock](featureblock.md): their own blocks accept the same reference
