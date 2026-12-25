import { App, TFolder } from "obsidian";

/**
 * Lowercased folder path → every spelling of it that exists in the vault.
 *
 * Needed because macOS and Windows vaults are case-INSENSITIVE: `career/` and
 * `Career/` are one folder there and two here. Creating the second spelling fails (or
 * worse, silently resolves to the first), and two folders that differ only in letter case
 * break as soon as a vault is copied to such a disk. So a folder that already exists is
 * reused, whatever its letters (`resolveFolderCase`).
 */
export type FolderCaseIndex = Map<string, Set<string>>;

function indexFolder(index: FolderCaseIndex, folder: string): void {
	const key = folder.toLowerCase();
	const spellings = index.get(key);
	if (spellings === undefined) index.set(key, new Set([folder]));
	else spellings.add(folder);
}

/** Every folder of the vault, empty ones included, indexed by lowercased path. */
export function buildFolderCaseIndex(app: App): FolderCaseIndex {
	const vault = app.vault as unknown as {
		getAllLoadedFiles?: () => Array<{ path: string }>;
		getFiles?: () => Array<{ path: string }>;
	};
	const index: FolderCaseIndex = new Map();
	for (const entry of vault.getAllLoadedFiles?.() ?? vault.getFiles?.() ?? []) {
		const parts = entry.path.split("/").filter((part) => part !== ""); // the root folder's path is "/"
		if (!(entry instanceof TFolder)) parts.pop();
		let current = "";
		for (const part of parts) {
			current = current ? `${current}/${part}` : part;
			indexFolder(index, current);
		}
	}
	return index;
}

/**
 * GH #366 — where `vaultPath` (a FILE path) lives, or would be created. Creates nothing.
 * The one folder rule of the sync and the migration engine, folder by folder: the exact
 * spelling if that folder exists; otherwise an existing folder under the SAME parent that
 * differs only in letter case (several: the first in plain string order); otherwise the
 * spelling asked for. The file name is never changed. The folders of `root`, when given,
 * are taken exactly as written: only what is below it is resolved.
 */
export function resolveFolderCase(index: FolderCaseIndex, vaultPath: string, root = ""): string {
	const fixed = root !== "" && vaultPath.startsWith(`${root}/`) ? root : "";
	const parts = (fixed ? vaultPath.slice(fixed.length + 1) : vaultPath).split("/");
	const fileName = parts.pop() ?? "";
	let current = fixed;
	for (const part of parts) {
		const wanted = current ? `${current}/${part}` : part;
		const spellings = index.get(wanted.toLowerCase());
		if (spellings === undefined || spellings.has(wanted)) {
			current = wanted;
			continue;
		}
		const sameParent = [...spellings]
			.filter((folder) => folder.slice(0, Math.max(folder.lastIndexOf("/"), 0)) === current)
			.sort();
		current = sameParent[0] ?? wanted;
	}
	return current ? `${current}/${fileName}` : fileName;
}

/**
 * A relative path with its folder part lowercased and its file name as it is: equal for two
 * paths that differ only in the letter case of their folders.
 */
export function folderCaseKey(relative: string): string {
	const nameAt = relative.lastIndexOf("/") + 1;
	return relative.slice(0, nameAt).toLowerCase() + relative.slice(nameAt);
}

/**
 * Create every missing ancestor folder of `vaultPath` (a FILE path — the last segment
 * is not created), and return the path with each ancestor rewritten to the spelling
 * that exists in the vault. Shared by the compendium sync engine and the pre-7.0.0
 * migration engine.
 *
 * The "already exists" swallow is load-bearing, not defensive noise: two entries of
 * the same batch routinely race on the same parent folder, and Obsidian's
 * `createFolder` rejects rather than no-ops when it loses that race.
 *
 * Pass `caseIndex` (from `buildFolderCaseIndex`) to reuse existing spellings (see
 * `resolveFolderCase`, also for `root`); without it the path is created as written.
 */
export async function ensureParentFolders(
	app: App,
	vaultPath: string,
	caseIndex?: FolderCaseIndex,
	root?: string,
): Promise<string> {
	const target = caseIndex ? resolveFolderCase(caseIndex, vaultPath, root) : vaultPath;
	let current = "";
	for (const part of target.split("/").slice(0, -1)) {
		current = current ? `${current}/${part}` : part;
		if (app.vault.getAbstractFileByPath(current) === null) {
			try {
				await app.vault.createFolder(current);
			} catch (error: unknown) {
				const message = error instanceof Error ? error.message : String(error);
				if (!message.includes("already exists")) throw error;
			}
		}
		if (caseIndex) indexFolder(caseIndex, current);
	}
	return target;
}
