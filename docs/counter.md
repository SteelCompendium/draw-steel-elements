# Counter

Track any whole number at the table: Heroic Resource, torches, Victories, a countdown. Click
**+** and **−**, or type a number, and the new value is saved in your note.

![A counter named Health: clicking the + button raises it from 10 to 13, then the number itself is clicked and 17 is typed in](Media/counter.gif)

| | |
|---|---|
| **Block name** | `ds-counter`. Shorter name that does the same thing: `ds-ct` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Counter** |
| **Where your changes go** | Into the block itself. Close the note, come back tomorrow, and the number is where you left it |
| **Needs the compendium?** | No |

<div class="grid cards" markdown>

-   **[Use it in a note](#use-it-in-a-note)**

    Step the number, type one, collapse it.

-   **[Set it up](#set-it-up)**

    A name, a starting number and limits.

-   **[Field reference](#field-reference)**

    Every line the block understands, in a table.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

Putting a whole hero together? Follow [Track your hero](hero-suite.md).

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `counter` and pick **Counter**.
   (Or open the command palette, ++ctrl+p++ / ++cmd+p++, and run
   **Insert Draw Steel: Counter**.)
3. Click outside the block, or switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a
   Mac). Reading view is the view where blocks always draw. In Live Preview a block draws
   when your cursor is outside it.

You now have a working example counter called Health. Click **+** and **−**: nothing you do
can break it. When you're ready to make your own, go to [Set it up](#set-it-up).

---

## Use it in a note

![A counter named Health with a minus button, the number 10 and a plus button, and the name under them](Media/counter.png)

From left to right: a **−** button, the **number**, and a **+** button. The counter's name,
if it has one, sits under them.

!!! info "Every click is saved in your note"
    The counter writes its number back into the block's text. Close Obsidian and reopen it,
    or open the note on another device that syncs your vault, and the number is where you
    left it. A quick run of clicks is saved together as one change.

### Change the number

- **Step it:** click **+** to go up by one, **−** to go down by one.
- **Type it:** click the number, type a new one, and press ++enter++ (or click anywhere
  else). ++escape++ puts the old number back.

Typing has a few rules:

- A number with a decimal point is cut to a whole number: `7.5` becomes `7`.
- A number past the limits is pulled back to the nearest limit.
- Leaving the box empty, or typing something that isn't a number, puts the old number back
  and saves nothing.

### Limits

When the counter has a maximum or a minimum, the button that would go past it is greyed
out. With no `max_value` there is no top limit. The bottom limit is 0 unless you set
`min_value`.

### Collapse it

Move your mouse over the counter and the small menu appears at its top-right corner. Click
**Collapse** and the counter folds to one line that reads, for example,
`COUNTER: Health (10/20)`. With no maximum it reads `COUNTER: Health (10)`. Click the
expand button on that line to open it again. A click is remembered until you restart
Obsidian and is never written into your note.

To make a block start collapsed, or never collapse, see
[The element menu, and collapsing a block](common-element-fields.md).

---

## Set it up

!!! tip "Never written YAML before?"
    The text inside the block is called **YAML**. You only need three rules for this page:

    1. Each line is a **name, a colon, a space, and a value**: `max_stamina: 60`.
    2. A line starting with **`-`** begins a new item in a list (a new hero, a new
       creature).
    3. **Indentation matters.** Lines pushed in by the same number of spaces belong
       together. Copy an existing hero or creature and change it, rather than typing one
       from scratch.

    The longer version, with pictures: [YAML in 5 minutes](yaml-basics.md).

Every line is optional. You can even start from an empty block: it is a counter at 0, with
no name and no maximum. The first click on **+** fills in the block for you.

### 1. A name and a starting number

```yaml title="Inside the block"
name: Torches        # (1)!
current_value: 3     # (2)!
```

1. Shown under the number. Leave it out for a counter with no name.
2. The number the counter starts at, and the one it saves as you click. Leave it out to
   start at 0.

### 2. Limits (optional)

```yaml title="Inside the block"
max_value: 5         # (1)!
min_value: 0         # (2)!
```

1. The counter can't go above this. Leave it out for no top limit.
2. The counter can't go below this. If you leave it out, the limit is 0. For a number that
   can go negative, write a lower one, such as `min_value: -3`.

### 3. Size (optional)

```yaml title="Inside the block"
value_height: 3      # (1)!
name_height: 1       # (2)!
```

1. The size of the number. The default, `3`, is about three times the size of normal note
   text.
2. The size of the name under it. The default, `1`, is about the size of normal note text.

### Putting it together

This is the example `/ds` writes. It uses the short block name `ds-ct`; both names work.
Copy it with the button in its top-right corner and paste it into a note.

````markdown
```ds-ct
name: Health
current_value: 10
max_value: 20
min_value: 0
```
````

---

## Field reference

**Needed?** says whether you have to write the field.

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The counter's name, shown under the number. No name is shown if it is missing | No | `name: Torches` |
| `current_value` | The number right now. Starts at 0 | No | `current_value: 3` |
| `max_value` | The highest the counter can go. No limit if missing | No | `max_value: 5` |
| `min_value` | The lowest the counter can go. Default 0 | No | `min_value: -3` |
| `value_height` | Size of the number. Default 3 | No | `value_height: 4` |
| `name_height` | Size of the name. Default 1 | No | `name_height: 2` |

The three [collapse fields](common-element-fields.md) (`collapsible`, `collapsed` and
`collapse_default`) work here too.

A line you leave out stays out of your note until its value changes. Lines the counter doesn't know (a note to yourself, say) are left alone when it
saves.

---

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- A counter inside a callout. Clicking saves back into the callout. See
  [Blocks inside callouts and quotes](writing-blocks.md#blocks-inside-callouts-and-quotes).
- An empty block. It is a counter at 0 and fills itself in on the first click.
- Collapsing from the element menu, and starting collapsed.

**Doesn't work yet, or works differently than you might expect**

- **The block has to be `key: value` lines.** If it holds anything else (plain text, a
  bulleted list, a lone number), the card shows an error and leaves your note alone.
- **A misspelled field name is ignored.** The counter doesn't check names, so
  `curent_value: 5` does nothing and the counter starts at 0. Compare with the field table.
- **No autocomplete inside this block.** Typing a field name inside a `ds-counter` block
  doesn't suggest anything yet. Copy the example on this page.
- **On a Canvas the counter is read-only.** It draws, but **+**, **−** and the number are
  greyed out. See [Build a character sheet in Canvas](canvas-character-sheet.md).
- **Inside a list item, nothing saves.** A counter indented under a `-` or `1.` bullet
  draws, but clicks aren't saved (a notice tells you). Move it out of the list, or into a
  callout.
- **A saved number outside the limits is shown as it is.** If `current_value` is above
  `max_value`, the counter shows it unchanged, and **−** steps it back toward the range one
  at a time. Typing a number always keeps it inside the limits.

## See also

- [Track your hero](hero-suite.md): a hero in a session note, step by step
- [Stamina bar](stamina-bar.md): a bar for Stamina and Recoveries
- [Build a character sheet in Canvas](canvas-character-sheet.md)
- [The element menu, and collapsing a block](common-element-fields.md)
