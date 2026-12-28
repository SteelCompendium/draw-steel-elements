import { App, TFile, normalizePath } from "obsidian";
import rawMigrationMap from "./migrationMap.json";
import { buildFolderCaseIndex, ensureParentFolders, folderCaseKey, resolveFolderCase } from "./vaultPaths";
import type { FolderCaseIndex } from "./vaultPaths";
import {
	CompendiumManifest, ManifestStore, MANIFEST_SCHEMA_VERSION, sha256Hex,
} from "./manifest";
import { COMPENDIUM_FORMAT, COMPENDIUM_SOURCE } from "./CompendiumSyncService";
import { MigrationStateStore, emptyMigrationState, setLanding, stateForOtherFolder } from "./migrationState";
import type { MigrationState } from "./migrationState";
import { isVaultRootPath } from "../model/CompendiumDestination";

/**
 * SC-125 — the pre-7.0.0 → 7.0.0 compendium migration.
 *
 * 7.0.0 moved the compendium from the retired `SteelCompendium/data-md-dse`
 * (`Rules/Careers/Disciple.md`) to `data-unified`'s md-dse tree
 * (`career/disciple.md`). Every path changed, so every `[[wikilink]]` a user wrote
 * into the compendium would break the moment the new tree lands.
 *
 * The fix is to MOVE the old files to their new paths before the sync writes
 * anything: `FileManager.renameFile` is Obsidian's own move, and Obsidian rewrites
 * every link that pointed at the moved file — in the user's own notes, by itself.
 * The plugin therefore never opens, parses or edits a user-authored note. The
 * normal sync then updates the moved files' CONTENT in place.
 *
 * THE ONE-SHOT PROPERTY, and why the flow guards it so hard: the migration is
 * impossible after a sync, and not because the old files vanish — they don't. It is
 * because the sync CREATES all ~3,000 destinations, so every planned rename then
 * finds its target occupied and is refused. Declining the offer, or stopping a run,
 * must therefore NOT fall through into a sync; see `MigrationStateStore`.
 *
 * Safety rules, all enforced below and all tested:
 *   - Nothing is ever deleted. Not the old files, not the old (now empty) folders,
 *     not anything unmapped. The complete list of vault mutations is: `renameFile`,
 *     creating the folders those renames need, `createBinary` for the pre-migration
 *     backup copies (into a folder OUTSIDE the compendium root, which nothing here
 *     ever reads or writes again), and — optionally — creating the report note. No
 *     existing file is ever written to, and nothing is ever removed.
 *   - A rename onto an existing path never happens; that pair is reported instead.
 *   - Files with no mapping are left exactly where they are and listed BY PATH. The exception: those already at a
 *     7.0.0 path (`MigrationPlan.alreadyInPlace`) are only counted.
 *   - Re-running is a no-op: an already-moved file is no longer at its old path.
 */

export const MIGRATION_MAP_SCHEMA_VERSION = 1 as const;

/** A map entry is `[newRelativePath]`, or `[newRelativePath, sha256Prefix]` when the
 *  old path was still present in the FINAL legacy release (see `modified` below). */
export type MigrationMapEntry = [string] | [string, string];

export interface MigrationMap {
	schemaVersion: number;
	oldSource: string;
	/** The last data-md-dse release; the one the shipped content hashes come from. */
	oldFinalRelease: string;
	oldReleasesCovered: number;
	newSource: string;
	newFormat: string;
	newLocale: string;
	newSnapshot: string;
	/** The PUBLISHED data-unified release every destination was verified against. */
	newRelease: string;
	counts: Record<string, number>;
	paths: Record<string, MigrationMapEntry>;
}

/**
 * LAZY, and deliberately so (review L3).
 *
 * `migrationMap.json` is ~390 KiB. Imported as data it would be parsed at plugin load
 * — a measured ~6.7 ms and ~0.7 MB retained on EVERY startup, forever, for a feature
 * that runs at most once in a vault's life. `esbuild.config.mjs` swaps this import for
 * the raw TEXT (see `migrationMapTextPlugin` there), and the parse happens on first
 * use, which for almost every user is never.
 *
 * Jest resolves the same import through ts-jest's `resolveJsonModule`, so it arrives
 * already parsed — hence the `typeof` check rather than an unconditional `JSON.parse`.
 * Both shapes are correct; only the bundle pays the deferral.
 */
const migrationMapSource: unknown = rawMigrationMap;
let parsedMigrationMap: MigrationMap | null = null;

export function migrationMap(): MigrationMap {
	if (parsedMigrationMap === null) {
		parsedMigrationMap = (typeof migrationMapSource === "string"
			? JSON.parse(migrationMapSource)
			: migrationMapSource) as MigrationMap;
	}
	return parsedMigrationMap;
}

/**
 * How many files at exact legacy compendium paths it takes to call a folder "a
 * pre-7.0.0 compendium". The smallest data-md-dse release ever published had >2,400
 * of them, so a real legacy install clears this by two orders of magnitude, while a
 * homebrew folder would have to independently place twenty files at paths like
 * `Rules/Careers/Disciple.md` to trip it. Deliberately not 1: a single coincidence
 * must not be able to prompt anybody.
 */
export const LEGACY_DETECTION_THRESHOLD = 20;

/** Renames between manifest/state checkpoints. A crash costs at most this many
 *  files' bookkeeping, and the next run converges the rest anyway (H1). */
export const CHECKPOINT_INTERVAL = 200;

export interface LegacyDetection {
	root: string;
	/** Every file (not just markdown) currently under the compendium root. */
	filesInRoot: number;
	/** Of those, how many sit at a path this map knows as a pre-7.0.0 path. */
	legacyPaths: number;
	/** Of those, how many already sit at a 7.0.0 path (a finished/partial migration). */
	newLayoutPaths: number;
	isLegacyLayout: boolean;
}

/**
 * SC-653 — what the first-sync windows need to know about a folder that already holds files: how many, and whether it
 * looks like a compendium (so that moving it to the trash is a fair thing to offer). See `assessFolder`.
 */
export interface FolderAssessment {
	root: string;
	/** Every file (not just markdown) currently under the folder. 0 means the folder is empty, whatever empty folders it holds. */
	filesInRoot: number;
	/** Of those, how many look like compendium files: at a known pre-7.0.0 or 7.0.0 path, or naming their own path in their frontmatter. */
	compendiumFiles: number;
	/** `compendiumFiles >= LEGACY_DETECTION_THRESHOLD`. The only case in which the window offers to trash the folder. */
	looksLikeCompendium: boolean;
}

export interface PlannedRename {
	fromPath: string;
	/** Where the file will really be: `newRelative` under the compendium folder, in the spelling of the folders that exist (GH #366). */
	toPath: string;
	oldRelative: string;
	newRelative: string;
	/**
	 * `true` — the file's content differs from the final legacy release, so either
	 * you edited it or you were on an older compendium release. `false` — byte-
	 * identical to the final release. `null` — unknowable: the map has no hash for
	 * this path because it only ever existed in an older release.
	 *
	 * Purely informational. It changes what the summary SAYS, never what the engine
	 * DOES: every mapped file is moved, edited or not.
	 */
	modified: boolean | null;
}

