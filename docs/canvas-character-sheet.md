# Build a Character Sheet in Canvas

With [Obsidian Canvas](https://obsidian.md/canvas) you can lay out a flexible character
sheet from Draw Steel elements: scores, skills and a Stamina bar on one board that you can
arrange however you like.

![A canvas with four cards: Characteristics (Might +2, Agility +1, Reason -1, Intuition +3, Presence +0), a Stamina bar at 31 of 48, a Values row (Size 1M, Speed 5, Stability 0) and a counter named Ferocity at 4. Each card shows a Read-only badge in its top-right corner](Media/canvas-character-sheet.png)

!!! warning "Elements on a canvas are read-only"
    A canvas card gives the plugin no note to write back to, so anything you would click is
    switched off: spending a Recovery, stepping a counter, marking a turn. Each card shows
    a small **Read-only** badge. Use a canvas for a sheet you **look at**. Keep the blocks
    you click in ordinary notes.

## Build it

1. Write each block in an ordinary note first. Type `/ds` and pick the element, as in
   [Writing and editing blocks](writing-blocks.md).
2. Copy the whole block, from the line with the three backticks down to the closing line of
   three backticks.
3. Open a canvas, or make a new one.
4. Add a card (a text card) to the canvas and paste the block into it.
5. Click outside the card. The block is drawn.
6. Drag the card where you want it and resize it to fit. Repeat for the next block.

To change a number later, double-click the card to edit its text.

## Pieces to put on the sheet

### Characteristics

[Characteristics](characteristics-element.md) shows your Might, Agility, Reason, Intuition
and Presence scores in one row.

### Stamina bar

[Stamina bar](stamina-bar.md) shows a Stamina bar, with temporary Stamina and Recoveries.

In an ordinary note, clicking the bar opens the Stamina window, where you apply damage and
healing. On a canvas it stays closed, because nothing could be saved.

![The Stamina window as it opens from a Stamina bar in an ordinary note: an Apply box with Damage and Healing buttons, Stamina and Temporary Stamina steppers, Kill, Full Heal and Spend Recovery buttons, Reset at the bottom left, and the apply button at the bottom right](Media/stamina-bar-modal.png)

### Values row

[Values row](values-row-element.md) shows any named values, such as Size, Speed and
Stability.

### Counter

[Counter](counter.md) shows a whole number, for a resource you track.

### Skills

[Skills](skills-element.md) shows the hero's skills, grouped.

### Statblocks and trackers

Any other element draws on a canvas too, such as a [statblock](statblock.md). It is
read-only like the rest. Two things are different there:

- A statblock's [sticky mini-header](settings.md#statblock-display) never shows. A canvas
  card is a fixed-size box you drag, not a page you scroll.
- The menu items that change your note, such as the initiative tracker's reset, aren't
  offered.

---

## What works and what doesn't yet

**Works**

- Every element draws on a canvas, with a **Read-only** badge.

**Doesn't work yet, or works differently than you might expect**

- **Nothing you click is saved.** The Stamina bar, the counter and the trackers draw, but
  you can't use their controls.
- **Edit the numbers in the card's text.** Double-click the card, change the block, and
  click outside.
- **Keep the elements you play with in ordinary notes.** Write a session note with a
  [Stamina bar and a Counter](hero-suite.md) and look at the canvas for the overview.

## See also

- [Track your hero](hero-suite.md): the clickable version, in a session note
- [Characteristics](characteristics-element.md), [Skills](skills-element.md),
  [Values row](values-row-element.md), [Counter](counter.md)
- [Stamina bar](stamina-bar.md)
