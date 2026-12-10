# Style Your Statblocks

Statblocks can be laid out several ways: cards or a flat list, roomy or compact, one column
or two. It's a setting, not something you write into the block, so changing it restyles
every statblock in your vault at once.

New to the plugin? Start with [Getting started](getting-started.md).

## 1. Start with a preset

Open **Settings → Draw Steel Elements → Statblock display**. The first row is **Preset**:

| Preset | The look |
|---|---|
| **Steel card** | The plugin's own look, and the default |
| **Sourcebook** | The flat, book-style layout |
| **Index card** | Compact, for quick reference at the table |

![The Statblock display settings page](Media/settings-statblock.png)

Pick one and watch the preview at the bottom of the page change. That preview is a real
statblock rendered by the real plugin, so what you see is what your notes will look like.

A preset just sets the nine options below it in one go. Change any single one afterwards and
the box reads **Custom**. Nothing is lost: it simply isn't one of the three named bundles
any more.

## 2. Fine-tune the controls

The four on the main page are the ones that change the shape of a card most:

| Setting | Choices |
|---|---|
| **Feature style** | Abilities as **Cards** or as a **Flat list** |
| **Density** | **Comfortable** or **Compact** |
| **Feature columns** | **Single column**, or **Side-by-side (wide)** on a wide screen |
| **Secondary stats** | The Immunity / Weakness / Movement block as a **Grid**, a **Grid (centered)**, or a hairline **Ledger** |

Side-by-side is worth a look if you read on a wide window:

![A statblock in two columns](Media/statblock-side-by-side.png)

Under **Advanced** on the same page are three more, all matching the website's own options:
**Characteristics**, **Boxed first letter** and **Villain actions** (listed inline, or
gathered into one collapsible band).

Two more that a preset also writes, **Keyword display** and **Distance + target**, live on
the **Feature display** page, because they restyle the ability card itself wherever it
appears rather than the statblock around it.

Feature blocks (Malice, Dynamic Terrain) have their own page, **Featureblock display**, with
the same idea and a featureblock in the preview.

Every option is described one by one in the [settings guide](settings.md#statblock-display).

## 3. Make the text bigger

**Settings → Draw Steel Elements → Typography**:

- **Text size** (60%–140%) scales the text inside every Draw Steel element.
- **Card size** (30%–120%) scales whole cards.
- **Title font**, **Body font** and **Controls font**: pick from the list, or type any font
  you have installed. "Default (Obsidian vault fonts)" keeps your vault's own.

Fonts apply everywhere, including print and export. Text size and Card size are screen
only: print and export always use 100%.

## 4. Change just one block

Occasionally you want one statblock to differ, such as a compact one in a busy session
note. A block can pin its own layout with a `prefs:` line at the top of the block:

```yaml title="Inside the block"
prefs:
  sbDensity: compact      # (1)!
  sbFeatureStyle: flat    # (2)!
```

1. `sbDensity` is the **Density** setting: `compact` or `comfortable`.
2. `sbFeatureStyle` is **Feature style**: `flat` or `card`.

Leave the rest of the block as it is. The names are the setting keys, listed in
[Per-block overrides](advanced-usage.md#per-block-appearance-overrides). Three settings
change a card's *structure* rather than its styling (Characteristics, Boxed first letter,
Villain actions), and all the typography settings are deliberately global only.

## Printing and PDFs

Everything you pick carries into print and export. Villain actions are always shown open in
print, whatever the band setting says, because paper has no disclosure triangles.

---

## What works and what doesn't yet

**Works**

- Three presets, and a live preview that shows your change before you leave the page.
- Per-block overrides for the layout settings.
- Print and PDF export that follow your layout.

**Doesn't work yet, or works differently than you might expect**

- **One setting restyles every statblock.** To make a single statblock different, use a
  `prefs:` line.
- **Three layout settings can't be set per block.** Characteristics, Boxed first letter and
  Villain actions are global only. Naming one in `prefs:` is ignored.
- **Fonts and sizes can't be set per block.** They are global only.

## See also

- [Settings](settings.md): every page, every option
- [Statblock](statblock.md): the fields themselves
- [Per-block overrides, print and narrow panes](advanced-usage.md): `prefs:` in full