export interface BlockedRename {
	fromPath: string;
	toPath: string;
}

export interface MigrationPlan {
	root: string;
	detection: LegacyDetection;
	renames: PlannedRename[];
	/** Mapped, but something already occupies the destination — left in place. */
	blocked: BlockedRename[];
	/** Under the root with no mapping at all — left in place. */
	unmapped: string[];
	/**
	 * GH #353: under the root and already at a 7.0.0 path the map moves something to — typically moved by an earlier,
	 * stopped run. Counted so that they are not listed as files with no counterpart; it changes what the user is told,
	 * never what is moved or adopted. The folder part is matched ignoring letter case, because the engine reuses an
	 * existing folder's spelling (`resolveFolderCase`); the file name must match exactly (`Movement/Burrow.md` is an
	 * old page with no counterpart, `movement/burrow.md` a 7.0.0 path).
	 */
	alreadyInPlace: string[];
	/** Files that will be copied to `backupFolder` before anything moves. */
	backupCount: number;
	/** Where those copies will go. Shown in the preview; re-resolved at execute time
	 *  so an existing folder is never written into. */
	backupFolder: string;
}

/** GH #274: Obsidian's "Automatically update internal links" setting as read: true or false, or null when it
 *  cannot be read. */
export type LinksSetting = boolean | null;

/** GH #274, #339: what can be said about the user's links when the setting was not known to be on at the start of
 *  the move: off (false) or unreadable (null). The window's summary and the report note both use it. */
export function linksSentence(linksAutomatic: false | null): string {
	if (linksAutomatic === null) {
		return `Where another note links to a moved file, Obsidian updated those links if ` +
			`"Automatically update internal links" was on, or if it was off and you told it to; a link it did not ` +
			`update may no longer work.`;
	}
	return `"Automatically update internal links" was off when the move started, so where another note links to a ` +
		`moved file, Obsidian updated those links only if you told it to; a link it did not update may no longer work.`;
}

export interface MigrationReport {
	root: string;
	/** The legacy release the map's content hashes describe. */
	mapRelease: string;
	migrated: PlannedRename[];
	/** Migrated, but the content did not match the final legacy release. */
	migratedModified: PlannedRename[];
	blocked: BlockedRename[];
	failed: Array<{ fromPath: string; toPath: string; error: string }>;
	unmapped: string[];
	/** GH #353: `MigrationPlan.alreadyInPlace` of the plan that ran. A count in the summary and the note, not a list. */
	alreadyInPlace: string[];
	/** True when `shouldAbort()` stopped the run before the plan was exhausted. */
	aborted: boolean;
	/** Planned renames not attempted because the run was aborted. */
	remaining: number;
	/** Vault path of the written report note, when one was written (review H3). */
	reportNotePath: string | null;
	/** Copies taken before anything moved. Empty when nothing needed one. */
	backedUp: Array<{ fromPath: string; backupPath: string }>;
	/** The folder those copies went into, or null when no backup was needed. */
	backupFolder: string | null;
	/** The links setting as it was when the move started (#339). */
	linksAutomatic: LinksSetting;
	/** This run continued an unfinished one in the same folder, whose moves are not in this report (#339). */
	continuesStoppedRun: boolean;
}

export type MigrationPhase = "backup" | "move";

export interface ExecuteOptions {
	onProgress?: (done: number, total: number, phase?: MigrationPhase) => void;
	/** Polled between files; returning true stops after the file in flight. */
	shouldAbort?: () => boolean;
	/** Write the per-path report note into the vault (review H3). Default true. */
	writeReportNote?: boolean;
	/** The links setting as read when the move started (#339; the engine never reads it). Omitted counts as null. */
	linksAutomatic?: LinksSetting;
}

/** Total renames a fully-executed plan performs — the headline dry-run number. */
export const planSize = (plan: MigrationPlan): number => plan.renames.length;

const UNSAFE_PATH = /(^[\\/])|(^[a-zA-Z]:[\\/])|(^|\/)\.\.(\/|$)/;

/** SC-643 (D3): thrown by the planning/execution entry points when handed a refused root: the vault root, outside the vault, or
 *  (#273) a folder whose name starts with a dot (`isVaultRootPath`). */
const VAULT_ROOT_MIGRATION_ERROR =
	"the compendium folder can't be the vault root, outside the vault, or a folder whose name starts with a dot " +
	"(set a Destination folder in the plugin settings)";

/** SC-706: two folder settings that name the same folder (a stored root may be absent or malformed). */
function sameFolder(a: unknown, b: string): boolean {
	return typeof a === "string" && normalizePath(a) === normalizePath(b);
}

/**
 * Where copies of the user's edited compendium files go before anything is moved.
 *
 * A SIBLING of the compendium root, never a child: anything inside the root is a path
 * the sync engine walks, and it would report every backup file as unmanaged content
 * squatting on the compendium. Outside, it is an ordinary folder of the user's own
 * that nothing in this plugin ever reads, writes again, or deletes.
 */
export function backupFolderName(root: string): string {
	const trimmed = normalizePath(root).replace(/\/+$/, "");
	const base = trimmed === "" || trimmed === "/" ? "Compendium" : trimmed;
	return `${base} backup (pre-7.0.0)`;
}

/**
 * Structural validation of a migration map. Returns a list of problems, empty when
 * the map is sound. Run over the SHIPPED map by the test suite, so a regenerated map
 * that broke an invariant fails the build rather than the user's vault.
 *
 * The invariants are the ones the engine's safety story rests on:
 *   - no path can escape the compendium root (absolute, drive-prefixed, or `..`);
 *   - no entry renames a file onto itself;
 *   - nothing is unsafe on a CASE-INSENSITIVE filesystem (review M3): no case-only
 *     rename, and no two destinations whose folder chains differ only by case — on
 *     macOS/Windows the first is a move onto itself and the second silently splits
 *     one folder into two spellings that only one of them can win;
 *   - the hashed subset (the files a final-release vault actually holds) is
 *     INJECTIVE — two of them mapping to one destination would make the outcome
 *     depend on iteration order;
 *   - a hash, when present, is a lowercase hex prefix.
 */
