# Stamina Bar

A hero's Stamina in one glance: current, maximum and temporary Stamina, plus Recoveries, Catch
Breath, and the Winded and Dying states. It works in a session note or on a
[Canvas character sheet](canvas-character-sheet.md), and it saves every change back into your
note.

![The Stamina bar in use: the Stamina window opens, damage is applied, and a Recovery is spent to catch a breath](Media/stamina-bar.gif)

| | |
|---|---|
| **Block name** | `ds-stamina-bar`. Shorter names that do the same thing: `ds-stamina`, `ds-stam` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Stamina bar** |
| **Where your changes go** | Into the block itself. Close the note, come back tomorrow, and your Stamina is where you left it |
| **Needs the compendium?** | No |

<div class="grid cards" markdown>

-   **[Use it at the table](#use-it-at-the-table)**

    Take damage, heal, spend Recoveries and catch your breath.

-   **[Set it up](#set-it-up)**

    Write the block, one step at a time.

-   **[Field reference](#field-reference)**

    Every line the block understands, in a table.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

Building a whole hero in one note? Follow [Track your hero](hero-suite.md).

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `stam` and pick **Stamina bar**.
   (Or open the command palette, ++ctrl+p++ / ++cmd+p++, and run
   **Insert Draw Steel: Stamina bar**.)
3. Switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a Mac).

You now have a working bar. Click it: nothing you do can break it. To track your own hero,
go to [Set it up](#set-it-up).

---

## Use it at the table

![A Stamina bar showing 31 of 48 with 4 temporary Stamina, and below it a row of ten Recovery markers, six of them filled, and a Catch Breath button](Media/stamina-bar.png)

From top to bottom:

1. **The crest and the word "Stamina"**, with the state beside it when it matters: **Winded**
   or **Dying**.
2. **The numbers**: current Stamina large, a slash, then the maximum. Temporary Stamina
   shows as a small **+4** chip beside them.
3. **The gauge**.
4. **Recoveries** (only if you set them up): a row of markers, and the **Catch Breath**
   button at the right.

!!! info "Every change is saved in your note"
    The bar writes Stamina and Recoveries back into the block's text. Close Obsidian and
    reopen it, or open the note on another device that syncs your vault, and the numbers are
    exactly where you left them.

### Read the gauge

The gauge isn't a plain left-to-right fill, on purpose.

- **Zero is a marked line, not the left edge.** Stamina fills to the right of it. The
  engraved stretch to its left is the range below zero that a hero has (down to minus half
  their maximum). It only fills once you're actually in it, so a full bar always means
  Stamina you have.
- **Temporary Stamina is a plate at the end of the fill**, on the same scale. When you have
  some, the scale widens to the maximum plus the temporary Stamina, and a small mark shows
  where your real maximum sits.
- **The state is never only a color.** The crest changes shape: a shield (steady), a shield
  with an alert mark (**Winded**), and a skull (**Dying**). The state word says it too.

**Winded** means your Stamina is half your maximum or below (rounded down). **Dying** means
0 or below.

### Change Stamina (damage, healing, temporary Stamina)

**Click the bar.** (From the keyboard: Tab to it and press ++enter++ or ++space++.) The
Stamina window opens.

![The Stamina window: an Apply box with Damage and Healing buttons on the left, the Stamina and Temporary Stamina steppers in the middle, quick buttons on the right, Reset at the bottom left and an apply button at the bottom right](Media/stamina-bar-modal.png)

<!-- SC419-MEDIA: stamina-bar-modal.png | the Stamina window for a bar that tracks Recoveries, so the quick button reads Spend Recovery | modal/obsidian/body: a stamina bar with recoveries and recoveries_max -->

The window has three parts. **Nothing is saved until you press the button in the
bottom-right corner.** That button's label tells you what it will do (for example
"Lose 7 Stamina" or "Gain 4 Temp Stamina"). While nothing has changed it reads **No Stamina
Change**. **Reset** (bottom left) undoes what you've set up so far, and closing the window
saves nothing.

**To apply damage or healing:**

1. Type the amount in the **Apply** box.
2. Click **Damage** or **Healing**. Damage uses up temporary Stamina first, then Stamina.
3. Press the bottom-right button.

**To set a number directly:** use the **−** and **+** buttons beside the Stamina value (one
point at a time), or type a new value into the box. **Temporary Stamina** has its own **−**
and **+** and its own box underneath. Stamina can't go above your maximum, or below minus half
of it.

**Quick buttons** on the right:

| Button | What it does |
|---|---|
| **Kill** | Sets Stamina to minus half your maximum. Removes all temporary Stamina |
| **Full Heal** | Sets Stamina back to the maximum. Removes all temporary Stamina |
| **Spend Recovery** (when the bar tracks Recoveries) | Heals one third of your maximum Stamina (rounded down) and spends one Recovery. Greyed out, with the reason as its tooltip, when you have none left or nothing to heal |
| **Heal Recovery Value** (when the bar doesn't track Recoveries) | Heals the same amount and spends nothing. The first time you press it in a window, it asks you to confirm. **Cancel** changes nothing |

These buttons stage a change like the others. Press the bottom-right button to save it.

<a id="recoveries-and-winded"></a>

### Change Recoveries

Add Recoveries to your block (see [Set it up](#3-recoveries)) and a row of markers appears
under the bar. Filled markers are Recoveries you still have. Markers come in groups of four.

- **Click a marker to set the count.** Click the last filled marker to spend exactly one.
  Click the first empty one to get exactly one back. Click further along to change several in
  one click, because the game can take Recoveries in multiples.
- **With the keyboard:** Tab to the row, then use the arrow keys to step by one (right and up
  add, left and down subtract). ++home++ empties it and ++end++ fills it. A click leaves the
  keyboard on the row, so you can carry on with the keys.
- **Every change offers an Undo** in the notice that appears, for example
  "Recoveries: 6 → 5".

Prefer a safer way to edit? Turn on **Settings → Draw Steel Elements → Element defaults →
Advanced → Edit Recoveries with a popover**. Then a click on the row (or an arrow key) opens a
small **−** / **+** popover instead of changing the count straight away, so no single stray
input can change it.

### Catch Breath

**Catch Breath** (the button with the wind icon at the right of the Recoveries row) spends
one Recovery to heal one third of your maximum Stamina (rounded down), up to your maximum.
Hover it to see its name. The notice that follows offers **Undo**, for example "Caught breath:
+16 Stamina, −1 Recovery".

It's greyed out, and the tooltip says why, when:

- you have no Recoveries left;
- you're **Dying** (at 0 Stamina or below);
- you're already at maximum Stamina;
- the Recovery value is 0 (a maximum of 2 or less).

So it never spends a Recovery for nothing. The popover's **Catch breath** button follows the
same rule.

### Collapse it

Hover the bar and use the collapse chevron at the top-right corner. Collapsed, the bar reads
as one line, `STAMINA (31/48)`. See
[The element menu, and collapsing a block](common-element-fields.md).

---

## Set it up

Everything above comes from a few lines of text inside the block. Switch to **Editing view**
to change them, and back to **Reading view** to see the result.

!!! tip "Never written YAML before?"
    The text inside the block is called **YAML**. You only need three rules for this page:

    1. Each line is a **name, a colon, a space, and a value**: `max_stamina: 48`.
    2. A line starting with **`-`** begins a new item in a list. You won't need one here.
    3. **Indentation matters.** Lines pushed in by the same number of spaces belong
       together. This block has none: every line starts at the left edge.

    The longer version, with pictures: [YAML in 5 minutes](yaml-basics.md).

### 1. Maximum Stamina

```yaml title="Inside the block"
max_stamina: 48   # (1)!
```

1. The only line you must write: a whole number. It's what a full bar means.

### 2. Where you are now

```yaml title="Inside the block"
current_stamina: 31   # (1)!
temp_stamina: 4       # (2)!
```

1. Stamina right now. **Write it:** if you leave it out, the bar starts at 0.
2. Optional: temporary Stamina, on top of the current Stamina. Leave it out for none.

### 3. Recoveries

```yaml title="Inside the block"
recoveries: 6        # (1)!
recoveries_max: 10   # (2)!
```

1. How many Recoveries you have left.
2. The size of your pool. This line is what **turns Recoveries on**: it adds the marker row
   and the **Catch Breath** button.

Leave out `recoveries_max` and the bar shows no markers and no button. If you write
`recoveries_max` but not `recoveries`, you start with none left.

### 4. Bar thickness (optional)

```yaml title="Inside the block"
height: 1.5   # (1)!
```

1. A multiplier for how thick the bar is. `1` is normal.

### Putting it together

This is the example `/ds` writes. It uses the short block name `ds-stam`; the longer names work
too. Copy it with the button in its top-right corner and paste it into a note.

````markdown
```ds-stam
max_stamina: 20
current_stamina: 15
temp_stamina: 5
```
````

A bar with 15 of 20 Stamina and 5 temporary. It has no Recoveries. Here's a hero with the
lot:

````markdown
```ds-stamina-bar
max_stamina: 48
current_stamina: 31
temp_stamina: 0
recoveries: 6
recoveries_max: 10
```
````

---

## Field reference

**Needed?** says whether you have to write the field.

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `max_stamina` | Maximum Stamina. A whole number | Yes | `max_stamina: 48` |
| `current_stamina` | Stamina right now. Starts at 0 if you leave it out | No, but write it | `current_stamina: 31` |
| `temp_stamina` | Temporary Stamina, added on top. Starts at 0 | No | `temp_stamina: 5` |
| `recoveries` | Recoveries left. If `recoveries_max` is set and this isn't, you start with none | No | `recoveries: 6` |
| `recoveries_max` | The size of the Recoveries pool. Writing it turns on the markers and **Catch Breath** | No | `recoveries_max: 10` |
| `height` | A multiplier for how thick the bar is. Defaults to 1 | No | `height: 1.5` |
| `style` | `default`, or `sheet`. Defaults to `default`. `sheet` isn't available yet: see below | No | `style: default` |
| `collapsible` | `false` stops the bar from collapsing. See [the element menu](common-element-fields.md) | No | `collapsible: false` |
| `collapsed` | `true` starts the bar collapsed. `collapse_default` is an older spelling of the same thing | No | `collapsed: true` |

---

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- A bar inside a callout. Clicking saves back into the callout. See
  [Blocks inside callouts and quotes](writing-blocks.md#blocks-inside-callouts-and-quotes).
- Narrow panes. In a pane about 400 pixels wide or less (a split view, say), the bar folds into
  two lines: the numbers and gauge on one, the Recovery markers and **Catch Breath** on the
  next.
- Keyboard use: the bar, the marker row and the Stamina window all work without a mouse.
- Field suggestions while you type. See
  [Autocomplete inside a block](writing-blocks.md#autocomplete-inside-a-block).

**Doesn't work yet, or works differently than you might expect**

- **`style: sheet` shows a notice instead of a bar.** It reads "Sheet style is not
  implemented, use default style". Leave `style` out, or set it to `default`.
- **On a Canvas the bar is read-only.** It draws, but you can't click it to change it. See
  [Build a character sheet in Canvas](canvas-character-sheet.md).
- **Inside a list item, nothing saves.** A bar indented under a `-` or `1.` bullet draws, but
  clicks aren't saved. Move it out of the list, or into a callout.
- **The bar doesn't work out your maximum or Recovery count.** It doesn't know your class, kit
  or level, so type the numbers in.

## See also

- [Track your hero](hero-suite.md): a Stamina bar, a Counter and Characteristics in one note
- [Initiative tracker](initiative-tracker.md): the same Stamina window, for a whole encounter
- [Settings](settings.md#element-defaults): **Edit Recoveries with a popover**
