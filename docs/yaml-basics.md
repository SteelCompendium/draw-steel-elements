# YAML in 5 Minutes

The text inside a Draw Steel block is written in **YAML**. It sounds technical, but it is
only a tidy way to write down named values, like a form with the blanks filled in. If you
can write a shopping list, you can write YAML.

You almost never start from nothing. Type `/ds` in a note, pick an element, and the plugin
writes a working example. Then you change the names and numbers. This page explains what
you are looking at, and what to do when a card says something is wrong.

!!! tip "Try it as you read"
    Make a **Counter** (type `/ds`, then `counter`, and pick **Counter**). Change a number,
    switch to Reading view with ++ctrl+e++ (++cmd+e++ on a Mac), and look at the card.
    Every example below works the same way.

## Where the YAML lives

A Draw Steel block is a chunk of your note fenced off by three backticks. The word after
the backticks says which element to draw. The lines between the fences are the YAML.

````markdown
```ds-stamina-bar
max_stamina: 20
current_stamina: 15
temp_stamina: 5
```
````

The first line (`ds-stamina-bar`) and the last line (the three backticks) are the
**fence**. `/ds` writes both for you. Everything between them is YAML.

## 1. A name, a colon, a space, a value

Each line sets one thing. Write the name, a colon, **a space**, then the value.

```yaml title="Inside the block"
max_stamina: 20     # (1)!
current_stamina: 15
```

1. The name is `max_stamina`, the value is `20`. The space after the colon is not optional.

- **Numbers** go in plain: `20`, `-3`.
- **Yes or no** answers are `true` or `false`, in lowercase: `collapsed: true`.
- **Words** can go in plain too: `name: Human Bandit Chief`.

Everything after a `#` (with a space before it) is a **comment**. YAML ignores it, so you
can leave yourself notes.

## 2. Lists: one dash per item

A list is a column of lines that each start with `-` and a space. Use one wherever an
element lets you give several of something, such as keywords on an ability.

```yaml title="Inside the block"
keywords:
  - Attack
  - Weapon
```

Each `-` is one item. To add another, add another line with a dash, lined up with the
others.

## 3. Indentation: pushed-in lines belong to the line above

Some values have parts of their own. Push those parts in with spaces, and they belong to
the line above. This is how the initiative tracker holds its Malice:

```yaml title="Inside the block"
malice:             # (1)!
  value: 3          # (2)!
  round_gain: 2
```

1. This line has nothing after the colon, because its parts are on the lines below it.
2. Two spaces in. `value` and `round_gain` both belong to `malice`.

Lists of things that have their own parts combine both ideas. Each hero starts with a
dash, and the lines under it are pushed in to line up with the first line's name:

```yaml title="Inside the block"
heroes:
  - name: Aria
    max_stamina: 60
  - name: Brom
    max_stamina: 80
```

Three habits keep this painless:

- **Use spaces, never the Tab key.** The examples use two spaces per level. Any number
  works if you use the same number for everything at the same level.
- **Copy a line, then change it.** A copied hero or creature already has the right
  indentation.
- **Keep lines at the same level lined up exactly.** `max_stamina` sits under `name`,
  because both belong to the same hero.

## 4. When you need quotes

Most values don't need quotes. Put **double quotes** around a value when:

| The value… | Write it like | Why |
|---|---|---|
| has a colon followed by a space | `name: "Ambush: the Ford"` | Without quotes, YAML thinks `Ambush` is a new name |
| has a space and then `#` | `name: "Vault # 2"` | Without quotes, the `#` starts a comment and the rest is dropped |
| starts with `[`, `{`, `*`, `&`, `!`, `|`, `>`, `%`, `@` or a backtick | `name: "[Draft] Ford fight"` | These characters mean something special to YAML when they come first |
| is a number but you want text | `name: "1984"` | Unquoted, it is read as the number 1984 |

When in doubt, quote a **name or a piece of text**. Quotes around an ordinary word never
hurt: `name: "Aria"` and `name: Aria` are the same. Don't quote a number you want used
as a number, such as a Stamina bar's numbers: the block shows an error instead. A quoted
characteristic score, such as `"+2"`, is fine in a characteristics block and a statblock:
it is read as the number. A hero block wants the plain number (`might: 2`) and shows an
error for a quoted one.

## 5. Text that runs over several lines

Long text, like what an ability does, can go on several lines. Put `>-` after the name,
then write the text on the lines below, pushed in:

```yaml title="Inside the block"
effects:
  - name: Effect
    effect: >-
      Until the start of your next turn, the target has
      fire immunity 10.

      They also gain a +2 bonus to forced movement distance.
```

- Lines that follow each other are joined into one paragraph.
- A **blank line** starts a new paragraph.

If you want your line breaks kept exactly as you typed them, use `|` instead of `>-`. The
montage tracker's `description:` is written that way.

## Try a whole block

This is a complete Counter. Paste it into a note, switch to Reading view, and you will
see a card. Then change the numbers and look again.

