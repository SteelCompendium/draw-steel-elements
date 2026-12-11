// The first-sync window of src/views/LegacyCompendiumModal.ts, opened by `plugin.syncCompendium()` before the FIRST sync (no manifest, or a manifest
// written for ANOTHER Destination, SC-706) when the Destination folder already holds files (SC-441). ONE class, TWO windows (SC-653), by what the
// folder looks like (at least 20 compendium files, see CompendiumMigrationService.assessFolder):
//   - "Existing compendium folder found": the folder looks like a compendium. The only flow in the plugin that can trash a folder: "Move old
//     compendium to trash" hands the folder to `vault.trash(folder, false)` (the vault's own `.trash`, never a permanent delete), then syncs;
//     "Keep everything" syncs into the folder as it is (files that collide with compendium paths are skipped and reported, nothing is
//     overwritten or deleted). "Keep everything" takes the initial focus (the safe default).
//   - "This folder already has files in it": any other folder with files (the user's notes, the parent of the old compendium folder). NO trash
//     button: "Cancel" (the initial focus) does nothing, "Sync into "<folder>"" runs the sync "Keep everything" runs.
// All footer buttons are kit buttons (`DseModal.footer`), real `<button>`s.
// The window has no X of its own: Obsidian draws the X and the backdrop (host ids `modal.close` / `modal.backdrop`, declared by every modal
// manifest and credited when a spec really clicks them).
// ENTRY POINTS (not re-declared here: each control is owned by the manifest named, and the SYNC-E scenarios drive it THROUGH this window):
//   - `settings.compendium.sync` (settings-tab.ts, SC-440): the Settings > Compendium > Sync button;
//   - `authoring.search.sync` (authoring-search.ts, SC-443): the "Sync compendium" row of the compendium search window's empty state;
//   - `sync.cmd.sync-compendium` (sync-commands.ts): the palette command.
// All three call the same `syncCompendium()`; a Destination-folder change opens no window, and nothing offers it at plugin load.
// Kinds (the buttons are real `<button>`s): `click`, and `press:Enter` on the focused button, as every other modal manifest declares (Space is not
// declared: SC-441 ledger O14 Q6).
// DISMISSALS. Obsidian draws the X and the backdrop, so the real nodes carry the shared HOST ids `modal.close` (`click`, `press:Escape`) and
// `modal.backdrop` (`click`), declared by every modal manifest and credited when a spec really clicks them (no new pair here). The exercised-set gate
// keys on (control, kind) alone, so one surface per phase could not make it DEMAND a separate drive per window, and `click` cannot tell the X from the
// backdrop. So each way out of this window is also a VIRTUAL id of its own (no DOM node; the driver credits it after the real dismissal happened),
// using only kinds that already exist: `<id>.escape` x `press:Escape`, `<id>.x` x `click`, `<id>.backdrop` x `click`.
// Closing without a button calls NO callback (so does "Cancel"): nothing is trashed, nothing is synced, nothing is recorded (the windows have no
// persisted decline: the next Sync asks again). The dismissal ids are shared by both windows.
// `rows` cite the SC-441 scenario groups: E the "Existing compendium folder found" window (`SYNC-E<nn>`; specs in e2e/specs/sync/).
import { c, surface } from './surface';

/** Ids with no DOM node of their own: the census skips them, the driver credits them after the real dismissal happened. */
export const VIRTUAL_IDS: readonly string[] = ['sync.legacy.escape', 'sync.legacy.x', 'sync.legacy.backdrop'];
/** Obsidian's own X and backdrop (host ids shared with every modal manifest; the real-Obsidian census allowlists them). */
export const HOST_IDS: readonly string[] = ['modal.close', 'modal.backdrop'];

const KEYS = ['click', 'press:Enter'] as const;

export default surface('sync-legacy-window', {
	controls: {
		'sync.legacy.keep': c(KEYS, ['E']),
		'sync.legacy.trash': c(KEYS, ['E']),
		'sync.legacy.cancel': c(KEYS, ['E']),
		'sync.legacy.sync-into': c(KEYS, ['E']),
		'sync.legacy.escape': c(['press:Escape'], ['E']),
		'sync.legacy.x': c(['click'], ['E']),
		'sync.legacy.backdrop': c(['click'], ['E']),
		'modal.close': c(['click', 'press:Escape'], ['E']),
		'modal.backdrop': c(['click'], ['E']),
	},
});
