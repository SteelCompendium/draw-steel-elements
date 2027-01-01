// SC-643 — the ONE place the "Destination folder" setting (`compendiumDestinationDirectory`)
// is turned into a vault folder. Sync, the migration offer, the Migrate command and every
// link/reference resolver go through here, so they all agree on where the compendium lives.
//
// Why it exists: an empty field used to be handed straight to the sync engine as the root,
// which made the VAULT ROOT "the compendium folder" — and the first-sync "existing compendium
// folder found" window then offered to move that folder (the whole vault) to the trash.
//
// Rules (owner decisions D1-D3):
//   - empty / whitespace-only  -> the default folder (`DEFAULT_SETTINGS.compendiumDestinationDirectory`,
//     the value the field's placeholder shows); the stored setting is never rewritten;
//   - anything that resolves to the vault root (`/`, `.`, `./`, `//`, ` / `, `a/..`) -> refused;
//   - anything that climbs out of the vault (`..`, `a/../..`) -> refused;
//   - #273 (SC-700): any folder whose name starts with a dot (`.obsidian`, `.trash`, `Notes/.hidden`) -> refused. Obsidian does not
//     index such a folder, so the plugin could not see what is already there, and a Sync wrote the whole compendium into the vault's
//     configuration folder or its trash.
//
// Deliberately NOT built on Obsidian's `normalizePath`: it does not trim, does not treat `.`
// as the root (`normalizePath('.')` is `.`, `normalizePath('./')` is `.` in real Obsidian but
// `/` in the jest mock) and does not resolve `..`. Pure and import-free so it unit-tests
// without any Obsidian mock.
import { DEFAULT_SETTINGS } from './Settings';

export type CompendiumDestination =
	| { kind: 'folder'; path: string }
	/** Resolves to the vault root, climbs out of the vault, or is (inside) a hidden folder: never a compendium folder. */
	| { kind: 'refused'; reason: 'root' | 'outside-vault' | 'hidden' };

/** Classify a path that is ALREADY a resolved destination (no empty -> default step): an
 *  empty string here IS the vault root. This is the form the sync/migration services use. */
export function classifyDestinationPath(raw: string | null | undefined): CompendiumDestination {
	const segments: string[] = [];
	for (const segment of (raw ?? '').trim().split(/[\\/]+/)) {
		if (segment === '' || segment === '.') continue;
		if (segment === '..') {
			if (segments.length === 0) return { kind: 'refused', reason: 'outside-vault' };
			segments.pop();
			continue;
		}
		segments.push(segment);
	}
	if (segments.length === 0) return { kind: 'refused', reason: 'root' };
	// #273: checked after `..` is resolved, so `.obsidian/..` is the root and `a/.trash/../b` is `a/b`.
	if (segments.some((segment) => segment.startsWith('.'))) return { kind: 'refused', reason: 'hidden' };
	return { kind: 'folder', path: segments.join('/') };
}

/** The setting's raw value -> the folder to use (D1: blank means the default folder) or a
 *  refusal (D2). */
export function resolveCompendiumDestination(raw: string | null | undefined): CompendiumDestination {
	const value = (raw ?? '').trim();
	return classifyDestinationPath(value === '' ? DEFAULT_SETTINGS.compendiumDestinationDirectory : value);
}

/** The resolved folder path, or null when the setting is refused. For readers that only
 *  need "where do compendium-relative links point". */
export function compendiumFolderPath(raw: string | null | undefined): string | null {
	const destination = resolveCompendiumDestination(raw);
	return destination.kind === 'folder' ? destination.path : null;
}

/** True for a path that must never be a compendium root / trashed / migrated: the vault
 *  root itself (`''`, `/`, `.`, `./`, `//`, ...), anything outside the vault, or (#273) a
 *  folder whose name starts with a dot, or a folder inside one (`.obsidian`, `.trash/x`).
 *  The name predates #273: it answers "is this path refused", not only "is it the root". */
export function isVaultRootPath(path: string | null | undefined): boolean {
	return classifyDestinationPath(path).kind === 'refused';
}

/** A vault folder that is refused as a compendium folder (`isVaultRootPath`: the root, or #273 a dot-folder): by path, or the
 *  vault root by Obsidian's own `TFolder.isRoot()` (optional here so fakes without it are still judged by path). */
export function isVaultRootFolder(folder: { path: string; isRoot?: () => boolean }): boolean {
	return isVaultRootPath(folder.path) || (typeof folder.isRoot === 'function' && folder.isRoot());
}

/** The Notice shown when the Destination folder was changed while the "Existing compendium
 *  folder found" window or the migration window (its "Sync without moving", GH #278) was open:
 *  the window's answer is dropped, nothing is moved or synced. */
export const DESTINATION_CHANGED_NOTICE =
	'Draw Steel Elements: the Destination folder changed while that window was open, so nothing was ' +
	'moved or synced. Run Sync again.';

/** GH #278: the same for "Sync the compendium now" after a migration run. Files did move, so it speaks of the sync only. */
export const DESTINATION_CHANGED_AFTER_MOVE_NOTICE =
	'Draw Steel Elements: the Destination folder changed while that window was open, so the compendium was ' +
	'not synced. Run Sync again.';

/** The Notice shown when Sync / Migrate is refused because of the Destination folder. */
export const DESTINATION_REFUSED_NOTICE =
	"Draw Steel Elements: the Destination folder can't be the vault root, outside the vault, or a folder whose name starts " +
	"with a dot (such as Obsidian's settings folder or .trash). Choose a folder inside the vault in Settings → Draw Steel Elements → Compendium.";

/** #273 (SC-700): the Notice shown when Sync / Migrate is refused because the Destination folder, or a folder on its path, is an
 *  existing file (`Notes.md`). Without it the Sync downloaded the release and then failed with the raw `ENOTDIR` error, which
 *  names the full path on disk. */
export const destinationIsFileNotice = (path: string): string =>
	`Draw Steel Elements: "${path}" is a file, so it can't hold the compendium. ` +
	'Choose a folder in Settings → Draw Steel Elements → Compendium.';

/** SC-653: the Notice after "Move old compendium to trash" moved the folder: says where it went. The folder
 *  always goes to the vault's own `.trash` folder (never a permanent delete), whatever "Deleted files" says. */
export const folderTrashedNotice = (root: string): string =>
	`Draw Steel Elements: moved "${root}" to the ".trash" folder at the top of your vault.`;

/** SC-653 (review LOW-1): the Notice when the folder the "Existing compendium folder found" window described
 *  changed while the window was open (renamed, or no longer a compendium, or more files of yours in it). Nothing
 *  was moved or synced. */
export const FOLDER_CHANGED_NOTICE =
	'Draw Steel Elements: the folder changed while that window was open, so nothing was moved or synced. ' +
	'Run Sync again.';

/** #268: the same check, made again after the download and right before the folder is moved to the trash. */
export const FOLDER_CHANGED_IN_DOWNLOAD_NOTICE =
	'Draw Steel Elements: the folder changed while the compendium was downloading, so nothing was moved or synced. ' +
	'Run Sync again.';
