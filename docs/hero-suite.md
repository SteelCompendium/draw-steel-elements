# Track Your Hero

Build a session note for your hero in about ten minutes. When you're done, it shows your
hero's Characteristics, a Stamina bar with Recoveries, and a counter for Victories. Everything
you click saves back into the note, so it's all still there next session.

![The finished note in Obsidian: a heading "Aria", a Characteristics row, a Stamina bar at 45 of 45 with a row of eight Recovery markers and the Catch Breath button, and a counter named Victories at 0](Media/hero-session-note.png)

You'll make three things:

| Piece | What it's for | Its page |
|---|---|---|
| **Characteristics** | Might, Agility, Reason, Intuition and Presence on one row | [Characteristics](characteristics-element.md) |
| **Stamina bar** | Stamina, temporary Stamina, Recoveries and Catch Breath | [Stamina Bar](stamina-bar.md) |
| **Counter** | Any number you want to keep: Victories, say | [Counter](counter.md) |

New to the plugin? Do [Getting started](getting-started.md) first. New to the text inside the
blocks? Skim [YAML in 5 minutes](yaml-basics.md). You only need to change numbers.

## 1. Start a note

1. Create a new note called **Aria, session notes**.
2. On the first line, type a heading: `# Aria`.
3. Stay in **Editing view** for the next steps.

## 2. Add your Characteristics

1. On an empty line below the heading, type `/ds`, then keep typing `char` and pick
   **Characteristics**.
2. The plugin writes an example block. Replace the lines **between** the two backtick lines
   so they read:

````markdown
```ds-char
might: 2
agility: 1
reason: 1
intuition: 0
presence: -1
```
````

Each line is a name, a colon, a space and a number. A hero can have a negative number, as
`presence` does here. A characteristic you leave out counts as 0.

## 3. Add a Stamina bar

1. On a new empty line below the block, type `/ds`, then `stam`, and pick **Stamina bar**.
2. Replace the lines **between** the two backtick lines so they read, with Recoveries
   turned on:

````markdown
```ds-stam
max_stamina: 45
current_stamina: 45
temp_stamina: 0
recoveries: 8
recoveries_max: 8
```
````

- `max_stamina` is your hero's maximum Stamina.
- `current_stamina` is where you are right now. Write it: a bar with no `current_stamina`
  starts at 0.
- `recoveries_max` is what turns the row of Recovery markers and the **Catch Breath** button
  on. `recoveries` is how many you have left.

## 4. Add a counter for Victories

1. On a new empty line, type `/ds`, then `count`, and pick **Counter**.
2. Replace the lines **between** the two backtick lines so they read:

````markdown
```ds-ct
name: Victories
current_value: 0
min_value: 0
```
````

`min_value: 0` stops the counter going below zero. There's no `max_value`, so it can keep
growing. Want another counter, for your Heroic Resource? Add another block the same way and
give it its own `name`.

## 5. Try it

Switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a Mac). In Live Preview, the blocks
draw when your cursor is outside them.

1. **Take damage.** Click the Stamina bar. In the window, type `12` in the **Apply** box, click
   **Damage**, and press the button in the bottom-right corner (it reads **Lose 12 Stamina**).
2. **Catch your breath.** Click **Catch Breath** (the wind icon at the right of the Recovery
   markers). Stamina goes up by a third of your maximum (never past the maximum), and one marker empties. A notice
   offers **Undo**.
3. **Win a Victory.** Click **+** on the counter.

Now close the note and open it again. Your Stamina, Recoveries and Victories are exactly where
you left them: the blocks saved themselves.

## What to know

- **Characteristics is for looking, not clicking.** To change a number, switch to Editing view
  and edit the block.
- **The Stamina bar doesn't work out your numbers.** It doesn't know your class or kit, so
  type your maximum Stamina and Recoveries in yourself.
- **On a [Canvas](canvas-character-sheet.md), the blocks draw but can't be clicked.** Use a
  note for play and a Canvas for a character sheet you only read.
- **Conditions on a hero in a fight** are managed in the
  [initiative tracker](initiative-tracker.md#conditions), not here.

## Where next

- [Stamina Bar](stamina-bar.md): everything the bar can do
- [Counter](counter.md): minimums, maximums and a bigger display
- [Characteristics](characteristics-element.md): making the row bigger or smaller
- [Build a character sheet in Canvas](canvas-character-sheet.md): put the same blocks on a
  Canvas
