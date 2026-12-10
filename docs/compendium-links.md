# Compendium Links

Link to a compendium entry from the middle of a sentence, and a click takes you to it. The
link points at the entry, not at a file, so it keeps working when the compendium's folders
are rearranged in a later release.

A compendium link looks like this:

```markdown
[Vasloria](scc.v1:mcdm.heroes.v1/rule.world/vasloria)
```

The part in square brackets is the text you read. The part after `scc.v1:` is the entry's
**compendium code**. Links like this are already all through the compendium's own notes.

!!! info "Need the whole entry in your note instead?"
    A link only takes you there. To show the entry as a card inside your note, use a
    [reference or a copy](reference-vs-snapshot.md).

## Make a link

1. Put your cursor where the link goes, in **Editing view**.
2. Open the command palette, ++ctrl+p++ / ++cmd+p++, and run
   **Insert Draw Steel: compendium reference**.
3. Search for the entry. **Hold ++shift++ while you pick it** (press ++shift+enter++, or
   hold ++shift++ and click).

The link lands at your cursor, with the entry's name as its text. You need the
[compendium synced](compendium-sync.md) for the search to find anything.

You can also write one by hand. The prefix `scc:` works as well as `scc.v1:`.

## Click a link

**A click works in every view**: Reading view, Live Preview, Source mode and a popout
window. Where it takes you:

| If | Then |
|---|---|
| You have the entry synced | It opens that note in your vault |
| You don't | It opens the entry's page on steelcompendium.io in your browser |
| The code isn't one the plugin recognizes (a typo, or an entry that no longer exists) | A short message says so, and nothing else happens |

The second row is the **Fall back to steelcompendium.io links** setting (**Settings → Draw
Steel Elements → Links**). It is on by default. With it turned off, nothing opens and you get
a short message saying the entry wasn't found.

### Open it somewhere else

These are Obsidian's own shortcuts. Compendium links just follow them.

| Click | Opens in |
|---|---|
| Plain click | The current tab |
| ++ctrl++ / ++cmd++ + click, or middle-click | A new tab |
| ++ctrl+alt++ / ++cmd+alt++ + click | A split beside the current one |
| ++ctrl+alt+shift++ / ++cmd+alt+shift++ + click | A new window |

### While you're editing

In Live Preview, a link you aren't editing looks like ordinary underlined text, and a plain
click follows it. Put your cursor on that line (by clicking into it, or typing nearby) and
Obsidian shows the raw `[text](scc.v1:...)` behind it, as it does for any other link. While
the raw text is showing, a plain click just moves your cursor, so you can edit the words
without leaving the note. Hold ++ctrl++ / ++cmd++ to follow the link anyway.

Source mode always shows the raw text, so there a link always needs ++ctrl++ / ++cmd++ +
click. Obsidian's own links behave the same way.

### When you arrive

A link takes you to the right note in any view. The statblocks, ability cards and other
blocks in that note are drawn as cards in Reading view, and in Live Preview when your
cursor is outside the block. In Source mode you see their text.

---

## What works and what doesn't yet

**Works**

- Clicking a link in Reading view, Live Preview, Source mode and a popout window.
- Opening in a new tab, a split or a new window with Obsidian's usual shortcuts.
- Falling back to steelcompendium.io when you haven't synced the entry.

**Doesn't work yet, or works differently than you might expect**

None of these is a bug, and none stops links from working.

- **Links don't show up in backlinks, the graph view or "unlinked mentions."** Obsidian's
  link index doesn't recognize the `scc.v1:` form as a link to a file in your vault. Clicking
  works regardless. Only Obsidian's own link-tracking features are affected.
- **You can't choose a different link style yet.** There is no option to have the synced
  compendium use wikilinks or plain vault paths instead of `scc.v1:`. The `scc.v1:` form is
  deliberate, and it isn't going away, but an alternative style is planned.
- **A link written inside code is still clickable while you edit.** If you put one in a
  `` `code span` `` or a fenced block, to show someone the syntax, Reading view correctly
  treats it as plain text. Live Preview and Source mode don't yet make that distinction, so
  clicking it there can take you to the entry. Nothing in your note changes.
- **Link text with square brackets in it isn't recognized while editing.** A link written as
  `[the [big] one](scc.v1:...)` opens in Reading view. In Live Preview and Source mode, a
  click only puts your cursor there. Link text without brackets works everywhere, and that
  is what the compendium itself always writes. This only comes up in links you type yourself.

## See also

- [Reference or copy?](reference-vs-snapshot.md): put the entry itself in your note
- [Compendium sync](compendium-sync.md): download the compendium
- [Settings → Links](settings.md#links)