export function validateMigrationMap(map: MigrationMap): string[] {
	const problems: string[] = [];
	if (map.schemaVersion !== MIGRATION_MAP_SCHEMA_VERSION) {
		problems.push(`schemaVersion is ${String(map.schemaVersion)}, expected ${MIGRATION_MAP_SCHEMA_VERSION}`);
	}
	const hashedTargets = new Map<string, string>();
	const folderCase = new Map<string, string>();
	for (const [oldPath, entry] of Object.entries(map.paths)) {
		if (!Array.isArray(entry) || entry.length < 1 || entry.length > 2) {
			problems.push(`${oldPath}: entry must be [newPath] or [newPath, hash]`);
			continue;
		}
		const [newPath, hash] = entry;
		if (typeof newPath !== "string" || newPath === "") problems.push(`${oldPath}: empty destination`);
		if (UNSAFE_PATH.test(oldPath)) problems.push(`${oldPath}: unsafe source path`);
		if (UNSAFE_PATH.test(newPath)) problems.push(`${oldPath}: unsafe destination "${newPath}"`);
		if (oldPath === newPath) problems.push(`${oldPath}: maps to itself`);
		if (oldPath !== newPath && oldPath.toLowerCase() === newPath.toLowerCase()) {
			problems.push(`${oldPath}: case-only rename to "${newPath}" (a no-op on macOS/Windows)`);
		}
		if (!oldPath.endsWith(".md")) problems.push(`${oldPath}: source is not markdown`);
		if (!newPath.endsWith(".md")) problems.push(`${oldPath}: destination "${newPath}" is not markdown`);
		const folder = newPath.split("/").slice(0, -1).join("/");
		if (folder !== "") {
			const owner = folderCase.get(folder.toLowerCase());
			if (owner === undefined) folderCase.set(folder.toLowerCase(), folder);
			else if (owner !== folder) {
				problems.push(`${oldPath}: destination folder "${folder}" clashes by case with "${owner}"`);
			}
		}
		if (hash !== undefined) {
			if (!/^[0-9a-f]{8,64}$/.test(hash)) problems.push(`${oldPath}: bad hash "${hash}"`);
			const clash = hashedTargets.get(newPath);
			if (clash !== undefined) {
				problems.push(`${newPath}: two final-release paths map here ("${clash}" and "${oldPath}")`);
			} else {
				hashedTargets.set(newPath, oldPath);
			}
		}
	}
	return problems;
}

export class CompendiumMigrationService {
	private mapOverride: MigrationMap | undefined;

	constructor(
		private app: App,
		private manifestStore: ManifestStore,
		private stateStore: MigrationStateStore,
		map?: MigrationMap,
	) {
		this.mapOverride = map;
	}

	/**
	 * Resolved on FIRST USE, never in the constructor (review round 2, L3).
	 *
	 * `onload()` constructs this service unconditionally, so `map ?? migrationMap()`
	 * in the constructor only moved the ~390 KiB parse from module-evaluation to
	 * plugin-load — still every single launch, for a feature that runs at most once in
	 * a vault's lifetime. Behind a getter, a vault that has already migrated (or never
	 * needs to) never parses it at all: `reconcile()` returns before touching the map
	 * when there is no migration state, and `detect()` is only reached inside the
	 * trigger branch.
	 */
	private get map(): MigrationMap {
		if (this.mapOverride === undefined) this.mapOverride = migrationMap();
		return this.mapOverride;
	}

	// -- state ---------------------------------------------------------------

	public async state(): Promise<MigrationState | null> {
		return this.stateStore.load();
	}

	/** The offer is still owed: the user declined it, or a run stopped mid-way. */
	public async isPending(): Promise<boolean> {
		const state = await this.stateStore.load();
		return state !== null && (state.declined || state.incomplete);
	}

	/**
	 * Read-modify-write, and deliberately not guarded against a concurrent
	 * `execute()` finishing at the same moment (review round 2, item 7).
	 *
	 * The two cannot legitimately overlap — the dialog only declines from a screen
	 * where no run has started, and a dismissal *during* a run reports the run's own
	 * outcome instead of declining. If they somehow raced, `execute`'s `finally`
	 * re-reads the state before writing and its result deliberately WINS: a run that
	 * actually finished is newer, better information than a decline that arrived while
	 * it was finishing. The worst case is one lost `declined: true`, which costs a
	 * re-offer that the completed run had made unnecessary anyway.
	 */
	public async markDeclined(root: string): Promise<void> {
		if (isVaultRootPath(root)) return; // SC-643 (D3): the vault root is never a migration root
		const state = (await this.stateStore.load()) ?? emptyMigrationState(root);
		state.declined = true;
		await this.stateStore.save(state);
	}

	/** Nothing left to migrate — stop re-offering. */
	public async markSettled(root: string): Promise<void> {
		if (isVaultRootPath(root)) return; // SC-643 (D3)
		const state = await this.stateStore.load();
		if (state === null) return;
		if (!state.declined && !state.incomplete) return;
		// SC-706: a state recorded for ANOTHER folder (the Destination changed since) describes that folder's
		// moves. Settling this folder starts it with an empty `migrated`: under the new root, the old list
		// would let the next reconcile claim, as moved by the plugin, whatever the user keeps at those paths here.
		// GH #277: the old paths go to `movedElsewhere`, which nothing is claimed from.
		if (!sameFolder(state.root, root)) {
			await this.stateStore.save(stateForOtherFolder(state, root));
			return;
		}
		state.declined = false;
		state.incomplete = false;
		await this.stateStore.save(state);
	}

	/**
	 * SC-710 — a real Sync is about to save its manifest: forget every path the migration moved. From now on the manifest
	 * alone says what the plugin manages, exactly as in a vault that never migrated (owner ruling D1). Without this the
	 * sync-start `reconcile` re-adopts, at the user's bytes, a moved note that Sync stopped managing (an edited note a
	 * release removed, or the user's own note later written at that path) and the same Sync trashes or overwrites it.
	 * Only the record of moves is cleared (`migrated`, `movedElsewhere`, `landed`, `pending`): `root`, `declined` and
	 * `incomplete` (the offer) are untouched. A later migration run records its own moves from an empty list. Throws when
	 * the state cannot be written (the Sync then saves nothing).
	 */
	public async forgetMovedPaths(): Promise<void> {
		const state = await this.stateStore.load();
		if (state === null || (state.migrated.length === 0 && state.landed === undefined && state.movedElsewhere === undefined
			&& Object.keys(state.pending ?? {}).length === 0)) return;
		state.migrated = [];
		delete state.landed;
		delete state.movedElsewhere;
		state.pending = {};
		await this.stateStore.save(state);
	}

	/** GH #277: the paths moved since the last real Sync (or claimed for a move by a run that stopped), in this record's folder
	 *  or an earlier one. The manifest of the folder a file was moved in records it at the bytes it had then. */
	public async movedPaths(): Promise<readonly string[]> {
		const state = await this.stateStore.load();
		return [...(state?.migrated ?? []), ...(state?.movedElsewhere ?? [])];
	}

	// -- detection -----------------------------------------------------------

