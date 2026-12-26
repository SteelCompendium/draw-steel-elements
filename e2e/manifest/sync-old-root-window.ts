// GH #277: the window of src/views/OldCompendiumFolderModal.ts, "Old compendium folder". It opens AFTER a Sync into a Destination folder other
// than the one the sync record names, when the previous folder still holds compendium files the user has not changed (main.ts
// `offerTrashOldRoot`). "Keep them" (the initial focus) closes it and does nothing; "Move them to trash" trashes those files (each hashed again
// first, through `fileManager.trashFile`). Both are kit footer buttons, real `<button>`s.
// DISMISSALS: as sync-legacy-window.ts, Obsidian's X and backdrop are the shared host ids, and each way out is also a VIRTUAL id of its own
// (`<id>.escape` x `press:Escape`, `<id>.x` x `click`, `<id>.backdrop` x `click`), credited by the driver's `dismiss('old-root', …)`. A dismissal
// trashes nothing.
// `rows` cite the scenario group: O the old-folder window (`SYNC-O<nn>`, e2e/specs/sync/old-root-window.e2e.ts).
import { c, surface } from './surface';

/** Ids with no DOM node of their own: the census skips them, the driver credits them after the real dismissal happened. */
export const VIRTUAL_IDS: readonly string[] = ['sync.old-root.escape', 'sync.old-root.x', 'sync.old-root.backdrop'];
/** Obsidian's own X and backdrop (host ids shared with every modal manifest). */
export const HOST_IDS: readonly string[] = ['modal.close', 'modal.backdrop'];

const KEYS = ['click', 'press:Enter'] as const;

export default surface('sync-old-root-window', {
	controls: {
		'sync.old-root.keep': c(KEYS, ['O']),
		'sync.old-root.trash': c(KEYS, ['O']),
		'sync.old-root.escape': c(['press:Escape'], ['O']),
		'sync.old-root.x': c(['click'], ['O']),
		'sync.old-root.backdrop': c(['click'], ['O']),
		'modal.close': c(['click', 'press:Escape'], ['O']),
		'modal.backdrop': c(['click'], ['O']),
	},
});
