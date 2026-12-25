# Migrating from 5.x to 7.0.0

> This guide was written for the release originally numbered **6.0.0**; that
> number was retired after a release-candidate mishap (see the changelog's 6.0.1
> entry) and the release ships as **7.0.0**. 6.0.1 is identical to 5.1.1; 6.0.2
> is 5.1.1 plus a zip-library swap (no behavior change) and three added skills,
> so everything here applies to 6.0.x installs too.

7.0.0 changes two things that need action, plus adds a large set of new
features. **Everyone** should re-sync their compendium. Only people who
hand-write their own statblocks need to touch any YAML.

## 0. Obsidian 1.13.0 or newer is required

This is the release's only hard prerequisite. 7.0.0's settings tab is built on
the declarative settings API Obsidian introduced in **1.13.0**, so the plugin no
longer runs on older apps — `manifest.json`'s `minAppVersion` moves from 0.15.0
to 1.13.0.

**What to do:** nothing, in almost every case. Obsidian updates itself by
default, so most installs already qualify — check **Settings → General → Current
version** if you want to be sure. If you are on an older Obsidian, your existing
Draw Steel Elements install keeps working exactly as it is: `versions.json` pins
pre-1.13 clients to **6.0.2**, the last build that runs there, so Obsidian will
not offer you 7.0.0 until you update the app. Nothing breaks; you simply stop
receiving new plugin releases until then.

Note this is a separate matter from the *installer* version. Obsidian's app
package self-updates independently of the installer you originally downloaded,
so an old installer does not by itself mean an old app.

## 1. Re-sync your compendium

The compendium now downloads from a different, newer source. When you
update the plugin, your old "release tag" setting is automatically cleared,
since it pointed at a release from the old source and wouldn't resolve
against the new one.

