# Characteristics

Show a hero's five characteristic scores (Might, Agility, Reason, Intuition and Presence) in
one tidy row, with the number above each name.

![The Characteristics element: five scores in a row, the signed number above each name. Might +2, Agility +1, Reason +0, Intuition -1, Presence +3](Media/characteristics.png)

| | |
|---|---|
| **Block name** | `ds-characteristics`. Shorter name that does the same thing: `ds-char` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Characteristics** |
| **Can you click it?** | No. It only shows the numbers you write. To change a score, edit the block |
| **Needs the compendium?** | No |

<div class="grid cards" markdown>

-   **[Use it in a note](#use-it-in-a-note)**

    Collapse it, restyle it, drop it on a Canvas.

-   **[Set it up](#set-it-up)**

    Write the five scores, one line each.

-   **[Field reference](#field-reference)**

    Every line the block understands, in a table.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

Putting a whole hero together? Follow [Track your hero](hero-suite.md).

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `char` and pick **Characteristics**.
   (Or open the command palette, ++ctrl+p++ / ++cmd+p++, and run
   **Insert Draw Steel: Characteristics**.)
3. Click outside the block, or switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a
   Mac). Reading view is the view where blocks always draw. In Live Preview a block draws
   when your cursor is outside it.

You now have a working example row. Change a number and look again. When you're ready to
write your own, go to [Set it up](#set-it-up).

---

## Use it in a note

The row is display only: there is nothing to click. Move your mouse over it and the small
menu appears at its top-right corner. That menu is the same on every element, and its
only button here is **Collapse**.

### Collapse it

Click **Collapse** and the row folds to one line that reads, for example,
`CHARACTERISTICS (2/1/0/-1/3)`: the five scores in the order Might, Agility, Reason,
Intuition, Presence. Click the expand button on that line to open it again. A click is
remembered until you restart Obsidian and is never written into your note.

To make a block start collapsed, or never collapse, see
[The element menu, and collapsing a block](common-element-fields.md).

### Change how it looks

The row is drawn the same way as the characteristics on a [statblock](statblock.md), and it
follows the same two settings. Open **Settings → Draw Steel Elements → Statblock display**
and then **Advanced**:

| Setting | What it does |
|---|---|
| **Characteristics** | **Value over label** (the default) stacks the number above the word. **One line** puts them side by side, like "Might +2". |
| **Boxed first letter** | Adds a small framed M, A, R, I or P beside each score. **Off** (the default), **Letter only** or **Letter and word**. |

These settings change every statblock and every Characteristics row in your vault at once.
A single block can't override them: see
[Per-block overrides](advanced-usage.md#per-block-appearance-overrides).

### Put it on a Canvas

A Characteristics block draws on an [Obsidian Canvas](canvas-character-sheet.md) like
anywhere else, with a small **Read-only** badge in its corner. Since the row never changes
on its own, you lose nothing.

---

## Set it up

!!! tip "Never written YAML before?"
    The text inside the block is called **YAML**. You only need three rules for this page:

    1. Each line is a **name, a colon, a space, and a value**: `might: 2`.
    2. A line starting with **`-`** begins a new item in a list. You won't need one here.
    3. **Indentation matters.** Lines pushed in by the same number of spaces belong
       together. This block has none: every line starts at the left edge.

    The longer version, with pictures: [YAML in 5 minutes](yaml-basics.md).

### 1. The five scores

One line per score. Use plain numbers.

```yaml title="Inside the block"
might: 2          # (1)!
agility: 1
reason: 0         # (2)!
intuition: -1     # (3)!
presence: 3
```

1. Just a number. A plus sign is optional: `might: +2` shows the same thing. Don't put
   quotes around a score: `might: "+2"` shows ++2.
2. A zero shows as **+0**. Leaving a line out does the same.
3. A negative score keeps its minus sign.

The row always shows the five in the same order, whatever order you write them in.

### 2. Size (optional)

Make the numbers or the names bigger or smaller.

```yaml title="Inside the block"
value_height: 4   # (1)!
name_height: 2    # (2)!
```

1. The size of each number. `3` is the normal size, so `6` is twice as big and `2` is
   about two thirds.
2. The size of each name under its number. `1` is the normal size, so `2` is twice as big.

These two lines only change the default look (**Value over label**). In the plain
**One line** look (with **Boxed first letter** off) they do nothing.

### Putting it together

This is the example `/ds` writes. It uses the short block name `ds-char`; both names work.
Copy it with the button in its top-right corner and paste it into a note.

````markdown
```ds-char
might: 2
agility: 1
reason: 0
intuition: -1
presence: 3
value_height: 2
name_height: 1
```
````

---

## Field reference

**Needed?** says whether you have to write the field.

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `might` | Might score. Missing counts as 0 | No | `might: 2` |
| `agility` | Agility score. Missing counts as 0 | No | `agility: 1` |
| `reason` | Reason score. Missing counts as 0 | No | `reason: 0` |
| `intuition` | Intuition score. Missing counts as 0 | No | `intuition: -1` |
| `presence` | Presence score. Missing counts as 0 | No | `presence: 3` |
| `value_height` | Size of the numbers. Normal is 3 | No | `value_height: 4` |
| `name_height` | Size of the names. Normal is 1 | No | `name_height: 2` |

The three [collapse fields](common-element-fields.md) (`collapsible`,
`collapsed` and `collapse_default`) work here too.

---

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- Collapsing from the element menu, and starting collapsed.
- A block on a Canvas. It draws, with a **Read-only** badge.

**Doesn't work yet, or works differently than you might expect**

- **You can't click a score.** Nothing rolls and nothing changes when you click. Edit the
  numbers in the block.
- **No autocomplete inside this block.** Typing a field name inside a `ds-characteristics`
  block doesn't suggest anything yet. Copy the example on this page.
- **Two global settings restyle the row.** **Characteristics** and **Boxed first letter**
  change every row at once and can't be set for one block.
- **`value_height` and `name_height` only work in the default look.** In the plain
  **One line** look they are ignored.
- **A word where a number belongs shows N/A.** `might: strong` draws **N/A** for Might.

## See also

- [Track your hero](hero-suite.md): a hero in a session note, step by step
- [Build a character sheet in Canvas](canvas-character-sheet.md)
- [Values row](values-row-element.md): any named numbers, such as Size, Speed and Stability
- [Statblock](statblock.md): the same row inside a monster
- [Settings → Statblock display](settings.md#statblock-display)
