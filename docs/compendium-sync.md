# Compendium Sync

Compendium Sync downloads the Markdown of the
[Draw Steel Compendium](https://steelcompendium.io/compendium) into a folder in your vault
and keeps it up to date. It is published from the
[`data-unified`](https://github.com/SteelCompendium/data-unified) repo.

Once it's in your vault you can look entries up, show them as cards in your notes, link to
them from a sentence, or copy one to build your own version.

!!! info "It never touches your own notes"
    Only files the plugin itself installed are ever created, updated or removed. Your own
    notes in the destination folder, and any file that happens to sit at a compendium path,
    are never touched. A collision is skipped and reported instead of overwritten. A file
    removed upstream is only ever an unmodified compendium file, which you can download
    again, and it follows Obsidian's *Deleted files* option (the trash, unless you chose
    *Permanently delete*).

| | |
|---|---|
| **Where it goes** | A folder in your vault. The default is `DS Compendium` |
| **When it runs** | Only when you ask: the **Sync** button, or a command. Nothing syncs by itself |
| **Needs the internet?** | Yes, while it downloads |
| **First time?** | [Getting started](getting-started.md) walks through the sync in context |

**The rules are still actively in development and are subject to change.** If you link to
files in the compendium, a future sync may rename or remove the file at that path. To lock in
a specific version, set the **Release** field to a specific
[release tag](https://github.com/SteelCompendium/data-unified/releases).

## Sync the compendium in 30 seconds

1. Open **Settings → Draw Steel Elements → Compendium**.
2. (Optional) Change the [settings](#settings) there.
3. Click **Sync**.

![The Compendium settings page: Destination folder, Release, Locale, the sync status line, and the Sync and Check for updates buttons](Media/compendium.png)

A notice shows the progress and a summary when it's done. The compendium lands in the
Destination folder, `DS Compendium` by default.

## Settings

On the **Settings → Draw Steel Elements → Compendium** page:

| Setting | What it does |
|---|---|
| **Destination folder** | The vault folder the compendium is synced into. Default `DS Compendium` |
| **Release** | A specific [release tag](https://github.com/SteelCompendium/data-unified/releases) to lock in one version of the compendium. Leave it empty to sync the latest release |
| **Locale** | The compendium's language. Only English (`en`) is published today |

Below these, the page shows the release you have synced, its file count and the sync date.
Before your first sync it reads "No compendium synced yet."

**What the Destination folder accepts:**

- A blank or spaces-only field means `DS Compendium`. Spaces at the start or end of the
  folder name are ignored.
- These are refused: the vault root (`/`, `.`, `./`), anything outside the vault (`..`), and
  a folder whose name starts with a dot, such as `.obsidian` (Obsidian's settings) or
  `.trash`, or any folder inside one. Obsidian hides those folders, so the compendium would
  not show up in your vault. Sync and Migrate do nothing and show a notice asking you to
  choose a folder.
- A file that already exists, such as a note `Notes.md`, is refused too, and so is a folder
  path that runs through one (`Notes.md/Compendium`). The notice names the file.

## Sync, and check for updates

- **Sync** downloads the selected release and updates only the files the plugin manages.
  New files are created, changed files are updated, and files removed upstream (that you
  haven't edited) are trashed. Only an unmodified compendium file is ever removed (you can
  download it again), and the removal follows Obsidian's *Deleted files* option: the trash,
  unless you chose *Permanently delete*. Files you added yourself, and upstream files you've edited,
  are left alone. Anything skipped is listed in a notice and in the developer console.
- **A note you edited is kept.** If the new release changes a note that you edited after Sync
  installed it, Sync leaves your version as it is and tells you. The summary adds "N kept (you
  edited them)", and a second notice names the notes: up to five, then "and N more" (the
  developer console has the full list). To get the release version of one, delete the note and
  Sync again. If you undo your edit by hand, Sync updates the note again. Any change to the
  file's bytes counts as an edit, including a changed line ending or a trailing newline added
  by another plugin.
- **Check for updates** makes a single request to see whether a newer release exists. It
  downloads nothing and changes nothing. A notice tells you whether you're up to date.

**Sync** is also in the command palette (++ctrl+p++ / ++cmd+p++), next to the migration command:

- `Draw Steel Elements: Sync compendium`
- `Draw Steel Elements: Migrate compendium from the pre-7.0.0 layout` (see
  [the next section](#first-sync-into-an-existing-folder))

If you search the compendium before syncing, the search list offers a **Sync compendium…**
row you can pick to sync from there.

### First sync into an existing folder

If the destination folder already contains files but has never been synced by this plugin,
or when you have changed the Destination folder since the last sync, the sync stops and
asks before touching anything. (A changed Destination that is empty or does not exist yet
syncs straight away, like a first sync.) Which question it asks depends on what's in there:

- **A pre-7.0.0 compendium** (at least twenty files sitting at exact pre-7.0.0 compendium
  paths). You're offered the **layout migration**: the old files are *moved* to their 7.0.0
  paths so Obsidian can update the links in your notes (without asking when *Automatically
  update internal links* is on, and otherwise it asks first). Declining leaves the compendium
  alone and **does not sync**. Syncing creates the new files and makes the move impossible,
  so that is a separate, explicitly labelled button. You are asked again the next time you
  sync. See
  [Migrating from 5.x to 7.0.0 → Your links to compendium notes keep working](migrating-to-7.md#your-links-to-compendium-notes-keep-working)
  for what the dialog shows and what it will and won't do. The command **Migrate compendium
  from the pre-7.0.0 layout** runs the same thing at any time.
- **A folder that looks like a compendium** (at least twenty compendium files in it: files at
  compendium paths, or notes whose `file_dpath` and `file_basename` name their own place in the
  folder; typically a 7.0.0 compendium whose sync record was lost). The window is **Existing
  compendium folder found**. It says how many files the folder holds and how many of them are
  not compendium files, and offers **Keep everything** (the default: sync into the folder as it
  is) or **Move old compendium to trash**. The trash button moves the whole folder, including any
  notes of yours in it, to the hidden `.trash` folder at the top of your vault, whatever
  Obsidian's *Deleted files* option says. It is never a permanent delete, and you can move the
  folder back from there. A notice says where it went. The folder is moved only after the new
  compendium has downloaded: if the download fails, it stays where it is.
- **Any other folder with files** (your own notes, a partial copy, or the parent of the old
  compendium folder, for example `Notes` after you changed the Destination from
  `Notes/DS Compendium`). The window is **This folder already has files in it**. There is **no
  trash button**: **Cancel** (the default) does nothing, and **Sync into "&lt;folder&gt;"** adds
  the compendium beside your files. Sync never changes or removes a file that is already there.
  A compendium file that would land on one of yours is skipped and reported.

A folder with no files in it, even one that holds empty subfolders, syncs straight away with no
question. Nothing is touched automatically either way. Files you keep are still never overwritten
if they don't collide with a compendium path, and any that do are skipped and reported. A
**fresh install never sees either prompt**: there is no folder yet, and nothing to ask about.

### Changing the Destination folder

A file of yours at a compendium path in the new folder is never overwritten. Only a file
that still holds exactly the text the plugin last wrote is updated.

So if you move or rename the compendium folder in Obsidian and then point the Destination at
its new name, expect the question above once. Choose **Sync into** (or **Keep everything**)
and the unedited files carry on updating. A file you edited since it was installed is skipped and reported,
as the notice says.

The compendium files left in the folder you moved away from are no longer updated. Files
the new release no longer has go to the trash as before. After the Sync, an **Old compendium
folder** window asks what to do with the rest:

- **Keep them** (the default) leaves the old folder as it is.
- **Move them to trash** moves the old compendium files you have not changed to the trash,
  following Obsidian's **Files and links → Deleted files** setting (if that is *Permanently
  delete*, they are deleted for good). Files you changed and your own notes stay. If the 7.0.0
  migration moved a file and no Sync has run since, it stays too when its text differs from the new
  release: you may have edited it before the migration, and the plugin cannot tell. A link that names a trashed file with its
  old folder stops working; a link by the file's name alone can find the copy in the new folder.

The window counts only old files that the new folder now has a copy of, and opens only when at
least one of them can be moved to the trash. If the Sync skipped a file in the new folder to protect
your changes there, the old folder's copy of it is not counted and stays: it is the only copy the
plugin installed. If the new folder held a pre-7.0.0 compendium that you migrated first, the window does not
open.

The window asks once, after the Sync that changed folders, and only about the folder that Sync
moved away from: change the Destination twice and the first folder is not offered again. If you
keep the files and change your mind later, delete the old folder's compendium files yourself,
after checking that the new folder has each one. A file you edited in the old folder holds your
only copy of those edits: keep what you want from it first. If one of the two
folders is inside the other, make sure a file is not part of the new copy before you delete it.

---

## Use what you synced

Once the compendium is in your vault:

- **Show an entry as a card in your note**, or **copy it to change it**: see
  [Reference or copy?](reference-vs-snapshot.md).
- **Link to an entry from a sentence**: see [Compendium links](compendium-links.md).

### Referencing a compendium entry in your notes

The `ds-scc` block shows an entry as a card, from nothing but its code. Everything about it
is on [Compendium reference](compendium-reference.md). Statblocks, features and
featureblocks accept the same code inside their own blocks: see [Statblock](statblock.md).

### What renders, and what doesn't yet

Most kinds of entry have a card, and a few don't yet. The list is on
[Compendium reference](compendium-reference.md).

---

## What works and what doesn't yet

**Works**

- Syncing the latest release, or a specific one.
- Checking for updates without downloading.
- Re-running Sync as often as you like. Only changed files are touched.
- A destination folder that already holds your own notes. They are left alone.
- Notes you edited after Sync installed them. Sync keeps your version and says which ones it kept.

**Doesn't work yet, or works differently than you might expect**

- **Sync is manual.** Nothing runs on its own. Press **Sync** when you want a newer release.
- **A note you edited stops following the release.** Sync keeps your version and names it in
  a notice. Delete the note and Sync again to get the release text.
- **Only one thing runs at a time.** If a sync or an update check is already going, a second
  one shows a notice saying so and does nothing.
- **Only English is published.** **Locale** has just the one choice.
- **A link to a compendium file can break after a sync.** The rules are still in development,
  so a later release may rename or move a file. Link with
  [compendium links](compendium-links.md), which follow the entry, or lock a **Release**.
- **Some destinations aren't allowed:** the vault root, a folder whose name starts with a dot
  (`.obsidian`, `.trash`) and an existing file. Pick a folder inside the vault.

## See also

- [Getting started](getting-started.md): the sync as part of your first session
- [Reference or copy?](reference-vs-snapshot.md)
- [Compendium links](compendium-links.md)
- [Compendium reference](compendium-reference.md): the `ds-scc` block
- [Migrating to 7.0.0](migrating-to-7.md): the layout migration in full
