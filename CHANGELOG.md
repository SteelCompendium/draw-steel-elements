# Changelog

## Unreleased

- [FIX] **Stamina bars: with two identical bars in a note, Undo and Apply change the right one** (#381).
  Before: once two bars read the same, Undo, or Apply in the Stamina window, could change the other bar.
  Now: they change the bar you started on, or a notice says that they could not.

- [FIX] **A card change that can't be written to the note says so** (#141).
  Before: when the note's file could not be written, for example a read-only file, the change failed without a message.
  Now: a Notice says that it was not saved. The card keeps your change, and the next change on it saves everything.

- [FIX] **A card below a line that mixes backticks and tildes saves after its note was closed** (#203).
  Before: a line such as ` ```~x ` was read as the start of a code block, so a save to a card below it could be refused.
  Now: such a line is not a code block, as in Obsidian, and the card saves.

- [FIX] **A compendium link inside code is not followed in the editor** (#110).
  Before: clicking a `scc.v1:` link typed in inline code or a code block opened the entry.
  Now: the click only places the cursor, as for other code. Links with brackets or an image in their text now open. A link inside a Draw Steel block's own text no longer opens from the editor either, while you are editing that block.

- [FIX] **The `/ds` list stays closed inside blocks and properties** (#259).
  Before: it opened in a block indented under a list item, in the properties and on a fence's opening line, and the pick was refused.
  Now: it opens only where a block can be inserted.

- [FIX] **Compendium migration: the window keeps the keyboard focus** (#275).
  Before: after each step the focus was lost, so Enter and Tab did not reach the window's buttons.
  Now: the step's main button has the focus: Stop while it runs, Close on the summary.

- [FIX] **Compendium migration: it no longer runs at the same time as a sync** (#146).
  Before: a migration and a sync, or two migrations, could change the same folder at once.
  Now: the one started second is refused with a notice, and you can start it again when the first has finished.

- [INTERNAL] **Fewer warnings in Obsidian's automated plugin review.**
  The end-to-end test code no longer trips most of the review's rules. One notice changed its wording: a refused Destination folder now says "such as Obsidian's settings folder or .trash".

## 7.1.0

- [FEATURE] **Initiative tracker: a captain can lead just one of two squads with the same name** (#238).
  Before: with two squads of the same minion in a group, a captain of either one led both, and both got its "With Captain" bonus.
  Now: a squad can have a `squad_id`, and `captain_of` can name it. Making a captain from the tracker writes it for you when it is needed. Captains in saved notes still lead both until you pick a squad with the new buttons on the captain. Version 7.0.7 and earlier show an error for a note that uses a `squad_id` this way, so update the plugin on all your devices.

- [FEATURE] **Compendium Sync: after you change the Destination folder, you can trash the old folder's compendium files** (#277).
  Before: the old folder kept a second copy of the compendium that no Sync ever updated again.
  Now: after the Sync, a window offers to keep them or move the unedited ones to the trash. Files you edited, or may have edited before the 7.0.0 migration, are kept.

- [FIX] **Montage: Enter works in the Add a hero and Set limits windows** (#236).
  Before: pressing Enter in the hero name or a limit field did nothing.
  Now: it adds the hero, or saves the limits, like the window's main button. With a blank name, or one already on the board, it still does nothing.

- [FIX] **The − and + in the Recoveries popover are easy to read in the Steel theme** (#211).
  Before: the signs were nearly the same shade as the metal buttons.
  Now: they are dark on light metal in dark mode, and light on dark metal in light mode.

- [FIX] **Compendium migration: closing the window while files are moving acts like Stop** (#269).
  Before: a notice said the compendium was left as it is, although files had moved.
  Now: the file being moved is finished, and one notice says how many files moved and how many are left.

- [FIX] **Compendium Sync: its windows close when you turn the plugin off** (#270).
  Before: the "Existing compendium folder found" window and the migration window stayed open, and their buttons still worked.
  Now: they close with the plugin. If files are being moved at that moment, the move stops as if you had pressed Stop.

- [FIX] **Compendium migration: its sync buttons no longer sync into a folder you switched to while the window was open** (#278).
  Before: they synced into the new Destination folder without asking first.
  Now: nothing is synced, and a notice asks you to run Sync again.

- [FIX] **A click in an embedded note no longer changes a different, identical card** (#378).
  Before: in an embedded note or a hover preview, with two identical callouts or quotes that each held a counter (or another card that saves), once both read the same, a click on one could be saved into the other, with no notice.
  Now: a click changes the card it was made on.

- [FIX] **A Stamina bar with `max_stamina: 0` no longer wipes out your current Stamina** (#181).
  Before: on a stamina bar with `max_stamina: 0`, the Stamina window opened as usual, and pressing Damage and then the apply button wrote `current_stamina: 0` over your Stamina.
  Now: the window says that max Stamina is not set and changes nothing, temporary Stamina included. Set `max_stamina` above 0 to edit the bar again. Catch Breath is also off on a bar with `max_stamina: .inf`, where it wrote `.inf` over your Stamina.

- [FIX] **Identical cards in an embedded heading no longer stop saving** (#376).
  Before: in a note that embeds one heading (`![[note#Heading]]`), once two identical counters read the same, clicks on one of them could show on the card without being saved, with a notice that the block had changed on disk.
  Now: both cards keep saving. After a line or block is added or removed under that heading, a click can still be refused, with the notice.

- [FIX] **Clicking a creature in the initiative tracker no longer changes your note** (#200).
  Before: clicking a creature to see its details added a `selectedInstanceKey:` line to the block.
  Now: the click only shows the details. The choice is remembered until you restart Obsidian, and does not follow the note to another device. A `selectedInstanceKey` already in a note still works: that creature is shown first.

- [FIX] **Quick clicks on one card are no longer lost while another card is still saving** (#367).
  Before: with two identical counters in a note, two cards in one callout, or a single card in Live Preview, a card could be redrawn before your clicks on it were saved. It then showed an older number, and your next click saved over the earlier ones.
  Now: the card keeps your unsaved clicks and shows them after the redraw. Edits made to the note from outside still win.

- [FIX] **A Recoveries pool typed as `.inf` no longer crashes Obsidian** (#379).
  Before: with `recoveries_max: .inf` in a stamina bar or a hero sheet, the Obsidian tab crashed as soon as it showed the note.
  Now: the block is an error card that says "recoveries_max must be a whole, non-negative number". A hero sheet says the same for a negative number.

- [FIX] **The mouse wheel no longer changes a number box** (#262).
  Before: after you clicked into a number box, such as a counter's value or an amount in the Stamina window, the mouse wheel over it could change the number, for example when the note could not scroll any further. In a note, the next click somewhere else saved the changed value.
  Now: the wheel leaves the number as it is and scrolls the page as usual. ArrowUp and ArrowDown still step the number.

- [FIX] **A montage limit typed as `.inf` no longer freezes Obsidian** (#377).
  Before: with `success_limit: .inf` or `failure_limit: .inf`, Obsidian froze when it showed the note.
  Now: `.inf` reads as no limit, and the card says "no limit set". `-.inf` and `.nan` do the same, and a `successes` or `failures` typed that way reads as 0. Your note keeps what you typed until the montage changes it.

- [FIX] **A finished montage's folded line says "complete"** (#372).
  Before: a montage that ran out of rounds folded to a round that does not exist, such as "round 3" on a 2-round montage, while the open card said Complete.
  Now: the folded line reads "complete" in place of the round, for example "Montage: Cross the Gap (complete · 3/6)". A montage that ended by reaching its success or failure limit reads "complete" too. A montage still in play names its round as before.

- [FIX] **A narrow statblock shows all of its stats and characteristics** (#356).
  Before: in a narrow pane, such as a sidebar, a split pane or a phone, a statblock was cut off at the right edge: Free Strike and Presence were partly or wholly off the card, and so were values in the "Ledger" secondary stats.
  Now: on a narrow card both rows wrap, usually three above two, and ledger or centred secondary stats go one to a line where two do not fit. A wide card looks as before. Printing is unchanged.

- [FIX] **A negotiation's options menu no longer says it reset when it did not** (#249).
  Before: if the note changed from outside (another pane or Sync) while the ⋮ menu was open, the card redrew but the menu stayed. Reset negotiation then showed "Negotiation reset to initial state" and changed nothing.
  Now: the menu closes when its card is replaced, so open it again on the new card. The notice appears only once the reset is saved, a moment after you choose it. In Live Preview, the card saving your own change leaves the menu open.

- [FIX] **A montage with a round number typed out of range can be reopened and reads sensibly** (#246).
  Before: with `current_round: 99` on a 2-round montage, Reopen did nothing you could see. `rounds: -1` or `2.5` showed "-1 rounds used" or "2.5 rounds used", and `rounds: 0` with `current_round: 0` showed "Round 0 / 0".
  Now: `rounds` is read as a whole number of 0 or more (2.5 is 2) and `current_round` as a round from 1 to one past the last, so Reopen always gives you a live round. Your note keeps what you typed until the montage changes it.

- [FIX] **A click on a card's button right after another click now counts, with the mouse or Space** (#342, #368).
  Before: a press on a button could do nothing if it came just as the card was saving your last change, such as a second press of + on a counter. The press was lost without a word.
  Now: it counts, once. With the mouse, release it on the same button. With Space, do not move to another control or press another key before you let go.

- [FIX] **A moved compendium page is updated by Sync even when your folder differs in capital letters** (#366).
  Before: with a `Movement/` or `Negotiation/` folder left from an old compendium, the migration moved pages into it, then Sync added a second copy in `movement/` or `negotiation/`. Your links kept opening the old text.
  Now: the migration and Sync both use the folder you have, so there is one copy of each page. A copy left behind by an earlier version is not changed: delete the old file and Sync again.

- [FIX] **Sync no longer overwrites a note of yours at the new path of a page the migration did not move** (#366).
  Before: if a page was not moved (the move failed, or you stopped the run) and you then wrote or renamed a note to its new path, the next Sync replaced your text with the compendium page.
  Now: Sync leaves your note alone and reports it as skipped. This also holds for a migration you ran with 7.0.7 or earlier, as long as the page's old file is still in its old place and you have not pressed Sync since you wrote the note.

- [FIX] **The menu panel above a card stays under the pointer after + or - in a Live Preview pane too** (#334).
  Before: while editing a note in Live Preview, if you pressed + or - and moved straight up onto the panel, it disappeared from under the pointer about half a second after the press, when the change was saved. A click on one of its buttons then went to the text behind.
  Now: the panel stays until you move the pointer off it, and its buttons work. In a popout window the panel also disappeared in Reading view and in a hover preview; it now stays there too.

- [FIX] **Finishing a stopped compendium migration no longer lists the files already moved as having no 7.0.0 counterpart** (#353).
  Before: after you pressed Stop and ran the migration again, the files the first run had moved were counted and listed with the files that have no 7.0.0 counterpart, as if they had been left behind.
  Now: the window and the report note say how many files are already at their 7.0.0 path, and do not list them.

- [FIX] **Rival statblocks are labelled "Monster", not "Summon"** (#360).
  Before: a rival's statblock card said "Summon". Gorrre, Razor and Violent, the Devil Detective's summons, said "Retainer", and Source of Earth said "Monster".
  Now: rivals say "Monster", and all four of those say "Summon".

- [FIX] **Statblocks with the old `roles:` key show both words when "Retainer", "Companion" or "Champion" is listed with a role** (#352).
  Before: in a statblock written with the pre-7.0.0 `roles:` key, the card's header showed only the last of the two: `Retainer` then `Harrier` showed "Harrier".
  Now: it shows "Retainer Harrier", in either order.

- [FIX] **The compendium migration report note no longer says your links were updated when they may not have been** (#339).
  Before: the note, and the message after the move, always said Obsidian had updated the links in your notes, even with "Automatically update internal links" off.
  Now: they say so only when the setting was on. Otherwise the note says how to fix a link and lists the old and new path of every moved file.

- [FIX] **A roll line that ends in two numbers or a minus now adds up** (SC-740).
  Before: `Power Roll + Reason + 2 + 1` added only the 1, and `Power Roll + Reason - 1` ignored the -1.
  Now: all the numbers at the end are added or subtracted. If you made up for a missing number by hand (on the stepper or with a skill), take it off, or it counts twice.

## 7.0.7

- [FIX] **Two cards in one embed or hover preview both keep saving** (#340).
  Before: in an embed or hover preview of a heading or block with two cards that save, such as two counters or a counter and a stamina bar, a change on one stopped the other from saving until you reopened the note. Those changes were lost, with a "not saved" notice.
  Now: both save. This also covers a preview that stays open while you edit other text in that section somewhere else.

## 7.0.6

The fixes below come from community contributor LegendaryGatz. Thank you.

- [FIX] **Initiative Tracker: the Stamina and Conditions windows name the creature they are for** (#240).
  Before: every Ogre's Stamina window read "Ogre Stamina", and the Conditions window only read "Conditions".
  Now: they read "Ogre #2 Stamina" and "Ogre #2 - Conditions" (a hero's: "Alice - Conditions").

- [FIX] **Field suggestions leave out the fields the block already has** (#281).
  Before: the list inside a `ds-*` block offered fields already written there, and picking one wrote a duplicate.
  Now: it offers only the fields that object does not have yet, whether they are written above or below the cursor.

- [INTERNAL] **`npm run shots`: a full run deletes the last run's print PNGs before it captures** (#330).
  Before: a print PNG whose capture had been removed stayed in `shots/`, and `npm run freeze` could pass on it.
  Now: a full run clears them first, so a baseline line with no capture fails the freeze check.

## 7.0.5

- [FIX] **The menu panel above a card stays under the pointer after + or -, in a hover preview and in Reading view** (#332).
  Before: if you pressed + or - and moved straight up onto the panel, it disappeared from under the pointer about half a second after the press, when the change was saved. A click on the Edit pencil then went through to the text behind, and in a hover preview that turned the preview into a source editor.
  Now: the panel stays until you move the pointer off it, and a click on its pencil opens the form. In a Live Preview pane the panel still disappears; this fix does not change that.

## 7.0.4

Most of the fixes below come from community contributors LegendaryGatz and hunkyukang. Thank you.

- [FIX] **Compendium sync: "Move old compendium to trash" waits for the download** (#268).
  Before: the old folder went to `.trash` before the new release was downloaded, so if the download failed you were left with no compendium in place.
  Now: the folder moves only once the new release has been downloaded and read. If that fails, your folder stays where it is. If the folder changes during the download, nothing is moved or synced and a notice asks you to run Sync again.

- [FIX] **Sync: a compendium folder whose old-layout files are all blocked syncs again** (#271).
  Before: if every pre-7.0.0 file already had a file at its 7.0.0 path, Sync said "nothing to migrate" and stopped, every time.
  Now: the Notice says how many old files stay where they are and why, and Sync carries on. The move is offered again once one of those files can move.

- [FIX] **Migration window: no longer promises automatic link updates when Obsidian's "Automatically update internal links" is off** (#274).
  Before: the window said Obsidian would update links automatically, and the summary said links were updated, even when they were not.
  Now: it names the setting, warns that "Do not update" breaks links written with a folder path, and its summary reports only the links you agreed to update.

- [FIX] **Stamina bars and projects keep the extra keys you add to the block** (#264).
  Before: a key of your own, such as `note_to_self: …`, was deleted from the note the next time the bar or the project saved.
  Now: it is kept, with its value. Your own keys are written after the block's keys, in the order you wrote them.

- [FIX] **Montage: a logged action typed with the wrong kind of value is no longer deleted from the note** (#244).
  Before: an action you typed by hand with `round: "2"`, `hero: 5` or `result: 5` was deleted the next time the montage saved, and so was a `skill:` or `note:` that was a number. If `entries:` wasn't a list, every action was deleted.
  Now: a round in quotes counts as that number and a number as a skill or note is shown as text. An action the board can't read is left off the board but stays in the note as you typed it, until you use Reset progress or Clear all.

- [FIX] **Clicking into a counter's number box and away no longer changes the number** (#257).
  Before: if the saved number was outside the counter's limits, such as 25 with a maximum of 20, clicking into the box and away, or pressing Enter, saved 20. Typing `-0` saved `-0`.
  Now: a number you didn't change stays as it is. A number you type is still kept inside the limits, and `-0` is saved as 0.

- [FIX] **A hero block whose lines are all indented no longer breaks when it saves** (#255).
  Before: if every line of a `ds-hero` block was indented, the first change that saved turned it into an error card until you fixed the note by hand.
  Now: the change is saved at the same indent as the rest of the block.

- [FIX] **Initiative tracker: a minion squad made by the encounter builder gets its "With Captain" Stamina bonus** (#298).
  Before: a squad written as a minion with a `statblock:` and a captain never got the statblock's "With Captain" bonus, so its Stamina pool was too low (28 where it should be 36).
  Now: the bonus is added when the tracker loads the squad, and again after Reset encounter. A pool you have already saved or damaged is left as it is.

- [FIX] **Initiative tracker: a captain can name a minion squad that has only a `statblock:`** (#129, #297).
  Before: a `captain_of` naming a minion whose name came from its statblock was refused with "names a 'captain_of' minion ... that is not in this group".
  Now: the name the statblock gives is used, and the captain's "With Captain" Stamina bonus is added to the pool.

- [FIX] **Initiative tracker: the Edit form's preview looks up statblocks like the live card** (#296).
  Before: linked creatures showed wrong Stamina (`0/28 … Dying`, a captain at `0/0`) and statblock-named creatures showed as "undefined #1".
  Now: the preview shows the same names and numbers as the card in your note.

- [FIX] **Minion pool window: the Apply Damage button is no longer cut off in a narrow window** (#239).
  Before: at about 420 px wide, the Apply row ran past the window's edge and hid the Apply Damage button.
  Now: the row wraps and the button moves to a second line.

- [FIX] **"Edit Recoveries with a popover" reaches blocks that are already open** (#241).
  Before: after you changed the setting, a stamina bar or hero sheet already on screen kept the old behavior until you reopened the note.
  Now: the change applies straight away. Turning the setting off also closes an open popover.

- [FIX] **A block sent to the sidebar reads `style:` the same way as before it was sent** (#201).
  Before: after "Send block to sidebar", a `style:` typed with capitals, such as `style: Chips` on a skills block, was ignored and the default style was drawn.
  Now: capitals make no difference, in the sidebar or in the note.

- [FIX] **On Obsidian 1.16, + / - and the edit form's Save work in the hover preview of a heading of a note that mixes Windows and Unix line endings** (#287).
  Before: on Obsidian 1.16, when a note had a heading line with a Windows (CRLF) line ending and, under it, an empty line with a Unix (LF) line ending, pressing + or - on a counter in the hover preview of that heading (or saving its edit form) did nothing and showed "changed on disk first", although nothing had changed.
  Now: the change is saved into the counter you are hovering. Notes with only Windows or only Unix line endings were not affected, and nothing else about the note changes: every line outside the counter keeps its own line ending. Also, a Windows-ending note that is converted to Unix endings while its heading preview is open now saves too, where before it showed the same notice until you reopened the preview.

## 7.0.3

The fixes below come from community contributors LegendaryGatz and hunkyukang. Thank you.

- [FIX] **A custom condition named in a non-Latin script can be added** (#114).
  Before: in the Conditions window, typing a custom condition name in Korean, Japanese, Chinese, Cyrillic, Hindi, Thai or any other non-Latin script and picking "Add custom" did nothing, because the name was reduced to an empty key. A name such as `æther-touched` lost its `æ`.
  Now: the letters are kept, so `火` or `한글 저주` is added like any other custom condition. Accented Latin letters still fold to their base letter (`Ünholy` is `unholy`), and keys made of plain English letters are the same as before. A name that mixed scripts, such as `저주 Curse`, used to get the key `curse`; typed again it now gets `저주-curse`, so an old note can hold both.

- [FIX] **Compendium sync: a Destination folder of `.obsidian`, `.trash` or a note is refused before anything is written** (#273).
  Before: a Destination of `.obsidian` or `.trash` was accepted, and Sync wrote the whole compendium into Obsidian's settings folder or into the trash, where Obsidian doesn't show it. A Destination that was a note, such as `Notes.md`, downloaded the release and then failed with a raw `ENOTDIR` error that included the full path on your disk.
  Now: any folder whose name starts with a dot, and any folder inside one, is refused with the same notice as the vault root. A Destination that is a file, or sits under one, is refused with a notice that names the file. In both cases nothing is downloaded or written. If an earlier Sync already put the compendium in `.obsidian` or `.trash`, choose another Destination folder and Sync again; the plugin leaves the old copy alone, so delete it there yourself (for example from your file manager, since Obsidian hides those folders).

- [FIX] **A field suggestion picked with the cursor in the middle of a word replaces the whole word** (#261).
  Before: with the cursor inside a field name, between `max` and `_stamina` in `max_stamina: 30`, picking `max_stamina` replaced only the part before the cursor and gave `max_stamina_stamina: 30`.
  Now: the whole field name is replaced, so you get `max_stamina: 30`. The value after the colon is kept.

- [FIX] **Compendium search: a copy the clipboard refuses now says so** (#260).
  Before: holding Ctrl (Cmd on a Mac) as you picked an entry copied its code, but if the clipboard refused (for example "Document is not focused"), no notice appeared and nothing was copied, so you couldn't tell.
  Now: a notice says "Could not copy scc:… to the clipboard." Open the search again and Ctrl-click (Cmd-click) the entry to retry.

## 7.0.2

The feature and the fixes below come from community contributor LegendaryGatz. Thank you.

- [FEATURE] **The initiative tracker has a button that opens a hero's or creature's statblock** (#300).
  Before: to look up an ability you had to leave the tracker and find the statblock note yourself.
  Now: when a hero or creature comes from a `statblock:` line, a small book button after its name opens that statblock's note in a new tab, and the tracker stays open in its own tab. The Stamina windows, and a minion squad's Stamina pool window, have an **Open statblock** button too. Opening a statblock changes nothing in your note. See [Open a statblock](docs/initiative-tracker.md#open-a-statblock).

- [FIX] **"Power Roll + Reason + 2" now adds the 2** (#305).
  Before: when a roll line named a characteristic and ended in a number, the number was dropped.
  Now: the number is added as a bonus, the same as `Power Roll + 2`. If you added that bonus by hand (on the stepper, with a skill, or with `bonus:` in `ds-roll`), take it off, or it counts twice.

- [FIX] **A quoted characteristic score such as `"+2"` is drawn as +2** (#301).
  Before: `might: "+2"` was drawn as ++2.
  Now: a quoted number is drawn the same as an unquoted one in a characteristics block and in a statblock. A hero block still wants the plain number.

- [FIX] **A counter whose `current_value` is quoted or not a number now steps as a number** (#303).
  Before: with `current_value: "5"`, the plus button made it `51`, because it added to the text.
  Now: the counter reads it as a number, so plus makes 6. After a step, the note holds the plain number.

- [FIX] **A condition written by hand as `High Ground` matches the condition `high-ground`** (#308).
  Before: a hand-written key matched a condition only when the spelling was the same apart from capital letters, so `High Ground` was not recognised as `high-ground`.
  Now: a space, hyphen, underscore or dot between words counts the same. The note keeps the spelling you wrote.

- [FIX] **In a montage, typing as soon as "Set limits" opens replaces the Success limit** (#306).
  Before: the number in the Success limit field was not selected, so typing 7 over a 4 gave 47.
  Now: the number is selected when the window opens, so typing replaces it.

- [FIX] **Inserting a Montage Test, Party or Project block no longer writes an `_dse_anchor:` line** (#307).
  Before: the new block started with a line like `_dse_anchor: 4c19ff` that you were told to ignore.
  Now: the block is written without it.

- [FIX] **The "Unknown SCC code" card names the real insert command** (#302).
  Before: the card said to try "Draw Steel: Insert compendium reference", which is not a command.
  Now: it names "Insert Draw Steel: compendium reference", the command in the command palette.

- [FIX] **The "Enable rolling" setting's help text no longer names `ds-roll`** (#304).
  Before: the help text ended with a sentence about the `ds-roll` element.
  Now: the help text only describes what the setting does to ability cards.

- [INTERNAL] **Maintenance release: a bundled library that could read files outside your vault is removed, and a dependency with a security advisory is updated** (SC-737).
  Obsidian's review of 7.0.1 passed with a warning about "Direct Filesystem Access". It came from a Markdown front-matter library that the plugin bundled but never used. The plugin no longer bundles it, and the build now fails if a file-system `require` or `eval` ever comes back into the plugin. `fast-uri`, a library the plugin's schema checker uses, is updated to a version without the advisory. Nothing you use changes: no feature, setting or note format is different.

## 7.0.1

- [INTERNAL] **Passes Obsidian's community plugin review** (SC-736).
  7.0.0 was not accepted into the community directory because of lint findings in the code. 7.0.1 fixes them. Nothing you use changes: no feature, setting or note format is different.

## 7.0.0

Previously numbered 6.0.0.

Upgrading from 5.x or 6.0.x? See the [migration guide](docs/migrating-to-7.md)
for what needs action.

- [FIX] **"Move old compendium to trash" is only offered for a folder that looks like a compendium, and it never deletes anything for good** (SC-653).
  Before: the first Sync into a Destination folder that held any files opened "Existing compendium folder found", whatever the files were, with a button that moved the whole folder to the trash. For a folder of your own notes that button took your notes with it. Under Obsidian's "Deleted files: Permanently delete" it deleted the folder for good, and the window did not say so. A folder that held only empty subfolders opened the window too.
  Now the trash button appears only when the folder holds at least 20 compendium files (a file at a compendium path, or a note whose `file_dpath` and `file_basename` name its own place in the folder). The window says how many files the folder holds and how many are not compendium files, and the trash always goes to the hidden `.trash` folder at the top of your vault, whatever "Deleted files" says; a Notice says where the folder went. Any other folder that holds files (your own notes, or a parent of the compendium folder, such as `Notes` after you changed the Destination from `Notes/DS Compendium`) opens "This folder already has files in it", with no trash button: **Cancel** (the default) does nothing, and **Sync into "<folder>"** adds the compendium beside your files, which are never changed or removed. A folder with no files in it (even with empty subfolders) syncs at once, with no window. This applies to the first Sync into a folder and to a Sync after you changed the Destination folder.

- [FEATURE] **The docs site is rewritten for people who have never written YAML** (SC-419).
  There is a YAML in 5 minutes page, a glossary, and a page for each element that shows how to use it at the table first and how to set it up second. New pages cover rolling, compendium references, "Reference or copy?", compendium links, troubleshooting and a known-limitations page that collects what doesn't work yet.
  The docs now also say that blocks draw in Live Preview when your cursor is outside them, and every screenshot and GIF is regenerated from the plugin.

- [FIX] **The initiative tracker no longer shows `NaN` for a statblock whose Stamina is text, and says plainly when a creature can't be an enemy** (SC-393).
  Before: a beastheart companion (`= yours`), a summoner champion (`SPECIAL`) or a minion squad (`5 | 5`) added to a tracker showed `NaN/NaN` with no error, and the first click wrote `max_stamina: .nan`, `current_stamina: .nan` and `minion_stamina_pool: .nan` into your note. A heal button could turn a real Stamina into NaN, and a quoted `max_stamina: "60"` was refused.
  Now a companion or champion under **heroes** is a **Stamina not set** row: the badge quotes the statblock (`Stamina not set: statblock says "= yours"`), the bar is empty and grey, the turn mark and conditions work, and **Set max Stamina** asks for a number and writes `max_stamina:` onto that entry (on a canvas the badge shows without the button). A `max_stamina` that is not a whole number above 0 (`0`, `-3`, `60.5`, text) is the same row, quoting what you wrote; `"60"` and `1e3` are accepted. `5 | 5` and `6 | 6 | 6` are read as 5 and 6 per minion, so a squad of three `6 | 6 | 6` minions has a pool of 18. A number you write always beats the statblock.
  A companion, champion, retainer, summon or summoner minion listed under **Enemy groups** shows its name and a message (*Wolf is a beastheart companion. It belongs to a hero, so it can't be an enemy. Move it under heroes.*) with no Stamina, turn or condition controls. Only that creature is refused: the rest of the encounter, and the rest of its group (a squad's other minions and its captain), keeps working. Nothing in the refused entry is changed, by its row or by Advance round, Reset turns or Reset encounter state. Summoner minions can't be tracked yet, and their message says so.
  A note that already holds `.nan` from this bug is repaired when it loads: real numbers come back, or the "Stamina not set" row, and only the corrupted lines change when you next edit it. See the [Initiative Tracker](docs/initiative-tracker.md#when-a-creature-has-no-stamina-number).

- [FIX] **A summoner minion with its own `max_stamina:` is tracked as an enemy in the initiative tracker** (SC-733).
  Before: every summoner minion in **Enemy groups** was refused ("Gorrre is a summoner minion. It belongs to a hero, so it can't be an enemy."), even when a Director had converted it into an enemy as the Summoner book describes, and its squad's captain was left without a squad.
  Now a summoner minion whose entry has a `max_stamina:` (a whole number above 0) is tracked like any enemy minion: that number is each minion's Stamina, the squad's pool is that number times `amount`, and a captain's bonus applies. Without that line, or with `0`, a negative number, a decimal or text, it is still refused, and the message now says to give it its own `max_stamina`. Companions, champions, retainers and summons are still refused. The encounter builder still leaves summoner minions out. See [the Initiative Tracker](docs/initiative-tracker.md#creatures-that-belong-to-a-hero).

- [FIX] **A compendium note you edited is no longer moved to the trash on a later Sync, in a vault that ran the 7.0.0 migration** (SC-710).
  Before: in a vault that ran the migration, a moved note you had edited was kept when a release removed it ("skipped to protect your changes"), and the next Sync moved it to the trash, with the Notice saying only "1 removed".
  Now it stays on every later Sync, as in a vault that never migrated. A note of your own that you later write at such a path is never taken over either.

- [FIX] **An initiative tracker creature written without `amount` counts as one creature** (#27).
  Before: a creature with no `amount` line showed the error "is missing or has an invalid 'amount' field" instead of the tracker.
  Now it counts as one creature, or as many creatures as its `instances` list holds, and a missing `amount` stays missing in your note. An empty `amount:` is filled in with the number and saved. A text `amount` is still an error.

- [FIX] **Typing inside an initiative tracker block now suggests its fields, including the fields inside each hero and creature; other blocks suggest nested fields too** (SC-707).
  Before: a `ds-initiative` block offered nothing while you typed, and no block offered a field that sits inside another one (a hero's `max_stamina`, a creature's `amount`).
  Now the list opens in the initiative tracker for `name`, `round`, `heroes`, `enemy_groups` and `malice`, and inside a hero, an enemy group, a creature and `malice` for the fields you write yourself (`max_stamina`, `squad_role`, `round_gain` and so on; `squad_role:` also lists `minion`, `captain` and `attached`). Fields the tracker keeps for itself while you play (turn marks, stamina pools, the instances list, the Malice log) are not offered. Other blocks do the same inside their nested fields, for example a Skills block's `custom_skills` entries.
  A list opens only where the plugin is sure which field you are in: nothing is offered inside `{ }` or `[ ]`, in a `|` or `>` text, after a Tab, on an oddly indented line, or where a list holds plain words (a condition name, a skill name). How a block is read, and which blocks show an error, did not change.

- [FIX] **An insert with several cursors lays the block out for each cursor's own line** (SC-692).
  Place two or more cursors (Alt-click) and run an Insert Draw Steel command. The block used to be worked out for the main cursor's line only, then written at every cursor. With the main cursor on an empty line and another at the end of a line of text, the second copy was glued onto the text (`after text```ds-ct`): that block was not drawn, and the text below it could turn into code.
  Now every cursor gets its own block: text before it stays above, text after it moves below, and inside a callout or a list item every line keeps that line's `>` or indentation. Two cursors on one line give two blocks with the text between them. This covers the compendium reference and full-block commands too. A selection at one of the cursors is replaced by its block.
  All the blocks go in as one change, so one undo takes them all back, and each cursor lands where a single insert would leave it (the main cursor stays the main one). One cursor behaves exactly as before. A cursor inside another block or the properties still refuses the whole insert (SC-687).

- [FIX] **Sync no longer replaces a compendium note you edited. It keeps your version and tells you which notes it kept** (SC-694).
  Before: if you edited a note that Sync had installed, the next Sync that changed that note replaced your version with the release text, kept no copy and only said "1 updated". Even a Sync of the same release put the release text back over your edit.
  Now Sync leaves a note you edited exactly as you left it. When the new release changed that note, the summary adds "N kept (you edited them)" ("1 kept (you edited it)" for one note) and a second Notice names the notes (up to five, then "and N more"). To get the release text for one, delete the note and Sync again. If you undo your edit by hand, Sync updates the note again. A note you edited that the release did not change is left alone with no message. Files moved by the 7.0.0 migration are still replaced by the first Sync after the move (your version is in the migration's backup folder).

- [FIX] **Sync no longer overwrites your own notes after you change the Destination folder; it asks first, like a first sync** (SC-706).
  Before: after one Sync, pointing Settings -> Draw Steel Elements -> Destination folder at another folder and syncing again wrote the compendium into it with no question, and replaced any note of yours that sat at the same path as a compendium file (a `class/shadow.md` of your own, for example), with no copy kept.
  Now the Sync treats the new folder as a first sync into it. If it holds files, a window opens before anything is written ("Existing compendium folder found" when the folder looks like a compendium, otherwise "This folder already has files in it"); if it has no files or does not exist yet, the Sync runs with no window. A file of yours at a compendium path is never overwritten there: it is skipped and counted in the "skipped to protect your changes" message. A file with exactly the compendium's text is left as it is. The compendium files in the folder you moved away from stay where they are, except files the new release no longer has, which go to the trash as before. If you moved or renamed the compendium folder yourself, files you did not edit keep updating after you choose "Sync into" (or "Keep everything"); a file you edited is skipped and reported.

- [FIX] **A `ds-scc` block pointing at a skill, skill group, saint, god, chapter, project, movement, negotiation or monster-group entry now draws a card instead of saying "has no renderer in this plugin"** (SC-391).
  These nine kinds of entry are plain prose, 219 of them in the compendium. Each shows as a card with the entry's name, a small label for what it is ("Skill", "Saint", "Monster group", …) and its full text, links included. A chapter is shown compact, as its name, its first paragraph and an "Open chapter" link to the synced note, because a chapter's text can run to many pages. Projects are plain text for now. An entry of a kind the plugin has never heard of still shows the "has no renderer" card.

- [FIX] **Pressing Enter right after typing a `/ds` name now inserts the block you typed, not the one that was highlighted a moment before** (SC-693).
  Typing `/dssta` and then `m` and Enter in quick succession (less than about 60 ms between the last letter and Enter) wrote the Stamina bar over `/dsstam` minus its last letter, left the `m` as a line of its own below the block, and a second later the field-name list opened over the new block. Typing `/ds`, then `stam` and Enter at once wrote the Horizontal rule (the row highlighted before you typed) and left `stam` behind. Now the pick follows the text as it is: it writes the highlighted block when it still matches what you typed, otherwise the first block that does, and over everything you typed. When nothing matches (`/dszzzq`), nothing is written and the text stays as typed.
  The same gap used to lose text when the note changed from somewhere else while the list was open (a second pane on the same note, a sync, another plugin): 7 characters of the line below could be deleted and the block landed on the wrong line, or Obsidian showed "Invalid change range" and the list stayed on screen. Now the block is written where the token is at that moment, and nothing else is touched.
  The list of field names inside a block had the same gap (`max_sta`, then `m` and Enter wrote `max_staminam`) and is fixed the same way. A second Enter right behind the pick adds a new line and no longer opens the field-name list over the block, and a refused pick no longer brings the `/ds` list back. A pick made after the list has caught up with your typing (about 60 ms after the last letter) works as before.

- [FIX] **Picking a value from the list right after `mode:` or `difficulty:` writes the space, and picking one in the middle of a word replaces the whole word** (SC-688).
  Typing `mode:` (no space) opens the list of values at once, and picking `power-roll` there wrote `mode:power-roll`, which is not a key and a value: the block turned into an error card. Now the pick writes `mode: power-roll`, and the cursor ends after it.
  With the cursor inside a value, `mode: op|posed`, picking `opposed` wrote `mode: opposedposed`. Now it replaces the whole word, up to the next space or the end of the line, and anything after the space stays as it was.
  These lists belong to the Roll block (`ds-roll`), which is behind the Experimental setting, so you see this only with Experimental on. Picking a property name in the middle of a word is not changed here (SC-678).

- [FIX] **After picking a block from the `/ds` list, the list closes, so the next Enter is a new line** (SC-682).
  Typing `/dsstam` and pressing Enter inserted the block but left the picked row on screen for some blocks, depending on the block and where the token was (Stamina bar and Skills on an empty line, for example; a click on the row did the same). Pressing Enter again did nothing until you pressed Escape.
  Just after the pick a second Enter could even pick again: a message, or under a list item a second block written over the first.
  Now every pick (Enter or a click, any of the thirteen blocks, in Live Preview and Source mode, at the top level, under a list item or in a callout) closes the list, and the next Enter adds a line at the cursor. A pick the plugin refuses inside another block still shows its message once.

- [FIX] **An insert no longer writes inside an existing block or the note's properties; it tells you instead** (SC-687).
  With the cursor on a line inside a block (an empty line in a stamina bar, say) and an Insert Draw Steel command run from the palette, the new block used to be written into the middle of the old one.
  The old block turned into an error card, the new one was not drawn, and everything below it showed as code. The same happened with the compendium reference and full-block commands, and with the cursor in the note's properties at the top.
  Now nothing is written, the cursor stays where it was, and a message says "The cursor is inside another block, so nothing was inserted" (or "...inside the note's properties..."). Move the cursor out and run the command again.
  This covers any block (any language, in a callout, under a list item, one that is not closed), the Insert commands, the two compendium commands (they say so before the search opens) and a pick from the `/ds` list.
  The start of a block's opening line and the end of its closing line count as outside: the new block lands above or below the old one. With several cursors, one of them inside is enough to refuse. A note that starts with a `---` line that is never closed has no properties, so inserts there work as before. Running an insert twice in a row under a list item is now refused the second time, because the first one leaves the cursor inside the new block.
  Not covered: the `/ds` list still appears in those places (SC-676); picking from it there is refused with the same message.

- [FEATURE] **Montage Test: Set limits… has difficulty buttons** (SC-691, from an RC user's request).
  The **Set limits…** window, in the montage's menu, has a new row of three buttons above the two number fields: **Easy**, **Moderate** and **Hard**. Each shows the success limit and failure limit the book gives for the number of heroes on the board, for example **Moderate 4 / 2** for three heroes.
  Press one and the two fields fill in. Nothing is saved until you press **Save**, and you can still type your own numbers. A button shows a check while the two fields hold its numbers. A line under the buttons says how many heroes the numbers are for.
  The numbers follow the book: Easy 5 / 5, Moderate 6 / 4 and Hard 7 / 3 for five heroes, 1 less on both for each hero under five (never below 2) and 1 more on both for each hero over five. With no heroes on the board the buttons show the numbers for five heroes, and the line says so.
  The limits do not change on their own when you add or remove a hero later; press the button again for new numbers. The labels and fields in the window now line up.

- [FEATURE] **Negotiation: you can now reset just the argument in progress** (#21).
  The negotiation's ⋮ menu has a new item, **Reset argument**, after **Reset negotiation**. It clears the chosen motivation and pitfall chips, the three modifiers and the chosen tier, so you can start the argument over without completing it. Keys you added inside `currentArgument` go with it, as they do when an argument is completed.
  Interest, Patience and the motivations already appealed to are not changed. Clearing only a chosen tier changes nothing in the note. The item is not offered on a read-only card.

- [FEATURE] **Montage Test: you can now remove a hero** (SC-690, from an RC user's request).
  The montage's menu (the panel that shows when you hover the card) has a new item, **Remove a hero**, right after **Add a hero**. It opens a small window listing the heroes on the board.
  Pick one and the window says how many logged actions go with them, and the button reads **Remove** and the hero's name. Press it and the hero's row, their skills and every action logged for them are taken out of the note, and the successes and failures totals drop to match.
  Removing a hero cannot be undone. Cancel or Escape closes the window and changes nothing. Rounds, limits and the round in play are not changed, so a montage that a success or failure limit had finished can be live again. The item is not offered while the board has no heroes, or on a read-only card.
  The text around the block and any other montage blocks in the note are not touched. Keys you added to the block are kept, but, as with every change the montage saves, they are written after the montage's own keys.

- [FEATURE] **Card size can now go down to 30%** (SC-683). The slider in Settings → Draw Steel Elements → Typography used to stop at 80%; it now runs from 30% to 120% in 5% steps, so a statblock or ability card can be shrunk to a third of its size.
  Because the range now reaches further down than up, the slider's thumb at 100% sits right of the track's middle, unlike the other four size sliders. A Card size you set before (80% to 120%) is unchanged. Print and export still use 100%.

- [FIX] **A Counter block that holds plain text, a list or a lone number now shows an error and is left alone, and an empty Counter block is a counter at 0** (SC-672).
  A block with plain text, a bulleted list or a number in it used to draw a working counter at 0, and the first click on + replaced your text with `current_value: 1`.
  It now shows a plain error card ("Invalid data: the block must be a map of keys.") with no buttons, so the card can't change your note.
  An empty block (nothing inside the fence, blank lines, or only a comment) used to show a raw error ("Cannot read properties of null"). It now draws a counter at 0 with no name and no maximum, and the first click on + fills the block in (`current_value: 1`); a number typed into the box fills it in with that number.
  A comment inside an empty block goes on that first click, as it does for every block.

- [FIX] **Pressing - or + on a Counter no longer deletes the keys it does not use** (SC-671).
  Any change that saves a `ds-counter` block (the - and + buttons, a typed value, in Reading view and Live Preview) used to remove
  every line the counter does not know: your own notes in the block (`note_to_self: keep me`, `extra: {a: 1}`). They are now kept, with the same
  values (the block's layout may still change on a write: your extra keys follow the counter's own keys, except a key that is a number, like `2024:`, which moves to the top and comes back in quotes, `extra: {a: 1}` comes back as a
  block map, a comment in the block is still removed, and a flow list `[a, b]` is rewritten one item per line).

- [FIX] **Inserting a block no longer breaks it when the cursor is not on an empty line** (SC-675, also fixes SC-462).
  The Insert Draw Steel commands, the `/ds` pick and the compendium reference and full-block inserts now always give the block lines of its own: text before the cursor stays on the line above it, and text after the cursor moves to a line below it.
  Inside a callout every inserted line keeps the `>`. Inside a list item every line is indented under the item. A block inside a list item still can't save its changes yet.

- [FIX] **A Negotiation tracker that leaves Interest out now opens at Interest 2, and Reset no longer ends it** (SC-641).
  A block with no `initial_interest` and no `current_interest` (for example just `name:`) used to start
  at Interest 0, so it opened already over: "Negotiation over", with no appeals to make. It now starts at Interest 2
  (a Neutral NPC in the rulebook), with Patience 5 as before. Reset Negotiation goes back to the block's
  `initial_interest` / `initial_patience` when the block writes them, and otherwise to Interest 2 / Patience 5, so a
  block that only wrote its current standing (`current_interest`, `current_patience`) is live after Reset instead of
  ended. Reset adds no keys to your note. An Interest of 0 that you write yourself still counts as written. One thing
  to know: a note saved before this change with no Interest key at all reads as Interest 2 now, even if that
  negotiation had been played down to Interest 0. The Negotiation tracker page now says what a block that leaves
  these out starts at.

- [FIX] **"Collapsible by default" now takes effect on blocks that are already open** (SC-644).
  Switching the setting used to change nothing on screen until you reopened the note. Now a Collapse button comes
  or goes at once, and keyboard focus stays on the button you were on. A block that is collapsed when you switch
  "Collapsible by default" off is expanded, since it would have no button left to open it, and stays expanded when
  you switch the setting back on. A block's own `collapsible:` line still wins over the setting. "Start collapsed"
  does not change blocks that are already open: it applies to blocks drawn afterwards, when you open or re-render a note.

- [FIX] **Picking a suggestion inside a `ds-` block with nothing typed no longer leaves the cursor in front of it, so the next Enter does not write a second one** (SC-679).
  With the cursor on an empty line (or right after `mode: `), picking a field name or a value from the autocomplete list put the word in but left the cursor before it and the old list on screen.
  The next Enter then wrote the first suggestion again in front of the first (`collapsiblecollapsible`, `mode: power-rollopposed`).
  Now, after any pick (Enter or a click, with or without letters typed), the cursor sits right after the word and the list is closed, so Enter starts a new line.
  Keep typing and the list comes back as usual: a longer field name that starts with the one you picked, or the value list after `: `.
  Not covered: picking a suggestion while the cursor is in the middle of a word still doubles the rest of the word (SC-678).
- [FEATURE] **Minion pool window: when a group holds several squads, the title names the squad you opened** (SC-569).
  With two squads in "Wolves", both windows used to read "Wolves - Minion Stamina Pool". They now read "Wolves - Wolf -
  Minion Stamina Pool" and "Wolves - Dire Wolf - Minion Stamina Pool". Two squads of the same creature (as in the
  Delian Tomb) are numbered in the order the tracker lists them: "River - Flow of the River (squad 1) - ..." and
  "(squad 2)". Names that differ only by capitals or extra spaces count as the same creature. A group with one squad
  keeps "Goblin Squad - Minion Stamina Pool", and a squad with no minions (amount 0), which the tracker does not
  draw, is not counted.

- [FIX] **Sync no longer offers to move your whole vault to the trash when the Destination folder is empty** (SC-643). With the Destination folder field cleared (or set to `/`), Sync treated the vault root as an old
  compendium folder and opened the "Existing compendium folder found" window, whose "Move old compendium to
  trash" button would have trashed every file in the vault. Now an empty or spaces-only Destination folder means
  the default folder, `DS Compendium` (the folder the field's placeholder shows), for Sync and for compendium
  links alike. A Destination that points at the vault root (`/`, `.`, `./`) or outside the vault (`..`) is
  refused: Sync and Migrate do nothing and show a Notice asking you to choose a folder. Spaces at the start or end
  of the folder name are ignored. The vault root is never offered for the trash, however it is reached.

- [FIX] **A failed compendium Sync no longer leaves an "Uncaught (in promise)" error in the developer console** (SC-646).
  When Sync failed (for example, the GitHub release lookup answered 404), you saw the "compendium sync failed" Notice, and the
  console also got an unhandled `Uncaught (in promise) Error: GitHub release lookup failed (HTTP 404)`. That no longer
  happens, whether Sync was started from the settings tab, the "Sync compendium" command, or the compendium search
  window's Sync button. The failure Notice and its one console line are unchanged.

- [FIX] **In the plugin settings, picking Custom in the statblock Preset dropdown no longer leaves it reading Custom when nothing changed** (SC-651).
  The dropdown only reads Custom when your statblock options match none of Steel card, Sourcebook or Index card:
  Custom is not a preset you can apply. Picking it used to leave the dropdown on Custom until you opened another
  settings page and came back, when it read Steel card again. The dropdown now goes straight back to the preset your
  options match (or stays on Custom when they match none), and nothing is saved.

- [FIX] **An outside change to the note no longer drops keyboard focus out of a Negotiation card** (SC-656).
  When Sync, another pane or another plugin changed the note while a control on a Negotiation card had keyboard focus, the card was redrawn and focus fell to the top of the page.
  Now focus stays on the same control in the redrawn card, in Reading view and Live Preview. The tier you picked for the current argument is kept too, so Complete Argument stays usable, unless the outside change altered that argument.
  When the focused control is gone or turned off in the redrawn card, focus goes to the nearest control (Complete Argument → the first Motivation chip; "Argument has already been made" and "Reuses a Motivation" → the Lie box), or to the card itself when nothing near it can take focus (for example, the outside change collapsed the card).
  Focus is never pulled into a card that did not have it, and when the outside change adds or removes a Negotiation block above, focus is not moved.

- [FIX] **A Negotiation's power roll counts only the Motivations, Pitfalls and modifier boxes the card shows as chosen** (SC-649).
  If the argument in the note named a Motivation or Pitfall the block no longer has (renamed or deleted in the YAML),
  no button showed as pressed, but the result tiers still used the Motivation (or Pitfall) table, a missing Motivation
  still greyed out Same Argument, and Complete Argument applied that table to Interest and Patience. The same happened with a hand-typed
  `reusedMotivation: true` when the Reuse box was drawn unchecked. The tiers, the Same Argument box and Complete
  Argument now follow what the card shows: a name with no matching Motivation or Pitfall counts as no appeal, and Reuse
  counts only when its box is checked. The reverse case is fixed too: checking Same Argument and then pressing a
  Motivation left the greyed-out Same Argument box drawn checked although the roll ignored it; it is now drawn
  unchecked while a Motivation is chosen. Opening the note does not change the YAML, and restoring a renamed
  Motivation's name makes it count again.

- [FIX] **In a Negotiation, the options menu opens beside its button when you use the keyboard** (SC-648).
  Tab to the options button (the three dots) and press Enter or Space: the menu with "Reset negotiation" appeared in the
  top-left corner of the Obsidian window, far from the card. It now opens right under the button, as it already did for
  a mouse click, in Reading view and Live Preview.

- [FIX] **In a Negotiation, the keyboard stays on the card after you press Complete Argument** (SC-642).
  Tab to Complete Argument and press Enter: the argument was recorded, but keyboard focus dropped to the page, so the
  next Tab started again from the top of the note. Focus now moves to the first Motivation button of the next argument
  (or the first Pitfall button, or the Lie box when there are none), in Reading view and Live Preview. A write while you
  are typing somewhere else never pulls focus into the negotiation.

- [FIX] **A Negotiation now handles two Motivations (or Pitfalls) with the same name, and ones with no name** (SC-640).
  With two Motivations both named "Higher Authority", the first appeal button on the Make an Argument tab was drawn
  empty and the first Spent button was blank; only the second worked. A Motivation with no name drew a bare "◆" that a
  screen reader announced as "Appeal to ". Two entries with the same name now share one labelled button, with a line
  under it saying so ("Higher Authority is listed twice; this chip stands for both."), and the Motivations and
  Pitfalls cards show the same note and keep every row. Each row's Spent button works on its own, the shared button is
  drawn spent when any of them is, and Complete Argument marks all of them. A Motivation or Pitfall with no name is
  labelled "Unnamed Motivation" / "Unnamed Pitfall" and its button works; the note keeps it without a name. Casing and
  extra spaces are ignored when names are matched ("power" is "Power"), including the names already chosen in the
  argument.

- [FIX] **In a Negotiation, the keyboard stays on the card after you choose Reset** (SC-639).
  Open the options menu (the ⋮ button) from the keyboard and choose Reset: the negotiation was reset, but keyboard
  focus dropped to the page, so the next Tab started again from the top of the note. Focus now returns to the ⋮ button
  of the reset card, in Reading view and Live Preview. A Reset never pulls focus into the negotiation when you were
  working somewhere else on the page.

- [FIX] **A Negotiation with a hand-typed value of the wrong type no longer shows a raw error or loses data, and its ending matches its seal** (SC-638).
  A number or true/false typed where text is expected (`name: 2024`, a motivation `name: 5` or `reason: 42`, `motivationsUsed: [5]`)
  is now read as text and written back as the same number or true/false you typed (not as quoted text). A block of the wrong shape (`motivations: foo`, `pitfalls: {a: 1}`,
  a motivation written `- Legacy` instead of `- name: Legacy`, a blank `-` item, `currentArgument: hello`, a text value for
  `motivationsUsed`) now shows a plain message naming the key (for example `Invalid data: 'motivations' item 2 must be an object.`)
  instead of `is not a function`, and the card cannot save, so the note is never changed (before, `- Legacy` and `currentArgument: hello`
  were silently replaced the first time you clicked). The seal and the ending now agree for fractional and junk standings:
  `current_interest: 0.4` is seal 0 and a hostile ending, `4.5` is seal 5 and a deal, and `current_patience: banana` is Patience 0 and a final offer.

- [FIX] **Writing to a Negotiation no longer deletes the keys it does not use** (SC-637).
  Any click that saves a `ds-negotiation` block (a Patience or Interest seal, a motivation or pitfall chip, Spent, Complete Argument,
  Reset negotiation) used to remove every line the negotiation does not know: your own notes at the top of the block
  (`note_to_self: keep me`) and any extra field on a motivation, a pitfall or the argument under way (`gm_note: ask about the sister`). They are now kept,
  with the same values, in Reading view and Live Preview (the block's layout may still change on a write: your extra keys
  follow the negotiation's own keys, at the top of the block and inside each motivation, pitfall and the argument; an argument's extra
  keys go when Complete Argument or Reset negotiation ends that argument; and a comment in the block
  is still removed, and a flow list `[a, b]` is rewritten one item per line).

- [FIX] **An outside change to the note while a Montage window is open now closes the window with a Notice and returns keyboard focus to the Montage** (SC-650).
  The windows are Log an action, the edit sheet of a logged action, Add a hero and Set limits; in Reading view and Live Preview.
  A change from outside (Sync, another pane, another app) that alters the Montage redraws it; the window used to vanish silently and focus fell to the top of the page.
  Now a Notice says "The note changed outside, so this window closed without saving" (what you typed in it is dropped, so it can never overwrite the outside change)
  and focus goes to the control in the redrawn Montage that you opened the window from, or the nearest one when that control is gone. A window opened with the mouse shows the Notice but moves no focus.
  A change elsewhere in the note that leaves the Montage alone keeps the window open, and the Montage's own saves and Escape are unchanged (no Notice).
  The same fix also shows the Notice for an initiative tracker window when one outside change removes a tracker above it and changes this one.

- [FIX] **In a Montage, the "already used this skill" warning now ignores casing and extra spaces** (SC-631).
  In the Log an action window, a hero who had used "Nature" got the warning when you typed "Nature" again, but not when
  you typed "nature" or " nature ". The warning now shows for any of them, and it names the skill as the board has it:
  "Kira already used Nature in this montage — reuse is not allowed". It is still only a reminder: Log stays enabled and
  the skill is logged as you typed it. Editing an entry never warns against its own skill, whatever the casing.

- [FIX] **A Montage that ran out of rounds with nothing logged now reads "Total Failure"** (SC-629).
  If the Director pressed End round on the last round with no actions logged, the result band showed "Final result"
  and "2 rounds used" but the verdict word "Not started", directly above the rule line "Total Failure — no Victories
  awarded." The verdict word now agrees with the rule line and says "Total Failure" with the skull icon, as the book
  says when time runs out without two more successes than failures. A Montage that is still running with nothing
  logged still reads "Not started", and adding a round to a finished one brings it back to "Not started".

- [FIX] **A Montage reads a number or true/false as its title, and a number typed in quotes as a number** (SC-628).
  `title: 2024` or `title: true` used to turn the whole card into "Montage Test tracker: failed to render". It is now
  shown as the text "2024" or "true". `rounds: "3"` used to make Add a round write `rounds: "31"` and draw 31 columns,
  and `current_round: "1"` made End round write `"11"`. A number typed in quotes in any of `rounds`, `success_limit`,
  `failure_limit`, `successes`, `failures` and `current_round` is now read as that number, so Add a round gives 4 and
  End round gives 2. A value Montage does not change is written back as you typed it (`title: 2024` stays `title: 2024`,
  `current_round: "1"` stays `"1"` after Add a hero); a value it changes is written as a plain number. A value in those
  six keys that is not a number (`banana`, `true`, a list) is read as the key's default (2 rounds, no limit, 0 tallies,
  round 1) and kept as typed until Montage changes it. A map or list as the title shows a plain error card naming
  `title` and writes nothing.
  The same goes for `description:`: `description: 5` is shown as "5" and kept as `5` (it used to be deleted by the next
  write), and a map or list there shows a plain error card naming `description`. A block whose whole body is text,
  a number or a list (for example just `hello`) used to be replaced by `rounds: 3` on the next write; it now shows a
  plain error card ("the block must be a map of keys") and writes nothing. An empty block still draws a new Montage.

- [FIX] **In a Montage, Add a hero refuses a name already on the board** (SC-627).
  Adding "Kira" to a board that already had Kira used to write a second Kira. The board then showed two Kira rows
  that mirrored each other: a logged action or a quick Success on either row filled both, and the second row could
  never be logged on its own. Now Add stays disabled and the window says "Kira is already on the board", and nothing
  is written. The check ignores case and spaces at the start or end, so "kira" and " KIRA " are refused too. A note
  you wrote by hand that already has two heroes with the same name is drawn as before.

- [FIX] **In a Montage, the keyboard stays where you were after you press a button** (SC-626).
  Tab to a montage button (End round, a quick Success, the round strip's header, Log an action) and press Enter: the card
  was redrawn and keyboard focus went back to the top of the note, so you had to tab all the way back. Focus now stays on
  the same button in the redrawn card, in Reading view and Live Preview, and also after you save Log an action, Add a hero
  or Set limits (focus returns to the button that opened the window). When the button is gone after the press, focus goes
  to the closest one: End round on the last round lands on "Back to round N", and removing an entry from the round in play
  lands on that cell's Success button. A click while you are typing somewhere else never pulls focus into the montage.

- [FIX] **Writing to a Montage no longer deletes the keys it does not use** (SC-625).
  Any click that saves a `ds-montage` block (a quick Success / Failure / Assist, Log an action, End round, Add a hero, Set limits)
  used to remove every line the montage does not know: your own notes at the top of the block (`table_notes: keep me`) and
  any extra field on a logged action (`dc: 12` next to its `skill`). They are now kept, with the same values (the block's layout
  may still change on a write: your extra keys follow the montage's own keys, at the top of the block and on each logged action,
  and a comment in the block is still removed, and a flow list `[a, b]` is rewritten one item per line). A hero's extra keys were already kept.

- [FIX] **Montage: a hand-typed block whose hero list has an empty item, a bare word or number, or a hero with no name no longer breaks the board** (SC-610).
  An empty item (`- `) used to stop the board drawing at all. The other shapes drew a row labelled "undefined" and could leave
  the Log an action button with nothing to open. Such an item is now skipped on the board and reported in the developer console.
  When you change the board, the note keeps the item as you typed it, in its place. An item with nothing in it (`- `, `- {}`, or
  `- name:` with no value) is removed when the board next saves the note.

- [FIX] **Montage: clicking a logged action to edit it now opens its window when the hero's entry has no skills list** (SC-606).
  The window used to open half-built and throw an error, and in a hover preview the half-built window and the preview then
  closed on the next click. A hero with no `skills_used` list now works everywhere on the board (editing, logging,
  correcting, removing, resetting), and your note only gains a `skills_used` list for a hero once a skill is logged for them.

- [FIX] **A click that saves a block no longer deletes a `prefs:` line or a `collapsed:` line the plugin cannot use** (SC-652).
  Any write to a block (a button or a typed value in the block) used to delete
  two kinds of hand-written line without a warning: a `prefs:` map whose keys the plugin does not use (for example
  `prefs: {boardDensity: compact}`, or a misspelled preference name), and a `collapsed:` line that is not `true` or
  `false` (for example `collapsed: yes`). Both are now written back with the same values. They still do nothing on
  screen: the console warning is the same, and `collapsed: yes` still leaves the block's collapse state to the
  global setting. The same goes for `collapsible:` and `collapse_default:`.

- [FIX] **A + / - in a hover preview or an embed of part of a note no longer writes the other of two identical counters when an outside change removed the one it shows** (SC-621).
  A hover preview or an embed shows part of a note (`[[Note#Heading]]`, `[[Note#^id]]`) that has two identical counters, separated only by blank lines or by two sections of the same
  look. An outside change (Sync, another app) removes the counter the preview shows and, in the same change, edits a line just above or below the pair. A + / - in that
  preview could then be written into the other counter, with no message. It is now refused, nothing is written, and the "changed on disk first" Notice shows. The same holds when, in the
  same outside change, an identical counter next to yours was added or removed (the note then reads the same either way). Because such a preview or embed is often not redrawn by Obsidian,
  it keeps refusing on every click until you reopen it (move the pointer away and hover again, or reopen the note); the reopened preview saves as usual. Three cases are still written, as
  before: an identical counter moved to another place among the identical ones, and the shown section deleted while a neighbouring section is renamed to its name (the note's text cannot tell
  these apart); and, in a note with identical counters, an outside change of more than about 400 lines in the same write (too large for the plugin to compare). A note without identical counters, and a note open in its own
  pane (SC-612), are not affected.

- [FIX] **A + / - in a hover preview of a heading, in a note saved with Windows line endings, is saved again** (SC-619).
  Hover a link to a heading (`[[Note#Heading]]`) of a note whose lines end in CRLF, a Windows-style file, and press + / - on the counter in the preview: nothing was written and the
  "changed on disk first" Notice showed although nothing had changed. The change is now saved into the counter you hovered, and the note keeps its Windows line endings. The same
  note saved with plain line endings, a block link (`[[Note#^id]]`), an embed and a whole-note preview were not affected. When a note really did change underneath the preview (two heading
  names swapped, the hovered section deleted), the write is still refused with the Notice, as before.

- [FIX] **A + / - on one of two identical counters no longer writes the other one when an outside change deleted it** (SC-612).
  A note with two identical counters separated only by blank lines, one of them deleted from outside (Sync, another app) just after you pressed
  + / -: the click used to land in the counter that was left, which is a different block that
  only looks the same, with no message. It is now refused, nothing is written, and the "changed on disk first" Notice shows. It is also refused when, in the same outside change, an identical counter was added or removed beside yours, because then the note
  cannot tell which counter was yours. An edit elsewhere in the note, or a sibling's + / -, does not cause a refusal. The next click
  saves as usual. A note without identical counters is not affected. This fix is for a note open in its own pane; embeds and
  hover previews were already covered (SC-607).

- [FIX] **In the Conditions window, "or just start typing" now also works after you click the window's title or an empty part of it** (SC-613).
  Click a row's Add Condition, click the window's title (or a blank spot), then type `daz`: nothing happened, because that click moved the keyboard out of the window to the page behind it. The Add
  search now opens with what you typed, and Escape closes just the search and puts focus on "+ Add condition". Keys stay yours when another window is open on top of this one, or a menu is showing.

- [FIX] **The Conditions window now matches two things you can write by hand in a note** (SC-586).
  A condition written with a color name or short form, such as `color: teal`, showed the custom color as selected, but the eyedropper's color chooser
  opened at white. It now opens at that color (`#008080` for teal), whether you wrote a name, `#abc`, `rgb()`, `hsl()` or a newer spelling such as `oklch()`; a color the browser cannot
  read still opens at white. And a condition with a blank icon (`icon: ""`) drew the default icon while "Use default" was not shown as selected; it is now, and an
  icon written with stray spaces (`icon: "skull "`) shows its icon as selected too. Looking at either writes nothing to the note.

- [FIX] **Removing the last condition by keyboard with the Add search open no longer drops keyboard focus** (SC-585).
  In the Conditions window, if you had the "+ Add condition" search open, Shift+Tabbed back to a condition's trash button and pressed Enter to remove the last
  remaining condition, focus fell to the page and the search stayed open with nothing focused, so you had to click back into the window. Focus now moves
  to the search box, which stays open and keeps whatever you had typed. With the search closed, removing the last condition still focuses "+ Add condition",
  and removing any other condition still moves focus to the next condition (or the one above it, if you removed the bottom one).

- [FIX] **The Conditions window can take a color off a condition again** (SC-581).
  In a condition's editor (the cog), once you picked a color swatch nothing could put the condition back to no color, unlike Icon, Duration and Effect, which each
  have a reset choice. The Color row now starts with a **Default** button. Press it and the condition's `color` is removed from the note, the row's icon goes back to
  its plain look, and Default shows as selected, as it also does for a condition that has no color (or one whose color the plugin cannot read). It is a text button,
  so it can be told apart without relying on color. Pressing the swatch that is already selected still keeps that color.

- [FIX] **A hand-written condition key in capitals, such as `key: Dazed`, is now the standard condition** (SC-583).
  Condition keys used to match only in lowercase, so `Dazed` showed as a custom condition, and picking Dazed in the Conditions
  window added a second, lowercase `dazed`. A standard condition key now matches whatever its capitals: `Dazed` shows Dazed's
  name and icon, and picking Dazed again adds nothing. The key keeps the spelling you wrote; the plugin never rewrites it.
  Custom condition keys match the same way, so adding a custom "hexed" next to a hand-written `Hexed` does not add a second one.

- [FIX] **Conditions window: typing a letter now opens the Add search with it typed** (SC-580).
  The docs said "Click + Add condition (or just start typing)", but typing did nothing. With the window open and focus on a button
  (the first thing focused is + Add condition), typing a letter now opens the search with that letter in it, so typing `daz`
  shows Dazed. If the search is already open and focus has moved to another control in the window, the next letter goes to the
  end of what you typed and focus returns to the search. Space, Enter, Tab, the arrow keys, Escape, shortcuts held with Ctrl,
  Cmd or Alt, and anything typed into a text field keep working as before. Pressing Escape in a search that a typed letter
  opened (nothing picked) closes just the search and puts focus back on the control you typed from.

- [FIX] **Conditions you typed as plain names stay plain names when the initiative tracker saves** (SC-592).
  Removing one condition in a minion's pool window, or any other tracker action that saves (a turn, damage, Malice), rewrote
  every condition you had written as `- grabbed` into `- key: grabbed`. Now those stay as you wrote them, and a removal
  changes only the line you removed. A condition you give a colour, icon, effect or duration in the Conditions window still
  becomes the longer form, since a plain name cannot hold that. Conditions the tracker adds itself, and ones you wrote as
  `- key: hexed`, are written as before. Extra fields you put on a condition (`source: trap`) are no longer deleted, and the
  fields keep your order. Quotes, comments and `[a, b]` lists in the block are still rewritten on a save (SC-599).

- [FIX] **Initiative tracker: hand-editing a creature's `amount` now keeps the existing creatures** (SC-600).
  Change `amount: 3` to `amount: 4` in an encounter that is already running and the tracker used to throw away every creature of that
  type: conditions gone, stamina back to full. Now the creatures you already have keep their conditions and stamina. New ones are added
  at the end (full stamina, no conditions) and, if you lower the number, creatures are removed from the end of the list. This applies the
  same way to squad minions (they keep their conditions; the squad's shared stamina pool is not changed), captains and regular creatures.

- [FIX] **Clicking in the Compendium search no longer closes a hover preview you are editing, and a pick can no longer vanish silently** (SC-601).
  Open a hover preview of a note, click into its text to edit it, and run "Insert Draw Steel: compendium reference" or "compendium
  block (snapshot)". A click in the search box, on its list or on the dimmed background used to close the preview behind the
  search, and the entry you then picked was written into the closed preview and lost, with no message. The preview now stays open
  while the search is open, and the pick lands in the note you were editing. Clicking the dimmed background still closes just the
  search. If the note you were editing is closed some other way while the search is open, picking an entry now shows "The note you
  were editing was closed, so nothing was inserted." instead of doing nothing. Obsidian's own Quick switcher, Command palette and
  Insert template still close an editing preview, as they did before.

- [FIX] **A second click inside a window opened from a hover preview, right after the opening click, no longer closes it** (SC-598).
  A second click inside a window opened from a hover preview, right after the click that opened it, no longer closes the
  window and the preview. Opening the window again from the same preview and clicking inside it at once no longer switches
  the preview to the note's source text. A quick double-click on the stamina bar's numbers in a preview still closes the
  window, as it does in a note, but the preview now stays open.

- [FIX] **A window opened from a hover preview with the keyboard stays open** (SC-597).
  Hover over a link to a note that holds a Stamina bar, focus the bar in the preview and press Enter or Space: the Stamina
  window used to open and then close by itself about a third of a second later, taking the preview with it. It now opens and
  stays, exactly as it does for a mouse click: clicks inside it do not close it, Apply saves, Escape closes the window and
  the preview stays until you click outside it. The same goes for pressing Enter or Space on a cell of a Montage board in a
  preview, which opens the Montage log window. Enter and Space work as before outside a preview. On a Montage cell,
  Ctrl, Cmd or Alt with Enter no longer opens the window, as on the Stamina bar.

- [FIX] **Escape now backs out of the one thing you are in before it closes the window** (SC-431).
  In the Stamina and Temporary Stamina fields of the Stamina editor, Escape used to close the whole
  editor and throw away every pending change (a Damage you had just pressed, for example). Now the
  first Escape puts the field back to its last value and leaves the editor open with your other
  changes intact; a second Escape closes it. The same applies to the pool Stamina field in the
  initiative minion Stamina window, and to the Conditions window's "Add condition" dropdown (the
  first Escape closes just the dropdown instead of the whole window).

- [FIX] **Spend Recovery no longer heals for free** (SC-432).
  In the Stamina editor, Spend Recovery used to heal one Recovery's worth every press for
  creatures and for heroes whose block tracks no Recoveries, without spending anything. Now it is
  disabled for creatures (hover it: "Creatures have no Recoveries"). For a hero with no Recoveries
  pool (a standalone stamina bar without `recoveries_max`, and every hero in the initiative
  tracker) the button is renamed "Heal Recovery Value", and its first press in an editor window
  asks you to confirm that it heals one Recovery's worth and spends no Recovery; Cancel (or Escape)
  changes nothing. A hero with a Recoveries pool works exactly as before.

- [FIX] **The Temporary Stamina "−" button and a lower typed value now lower temp** (SC-433).
  In the Stamina editor, the Temporary Stamina field is now edited directly, the same as the Stamina
  field. "−" takes one off, "+" adds one, and a typed number sets temp to exactly that number (a
  negative number becomes 0). Before, "−" and a lower typed number did nothing, so a mistyped 50
  instead of 5 could not be fixed after Apply. Damage, Kill and Full Heal still use up temp as before.

- [FIX] **Keyboard focus now stays in the Stamina window when a heal fills Stamina** (SC-465).
  In the Stamina editor, pressing Spend Recovery (or Heal Recovery Value, after you confirm) with the keyboard
  could heal you to full, or use your last Recovery, and turn the button off while you were on it. Focus then fell out of the window, and
  the next Tab started again from the top of the page. Focus now moves to the next button in the window
  (Reset), with the usual focus outline when you used the keyboard, so Tab carries on from there.

- [FIX] **Changing Stamina on an older Stamina Bar block no longer adds lines you never wrote** (SC-466).
  A `ds-stamina` / `ds-stamina-bar` block that held only its stamina numbers used to gain `collapsible`,
  `collapse_default`, `temp_stamina`, `height` and `style` lines the first time you applied Damage, Healing,
  Catch Breath or a Recovery change. A write now changes only the fields it touched; anything you did write,
  including `collapse_default: true`, is kept as before.

- [FIX] **The stamina bar can be opened from the keyboard** (SC-498).
  Tab now stops on the bar (in the Stamina Bar element), a teal outline shows it has focus,
  and Enter or Space opens the Stamina window, the same as a click. The Collapse button in
  the bar's menu keeps doing only its own job when pressed from the keyboard. A read-only bar (print, canvas)
  is not a tab stop.

- [FIX] **The − / + steppers keep keyboard focus when a press reaches the lowest or highest value** (SC-495).
  Steppers (Temporary Stamina, Stamina, counters, the roll controls' Edges and Banes, and the like)
  turn the − button off at the lowest value and the + button off at the highest. If you pressed that button with the
  keyboard, it used to lose focus when it turned off, so Enter and Space did nothing until you tabbed again, the
  focus outline vanished, and a screen reader lost its place. Focus now moves to the number beside the button, with
  the usual focus outline, so you can carry on from there. Steppers that only display their number (Edges and Banes)
  get the same, without making the number a Tab stop. Using the mouse behaves as before.

- [FIX] **The buttons in a Stamina bar's menu panel no longer also open the Stamina window** (SC-492).
  Clicking the panel's collapse button used to open the Stamina window as well as collapsing the bar. The panel's buttons now do only their own job; clicking anywhere else on the bar still opens the
  Stamina window.

- [FIX] **The Recoveries popover's −, + and Catch breath buttons keep the plugin's own compact look in Obsidian** (SC-526).
  With the "Edit Recoveries with a popover" setting on, clicking the Recoveries markers opens a small popover with −, + and Catch
  breath buttons. In Obsidian those three took Obsidian's own button look: taller (30px instead of about 18px for − and +),
  with Obsidian's drop shadow, text colour and font size. They now keep the plugin's compact buttons (− and + about 18px,
  Catch breath about 26px, on desktop and phone) in the card's font, without Obsidian's shadow. Keyboard focus on them
  shows the plugin's usual teal-cyan ring instead of Obsidian's grey halo.

- [FIX] **Minion pool window: damage beyond what the squad has left kills every minion still standing, and a heal can't bring back a dead one** (SC-417).
  Damage larger than the pool could take (an area attack that overkills, or a pool already below its next kill)
  asked you to kill more minions than were alive, so Apply stayed disabled. The kill count now comes from the
  minions still alive, and a pool at 0 kills them all. A heal never asks for a kill, and it can't lift the pool
  above what the living minions are worth: the window states that limit, and Apply is disabled with the reason
  (also read out by a screen reader) instead of applying the heal. An edit to a squad's pool from the detail row
  now updates every cell of the squad at once, so a killed minion's cell shows DEAD straight away. 6.0.2 had all
  of these.

- [FIX] **Counters, montages and negotiations no longer add lines you never wrote when the plugin saves a change** (SC-482).
  A counter holding only a name and a value used to gain `min_value: 0`, `value_height: 3` and `name_height: 1`
  the first time you pressed + or -, a montage gained `successes: 0` and `current_round: 1`, and a negotiation its `currentArgument` and
  `i5`..`i0` lines. A save now changes only the fields it touched; anything you
  did write is kept as before.

- [FIX] **The initiative tracker no longer adds keys you never wrote when you click in it** (SC-485).
  A tracker with a hero and an enemy group used to gain `isHero`, `conditions: []`, `current_stamina`,
  `temp_stamina`, `has_taken_turn`, `is_squad`, a full `instances` list for every creature and a `malice` line
  the first time you toggled a turn or changed Stamina. Values the tracker fills in for you now stay out of the
  note until they change; damaging one creature writes that group's instance list, and everything you wrote is
  kept as before. A hero or creature written as just a `statblock:` keeps following that statblock instead of
  copying its name, Stamina and image into the block on the first click.

- [FIX] **A Reading view no longer jumps to the top when a tracker in it changes from another pane, a popout, or an outside edit such as Sync** (SC-470).
  Clicking a tracker in one pane used to throw a second pane on the same note back to the top, and so did an edit
  arriving from Sync, git or another plugin. Every open Reading view of the note now keeps its scroll position.
  Setting and releasing that hold is also much cheaper, so large tracker notes stutter less after a click.

- [FIX] **Live Preview no longer jumps when a tracker in the note changes from another pane, a popout, your own click, or an outside write such as Sync, git or another plugin** (SC-478).

- [FIX] **A Reading-view note no longer jumps to the top when a tracker in a note it embeds changes** (SC-479).
  With `![[Tracker note]]` in a note you are reading, a change to the tracker (from another pane or an outside edit)
  could throw the embedding note back to its title when the embed filled most of the page and you were scrolled to
  its end. The embedding note now keeps its scroll position. (Live Preview: see SC-522 above.)

- [FIX] **A Live Preview note no longer jumps when a tracker in a note it embeds changes or is clicked** (SC-522).
  With `![[Tracker note]]` in a note open in Live Preview, a change to the tracker (from another pane or an outside
  edit) could throw the embedding note elsewhere when you were scrolled near the end or below the
  embed (for example from the end of the note up into the middle of it), and a click on a control in the embedded
  tracker scrolled the note to the top of the embed. The embedding note now keeps its scroll position and the text on
  screen in both cases. One visible change inside Live Preview embeds: clicking a tracker card in the embed no longer
  selects the embed (the cursor does not move onto it and the selected-embed outline does not appear); clicking the
  rest of the embed still does. Reading view and trackers placed directly in a Live Preview note are unchanged.

- [FIX] **On a slow or busy computer a note no longer jumps up after a tracker changes, and the end of a note no longer snaps back 64 px** (SC-472).
  When a tracker in an open note changes (a click, Sync, another pane or another plugin writing the note), Obsidian
  redraws it, and the plugin holds the note's height so your reading position stays put. That hold was dropped after
  a fixed 2.5 seconds. When the computer was slow or busy, for example with the same note open in a second pane,
  Obsidian often had not started to redraw yet, the hold ended too early, and the note jumped up (in our tests it
  scrolled from 2779 px to 2001 px in Reading view, and from 7486 px to 3745 px in a Live Preview note that embeds the
  tracker). The hold now ends when Obsidian has finished redrawing the tracker, and the 2.5 seconds are only a safety net,
  so a redraw that comes late no longer jumps, even if you scroll while you wait for it (a reader who scrolls to the very end of a long note can still settle up to about 500 px higher, as before). A change that
  Obsidian never redraws still lets go after about 3 seconds, and the hold lets go at once when you open another note
  in the same pane. Also fixed: holding the position added 64 px of empty space below a note, so if you were reading at
  the very end, the page snapped back 64 px when the hold ended. One small trade: when a change makes the end of a note
  shorter (you delete the last tracker), the empty space under the note stays about 1 second longer than before, and
  the page ends in the same place.

- [FIX] **Turning Draw Steel Elements off and back on no longer leaves cards in Live Preview callouts and embeds unclickable** (SC-545).
  With a note open in Live Preview, turning the plugin off and on in Community plugins left the cards inside a
  `> [!note]` callout, or inside a note embedded with `![[note]]`, on screen but dead: a click on + saved nothing and
  no error showed. The cards are now redrawn when the plugin is back on, so the click saves; a card that was scrolled
  out of the page at that moment (about a screen or more away) is redrawn when you scroll back to it. A note whose
  callout was changed while the plugin was off (a click's save still pending when you turned it off), or that was
  opened while the plugin was off, is redrawn as a whole once the plugin is on, which clears that note's undo
  history. The update that installs this fix does the same once for each open note that has such a card, and during that
  one update a card scrolled out of the page stays unclickable until you reopen the note. Not covered: cards on a
  canvas and in hover previews.

- [FIX] **In Live Preview, typing and scrolling in a note with a callout holding many blocks is no longer slowed by the identical-callout check** (SC-547).
  Since SC-537 the plugin checks, after every edit, scroll and cursor move, whether a callout's cards still sit on
  their own blocks. For a callout holding many blocks (forty counters, say) that check re-read the whole callout once
  for every block in it, so it got much slower with each block added and made typing and scrolling in such a note
  feel heavier. It now reads each callout once per check. Which cards are redrawn, and when, is unchanged, with one fix: in two
  identical callouts that each hold two or more blocks of two kinds, a click could leave a card of one kind in the other callout
  showing the clicked value, and that card's next click wrote the callout you had clicked first. Both kinds are checked now.

- [FIX] **Two quick clicks on identical blocks each count in the block you clicked** (SC-544).
  When a note has three or more blocks that read the same (three counters set to 5, or three callouts each holding
  the same counter) and you clicked + on one and then + on another within about half a second, the second click
  could be saved into the block below it. Disk went from `[5,5,5]` to `[6,5,6]` instead of `[6,6,5]`, and the lower
  card briefly showed the other card's number. Now each click is saved into the block you clicked and each card shows
  its own number. This holds in Live Preview (callouts and plain code blocks), in Reading view (callouts and plain
  code blocks), with one pane or two panes of the same note.

- [FIX] **In Live Preview, clicking a button on a card inside a callout no longer turns the callout into its markdown text** (SC-540).
  A card inside a `> [!note]` callout (a counter, for example) used to be replaced by the callout's markdown, with
  the cursor inside it, after a click on one of its buttons (+ on a counter) or on its text. The card now stays drawn, the cursor and scroll
  position do not move, and the click still does its job. Clicking the callout's own text or title, its `</>` button
  and its fold arrow work as before, and links inside a card in a callout still open.
  The same holds for buttons that redraw the whole card (an initiative tracker's Advance round), and an initiative tracker embedded with `![[note]]` is no longer selected by such a click either.

- [FIX] **In Live Preview, with two identical callouts in a note, a click in one no longer changes the other callout's number or its block** (SC-537).
  Put two callouts with exactly the same text in one note, each holding the same block (two `ds-counter` blocks at 5,
  say), and click + in the upper one in Live Preview. The note was right (6 and 5), but the lower callout then showed
  6, and a click on it changed the upper block instead of the lower one. Each callout now keeps
  its own card and value, and its clicks and saves go to its own block. This holds when the two callouts are far apart
  in the note (the lower one off screen when you click, shown correctly when you scroll to it), when you click the
  other callout's title straight after the +, for three identical callouts, for callouts holding two blocks, and for
  callouts inside callouts.

- [FIX] **With two identical blocks in a note, editing one no longer makes the other disappear, show the wrong number, or write into the first block** (SC-481).
  Put two blocks with exactly the same text in one note (two identical counters, say), open it in Reading view or
  Live Preview, and click a control in the upper one. The lower block could vanish until you reopened the note,
  show the upper one's new value, and a click on it then changed the upper block instead of the lower one. Each block now keeps
  its own card, its own value, and its clicks and saves go to its own block. Three identical blocks, identical
  montages, blocks inside a callout or a quote, and the view adoption setting turned off are covered too.

- [FIX] **A reference that points back to itself now shows one "Reference loop" card instead of nesting forever, and a note open in two panes no longer shows a false "Reference nesting too deep"** (SC-536).
  A card whose text holds a reference back to itself (a feature whose effect shows `@Self.md`, or two notes that
  show each other) used to open card inside card without end in Reading view and Live Preview, until Obsidian
  slowed down. It now stops at one card with a "Reference loop: … is already shown by a card this one is inside"
  card nested in it. References nested more than 5 deep stop with "Reference nesting too deep: more than 5
  references inside one another". The check follows what is actually inside what, so the same note shown in two
  panes, after turning the plugin off and on, or redrawn twice quickly, shows its card each time instead of a
  "Reference nesting too deep" error in one of them.

- [FIX] **A tracker redraws about 40 % faster after a change** (SC-533).
  Each time a tracker was redrawn (a stamina change, a hero added, a write from another pane or from Sync), the
  hover menu's placement code made the browser restyle the whole tracker twice more before anything was drawn.
  For a 25-hero tracker that was about 340 ms of an 850-900 ms redraw, in Reading view and Live Preview alike.
  The menu now measures its card in the next frame, once for every card drawn in that frame, and the redraw takes
  about 500 ms. Also fixed on the way: in Reading view, the hover menu of a block that starts below the first
  screen sat 1 px too low and 1 px too far left, on the card's top border; it now sits where it does on every other block.

- [FIX] **The hover menu of a block at the top of a callout can be clicked** (SC-520).
  When a block (a stamina bar, a counter, a statblock, ...) is the first thing inside a `> [!note]` callout, the
  hover menu above it (Collapse) sits over the callout's title row,
  and Obsidian cut it off there in Live Preview and in Reading view: it was never drawn, and a mouse click on the
  spot landed on the callout title instead (in Live Preview that turned the callout into its source text; on a
  foldable callout it folded it). The menu now shows above the block when you hover it, its buttons work with
  the mouse, and clicking one no longer opens the callout's source. In Live Preview the menu sits a little
  further left in such a callout, so Obsidian's own `</>` button no longer covers the Collapse button. The
  callout's own title, fold arrow and `</>` button work as before. If the same callout also holds something wider
  than it (a wide table), the whole callout scrolls sideways, title included, instead of only its body.
  Blocks with text above them in the callout were not affected.

- [FIX] **The hover menu above an element can be clicked in Live Preview** (SC-502).
  In Live Preview, a mouse click on the menu above a block (Collapse)
  did nothing and moved the editor cursor to the line above the block: Obsidian cut the menu off at the block's top
  edge, so it was never drawn there. The menu now shows above the block when you hover it, the same place as in
  Reading view, its buttons work with the mouse, and it stays up while the pointer passes over Obsidian's own `</>`
  button on the way to Collapse. On the collapsed one-line bar, Expand now sits just left of that `</>` button
  (it used to be underneath it, so clicking it opened the block's source instead of expanding); the `</>` button
  works as before.

- [FIX] **Keyboard Collapse and Expand no longer drop you out of the block** (SC-505).
  Pressing Enter on an element's Collapse button used to throw keyboard focus to the page, so the next Tab started
  again from the top of the note; Expand on the collapsed one-line bar did the same. Now Collapse
  moves focus to the one-line bar's Expand button and Expand moves it back to the Collapse button, each with the
  focus outline. This applies to every element with the hover menu, not
  only the stamina bar. Clicking with the mouse behaves as before.

- [FIX] **The option chips in the Conditions modal and the Log-an-action form now use the plugin's own fill and text color, and keep their height** (SC-356).
  The Duration, Effect and icon chips in the Conditions modal and the Result chips in the Log-an-action form
  were painted with Obsidian's button gray and text color instead of the plugin's. They now match the rest
  of the plugin's controls. The chips are the same height as before, and still follow Obsidian's button height
  on a phone, so nothing gets harder to tap.

- [FIX] **The "View on steelcompendium.io" link in the not-installed card now uses the plugin's teal-cyan link colour** (SC-366).
  When a referenced compendium entry is not installed locally, the card's link (and its external-link
  arrow) used to show in Obsidian's own purple-blue link colour; it now matches every other plugin
  link (print keeps its link colour). The card's blue left stripe is also gone, from this card and
  from the other compendium-reference notice card; both now have a plain border all round.

- [STEEL] **Ability-card crests now use the site's solid action icons** (SC-563). In the Steel look, the shield on an
  ability card (including the abilities inside a statblock), a trait card or a kit signature card shows the same filled glyph
  the site draws (from MCDM's Draw Steel Glyphs font) instead of a thin outline, in the action colour. A villain action keeps its skull outline, and printing is unchanged (crests are not printed).
  As on the site, "no action" and "trait" share one star, and a few of the glyphs are placeholders until MCDM ships
  official action icons. The font is bundled unmodified under its CC BY-SA 4.0 licence (see the README).
- [FIX] **In Live Preview, a half-typed Malice quick-add (amount and label) now survives the initiative tracker's own save** (SC-605).
  Type an amount and a label, then press Advance round, the Malice - / + stepper, or any other tracker action that saves, and in Live
  Preview both boxes used to keep your text for a moment and then empty about half a second later when the note was written. They now
  keep it, with the caret where it was if you were still in one of them, and the hint, the Add button and the validation styling
  follow from it as in Reading view. Only a successful Add (the button or Enter) empties them, and what you have typed is
  never written to the note. A mouse click still never pulls focus into the tracker. Only the tracker that saved gets its draft back:
  an edit made to the note from outside (another window, a sync) starts the boxes empty as before. Not covered: another copy of the
  same tracker (an identical twin block, or the same note open in a second pane) still loses its own draft when this one saves (SC-620).
  Reading view and the sidebar tracker are unchanged.

- [FIX] **A colour swatch in the Conditions window is now announced by its colour name** (SC-582). A screen reader said "Color
  #1e8449" for the green swatch; it now says "Green", and likewise Red, Amber, Blue and Purple, inside the Color group. The hover
  tooltip is unchanged ("Green (#1e8449)"). After you pick a swatch, keyboard focus stays on it as before. The custom colour
  picker's labels are unchanged, since a custom colour has no name.

- [FIX] **In Live Preview, keyboard focus now stays on the button you pressed when the element saves and Obsidian redraws it** (SC-602).
  Press Enter on a counter's + (or Advance round, Make captain, Catch Breath, and so on) and the element saves its change to the note;
  before, focus fell to the page about half a second later, so a keyboard user had to Tab in again from the top of the note. Focus now
  stays on the pressed button, or on the control that replaced it (else on the element itself), with the keyboard ring when you were
  using the keyboard. This is done once for every element, not per element.
  A mouse click still never pulls focus into an element, and focus you moved away before the save lands stays where you put it.
  Reading view is unchanged. Not covered: the Conditions window still closes when a write lands (SC-384).

- [FIX] **Removing a condition with the mouse while using the keyboard keeps focus in the initiative tracker's conditions row, in Reading
  view and the pinned sidebar tracker** (SC-614). With focus on a row's Add Condition button (or on another condition's icon), a mouse click on a
  condition icon removed it and focus fell to the top of the page. Focus now stays on the Add Condition button, or on the same
  condition's icon, and moves to the next control in the row when the icon you had focus on is the one removed. Removing a condition with Enter or
  Space does the same. A click when focus was not already in the tracker still does not pull focus in, and focus on a control outside the conditions row
  stays where it was.

- [FIX] **Clicking a creature in the initiative roster while typing in a tracker text box keeps focus in the tracker, on the creature you
  clicked, in Reading view, Live Preview and the pinned sidebar tracker** (SC-615). With the cursor in the Malice quick-add amount or label
  (or, in Reading view, the encounter title being edited), a mouse click on a roster cell selected that creature and focus fell to the top of
  the page. Focus now moves to the cell you clicked, and what you had typed stays in the box. The click still saves a half-typed encounter
  title, as before. A click when focus was not already in the tracker still does not pull focus in.

- [FIX] **Clicking another creature in the initiative roster while using the keyboard keeps focus in the tracker, on the creature you
  clicked, in Reading view** (SC-609). With focus on the detail row's Stamina control (or any other control of the detail row), a
  mouse click on a roster cell switched the detail row and focus fell to the top of the page. Focus now moves to the cell you
  clicked. A mouse click when focus was not already in the tracker still does not pull focus in, and focus on a control the click
  does not replace (Advance round, say) stays where it was. Since SC-602 this holds in Live Preview too.

- [FIX] **A + / - or a form Save in a hover preview or an embed that stayed open while the note changed no longer writes into a different, identical counter in the shapes below** (SC-607).
  Open a hover preview or an embed of part of a note (`[[note#Tracker]]`, `![[note#^id]]`) and leave it open while something else
  changes the note (Sync, another app, the other pane): the first of two identical `## Tracker` sections deleted, two heading names or
  two `^id` markers swapped. Obsidian does not redraw such a preview, so a click on its + (or a Save in its edit form) used to be
  saved into the other counter, with no message. It is now saved into the counter the preview shows, or refused with the
  "changed on disk first" Notice and nothing written. Rare timing races remain, as before: a change that lands within a few hundredths
  of a second of Obsidian drawing or redrawing a preview can still be missed. New refusals, all safe (a Notice, nothing written):
  a section moved to another place in the note while its preview is open (reopen the preview to click again); an identical block
  added or deleted right next to the block you are editing; a change of more than 400 lines around the block while an identical
  counter exists; an outside edit within about a tenth of a second of opening a hover preview (that preview then refuses until
  reopened); and a preview that could not be placed when it was drawn.
  Hover previews of whole notes and plain (non-embedded) blocks are unchanged.

- [FIX] **When the note changes from outside while an initiative tracker window is open, the window closes with a Notice and keyboard
  focus returns to the tracker, in Reading view, Live Preview and the pinned sidebar tracker** (SC-608). The windows are the minion
  Stamina pool, hero and creature Stamina, Conditions and the Reset encounter confirm. A change from outside (Sync, another device) that
  alters the tracker redraws it, and the window used to vanish without a word while focus fell to the top of the page. It now closes, a
  Notice says "The note changed outside, so this window closed without saving" (anything typed or staged in the window is dropped, so
  it cannot overwrite the outside change), and focus goes to the same control in the reloaded tracker, the one you opened the window from.
  A window opened with the mouse gets the Notice but no focus move, and a change elsewhere in the note that leaves the tracker alone
  keeps the window open. The tracker's own Apply, Done and Escape are unchanged (no Notice). In the pinned sidebar, the window used to
  stay open after such a change and its Apply was silently lost (nothing was written, no Notice); it now closes the same way when the
  tracker changed, and stays open and writes when the change was elsewhere in the note.
- [FIX] **Keyboard focus stays in the initiative tracker after Apply in the minion Stamina pool window, and after closing the
  Conditions window, in Reading view and in the pinned sidebar tracker** (SC-603). Apply in the pool window rebuilds the whole
  tracker (and so does a captain's Stamina edit that turns its squad's bonus on or off), and an edit in the Conditions window
  rebuilds that conditions row, so the button you had used to open the window was gone and focus fell to the top of the page.
  The window now gives focus back to the control that replaced it: the detail row's Stamina control, the roster cell of the same
  minion, or the Add Condition button. Cancel and Escape still return to the button you pressed. A mouse click never pulls
  focus into the tracker, and neither does a window opened while focus was somewhere else. Since SC-602 the pool window's Apply keeps focus in
  Live Preview too (the Conditions window route there is not covered: it closes when the write lands, SC-384).
- [FIX] **What you have typed in the initiative tracker's Malice quick-add boxes is no longer lost when the tracker rebuilds, in
  Reading view and in the pinned sidebar tracker** (SC-589). Type an amount and a label, then press Advance round (or Make/Relieve
  captain, Reset turns, Reset encounter, or any other action that rebuilds the whole tracker), and both boxes used to come back
  empty. They now keep what you typed, with the caret where it was if you were still in one of them, and the sidebar tracker keeps
  your place in a box when the note changes from outside. Only a successful Add (the button or Enter) empties them, and what you
  have typed is never written to the note. Since SC-605 this holds in Live Preview too.
- [FIX] **+ and - in a hover preview of a heading or block link save when an identical counter sits elsewhere in the note** (SC-594).
  Hover over a link such as `[[long note#Tracker]]` or `[[note#^id]]` and press + or - on a counter in the preview: if the note
  held a counter with the same contents elsewhere, the click was not saved and the "changed on disk first" Notice showed,
  although nothing had changed. The click is now saved into the counter you hovered, and the identical one is left alone (also
  for a second click in the same preview, a counter in a callout, Reading view and Live Preview, and `![[note#Heading]]` and
  `![[note#^id]]` embeds). The click is saved only when the note itself confirms where the hovered counter is; otherwise nothing
  is written and the Notice shows. So a click is no longer written into a counter you did not hover when the note was edited
  from outside (Sync, another app) just before your click. Not saved, with the Notice: a counter in a list item or a footnote; a
  counter edited from outside just before the click (the preview still shows its old value); a hovered section moved, pasted
  over or removed from outside just before the click, before Obsidian has re-read the note; a preview Obsidian did not open from
  a link hover, one already open when the plugin loaded, or (heading links) one that shows another heading than its link names;
  a link that names two places (two headings of that name, or two `^id` lines) while the counter's contents also occur twice; a
  heading hover where the heading is written with an underline (`Tracker` over `=====`) or differs from the link's name
  (formatting, a colon); and a whole-note hover whose counter was edited from outside. The Edit form opened from a preview is
  placed the same way (SC-596; the preview-left-open case is fixed by SC-607).
- [FIX] **Keyboard focus stays in the initiative tracker after Advance round, Make/Relieve captain, Reset turns, Reset encounter
  and the Malice quick-add, in Reading view** (SC-588). Each of these rebuilds the whole tracker, and focus used to fall to the
  top of the page, so a keyboard user had to Tab back in from the top of the note after every press. The control that replaced
  the one you pressed now takes focus: the same button (Advance round, Reset turns, the Malice amount or label field, the Reset
  encounter item once its confirm window has closed), or, for a captain badge, Make captain and Relieve captain trade places on
  the same creature. A mouse click never pulls focus into the tracker, and neither does a rebuild that starts while focus is
  somewhere else. Since SC-602 this holds in Live Preview too.
- [FIX] **The Malice log records what the pool actually did** (SC-578). With Malice at 2, quick-adding -5 sets Malice to 0 but the
  log said -5, so the log no longer added up to the pool; Advance round with a negative `round_gain` had the same gap. Now a
  log entry's amount is the change the pool really made, and when the pool stopped at 0 the entry also keeps what was asked
  for in a new optional `requested` field and the log line says so: `R2: -2 — Spend (-5, capped at 0)`. A change that applies
  nothing (-5 from 0, or a negative `round_gain` from 0) is still logged, as `R3: 0 — Round gain (-3, capped at 0)`; a zero
  amount reads `0`, not `+0`. Entries that were not capped are written as before, with no `requested` key.
- [FIX] **Malice in the initiative tracker never goes below 0** (SC-577). Pressing - on Malice at 0 used to write
  `value: -1` into the note, and a negative `round_gain` took Malice below 0 on Advance round and labelled the button
  "Advance round (+-3 Malice)". Now the - button is disabled at 0, a negative `round_gain` is still applied but stops at 0
  (the Malice log shows the change it made; see the SC-578 entry above), and the button reads "Advance round (-3 Malice)".
  A hand-edited negative `value` counts as 0 everywhere (it shows as 0, and Advance round or a quick-add of +3 from a
  stored -2 gives 3); the note is not rewritten until you change Malice.
- [FIX] **A block's edit form saves again in two cases that SC-556 refused although nothing was unclear** (SC-584).
  (1) You hover over a link to a note holding a counter (or the counter is shown in an embed of part of a note), press +
  on it and then its Edit pencil right away: Save was refused ("a change to a block in <note> was not saved — the block
  changed on disk first") even when that counter was the only one in the note, in a short note too. It now saves into the
  counter you pressed + on. How the form finds its block: when the card is a block on its own, by the embed's link or the
  block's text, and failing that by the spot where the plugin wrote that +; when the card is a callout, a quote or another
  container holding several blocks, always by the spot where the plugin wrote that +, because the container Obsidian shows
  is still the one from before the +. So two counters in one callout or quote that read the same after the + save the lower
  one (a heading embed used to write the upper one). If the counter is edited or deleted from outside (Sync, another
  editor) between the + and Save, Save still writes nothing and shows the same Notice. A form opened on a hover preview or
  an embed without a + on that card first is unchanged: when the plugin cannot tell which block the preview shows, Save is
  refused with the same Notice. A counter inside a list item or a footnote is unchanged too: the + is not written there
  (a Notice says so), and so Save writes nothing. (2) A block embed of a callout
  (`![[note#^id]]`) whose callout has more text after the counter, in a note with an identical callout elsewhere: Save was
  refused. It now saves into the embedded callout and never into the other one. A callout embed whose `^id` line is not
  directly under the callout, or whose position Obsidian's index of the note has wrong, is still refused with the same
  Notice, and so is a form in a container holding several blocks when hundreds of lines changed on both sides of it
  between the + and Save.
- [FIX] **The initiative tracker repaints correctly after "Reset encounter state"** (SC-576). After Reset encounter -> Yes
  the tracker used to show every enemy group empty and every hero at 0 Stamina with a red Dying chip, although the note
  was reset correctly. It now shows the enemy rows and the heroes at full Stamina, as a reload of the note does. It also
  stops the next action after a Reset from writing a wrong value into the note: damaging a 30-Stamina hero by 5 right after a
  Reset wrote `current_stamina: -5` instead of 25.
- [FIX] **Deleting a block right after clicking it no longer sends the click into another block** (SC-480). If you
  pressed + or − on a block and, before the click had been saved, that block was deleted from outside (Sync, another
  editor, another pane), the click was saved into a different block of the note: an identical one that was left, or a
  neighbour that the same outside edit had changed to read the same. You never touched that block. Now nothing is saved
  and a Notice says so ("a change to a block in <note> was not saved — the block changed on disk first"); the outside
  change is kept. A note with no identical block behaves as before, except that if the same outside edit deleted another block and moved this one into its place, the click is refused with the same Notice. Limits. If the block was cut and pasted somewhere
  else in the note in that same moment and the note has another block that reads the same, the click is refused with the
  same Notice although the block still exists. If hundreds of lines changed around the block in that moment and an
  identical block exists, the click is refused the same way. Two identical blocks with only blank lines between them: if
  one is deleted from outside the plugin cannot tell which, so a click on the upper block is saved into the block that
  is left. When a click is refused but its block is still in the note (the cut and paste case and the
  hundreds-of-lines case above), the card keeps showing the click: the next click on that card saves it together with
  the new one, and leaving the note first drops it.
- [FIX] **"Reset encounter state" clears a minion squad's action pips** (SC-575). A squad whose Move (or Main,
  Maneuver, Second move or Triggered) pip was pressed kept it pressed after Reset encounter -> Yes, in the note and after
  a reload. Reset now clears the squad's shared pips along with every other creature's.
- [FIX] **No more coloured left stripes on cards** (SC-558). The thick coloured bar down the left edge of ability
  cards (red, blue, green and so on by action type), of power-roll and Montage "Test tiers" rows, of a
  featureblock's "Level N Advancement" options and of the error card is gone. An ability's action type shows in its
  icon and its usage text, and a row's tier in its badge (the colour wash behind the row stays). The error card is
  framed all the way round in its stage colour (orange for parse and schema, blue for reference, red for render),
  and its title is that colour toned toward the body text so it stays easy to read. A "Level N Advancement" group sits
  in its own recessed panel. On paper (print and PDF export) the action-type bar is gone from statblocks,
  featureblocks and kits, and the violet bar Obsidian draws beside a class or perk quote is gone too.
- [FIX] **Saving a block's edit form after that same block was changed or deleted elsewhere no longer writes your edit
  into another block** (SC-556). If a note has two or more blocks that read the same and the block you had the edit
  form open on was edited or deleted from outside (Sync, another editor, a hand edit) while the form was open, Save could
  write your edit into one of the identical blocks that was left, one you never opened. Now nothing is saved, a Notice says
  so ("a change to a block in <note> was not saved — the block changed on disk first"), the form stays open, and the
  outside change is kept. The Notice shows on every such Save, also when you press Save again within a few seconds. A
  card's own + and − are not affected, and neither is a form whose block only moved because of an edit above or below it,
  or a form opened on a card in an embed of one heading or one block of a note (`![[note#Heading]]`, `![[note#^id]]`), also right after pressing + on the card. A form in an embed finds its block by the embed's own link. In a hover preview, or when Obsidian's index of the note is behind a change, it finds the block by its text instead. If the plugin cannot tell which block an embed or preview shows (the same text appears twice, or the block changed before you opened the form), Save writes nothing and shows the same Notice, in a short note as in a long one, and never writes into another block. Limits. Two identical blocks with only blank lines between them: if one is deleted from outside, the plugin cannot tell
  which, so the form on the upper block saves into the block that is left, and the form on the lower block is refused
  with the same Notice. And if hundreds of lines changed both above and below the block while the form was open, Save is
  refused the same way even though the block itself is unchanged: copy your text out and reopen the form.
- [FIX] **A block with no closing ``` at the end of a note no longer loses the note's final newline when it
  saves** (SC-477). If a tracker's code block was never closed (nothing after it but the end of the note), saving a
  change added the closing ``` but deleted the newline (or blank lines) that ended the note, both when you changed it
  and stayed on the note and when you switched to another note before the save went out. Both saves now leave
  them in place.
- [FIX] **Conditions window: a focused color swatch no longer looks selected, and a selected one no longer looks
  focused** (SC-361, SC-473). The chosen swatch now shows a white check inside it (with a dark outline, so it reads
  on every color); keyboard focus draws the same teal-cyan ring the rest of the plugin uses, around the swatch.
  The custom-color (pipette) swatch gets the focus ring too (it had none), and fills with your color and shows the
  check when the condition's color is not one of the five presets. The swatches also lose Obsidian's button
  shadow and all render at one size.
- [FIX] **Authoring autocomplete: a code block opened with extra words after its type now gets key and value
  suggestions** (SC-476). In a block opened with ```` ```ds-stamina-bar extra ````, the suggester read the whole
  line after the backticks as the block's type, found no such type and offered nothing. It now reads only the
  first word, as the rest of the plugin does.
- [FIX] **Minion pool window: the Apply button and the line above it state the damage the pool actually loses**
  (SC-566). Hitting a squad with more damage than its pool holds (99 damage to 5 minions on a pool of 20) used to
  read "Deal 495 damage, kill 5 minion(s)" and "495 damage will kill 5 minion(s)". They now read "Deal 20 damage,
  kill 5 minion(s)" and "20 damage will kill 5 minion(s)", the same as the Stamina window's button. The bar still
  shows the full damage, and Apply writes the same pool as before.
- [FIX] **Minion pool window: lowering the damage after ticking minions to kill unticks the extra boxes**
  (SC-567). It used to leave all those boxes ticked and Apply disabled, with a tip asking for fewer kills than were
  ticked. It now unticks the most recent pick first and keeps your earlier ones, so Apply is ready and kills
  those. Raising the damage again does not tick them back.
- [FIX] **Minion pool window: a squad whose pool is at 0 with minions still alive can now have them marked dead**
  (SC-573). The window ticked every living minion but left Apply disabled ("No Stamina Change"), so the deaths
  could not be recorded. Apply now reads "Kill 5 minion(s)" and the line above it says "The pool is at 0, so 5
  minion(s) die." (also after staging damage on the empty pool, where the button used to read "Deal 0 damage,
  kill 5 minion(s)"). Apply marks them dead and leaves the pool at 0. Heals are unchanged. A pool edited by hand
  to below 0 now counts as 0 in the window, so pressing + then - no longer leaves Apply disabled.
- [FIX] **Minion pool window: custom conditions show an icon** (SC-574). A condition that is not one of Draw
  Steel's built-in ones (for example "on-fire") used to have no icon in the window, so it could not be seen or
  removed there. It now shows the same dashed-circle icon as the initiative tracker, named "Remove On Fire", and
  an icon you set on it still wins. A condition listed twice shows two icons, and a click removes only the one
  you clicked.
- [FIX] **Minion pool window: a minion's condition icons can be removed from the keyboard** (SC-572). Each
  icon is now a real button, named "Remove Bleeding" (and so on) for screen readers: Tab reaches it and
  Enter or Space removes that condition, like a click, and focus moves to the next icon (never out of the
  window). A keyboard focus ring shows on it. The look is
  unchanged, but the hover tip now reads "Remove Bleeding" instead of "Bleeding".
- [FIX] **Conditions window: clicking a row's cog or a color swatch while the "Add condition" dropdown is open
  now works** (SC-474). The dropdown used to collapse the moment the mouse button went down, which shrank and
  re-centred the window under the pointer, so the click often landed on nothing. It now collapses when the click
  completes, after the cog or swatch has been pressed.
- [FIX] **Conditions window: picking a color, duration or effect with the keyboard keeps focus where you
  were** (SC-468). Pressing Enter or Space on a color swatch, a duration chip or an effect chip used to
  throw focus back to the row's cog button, so you had to Tab all the way back to the next option. Focus
  now stays on the option you just chose (a custom color stays on the custom color field), and a mouse
  click shows no extra focus ring.
- [FIX] **The Montage board scrolls sideways instead of cutting off its right-hand columns** (SC-326).
  With many rounds (or on a touch screen, where the round columns are wider) the board grew wider than
  the card and the later rounds and the Tally were clipped with no way to reach them. The board now scrolls
  sideways inside its frame (Shift + mouse wheel, trackpad, touch, or Tab to a control), and it stays where you
  scrolled it when you log a result or end a round, instead of jumping back to round 1. A board that fits
  looks exactly as before, and the narrow one-column layout and printing are unchanged.
- [FIX] **A long Montage board keeps the hero names in view while it scrolls sideways** (SC-490). While the
  board is wider than its card, the "Hero" corner and every hero's name (with its row action button) stay
  pinned at the left edge, on a solid background with a thin edge line, and the round columns and the Tally
  slide under them. Tab (and Shift + Tab) never lands on a control hidden under the pinned column. A board that
  fits looks exactly as before, and the narrow one-column layout and printing are unchanged.
- [FIX] **A block inside a callout or a quote now saves its changes** (SC-455). A Draw Steel block
  nested in `> [!note]`, a plain quote, or a callout inside a callout (each line starting with
  `> `) drew and took clicks but never wrote them back, and said nothing; the change was lost on the
  next redraw. It now saves in Reading view, in Live Preview (callouts) and from the sidebar, keeping
  the `> ` on every line and leaving the rest of the note untouched. A block that still can't be saved
  (one in a list item) now tells you with a notice instead of failing silently; see
  [Blocks inside callouts and quotes](docs/writing-blocks.md#blocks-inside-callouts-and-quotes).
- [FIX] **A block with a space before its name now keeps saving** (SC-457). A block opened as
  ```` ``` ds-counter ```` (a space, several spaces or a tab between the backticks and the block name;
  Obsidian draws it as the block) was treated as having no name: a click made just before leaving the note
  (switching notes or closing the tab) was dropped with a "not saved" notice, and "Pin to sidebar" could
  not find the block. It now saves and pins like any other block, and the
  space before the block name is kept.
- [FIX] **Edits in Reading view now save in notes that contain a stray carriage-return character above
  the block** (SC-460). A lone carriage return (a `\r` with no line feed after it, left behind by some
  imports and editors) anywhere above a block made clicks in Reading view do nothing, and the sidebar could
  pin the wrong one of two blocks. Obsidian counts such a character as a line break, and the plugin now
  counts lines the same way. The character itself and everything else outside the block are left exactly as
  they were.
- [FIX] **The text size settings now also resize the Compendium search window, the settings preview
  caption, and the sidebar header** (SC-422). Small text size already resized text inside Draw Steel
  blocks and dialogs, but three places around them ignored it: the type, source and code lines (and
  the "no compendium indexed yet" hint) in the Compendium search window, the "Preview" caption above
  the sample in Settings, and the sidebar's panel header and empty-sidebar message (sidebar is
  experimental). They now follow Small text size like the rest. At the default sizes nothing changes.
- [FIX] **Notes with Windows (CRLF) line endings work with the sidebar, and saves keep the note's line
  endings.** A block pinned to the sidebar in a CRLF note could not be found, so its changes never saved.
  Saving a block from Reading view or the sidebar, pinning one, and the encounter builder's "Create tracker
  block" no longer leave a CRLF note with mixed line endings: the note's own ending (its majority ending, if
  it already mixed the two) is used for the text DSE writes, and nothing outside the block is touched. Notes
  with Unix (LF) endings are unchanged.
- [FIX] **Stamina editor: the Apply button now says exactly what it will apply, and a few smaller
  fixes** (SC-427). Typing a Stamina value above max (or below the lowest allowed) used to make the
  button promise more than it did: with max 20 and 10 current, typing 30 said "Gain 20 Stamina" but
  only gained 10. The field now snaps to the nearest allowed value as you commit it (30 becomes 20),
  the button says "Gain 10 Stamina" (also while you are still typing), and the + / - buttons stop at
  the limits. A hand-edited Stamina that is already out of range no longer flips the buttons around:
  Damage never heals, Healing never damages, and Kill and Full Heal never say "Gain" / "Lose" the
  wrong way round, and a Damage or Healing that only brings it part of the way back still shows the
  change that really gets saved; applying only a Temp Stamina change no longer quietly rewrites an
  out-of-range Stamina. An exponent in the Apply box such as "1e3" now counts as 1000 (it counted as 1), in the
  initiative minion Stamina window's damage and minion-count boxes too. Reset also puts the Apply
  box back to 0.
- [FIX] **Fixed: the sidebar sometimes lost its encounter ("Backing block not found") right
  after its first save, about 1 time in 33, and the encounter builder's "Open in sidebar"
  sometimes added a second tracker block** (SC-360). The hidden id that ties a sidebar panel to
  its block could be a value like `056948` or `4e8540`, which the first save rewrote into a
  different number, so the panel (or the encounter) could no longer find its own block. New ids
  can no longer take that shape. A note pinned before this fix can still lose its panel once, on
  its first save after you update. Re-linking the panel from the note ("Send to sidebar" again)
  repairs it for good: it reuses the id the save left behind instead of adding a second one. An
  encounter that already carries such an id now reopens the same tracker on every press. If its old tracker was
  already hit by the bug, it may open one more tracker one last time; the old tracker keeps its
  state. If a block has a hand-edited `_dse_anchor` line the sidebar cannot read, it is no
  longer sent to the sidebar (you get a message saying what to fix) instead of getting a
  second, conflicting line.
- [FIX] **A save that changes nothing no longer leaves extra blank scroll space at the bottom
  of the note** (SC-260). When a block wrote back exactly what the note already contained
  (for example re-applying the same value in reading mode), the page held its height for a
  couple of seconds waiting for a redraw that never came. It now only holds the height when
  the note is actually going to change.
- [FIX] **Initiative: the minion Stamina pool window no longer gets stuck all-checked, and no
  longer opens on a stepper button** (SC-429). Lowering the pool to 0 ticks every minion for
  you; raising it again now un-ticks the ones the window ticked (the ones you ticked yourself
  stay) instead of leaving all of them checked with Apply stuck on "Select 4 minion(s)". The
  window opens with the cursor in the Apply box, like the single-creature Stamina window, so
  Space or Enter right after opening no longer lowers the pool. The "minions hit" box now caps
  at the minions still alive (a larger typed number is brought down to it when you press Apply
  Damage), the "0 damage will kill 0 minion(s)" line stays hidden until there is a change
  pending, and "Select 0 minion(s) to kill." no longer appears when no minion is owed.
- [FIX] **Initiative: editing the selected enemy's Stamina from its roster cell now updates the
  detail row too** (SC-426). Double-clicking a creature's cell in the roster and applying a
  new Stamina (or Temp Stamina) used to change the cell and the note but leave the detail row
  above it on the old number, with a full bar and no Winded tag, until the tracker next
  re-rendered. The number, the bar and the Winded/Dead tag now follow the edit at once.
- [FIX] **Hovering a button now shows its explanation, not just its name** (SC-324). The
  hero **Respite** button, the negotiation **Complete Argument** button, the compendium
  migration's **Sync without moving** button, a save-ends condition's **Roll save** button
  and the initiative **Advance round** button (with its Malice gain) each carried hover text
  that was silently thrown away, so the hover repeated the label. Obsidian draws the hover
  from the same text screen readers announce, so each of those buttons now has one full
  label (the name first, then what it does), and screen-reader users hear it too. The
  stamina modal's **Spend Recovery** and the read-only **Catch Breath** button now keep their
  name when they show why they are disabled ("Spend Recovery: No Recoveries remaining").
- [FIX] **Clicking a control no longer strips extra words after the block type on the opening
  fence line** (SC-290). A block opened as ```` ```ds-counter extra ```` used to be rewritten as
  ```` ```ds-counter ```` by the first interactive write, in Reading view and in the sidebar; the
  whole info string is now kept, spacing included.
- [FIX] **Initiative: clicking a hero's portrait now shows the acted frame immediately**
  (SC-423). The 2px light-grey metal frame used to appear only after something else
  re-rendered the tracker (adding a Malice log entry, for example); the seal badge showed at
  once but the frame did not. Un-clicking clears it immediately too. The enemy-group and
  portraits-off turn buttons got the same in-place fix. The initiative docs GIF is
  regenerated.
- [FIX] **Catch Breath no longer spends a Recovery for nothing** (SC-428). At full Stamina (or
  when the recovery value is 0, i.e. a max Stamina of 2 or less) the Catch Breath button used to
  stay enabled, and a click spent a Recovery for +0 Stamina. It is now disabled with a tooltip
  saying why, on the Stamina bar and the hero sheet, and the Recoveries popover's "Catch breath"
  button is disabled in the same cases (and with no Recoveries left, or while Dying) instead of
  doing nothing. The Stamina editor's Spend Recovery now says "Recovery value is 0" rather than
  "Already at maximum Stamina" when the recovery value is the reason.
- [FIX] **Clicking a Recoveries marker keeps the keyboard on the marker row** (SC-428). After a
  click, the arrow keys, Home/End and Escape went nowhere until you Tabbed back to the row, and
  Tab restarted from the page. Focus now stays on the row, also through the save that follows.
  A mouse click draws no focus ring on the row (the keyboard still does), and a keyboard Catch
  Breath that fills Stamina, or the popover's Catch breath pressed with the keyboard, hands
  focus to the row instead of dropping it. A hero whose class is unresolved reads "Max Stamina
  unknown" rather than "Recovery value is 0".
- [FIX] **Stamina editor and minion pool editor: the first click on Apply now applies a typed
  value** (SC-430). Type a new Stamina, Temporary Stamina or minion-pool value and click Apply,
  and if you hit the button's edge the click was swallowed: the field committed, the button's
  label changed ("Lose 3 Stamina"), nothing was saved, and you had to click again. Apply now
  enables and relabels as you type, and clicking it saves the typed value straight away.
- [BREAKING] **The "Sync compendium (legacy alias)" command is removed** (SC-406). It was
  kept through 6.x so a hotkey bound to it would keep working; a hotkey still bound to it
  now does nothing — bind it to **Sync compendium** instead (see the
  [migration guide](docs/migrating-to-7.md#1-re-sync-your-compendium)).
- [FIX] **Beastheart companions (Panther, Drake and the rest) now render when you reference
  them with `ds-scc`** (SC-390). They showed a "has no renderer in this plugin" card; they
  now draw as full statblock cards: "Companion" in the head, a **Skills** line in the stat
  grid, free strike and stamina as written ("1 + M", "= yours"), and their level 1
  abilities. This needs the matching compendium data, so run **Sync compendium** after the
  next compendium update. The docs now also say which kinds of entry `ds-scc` can't draw yet
  (skills, saints, gods, chapters, projects, movement, negotiation, skill groups and
  monster-group lore). Updates `steel-compendium-sdk` to 3.1.0, which carries a companion's
  `skills` and its text `free_strike` ("1 + M") itself.
- [FIX] **A statblock with an empty EV no longer prints a dangling "EV"** (SC-390).
  Companions and the summoner champions have no EV; their cards used to show "EV" with
  nothing after it. The label is now left out. A statblock that omits `ev` entirely still
  reads "EV N/A".
- [FIX] **The Small, Large and Control text size sliders now actually change the text**
  (SC-372). They saved fine but did nothing: moving "Large text size" to 120% left a card name
  at 20px, and the other two sliders were the same. Card names, band titles, ability keyword
  and action chips, display numbers and headings now follow Large text size; labels, captions,
  hints and tallies follow Small text size; buttons, steppers, tabs and collapse headers follow
  Control text size (screen only). Text nested inside other text, such as the power-roll tier
  badges, follows its setting too. They work inside dialogs too, and Small and Large apply in
  print and export as the setting says. Nothing changes at the default 100%.
- [FIX] **The roll controls on ability cards are labelled and start closed** (SC-279). With
  **Enable rolling** on, the dice icon in a power roll's header used to open one row of
  unlabelled steppers, toggles and a bare reset icon. It still rolls on the first click, and
  now opens a **Roll** button plus a **Modifiers** section that is closed by default and says
  in words what the next roll will use ("Reason 0, skill +2, 1 edge"). Open it to find a
  caption over each stepper (the characteristic, **Edges**, **Banes**), a line spelling out
  the net effect, **Skill applies (+2)** and **Main action - natural 19-20 is a critical hit**
  as checkboxes, and **Reset modifiers**, which is greyed out when nothing differs. Whether
  Modifiers is open is remembered for the session only, never in your note. The roll
  controls are left out of print and PDF export (they used to print as an unlabelled box of
  numbers).
- [FIX] **Abilities in a statblock or featureblock no longer share roll settings** (SC-279).
  With rolling on, an edge or bane set on one ability of a statblock or featureblock was used
  for the next ability you rolled, and its Modifiers section opened already expanded. Each
  ability now keeps its own.
- [FIX] **Power-roll tier rows are compact again: about 50px for a one-line outcome, the
  same as the site** (SC-378). Every tier row (ability/feature cards, statblock abilities,
  featureblock, a kit's signature ability, negotiation arguments) had grown to
  about 82px, because SC-202's paragraph-spacing reset was also adding a full line of
  space above and below each outcome's text. This was a regression in the 7.0.0 cycle,
  never in a release. Print/export was never affected.

- [FEATURE] **The negotiation tracker is redesigned in the Steel style** (SC-379). Patience
  runs across and Interest runs down, both as numbered seals with the current value in solid
  teal; the tracker now says when the negotiation is over (final offer, deal, or hostile) and
  stops offering Complete Argument; tier results update the moment you pick a motivation or
  modifier; Motivations are marked spent from their card; argument results can no longer push
  Interest or Patience outside 0–5.

- [STEEL] **Card-head names read at the site's own size, per family** (SC-232). Every card name — a kit head, a standalone ability card, a
  statblock band, a featureblock band — used to
  share one 20px rule regardless of family, well under the site's own
  per-family scale (the site gives a statblock name nearly twice the
  plugin's size). Names now match the live site's computed pixels exactly
  for each family: generic 27px, ability card 33.3px, statblock 41.4px,
  featureblock 37.8px. At a narrow pane width (a card head
  480px wide or less) names step back down to today's shared 20px, so a
  narrow pane never reads worse than before.

- [STEEL] **Card heads now show their provenance, kind-noun, level and usage,
  matching the site** (SC-232). A trait or ability card's head was missing its
  lower-left provenance line — e.g. the "Determination" trait never showed "Human"
  — even though the synced entity already carried the field; the head simply
  never read it. Traits and class features now show ancestry/class/kit (+
  subclass); abilities show class (+ subclass), falling back to a kit's own name
  for a kit's own inline signature ability (a synced kit's nested signature
  ability doesn't carry its kit's name yet — filed as a follow-up). A plain class
  feature's left-eyebrow now correctly reads "Feature" instead of "Trait". A
  malice featureblock's left-eyebrow now reads "Malice" when the synced entity
  carries that kind, instead of falling silent. A statblock's left-eyebrow now
  reads its real kind ("Monster", "Companion", "Retainer", "Summon") instead of
  always showing its keywords, which moved to their own provenance line under the
  name. A standalone ability or kit signature ability's cost, level and usage now
  read where the site puts them — cost (or "Signature" for a kit's own signature
  ability) beside the name, level as its own chip, usage as its own chip —
  instead of a single mixed cost/type chip pair; a statblock or featureblock
  ability keeps its action type in the keyword band (the site's own placement),
  and its cost now reads beside the name. The book's own "Signature Ability"
  wording is shortened to "Signature" to match.

- [STEEL] **Every display family now renders a full Steel card, not a prose wall** (SC-120). Kit was the only family with a Steel composition; the other ten (class,
  career, ancestry, culture, title, perk, complication, treasure, condition, rule) fell
  back to a plain bold title, pill badges, and a loose label/value list. Each family now
  renders its site counterpart's composition: crest + small-caps family label in the
  head, stat-tile strips (class Basics/Potency, career's four-slot benefits row,
  treasure's two-slot Project row), and structured bands (Benefit/Drawback,
  Prerequisite/Effect, Skill Options, per-tier treasure level effects). Body lines a band
  replaces are stripped by band-gated, segment-aware stripping that never deletes content
  it cannot replace — which also fixes the treasure card's double-rendered Project
  values.

- [FIX] **Buttons finally look the way the plugin designed them** (SC-203). In a real
  vault, Obsidian's own `button` styling was overriding ours on **every** button — its rule is
  more specific than the plugin's, which nothing had noticed because the screenshot harness
  renders the plugin with none of Obsidian's CSS present. The visible cost: accent buttons like
  **Roll** lost their accent fill and rendered as dark plates with a thin outline, "ghost"
  buttons rendered as filled grey plates instead of transparent ones, every button's text
  colour came from Obsidian rather than the Steel palette, and a forced height *crushed* the
  taller controls — the initiative roster cell rendered at 30px instead of 108. All of it is fixed.

- [FIX] **Card borders no longer fade at their corners** (SC-204). A shared corner-radius
  token is expressed in `em`, so it silently resolved to a different size for each element that
  used it — anything sitting flush inside a rounded parent could round *differently* from the
  parent and either paint over its border or expose the surface beneath. The visible case: the
  initiative turn button chewed its own hairline at all four corners. Fixed in both colour schemes.

- [STEEL] **External links now carry an arrow icon** (SC-317). Any plugin link
  that leaves the vault — an SCC link falling back to steelcompendium.io, the "not
  installed locally" reference card's link, a plain external link in card prose —
  now shows Obsidian's own external-link arrow, drawn by the plugin itself so it
  follows the link's teal-cyan color (and hover color) in both light and dark. Screen
  only; print is unaffected.

- [FIX] **Option chips now show a visible keyboard focus ring** (SC-338). The
  Result chips on the "Log an action…" form and the icon/duration/effect choices in the
  Conditions dialog were the one control family that never joined the plugin's shared
  focus ring: a pressed chip showed no focus indicator at all, and an unpressed one only
  got Obsidian's own faint grey ring. Both now draw the same outlined ring every other DSE
  control uses, with the pressed chip's own bevel look untouched. Unpressed chips also
  drop Obsidian's own drop-shadow plate at rest and on hover, matching every other DSE
  button — they never asked for that plate in the first place, and this makes them
  consistent with the rest of the plugin.

- [FEATURE] **Conditions window: a standard or custom condition can keep an icon you choose, with search and a reset to the default** (SC-277).
  Color swatches now show their colors in Obsidian.

- [FIX] **`taunted` sorts with the other eight conditions in the Add condition list** (SC-197).
  The plugin had filed it with the pseudo-conditions (marked, hidden, winded and so on).

- [FEATURE] **You can now name an initiative tracker** (SC-377). Set `name:` in the block or
  click the title at the top of the tracker to type one (Enter saves, and so does clicking
  anywhere else: elsewhere in the tracker, on another Draw Steel card, on the same tracker in
  another pane, or on the note itself; Escape cancels). It shows above the Heroes and as the name in the collapsed one-line
  form; an untitled tracker shows a small "Untitled encounter" prompt on screen only, and a
  read-only view shows the title as plain text. A name YAML reads as a number or a true/false
  (`name: 1984`) is kept as text rather than breaking the tracker.
- [FIX] **Typing into a field inside a Draw Steel card now works with the mouse** (SC-377). A
  click inside any card was swallowed so Obsidian would not open the block for editing, and
  that also stopped the browser from focusing the field, so the initiative tracker's quick-add
  Amount and Label and the counter's number box could only be reached
  with Tab. A click on a field now focuses it (the block still does not open for editing), and
  a click on anything else - the rest of the card, another Draw Steel card, or the same block in
  another pane - now leaves the field the way a click outside the card does, so a half-typed
  counter value or tracker title is saved.
- [STEEL] **Initiative tracker layout pass** (SC-377). *Reset turns (this round)* and *Reset
  encounter state* moved from buttons inside the card to icon items in the tracker's menu
  panel (hover the tracker). The round label and *Advance round* now sit on the "Heroes"
  heading line. The Malice pool is a standard always-visible stepper (− and + beside a
  "Malice" caption over the number) instead of hover-only arrows. The Malice quick-add
  submits on Enter, says which field is wrong instead of silently doing nothing ("Amount
  required", "Whole numbers only", "Not zero", "Label required"), and its fields are recessed
  with one shared height. Heroes and enemy groups now share one turn mark in both light and
  dark: an empty ring, a struck steel seal once they have acted (the same brightness on both
  sides), and a ghosted seal on hover; the green check on enemy groups is gone. In print, the
  round label now sits on the "Heroes" line, the "Malice: N" line moves from the right to the
  left of the quick-add row (the quick-add inputs re-centre across two rows), and a named
  tracker prints its title; nothing else about printing changes.

- [FIX] **Steel section titles ("Effect"/"Trigger"/"Special"/…) are now 15px with 1.8px
  letter spacing, so their letters match the site's height** (SC-235), because the site
  fakes its small caps. The boxed panel header on ability/feature cards, a statblock's
  nested features, featureblock and a kit's signature ability was 16px with 1.12px
  letter-spacing. The title's line-height and the Text size preference still scale it the
  same way as before.
- [FIX] **Headings (`#` through `######`) inside a card's markdown body — and the initiative
  tracker's group headers — are back to Obsidian's own
  heading sizes, instead of the plain browser default** (SC-318). SC-202 had re-grounded a
  card's own `h1`-`h6` tags to the raw, unstyled browser default so a real vault note and
  the preview harness would agree — but that also meant a `######` heading rendered SMALLER
  than body text (10.7px), and a `###` heading lost most of its top spacing (40px to
  19px) after a paragraph. Screen now restates Obsidian's own scale instead of the
  browser's, matching what print/export and a real Obsidian note already showed the whole
  time — both of those changes are reversed. Print/export is unaffected either way — it already
  looked like this.
- [FIX] **The example inserted for a new `ds-feature` block no longer claims to be a villain
  action while rendering as a main action** (SC-236). The Draw Steel Elements authoring example
  for a new feature block carried a stray `ability_type: Villain Action 1` line alongside
  `usage: Main action`; a real usage line always wins, so the card correctly rendered as a main
  action, but its header still showed a "VILLAIN ACTION 1" chip that contradicted it. That line
  is now removed — the example matches the shape of a real Malice-cost main action.
- [FIX] **Rule cards referenced from the compendium now show their rule group above the
  name, instead of always "Rule"** (SC-272). A `ds-rule` reference resolved by compendium
  code (or a `ds-scc` reference that resolves to one) used to print the literal "Rule" as
  its eyebrow for every single rule, because the group — Combat, Dice, Monster, and so on —
  only ever lived in the entry's own compendium code, not in anything the card previously
  read. The eyebrow now shows that real group instead. A rule referenced inline, with no
  resolvable compendium code, still reads "Rule", as before.
- [FIX] **The Text size preference now scales dialog content too, not just Draw Steel
  elements in your notes** (SC-230). Conditions, stamina, montage and other Draw Steel
  dialogs used to ignore the Text size slider entirely — only the Card size slider reached
  them — so a reader who bumped Text size up for note content still got the dialog's
  default size. Dialog body text, buttons, and the dialog's own title now scale with Text
  size exactly like a Draw Steel element in a note does; the default 100% looks identical
  to before.
- [FIX] **The skills element's own "Skill List" disclosure header is gone** (SC-255). It was
  a second, independent whole-element collapse stacked underneath the standard element menu's
  collapse control — the `ds-stamina` double affordance SC-169 round 2 already removed,
  applied here too. Existing blocks are unaffected: `collapse_default: true` still starts
  the element collapsed and `collapsible: false` still removes the collapse control (both
  keys were already read by the menu before this change, so neither behavior moves) — but a
  block that starts collapsed now opens with one click on the element menu instead of two,
  since the redundant second header no longer hides the list behind its own closed state.
  Per-group collapse (Crafting, Exploration, ...) is untouched.
- [FIX] **An ability card's Keywords now draw as one chip per keyword, matching the
  website, instead of one chip holding the whole comma-separated list** (SC-231). Affects
  every ability-card surface — standalone `ds-feature` cards, and the ability cards embedded
  in statblocks and featureblocks — at the default "Chips" keyword display setting. The
  "Inline text"/"Grid"/"Ledger" keyword display settings look the same as before. Printed
  output moves by a sub-pixel amount at the Keywords line (glyph shaping shifts slightly
  wherever the text is now split into one chip per keyword) — everything you can read is
  unchanged; nothing shifts by a visible amount.
- [FIX] **Card headers (ability, statblock, featureblock, montage, and every other card with
  a right-rail chip) now have a narrow form** (SC-284). At a narrow width (~300px) the
  header's NAME used to wrap a word (often a letter) per line while the right-rail chips kept
  their own width and squeezed it — not the other way around. The right rail now stacks below
  the name at narrow widths instead — matching the site — with nothing hidden.
- [FIX] **The compendium download's zip library is now `fflate`, not JSZip** (SC-328). JSZip's
  legacy-browser polyfills contained dynamic `<script>` element creation, which Obsidian's
  community-plugin review rejects; 7.0.0 also carries forward 6.0.2's three added
  Crafting/Lore skills (Carpentry, Cooking, Strategy). No user-facing behavior change beyond
  those skills.
- [FIX] **The Settings Sync and Check-for-updates buttons now show when a compendium
  operation is running, instead of staying clickable through the whole run** (SC-243).
  Previously a double-click, the command palette, or the migration modal's "sync anyway"/
  "sync after migrating" choices could start a second sync underneath one already in
  progress. Both buttons now disable the moment either one is clicked — Sync reads
  "Syncing…", Check for updates reads "Checking…" — and re-enable live if the settings
  window is left open through the run. A second request from any entry point while one is
  already in flight is refused with a notice instead of starting.
- [INTERNAL] A block's save now finds the block by its content when its position in the note has
  moved, instead of trusting a possibly stale line range, so a save can no longer land in the wrong
  place or cut a block short (SC-343). A click followed at once by switching notes now still saves
  (SC-336). If a save cannot be placed because the block changed on disk first (sync or a hand edit
  inside the save delay), it is dropped and a notice says so: "Draw Steel Elements: a change to a
  block in <note> was not saved — the block changed on disk first." Reading-mode blocks now keep
  their live view across their own saves (SC-340): open dialogs, focus and typed text survive a
  write. A hidden kill switch restores the pre-SC-340 behavior if needed: setting
  `"viewAdoption": false` in the plugin's `data.json` and reloading Obsidian turns view
  adoption off again (not exposed in the Settings UI).
- [FIX] **Initiative tracker: an unsynced compendium creature no longer asks about
  duplicate files, and the console no longer logs a warning for every creature without a
  portrait** (SC-240). A statblock reference to a compendium code
  (`scc.v1:…`) that fails to resolve used to wrap the real reason ("…is not
  available in this vault. Sync the compendium…") in a stock "Are there multiple instances
  of the '<ref>' file in your vault?" hint left over from plain-filename references — nonsense
  for an SCC code, since there is no vault file to have duplicates of. That hint is gone for
  SCC-shaped references; ordinary filename references are unaffected. Separately, a tracker
  used to log a `console.warn` for each compendium creature with no portrait, purely
  because compendium statblocks carry no `image` field — an already-handled state
  (the themed fallback glyph still renders). The warning now fires only when a portrait image
  WAS specified and still couldn't be resolved.
- [FIX] **Typing a negative number into the minion pool's Apply Damage box no longer heals
  the squad** (SC-241). Applying damage from a minion's stamina-pool modal used to read
  whatever you typed as a plain multiplier, so a negative damage amount (or a negative
  number of minions hit) flipped the math and healed the pool instead of damaging it. Apply
  Damage now treats a negative value in either box as zero, so it does nothing instead of
  healing.
- [FIX] **Minion squads in the initiative tracker share one rule-shaped action checklist**
  (SC-278). Minions act together and can take only a move action and a main action, a move
  action and a maneuver, or two move actions — so a squad's minions no longer each carry an
  independent four-toggle checklist. Open any minion of the squad and you get the squad's
  single [Move] [Main | Maneuver | Second move] [Triggered] checklist, with the middle three
  mutually exclusive. Captains and attached creatures keep the ordinary checklist, and a
  group holding several squads gets one per squad.
- [FIX] **The light color scheme has its own, darker status colors, and three color-only
  signals now show a hover tooltip** (SC-196). Every color-coded state — Stamina healthy
  (green), winded (amber), dying (red), and temporary Stamina (purple); the critical-hit power-roll badge (gold); malice and victory points (gold); warnings
  (orange); and the initiative tracker's selection ring (red), plus the turn-done and danger accents that share those colors — used to reuse the dark
  scheme's exact colors in light mode, where several were too pale to read reliably
  against a white background. Light mode now has its own darker version of all eleven,
  checked against the WCAG AA contrast minimum; the dark scheme is unchanged. Three of
  those surfaces had no other way to tell the state apart by eye: hovering the `+N`
  temporary-Stamina badge, a selected creature in the initiative tracker, or a rolled
  power-roll result row now shows a tooltip naming what's highlighted, in words.
- [INTERNAL] The developer-run parity check (`npm run parity`) now fully compares
  `background-color`, not just gradient/bevel/hairline flat-vs-forged (SC-126). A first rule
  buckets each side's wash into black/white/unclassified and fails on opposite buckets — the
  exact shape of a historical defect (SC-117) that used to slip through clean because neither
  side's `background-image` was flat. A second rule compares the actual value (alpha +
  premultiplied colour, ground-independent, so no site re-capture was needed), closing the
  one hole the first rule couldn't: a wash that vanishes entirely reads as clean today and
  will now fail. Both are material checks — never declarable, same as the flat-vs-forged
  check they extend — and neither moved a single pixel or a frozen shot on landing: every
  mapped surface's `background-color` was already byte-identical between the plugin and the
  site.
- [FEATURE] **The Montage Test tracker is now a working board, not just a scoreboard**
  (SC-191). A full visual overhaul on top of a purely additive schema: two new optional
  keys, `description` (a Director's brief rendered above the board) and `entries[]` (the
  board's per-cell records — `hero`, `round`, `result`, and optional `skill`/`note`); an
  existing block parses, renders and keeps its tallies unchanged, no migration needed. The
  board is a CSS grid — one row per hero, one column per round, a running tally beside
  each row — read from `entries[]`; `successes`/`failures` stay the stored, authoritative
  totals (never recomputed from the board, so a hand-kept total is never silently
  overwritten). A **Log an action…** button, a per-row shortcut, and a click on any cell
  all open the same small form — success/failure/assist, an optional skill and note — for
  the hero and round named in its title; the form itself never switches hero or round
  (SC-334). An already-logged cell opens the same form pre-filled for correcting a mistake
  or removing it outright, and the skill-reuse
  rule (a hero can't use the same skill twice in one montage) warns live in the form,
  never blocking. An empty cell in the round currently in play also carries three small
  buttons — check, X, and plus — that log a success, failure, or assist in one click with
  no skill and no note (SC-299); an empty cell from an earlier round can be clicked too, to
  add a test that was never logged at the time, without disturbing whose turn it is in the
  round now in play (SC-299). The bar under the board carries **End round N** (the only way to advance
  the round), **Back to round N** (steps back to the previous round without removing
  anything logged — also offered when the montage ran out of rounds, never once a limit
  is reached; SC-334), **Undo** (removes whatever was logged most recently, including the
  winning action that just finished the montage) and — once the montage is finished —
  **Reopen** (only when it simply ran out of rounds; a limit is final) alongside a danger
  **Clear all**. The outcome band's two limit tracks fill slot by slot — successes as
  metal chips, failures as red chips with the same light top-to-bottom gradient (SC-334). Two collapsible reference panels — a **Test tiers**
  cheat-sheet above the board (the shipped Power Roll badges, flipped to tiers-as-rows) and
  a **Running a montage test** guide at the foot — stay closed by default and print
  expanded. The hand-rolled ⋯ menu is gone: the card's standard element menu now carries
  **Add a round**, **Add a hero**, **Set limits…** and **Reset progress**. Notes typed on
  any logged test list under the outcome band, tagged with the hero and round. See
  [Montage Test Tracker](docs/gm-trackers.md).
- [FEATURE] **The squad captain's Stamina bonus now applies to the minion pool**
  (SC-195). "While a minion squad has a captain, each minion in the squad gains the
  benefits noted at the 'With Captain' entry on their stat block" — when that benefit is
  a Stamina bonus, the tracker now folds it into the shared pool automatically: the pool
  is `(per-minion Stamina + N) × squad size` while a live captain is bound, and drops
  back to the plain value the moment the captain is relieved, drops to 0, or a down
  captain heals back up. N is read from the referenced stat block's "With Captain" entry
  (parsed from the exact `+N bonus to Stamina` shape) or an explicit `with_captain_stamina`
  override on the minion. The captain's badge word carries the bonus ("Captain +4 Sta")
  — the pool numbers themselves change silently. Also fixes a pre-existing divergence
  where the pool-edit modal computed its max from the ALIVE minion count while the row
  and print readout always used the squad's original size; both now agree (the max never
  shrinks as minions die). See [`docs/initiative-tracker.md`](docs/initiative-tracker.md)
  → "Minions and Captains" for the full YAML.
- [FIX] **The note no longer jumps to the top when you click a tracker control**
  (SC-198). Ticking an action, spending malice or nudging stamina writes the note, and
  Obsidian rebuilds the whole reading view whenever a note changes — which briefly
  collapsed the page's height and made the browser clamp your scroll position back to
  the top. On a session note that is mostly one long initiative tracker that happened on
  every single click. The plugin now holds the page at its current height across that
  rebuild, so the scroll position is never lost. Measured on a 4800px note: scroll
  position 2596px → 0 before, 2596px → 2596px (never moved) after. The brief flash while
  Obsidian re-renders is unchanged — that is Obsidian's own rebuild, not something the
  plugin drives.
- [FIX] **The card's border no longer fades away at its top corners** (SC-189). On a
  statblock or featureblock, the header band's own corners were rounded a little tighter
  than the card's, so the band quietly painted over the card's 1px hairline for the whole
  curve of each top corner — the top edge and the right edge read fine and the corner
  between them dissolved. The band now takes the card's own corner radius, and the hairline
  runs unbroken all the way round. A new check in the visual battery measures the corner on
  every card family in both schemes, so it cannot come back.
- [FIX] **The element menu panel sits right, and the card sits in front of it** (SC-189).
  Three things: the panel wore Obsidian's own button shadow (a five-layer plate shadow that
  darkened its interior and spilled onto the card's top border row) and Obsidian's fixed
  30px button height (which overrode the panel's own, declared size in every real vault);
  both are now the plugin's again. And the card's top edge casts a small shadow up onto the
  panel, so the panel reads as a tab tucked *behind* the card instead of a second plate
  parked against it. The panel's icons also got room to breathe.
- [FIX] **Buttons and other controls are no longer oversized** (SC-185). A bare button
  ("Reset Encounter State" and its neighbours) rendered about 23% larger than a native
  Obsidian button beside it. Control text now defaults to 0.85em instead of 1em — 13.6px
  at a 16px note, within 0.6px of Obsidian's own control text size — so every
  un-contextualised button, stepper, tab, collapse header and input shrinks to match.
  Tune it further with the **Control text size** slider under Settings → Typography.
- [FIX] **The settings preview is no longer a porthole with its own scrollbar**
  (SC-187). Every settings page that shows a live sample used to dock it to the bottom
  of the window in a fixed 350px box — which meant a second scrollbar nested inside
  Obsidian's own (on the Statblock display page, 350px of window onto a 3,646px
  statblock), a sample cropped to its header so you never actually saw a feature card,
  and an opaque panel floating across the settings it was previewing (on Typography it
  covered the "Card size" row and all three text-size sliders outright). The sample is
  now a **labelled panel at the end of the page**, in normal flow, sized to whatever it
  is showing: one scrollbar in the settings window, nothing covered, and the whole
  sample readable. The canned statblock was also cut from eight abilities to three
  chosen to keep every setting on the page demonstrable, so the sample reads as a
  sample. One consequence worth knowing: **Sticky mini-header** has no visible effect in
  the preview — it is a scrolling-reading-pane behaviour, and a settings window is not
  one.
- [FIX] **Features have their own settings page** (SC-193). **Keyword display** and
  **Distance + target** control the ability card itself — standalone, and everywhere it
  appears inside a statblock or featureblock — but they were filed under *Statblock
  display → Advanced*, where nobody looking for feature settings would find them. They
  now sit on a **Feature display** page beside *Statblock display* and *Featureblock
  display*, with a standalone ability card in its preview. Nothing changes about what
  they do or what they default to, and they are still written by the statblock
  **Preset** (as they are on the website), so changing either still re-derives that
  preset to "Custom".
- [BUGFIX] **"Flat list" feature style now matches the website** (SC-188). Turning on
  Flat list — for a statblock's own features or a featureblock's options — used to leave
  a colored square bar down the left edge of every feature; the website's flat list never
  draws one at all, only its "Cards" mode does. The bar is gone in both places, and the ◆
  divider between consecutive features (added between two features, never before the
  first or trailing after the last) is unchanged.
- **The skill list gets a new look, two selectable layouts, and an unowned-skills
  toggle** (SC-182). A `ds-skills` block now renders as a **ledger** by default — a
  responsive grid of group panels with owned/total tallies (`3/11`) and ◆ marks, about
  a third the height of the old wall — and can choose its layout with a `style:` key:
  `ledger`, `chips` (each group as an inline run of skill chips: owned = raised steel,
  unowned = faint ghosts — the whole catalog in about one screen) or `list` (the
  classic checklist, exactly as before). The block's menu panel also gains an eye
  toggle to show/hide unowned skills at the table: `only_show_selected:` sets the
  starting state, the toggle's choice wins for the session, per block, and nothing is
  written back to the note. Print and PDF export always use the classic list form,
  whatever `style:` says.
- [FEATURE] **A single Conditions manager, with custom conditions and duration**
  (SC-186). The old "Add Conditions" picker + its "Customize Condition" child modal are
  replaced by one compact **Conditions** modal that shows exactly what's on the actor —
  not a 24-row catalog. Each active condition is a row with its icon, name, any duration/
  effect badges, a customize cog, and a delete button; changes apply immediately, so
  there's no "Add Conditions" button to remember to press. "+ Add condition" turns into a
  type-ahead box that filters the known conditions as you type and always offers
  **Add custom: "‹what you typed›"** — so a statblock's bespoke condition (a curse, a
  boss mechanic) is now something you can track at all, with its own fallback icon.
  Duration (End of Turn / Save Ends / End of Encounter) is now its own field instead of
  being crammed into the same slot as the visual effect, which also fixes a bug where
  opening Customize on a duration you'd written by hand and saving would silently erase
  it. The initiative tracker opens this modal.
- **The initiative tracker adopts the stamina bar's design** (SC-183). Every hero row
  and every opened enemy row in the tracker now carries the real stamina instrument the
  `ds-stamina` element ships — a big current-value readout, the temp-stamina plate, and
  the forged gauge running the full width of the row (heroes keep the dying reserve;
  creatures pour from zero; a minion squad's row shows the shared pool with per-minion
  death graduations). The collapsed creature cells in the grid get a mini gauge under
  their numbers, so a glance down the roster reads like a glance across health bars.
  **Winded** and **Dying** are now called out as a labelled chip on the actor's
  conditions line, with the whole row's frame taking the state's colour behind it —
  amber when winded, a red frame and ground when dying. A monster at 0 Stamina reads
  **Dead** rather than "Dying", which is the actual rule: only heroes have a dying
  state. Clicking a bar opens the same stamina editor the numbers always opened; every
  existing control (turn tracking, conditions, action checklist, Malice bar, minion
  pools, double-click editing) still does exactly what it did, and print layouts are
  unchanged — paper keeps the compact numeric tracker.
- **Minion squads are no longer shown as "winded"** (SC-183). A squad's shared Stamina
  pool used to take the amber winded frame once it dropped below half. It shouldn't:
  *"Because minion Stamina is tracked as a pool, minions can't be winded"* — and a
  squad isn't a creature with a winded value of its own. The pool now reads by length
  and by its per-minion death ticks alone. A squad's **captain** is unaffected, because
  a captain's Stamina is tracked separately from the pool — they go winded like any
  other creature.
- **The squad captain is called out on the roster — and you can change who it is**
  (SC-183, GitHub #67). A squad's captain now leads its grid of creatures, badged with a
  crown and the word "Captain", its portrait set into a forged steel frame with a struck
  corner notch, and marked the same way on the opened detail row. Drop the captain to 0
  and the badge turns to **"Captain down"** — the cue that the squad has lost its *With
  Captain* benefits and, per the rules, may take a new captain at the start of the next
  round. That swap is now one click: open any other non-minion creature in the group and
  press the **Make captain** badge beside its name. The old captain stays in the group as
  an ordinary attached creature.
- **An enemy group can hold more than one minion squad** (GitHub #67). A group used to be
  capped at two creatures and a single minion type, which made published encounters that
  field two squads side by side — the Delian Tomb's Encounter W1, two squads of *flows of
  the river* in one group — impossible to write down. A group may now hold as many minion
  squads as it needs, plus their captains and any attached creatures, and **each squad
  tracks its own Stamina pool**: damage one and the other is untouched. Existing encounter
  blocks are unaffected in every respect, down to the bytes written back to your note.
- **The portrait is the turn toggle** (SC-183). The little dot-checkbox beside each hero
  is gone from the tracker: click the hero's **portrait** to mark their turn taken, click
  again to undo. A taken turn strikes a small **steel seal** into the portrait's lower-right
  corner — a milled disc bearing the brand's ◆ diamond, the frame turning to engraved metal
  around it — so a glance down a full roster reads as a row of seals rather than something
  you have to squint at. A spent row also reads as spent material — its plate goes to a dark
  milled hatch and its portrait and name recede — so a glance down the list finds who is
  still to go without reading anything. Everything on that row stays fully lit and fully
  usable (the Director still has to adjust Stamina on rows that have already gone), and
  hovering or tabbing into a spent row brings it all the way back. If you turn portraits off,
  the checkbox returns — there's nothing to click otherwise. Printed trackers keep the tick
  box, which is what a turn marker means on paper.
- **The hero and monster rows are rebalanced** (SC-183). The portrait is markedly bigger,
  the four action pips sit on the card's own inset like everything else in the row, and
  the Stamina instrument is now one line — the gauge across the row with the big current
  value at its right end, instead of a number stranded on a line of its own above the bar.
  Rows are shorter and read as one object. At narrow widths the pips take their own line
  and the instrument stacks again, so nothing gets crushed.
- [FIX] **Inner features get real breathing room** (SC-168). A feature nested inside a
  standalone ability/feature card (an `effect.features` sub-feature) rendered flush
  against its parent card's left and right edges with no frame of its own. It now
  wears the same nested-card treatment statblock and featureblock sub-features have
  had since 7.0.0's structural pass — its own rounded plate and proper insets.
  Print is unchanged.
- **A standard menu panel on every card element, and a one-line collapsed form** (SC-169).
  Hover any element that draws a card — statblocks, ability cards, featureblocks, compendium
  references, the Stamina bar, every tracker — and a small panel appears at its
  top-right, in the shape of a window's title-bar controls: icon-only, short, and it grows
  leftward as items are added, so the collapse button never moves. It always carries
  collapse/expand. Collapsed, an element becomes one line: its type, its name,
  and an expand button ("STATBLOCK: Goblin Stinker", "STAMINA (31/48)",
  "SKILLS (12 selected)"). A block
  that references a compendium entry shows that entry's real name, not its code. Three
  block keys control it: `collapsed:` (start collapsed), `collapse_default:` (the same
  thing, the older spelling) and `collapsible: false` (no collapse control at all, and no
  panel if that leaves it empty); the **Collapsible by default** and **Start collapsed**
  settings are the fallback when a block says nothing. All three work on a compendium
  reference block too, which has no list of fields to put them in — write them as its first
  lines, above the code. Collapsing something is remembered for
  the session and never edits your note, and the panel never appears in print or in an
  exported PDF — a collapsed element prints in full. On mobile the panel is always visible
  instead of waiting for a hover. The one element that deliberately doesn't get one is the
  horizontal rule. See
  [the element menu](docs/common-element-fields.md) for the whole feature.
- **The stamina bar's "Stamina Bar" header is gone** (SC-169). It was a second collapse
  control with its own look, doing what the new panel now does for every element. Notes are
  unaffected: a `collapse_default: true` block still starts collapsed, just as the one-line
  summary instead of a closed header. One thing does change — `collapsible: false` on a
  stamina bar used to be silently ignored, and is honoured now.
- **Statblocks keep their name and stats in view while you scroll** (SC-160). Scroll a
  long statblock and its header no longer disappears out of the top of the pane: once it
  does, a compact bar pins itself there with the creature's name, role, the five primary
  stats and the five characteristics, plus a second line for Movement, With Captain,
  Immunity and Weakness. It is the website's mini-header, ported. Two new settings under
  **Statblock display** control it — **Sticky mini-header** and **↳ Sticky mini-header:
  include secondary stats**, both on by default, matching the website — and neither is
  part of a preset, so picking a look never changes your scrolling. It works wherever a
  statblock scrolls: a note in Reading view, a pop-out window, and a narrow pane, where
  it reflows to just the name and role because that is all a 300px-wide bar can usefully
  say. It is deliberately absent where scrolling isn't a thing: print, PDF export, and
  canvas cards — and inside a callout, whose body never scrolls.
- [BUGFIX] **Statblock and feature cards get their missing backgrounds and colour washes
  back** (SC-171). In the app — as opposed to the screenshots — several Steel surfaces were
  painting nothing at all: a statblock's header band lost its background *and* the coloured
  line under it, the same for a feature block's header, the little diamond between a
  statblock's stats and its features lost the ring that separates it from the card, the
  faint tier stripes behind power-roll outcome rows were absent, and an opt-in villain
  action band had no panel behind it. They now render the way they always did in the
  documentation images. Nothing about the design changed and no colour was altered; the
  styling was simply written in a form the app's older rendering engine silently threw away.
- [BUGFIX] **PDF export now prints the print layout, not the screen one** (SC-170).
  Exporting a note to PDF (or printing it) carried the full on-screen card treatment onto
  the page — the gradient plate, its 1px frame and rounded corners, the raised bevel, a
  drop shadow under every card, boxed characteristic cells and small-caps labels — instead
  of the plain, ink-economical layout that was supposed to go to paper. The screen styling
  was only ever reliably turned off on screen; real printing merely tried to, and lost.
  Printing and PDF export now get the plain print layout, and a handout costs what it
  should in ink. Light-mode vaults were hit hardest: PDF export always renders in
  the light scheme, which is exactly the case where the old print rules were most
  outranked. One smaller print bug went with it: buttons, tabs and other control text kept
  the theme's serif when printed instead of the plain sans of the print layout.
- [BUGFIX] **Compendium links (`scc.v1:`) no longer prompt-then-do-nothing outside
  Reading view** (SC-135). Clicking one previously worked only where the plugin already
  rewrites it into a real note link — Reading view, and inside rendered element cards.
  Everywhere else (Live Preview, Source mode, popout windows) Obsidian saw an
  unrecognized link scheme, asked to confirm opening it as an external app, and then
  silently did nothing on approval. Clicking now opens the synced note, or the entry's
  page on steelcompendium.io if you haven't synced it (the **Fall back to
  steelcompendium.io links** setting, on by default), or says plainly that the code isn't
  recognized. Ctrl/Cmd-click opens a new tab, Ctrl/Cmd+Alt-click a split,
  Ctrl/Cmd+Alt+Shift-click a new window, and middle-click a new tab — and it all works in
  popout windows too. One deliberate nuance, matching Obsidian's own links: in Live
  Preview a plain click follows the link, but while your cursor is on that line (so the
  raw `[text](scc.v1:...)` is showing) a plain click just moves the cursor and Ctrl/Cmd
  follows it; Source mode always needs Ctrl/Cmd. Backlinks, the graph view and "unlinked
  mentions" still don't know about these links, and there's still no option to sync the
  compendium using wikilinks or plain vault paths — both are documented under
  [Compendium links](docs/compendium-sync.md#compendium-links) and planned for a later
  release.
- [FIX] **The initiative tracker block is properly spaced** (SC-154).
  It had shipped without the same breathing room every other tracker (negotiation,
  montage) already gets: buttons, headings and rows sat flush against
  the note's own margin with no padding at all. On top of that, the initiative
  tracker's "Reset turns (this round)" / "Advance round" buttons wrapped their own
  text across two to four cramped lines regardless of how wide the note was, because
  the Malice panel that holds them was capped narrower than either button's label
  ever fit — while the same row had hundreds of pixels of empty space to its left.
  Both are fixed: the tracker root now carries the same padding its sibling trackers
  do, the round-control buttons keep their label on one line and wrap as whole
  buttons (never mid-word) if the width genuinely doesn't allow it, the turn
  indicator no longer sits glued to the row beside it and the Malice quick-add
  "Amount"/label boxes are wide enough for their own placeholder text. The round and Malice controls also moved out of
  the "Enemy groups" heading's right edge — where they left the whole left half of
  that band empty — into a single **command bar** between the heroes and the
  enemies: round counter and its two controls at the left, Malice pool and
  quick-add at the right, and the Malice log folded into a "Malice log · N
  entries" disclosure that opens a full-width drawer (and always prints open, so a
  handout shows the log). In a narrow pane the bar stacks into one column.
- [FIX] **Initiative tracker rows show a proper placeholder instead of a broken-image
  icon** (SC-162). A hero or creature with no `image:` set, or one whose image can't
  actually be loaded, used to leave the browser's own broken-image glyph in the
  portrait slot. It now shows a themed shield (heroes) or skull (enemies) glyph
  instead — two different shapes, not two colors, so it reads clearly regardless of
  color vision.
- **The character-sheet elements are forged cards now, like everything else**
  (SC-152). The trackers and the reference cards have had the Steel plate — the
  forged gradient ground, hairline edge, rounded corner and soft bevel — since the
  look shipped, but the pieces you actually build a character sheet from did not:
  Characteristics and Values row both rendered as bare text on the page, so a
  sheet made of them read as an undifferentiated run of lines with the odd styled
  block (a Counter) floating in it. Both now carry the same plate, so a sheet reads as a set of matching
  panels. The characteristics element goes one further: it renders the statblock's
  own characteristics rail — same code, same CSS, same signed values, following the
  same two Characteristics display settings — because they are exactly the same
  five numbers. `ds-skills` is
  deliberately left bare for now: it needs a real overhaul, not a frame (tracked
  separately). The plate is written as a
  screen treatment; a real Ctrl-P / Export-to-PDF currently carries it through
  anyway, along with the other Steel surfaces, and getting print back to a plain,
  ink-cheap rendering is tracked separately as SC-170.
- The Stamina bar was already styled and keeps the framing it had.
- **Statblocks now look like the website out of the box** (SC-123). Two display
  settings shipped on the plugin's own historical look rather than the site's, and
  they were the last two that differed. **Characteristics** now default to the
  website's stacked presentation — the number on top, the name beneath it — instead
  of a single "Might +2" line; and **Villain actions** now default to the website's
  collapsible "Villain Actions" band below the rest of the features, instead of being
  listed inline among them. Everything else already matched. Both settings still offer
  the old presentation — Characteristics → "One line", Villain actions → "Inline with
  other features" — and the "Steel card" preset now writes exactly these defaults, so a
  fresh install shows "Steel card" rather than "Custom". This changes how existing
  statblocks render, which is why it lands before 7.0.0 ships rather than after.
- [BUGFIX] **Snapshots no longer paste a duplicate you can't edit** (SC-165). **Insert
  Draw Steel: compendium block (snapshot)** copied the entry's `metadata:` block into
  your note alongside its content — for an ability that block repeated most of the entry
  a second time: its name, its effects, its flavor text, its action type. The card was
  always built from the real fields, so changing a value under `metadata:` did nothing
  and the dead copy quietly contradicted the live one. Snapshots now leave that block
  out, which for an ability roughly halves what gets pasted. Synced compendium files are
  unchanged; this is only about what lands in your note.
- [BUGFIX] **The compendium search modal is readable again** (SC-159). Every result
  ran its name, type and source together into one unbroken string — a goblin listed
  itself as "Goblin Stinkerstatblockmcdm.monsters.v1". The row now has a real layout:
  the entry's name on its own line in bold, its type and source as two small muted
  chips at the right, and the full compendium code underneath in a monospace face.
  This is the first modal the Getting started tutorial sends you to, so it was also
  the first thing a new user saw; the tutorial screenshot is regenerated.
- **The documentation has tutorials** (SC-142). Six new guides sit on top of the
  reference pages: **Getting started** (install → sync → your first element → your
  first fight, assuming no YAML or markdown knowledge), **Run an encounter**,
  **Track your hero**, **Customize a monster** (the homebrew loop — snapshot an
  entry, then make it yours), **Style your statblocks**, and **Advanced usage**
  (per-block appearance overrides, reference vs. snapshot semantics, canvas,
  print/PDF behaviour, rolling). Every visual step carries a screenshot
  generated from the real plugin by the pipeline below, including Obsidian's own
  command palette and compendium search.
- [INTERNAL] **Every screenshot in the README and the docs is now generated by one
  command** (SC-142). `npm run docs-shots` regenerates them from the real
  plugin, driven by a single manifest (`visual-harness/docs-manifest.mjs`): element
  cards through the existing browser harness, and the surfaces only the app has —
  the settings pages, the four modals, a real canvas — through
  the Obsidian camera. The camera runs on an **Xvfb virtual display** it starts and
  stops itself, so the run is fully headless: it never touches the developer's own
  display and does not care whether Obsidian is already open. Before this, every
  docs image was a hand-taken screenshot, and by 7.0.0 all but one of them predated
  the Steel rendering work and showed a plugin that no longer existed. The runner
  names anything it cannot regenerate, and any Media file the manifest doesn't
  declare, at the end of every run.
- **The docs now show up-to-date animated GIFs for every interactive element**
  (SC-411). The initiative tracker (on the README too), negotiation tracker, counter,
  Stamina bar, Montage Test tracker, ability-card rolling and the initiative tracker's
  Conditions manager each have a short GIF of the element in use, in the
  current Steel look. The two old hand-recorded GIFs (initiative, negotiation) were
  from before the re-skin; they are replaced. Every GIF is a scripted interaction
  replayed against the real plugin by `npm run docs-shots` — nothing in `docs/Media`
  is hand-recorded any more, so a GIF can no longer go stale on a landing — and
  `npm run docs-shots -- --only=<name>.gif --check-stable` proves one regenerates
  byte-identically.

- [FEATURE] **One block renders any compendium entry: `ds-scc`** (SC-149). Sync
  the compendium, then write a fenced `ds-scc` block whose body is an entry's SCC
  code (`mcdm.heroes.v1/kit/panther`) and the plugin renders that entry — a kit, a
  condition, a rule, a statblock, whatever the code points at. The body is a code
  and nothing else; anything else renders a short message saying so. Nothing is
  copied into your note, so the block always shows the currently synced version,
  and a code your vault doesn't have offers a link to steelcompendium.io instead.
  **Insert Draw Steel: compendium reference** (command palette) searches the
  compendium and writes the block for you. What the rendered card looks like is
  deliberately not a specified format — it changes as the plugin develops; the
  code you write is the stable part.
- [FEATURE] **Your links to compendium notes survive the 7.0.0 reorganisation**
  (SC-125). The new compendium source renames every file —
  `Rules/Careers/Disciple.md` becomes `career/disciple.md`, and so on for about
  two thousand of them — which would have left every `[[wikilink]]` you ever
  wrote into the compendium pointing at nothing. Instead, the first sync after
  you update offers to **move** your existing compendium files to their new
  paths, using Obsidian's own move operation, so **Obsidian rewrites the links
  in your notes itself**. The plugin never opens, parses or edits a note you
  wrote. You see the whole plan before anything happens — how many files move,
  which ones differ from the last legacy release, which ones have no new
  counterpart — and it is abortable mid-run, re-runnable from the command
  **Migrate compendium from the pre-7.0.0 layout**, and incapable of deleting
  anything: the only change it ever makes is a move, and it refuses to move onto
  a path that is already occupied. Files it has no mapping for (folder index
  pages, whole-book pages, your own notes) stay exactly where they are; every
  one of them is enumerated with a reason in
  [the migration map's review report](docs/compendium-migration-map.md). The
  prompt cannot fire on a fresh install — it needs an existing folder with at
  least twenty files at exact pre-7.0.0 compendium paths. Declining leaves the
  compendium alone and does **not** sync: syncing creates the new files and makes
  the move impossible afterwards, so that is its own explicitly labelled choice,
  and you are asked again next time. An interrupted run is safe to resume: each move
  is recorded before it is made, so even force-quitting Obsidian mid-run leaves
  nothing stranded and the next sync offers to finish rather than quietly carrying on
  without you. Afterwards
  the migration writes a report note into your vault naming every file it flagged,
  skipped or left alone. One consequence worth knowing: a compendium file you had
  edited in place is moved like any other and then updated by the next sync, so
  copy your own words out of the flagged files first — the dialog and the report
  note list them for exactly that reason — and, before anything moves, **every file
  that does not match the release it came from is copied into a
  `<your compendium> backup (pre-7.0.0)` folder beside your compendium**, so the
  version you wrote is always recoverable. That folder is yours: nothing reads it,
  rewrites it or deletes it, and a file that could not be copied is not moved at all.

- [BREAKING] **Obsidian 1.13.0 or newer is now required** (`minAppVersion`
  moves from 0.15.0). Obsidian 1.13 introduced the settings API this release
  rebuilds the settings tab on, and there is no way to use it and still run on
  older clients without maintaining two settings implementations forever. If you
  are on an older Obsidian, the plugin keeps working at your current version —
  `versions.json` pins pre-1.13 clients to 6.0.2, the last build that runs
  there, so Obsidian will not offer you 7.0.0 until you upgrade the app.
  Obsidian updates itself by default, so most installs already qualify (SC-131).
- [FEATURE] **The Stamina cluster is redesigned from scratch for the Steel theme**
  (SC-132) — the bar, temporary Stamina, Recoveries, the Winded/Dying states and
  Catch Breath, everywhere they render. It was the last element family with no
  Steel treatment at all, so it still showed the old flat green/yellow/red fill
  and a blue temp strip. It is now one instrument: a crest whose silhouette
  carries the state (shield → alert shield → skull) and whose glyph breathes when
  you are Winded and falters when you are Dying, the current Stamina in large
  numerals with a temporary-Stamina chip beside it, and a forged gauge underneath.
  The gauge reads honestly where the old bar did not: **zero is a marked bulkhead**,
  Stamina pours rightward from it, and the negative range the rules give a hero
  fills leftward only once you are in it — so green and red never occupy the same
  stretch of bar. **Temporary Stamina is a real segment** bolted on past the pour,
  sharing its origin and scale, with your true maximum keeping its own mark. Every
  state is said at least three ways — frame colour, crest silhouette, the word, and
  the colour of the numeral — so none of it depends on telling two colours apart.
  In a narrow pane the whole cluster collapses to a two-line rail.
- [FEATURE] **Recoveries are editable by clicking a marker** (SC-132). Clicking
  the last available marker spends exactly one, clicking the first spent one
  restores exactly one, and any distance is a single click — Draw Steel takes
  Recoveries away in multiples ("the target loses 1d3 Recoveries"), so a
  one-at-a-time toggle was the wrong control. The row is a keyboard control too
  (arrow keys, Home/End). **Every change offers an Undo** in the notice that
  follows, so a misclick costs one click to put back rather than being punished up
  front with a confirmation dialog. If you would rather not edit by clicking,
  Settings → Element defaults → Advanced → "Edit Recoveries with a popover" turns
  each marker click — and each arrow key — into a small − / + popover instead, so no
  single stray input can change the count.
- [FIX] **The kit card's band headers ("Equipment", "Kit Bonuses", "Signature
  Ability") are no longer tiny** (SC-143). The Steel rule ported the site's
  `.8rem` band-head size as a bare `0.8em`, skipping the 20px-site-root vs.
  16px-plugin-root conversion every other font-size port in the theme applies —
  so the heads rendered at 12.8px, visibly smaller than the tile values beside
  them and the "Martial Kit" kicker above them. Now 1em (16px), matching the
  nested ability card's own section heads.
- [FIX] **The compendium sync status updates as soon as a sync finishes**
  (SC-140). Syncing from the settings window left the line above the Sync
  button still reading "No compendium synced yet." — the release tag, file
  count and date only appeared if you closed the settings window and opened it
  again. The line now follows the sync live, whether you started it from the
  settings button, the command palette or the first-run prompt.
- [INTERNAL] Both reported failures of the compendium insert commands are pinned by
  regression tests over the real corpus bytes (SC-147, SC-148). Neither needed a
  code change: "Insert compendium reference" writing a `ds-rule` fence that then
  refused to render, and "Insert compendium block (snapshot)" dumping a whole
  `ds-feature` block nested inside a `ds-rule` one, were both consequences of no
  adapter claiming the `ability` type, which SC-141 fixed — and SC-149 independently
  removed the `ds-rule` fallback the fence came from. The tests drive both commands
  end to end for the exact entry from the reports.
- [FIX] **Abilities referenced by their compendium code now render** (SC-141).
  Referencing an ability by its code — say
  `scc.v1:mcdm.heroes.v1/feature.ability.shadow.level-1/coat-the-blade` — produced
  the error *"Coat the Blade" found but is not an ability entry*, even though the
  file was right there in your synced compendium. The plugin was looking for
  compendium files labelled `feature`, but every one of the roughly 700 ability
  and trait files is labelled `ability` or `trait`, so none of them could be read:
  no ability in the book could be referenced by code, in a
  `ds-feature` block. They all work now, including by name (`Coat the Blade`).
  Alongside it, a smaller repair to how a missing entry is reported: a code that
  genuinely cannot be found now says so plainly and names both possible causes
  (an un-synced compendium **or** a wrong code) instead of only blaming the sync. Looking an ability up
  **by name** now prefers the real ability over the stub the compendium also
  carries under the class-progression code — before, the name quietly found the
  stub, which is a one-line pointer with none of the ability on it. Where a name
  genuinely belongs to two different entries (*Hit and Run* is both a Fury
  ability and a beastheart companion feature), you are still asked to paste the
  full code, because picking one would be a guess.
- [FIX] **Dynamic Terrain entries render too, and so do every book's feature
  blocks** (SC-141). Two more sides of the same problem, found while fixing the
  one above. Dynamic Terrain — pillars, pressure plates, siege engines, the 35
  entries in *Monsters* — was labelled in a way no part of the plugin recognised,
  so referencing one by code claimed the file was unreadable and told you to
  re-sync a compendium that was perfectly healthy. Underneath that sat a second
  fault that had nothing to do with labels: **no feature block from any book
  could be read at all** — all 152 of them — because the plugin's own examples
  spell out a field for each entry that the real books leave implicit, so the
  reader crashed on the first entry of every real file and nothing ever caught
  it. Both are fixed; real feature blocks and Dynamic Terrain now render from a
  code like anything else.
- [FIX] **The Stamina editor's preview bar shows temporary Stamina** (SC-133).
  Damage consumes temporary Stamina first, so the most common edit in the modal
  moved a number the preview could not draw at all — pressing Damage looked like
  nothing had happened. The preview now uses the same gauge the bar does, and a
  pending change is ghosted onto it so you can see what Apply will do before you
  press it. The Minion Stamina Pool modal gets the same instrument.
- [FIX] **Statblock display settings brought back in line with the v2 site**
  (SC-146). An audit against the live site found the shipped settings had
  drifted:
  - **"Secondary stats" was restyling the wrong block.** Its `ledger` mode
    turned the primary Size/Speed/Stamina/Stability/Free Strike row into a
    ledger; the site's equivalent setting only ever touches the secondary
    Immunity/Weakness/Movement/With Captain block. The CSS now targets the
    right block, matching the site.
  - **The `ledger` mode didn't look like a ledger under Steel** — the theme
    boxed the cell unconditionally, so you got a boxed panel with a doubled
    bottom edge instead of a hairline row. Fixed with a Steel-scoped reset.
  - **Added the missing third mode, "Grid (centered)"** — a framed cell with
    the value over the label, centred — so Secondary stats offers the same
    three modes as the site.
  - **The Sourcebook preset now matches the site's**: it sets Feature style to
    Flat (was Cards).
  - **The Index card preset no longer turns on multi-column layout** — the
    site treats that as a separate toggle, off in every preset. Its Density:
    Compact stays, as a deliberate plugin-only enhancement with no site
    counterpart. It also now sets Secondary stats to Grid (centered),
    matching the site's own Index preset.
  - **"Flat" feature style now draws a ◆ separator between features**,
    matching the site — flat with no separator between entries read as an
    unstructured run of text. The separator is the site's full stylized rule:
    a diamond riding two centre-out fading lines with a seed dot to each side,
    the same ornament a bare `---` already draws, and centred in its own gap.
    Featureblocks in "Flat list" draw the identical separator.
  - **The header's diamond no longer touches the stat row beneath it.** The
    diamond sits on the header's bottom edge and its halo reached about 1px
    into the Stamina cell's border on screen, and about 5px on paper. The stat
    row now carries the site's own top inset and the header keeps its bottom
    margin when printing, which is where the site gets the same clearance.
  - **"Side-by-side (wide)" feature columns now pack like the site's**, using
    CSS `columns` instead of a row-aligned grid, so a short card no longer
    leaves a ragged empty gap under it.
- [FEATURE] **Seven more of the website's display settings work in the plugin**
  (SC-123). The website lets you re-lay-out a statblock in ways the plugin
  never offered; these are those controls, with the same options and the same
  names. Under **Statblock display → Advanced**: *Keyword display* (the keyword
  and action-type band as chips, as an inline text line, as framed cells or as
  a hairline ledger), *Distance + target* (the same three treatments for the
  distance/target rail), *Characteristics* (the familiar one-line "Might +2",
  or the number stacked over the word), *Boxed first letter* (a small framed
  M / A / R / I / P beside each characteristic, with or without the spelled-out
  word), and *Villain actions* (listed among the other features, as now, or
  collected into one collapsible **Villain Actions** band below them — the band
  is always open in print and export). A new **Featureblock display** page adds
  *Feature style* (cards or a flat list, matching the statblock's own right
  down to the ◆ separator between entries) and *Stat line* (the loose
  Stamina/Size/EV header as today's two-per-row pairing or as full-width rows
  with the value right-aligned) — and the settings preview on that page shows a
  featureblock, not a statblock, so you can see what you are changing.
  **Nothing changes unless you change it:** every new setting ships on the
  value that reproduces exactly what the plugin renders today. Whichever you
  pick carries into print and export, and renders under both the Steel theme
  and the ambient one. The three that change a card's structure rather than
  just its styling — Characteristics, Boxed first letter and Villain actions —
  are global settings only: a block that names one in its own `prefs:` map gets
  a console warning and renders normally, instead of pairing one block's
  structure with another's layout. The three statblock presets now write all
  nine settings rather than four, so Sourcebook and Index card carry the
  website's full look for their name; Steel card stays the plugin's default
  state, so a fresh install still reads "Steel card" rather than "Custom".
- [FEATURE] The settings tab is rebuilt as native Obsidian settings, and is
  **searchable from Obsidian's own settings search** (SC-131). It was one
  6850px scroll page — nine stacked sections and a full statblock preview — and
  the queued display-parity settings would have pushed it past 8000. It is now
  a short index of navigable pages (Appearance, Typography, Statblock
  display, Featureblock display, Element defaults, Rolling, Compendium, Links,
  Initiative tracker), each holding only its own settings. Because the settings are now
  declared rather than hand-drawn, Obsidian indexes every one of them: typing
  "font" or "density" into the search box at the top of the settings window
  finds Draw Steel Elements rows alongside Obsidian's own, from any tab, and
  jumps straight to them. Three things come along with it: the live statblock
  preview now **stays docked at the bottom of the page while you scroll**, so
  you can see a setting take effect without scrolling back and forth; the
  compendium destination folder and the initiative tracker's default image path
  gained real folder/file pickers instead of free-text boxes; and Typography's
  secondary font slots moved from a collapsed "Advanced" disclosure onto an
  Advanced sub-page, where search can still reach them individually. Every
  setting, its default, and its live-apply behaviour is unchanged.
- [BUGFIX] The stamina edit modal's math no longer runs backwards or overspends
  (SC-133). Three fixes: a negative number typed into the Apply box inverted the
  operation ("Damage -3" *granted* 3 temp stamina and saved it) — amounts are
  now magnitudes; Spend Recovery near full stamina burned Recoveries for a
  capped gain while the preview promised the full amount — the preview now
  shows the real gain, a press that would heal nothing is a visibly disabled
  button with the reason, and a Recovery is never consumed for zero gain; and
  granting temp stamina now follows the book's take-higher rule instead of
  stacking, correctly tracking temp already spent absorbing damage in the same
  session. (How temp stamina is *drawn* — in the bar and the modal preview —
  is the SC-132 redesign's job and unchanged here.)
- [BUGFIX] Crest glyphs sit on the shield's optical center (SC-130). The icons
  in every crest — statblock heads, kit heads, ability cards, the villain skull —
  sat at the shield's geometric center, visibly sunk toward the point; they now
  carry a measured optical nudge (matching the same fix on steelcompendium.io)
  that also holds at every text-size setting.
- [BREAKING] Compendium source moved from the retired `data-md-dse` repo to
  `data-unified` releases (unified Browse layout, `md-dse` format). Run
  "Sync compendium" after updating — your old release-tag setting is reset
  because old tags belong to the retired repo.
- [BREAKING] Statblock YAML follows SDK 3.x: `roles:` is now `role:` +
  `organization:`, and `ancestry:` is now `keywords:`. Legacy keys in your own
  `ds-sb`/`ds-statblock` blocks keep working for the 7.x cycle — classified the
  same way the SDK's own reader does (last entry matching a known organization
  name wins that axis, everything else becomes the role) — with a console
  deprecation warning; support is removed in 8.0.0.
- Compendium sync is now non-destructive and manifest-driven: only files the
  plugin installed are updated or removed (a removal only ever takes an
  unmodified compendium file and follows Obsidian's "Deleted files" option), any incoming path that isn't safely inside the destination
  folder is rejected outright, and your own notes inside the compendium folder
  are never touched. The first sync into a folder that already holds files
  asks first: a folder that looks like a compendium may be moved to the
  vault's `.trash` folder (never deleted for good), and any other folder gets
  the compendium added beside its files, which are never changed.
- New: `scc.v1:` links resolve everywhere — in compendium notes, inside element
  text, and as references (e.g. initiative tracker
  `statblock: scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker`).
  Links resolve to your local compendium first, then optionally to
  steelcompendium.io (toggle in Settings → Links → "Fall back to
  steelcompendium.io links").
- Settings' Compendium section is reworked: destination folder, release (pin a
  tag or leave empty for latest), locale, a synced-status line, and
  Sync/Check-for-updates buttons.
- New command: "Sync compendium".
- Updates `steel-compendium-sdk` to 3.x.
- New: **compendium reference cards** — every entry in the synced compendium
  renders as a styled card from its SCC code alone, via the new `ds-scc` block
  (see the `ds-scc` entry at the top of this release). Kits, conditions,
  treasures, ancestries, cultures, careers, classes, titles, perks,
  complications, rules, statblocks, features and featureblocks all render, each
  in its own card style — including any nested ability cards embedded in that
  entry's own content. `ds-sb`/`ds-ft`/`ds-fb` additionally accept a
  **reference** in place of inline YAML: write `scc.v1:<code>`, `@<path>` or
  `[[wikilink]]` and the block renders live from your synced compendium.
- New: compendium search + insert — two fuzzy search commands,
  "Insert Draw Steel: compendium reference" (a reference to any compendium entry)
  and "Insert Draw Steel: compendium block (snapshot)" (a full inline copy of a
  statblock, feature or featureblock), without leaving the editor.
- New: **Montage tracker** (`ds-montage`) — a tracker for Draw Steel's
  montage tests, following the same interactive, persisted-block model as the
  initiative tracker.
- New: the initiative tracker's **Malice panel** is now first-class — a
  keyboard-accessible pool stepper, a round counter with "Reset turns (this
  round)" vs. "Advance round" (advancing can apply a configured per-round
  Malice gain), a spend/gain log, and a labeled quick-add for trigger-based
  gains (e.g. "+3 Feytouched").
- New: heroes and creatures in the initiative tracker get a per-turn action
  checklist (Main / Maneuver / Move / Triggered).
- New: the Stamina tracker (`ds-stamina`) gains recoveries and a Catch Breath
  action.
- [BUGFIX] Stamina: the bar's winded coloring now matches the rules (winded at
  half Stamina **or below** — it previously flipped one point late), and the
  Stamina modal's "Spend Recovery" button now spends from your tracked
  Recoveries (heals your recovery value, disables with a reason at zero)
  instead of silently healing without spending one.
- [BUGFIX] A freshly-synced compendium file is now immediately resolvable by
  reference blocks (no more transient "found but not renderable — re-sync"
  card right after a sync).
- New: the **Steel look** brings the steelcompendium.io High-Fantasy Steel design
  into Obsidian — forged cards, embossed serif titles, crest badges, role-tinted
  statblock plates. **This replaces the way Draw Steel elements looked in 6.0.2 and
  earlier, and there is no way back to it.** A beta build briefly offered a Theme
  picker in Settings → Appearance with a "Match Obsidian (Legacy)" option; that
  option was broken, and rather than fix a second look nobody on a released version
  ever had, it was removed before 7.0.0 shipped (SC-144). If you had chosen it in a
  beta vault you are moved to Steel automatically on first load — no prompt, nothing
  else in your settings is touched. Print and PDF export are unaffected either way.
  Nothing else about your notes changes: this is presentation only.
- The Steel theme now matches the site's **material treatment**: the metal sheen,
  bevel and hairline on card plates, section heads and the ability cost chip;
  tier-coloured washes on power-roll rows; role/malice gradient header bands on
  statblocks and featureblocks; and the crest accent. A developer-run parity check
  (`npm run parity`) compares 12 selector pairs against computed styles captured
  from the live site, in both the light and dark scheme, and fails if a surface the
  site forges (gradient, bevel, hairline) renders flat in the plugin. Its reach is
  deliberately narrow: it is **not** part of CI, it covers 5 of the 32 element
  families, and it asserts only flat-vs-forged — never exact colour, typography or
  pseudo-element decoration. A jest material contract
  (`test/dom/theme/steelMaterial.test.ts`) pins the same declarations offline and
  *does* run in the normal test suite. Together they catch a wholesale flattening
  like the one this release fixes; they do not prove pixel parity with the site.
- The Steel theme now also matches the site's **typography, spacing and ink** on
  those same card families: body and label text is set in a serif face, opened to
  the site's line-height and card/head/row/band spacing, and given the site's
  cooler ink — so the Steel card families read like the site rather than like
  default Obsidian prose. The parity check was extended to measure these too (it
  now covers type, spacing, ink, letter-spacing and material across the same 12
  selector pairs / ~5 of 32 element families, both schemes), and a second jest
  contract (`test/dom/theme/steelTypography.test.ts`) pins the serif route, the
  open line-height and the roomier card inset offline. Two honest limits: the
  site's licensed slab face can't be bundled, so the plugin uses a free serif
  (Source Serif 4) — a serif, not that exact slab, and only its 600/700 weights
  ship, so body copy reads slightly heavier than the site's; and this covers only
  the shared card families — the plugin-only surfaces and the deferred structural
  rebuilds (the kit stat-tile grid, the featureblock option layout, the feature
  action spine, the statblock notch) are **not** part of it. Bundling the slab as
  a future upgrade would close the face gap.
- The Steel theme's body typography now reaches **every** element family, not just
  the shared card families above: the negotiation/montage/initiative
  trackers, and every other plugin-only surface now set
  body and label text in the same serif face, open line-height and cooler ink as
  the card families, so a note reads as one coherent type system instead of a
  serif card sitting next to a sans tracker. The routing moved from a four-family
  allow-list to a single Steel-theme-root selector. (An exclusion keeping numeric
  stepper/counter values in their prior, non-serif rendering was part of this
  change but was later found to have quietly stopped working during the font-slot
  groundwork below; it is now removed deliberately — controls follow the Body
  font, see the typography settings entry below.)
  `steelTypography.test.ts` gained a contract test
  that locks the shape of the selector itself — every element root, not a named
  list — so a future edit can't quietly narrow the routing back down without
  failing the suite. Same honest limits as above: screen-only (print and PDF export
  are untouched), serif-not-slab, and only the 600/700 weights ship.
- The Steel theme now reaches DSE's modals too — stamina edit / Spend Recovery,
  the Conditions manager, and other modal dialogs now follow the
  active look: they render the forged treatment (title emboss, sunken sections,
  forged footer buttons) instead of unstyled app defaults. (Verified by DOM
  contract tests asserting the
  theme attribute stamps, re-stamps live, and tears down on close — not a
  rendered screenshot, since no frozen harness shot opens a modal.)
- [INTERNAL] Featureblock advancement bands now have a dedicated
  visual-harness fixture: the featureblock fixture's frozen renders joined the
  golden-PNG set (98 → 101), while its remaining shots are regenerated
  (unfrozen) goldens verified by eye.
- [INTERNAL] The font system's single `--dse-font-display` token is retired,
  replaced by six semantic slots (title/body/card-body/label/controls/mono),
  each independently themeable. Every consumer was re-pointed to its
  classified slot, intended as a zero-rendering-change migration — which held
  for every frozen render (pixel-identical; freeze and parity gates stayed
  green throughout, though the freeze covers print shots only), but not quite
  for one Steel region: the rename left the stepper/counter sans exclusion
  inoperative (its token chain resolved to nothing at the root), so those
  digits silently began rendering serif under Steel. That accidental state
  matches the ruling later made for the typography settings below — controls
  default to the Body font — so it was kept and made deliberate there, not
  reverted. This is groundwork only: it lays the vocabulary for the
  user-customizable fonts entry below.
- The Steel theme now bundles Source Serif 4's Regular (400) weight, so body
  and label prose render at their true book weight instead of being mapped up
  to the bundled 600 (SemiBold) face for lack of a 400 — closing the "reads
  slightly heavier than the site's" gap called out above. Titles are
  unaffected (they set 600/700 explicitly). Screen-only, same as the rest of
  the Steel typography work: print and PDF export don't reference the family
  and are untouched. Adds ~27KB to the built stylesheet (a 20KB
  woff2, base64-embedded).
- The Steel theme's kit card is rebuilt to the site's composition: a crest
  and small-caps kind eyebrow ("Martial Kit" / "Magic Kit" / "Psionic Kit") over the
  name, a boxed Equipment panel, and Kit Bonuses as the site's fixed two-row stat-tile
  grid (Stamina per Echelon / Speed / Stability / Disengage, then Melee Dmg / Ranged
  Dmg / Melee Dist / Ranged Dist) — an absent bonus renders a "—" dash tile instead of
  dropping the slot, so every kit reads uniformly at a glance. The tiles and the
  Equipment panel sink into the card's dark gradient the way the site's do. The
  signature ability keeps the plugin's full inline ability card (keywords, action chip,
  power-roll tiers, effects — richer than the site's tile).
- New: **Typography settings** — a Typography section in the plugin settings lets
  you choose the fonts and sizes Draw Steel elements render with:
  - **Six font pickers** — Title, Body, and Controls, plus Card body, Label, and
    Monospace behind an "Advanced" fold. Each offers a curated list, a "Custom…"
    free-text entry for any family you know by name, and a "List installed
    fonts" button that fills the dropdown with every font on your machine
    (where the platform supports it; the curated list and Custom entry always
    work regardless). Every picker defaults to **"Default (Obsidian vault
    fonts)"** — exactly the plugin's previous behavior, so you see zero change
    until you pick something. The advanced slots' defaults follow the primary
    ones (Card body and Controls track Body; Label tracks Title).
  - **Two size sliders** — Text size (60%–140%) and Card size (30%–120%), in 5%
    steps. Text size has the same range, steps, and snap behavior as
    steelcompendium.io's own site settings. Since SC-683, Card size goes lower than
    the site's 80% (it was 80%–120%, the site's range, before). Text size scales the
    type inside elements; Card size zooms whole statblock/ability cards. Print and
    export always render at 100%.
  - Font and size choices apply everywhere, including print and PDF export. At
    the defaults nothing moves — verified byte-for-byte against the frozen
    screenshot set.
  - One deliberate rendering decision under Steel, made while wiring the
    Controls slot: interactive controls (steppers, buttons, tabs) **default to
    the Body font** — serif under Steel. Stepper/counter digits were already
    rendering serif in practice (the old sans exemption had quietly stopped
    working during the font-slot groundwork above), so this ratifies what
    users already see rather than changing it; there is no new visual change
    at defaults. Print keeps controls in the non-serif rendering, preserving
    print/export output byte-for-byte.
- [STEEL] The crit / Victory-Point gold now uses the site's own crit gold
  (`#e0b050`, from steelcompendium.io's dice styling) instead of a provisional
  placeholder value. The action-type spine hues and the temp-stamina purple
  were reviewed against the canonical color reference and confirmed unchanged —
  this closes out the last provisional Steel color values (SC-106).
- [STEEL] Buttons and steppers are compact. Every `+`/`−` and icon button used
  to render as a 44×44 box around a 16px glyph — a touch-sized target applied
  on desktop, where it read as roughly 3× too big — on counters, montage and the
  other trackers. Controls now sit at a compact 28px on a mouse/trackpad and switch
  back to the full 44px target on touch devices (Obsidian mobile, tablets), so
  nothing gets harder to tap where tapping is how you use it. Control size also
  follows your text/card size settings now instead of being frozen at one pixel
  figure (SC-121).
- [STEEL] The negotiation card's checkboxes are themed: they were bare
  operating-system squares whose glyph touched the first letter of the label
  ("☐Higher Authority"). They now use the same mark the skills list uses — a
  small rounded box that fills with the accent color when checked — with a
  proper gap to the label. The Interest ladder also tightened up: six rungs of
  one text line each no longer stack into a screen of mostly empty space
  (SC-121).
- [STEEL] Ability and feature cards lay their Keywords / Type / Distance /
  Target block out the way the website does. Keywords and Type were forced into
  the same two-column grid as Distance and Target, which stranded the Keywords
  chip across a wide empty gap from the Type chip and left Distance three times
  wider than Target. They are now two separate bands — the keyword and type
  chips pack together on one line and wrap, and Distance/Target sit as an even
  pair of boxes below — matching the site's ability cards (SC-121).
- [STEEL] Power-roll tier badges (`≤11` / `12-16` / `17+` / `crit`) have room to
  breathe. Their text used to touch the top and bottom of the badge outline,
  leaving the badge a fifth of the height of its own row; they are now larger
  with even padding on all sides, and each badge is centered against its outcome
  text. Row heights are unchanged (SC-121).
- [STEEL] Section panels (Effect / Trigger / Special / Aftermath) line their
  header up with their body text. The header strip sat a few pixels to the right
  of the paragraph beneath it; both now share one left edge (SC-121).
- [BUGFIX] The tier-1 power-roll badge reads `≤11` again instead of `²11`, under
  the Steel theme. The bundled Source Serif 4 has no "less than or equal to"
  glyph, so the character fell through to whatever text font you have configured
  in Obsidian — and many decorative fonts (the harness vault's own Bookinsanity,
  for one) draw a superscript "2" there, turning the tier threshold into a power
  of two. That one character is now drawn in a monospace face, which always has
  it — your configured Obsidian monospace font, with a fixed-font fallback
  stack for the rare case that setting is empty; the digits stay in the card's
  serif. Fixed on screen only — PDF/print export still shows `²11` for now
  (SC-121).
- [BUGFIX] A treasure's Project line shows real links again instead of printing
  the link source. The characteristics it lists (Reason, Intuition, …) are
  links in the compendium data, and the row rendered them as literal text —
  `[Reason](scc.v1:mcdm.heroes.v1/rule.character/reason) or [Intuition](…)` —
  brackets, parentheses and address included. Fixed in every theme, including
  PDF/print export (SC-121).
- [BUGFIX] Values that are meant to be monospace finally are. The plugin asked
  for your configured monospace font in a place where the request could never
  be answered, so it silently fell back to whatever face surrounded it: the
  kit card's stat readouts (`+6`, `+0/+0/+4`) rendered in the card serif rather
  than the aligned fixed-width figures they are designed around, and dice
  breakdowns on roll results did the same. Both now use your Obsidian monospace
  font, under both themes (SC-121).
- [BUGFIX] Role-tinted statblock and feature-block header bands, and the
  power-roll tier row tints, now render on Obsidian installs whose bundled
  Electron ships an older Chromium. They were built with a color function that
  only newer Chromium understands, and the whole declaration was discarded
  where it isn't supported — so those installs saw a header band with no tint
  and no bottom edge at all. Same class of failure as the tracker-layout bug
  above, and now guarded by a build test so it cannot come back (SC-121).
- [STEEL] The kit card's Equipment panel is no longer twice as tall as the line
  it holds — invisible paragraph spacing inside the box was doubling its height
  (SC-121).
- [STEEL] Tables written in compendium prose look like tables. The book's inline
  mini-statblocks (a perk's "Familiar Statblock", for example) had no styling at
  all: no borders, no cell padding, no column grouping, so the rows ran together
  into one block of text. They now get a bordered, rounded frame with a header
  band and a hairline under each row, matching the website's tables. Screen
  only for now — PDF/print export still shows the unstyled table (SC-121).
- [STEEL] Those same prose tables now scroll sideways instead of running off the
  edge. A wide book table (the perk's five-column familiar statblock) put its
  last columns outside the card with no way to reach them once the card was
  narrow. The table now sits in its own scrolling
  frame, so it stays inside the card and you can swipe/scroll across it. At full
  width nothing changes (SC-121).
- [STEEL] The statblock's Size / Speed / Stamina / Stability / Free Strike row
  has gaps between its tiles again. Steel gives each of those five stats its own
  bordered box, but the row underneath was still the older unboxed layout, which
  spaced the stats optically rather than with a real gap — so the boxes rendered
  edge to edge as one undivided strip. The row now uses the same gap the website
  puts between the same five tiles (SC-121).
- [STEEL] On ability and feature cards, the action type sits at the right end of
  the keyword line, the way the website lays it out. The rebuilt keyword band
  (above) packed the type chip immediately after the keywords instead; it is now
  pushed to the far right of the same line, with the keyword chips still packed
  left and still wrapping (SC-121).
- [STEEL] The heraldic crest shields read correctly in both color schemes. The
  shield's inner face was painted with the hairline/rule color, which by design
  runs opposite the scheme — so the face inverted: under the dark scheme the
  crest came out a pale, near-white shield, and under the light scheme a dark,
  near-black one. Both now use the website's own per-scheme crest face (a dark
  face on dark, a light face on light, with the polished-metal rim carrying the
  contrast), and the crest's un-tinted glyph uses the site's brighter ink grade.
  This moves every crest at once — statblock headers, kit headers, featureblock
  role crests and ability action crests all come from one shield primitive
  (SC-121).
- [BUGFIX] Trackers and other interactive elements (initiative, negotiation,
  montage) now render correctly on Obsidian
  installs whose bundled Electron ships an older Chromium: the built
  `styles.css` used native CSS nesting, which those older Chromiums silently
  drop, collapsing the affected layouts to plain unstyled stacks (e.g. the
  initiative tracker's compact touch-target buttons, the negotiation ladder's
  badge row). esbuild now flattens all nesting at build time. Be aware this
  had been shipping broken since `styles-source.css` was introduced (~5.1.0):
  the plugin's own visual-harness gates all run on a modern bundled Chromium
  that renders nesting fine and so never saw the breakage — only a real
  Obsidian install did. `npm run obsidian-shots` (spawns the real Obsidian
  binary) now stands as the regression coverage that browser-only gates
  structurally cannot provide for this class of bug.
- [STEEL] Villain actions now render as their own action type instead of
  flush left with no accent at all. A villain action's usage line is always a
  placeholder dash, and the plugin's mapper was treating that placeholder as
  a real value and never looking past it — so every villain action (Shoot!,
  Form Up!, Lead From the Front, and every "Villain Action N" ability in your
  synced compendium) fell through with no colour, no crest, nothing to mark
  it as a villain action at a glance. It now carries its own red accent and a
  skull crest, matching the site. Vault notes synced before 2026-07-16 still
  show villain actions as plain prose (that's how they were written at the
  time) — re-sync your compendium to get the new structured rendering
  (SC-102).
- [STEEL] An ability/feature card's coloured action-type bar no longer runs
  down cards where the site never draws one. The site only puts that bar on
  an option nested inside a statblock or featureblock's feature list — a
  standalone ability page has no such bar, only a tinted crest and label.
  The plugin drew the bar everywhere; it's now confined to nested lists,
  matching the site (SC-102).
- [STEEL] Featureblock and statblock feature lists now render each entry as
  its own bordered, filled card — matching the site — instead of a single
  unbroken accent line down the whole list with padding standing in for
  separation. A malice block's options (or a statblock's abilities) now read
  as visually discrete cards, each with its own rounded accent edge (SC-101).
- [STEEL] A featureblock option's cost now renders as plain large display
  text beside its name, matching the site, instead of a small outlined chip.
  Statblock and standalone ability cards keep the existing forged cost pill
  — the site itself only uses display text inside featureblocks (SC-101).
- [STEEL] The statblock and featureblock's diamond notch now sits where the
  site puts it — straddling the bottom edge of the head band, role-hued —
  instead of appearing as a larger neutral divider further down the card,
  between the characteristics strip and the feature list (SC-103).
- [STEEL] `ds-hr` / `ds-horizontal-rule` now draws the site's ornate divider:
  a small haloed diamond flanked by two seed dots, with hairlines fading
  outward to nothing. Previously it kept the old heavy look — a large solid
  diamond on two thick lines running the full width (SC-128).
- [STEEL] A statblock whose role maps to nothing (a summoner Champion, a
  Noncombatant) keeps its diamond divider between the characteristics strip
  and the feature list. It had been losing the head band, the notch and the
  divider all at once, leaving the two sections butted together with nothing
  separating them (FOLLOWUPS #56).
- [INTERNAL] Docs are now versioned on gh-pages via
  [mike](https://github.com/jimporter/mike) (SC-164, follow-on to SC-163's
  branch split). `main` pushes deploy the released docs as the `latest`
  alias (root redirects there); `develop` pushes deploy the mainline docs
  under `dev/`, banded with a "development version — unreleased features"
  banner (Material's own `outdated`-block mechanism, `overrides/main.html`)
  so pre-release docs can't be mistaken for current. Both versions live on
  one gh-pages branch with a header version selector
  (`extra.version.provider: mike`). `ci.yml`'s old
  `mkdocs gh-deploy --force` — a full-branch overwrite that would have wiped
  whichever version a given push didn't touch — is retired in favor of
  `mike deploy`. No plugin runtime code changed.
- [INTERNAL] The mike docs deploy actually reaches gh-pages now (SC-164
  follow-up). Every run since the entry above failed at the push with
  `! [rejected] gh-pages -> gh-pages (fetch first)`: `actions/checkout`
  fetches only the pushed ref, so the runner had no `gh-pages` and mike built
  a parentless commit that could never fast-forward. `ci.yml` now fetches the
  `gh-pages` tip (`--depth=1`, explicit refspec) before either deploy step.
  Applies to the `main` → `latest` release deploy as much as the `develop` →
  `dev` one. No plugin runtime code changed.

## 6.0.2

- Replaces the bundled zip library (JSZip -> fflate) used by the compendium download. JSZip's
  legacy-browser polyfills contained dynamic `<script>` element creation, which failed
  Obsidian's community-plugin review. No behavior change.
- Adds missing Crafting/Lore skills: Carpentry, Cooking, Strategy (#81)

## 6.0.1

Identical to 5.1.1. This release exists to recover from `6.0.0-rc1`, a release
candidate accidentally published (2026-07-07) as a regular GitHub release:
Obsidian offered it to existing users as an automatic update, and the plugin was
delisted from the community store because `6.0.0-rc1` is not a valid plugin
version. If your install says 6.0.0-rc1, update to 6.0.1 to get back to the
latest stable build. The 6.0.0 version number is retired — the major release
above ships as 7.0.0.

## 5.1.1

- Corrects issue where double-clicking on an Element in reading mode will open edit mode

## 5.1.0

- Adds support for referencing statblocks within the initiative tracker (see docs for details)

## 5.0.0

- Support for Featureblocks!
- [BREAKING] Statblock CSS changed slightly
  - While this is incredibly minor, it is technically breaking

## 4.1.0

- Corrects an issue with rendering `0` in the values-row element
- Documentation cleanup
- Adds support for a default image in the initiative tracker

## 4.0.0

- [BREAKING] Updates to sdk 2.1.5 (up from v0) to support new schema
  - There are a LOT of changes, please read the [changelog](https://github.com/SteelCompendium/data-sdk-npm/blob/main/CHANGELOG.md)
- Due to changes in the schema, be sure to redownload the compendium 
  - IMPORTANT: this will delete the old compendium!  Be sure none of your homebrew is in that directory!

## 3.4.3

- Correctly supports `ds-negotiation` language

## 3.4.2

- Visual updates to the StaminaBar for the information icon
- Docs updates

## 3.4.1

- Stamina Element Updates
  - Migrated to use Vue
  - Updated visual appearance
  - Updated the modal to be more minimal
  - Temp stamina bar separated

## 3.3.0

- Skill Element updated to support `only_show_selected` to hide unselected skills from the Element
- Begins migrating to Vue
  - Boilerplate implemented
  - Updates Skill Element to use Vue
- New fields for Vue Elements (Currently only Skill Element)
  - `collapsible` (boolean) if `true` allows the Element to collapse
  - `collapse_default` (boolean) if `true` will set the default state of the Element to collapsed when rendered.
  - See the docs for Common Element Fields for details
    
## 3.2.2

- (Quietly) enabling mobile support

## 3.2.1

- Fixes to TestEffect parsing (`data-sdk-npm` `0.0.37`)

## 3.2.0

- Updates to `data-sdk-npm` `0.0.36` to support TestEffects 

## 3.1.0

- Minor updates to the statblock UI

## 3.0.0

- Uses the npm steel-compendium-sdk for parsing
  - Supports latest yaml format for statblocks and abilities

## 2.3.0

- Adds support for Canvas Character Sheets
  - Stamina Bar Element
  - Characteristics Element
  - Counter Element
  - Skills Element
  - Values Row Element

## 2.2.0

- Updates Initiative Element to use `Malice` instead of `VP`
  - Using `villain_power` in the codeblock should still work for now, but it will automatically get rewritten by the element
  - `villain_power` will be removed in `v3`

## 2.1.2

- Compendium Downloader yields to avoid hanging the main thread

## 2.1.1

- [BUGFIX] Correctly displays weaknesses

## 2.1.0

- Adds better error handling on Ability, Negotiation, and Statblock Elements
- Cleanup
- [BUGFIX] Properly handles tiered results in some views

## 2.0.0

- [BREAKING] The Power Roll Element has been replaced by the Ability Element
  - Instead of having a flat structure for the yaml, the `effects` field will list effects, power rolls, etc in an ordered manner
  - As a side effect, the Statblock Element inherits these changes as well
  - For details on the new structure, see the [Ability Documentation](./docs/Abilities.md) 
- Adds ability to [download the Draw Steel Compendium](./docs/compendium-downloader.md)

## 1.6.0

- Adds the statblock element! See the [statblock](./docs/statblock.md) documentation for details!
- Initiative tracker can be triggered with `ds-it` and `ds-initiative-tracker` now

## 1.5.0

- Adds basic support for Negotiation Tracking!

## 1.4.0

- Initiative Tracker
  - Adds basic support for tracking minions!
  - [BUGFIX] Prevents VP text from highlighting when changing
  - [BUGFIX] Allows click-to-remove conditions when blinking

## 1.3.0

- Add ability to reset the encounter

## 1.2.0

- Initiative Tracker
  - Overhauls the condition modal and adds support for customizing the condition appearance 

## 1.1.2

- [BUGFIX] Allow enemies to use recoveries

## 1.1.1

- [BUGFIX] Corrects bugs allowing for non-integer stamina

## 1.1.0

- Adds the Initiative Tracker Element!

## 1.0.2

- Corrects sizing issue on power roll tiers

## 1.0.1

- Cleanup bulleted lists

## 1.0.0

- Adds `horizontal-rule` element
- Adds a ton of new fields to `power-roll` element (See readme)
- [PSEUDO-BREAKING] No longer supports inline-codeblocks for `horizontal-rule`
  - This was unreleased, but for those who built manually...
  - Use a regular multi-line codeblock for functionality
- Adds support for rendering markdown in Power Roll values
- Much more!

## 0.0.6

- Internal cleanup, bugfixes

## 0.0.5

- Avoids innerHTML call for compliance

## 0.0.4

- Prep for inclusion in community plugins

## 0.0.2

- Adds `indent` property to Power Roll Element to support nested lists

## 0.0.1

- Initial release: Power Roll Element basics

