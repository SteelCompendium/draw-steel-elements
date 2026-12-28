# Montage Test Tracker

Run a montage test at the table. The tracker is a board with one row per hero and one column
per round. It keeps the tally against your success and failure limits, tells you how the
montage would end right now, and saves every click back into your note.

![The montage tracker in use: a success is logged from the Log an action window, a failure is logged, and the round is ended](Media/montage.gif)

| | |
|---|---|
| **Block name** | `ds-montage` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Montage Test tracker** |
| **Where your changes go** | Into the block itself. Close the note, come back tomorrow, and the montage is where you left it |
| **Needs the compendium?** | No |

<div class="grid cards" markdown>

-   **[Use it at the table](#use-it-at-the-table)**

    Log actions, correct mistakes, end rounds and read the outcome.

-   **[Set up a montage](#set-up-a-montage)**

    Title, heroes, rounds and limits, one step at a time.

-   **[Field reference](#field-reference)**

    Every line the block understands, in tables.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `mont` and pick **Montage Test tracker**.
   (Or open the command palette, ++ctrl+p++ / ++cmd+p++, and run
   **Insert Draw Steel: Montage Test tracker**.)
3. Switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a Mac).

You now have a working example montage with one hero. Click around: nothing you do can break
it. To use your own party, go to [Set up a montage](#set-up-a-montage).

---

## Use it at the table

![A montage tracker midway through round 3: five heroes, their results in rounds 1 and 2, the outcome band reading Partial Success, and the Log an action, Undo, Back to round 2 and End round 3 buttons](Media/montage.png)

From top to bottom:

1. **The title**, with the number of heroes and **Round 3 / 3** (the round in play, and how
   many rounds there are). When the montage is finished, this reads **Complete**.
2. **The brief**: a few lines of story, if you wrote a `description`.
3. **Test tiers**: a closed strip. Open it for a quick table of what each power roll result
   means at each difficulty.
4. **The board**: one row per hero, one column per round, and a **Tally** column.
5. **The outcome band**: how the montage ends if it stopped now, the two limit tracks, and
   any notes.
6. **The action buttons**: **Log an action…**, **Undo**, **Back to round N** and
   **End round N**.
7. **Running a montage test**: a second closed panel with the limits table and the rules at
   a glance.

!!! info "Every click is saved in your note"
    The tracker writes the tally, the round and every logged action back into the block's
    text. Close Obsidian and reopen it, or open the note on another device that syncs your
    vault, and the montage is exactly where you left it.

### Read the board

Each column has a round number and a small label: **in play**, **done** or **to come**. Each
cell shows one of these:

| You see | It means |
|---|---|
| A **check** (with the skill's name under it) | A success |
| An **X** (with the skill's name under it) | A failure |
| A **ringed plus** (with the skill's name under it) | An assist. It doesn't change the tally |
| **no action** | The round is over and nothing was logged |
| Three small buttons (a check, an X, a ringed plus) and **to act** | The round in play, with nothing logged yet |
| A small **note** mark | The action has a note |
| A small **pencil** mark | The action is logged, and you can click it to correct it |

The shapes differ, so you can tell them apart without relying on color. The **Tally** column
counts each hero's successes and failures from the cells.

### Log an action

There are three ways in. All of them log into the round in play.

- **One click, nothing more.** In an empty cell of the round in play, press the **check**,
  the **X** or the **ringed plus** to log a success, a failure or an assist with no skill and
  no note.
- **With a skill or a note.** Click the cell itself (or the small **+** beside the hero's
  name). A **Log an action** window opens for that hero and round. Both are in its title, for
  example "Kira · round 3".
- **For whoever hasn't acted yet.** Press **Log an action…** at the bottom. It opens the same
  window for the next hero who hasn't acted this round. Once every hero has acted, it's
  greyed out.

![The Log an action window for Kira in round 3: Success, Failure and Assist buttons, a Skill box and a Note box, and Cancel and Log buttons](Media/montage-sheet-modal.png)

In the window:

1. Pick **Success**, **Failure** or **Assist**. Success is already picked.
2. Optionally type the **Skill** the hero used. A skill that applies gives +2 to the roll.
3. Optionally add a **Note**: a consequence, a complication, a reward. It shows up under the
   outcome band, tagged with the hero and round.
4. Press **Log**. **Nothing is written until you press it.**

The window can't switch to a different hero or round. Close it and click the cell you want
instead.

!!! info "The skill-reuse rule"
    A hero can't use the same skill twice in one montage. If you type a skill the hero has
    already used, the window warns you right there. It never blocks you, because the Director
    has the final call.

### Fix a mistake

- **Wrong result, skill or note.** Click the logged cell (the one with the pencil mark). The
  same window opens, headed **Correct**, with what was recorded. Change it and press **Save**,
  or press **Remove** to delete the action.
- **Forgot to log something in an earlier round.** Click the **no action** cell and log it.
  This works while the montage is in play. A finished montage can't take new actions, but you
  can still correct one that's already logged.
- **Just logged the wrong thing.** Press **Undo**. It removes only the single most recent
  action. For anything older, click its cell.

![Clicking Bram's logged round 2 cell opens the Correct window with the recorded failure. Choosing Success and pressing Save changes it, then Back to round 2 steps the montage back to round 2](Media/montage-correct-and-back.gif)

### End a round, or go back

- **End round N** (the button at the bottom) moves everyone on to the next round. It's the
  only way to advance the round. If ending a round uses up the last one and no limit has been
  hit, the montage finishes there.
- **Back to round N** appears from round 2 on, just before **End round**. It returns to the
  previous round. It only moves which round is in play: nothing you logged is removed, so
  anything already logged in the round you left is still there when you end the round again.
  Press **Undo** first if it shouldn't count.

### Read the outcome band

The band under the board says how the montage ends **if it stopped now**.

| Verdict | When |
|---|---|
| **Not started** | Nothing is logged yet, and the montage is still in play |
| **Total Success** | Successes reach your success limit |
| **Partial Success** | Successes lead failures by 2 or more |
| **Total Failure** | Anything else |

Under the verdict you'll see:

- **hero actions left**: how many actions are still open in the rounds that remain;
- a **Successes** track and a **Failures** track, with a box for each point of the limit and a
  line such as **2 from Total Success** or **1 more ends it**. A track with no limit set says
  **no limit set**;
- a rule line that says how many Victories the result is worth, or how far the margin is
  from Partial Success: "currently +3";
- **Notes**: every action's note, tagged with the hero and round;
- a **One success from Total Success** call-out when one success would finish it, and there
  are enough actions left to get it.

The successes and failures in the band are the totals the block keeps, not a recount of the
board. The board shows the individual tests and the band shows the running score. If you hand-edit a
total, your number is trusted and never silently overwritten.

### When a montage finishes

A montage finishes when successes reach the success limit, failures reach the failure limit,
or the rounds run out. The title reads **Complete**, the band says **Final result**, and the
buttons change:

| Button | What it does |
|---|---|
| **Undo** | Takes back the action that just finished it |
| **Back to round N** | Steps back into the last round. Offered only if the montage ran out of rounds with no limit reached |
| **Reopen** | Adds one more round and picks up where you left off. Offered only if the montage ran out of rounds with no limit reached |
| **Clear all** | Wipes the successes, failures, the round and every logged action, so the same block can run the montage again |

Once a success or failure **limit** has been hit, that result is final: **Back to round N**
and **Reopen** aren't offered, and **Clear all** is the only way back.

### The montage menu

Hover the tracker to show its small panel of icon buttons at the top-right corner (hover each
one to see its name). The rightmost is the collapse chevron.

| Button | What it does |
|---|---|
| **Add a round** (a plus) | Adds one more round to the board |
| **Add a hero** (a person with a plus) | Asks for a name and adds a row. Press **Add**, or ++enter++ in the name field. A name already on the board is refused. Capital letters and spaces at the ends don't count |
| **Remove a hero** (a person with a minus) | Opens a list of the heroes (not offered while the board has none). Pick one and the button reads, for example, **Remove Kira**. The window first says how many logged actions will go with them |
| **Set limits…** (an hourglass) | Opens a small form for the **Success limit** and **Failure limit**, with **Easy**, **Moderate** and **Hard** buttons that fill them in for the heroes on the board (see below). ++enter++ in either field saves |
| **Reset progress** (a circular arrow) | Clears the successes, failures, the round, everyone's logged actions and used skills. Your setup (title, description, limits, heroes) stays |

!!! warning "Removing a hero can't be undone"
    The hero's row goes, and so does every action logged for them. The success and failure
    totals drop by what those actions had added. **Cancel** (or ++escape++) closes the window
    and changes nothing. The limits, the rounds and the round in play stay as they were, so a
    montage that had finished because of a limit can be live again.

**Reset progress** is the same reset as **Clear all**, reachable at any time. There's also a
small **+** next to the **Hero** heading on the board, which is a shortcut to **Add a hero**.

**Set limits… and the difficulty buttons.** The form has a row of three buttons above the two
number fields: **Easy**, **Moderate** and **Hard**. Each shows the success limit and failure limit
the book gives for that difficulty for the number of heroes on the board, written as
success / failure. For five heroes they are 5 / 5, 6 / 4 and 7 / 3. Each hero fewer than five
takes 1 off both numbers (never below 2), and each hero more than five adds 1 to both. With three
heroes, for example, the buttons read Easy 3 / 3, Moderate 4 / 2 and Hard 5 / 2. A line under the
buttons says how many heroes the numbers are for.

Press a button and the two fields fill in. Nothing is saved until you press **Save** (or
++enter++ in one of the fields), and **Cancel** (or ++escape++) still changes nothing. You can
type your own numbers instead, or change the ones a button filled in. What is in the two fields
when you save is what's saved. A button shows a check while the two fields hold its numbers. With
one hero, Easy and Moderate are the same numbers, so both show the check.

The limits are filled in once, when you press the button. If a hero is added or removed later,
the limits stay as they are. Open **Set limits…** and press the button again to get the numbers
for the new group. With no heroes on the board, the buttons show the numbers for five heroes and
the line under them says so.

---

## Set up a montage

Everything above comes from a few lines of text inside the block. Switch to **Editing view**
to change them, and back to **Reading view** to see the result.

!!! tip "Never written YAML before?"
    The text inside the block is called **YAML**. You only need three rules for this page:

    1. Each line is a **name, a colon, a space, and a value**: `rounds: 3`.
    2. A line starting with **`-`** begins a new item in a list (a new hero).
    3. **Indentation matters.** Lines pushed in by the same number of spaces belong
       together. Copy an existing hero and change it, rather than typing one from scratch.

    The longer version, with pictures: [YAML in 5 minutes](yaml-basics.md).

### 1. A title and a brief

```yaml title="Inside the block"
title: Cross the Ashfall Wastes    # (1)!
description: |                     # (2)!
  Forty miles of volcanic waste, and the ashfall is three days behind them. The heroes
  have to find the pass, keep the mules alive, and reach the Cinder Gate before the sky
  closes over it.
```

1. The title at the top of the tracker. With no title, it just says "Montage Test".
2. Optional: a few lines about the montage, shown above the board. The `|` after the colon
   lets you write several lines. Indent every line under it by the same amount.

### 2. Your heroes

```yaml title="Inside the block"
participants:
  - name: Kira      # (1)!
  - name: Bram      # (2)!
```

1. A `-` starts a new hero. The name is what the board shows.
2. The second hero: another `-` at the same indentation as the first.

You don't need to list the skills a hero has used. The tracker adds a `skills_used` line to a
hero the first time you log a skill for them.

### 3. Rounds and limits

```yaml title="Inside the block"
rounds: 3            # (1)!
success_limit: 6     # (2)!
failure_limit: 3     # (3)!
```

1. How many rounds there are. Leave it out and there are **2**.
2. The successes that win the montage outright (Total Success). Leave it out, or write `0`,
   and there is no success limit.
3. The failures that end it. Leave it out, or write `0`, and there is no failure limit.

You can also change all three at the table with **Add a round** and **Set limits…**. **Set limits…**
can fill both limits for you from the book's table: see
[The montage menu](#the-montage-menu).

### Putting it together

This is the example `/ds` writes. Copy it with the button in its top-right corner and paste
it into a note.

````markdown
```ds-montage
title: Cross the Ashfall Wastes
rounds: 2
success_limit: 5
failure_limit: 3
successes: 0
failures: 0
participants:
  - name: Kira
    skills_used:
      - Nature
      - Endurance
current_round: 1
```
````

One hero, two rounds, five successes to win and three failures to lose. Kira has already used
Nature and Endurance, so the tracker will warn if you log either again.

---

## Field reference

**Needed?** says whether you have to write the field. "Tracker" means the tracker writes and
updates it as you play: you don't need to type it, and it's safest not to edit it by hand.

### The whole montage

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `title` | The montage's title | No | `title: Cross the Ashfall Wastes` |
| `description` | A short brief shown above the board. It's drawn as Markdown | No | `description:` then indented lines (see [step 1](#1-a-title-and-a-brief)) |
| `participants` | The list of heroes ([details](#heroes)) | Yes, for a board with anyone on it | |
| `rounds` | How many rounds there are. Defaults to 2. A fraction is rounded down and a negative number reads as 0 | No | `rounds: 3` |
| `success_limit` | Successes that win outright. `0`, `.inf` or missing means no limit | No | `success_limit: 6` |
| `failure_limit` | Failures that end it. `0`, `.inf` or missing means no limit | No | `failure_limit: 3` |
| `successes` | The running success total. Starts at 0 | Tracker | `successes: 2` |
| `failures` | The running failure total. Starts at 0 | Tracker | `failures: 1` |
| `current_round` | The round in play. Starts at 1. It is read as a whole number (fractions rounded down) from 1 to `rounds` + 1, and `rounds` + 1 means the rounds have run out | Tracker | `current_round: 2` |
| `entries` | Every logged action ([details](#fields-the-tracker-writes-for-you)) | Tracker | |

### Heroes

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The hero's name, as the board shows it | Yes | `name: Kira` |
| `skills_used` | Skills the hero has used so far, for the reuse warning | Tracker | `skills_used:` then `- Nature` |

### Fields the tracker writes for you

??? note "Logged actions"
    You never need to type these. They're listed so the block's text makes sense when you
    look at it.

    **`entries`** has one item per logged action:

    | Field | What it is |
    |---|---|
    | `hero` | The hero's name |
    | `round` | The round number |
    | `result` | `success`, `failure` or `assist` |
    | `skill` | The skill used. Missing if you left it blank |
    | `note` | The note. Missing if you left it blank |

If your montage has a line starting `_dse_anchor`, it does nothing. You can leave it or
delete it.

---

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- A montage inside a callout. Clicking saves back into the callout. See
  [Blocks inside callouts and quotes](writing-blocks.md#blocks-inside-callouts-and-quotes).
- [Collapsing](common-element-fields.md) to one line, which reads like
  `MONTAGE: Cross the Ashfall Wastes (round 2 · 3/6)`. A finished montage says `complete` in
  place of the round: `MONTAGE: Cross the Ashfall Wastes (complete · 6/6)`.
- Extra lines you add to the block (a note to yourself, say). The tracker keeps them when it
  saves.
- Montages written by hand, with no logged actions yet. The board fills in as you play.

**Doesn't work yet, or works differently than you might expect**

- **No autocomplete inside this block.** Typing a field name inside a `ds-montage` block
  doesn't suggest anything yet. Copy the examples on this page.
- **On a Canvas the tracker is read-only.** It draws, but you can't click to change it, and
  the hover menu isn't there. See
  [Build a character sheet in Canvas](canvas-character-sheet.md).
- **Inside a list item, nothing saves.** A tracker indented under a `-` or `1.` bullet
  draws, but clicks aren't saved. Move it out of the list, or into a callout.
- **The tracker doesn't store a difficulty.** Nothing in the note records Easy, Moderate or
  Hard, and nothing else is worked out from it. **Set limits…** can fill the two limits for a
  difficulty, once, when you press its button. The **Test tiers** strip is a reminder. You roll,
  decide whether it was a success or a failure, and log that.
- **Victories aren't tracked.** The line under the outcome says how many the result is worth.
- **One action per hero per round.** The window won't log a second one for the same cell.
- **Removing a hero can't be undone.** Check the count the window shows before you press
  **Remove**.
- **A window closes if the note changes elsewhere.** If the note is edited outside the
  tracker while a window is open (on another device, say), the window closes without saving
  and a notice tells you.

## See also

- [The element menu, and collapsing a block](common-element-fields.md)
- [Negotiation tracker](negotiation-tracker.md): the other non-combat tracker
- [Run an encounter](running-an-encounter.md): the initiative tracker, for fights
