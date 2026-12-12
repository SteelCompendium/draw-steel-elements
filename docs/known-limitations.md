# What Works and What Doesn't Yet

Every element page ends with a **What works and what doesn't yet** section. This page gathers
the "doesn't work yet, or works differently than you might expect" items from all of them in
one place, so you can check a limit before you plan around it.

Each item is a link. Click it to read the full explanation, and the workaround, on that
element's page.

Looking for a fix to something that broke? Go to
[Something isn't working](troubleshooting.md) instead.

## Where blocks draw

These limits come from Obsidian, not from one element. They apply to every element.

- [**Live Preview draws a block only when your cursor is outside it.**](getting-started.md#2-look-at-your-note-two-ways)
  Reading view always draws it.
- [**Live Preview doesn't draw a block inside a plain quote.**](writing-blocks.md#blocks-inside-callouts-and-quotes)
  A line that starts with `>` but isn't a callout shows grey text. Use a callout, or switch
  to Reading view.
- [**A block inside a list item can't save your clicks.**](writing-blocks.md#blocks-inside-callouts-and-quotes)
  It draws, and a notice tells you the change wasn't saved. Move the block out of the list,
  or into a callout.
- [**On a Canvas, elements are read-only.**](canvas-character-sheet.md#what-works-and-what-doesnt-yet)
  They draw with a **Read-only** badge, and nothing you click is saved.

## Writing and editing blocks

- [**Field suggestions exist for three elements only.**](writing-blocks.md#autocomplete-inside-a-block)
  The initiative tracker, the Stamina bar and Skills suggest field names as you type. For the
  others, copy an example from the element's page.
- [**Nothing is suggested where the plugin can't tell which field you are in.**](writing-blocks.md#autocomplete-inside-a-block)
  That includes inside `{ }` or `[ ]`, inside `|` or `>` text, and on an oddly indented line.
- [**Insert commands refuse to run inside a block or the note's properties.**](writing-blocks.md#not-inside-another-block-or-the-properties)
  Move the cursor to a line outside them first.

## The element menu and collapsing

- [**Clicking to collapse isn't saved in your note.**](common-element-fields.md#what-works-and-what-doesnt-yet)
  It lasts until you restart Obsidian. Write `collapsed: true` in the block to start it
  folded every time.
- [**Changing "Start collapsed" in Settings doesn't fold blocks already on screen.**](common-element-fields.md#what-works-and-what-doesnt-yet)
  It applies to blocks drawn after the change.
- [**The horizontal rule has no menu and can't be collapsed.**](common-element-fields.md#what-works-and-what-doesnt-yet)

## Initiative tracker

- [**On a Canvas the tracker is read-only.**](initiative-tracker.md#what-works-and-what-doesnt-yet)
- [**Inside a list item, nothing saves.**](initiative-tracker.md#what-works-and-what-doesnt-yet)
  Move it out of the list, or into a callout.
- [**The tracker doesn't count a hero's Recoveries.**](initiative-tracker.md#what-works-and-what-doesnt-yet)
  **Heal Recovery Value** heals without spending one. Keep track on the hero's Stamina bar.
- [**Only Stamina "With Captain" bonuses are automatic.**](initiative-tracker.md#what-works-and-what-doesnt-yet)
  Other "With Captain" benefits are yours to remember.
- [**Summoner minions can't be tracked yet, unless you give them their own `max_stamina:`.**](initiative-tracker.md#what-works-and-what-doesnt-yet)
  A summoner's minions belong to a hero, and the tracker has no place for a hero's squad. With a `max_stamina:` line they are enemies.
- [**`statblock:` takes text only.**](initiative-tracker.md#what-works-and-what-doesnt-yet)
  A code, a path, a file name or a link. You can't write a whole statblock inside it.

## Negotiation tracker

- [**No field suggestions while you type.**](negotiation-tracker.md#what-works-and-what-doesnt-yet)
- [**On a Canvas the tracker is read-only,**](negotiation-tracker.md#what-works-and-what-doesnt-yet)
  and the menu and **Complete Argument** aren't there.
- [**Inside a list item, nothing saves.**](negotiation-tracker.md#what-works-and-what-doesnt-yet)
- [**Every motivation and pitfall is always visible.**](negotiation-tracker.md#what-works-and-what-doesnt-yet)
  There is no "not yet discovered" state, so keep the note off your players' screen.
- [**The tracker doesn't roll for you.**](negotiation-tracker.md#what-works-and-what-doesnt-yet)
  Roll at the table and click the matching row.
- [**The Learn Motivation/Pitfall tab is a reminder only.**](negotiation-tracker.md#what-works-and-what-doesnt-yet)
  It doesn't record what the heroes learned.

## Montage test tracker

- [**No field suggestions while you type.**](gm-trackers.md#what-works-and-what-doesnt-yet)
- [**On a Canvas the tracker is read-only,**](gm-trackers.md#what-works-and-what-doesnt-yet)
  and the hover menu isn't there.
- [**Inside a list item, nothing saves.**](gm-trackers.md#what-works-and-what-doesnt-yet)
- [**The tracker doesn't store a difficulty.**](gm-trackers.md#what-works-and-what-doesnt-yet)
  **Set limits…** can fill the limits for a difficulty, but nothing in the note records it. The
  **Test tiers** strip is a reminder. You decide success or failure and log it.
- [**Victories aren't tracked.**](gm-trackers.md#what-works-and-what-doesnt-yet)
  The line under the outcome says how many the result is worth.
- [**One action per hero per round.**](gm-trackers.md#what-works-and-what-doesnt-yet)
- [**Removing a hero can't be undone.**](gm-trackers.md#what-works-and-what-doesnt-yet)
- [**A window closes if the note changes elsewhere.**](gm-trackers.md#what-works-and-what-doesnt-yet)
  It closes without saving, and a notice tells you.

## Stamina bar

- [**`style: sheet` shows a notice instead of a bar.**](stamina-bar.md#what-works-and-what-doesnt-yet)
  Leave `style` out, or set it to `default`.
- [**On a Canvas the bar is read-only.**](stamina-bar.md#what-works-and-what-doesnt-yet)
- [**Inside a list item, nothing saves.**](stamina-bar.md#what-works-and-what-doesnt-yet)
- [**The bar doesn't work out your maximum or Recovery count.**](stamina-bar.md#what-works-and-what-doesnt-yet)
  It doesn't know your class, kit or level, so type the numbers in.

## Statblock

- [**No field suggestions while you type.**](statblock.md#what-works-and-what-doesnt-yet)
- [**Nothing checks your values.**](statblock.md#what-works-and-what-doesnt-yet)
  A misspelled field name is ignored without an error. If part of the card is missing,
  check the spelling.
- [**A role the plugin doesn't know is drawn without a role icon.**](statblock.md#what-works-and-what-doesnt-yet)
- [**A reference can't be edited.**](statblock.md#what-works-and-what-doesnt-yet)
  Take a snapshot to change an official creature.
- [**A hand-written statblock always says "Monster"** in its header label.](statblock.md#what-works-and-what-doesnt-yet)
- [**A mistake in the YAML shows an error card**](statblock.md#what-works-and-what-doesnt-yet)
  instead of the creature.

## Ability card (feature)

- [**No field suggestions while you type.**](Features.md#what-works-and-what-doesnt-yet)
- [**Nothing checks your values.**](Features.md#what-works-and-what-doesnt-yet)
  A misspelled field name is ignored without an error.
- [**`feature_type` doesn't change the card.**](Features.md#what-works-and-what-doesnt-yet)
- [**`icon` only shows in a featureblock.**](Features.md#what-works-and-what-doesnt-yet)
- [**Text with a colon and a space in it needs quotes.**](Features.md#what-works-and-what-doesnt-yet)
- [**A reference can't be mixed with fields.**](Features.md#what-works-and-what-doesnt-yet)
  Either the whole body is a code, or it is the fields.

## Featureblock

- [**No field suggestions while you type.**](featureblock.md#what-works-and-what-doesnt-yet)
- [**Nothing checks your values.**](featureblock.md#what-works-and-what-doesnt-yet)
- [**`icon` is an emoji you type yourself.**](featureblock.md#what-works-and-what-doesnt-yet)
  There is no icon picker.
- [**A reference can't be mixed with fields.**](featureblock.md#what-works-and-what-doesnt-yet)
- [**A mistake in the YAML shows an error card.**](featureblock.md#what-works-and-what-doesnt-yet)

## Compendium reference

- [**It needs a synced compendium.**](compendium-reference.md#what-works-and-what-doesnt-yet)
  Without one you get a message, not the entry.
- [**One code, one line.**](compendium-reference.md#what-works-and-what-doesnt-yet)
  To show two entries, use two blocks.
- [**You can't edit the card.**](compendium-reference.md#what-works-and-what-doesnt-yet)
  Take a snapshot instead (statblocks, abilities and featureblocks only).
- [**Projects are plain text for now.**](compendium-reference.md#what-works-and-what-doesnt-yet)
- [**Entries of a brand-new kind may show "no renderer".**](compendium-reference.md#what-works-and-what-doesnt-yet)
- [**A typo looks like an entry that isn't synced.**](compendium-reference.md#what-works-and-what-doesnt-yet)

## Horizontal rule

- [**No options.**](horizontal-rule.md#what-works-and-what-doesnt-yet)
  You can't change its width, style or spacing.
- [**No hover menu and no collapse.**](horizontal-rule.md#what-works-and-what-doesnt-yet)
- [**It is not Markdown's own rule.**](horizontal-rule.md#what-works-and-what-doesnt-yet)
  Three dashes (`---`) still give you Obsidian's plain line.

## Characteristics

- [**You can't click a score.**](characteristics-element.md#what-works-and-what-doesnt-yet)
  Edit the numbers in the block.
- [**No field suggestions while you type.**](characteristics-element.md#what-works-and-what-doesnt-yet)
- [**Two global settings restyle the row.**](characteristics-element.md#what-works-and-what-doesnt-yet)
  They can't be set for one block.
- [**`value_height` and `name_height` only work in the default look.**](characteristics-element.md#what-works-and-what-doesnt-yet)
- [**A word where a number belongs shows N/A.**](characteristics-element.md#what-works-and-what-doesnt-yet)

## Skills

- [**You can't tick a skill in the card.**](skills-element.md#what-works-and-what-doesnt-yet)
  To give a hero a skill, add it to `skills:`.
- [**Only the official names go in `skills`.**](skills-element.md#what-works-and-what-doesnt-yet)
  Use `custom_skills` for anything else.
- [**A custom skill can't start a group of its own.**](skills-element.md#what-works-and-what-doesnt-yet)
- [**A line the block doesn't know shows an error card.**](skills-element.md#what-works-and-what-doesnt-yet)
- [**Folding and hiding last one session.**](skills-element.md#what-works-and-what-doesnt-yet)
  Use `collapsed:` and `only_show_selected:` for the starting state.
- [**Print and PDF always use the `list` layout.**](skills-element.md#what-works-and-what-doesnt-yet)

## Values row

- [**You can't click a value.**](values-row-element.md#what-works-and-what-doesnt-yet)
- [**No field suggestions while you type.**](values-row-element.md#what-works-and-what-doesnt-yet)
- [**`name:` with `value:` doesn't work.**](values-row-element.md#what-works-and-what-doesnt-yet)
  Write `- Size: 1` instead.
- [**`values:` has to be a list.**](values-row-element.md#what-works-and-what-doesnt-yet)

## Counter

- [**The block has to be `key: value` lines.**](counter.md#what-works-and-what-doesnt-yet)
  Anything else shows an error card and leaves your note alone.
- [**A misspelled field name is ignored.**](counter.md#what-works-and-what-doesnt-yet)
- [**No field suggestions while you type.**](counter.md#what-works-and-what-doesnt-yet)
- [**On a Canvas the counter is read-only.**](counter.md#what-works-and-what-doesnt-yet)
- [**Inside a list item, nothing saves.**](counter.md#what-works-and-what-doesnt-yet)
- [**A saved number outside the limits is shown as it is.**](counter.md#what-works-and-what-doesnt-yet)

## Rolling

- [**Rolling is off until you turn it on.**](rolling.md#what-works-and-what-doesnt-yet)
- [**Only power rolls and tests roll.**](rolling.md#what-works-and-what-doesnt-yet)
  It doesn't roll the damage: read it off the lit tier row.
- [**Results are not kept.**](rolling.md#what-works-and-what-doesnt-yet)
  There is no roll history.
- [**Your characteristic is typed in by hand.**](rolling.md#what-works-and-what-doesnt-yet)
- [**A named characteristic wins over a number.**](rolling.md#what-works-and-what-doesnt-yet)
  In `Power Roll + Reason + 2`, add the 2 to the stepper yourself.
- [**Only the first characteristic is used.**](rolling.md#what-works-and-what-doesnt-yet)
- [**Click ability to roll is a setting.**](rolling.md#what-works-and-what-doesnt-yet)

## Compendium sync

- [**Sync is manual.**](compendium-sync.md#what-works-and-what-doesnt-yet)
- [**A note you edited stops following the release.**](compendium-sync.md#what-works-and-what-doesnt-yet)
  Delete the note and Sync again to get the release text.
- [**Only one thing runs at a time.**](compendium-sync.md#what-works-and-what-doesnt-yet)
- [**Only English is published.**](compendium-sync.md#what-works-and-what-doesnt-yet)
- [**A link to a compendium file can break after a sync.**](compendium-sync.md#what-works-and-what-doesnt-yet)
  Use compendium links, which follow the entry, or lock a **Release**.
- [**The vault root isn't allowed as the destination.**](compendium-sync.md#what-works-and-what-doesnt-yet)

## Compendium links

- [**Links don't show up in backlinks, the graph view or "unlinked mentions."**](compendium-links.md#what-works-and-what-doesnt-yet)
  Clicking works regardless.
- [**You can't choose a different link style yet.**](compendium-links.md#what-works-and-what-doesnt-yet)
- [**A link written inside code is still clickable while you edit.**](compendium-links.md#what-works-and-what-doesnt-yet)
- [**Link text with square brackets in it isn't recognized while editing.**](compendium-links.md#what-works-and-what-doesnt-yet)

## Reference or copy?

- [**A copy of a kit, a condition or a rule isn't offered.**](reference-vs-snapshot.md#what-works-and-what-doesnt-yet)
  Only statblocks, features and featureblocks can be copied.
- [**A reference can't be edited.**](reference-vs-snapshot.md#what-works-and-what-doesnt-yet)
- [**A copy doesn't update.**](reference-vs-snapshot.md#what-works-and-what-doesnt-yet)
- [**No inserts inside another block or the note's properties.**](reference-vs-snapshot.md#what-works-and-what-doesnt-yet)

## Settings and per-block overrides

- [**Only some settings can be set per block.**](advanced-usage.md#what-works-and-what-doesnt-yet)
  Fonts, sizes and the three structure settings are global only.
- [**A mistake in `prefs:` doesn't show on the page.**](advanced-usage.md#what-works-and-what-doesnt-yet)
  It shows in the developer console, not in an error card.
- [**One setting restyles every statblock.**](styling-statblocks.md#what-works-and-what-doesnt-yet)
  To make one statblock different, use a `prefs:` line.
- [**Three layout settings can't be set per block.**](styling-statblocks.md#what-works-and-what-doesnt-yet)
  Characteristics, Boxed first letter and Villain actions are global only.

## Canvas

- [**Nothing you click is saved.**](canvas-character-sheet.md#what-works-and-what-doesnt-yet)
  Edit the numbers in the card's text, and keep the elements you play with in ordinary notes.
