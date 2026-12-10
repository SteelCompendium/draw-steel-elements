# Horizontal Rule

A decorative divider line to separate sections of a note: a thin line that fades out at both
ends, with a small diamond in the middle.

![The horizontal rule: a thin line fading out at both ends, with a small diamond in the middle](Media/horizontalRule.png)

| | |
|---|---|
| **Block name** | `ds-hr`. The longer name that does the same thing: `ds-horizontal-rule` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Horizontal rule** |
| **Where your changes go** | Nowhere. It has no settings and nothing to click |
| **Needs the compendium?** | No |

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `hor` and pick **Horizontal rule**. (Or open
   the command palette, ++ctrl+p++ / ++cmd+p++, and run **Insert Draw Steel: Horizontal
   rule**.)
3. Switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a Mac).

The command writes a block with one placeholder line inside, `# fill in fields`. Leave it or
delete it: the rule draws the same either way.

## Set it up

There is nothing to write. A block with nothing in it is the whole element:

````markdown
```ds-hr
```
````

There is no YAML and there are no fields: the rule has no options for width, style or
spacing.

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- Printing and PDF export.

**Doesn't work yet, or works differently than you might expect**

- **No options.** You can't change its width, its style or its spacing. The plugin's
  [settings](settings.md) don't touch it either.
- **No hover menu and no collapse.** There is nothing to fold, so the small panel other
  elements show at their top-right corner isn't there.
- **It is not Markdown's own rule.** Writing three dashes (`---`) on a line still gives you
  Obsidian's plain line. This block gives you the decorated one.

## See also

- [Statblock](statblock.md) and [Featureblock](featureblock.md) draw the same diamond divider
  between their header and their features
- [Writing and editing blocks](writing-blocks.md)
