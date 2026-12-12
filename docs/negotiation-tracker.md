# Negotiation Tracker

Run a negotiation with an NPC at the table. The tracker keeps the NPC's Interest and
Patience, which motivations have been used, and the argument you're building. It saves every
click back into your note.

![The negotiation tracker in use: a seal is clicked to change Interest, motivations and a pitfall are chosen for an argument, a result row is picked, and the argument is completed](Media/negotiation.gif)

| | |
|---|---|
| **Block name** | `ds-negotiation`. Shorter names that do the same thing: `ds-nt`, `ds-negotiation-tracker` |
| **Fastest way to make one** | Type `/ds` in a note and pick **Negotiation tracker** |
| **Where your changes go** | Into the block itself. Close the note, come back tomorrow, and the negotiation is where you left it |
| **Needs the compendium?** | No |

<div class="grid cards" markdown>

-   **[Use it at the table](#use-it-at-the-table)**

    Interest, Patience, arguments, motivations and pitfalls.

-   **[Set up a negotiation](#set-up-a-negotiation)**

    Describe your NPC, one step at a time.

-   **[Field reference](#field-reference)**

    Every line the block understands, in tables.

-   **[What works and what doesn't yet](#what-works-and-what-doesnt-yet)**

    Known limits, so you don't have to guess.

</div>

## Make one in 30 seconds

1. Open a note in **Editing view**.
2. On an empty line, type `/ds`, then keep typing `nego` and pick **Negotiation tracker**.
   (Or open the command palette, ++ctrl+p++ / ++cmd+p++, and run
   **Insert Draw Steel: Negotiation tracker**.)
3. Switch to **Reading view** with ++ctrl+e++ (++cmd+e++ on a Mac).

You now have a working example negotiation. Click around: nothing you do can break it. When
you're ready to describe your own NPC, go to [Set up a negotiation](#set-up-a-negotiation).

---

## Use it at the table

![A negotiation tracker with Patience at 3 of 5, the Interest list with the third row marked "now", the two action tabs, and the motivation and pitfall cards](Media/negotiation.png)

From top to bottom:

1. **The title**, with a **⋮** button at the right (the negotiation's options).
2. **Patience**: a row of numbered seals from 0 to 5, with the number beside it (for
   example **3 / 5**).
3. **Interest**: a list of six outcomes, 5 at the top down to 0, each saying what the NPC
   will agree to at that level. The row for the current level carries a **now** tag.
4. **Two tabs**: **Make an Argument** and **Learn Motivation/Pitfall**.
5. **Motivations** and **Pitfalls** cards, with each one's reason.

!!! info "Every click is saved in your note"
    The tracker writes Interest, Patience, spent motivations and the argument you're building
    back into the block's text. Close Obsidian and reopen it, or open the note on another
    device that syncs your vault, and the negotiation is exactly where you left it.

### Set Interest and Patience

Both are drawn with the same round numbered seals, so you can read them without relying on
color:

- **Patience** runs **across**, left to right. A filled steel seal is patience the NPC still
  has. A dashed, hollow seal is patience that's been spent.
- **Interest** runs **down** the list of outcomes. **Down means lower interest.**
- On both, the **current level** is the solid seal with a ring around it. On Interest, the
  row also carries the **now** tag.

To change a level:

- **Click** a seal. Clicking the level that is already set does nothing.
- **Keyboard**: Tab to a track once (each track is a single Tab stop), then use the
  **arrow keys** to move along it. Left or up goes to the previous seal in the list, right
  or down to the next, wrapping at the ends. ++home++ and ++end++ jump to the first and last
  seal. Each move sets the level.

You rarely need to do this by hand: **Complete Argument** moves both for you.

### Make an argument

Open the **Make an Argument** tab.

1. Under **Appeals to Motivation**, press the button for each motivation the heroes' argument
   appeals to. A pressed button shows a check mark.
2. Under **Mentions Pitfall**, press the button for any pitfall the argument mentions.
3. Tick the boxes under **Modifiers** that apply (the table below).
4. The result rows update as you click. Roll at the table, then **click the row** that matches
   the roll. The chosen row gets a ring and a **✓ chosen** mark.
5. Press **Complete Argument**.

The button stays switched off until you pick a row. Complete Argument applies the chosen
row to Interest and Patience, marks the motivations you used as **spent**, and clears the
buttons and boxes for the next argument. Interest and Patience always stay between 0 and 5.

A row you've picked stays picked when you change a button or a box, so you can correct a
mistake without picking again.

To drop an argument without applying it, click **⋮** and choose **Reset argument** (see
[Start over](#start-over)).

Hover **Appeals to Motivation** to see the rule: if the heroes appeal to a Motivation without
mentioning a Pitfall, the Argument Test is **Medium** difficulty.

| Modifier | When you can use it | What it does |
|---|---|---|
| **Reuses a Motivation that has already been appealed to** | Only after you've appealed to a motivation that's spent. It ticks itself then, and you can untick it | Interest stays, Patience drops by 1 |
| **NPC caught a lie and is offended** | Any time | Any result that wouldn't raise Interest costs 1 more Interest |
| **Argument has already been made (w/o Motivation)** | Not while a motivation is pressed | The test automatically gets the lowest result |

A box that's greyed out says why in small italics under it.

??? note "What each result row does"
    The rows are the power roll results: **≤11**, **12-16**, **17+** and **crit**. The tracker
    shows the numbers that apply to your current buttons and boxes, so you never have to look
    them up. This is the whole table. The first matching line wins:

    | Your argument | ≤11 | 12-16 | 17+ | crit |
    |---|---|---|---|---|
    | Mentions a pitfall | −1 Interest, −1 Patience | −1 Interest, −1 Patience | −1 Interest, −1 Patience | −1 Interest, −1 Patience |
    | Reuses a spent motivation | −1 Patience | −1 Patience | −1 Patience | −1 Patience |
    | Appeals to a motivation | −1 Patience | +1 Interest, −1 Patience | +1 Interest | +1 Interest |
    | Same argument again | −1 Interest, −1 Patience | −1 Interest, −1 Patience | −1 Interest, −1 Patience | −1 Interest, −1 Patience |
    | None of the above | −1 Interest, −1 Patience | −1 Patience | +1 Interest, −1 Patience | +1 Interest |

    A result that changes nothing reads **No effect**. If **NPC caught a lie** is ticked, every
    row that doesn't raise Interest also loses 1 Interest.

### Learn a motivation or pitfall

The **Learn Motivation/Pitfall** tab is a short reminder of the rule: what a hero rolls
(Reason, Intuition or Presence), and what each result row means. It has no buttons. You
decide what the heroes learn.

### Track which motivations are spent

The **Motivations** card lists each motivation with its reason. The header counts how many
are still open, for example **1 of 2 open**. Each motivation has one button:

- **Mark spent** records that it has already been appealed to. The diamond turns hollow.
- Once spent, the button reads **Spent**. Press it again to clear it.

Use this to correct what a past argument used. Complete Argument marks motivations spent for
you.

The **Pitfalls** card is for reference only. It shows how many are **known** and has no
buttons.

### When the negotiation ends

The negotiation is over when any of these is true, checked in this order:

1. **Interest reaches 5**: a **deal**. The NPC agrees to the Interest 5 outcome.
2. **Interest falls to 0**: **hostile**. The NPC ends it with the Interest 0 outcome.
3. **Patience reaches 0**: a **final offer** at the current Interest.

When that happens:

- a banner appears under the Interest list: a flag, then **Negotiation over** or
  **Final offer**, then the outcome in words;
- the current row's tag changes from **now** to **outcome** (a deal or hostile ending) or
  **final offer**;
- the result rows become plain text you can't pick;
- **Complete Argument** switches off, with a note saying how to start again.

Nothing is locked. If you set a level wrong, move the seal back and the banner goes away.

![Moving the Patience seal to 0 shows a Final offer banner under the Interest list and switches off Complete Argument. Moving Patience back to 3 removes the banner. Moving Interest to 5 shows a Negotiation over banner](Media/negotiation-over.gif)

### Start over

Click **⋮** and choose **Reset negotiation**. It asks no question, and a short notice
confirms it.

Reset puts Interest and Patience back to the `initial_interest` and `initial_patience` you
wrote, marks every motivation unspent, and clears the argument you were building. It also
clears the banner, unless your own starting values are already an ending (an
`initial_interest` of 0 or 5, or an `initial_patience` of 0). If you didn't write the
`initial_` lines, Reset goes to Interest 2 and Patience 5.

To clear only the argument you're building, choose **Reset argument** instead. It clears the
pressed buttons, the ticked boxes, the chosen row and any lines you added under
`currentArgument`. Interest, Patience and spent motivations stay as they are.

---

## Set up a negotiation

Everything above comes from a few lines of text inside the block. Switch to **Editing view**
to change them, and back to **Reading view** to see the result.

!!! tip "Never written YAML before?"
    The text inside the block is called **YAML**. You only need three rules for this page:

    1. Each line is a **name, a colon, a space, and a value**: `initial_interest: 3`.
    2. A line starting with **`-`** begins a new item in a list (a new motivation, a new
       pitfall).
    3. **Indentation matters.** Lines pushed in by the same number of spaces belong
       together. Copy an existing motivation and change it, rather than typing one from
       scratch.

    The longer version, with pictures: [YAML in 5 minutes](yaml-basics.md).

### 1. A name and a starting point

```yaml title="Inside the block"
name: Passage past the harbor chain   # (1)!
initial_interest: 2                   # (2)!
initial_patience: 4                   # (3)!
```

1. The title at the top of the tracker. Optional. With no name, the tracker's title is just
   "Negotiation".
2. Where Interest starts, from 0 to 5. Leave it out and it starts at **2**.
3. Where Patience starts, from 0 to 5. Leave it out and it starts at **5**.

Write the two `initial_` lines even when you use the defaults: **Reset negotiation** goes back
to them.

### 2. Motivations and pitfalls

```yaml title="Inside the block"
motivations:
  - name: Profit                      # (1)!
    reason: The harbormaster takes a cut of every crossing   # (2)!
  - name: Duty
    reason: Keeping the harbor safe is the one thing she is proud of
pitfalls:
  - name: Smugglers                   # (3)!
    reason: She lost her brother to a smuggling ring
```

1. A `-` starts a new motivation. This is the name on its button.
2. Optional: the reason, shown under the name on the card.
3. Pitfalls have the same two lines.

Give every motivation and pitfall a `name`. One without a name draws as **Unnamed
Motivation** or **Unnamed Pitfall**. Two with the same name (capital letters and spaces at the
ends don't count) share one button on the Make an Argument tab, and a small line under the
buttons tells you so.

### 3. What the NPC will agree to

```yaml title="Inside the block"
i5: She lowers the chain and waves you through for free   # (1)!
i4: She lowers the chain for a small fee
i3: She'll hear a better offer
i2: She wants to know who you work for
i1: She stalls and calls the guard
i0: She orders you off the dock   # (2)!
```

1. `i5` is the deal: the outcome when Interest reaches 5.
2. `i0` is the hostile ending.

These are the rows in the Interest list. Any you leave out show a placeholder such as
"Interest 3 result".

### Putting it together

This is the example `/ds` writes. It uses the short block name `ds-nt`; the longer names work
too. Copy it with the button in its top-right corner and paste it into a note.

````markdown
```ds-nt
name: "Convincing Frodo to remember the taste of strawberries"
initial_interest: 3
initial_patience: 3
motivations:
  - name: "Higher Authority"
    reason: "It's Frodo's duty to destroy the ring"
  - name: "Peace"
    reason: "The Shire is life"
pitfalls:
  - name: "Power"
    reason: "The ring is too powerful to ignore"
i5: "Remembers the taste of strawberries and cream!"
i4: "Remembers the taste of strawberries"
i3: "Remembers the taste of unripe strawberries"
i2: "Remembers the smell of strawberries"
i1: "Doesn't remember the taste of strawberries"
i0: "Thinks you're after the ring; becomes hostile"
```
````

Interest and Patience both start at 3. There are two motivations, one pitfall, and an
outcome for each Interest level.

---

## Field reference

**Needed?** says whether you have to write the field. "Tracker" means the tracker writes and
updates it as you play: you don't need to type it, and it's safest not to edit it by hand.

### The whole negotiation

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The negotiation's title | No | `name: Passage past the harbor chain` |
| `initial_interest` | Where Interest starts, 0 to 5. **Reset negotiation** returns here. Defaults to 2 | No | `initial_interest: 3` |
| `initial_patience` | Where Patience starts, 0 to 5. **Reset negotiation** returns here. Defaults to 5 | No | `initial_patience: 4` |
| `motivations` | The list of motivations ([details](#motivations-and-pitfalls)) | No | |
| `pitfalls` | The list of pitfalls ([details](#motivations-and-pitfalls)) | No | |
| `i5` to `i0` | What the NPC will agree to at each Interest level. A missing one shows a placeholder such as "Interest 5 result" | No | `i5: She waves you through` |
| `current_interest` | Interest right now. Starts at `initial_interest` | Tracker | `current_interest: 3` |
| `current_patience` | Patience right now. Starts at `initial_patience` | Tracker | `current_patience: 2` |
| `currentArgument` | The argument you're building ([details](#fields-the-tracker-writes-for-you)) | Tracker | |

### Motivations and pitfalls

| Field | What it is | Needed? | Example |
|---|---|---|---|
| `name` | The name on its button and its card | Yes, in practice: without it the card says "Unnamed Motivation" or "Unnamed Pitfall" | `name: Profit` |
| `reason` | Why the NPC cares. Shown on the card | No | `reason: She takes a cut` |
| `hasBeenAppealedTo` | On a motivation: whether it's spent | Tracker | `hasBeenAppealedTo: true` |

### Fields the tracker writes for you

??? note "The argument you're building"
    You never need to type these. They're listed so the block's text makes sense when you
    look at it.

    **`currentArgument`** holds the buttons and boxes of the argument in progress. It is
    cleared when you complete an argument or reset.

    | Field | What it is |
    |---|---|
    | `motivationsUsed` | The names of the motivation buttons that are pressed |
    | `pitfallsUsed` | The names of the pitfall buttons that are pressed |
    | `lieUsed` | Whether **NPC caught a lie and is offended** is ticked |
    | `sameArgumentUsed` | Whether **Argument has already been made (w/o Motivation)** is ticked |
    | `reusedMotivation` | Whether **Reuses a Motivation that has already been appealed to** is ticked |

---

## What works and what doesn't yet

**Works**

- Reading view and Live Preview. In Live Preview the block is drawn when your cursor is
  outside it.
- A negotiation inside a callout. Clicking saves back into the callout. See
  [Blocks inside callouts and quotes](writing-blocks.md#blocks-inside-callouts-and-quotes).
- [Collapsing](common-element-fields.md) to one line, which reads like
  `NEGOTIATION: Passage past the harbor chain (Interest 2 · Patience 4)`.
- Extra lines you add to the block (a note to yourself, say). The tracker keeps them when it
  saves.

**Doesn't work yet, or works differently than you might expect**

- **No autocomplete inside this block.** Typing a field name inside a `ds-negotiation` block
  doesn't suggest anything yet. Copy the examples on this page.
- **On a Canvas the tracker is read-only.** It draws, but you can't click to change it, and
  the **⋮** menu and **Complete Argument** aren't there. See
  [Build a character sheet in Canvas](canvas-character-sheet.md).
- **Inside a list item, nothing saves.** A tracker indented under a `-` or `1.` bullet
  draws, but clicks aren't saved. Move it out of the list, or into a callout.
- **Every motivation and pitfall is always visible.** There's no "not yet discovered" state,
  so keep your note away from your players' screen.
- **The tracker doesn't roll for you.** You roll at the table and click the matching row.
- **The Learn Motivation/Pitfall tab is a reminder only.** It doesn't record what the heroes
  learned.

## See also

- [The element menu, and collapsing a block](common-element-fields.md)
- [Montage test tracker](gm-trackers.md): the other non-combat tracker
- [Run an encounter](running-an-encounter.md): the initiative tracker, for fights