````markdown
```ds-counter
name: Health
current_value: 10
max_value: 20
min_value: 0
```
````

## When something goes wrong

If the plugin can't draw a block, it draws a small **error card** in its place instead of
the element. Your note is not changed: the block's text stays exactly as you wrote it. Go
back to the text, fix the line the card points at, and look again.

Most error cards are titled **`<Element name>: failed to render (<stage>)`**. (A compendium
reference block shows a plain message instead; see
[Compendium reference](compendium-reference.md#when-you-see-a-message-instead-of-a-card).)
The stage in brackets tells you what kind of problem it is:

| Stage | What it means |
|---|---|
| `parse` | The text isn't valid YAML, so nothing could be read. Look for a missing space, a stray Tab, crooked indentation or an unquoted colon. |
| `schema` | The YAML was fine, but a value is missing or the wrong kind (text where a number goes, say). The card lists each problem. |
| `reference` | The block points at something (a compendium code or a note) that couldn't be found or used. |
| `render` | The YAML was fine, but the element couldn't make sense of its values, or something went wrong while drawing it. The message says what. |

Below the title, a `parse` card shows the reader's own explanation. Its exact wording
comes from Obsidian and changes from one mistake to the next. A `schema` card always says
**The block did not match its schema:** and then lists the problems, one per line.

### The colon with no space

```yaml title="Doesn't work"
max_stamina:20
```

```yaml title="Works"
max_stamina: 20
```

Without the space, YAML reads `max_stamina:20` as one piece of text, not a name and a
value. In a block of several lines that usually gives a `parse` card, often saying
*Implicit keys need to be on a single line* or *Implicit map keys need to be followed by
map values*, with a caret under the line. If the block has only that one line, a Stamina
bar lists `type: must be object` three times instead (the picture below). Either way, look
for a missing space after a colon.

![The Stamina bar's error card, titled "Stamina bar: failed to render (schema)", listing "type: must be object" three times](Media/yaml-error-missing-space.png)

### A word where a number goes

```yaml title="Doesn't work"
max_stamina: twenty
```

```yaml title="Works"
max_stamina: 20
```

The card names the field and says what it wants: **max_stamina must be a whole, positive
number.** Numbers must be whole (no `1.5`) and written as digits. A number in quotes
(`"20"`) counts as text, so it gets the same card.

![The Stamina bar's error card, titled "Stamina bar: failed to render (schema)", with one problem that ends "max_stamina must be a whole, positive number."](Media/yaml-error-wrong-type.png)

### A line is missing

```yaml title="Doesn't work"
current_stamina: 5
```

```yaml title="Works"
max_stamina: 20
current_stamina: 5
```

When a required line is left out, the card says which one. For the Stamina bar it reads
**max_stamina is required - please specify the maximum stamina value for this stamina
bar**. Each element page has a field table with a **Needed?** column, so you can check
what a block must have.

![The Stamina bar's error card, titled "Stamina bar: failed to render (schema)", with one problem that ends "max_stamina is required - please specify the maximum stamina value for this stamina bar"](Media/yaml-error-missing-field.png)

### Lines pushed in by accident

```yaml title="Doesn't work"
max_stamina: 20
  current_stamina: 5
```

```yaml title="Works"
max_stamina: 20
current_stamina: 5
```

A line pushed in under a plain `name: value` line has nothing to belong to. YAML can't read
it, so you get a `parse` card instead of the element. Line it up with the line above.

![The Stamina bar's error card, titled "Stamina bar: failed to render (parse)", saying "Nested mappings are not allowed in compact mappings at line 1, column 14" above the line max_stamina: 20 with a caret under it](Media/yaml-error-parse.png)

### An unquoted colon

```yaml title="Doesn't work"
name: Ambush: the Ford
```

```yaml title="Works"
name: "Ambush: the Ford"
```

A second colon followed by a space looks like the start of another name. Put the whole
value in double quotes.

### Mistakes that don't show an error card

Some mistakes don't raise an error at all. They just fail to do what you wanted.

- **A misspelled field name.** The plugin doesn't complain about a line it doesn't
  recognize. It ignores the line, and that setting stays at its default. If a change
  isn't showing up, check the spelling against the element's field table. On the Stamina
  bar, for example, `max_stamna: 20` ends with the "max_stamina is required" card, because
  the real field is missing. The Skills block is the exception: it shows an error card
  that names the line it doesn't know.
- **A misspelled block name.** If the word after the backticks isn't one the plugin
  knows (`ds-statbock`, say), Obsidian shows the block as plain grey code and the plugin
  never sees it. The names are listed on the [home page](index.md#elements).
- **A missing closing fence.** Obsidian treats everything after the opening fence as part
  of the code block until it finds the closing three backticks, so the rest of your note
  shows as code.
- **Looking at the wrong view.** In Source mode you see text, never cards. See
  [the two ways to look at a note](getting-started.md#2-look-at-your-note-two-ways).

## Words you may want

[Words used in these docs](glossary.md) explains block, fence, alias, Reading view, Live
Preview and the rest in a sentence each.