	/** Cheap, synchronous, no file reads — safe to call on every sync. */
	public detect(root: string): LegacyDetection {
		// SC-643 (D3): the vault root is never scanned as a compendium — nothing is "legacy" there.
		if (isVaultRootPath(root)) {
			return { root, filesInRoot: 0, legacyPaths: 0, newLayoutPaths: 0, isLegacyLayout: false };
		}
		const prefix = `${normalizePath(root)}/`;
		const targets = new Set(Object.values(this.map.paths).map((entry) => entry[0]));
		let filesInRoot = 0;
		let legacyPaths = 0;
		let newLayoutPaths = 0;
		for (const file of this.filesUnder(prefix)) {
			filesInRoot++;
			const relative = file.path.slice(prefix.length);
			if (this.map.paths[relative] !== undefined) legacyPaths++;
			else if (targets.has(relative)) newLayoutPaths++;
		}
		return {
			root,
			filesInRoot,
			legacyPaths,
			newLayoutPaths,
			isLegacyLayout: legacyPaths >= LEGACY_DETECTION_THRESHOLD,
		};
	}

	/**
	 * SC-653 — does this folder look like a compendium? A compendium file is one at a path `detect()` counts
	 * (`legacyPaths` + `newLayoutPaths`, relative to `root`), or one whose frontmatter `file_dpath` + `file_basename`
	 * spell the path it sits at (data-unified writes them on 3092 of its 3093 files: the path map alone leaves most of
	 * a 7.0.0 tree uncounted, which would make "N of them are not compendium files" wrong). At least
	 * LEGACY_DETECTION_THRESHOLD of them make a compendium: the same 20 as the SC-125 migration check.
	 *
	 * Synchronous (the metadata cache is in memory). A file the cache has nothing for yet, or whose frontmatter does not
	 * name this exact path, counts by its path alone: that errs toward fewer hits, which means no trash offer. A user
	 * note that merely shares a basename with a compendium file is not counted, because its folder part must match too.
	 */
	public assessFolder(root: string): FolderAssessment {
		if (isVaultRootPath(root)) return { root, filesInRoot: 0, compendiumFiles: 0, looksLikeCompendium: false };
		const prefix = `${normalizePath(root)}/`;
		const targets = new Set(Object.values(this.map.paths).map((entry) => entry[0]));
		let filesInRoot = 0;
		let compendiumFiles = 0;
		for (const file of this.filesUnder(prefix)) {
			filesInRoot++;
			const relative = file.path.slice(prefix.length);
			if (this.map.paths[relative] !== undefined || targets.has(relative) || this.namesItsOwnPath(file, relative)) compendiumFiles++;
		}
		return { root, filesInRoot, compendiumFiles, looksLikeCompendium: compendiumFiles >= LEGACY_DETECTION_THRESHOLD };
	}

	/** Frontmatter `file_dpath` + `file_basename` spell exactly where this note sits (relative to the compendium root). */
	private namesItsOwnPath(file: TFile, relative: string): boolean {
		if (!relative.endsWith(".md")) return false;
		const frontmatter = this.app.metadataCache?.getFileCache(file)?.frontmatter;
		const dpath: unknown = frontmatter?.file_dpath;
		const basename: unknown = frontmatter?.file_basename;
		if (typeof dpath !== "string" || typeof basename !== "string" || basename === "") return false;
		return relative === `${dpath === "" ? "" : `${dpath}/`}${basename}.md`;
	}

	// -- planning ------------------------------------------------------------

	/**
	 * The dry run. Reads every mapped file once to classify it as pristine or
	 * modified; performs no writes and mutates nothing. `onProgress` exists because
	 * that is ~2,000 reads on a real legacy install (review L2).
	 */
	public async plan(
		root: string,
		onProgress?: (done: number, total: number) => void,
	): Promise<MigrationPlan> {
		// SC-643 (D3): the vault root is never the migration root — every file in the vault
		// would be planned for a move.
		if (isVaultRootPath(root)) throw new Error(VAULT_ROOT_MIGRATION_ERROR);
		const normalizedRoot = normalizePath(root);
		const prefix = `${normalizedRoot}/`;
		const detection = this.detect(root);
		const renames: PlannedRename[] = [];
		const blocked: BlockedRename[] = [];
		const unmapped: string[] = [];
		const alreadyInPlace: string[] = [];
		const targets = new Set(Object.values(this.map.paths).map((entry) => folderCaseKey(entry[0])));

		const caseIndex = buildFolderCaseIndex(this.app);

		// Deterministic order: the plan a user previews is the plan that runs, and the
		// winner of any destination contest is stable rather than walk-order luck.
		const files = this.filesUnder(prefix).sort((a, b) => (a.path < b.path ? -1 : 1));
		const claimed = new Set<string>();
		let done = 0;
		for (const file of files) {
			done++;
			if (done % 100 === 0) onProgress?.(done, files.length);
			const oldRelative = file.path.slice(prefix.length);
			const entry = this.map.paths[oldRelative];
			if (entry === undefined) {
				(targets.has(folderCaseKey(oldRelative)) ? alreadyInPlace : unmapped).push(file.path);
				continue;
			}
			const [newRelative, expectedHash] = entry;
			// GH #366: where the move will really land, which is what can be occupied or claimed
			const toPath = resolveFolderCase(caseIndex, normalizePath(`${normalizedRoot}/${newRelative}`), normalizedRoot);
			if (toPath === file.path) { // already where it belongs
				alreadyInPlace.push(file.path);
				continue;
			}
			// Occupied in the vault, or already claimed by an earlier file in this same
			// plan (a transitional release can hold two spellings of one entity).
			if (claimed.has(toPath) || this.app.vault.getAbstractFileByPath(toPath) !== null) {
				blocked.push({ fromPath: file.path, toPath });
				continue;
			}
			claimed.add(toPath);
			renames.push({
				fromPath: file.path,
				toPath,
				oldRelative,
				newRelative,
				modified: expectedHash === undefined
					? null
					: (await sha256Hex(await this.app.vault.readBinary(file))).slice(0, expectedHash.length)
						!== expectedHash,
			});
		}
		onProgress?.(files.length, files.length);
		// Scott's approval condition: anything we cannot prove is untouched gets copied
		// out before it is moved. `modified === false` means byte-identical to the final
		// legacy release, so the copy would protect nothing; `true` is an edit we can see,
		// and `null` is a file from a retired release the shipped hashes cannot speak for —
		// "unknown" is backed up, because the point of a backup is the case you cannot check.
		const backupCount = renames.filter((rename) => rename.modified !== false).length;
		return {
			root, detection, renames, blocked, unmapped, alreadyInPlace,
			backupCount,
			// The REAL folder, disambiguated here rather than only at execute time — the
			// preview is the screen this whole feature is about, and a user who already
			// has a backup from an earlier run must not be shown a name their copies will
			// not go to. `execute()` still re-resolves as a fallback, in case a folder of
			// that name appears between the preview and the confirmation.
			backupFolder: await this.resolveBackupFolder(root),
		};
	}

	// -- execution -----------------------------------------------------------

