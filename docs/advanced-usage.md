# Per-Block Overrides, Print and Narrow Panes

For when one block should look different from the rest, or when you care how things print or
fit in a small pane. Nothing here is needed to use the plugin:
[Getting started](getting-started.md) is the whole basic loop.

## Per-block appearance overrides

Appearance is global by design: [Settings](settings.md) restyles every block at once. When
you want **one block** to differ, such as a compact statblock in a busy session note, add a
`prefs:` line to that block.

1. Open the note in **Editing view**.
2. Add `prefs:` as a line of its own at the top of the block, and indent the settings you
   want to change underneath it.
3. Switch to **Reading view** to see it.

```yaml title="Inside the block"
prefs:
  sbDensity: compact      # (1)!
  sbFeatureStyle: flat    # (2)!
```

1. The name of the setting (here **Density**), then a colon, a space and one of its values.
2. Each setting is its own line, indented the same amount.

Things to know:

- **It changes only that block.** Every other block keeps following your settings.
- **The rest of the block is untouched.** `prefs:` is set aside before the block is read, so
  it never clashes with the element's own fields.
- **It survives clicks.** If you use a tracker, the `prefs:` lines are still there after the
  tracker saves.
- **Anything it can't use is skipped.** A name the plugin doesn't know, or a setting that
  can't be overridden, writes a warning to Obsidian's developer console and the block draws
  normally. There is no error card.

### Which settings you can override

| Key | The setting it changes | Values |
|---|---|---|
| `sbFeatureStyle` | **Feature style** (Statblock display) | `card` (Cards), `flat` (Flat list) |
| `sbDensity` | **Density** | `comfortable`, `compact` |
| `sbColumns` | **Feature columns** | `single` (Single column), `wide` (Side-by-side) |
| `sbStats` | **Secondary stats** | `grid`, `gridc` (Grid, centered), `ledger` |
| `kwUsage` | **Keyword display** (Feature display) | `crest` (Chips), `text` (Inline text), `grid`, `ledger` |
| `distTarget` | **Distance + target** (Feature display) | `grid`, `text` (Inline text), `ledger` |
| `fbFeatureStyle` | **Feature style** (Featureblock display) | `card`, `flat` |
| `fbStats` | **Stat line** (Featureblock display) | `grid`, `ledger` |
| `sbSticky` | **Sticky mini-header** | `on`, `off` |
| `sbStickyMeta` | **Sticky mini-header: include secondary stats** | `on`, `off` |
| `reduceMotion` | **Reduce motion** (Appearance) | `true`, `false` |
| `portraits` | **Initiative portraits** (Appearance) | `on`, `off` |

??? note "What can't be overridden, and why"
    The three settings that change a card's *structure* rather than its styling are global
    only: **Characteristics** (`sbCharLine`), **Boxed first letter** (`sbCharBox`) and
    **Villain actions** (`sbVillain`). The view reads them while it is building the card, so
    a per-block override would pair one block's structure with another's styling and draw
    something broken.

    The typography settings (fonts and the size scales) are global for a different reason:
    they are applied to the whole page, not per card.

    Naming any of these in a block's `prefs:` is skipped, with the console warning above.

## Narrow panes

Elements reflow in a narrow pane (a split view, say) instead of being squeezed. For example,
in a pane about 400 pixels wide or less, the Stamina bar and its Recovery markers wrap onto
two lines.

A statblock's [sticky mini-header](settings.md#statblock-display) reflows the same way. In a
narrow pane it drops its second line (the secondary stats). In a very narrow pane it drops
the stat pills too, and keeps just the creature's name and role, which is the question a
pinned header is there to answer.

## Print and PDF export

Everything draws in a print layout when you print or export to PDF, and the layout you picked
in Settings carries over.

- **Text size and Card size always print at 100%**, whatever you set on screen. A scale that
  helps you read a screen ruins a page.
- **Villain actions are always open in print**, even with the collapsible band selected.
- **The Winded and Dying states fall back to a badge** beside the Recovery markers, since the
  on-screen look leans on color and motion.
- **A collapsed block prints in full**, and the hover menu isn't printed. See
  [The element menu, and collapsing a block](common-element-fields.md).

---

## What works and what doesn't yet

**Works**

- `prefs:` on the layout settings in the table above.
- Printing and PDF export of every element.

**Doesn't work yet, or works differently than you might expect**

- **Only the settings in the table can be set per block.** Fonts, sizes and the three
  structure settings are global only.
- **A mistake in `prefs:` doesn't show on the page.** You'll find it in the developer
  console, not in an error card.

## See also

- [Roll dice on ability cards](rolling.md)
- [Build a character sheet in Canvas](canvas-character-sheet.md): elements on a canvas, and why they're read-only
- [Reference or copy?](reference-vs-snapshot.md)
- [Style your statblocks](styling-statblocks.md)
- [Settings](settings.md)
