# Customize a Monster

Take a goblin, raise its Stamina, give it a new ability, rename it — and it's yours. This is
the homebrew loop, and it starts with one command.

New to the plugin? Start with [Getting started](getting-started.md).

## Reference or copy? Pick on purpose

The plugin can put a compendium creature in your note two ways:

- **Insert Draw Steel: compendium reference** writes a short code. The card always shows
  the creature as last synced, and you can't edit it.
- **Insert Draw Steel: compendium block (snapshot)** writes the creature's full text. It
  is yours to edit, and it stays as you leave it when the compendium updates.

Reference the monsters you're running as written. Snapshot the ones you intend to change.
This page uses a snapshot. For the full comparison, see
[Reference or copy?](reference-vs-snapshot.md).

## 1. Take a copy

1. Put your cursor where you want the creature, in **Editing view**.
2. Open the command palette (++ctrl+p++, or ++cmd+p++ on a Mac) and run
   **Insert Draw Steel: compendium block (snapshot)**.
3. Search for the creature and press ++enter++.

The whole creature lands in your note as text you can edit:

![A snapshot statblock in the editor](Media/tutorial-snapshot-yaml.png)

(Snapshots are offered for creatures, abilities and feature blocks — the things you'd
actually homebrew from.)

## 2. Make it yours

Switch to **Reading view** (++ctrl+e++, or ++cmd+e++ on a Mac) to see it, back to **Editing
view** to change it. (In Live Preview the card is drawn whenever your cursor is outside the
block. Reading view is the view where it always draws.) The lines read exactly as they look: `name:` is the name, `stamina:` is the Stamina.

Some edits worth knowing:

- **Rename it** — change `name:`.
- **Make it tougher** — raise `stamina:`, or `level:` and `ev:` to match.
- **Change what it does** — every ability lives under `features:`. Copy an existing one,
  change its `name:` and its tier lines.
- **Change its damage** — the `tier1:` / `tier2:` / `tier3:` lines are just text; write
  whatever the ability does.

Two rules keep you out of trouble:

- **Indentation is meaningful.** Lines that line up belong together. Copy an existing block
  and edit it rather than typing a new one from scratch, and you'll rarely go wrong.
- **If you see an error card** ("Statblock: failed to render") instead of the creature, a
  line is probably mis-indented or has a stray character. Undo (++ctrl+z++, or ++cmd+z++ on a
  Mac) back to the last version that rendered and redo the change more carefully. See
  [YAML in 5 minutes](yaml-basics.md).

## 3. Keep it somewhere sensible

Your homebrew is an ordinary note — put it wherever you like, **except inside the
`DS Compendium` folder**. That folder belongs to the sync: files the plugin manages are
replaced with the official text when you next sync. Anywhere else in your vault is yours
forever and is never touched.

(If you did edit a compendium file in place before 7.0.0, the migration keeps a backup —
see [Migrating from 5.x to 7.0.0](migrating-to-7.md#your-edited-files-are-backed-up-first).)

## Building one from scratch

Same loop without the copy: type `/ds` in Editing view, pick **Statblock**, and edit the
worked example it writes. The full field list, with what every line means, is in
[Statblock](statblock.md).

For a single ability rather than a whole creature, `/ds` → **Feature**; see
[Ability card](Features.md).

## See also

- [Statblock](statblock.md): every statblock field
- [Ability card](Features.md): abilities, traits, power rolls
- [Featureblock](featureblock.md): groups of features (Malice, Dynamic Terrain)
- [Reference or copy?](reference-vs-snapshot.md): when to reference and when to snapshot
- [Writing and editing blocks](writing-blocks.md): `/ds`, the Insert commands