	/**
	 * Execute a plan. Every mapped file is moved with `FileManager.renameFile` so
	 * Obsidian rewrites the user's links; the destination is re-checked immediately
	 * before each move (the vault can change under a long run), and a failure on one
	 * file never stops the others.
	 *
	 * Bookkeeping is WRITE-AHEAD, because the failure that matters is not an orderly
	 * abort but the process dying (review H1, round 2). A `finally` does not run when
	 * Obsidian is force-quit, so anything recorded only at the end — or only at a
	 * checkpoint AFTER the work — has a window in which moved files exist that nothing
	 * knows about. Two rules close it:
	 *
	 *   1. `incomplete: true` is persisted BEFORE the first rename and cleared in the
	 *      `finally`. Death at any point therefore leaves it set on disk, so the next
	 *      sync re-offers the migration instead of silently syncing — which would
	 *      create the remaining destinations and shut the door for good.
	 *   2. Each window of destinations is recorded BEFORE its renames happen — windows
	 *      tiled by PLAN INDEX (`[0, 200)`, `[200, 400)`, …), claimed at the top of the
	 *      first iteration that needs them. Indexing by plan position rather than by
	 *      successful-rename count is load-bearing — see the comment on `nextWindowStart`.
	 *
	 * A claim written ahead is only safe while nothing moved if it is taken back (GH #366):
	 * `reconcile()` adopts whatever sits at a claimed path, and the next sync overwrites it,
	 * so a claim for a file that never arrived would claim the user's own file written there
	 * later. So the record keeps only paths that this or an earlier run really moved
	 * (`keepMovedOnly`: before each mid-run adoption, and however the run ends), and a claim
	 * is dropped at once when its move is given up; a file already gone when its window is
	 * recorded gets no claim. For process death, `pending` names the old file of each claim of
	 * the current window: `reconcile()` drops a claim whose old file is still there. A record
	 * without `pending` was written by an older version, which took nothing back: there every
	 * old path of a claimed page counts.
	 *
	 * `reconcile()` also runs first, so a previous interrupted run's files are adopted
	 * before this one adds to them.
	 */
	public async execute(plan: MigrationPlan, options: ExecuteOptions = {}): Promise<MigrationReport> {
		if (isVaultRootPath(plan.root)) throw new Error(VAULT_ROOT_MIGRATION_ERROR); // SC-643 (D3)
		const report: MigrationReport = {
			root: plan.root,
			mapRelease: this.map.oldFinalRelease,
			migrated: [],
			migratedModified: [],
			blocked: [...plan.blocked],
			failed: [],
			unmapped: [...plan.unmapped],
			alreadyInPlace: [...plan.alreadyInPlace],
			aborted: false,
			remaining: 0,
			reportNotePath: null,
			backedUp: [],
			backupFolder: null,
			linksAutomatic: options.linksAutomatic ?? null,
			continuesStoppedRun: false,
		};

		// SC-706: the stored state describes the folder it was written for. A run into a DIFFERENT folder
		// (the Destination was changed) starts with an empty `migrated`: carrying the other folder's moved paths
		// over in it would let this run claim, as its own moves, whatever the user keeps at those paths here.
		// GH #277: they go to `movedElsewhere`, which nothing is claimed from.
		const stored = await this.stateStore.load();
		if (stored !== null && !sameFolder(stored.root, plan.root)) {
			await this.stateStore.save(stateForOtherFolder(stored, plan.root));
		}
		// #339: read before this run sets `incomplete` itself.
		report.continuesStoppedRun = stored !== null && sameFolder(stored.root, plan.root) && stored.incomplete;
		// Self-heal anything a previous, interrupted run moved but never recorded.
		await this.reconcile(plan.root, true);
		const state = (await this.stateStore.load()) ?? emptyMigrationState(plan.root);
		state.root = plan.root;
		const caseIndex: FolderCaseIndex = buildFolderCaseIndex(this.app);
		const root = normalizePath(plan.root);
		/** GH #366: where this file will land, by the folders that exist now. */
		const landingOf = (rename: PlannedRename): string =>
			resolveFolderCase(caseIndex, normalizePath(`${root}/${rename.newRelative}`), root);
		/** Record a landing path that is not the map's own, so that `reconcile` finds the file. True when the record changed. */
		const noteLanding = (newRelative: string, target: string): boolean => {
			const relative = target.slice(root.length + 1);
			return setLanding(state, newRelative, relative === newRelative ? undefined : relative);
		};
		// every claim this run has seen: the merge with the state on disk, at the end, brings none of them back
		const recorded = new Set(state.migrated);
		// The paths really moved. What earlier runs moved is in this folder's manifest by now (the reconcile above);
		// a manifest written for another folder says nothing about this one.
		const manifest = await this.manifestStore.load();
		const moved = new Set(manifest !== null && sameFolder(manifest.root, plan.root) ? Object.keys(manifest.files) : []);
		/** Take back every claim for a file no run has moved. */
		const keepMovedOnly = (): void => {
			state.migrated = state.migrated.filter((relative) => moved.has(relative));
			for (const relative of Object.keys(state.landed ?? {})) {
				if (!moved.has(relative)) setLanding(state, relative, undefined);
			}
			state.pending = {}; // empty, not absent: absent marks a record an older version wrote
		};
		keepMovedOnly();
		// Windows are tiled by PLAN INDEX — [0, 200), [200, 400), … — never by a count of
		// successful renames (review C3). A window can contain entries that produce no
		// rename at all (a refused move, an occupied destination, a source that vanished
		// between plan and execute), and counting successes slid the checkpoint past the
		// window boundary, leaving the indices in between claimed by nobody. Those files
		// moved and were never recorded — on a run that reported success.
		let nextWindowStart = CHECKPOINT_INTERVAL;

		/** Write-ahead: claim a window of destinations BEFORE moving anything into them. */
		const recordWindow = (from: number): void => {
			const claimed = new Set(state.migrated);
			const pending: Record<string, string> = {};
			for (const rename of plan.renames.slice(from, from + CHECKPOINT_INTERVAL)) {
				// nothing there to move, so nothing to claim: what turns up at its new path later is not this run's
				if (!(this.app.vault.getAbstractFileByPath(rename.fromPath) instanceof TFile)) continue;
				noteLanding(rename.newRelative, landingOf(rename));
				pending[rename.newRelative] = rename.oldRelative;
				recorded.add(rename.newRelative);
				if (!claimed.has(rename.newRelative)) state.migrated.push(rename.newRelative);
			}
			state.pending = pending;
		};
		// Bookkeeping must never take the run down with it — the moves are the point,
		// and a failed write leaves `incomplete` set, which is the safe direction.
		const persist = async (): Promise<void> => {
			try {
				await this.stateStore.save(state);
			} catch (error) {
				console.warn("Draw Steel Elements: could not record migration progress.", error);
			}
		};
		// GH #366: a run that had moves to make writes a manifest even when it made none, as it always has
		const adopt = async (): Promise<void> => {
			try {
				await this.reconcile(plan.root, true, plan.renames.length > 0);
			} catch (error) {
				console.warn("Draw Steel Elements: could not update the compendium manifest.", error);
			}
		};

		/** This entry will not be moved: take its claim back now, so that a process death cannot leave it. */
		const withdraw = async (rename: PlannedRename): Promise<void> => {
			if (moved.has(rename.newRelative)) return;
			state.migrated = state.migrated.filter((relative) => relative !== rename.newRelative);
			setLanding(state, rename.newRelative, undefined);
			delete state.pending?.[rename.newRelative];
			await persist();
		};

		if (plan.renames.length > 0) {
			state.incomplete = true; // survives a force-quit; cleared in the finally below
			recordWindow(0);
			await persist();
		}

		// -- PHASE 0: back up anything we cannot prove is untouched ---------------
		//
		// Before a single file moves. Write-ahead, like the rest of this engine: if the
		// run dies part-way through the copying, nothing has been moved yet and the next
		// run simply computes the backup again. Doing it the other way round — move,
		// then copy — would leave a window where a file is already at its new path with
		// no copy of the version the user actually edited.
		//
		// A file we could not copy is NOT moved. Backing it up is the only reason it is
		// safe to hand it to a sync that will overwrite it, so a failed copy costs the
		// rename, not the content.
		const needsBackup = plan.renames.filter((rename) => rename.modified !== false);
		const backupFailed = new Set<string>();
		let moving = false; // still false when a run throws during the backup: every move is then still owed
		const backUp = async (): Promise<void> => {
			if (needsBackup.length === 0) return;
			// Prefer the name the user was shown; only re-resolve if something claimed it
			// between the preview and now.
			const folder = this.app.vault.getAbstractFileByPath(plan.backupFolder) === null
				? plan.backupFolder
				: await this.resolveBackupFolder(plan.root);
			report.backupFolder = folder;
			for (let index = 0; index < needsBackup.length; index++) {
				if (options.shouldAbort?.() === true) {
					report.aborted = true;
					report.remaining = plan.renames.length;
					break;
				}
				const rename = needsBackup[index];
				const backupPath = normalizePath(`${folder}/${rename.oldRelative}`);
				try {
					const file = this.app.vault.getAbstractFileByPath(rename.fromPath);
					if (!(file instanceof TFile)) continue; // gone since the plan — nothing to copy
					const bytes = await this.app.vault.readBinary(file);
					const target = await ensureParentFolders(this.app, backupPath, caseIndex);
					await this.app.vault.createBinary(target, bytes);
					report.backedUp.push({ fromPath: rename.fromPath, backupPath: target });
				} catch (error: unknown) {
					backupFailed.add(rename.fromPath);
					report.failed.push({
						fromPath: rename.fromPath,
						toPath: rename.toPath,
						error: `not moved — could not back it up first: `
							+ (error instanceof Error ? error.message : String(error)),
					});
				}
				options.onProgress?.(index + 1, needsBackup.length, "backup");
			}
		};

		try {
			await backUp();
			moving = true;
			for (let index = 0; index < plan.renames.length && !report.aborted; index++) {
				if (options.shouldAbort?.() === true) {
					report.aborted = true;
					report.remaining = plan.renames.length - index;
					break;
				}
				// Claim this entry's window BEFORE doing its work — that is the whole of the
				// write-ahead invariant. At the top of the body rather than the bottom so no
				// `continue` below can skip it, and a `while` so a stretch of entries that
				// produce no renames can never leave the claim lagging behind the work.
				while (index >= nextWindowStart) {
					keepMovedOnly();
					await persist();
					await adopt();
					recordWindow(nextWindowStart);
					nextWindowStart += CHECKPOINT_INTERVAL;
					await persist();
				}
				const rename = plan.renames[index];
				// L1: progress must advance on EVERY entry, including the ones that skip —
				// otherwise a run that skips a stretch looks hung.
				const tick = () => options.onProgress?.(index + 1, plan.renames.length, "move");
				if (backupFailed.has(rename.fromPath)) {
					await withdraw(rename);
					tick(); // already reported as failed by phase 0 — never move an unbacked file
					continue;
				}
				const file = this.app.vault.getAbstractFileByPath(rename.fromPath);
				if (!(file instanceof TFile)) {
					await withdraw(rename);
					tick();
					continue; // vanished or already moved — nothing to do
				}
				// the folders can have changed since the preview
				const target = landingOf(rename);
				if (this.app.vault.getAbstractFileByPath(target) !== null) {
					report.blocked.push({ fromPath: rename.fromPath, toPath: target });
					// what sits there was not moved by this run
					await withdraw(rename);
					tick();
					continue;
				}
				// write-ahead: the record must name this move, and the path it will really use, before it happens
				const unclaimed = !state.migrated.includes(rename.newRelative); // its file was not there when the window was recorded
				if (unclaimed) {
					recorded.add(rename.newRelative);
					state.migrated.push(rename.newRelative);
					state.pending = { ...state.pending, [rename.newRelative]: rename.oldRelative };
				}
				if (noteLanding(rename.newRelative, target) || unclaimed) await persist();
				try {
					await ensureParentFolders(this.app, target, caseIndex, root);
					await this.app.fileManager.renameFile(file, target);
					moved.add(rename.newRelative);
					const done = { ...rename, toPath: target };
					report.migrated.push(done);
					if (rename.modified === true) report.migratedModified.push(done);
				} catch (error: unknown) {
					// Obsidian can throw after the move (while it updates links): the file then left its old path and is at
					// the new one. Otherwise nothing of ours is there, now or later.
					if (this.app.vault.getAbstractFileByPath(rename.fromPath) === null
						&& this.app.vault.getAbstractFileByPath(target) instanceof TFile) moved.add(rename.newRelative);
					else await withdraw(rename);
					report.failed.push({
						fromPath: rename.fromPath,
						toPath: target,
						error: error instanceof Error ? error.message : String(error),
					});
				}
				tick();
			}
		} finally {
			// Runs on an orderly abort, on an unexpected throw, and on the happy path.
			// It does NOT run on process death — which is exactly why `incomplete` was
			// set before the loop rather than here.
			//
			// Re-read first so a `markDeclined` that landed mid-run isn't silently lost
			// from the record; this run's own outcome still wins for the two flags,
			// because a run that finished is newer information than a decline that
			// arrived while it was finishing (see markDeclined).
			keepMovedOnly(); // an orderly end, a stop or a throw: entries never attempted leave no claim
			const onDisk = await this.stateStore.load();
			for (const relative of onDisk?.migrated ?? []) {
				if (recorded.has(relative)) continue;
				recorded.add(relative);
				state.migrated.push(relative);
				setLanding(state, relative, onDisk?.landed?.[relative]);
			}
			state.incomplete = !moving || (report.aborted && report.remaining > 0);
			if (!state.incomplete) state.declined = false;
			await persist();
			await adopt();
		}

		if (options.writeReportNote !== false) {
			report.reportNotePath = await this.writeReportNote(report);
		}
		return report;
	}