**What to do:** open **Settings → Draw Steel Elements → Compendium**, then click
**Sync** (the command palette's **Sync compendium** does the same thing).

The old **Sync compendium (legacy alias)** command is gone in 7.0.0. If you had bound a
hotkey to it, that hotkey no longer does anything: bind it to **Sync compendium** instead.

### Your links to compendium notes keep working

The new source also reorganises the whole tree. `Rules/Careers/Disciple.md`
is now `career/disciple.md`; `Bestiary/Monsters/Bredbeddle/Statblocks/Bredbeddle.md`
is now `monster/bredbeddle/statblock/bredbeddle.md`; and so on for roughly
two thousand files. If the plugin simply downloaded the new tree next to the
old one, every <code>&#91;&#91;wikilink&#93;&#93;</code> you ever wrote into the compendium would point
at a file that no longer exists.

So it doesn't do that. **The first sync after you update offers to move your
existing compendium files to their new paths** — and because it moves them
with Obsidian's own move operation, *Obsidian* updates the links in your
notes, the same way it does when you drag a note into a different folder.
The plugin never opens, parses, or edits a note you wrote.

If you already have a folder whose name differs from a new one only in capital
letters (say `Movement/`, where the new tree has `movement/`), the files are
moved into the folder you have, and Sync keeps them up to date there. No second
folder is made. If you later create a folder spelled exactly like the new one
(`movement/`), Sync puts those pages there from then on, and the old copies are
no longer updated.

Obsidian does this without asking only when **Settings → Files and links →
Automatically update internal links** is on. When it is off, Obsidian asks
before it updates the links to each moved file that another note links to,
and the move waits for your answer. Other compendium pages count as such
notes, so that can be many questions. Choosing "Always update" turns that
setting on: Obsidian does not ask about the files after that one, and your
earlier answers still apply. If you choose "Do not update" for a file, links to it may
stop working. The dialog tells you when the setting is off,
so you can turn it on before you move. If any files moved, its summary (after
the move, or after you stop it) says the same about them. If the plugin cannot
read the setting, the dialog and its summary tell you what happens when it is
on and when it is off, so check it yourself before you move.

**What the prompt looks like.** If you have a pre-7.0.0 compendium, the first
**Sync compendium** shows a dialog titled *"Move your compendium to the 7.0.0
layout"*. Before anything happens it tells you:

- how many files will be moved, and into which folder;
- how many of them differ from the last pre-7.0.0 release (you edited them, or
  you were on an older compendium release) — those are moved too, and listed
  afterwards so you can check them;
- how many will be copied into the backup folder first, and what that folder is
  called;
- how many can't be moved because something already sits at the new path;
- how many have no 7.0.0 counterpart at all;
- how many are already at their 7.0.0 path, if any (there is nothing to do for
  them);
- a handful of real `old path → new path` examples;

…and then three buttons:

- **Not now** (the default) — nothing happens at all. **The compendium is not
  synced either**, and that is deliberate: see the warning below. You will be
  asked again the next time you sync.
- **Sync without moving** — downloads the new compendium and leaves your old
  files where they are. Your links to compendium notes stop working, and the
  move can no longer be done. Only pick this if you don't link to the
  compendium.
- **Move N file(s)** — does the move.

> **Sync first and you can't move afterwards.** Not because the old files
> disappear — they don't — but because the sync *creates* all the new files, so
> every move then finds something already sitting at its destination and is
> refused. That's why declining the offer doesn't quietly continue into a sync,
> and why a half-finished move asks you to finish rather than offering to sync.

While it runs you get a progress line and a **Stop** button. Stopping is safe
at any point: each file's move is complete on its own, so the ones already moved
stay moved. Finish the rest with the command below **before** you sync. The run
that finishes counts the files already moved; it does not list them as left
behind.

**Running it yourself.** The command **Migrate compendium from the pre-7.0.0
layout** does exactly the same thing, any time. Use it if you chose *Not now*,
if you stopped a run part-way, or if you restored an old compendium folder from
a backup. Running it when there is nothing to do just says so.

**Afterwards you get a report note.** The migration writes a note into your
vault — *Draw Steel Elements migration report &lt;date&gt;* — listing, by path,
every file it moved but flagged, every file it couldn't move, and every file it
left alone because it has no 7.0.0 counterpart. Files already at their 7.0.0
path are only counted. Counts are in the dialog; the actual filenames are in that
note, and it stays there until you delete it.
If *Automatically update internal links* was off when the move started, or the
plugin could not read it, the note also says how to fix a link Obsidian did not
update, and lists the old and new path of every file that run moved. A stopped
run and the run that finishes it each write their own note.

**What it will never do:**

- delete anything — not the old files, not the old folders, not files it
  doesn't recognise. The only change it makes is moving files;
- overwrite anything — if something already occupies a new path, that one move
  is skipped and reported;
- touch a file it has no mapping for — index pages, book-level pages, and
  anything of your own stay exactly where they are;
- edit a note you wrote. Link rewriting is Obsidian's job, not the plugin's.

**The leftovers.** After a migration the old folders (`Rules/`, `Bestiary/`,
…) are still there, empty apart from anything that wasn't moved. Deleting
folders isn't something this does, on purpose — delete them yourself whenever
you're satisfied.

Around 17% of the old files have no 7.0.0 counterpart, and links to *those*
will break. They are overwhelmingly pages the new layout doesn't have rather
than content that vanished: per-folder index pages, whole-book pages, and
roll-up pages whose contents the new tree files individually. Every single one
is enumerated, with its reason, in
[the migration map's review report](compendium-migration-map.md).

### Your edited files are backed up first

Before the migration moves a single file, it **copies every compendium file whose
contents don't match the release they came from** into a new folder beside your
compendium — `DS Compendium backup (pre-7.0.0)`, or whatever your compendium folder
is called plus that suffix. The copies keep their original folder structure, so
`Rules/Careers/Disciple.md` lands at
`DS Compendium backup (pre-7.0.0)/Rules/Careers/Disciple.md`.

- **What gets copied:** anything the plugin cannot prove is untouched — files you
  edited in place, and files from a compendium release too old for the shipped
  checksums to speak for. Files that are byte-identical to the release they came from
  are *not* copied: there is nothing of yours inside them, so a copy would add bulk
  without adding protection.
- **Where it goes:** a sibling of your compendium folder, never inside it — anything
  inside would be walked by the sync and reported as stray content.
- **Nothing ever touches it again.** The plugin does not read it, write to it a second
  time, or delete it, and it will not overwrite an existing backup (a second migration
  makes `… (2)`). **Delete it yourself when you're satisfied.**
- If nothing needed copying, no folder is made, and the dialog says so.
- If a copy fails, that file is **not moved** — it stays exactly where it is and is
  listed as failed. Backing it up is the only reason it would be safe to move.

This is the recovery path for the warning below.

**One thing the move changes about your edits.** If you edited a compendium file
in place — added a note to a statblock, say — moving it hands it to the sync as a
file the plugin manages, and **the next sync replaces its contents with the
current official text**. Before 7.0.0 that file would have been left alone as
unrecognised content. The migration records every moved file as it is at that
moment, so the first sync sees your edit as the version to update, not as a change
you made since; without that, the moved files could never receive updates at all.
(After that first sync the usual rule applies: a note you edit later is kept, not
replaced — Sync tells you which ones it kept.)
The migration flags every file whose content doesn't match the last pre-7.0.0
release, in the dialog and in the report note — and, as of the section above,
**keeps a copy of every one of them**, so if a sync does replace something you wrote,
the version you wrote is still sitting in the backup folder. **Homebrew you wrote yourself, and anything outside the
compendium folder, is never affected** — only files that came from the
compendium in the first place.

**A more durable way to link.** `scc.v1:` links are addressed by classification
code, not by path, so they survive reorganisations like this one entirely.
If you are writing new notes that reference the compendium, prefer them.

### If you keep an old compendium folder instead

If your compendium folder holds files but isn't a recognisable pre-7.0.0
compendium, the first sync asks a different question, and which one depends on the folder:

- A folder that looks like a compendium (at least twenty compendium files) opens
  "Existing compendium folder found". It says how many files the folder holds and how many
  are not compendium files. **Keep everything** syncs into it as it is; **Move old compendium
  to trash** downloads the new compendium first, then moves the whole old folder, notes of
  yours included, to the hidden `.trash` folder at the top of your vault (never a permanent
  delete, whatever Obsidian's *Deleted files* option says), and then writes the new one. You
  can move the folder back from `.trash`.
- Any other folder with files, such as your own notes, opens "This folder already has files
  in it", with no trash button. **Cancel** does nothing; **Sync into** adds the compendium
  beside your files, which are never changed or removed.

Either way files you keep are never overwritten or deleted.

## 2. Update your own statblock YAML (only if you hand-write `ds-sb` / `ds-statblock` blocks)

If you write your own creatures in `ds-sb` or `ds-statblock` code blocks,
two keys were renamed:

| Old key    | New key(s)                  |
|------------|------------------------------|
| `roles:`   | `role:` + `organization:`   |
| `ancestry:`| `keywords:`                 |

Old blocks keep working through the whole 7.x series — the plugin still
reads `roles:`/`ancestry:` and sorts them into `organization:`/`role:` /
`keywords:` for you, with a warning logged to Obsidian's developer console —
but support is removed in 8.0.0, so it's worth updating them now. If a block
has both an old and a new key for the same value, the new key always wins.

Before:

```yaml
roles:
  - Horde
  - Controller
ancestry:
  - Goblin
  - Humanoid
```

After:

```yaml
organization: Horde
role: Controller
keywords:
  - Goblin
  - Humanoid
```

## What's new in 7.0.0, at a glance

- **One block renders most compendium entries** — sync the compendium and a
  [`ds-scc` block](compendium-reference.md)
  whose body is an entry's code renders that entry: a kit, a condition, a rule, a statblock
  (beastheart companions included), a feature, and the prose entries (skills, skill groups,
  saints, gods, chapters, projects, movement, negotiation and monster-group lore;
  [details](compendium-reference.md#what-gets-drawn)). A search-and-insert
  command finds any entry and writes the block for you without leaving the editor.
- **The Montage Test tracker is a working board, not just a scoreboard** — a grid of one
  row per hero and one column per round, a click on any cell to log or correct that hero's
  round in a small form (success/failure/assist, an optional skill and note), and a
  **Log an action…** button that opens the same form for the next hero to act. A collapsible
  cheat-sheet shows the test tiers by difficulty; a collapsible guide at the foot covers running the montage end to
  end. See [Montage Test Tracker](gm-trackers.md).
- **Malice panel and per-turn action checklist** in the initiative tracker —
  see [Initiative Tracker](initiative-tracker.md).
- **`scc.v1:` links now resolve everywhere** — in compendium notes, inside
  element text, and as references — checking your local compendium first,
  with an optional fallback to steelcompendium.io.
- **A redesigned Stamina cluster** — a forged gauge that shows the negative
  range honestly, temporary Stamina as a real segment, clickable Recovery
  markers, Catch Breath, and the Winded/Dying states said more than one way.
  See [Stamina Bar](stamina-bar.md).
- **A standard menu panel on card elements** — hover a statblock, featureblock or
  stamina bar and a small icon panel appears at its top-right, carrying
  collapse/expand. Collapsed, an element is one line: type, name, expand. Block keys:
  `collapsed:`, `collapse_default:` and `collapsible:` — see
  [The element menu and collapsing](common-element-fields.md).
  **One thing to know:** the Stamina Bar's own "Stamina Bar" disclosure header
  is gone, replaced by that panel. Your blocks need no change —
  `collapse_default: true` still starts collapsed — except that
  `collapsible: false`, previously ignored on a stamina bar, is honoured now.
- **Rebuilt settings** — [ten pages](settings.md) instead of one long scroll,
  searchable from Obsidian's own settings search, with a live preview of the
  card you're changing and seven more of the website's statblock layout
  options.

**A block for an element that isn't in this release.** If one of your notes has a block for
an element this release doesn't include (a beta build may have let you write one), it shows
a small card reading "`ds-…` is not available in this release" instead of the element. The
block's text in your note is left exactly as you wrote it.

See the [changelog](https://github.com/SteelCompendium/draw-steel-elements/blob/main/CHANGELOG.md) for the full list of 7.0.0 changes.
