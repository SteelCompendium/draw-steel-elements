# Skills

Show which of the Draw Steel skills a hero has, grouped the way the rulebook groups them:
Crafting, Exploration, Interpersonal, Intrigue and Lore. You can add skills of your own.

![The Skills element in its default layout: five panels named Crafting, Exploration, Interpersonal, Intrigue and Lore, each with a tally such as 1/10 in its header. Heal, Dance and Sneak are marked with a solid diamond; every other skill has a hollow one](Media/skills.png)

| | |
|---|---|
| **Block name** | `ds-skills` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Skills** |
| **Can you click it?** | You can fold groups and hide unowned skills. You can't tick a skill: to give a hero a skill, edit the block |
| **Needs the compendium?** | No |

<div class="grid cards" markdown>

-   **[Use it in a note](#use-it-in-a-note)**

    Fold groups, hide skills you don't have, read the tally.

-   **[Set it up](#set-it-up)**

    List your skills, add your own, pick a layout.

-   **[Field reference](#field-reference)**

    Every line the block understands, in tables.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

Putting a whole hero together? Follow [Track your hero](hero-suite.md).

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `skills` and pick **Skills**.
   (Or open the command palette, ++ctrl+p++ / ++cmd+p++, and run
   **Insert Draw Steel: Skills**.)
3. Click outside the block, or switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a
   Mac). Reading view is the view where blocks always draw. In Live Preview a block draws
   when your cursor is outside it.

You now have a working example with three skills marked. Change the list and look again.
When you're ready to write your own, go to [Set it up](#set-it-up).

---

## Use it in a note

The element lists every official skill, so a hero's skills show up among the ones they
don't have. From top to bottom:

1. **Group panels.** Each group has a title and a **tally** at the right of its header:
   `3/11` means the hero has 3 of the group's 11 skills.
2. **Skills.** A **solid diamond** marks a skill the hero has, and the name is drawn
   heavier. A **hollow diamond** marks a skill they don't have. The shapes differ, so you
   can tell them apart without relying on color.

Hover over a skill's name to see what it is for, for example "Make bombs and potions" for
Alchemy. For a skill you added yourself, you see the `description` you wrote.

### Fold a group

Click a group's header to fold it to its title and tally. Click again to open it. Your
choice is remembered until you restart Obsidian and is never written into your note.

### Hide the skills a hero doesn't have

Move your mouse over the element and use the small menu at its top-right corner. Next to
**Collapse** there is an **eye** button. Hover it to see its name: **Hide unowned skills**,
or **Show unowned skills** once they are hidden. Group panels and tallies stay, so the
tally still reads `3/11` and shows how much is hidden.

The block's `only_show_selected` line sets the starting state. The button wins for the rest
of the session. Like folding, it is never written into your note.

### Collapse the whole element

**Collapse** (the chevron in the same menu) folds the element to one line that reads, for
example, `SKILLS (12 selected)`: the number of skills the hero has, custom ones included.
Click the expand button on that line to open it again.

To make a block start collapsed, or never collapse, see
[The element menu, and collapsing a block](common-element-fields.md). `collapse_default:
true` still starts the element collapsed, and `collapsible: false` still removes the
collapse button. The eye button is there either way.

### Print and PDF

Printing and PDF export always use the plain one-column list, whatever `style` says.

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

### 1. The hero's skills

Start a list called `skills` and write one official skill name per line.

```yaml title="Inside the block"
skills:
  - Heal          # (1)!
  - Sneak
  - Handle animals  # (2)!
```

1. Capital letters don't matter: `Heal`, `heal` and `HEAL` are the same skill.
2. Names with two words are written as they are, with no quotes.

The names have to be the official ones. They are all in the list just below.

??? note "The official skill names"
    | Group | Skills |
    |---|---|
    | Crafting | alchemy, architecture, blacksmithing, carpentry, cooking, fletching, forgery, jewelry, mechanics, tailoring |
    | Exploration | climb, drive, endurance, gymnastics, heal, jump, lift, navigate, ride, swim |
    | Interpersonal | brag, empathize, flirt, gamble, handle animals, interrogate, intimidate, lead, lie, music, perform, persuade, read person |
    | Intrigue | alertness, conceal object, disguise, eavesdrop, escape artist, hide, pick lock, pick pocket, sabotage, search, sneak, track |
    | Lore | culture, criminal underworld, history, magic, monsters, nature, psionics, religion, rumors, society, strategy, timescape |

### 2. Skills of your own (optional)

For a skill that isn't on the official list, use `custom_skills`.

```yaml title="Inside the block"
custom_skills:
  - name: Dance                                  # (1)!
    skill_group: Interpersonal                   # (2)!
    description: Moving and groovin' to the beat. # (3)!
  - name: Falconry
    has_skill: false                             # (4)!
```

1. The only line you must write.
2. Optional. Name one of the five groups and the skill is drawn in that group. Leave it out,
   or write any other name, and the skill goes in a group called **Custom Skills**.
3. Optional. It shows when you hover over the skill's name.
4. Optional. `false` lists the skill as one the hero doesn't have. It defaults to `true`.

### 3. A layout (optional) { #layouts-style }

```yaml title="Inside the block"
style: chips    # (1)!
```

1. `ledger` is the default. The other choices are `chips` and `list`.

| `style` | What you get |
|---|---|
| `ledger` | The default. The groups become a grid of panels, each with a title and a tally. As many columns as fit: about three in a normal note, one in a narrow pane. |
| `chips` | Each group is a thin titled band over a run of small tags. Skills the hero has are raised tags with a solid diamond. The rest are faint. The whole list fits in about one screen. |
| `list` | The classic one-column checklist, with no tallies. |

<!-- SC419-MEDIA: skills-style-chips.png | The Skills element with style: chips, a few skills marked as owned | kind: note, source: browser harness, body: a ds-skills block with style: chips and skills Heal, Sneak -->
<!-- SC419-MEDIA: skills-style-list.png | The Skills element with style: list, a few skills marked as owned | kind: note, source: browser harness, body: a ds-skills block with style: list and skills Heal, Sneak -->

### 4. Hide the skills a hero doesn't have (optional)

```yaml title="Inside the block"
only_show_selected: true
```

The element starts with only the hero's skills showing. In the `ledger` and `chips`
layouts the group panels and tallies stay. In the `list` layout the groups become plain
headings that can't be folded.

### Putting it together

This is the example `/ds` writes. Copy it with the button in its top-right corner and paste
it into a note.

````markdown
```ds-skills
skills:
  - Heal
  - Sneak
custom_skills:
  - name: Dance
    has_skill: true
    skill_group: Interpersonal
    description: Moving and groovin' to the beat.
```
````

---

## Field reference

**Needed?** says whether you have to write the field.

### The whole block

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `skills` | The official skills the hero has. Each name once, in any capitals | No | `skills:` then `- Heal` |
| `custom_skills` | Skills of your own ([details](#each-custom-skill)) | No | `custom_skills:` then `- name: Dance` |
| `style` | The layout: `ledger` (default), `chips` or `list` | No | `style: chips` |
| `only_show_selected` | `true` starts with the skills the hero doesn't have hidden. Default `false` | No | `only_show_selected: true` |

The three [collapse fields](common-element-fields.md) (`collapsible`, `collapsed` and
`collapse_default`) work here too.

### Each custom skill

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The skill's name | Yes | `name: Dance` |
| `has_skill` | Whether the hero has it. Default `true` | No | `has_skill: false` |
| `skill_group` | One of the five groups, to draw it there. Otherwise it goes in **Custom Skills** | No | `skill_group: Interpersonal` |
| `description` | A short note, shown when you hover over the name | No | `description: Moving to the beat` |

---

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- Autocomplete inside the block: field names, the three `style` choices, and the fields of a
  custom skill.
- Collapsing the element, folding groups and hiding skills the hero doesn't have.
- A block on a Canvas. It draws, with a **Read-only** badge.

**Doesn't work yet, or works differently than you might expect**

- **You can't tick a skill in the card.** The marks only show what the block says. To give a
  hero a skill, add it to `skills:`.
- **Only the official names go in `skills`.** Anything else shows an error card that says
  the name isn't an official Draw Steel skill and points you to `custom_skills`. Listing
  the same skill twice is an error too.
- **A custom skill can't start a group of its own.** A `skill_group` that isn't one of the
  five official groups puts the skill under **Custom Skills**.
- **A line the block doesn't know shows an error card.** A misspelt `skils:` is reported
  with the list of fields the block allows.
- **Folding and hiding last one session.** They are never saved in your note. Use
  `collapsed:` and `only_show_selected:` to set the starting state.
- **Print and PDF always use the `list` layout.**

## See also

- [Track your hero](hero-suite.md): a hero in a session note, step by step
- [Build a character sheet in Canvas](canvas-character-sheet.md)
- [The element menu, and collapsing a block](common-element-fields.md)
- [Writing and editing blocks](writing-blocks.md): autocomplete and the insert commands