	/**
	 * Bring the sync manifest up to date with everything the migration has moved,
	 * since the last real Sync (a real Sync empties the list, SC-710). Idempotent and cheap when there is nothing to do.
	 *
	 * Without this the sync would see the renamed files, find no manifest entry, and
	 * classify every one as "user content squatting on a compendium path" — skipping
	 * them all and freezing them at legacy content forever.
	 *
	 * It reads the state file rather than sweeping every file that happens to sit at a
	 * known destination path, and that distinction matters: a user's own note parked on
	 * a destination would be adopted by a sweep and then silently overwritten by the
	 * next sync. Only files this plugin actually moved are ever claimed.
	 *
	 * `evenIfEmpty` (a run's own call) writes the manifest although no claim is left.
	 */
	public async reconcile(root?: string, rekey = false, evenIfEmpty = false): Promise<number> {
		const state = await this.stateStore.load();
		if (state === null || (state.migrated.length === 0 && !evenIfEmpty)) return 0;
		const existing = await this.manifestStore.load();
		// SC-706: a migration run (`rekey`) moves files into `root`. When the manifest belongs to another
		// folder (the Destination was changed since the last sync) its entries describe that folder, so
		// adoption starts from nothing and the manifest moves to `root`; otherwise the moved files are
		// never claimed and the next sync skips them as user content. Only the run itself asks for this:
		// the `reconcile(options.root)` at the start of a sync leaves the manifest where it is.
		const rekeyed = rekey && root !== undefined && existing !== null
			&& typeof existing.root === "string" && normalizePath(existing.root) !== normalizePath(root);
		const files: Record<string, string> = rekeyed ? {} : { ...(existing?.files ?? {}) };
		const effectiveRoot = rekeyed ? root : existing?.root ?? state.root ?? root ?? "";
		// Never adopt from a state recorded for ANOTHER folder than the one being reconciled (re-key or not):
		// its moved paths mean nothing here, and a user's own file at one of them would be claimed.
		if (!sameFolder(state.root, effectiveRoot)) return 0;
		if (isVaultRootPath(effectiveRoot)) return 0; // SC-643 (D3): never adopt files "under" the vault root
		let added = 0;
		/** Claimed ahead of a move that was not made. */
		const neverMoved: string[] = [];
		// A record without `pending` was written by an older version (7.0.7 and before), which never took a claim
		// back: there, any old path of the page speaks against it.
		const older = state.pending === undefined ? this.oldPathsByPage() : null;
		for (const relative of new Set(state.migrated)) {
			if (files[relative] !== undefined) continue;
			// GH #366: the old file is still there, so nothing of ours is at the new path
			const from = state.pending?.[relative];
			const oldPaths = older !== null ? older.get(relative) ?? [] : from === undefined ? [] : [from];
			if (oldPaths.some((old) => this.app.vault.getAbstractFileByPath(normalizePath(`${effectiveRoot}/${old}`)) !== null)) {
				neverMoved.push(relative);
				continue;
			}
			// GH #366: the recorded landing path and only that, else the release's own path. A landing path differs
			// from it in the letter case of its folders only.
			const landed = state.landed?.[relative];
			const place = landed !== undefined && folderCaseKey(landed) === folderCaseKey(relative) ? landed : relative;
			const file = this.app.vault.getAbstractFileByPath(normalizePath(`${effectiveRoot}/${place}`));
			if (!(file instanceof TFile)) continue;
			files[relative] = await sha256Hex(await this.app.vault.readBinary(file));
			added++;
		}
		if (neverMoved.length > 0) {
			// dropped for good: the old file can be moved or removed by hand later, and another written at the new path
			state.migrated = state.migrated.filter((relative) => !neverMoved.includes(relative));
			for (const relative of neverMoved) {
				setLanding(state, relative, undefined);
				delete state.pending?.[relative];
			}
			// the manifest is written either way: a moved file left out of it is not updated by the next sync
			try {
				await this.stateStore.save(state);
			} catch (error) {
				console.warn("Draw Steel Elements: could not record migration progress.", error);
			}
		}
		if (added === 0 && existing !== null) return 0;
		const manifest: CompendiumManifest = {
			schemaVersion: MANIFEST_SCHEMA_VERSION,
			source: existing?.source ?? COMPENDIUM_SOURCE,
			// Never a real data-unified tag: the migrated content is legacy content at
			// new paths, so `checkForUpdates` must keep reporting an update available
			// until a real sync has run.
			releaseTag: rekeyed ? `migrated:${this.map.oldFinalRelease}` : existing?.releaseTag ?? `migrated:${this.map.oldFinalRelease}`,
			locale: existing?.locale ?? this.map.newLocale,
			format: existing?.format ?? COMPENDIUM_FORMAT,
			root: effectiveRoot,
			syncedAt: new Date().toISOString(),
			files,
		};
		await this.manifestStore.save(manifest);
		return added;
	}

