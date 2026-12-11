# Values Row

Show a row of named values, such as a creature's Size, Speed and Stability, each with its
name under it.

![The Values row element: three boxes in a row. Speed 5, Size 1M and Stability 0, each with its name under the value](Media/values-row.png)

| | |
|---|---|
| **Block name** | `ds-values-row`. Shorter names that do the same thing: `ds-vr`, `ds-value-row` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Values row** |
| **Can you click it?** | No. It only shows what you write. To change a value, edit the block |
| **Needs the compendium?** | No |

<div class="grid cards" markdown>

-   **[Use it in a note](#use-it-in-a-note)**

    Collapse it, or drop it on a Canvas.

-   **[Set it up](#set-it-up)**

    Write your values, one line each.

-   **[Field reference](#field-reference)**

    Every line the block understands, in a table.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

Putting a whole hero together? Follow [Track your hero](hero-suite.md).

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `values` and pick **Values row**.
   (Or open the command palette, ++ctrl+p++ / ++cmd+p++, and run
   **Insert Draw Steel: Values row**.)
3. Click outside the block, or switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a
   Mac). Reading view is the view where blocks always draw. In Live Preview a block draws
   when your cursor is outside it.

You now have a working example row. Change a number and look again. When you're ready to
write your own, go to [Set it up](#set-it-up).

---

## Use it in a note

The row is display only: there is nothing to click. Each value is drawn big, with its name
under it, in the order you wrote them. On a narrow window (600 pixels wide or less) the
values stack in a single column instead of a row.

### Collapse it

Move your mouse over the row and the small menu appears at its top-right corner. Click
**Collapse** and the row folds to one line that reads, for example, `VALUES (3 values)`.
Click the expand button on that line to open it again. A click is remembered until you
restart Obsidian and is never written into your note.

To make a block start collapsed, or never collapse, see
[The element menu, and collapsing a block](common-element-fields.md).

### Put it on a Canvas

A Values row draws on an [Obsidian Canvas](canvas-character-sheet.md) like anywhere else,
with a small **Read-only** badge in its corner. Since the row never changes on its own, you
lose nothing.

---

## Set it up

!!! tip "Never written YAML before?"
    The text inside the block is called **YAML**. You only need three rules for this page:

    1. Each line is a **name, a colon, a space, and a value**: `value_height: 2`.
    2. A line starting with **`-`** begins a new item in a list (a new value).
    3. **Indentation matters.** Lines pushed in by the same number of spaces belong
       together. Copy an existing value line and change it, rather than typing one from
       scratch.

    The longer version, with pictures: [YAML in 5 minutes](yaml-basics.md).

### 1. Your values

Start a list called `values`. Each value is one `-` line, written as `Name: value`.

```yaml title="Inside the block"
values:
  - Size: 1M       # (1)!
  - Speed: 5       # (2)!
  - Stability: 0
```

1. The name comes first, then a colon and a space, then the value. The value can be a number
   or a few letters, such as `1M`.
2. Each `-` is indented the same amount, so they all belong to `values`.

The row shows them in the order you write them.

### 2. A value with no name (optional)

Leave the name out and write just the value. It is drawn with nothing under it.

```yaml title="Inside the block"
values:
  - 1S             # (1)!
```

1. Only the value, no colon.

### 3. Size (optional)

Make the values or the names bigger or smaller.

```yaml title="Inside the block"
value_height: 2    # (1)!
name_height: 1     # (2)!
```

1. The size of each value. The default, `3`, is about three times the size of normal note
   text. `2` is smaller and `4` is bigger.
2. The size of each name under its value. The default, `1`, is about the size of normal note
   text.

### Putting it together

This is the example `/ds` writes. It uses the short block name `ds-vr`; all three names
work. Copy it with the button in its top-right corner and paste it into a note.

````markdown
```ds-vr
values:
  - Speed: 5
  - Size: 1M
  - Stability: 0
value_height: 2
name_height: 1
```
````

---

## Field reference

**Needed?** says whether you have to write the field.

### The whole block

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `values` | The list of values to show ([the ways to write one](#each-value)) | Yes. Without it there is nothing to show | `values:` then `- Speed: 5` |
| `value_height` | Size of the values, as a multiple of normal note text. Default 3 | No | `value_height: 2` |
| `name_height` | Size of the names, as a multiple of normal note text. Default 1 | No | `name_height: 1` |

The three [collapse fields](common-element-fields.md) (`collapsible`, `collapsed` and
`collapse_default`) work here too.

### Each value

| Written as | Shows | Example |
|---|---|---|
| `Name: value` | The value, with the name under it | `- Size: 1M` |
| Just a value | The value alone | `- 1S` |

Each `-` line holds one pair. If you write two pairs under one `-`, only the first is shown.

---

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- Numbers and text as values: `5`, `1M`, `Fast`.
- Collapsing from the element menu, and starting collapsed.
- A block on a Canvas. It draws, with a **Read-only** badge.

**Doesn't work yet, or works differently than you might expect**

- **You can't click a value.** Edit the block to change it.
- **No autocomplete inside this block.** Typing a field name inside a `ds-values-row` block
  doesn't suggest anything yet. Copy the example on this page.
- **`name:` with `value:` doesn't work.** Writing `- name: Size` and `value: 1` under one
  `-` draws the word `Size` as the value, with `name` under it. Write `- Size: 1` instead.
  (The longer form that does work is `- name: Size` with `effect: 1M` on the next line,
  indented to match.)
- **`values:` has to be a list.** If it isn't, the card shows an error that says
  "Expected effects to be an array". The wording is odd, but it means `values:` is missing
  its `-` lines.

## See also

- [Track your hero](hero-suite.md): a hero in a session note, step by step
- [Build a character sheet in Canvas](canvas-character-sheet.md)
- [Characteristics](characteristics-element.md): the five Draw Steel scores
- [Counter](counter.md): a number you can click up and down
