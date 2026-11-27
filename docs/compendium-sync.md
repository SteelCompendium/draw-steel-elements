# Compendium Sync

Compendium Sync downloads the Markdown of the
[Draw Steel Compendium](https://steelcompendium.io/compendium) — published from the
[`data-unified`](https://github.com/SteelCompendium/data-unified) repo — into a folder in
your vault, and keeps it up to date.

**Non-destructive by design:** only files the plugin itself installed are ever created,
updated, or removed. Your own notes in the destination folder — and any file that happens
to collide with a compendium path — are never touched; a collision is skipped and reported
instead of overwritten. Removals (a file deleted upstream) go through Obsidian's trash, so
they're always recoverable, never a hard delete.

**The rules are still actively in development and are subject to change.** If you link to
files in the compendium, a future sync may rename or remove the file at that path. To lock
in a specific version, set the Release field to a specific
[release tag](https://github.com/SteelCompendium/data-unified/releases).

First time? [Getting started](getting-started.md) walks through the sync in context.

## Quick Start

1. Open **Settings → Draw Steel Elements → Compendium**.
2. (Optional) Edit the [configuration](#configuration).
3. Click the **Sync** button.

![The Compendium settings page](Media/compendium.png)

The compendium downloads into the Destination folder (`DS Compendium` by default).

## Configuration

On the **Settings → Draw Steel Elements → Compendium** page:

- **Destination folder**
  - Vault folder the compendium is synced into.
  - Default value: `DS Compendium`
  - A blank or spaces-only field means `DS Compendium`. Spaces at the start or end of the
    folder name are ignored.
  - The vault root (`/`, `.`, `./`) and anything outside the vault (`..`) are refused:
    Sync and Migrate do nothing and show a Notice asking you to choose a folder.
- **Release**
  - Set to a specific [release tag](https://github.com/SteelCompendium/data-unified/releases)
    to lock in a specific version of the compendium.
  - Leave empty to sync the latest release.
- **Locale**
  - The compendium's language. Only English (`en`) is published today.

Below these fields, the settings tab shows the currently synced release tag, file count, and
sync date (or "No compendium synced yet.").

## Syncing

- **Sync** downloads the selected release and updates only the files the plugin manages —
  new files are created, changed files are updated, and files removed upstream (that you
  haven't edited) are trashed. Files you added yourself, or upstream files you've edited,
  are left alone; anything skipped is listed in a Notice and the developer console.
- **A note you edited is kept.** If the new release changes a note that you have edited since
  Sync installed it, Sync leaves your version exactly as it is and says so: the summary adds
  "N kept (you edited them)" and a second Notice names the notes (up to five, then "and N
  more"; the developer console has the full list). To get the release version of one, delete
  the note and Sync again. If you undo your edit by hand, Sync updates the note again. Any
  change to the file's bytes counts as an edit, including a changed line ending or a
  trailing newline added by another plugin.
- **Check for updates** makes a single metadata request to see whether a newer release is
  available, without downloading or changing anything.

### First sync into an existing folder

If the destination folder already contains files but has never been synced by this plugin,
or when you have changed the Destination folder since the last sync, the sync stops and
asks before touching anything. (A changed Destination that is empty or does not exist yet
syncs straight away, like a first sync.) Which question it asks depends on what's in there:

- **A pre-7.0.0 compendium** (at least twenty files sitting at exact pre-7.0.0 compendium
  paths) — you're offered the **layout migration**: the old files are *moved* to their
  7.0.0 paths so Obsidian rewrites the links in your notes for you. Declining leaves the
  compendium alone and **does not sync** — syncing creates the new files and makes the
  move impossible, so that is a separate, explicitly labelled button. You are asked again
  the next time you sync. See
  [Migrating from 5.x to 7.0.0 → Your links to compendium notes keep working](migrating-to-7.md#your-links-to-compendium-notes-keep-working)
  for what the dialog shows and what it will and won't do. The command
  **Migrate compendium from the pre-7.0.0 layout** runs the same thing at any time.
- **Anything else** (your own homebrew at that path, a partial copy) — you're asked to
  either move that folder to the trash first or keep everything in place.

Nothing is touched automatically either way; files you keep are still never overwritten if
they don't collide with a compendium path, and any that do are skipped and reported. A
**fresh install never sees either prompt** — there is no folder yet, and nothing to ask
about.

**Changing the Destination folder.** A file of yours at a compendium path in the new folder
is never overwritten. Only a file that still holds exactly the text the plugin last wrote
is updated. So if you move or rename the compendium folder in Obsidian and then point the
Destination at its new name, expect the question above once; choose **Keep everything**
and the unedited files carry on updating. A file you edited since it was installed is
skipped and reported, as the Notice says. The compendium files left in the folder you moved
away from stay where they are, except files the new release no longer has, which go to the
trash as before.

## Referencing a compendium entry in your notes

Once the compendium is synced, a `ds-scc` block renders most entries in it (see
[what renders, and what doesn't yet](#what-renders-and-what-doesnt-yet) below). The body is
the entry's SCC code — nothing else:

````markdown
```ds-scc
mcdm.heroes.v1/kit/panther
```
````

That's the whole format. The `scc.v1:` prefixed form works too
(`scc.v1:mcdm.heroes.v1/kit/panther`); anything that isn't a code renders a short message
telling you so.

![A compendium entry rendered by a ds-scc block](Media/scc-reference.png)

The easiest way to write one is the command palette: **Insert Draw Steel: compendium
reference** searches the compendium and drops the block in for you. (Hold Shift when you
pick an entry to insert an inline link instead, or Ctrl/Cmd to copy just the code.)

The block re-resolves every time the note renders, so it always shows the currently synced
version of the entry — nothing is copied into your note but the code. If the code isn't in
your vault, the block offers a link to the entry on steelcompendium.io and a nudge to sync.

**What it looks like is not a promise.** `ds-scc` renders whatever the entry is — a kit, a
condition, a rule, a statblock — using whichever layout suits it, and those layouts change
as the plugin develops. The code you write is stable; the card it produces is not
specified.

### What renders, and what doesn't yet

`ds-scc` draws these kinds of entry today:

- **Statblocks** — monsters, retainers, summoned creatures, and beastheart companions
  (a companion's card shows its skills and its level 1 abilities).
- **Features and abilities**, and **featureblocks** (including dynamic terrain).
- **Kits, conditions, rules, ancestries, cultures, careers, classes, titles, perks,
  complications and treasures.**
- **Skills, skill groups, saints, gods, projects, movement, negotiation, and monster-group
  lore** — entries that are plain prose. They draw as a card with the entry's name, a
  small label for what it is ("Skill", "Saint", "Monster group", …) and its full text,
  links included. Projects are plain text for now.
- **Chapters** — shown compact: the chapter's name, its first paragraph and an **Open
  chapter** link to the synced note, since a chapter's text can run to many pages. A
  chapter with no text of its own is just its name.

Anything else the compendium might add later, which the plugin hasn't learned to draw, shows
a card saying the entry "has no renderer in this plugin" instead of the entry itself. The
block isn't broken, there's just nothing to draw yet. **Insert Draw Steel: compendium
reference** still lists every entry, so you can search for one and insert it.

Statblocks, features and featureblocks accept the same reference in their own blocks — see
[Use a creature from the compendium](statblock.md#use-a-creature-from-the-compendium).

## Compendium links

Inline links to a compendium entry — the ones this plugin writes when you hold Shift on an
insert (above), and the ones already inside compendium notes themselves — look like this:

```markdown
[Vasloria](scc.v1:mcdm.heroes.v1/rule.world/vasloria)
```

### Clicking one

**Clicking a compendium link works in every view** — Reading view, Live Preview, Source
mode, and in a popout window. Where it takes you:

- **You have the entry synced** → it opens that note in your vault.
- **You don't** → it opens the entry's page on steelcompendium.io in your browser. That's
  the **Fall back to steelcompendium.io links** setting (Settings → Draw Steel Elements →
  **Links**), which is on by default. With it turned off, nothing opens and you get a short
  message saying the entry wasn't found instead.
- **The code isn't one we recognize** (a typo, or an entry that no longer exists) → a short
  message says so, and nothing else happens.

**Ways to open it:** a normal click opens it in the current tab. **Ctrl/Cmd-click** opens
it in a new tab, **Ctrl/Cmd+Alt-click** in a split beside the current one, and
**Ctrl/Cmd+Alt+Shift-click** in a new window. **Middle-click** opens a new tab, same as
Ctrl/Cmd-click. These are Obsidian's own shortcuts — compendium links just follow them.

**One difference while you're editing.** In Live Preview, a link you aren't editing looks
like ordinary underlined text and a plain click follows it. Put your cursor on that line —
by clicking into it, or typing nearby — and Obsidian reveals the raw
`[text](scc.v1:...)` behind it, exactly as it does for any other link. While that raw text
is showing, a plain click just moves your cursor, so you can edit the words without
accidentally leaving the note; hold **Ctrl/Cmd** to follow the link anyway. Source mode
always shows raw text, so there a link always needs Ctrl/Cmd-click. Obsidian's own links
behave the same way — this isn't special to the compendium.

**Only Reading view draws the cards.** A link takes you to the right note in any view, but
statblocks, features and the rest only render as cards in Reading view (`Ctrl/Cmd + E`).
What you see when you arrive depends on which view that note is in.

### What compendium links can't do yet

A few things are deliberately not built yet. None of them is a bug, and none stops links from
working — this section exists so you don't have to wonder.

- **They don't show up in backlinks, the graph view, or "unlinked mentions."** Obsidian's
  link index doesn't recognize the `scc.v1:` form as a link to a file in your vault, so
  linking to a compendium entry this way won't add it to another note's backlinks and won't
  draw an edge in the graph. Clicking works regardless; only Obsidian's own link-tracking
  features are affected.
- **You can't yet choose a different link style for the synced compendium** — there's no
  option to have it use wikilinks (`[[...]]`) or plain vault paths instead of `scc.v1:`.
  The `scc.v1:` form is deliberate: it points at an entry rather than at a file path, so
  your links keep working even when the compendium's folder layout changes in a later
  release. It isn't going away, but an alternative style is planned.
- **While editing, a compendium link written inside code is still clickable.** If you put
  one in a `` `code span` `` or a fenced code block — showing someone the syntax, say —
  Reading view correctly treats it as plain text and does nothing when you click it. Live
  Preview and Source mode don't yet make that distinction, so clicking it there can still
  take you to the entry. Nothing in your note is changed; you just end up somewhere you
  didn't ask to go.
- **Link text containing square brackets isn't recognized while editing.** A link written
  as `[the [big] one](scc.v1:...)` opens normally in Reading view, but in Live Preview and
  Source mode clicking it won't take you anywhere — it just puts your cursor there, as if
  it were ordinary text. Link text without brackets inside it works everywhere, and that is
  what the compendium itself always writes, so this only comes up in links you type
  yourself.

## Copying an entry to homebrew from

**Insert Draw Steel: compendium block (snapshot)** does something different: it pastes the
entry's full YAML into your note as an editable copy. That's the starting point for
homebrew — take a goblin, raise its Stamina, give it a new ability, rename it, and it's
yours.

A snapshot is deliberately a **copy, not a link**: it does not follow the compendium
afterwards, because your edits are the whole point. If you want content that keeps updating
with the compendium, use **Insert Draw Steel: compendium reference** instead. Snapshots are
offered for statblocks, features and featureblocks.

## Command Palette

Syncing can also be triggered from the command palette:

1. Open the [Command Palette](https://help.obsidian.md/Plugins/Command+palette)
2. Search and execute `Draw Steel Elements: Sync compendium`

The pre-7.0.0 layout migration has its own entry:
`Draw Steel Elements: Migrate compendium from the pre-7.0.0 layout`.