	/**
	 * Review H3 — the per-path lists have to outlive the dialog. Counts in a Notice
	 * are not "left in place and listed"; a user who wants to know WHICH file was
	 * skipped has to be able to read it tomorrow, without the developer console.
	 *
	 * A new note at the vault root (never inside the compendium folder, where the sync
	 * would then report it as an unmanaged stray), with a fresh name every time so it
	 * can never overwrite anything.
	 */
	public async writeReportNote(report: MigrationReport): Promise<string | null> {
		const interesting = report.migratedModified.length + report.blocked.length
			+ report.failed.length + report.unmapped.length + report.backedUp.length;
		if (report.migrated.length === 0 && interesting === 0) return null;

		const lines: string[] = [];
		const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");
		lines.push(`# Draw Steel Elements — compendium migration, ${stamp}`);
		lines.push("");
		// #339: "updated" is claimed only for a setting known to be on when the move started.
		const moved = report.migrated.length;
		lines.push(
			`Moved **${moved}** file(s) in \`${report.root}\` to the 7.0.0 layout. ` +
			(moved > 0 && report.linksAutomatic === true ? "Obsidian updated the links in your notes. " : "") +
			"Nothing was deleted.");
		if (moved > 0 && report.linksAutomatic !== true) {
			lines.push("");
			lines.push(
				`**Some links in your notes may need fixing.** ${linksSentence(report.linksAutomatic)}` +
				// a link by name can resolve to the backup copy, which has the same name
				(report.backedUp.length > 0 ? " Or it may open the copy in the backup folder instead of the moved file." : ""));
			lines.push("");
			lines.push(
				"To fix a link, open the note it is in and change the link to the file's new path. The list " +
				'"Where each file went" at the end of this note gives the old and the new path of every file this ' +
				// Obsidian does not read a Markdown link with a plain space in its path
				"run moved. In a link written as `[text](path)`, a space is written as `%20`: look the file up in the " +
				"list with ordinary spaces, and write the new path with `%20` for each space. Turning the setting on " +
				"now (Settings → Files and links) does not repair a link that is already broken.");
		}
		if (report.continuesStoppedRun) {
			lines.push("");
			lines.push(
				"**An earlier run stopped before it finished.** The files it moved are not listed in this note. If " +
				"that run wrote its own report note, look there for them, and for links to them that may need fixing.");
		}
		if (report.alreadyInPlace.length > 0) {
			lines.push("");
			lines.push(
				`**${report.alreadyInPlace.length}** file(s) were already at their 7.0.0 path, so this run left them where they are.`);
		}
		if (report.aborted) {
			lines.push("");
			lines.push(
				`**Stopped early — ${report.remaining} file(s) were not moved.** Run the command ` +
				'"Migrate compendium from the pre-7.0.0 layout" to finish. Do NOT sync the ' +
				"compendium first: syncing creates the new files, and the remaining moves then " +
				"have nowhere to go.");
		}
		if (report.backupFolder !== null && report.backedUp.length > 0) {
			lines.push("");
			lines.push(
				`**${report.backedUp.length} file(s) were copied to \`${report.backupFolder}\` before ` +
				"anything moved** — every compendium file whose contents did not match the final " +
				"legacy release, so nothing you had written into one can be lost. That folder is " +
				"yours: nothing in this plugin reads it, writes to it again, or deletes it. Delete " +
				"it yourself once you are satisfied.");
		}
		const section = (title: string, body: string, items: string[]) => {
			if (items.length === 0) return;
			lines.push("");
			lines.push(`## ${title} — ${items.length}`);
			lines.push("");
			lines.push(body);
			lines.push("");
			for (const item of items) lines.push(`- \`${item}\``);
		};
		section(
			"Backed up before the move",
			"The copies are at the paths below. They are the recovery path if the sync replaces " +
			"something you had written.",
			report.backedUp.map((entry) => entry.backupPath));
		section(
			"Moved, but their content did not match the last legacy release",
			"You edited these, or you were on an older compendium release. They were moved like " +
			"any other file. **The next sync overwrites them with the current official text** — " +
			"copy anything of your own out of them first if you want to keep it.",
			report.migratedModified.map((r) => r.toPath));
		section(
			"Not moved — something already occupies the new path",
			"Left exactly as they were, at their old paths. Nothing was overwritten.",
			report.blocked.map((r) => `${r.fromPath}  →  ${r.toPath}`));
		section(
			"Failed to move",
			"Obsidian refused the move. These are still at their old paths.",
			report.failed.map((r) => `${r.fromPath}  →  ${r.toPath}  (${r.error})`));
		section(
			"Left in place — no 7.0.0 counterpart",
			"Folder index pages, whole-book pages, and anything of your own that lives in the " +
			"compendium folder. Links to these still work; links to the compendium pages that " +
			"genuinely no longer exist will not.",
			report.unmapped);
		lines.push("");
		lines.push(
			"The old, now-empty folders were left behind on purpose — deleting folders is not " +
			"something this does. Remove them yourself whenever you like.");
		// #339: a link Obsidian did not update can only be fixed with the file's old and new path. Last: it is long.
		if (report.linksAutomatic !== true) {
			section(
				"Where each file went",
				"The old path and the new path of every file this run moved.",
				report.migrated.map((r) => `${r.fromPath}  →  ${r.toPath}`));
		}

		const base = `Draw Steel Elements migration report ${stamp.replace(":", "")}`;
		let path = normalizePath(`${base}.md`);
		for (let n = 2; this.app.vault.getAbstractFileByPath(path) !== null; n++) {
			path = normalizePath(`${base} (${n}).md`);
		}
		try {
			await this.app.vault.create(path, lines.join("\n"));
			return path;
		} catch (error) {
			console.warn("Draw Steel Elements: could not write the migration report note.", error);
			return null;
		}
	}

	/**
	 * A folder that does not exist yet. `(2)`, `(3)`, … if it does — a previous
	 * migration's backup is somebody's safety net and is never written into, exactly
	 * like the report note.
	 */
	private async resolveBackupFolder(root: string): Promise<string> {
		const base = backupFolderName(root);
		let candidate = normalizePath(base);
		for (let n = 2; this.app.vault.getAbstractFileByPath(candidate) !== null; n++) {
			candidate = normalizePath(`${base} (${n})`);
		}
		return candidate;
	}

	/** The old paths the map moves to each new path. */
	private oldPathsByPage(): Map<string, string[]> {
		const pages = new Map<string, string[]>();
		for (const [oldRelative, [newRelative]] of Object.entries(this.map.paths)) {
			pages.set(newRelative, [...(pages.get(newRelative) ?? []), oldRelative]);
		}
		return pages;
	}

	private filesUnder(prefix: string): TFile[] {
		const vault = this.app.vault as unknown as { getFiles?: () => TFile[]; getMarkdownFiles: () => TFile[] };
		const all = typeof vault.getFiles === "function" ? vault.getFiles() : vault.getMarkdownFiles();
		return all.filter((file) => file.path.startsWith(prefix));
	}
}

/** GH #366: where a planned move will put the file, relative to the compendium folder (what the previews show). */
export function landingRelative(root: string, rename: PlannedRename): string {
	return rename.toPath.slice(normalizePath(root).length + 1);
}

/** Human-readable dry-run text — the same words the modal shows and the console logs. */
export function describePlan(plan: MigrationPlan, sampleSize = 5): string {
	const modified = plan.renames.filter((r) => r.modified === true).length;
	const lines = [
		`${plan.renames.length} file(s) will be moved to their 7.0.0 paths in "${plan.root}".`,
		`Obsidian rewrites links to every moved file; nothing is deleted.`,
	];
	if (modified > 0) {
		lines.push(`${modified} of them differ from the last legacy release (edited, or from an older release) — they are moved too, and listed afterwards.`);
	}
	if (plan.backupCount > 0) {
		lines.push(`${plan.backupCount} of them are copied to "${plan.backupFolder}" first, so nothing you edited can be lost.`);
	}
	if (plan.blocked.length > 0) {
		lines.push(`${plan.blocked.length} cannot be moved because something already sits at the new path — left in place.`);
	}
	if (plan.unmapped.length > 0) {
		lines.push(`${plan.unmapped.length} file(s) have no 7.0.0 counterpart — left in place, untouched.`);
	}
	if (plan.alreadyInPlace.length > 0) {
		lines.push(`${plan.alreadyInPlace.length} file(s) are already at their 7.0.0 path — nothing to do for them.`);
	}
	for (const rename of plan.renames.slice(0, sampleSize)) {
		lines.push(`    ${rename.oldRelative}  →  ${landingRelative(plan.root, rename)}`);
	}
	if (plan.renames.length > sampleSize) {
		lines.push(`    …and ${plan.renames.length - sampleSize} more.`);
	}
	return lines.join("\n");
}
