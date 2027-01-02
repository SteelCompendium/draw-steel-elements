import {
	App, Notice, TFile, TFolder, normalizePath, requestUrl, RequestUrlParam, RequestUrlResponse,
} from "obsidian";
import { unzipSync } from "fflate";
import {
	CompendiumManifest, ManifestStore, MANIFEST_SCHEMA_VERSION, sha256Hex,
} from "./manifest";
import { buildFolderCaseIndex, ensureParentFolders, folderCaseKey, resolveFolderCase } from "./vaultPaths";
import { DESTINATION_REFUSED_NOTICE, isVaultRootPath } from "../model/CompendiumDestination";

export const COMPENDIUM_SOURCE = "SteelCompendium/data-unified";
export const COMPENDIUM_FORMAT = "md-dse";

export interface SyncOptions {
	/** Vault folder to sync into, e.g. "DS Compendium". */
	root: string;
	/** Release tag to pin; empty/undefined = latest. */
	releaseTag?: string;
	/** Data locale segment, e.g. "en". */
	locale: string;
}

export interface SyncReport {
	releaseTag: string;
	created: string[];
	updated: string[];
	unchanged: string[];
	/** User files squatting on compendium paths — never touched, surfaced to the user. */
	skippedConflicts: string[];
	/** Manifest-tracked files removed upstream, user never modified → moved to trash. */
	trashed: string[];
	/** Manifest-tracked files removed upstream but user-modified → left in place. */
	keptModified: string[];
	/**
	 * SC-694: manifest-tracked files the user edited since install, where the release changed them
	 * too → left in place (never written), reported so the user can delete one to get the release text.
	 */
	keptEdited: string[];
	/** Incoming paths rejected as unsafe (absolute, or containing a ".." segment) — never written. */
	rejectedPaths: string[];
	/**
	 * GH #277: set when this Sync went into a Destination other than the one the old manifest names, and the
	 * old folder still holds compendium files whose release copy is now tracked in the new one. While the
	 * Destination stays elsewhere, no Sync updates or removes them.
	 * - `files` maps each one the user has certainly not changed to its recorded hash. The trash hashes each file
	 *   again before it moves it.
	 * - `maybeEdited` counts the others: those whose bytes differ from the recorded hash, and those the 7.0
	 *   migration recorded (with any edit made before it) whose bytes are not this release's.
	 *
	 * Both leave out a file that could not be read. Never listed: a path with no
	 * entry in the new manifest (so a file skipped for a conflict in the new folder), an unsafe recorded
	 * path, or a path the new manifest tracks (compared without case). `leftInOldRoot` is undefined when the
	 * old root is the new one but for case, is the vault root, or is not a plain in-vault path. Files the
	 * release dropped were handled by Phase 2 (`trashed` / `keptModified`).
	 */
	leftInOldRoot?: { root: string; files: Record<string, string>; maybeEdited: number };
}

export type RequestUrlFn = (params: RequestUrlParam) => Promise<RequestUrlResponse>;

/** The subset of GitHub's release API JSON body (`response.json`, typed `any` by
 *  obsidian's `RequestUrlResponse`) that resolveRelease reads — cast once at the
 *  parse boundary rather than threading `any` through the lookup below. */
interface GithubReleaseAsset {
	name: string;
	url: string;
}

interface GithubRelease {
	tag_name: string;
	assets?: GithubReleaseAsset[];
}

const BATCH_SIZE = 20; // keep the pre-7.0 batch/yield pattern (mobile-friendly)

/** SC-243: the exact wording the ticket specifies for a refused SYNC request (B3). See
 *  `busyNotice()` for when it is shown. */
export const SYNC_BUSY_NOTICE = "Draw Steel Elements: a compendium sync is already running.";

/** GH #146: the same refusal while a migration holds the lock. */
export const MIGRATION_BUSY_NOTICE =
	"Draw Steel Elements: a compendium migration is already in progress. Try again when it has finished.";

/** SC-243: which compendium operation currently holds the busy lock — drives both the
 *  disabled state (any non-null value) and which button's label swaps (O4). */
export type CompendiumBusyKind = "sync" | "check" | "migrate";

/** SC-243: opaque proof of holding the busy lock, returned by `beginOperation`. Passing
 *  it into `sync()`'s `heldToken` param lets a caller that already holds it (the
 *  `syncCompendium` prelude) run the sync work without re-acquiring — see `sync`'s doc. */
export type BusyToken = symbol;

export type BusyListener = (kind: CompendiumBusyKind | null) => void;

/** Whether `manifest` describes the compendium installed in `root`. */
function isInstalledAt(manifest: CompendiumManifest, root: string): boolean {
	return typeof manifest.root === "string" && normalizePath(manifest.root) === normalizePath(root);
}

/**
 * F2 §3.4 — non-destructive, manifest-driven compendium sync.
 * Design principles: never touch a file we didn't put there; never hard-delete
 * user modifications; every removal goes through FileManager.trashFile, which follows
 * Obsidian's "Deleted files" option (a removal is only ever of an unmodified compendium
 * file, which can be downloaded again; under "Permanently delete" it is gone for good).
 *
 * `applySync` is pure vault mechanics — no network. Release fetch + zip extraction
 * that produce the `incoming` map are Task 10's `sync`/`checkForUpdates`; the
 * `requestUrlFn` constructor param is forward-compat plumbing for that.
 */
export class CompendiumSyncService {
	// SC-243: the busy lock. One flag covers every operation kind (O4: BOTH buttons
	// disable while a sync, a check or (GH #146) a migration is in flight) — `busyKind`
	// also carries which one, for the label swap. `busyToken` is the lock's ownership
	// proof: only a release presenting the SAME token still held can clear it, so a
	// stale/duplicate release (e.g. from a caller that lost the acquire race) is a
	// harmless no-op.
	private busyKind: CompendiumBusyKind | null = null;
	private busyToken: BusyToken | null = null;
	private busyListeners = new Set<BusyListener>();

	/**
	 * SC-710 — awaited inside `applySync` right BEFORE a real Sync saves its manifest (main.ts wires it to
	 * `CompendiumMigrationService.forgetMovedPaths`). A real Sync decides, for every file the 7.0.0 migration moved, whether
	 * the plugin keeps managing it (it is in the new manifest) or not (dropped: kept because the user edited it and the
	 * release removed it, already gone, or the user's own). From then on the migration's list must never put a dropped path
	 * back into the manifest. Before the save, not after: a crash in between leaves the OLD manifest, which already holds
	 * every moved file `reconcile` adopted, so nothing it manages is lost; the other order could re-adopt a kept note and trash it.
	 * GH #277: `movedPaths` is lost in that crash (or when the save fails): the next Sync into another folder then takes a
	 * file edited before a migration that ran after a real Sync for an untouched one. Accepted: it needs all of that at
	 * once, and the migration's backup has the edit.
	 * A throw propagates: the Sync fails, and only the GH #272 record is saved (no path is dropped from the manifest).
	 */
	public beforeManifestSave: (() => Promise<void>) | null = null;

	/** GH #277: the paths the 7.0 migration moved since the last real Sync (main.ts wires it to
	 *  `CompendiumMigrationService.movedPaths`). Their recorded hashes are of the files as the migration found them. */
	public movedPaths: (() => Promise<readonly string[]>) | null = null;

	/** GH #277: called after a Sync that set `SyncReport.leftInOldRoot`: compendium files left in the previous
	 *  Destination folder, including when only changed ones are left (`files` empty). The caller decides
	 *  whether to open a window (main.ts opens none when `files` is empty). */
	public afterSyncLeftOldRoot: ((report: SyncReport, newRoot: string) => void) | null = null;

	constructor(
		private app: App,
		private store: ManifestStore,
		private requestUrlFn: RequestUrlFn = requestUrl,
	) {}

	public isBusy(): boolean {
		return this.busyKind !== null;
	}

	/** The in-flight operation's kind, or null when idle — the settings row's initial
	 *  render reads this (B5: "settings opened mid-sync render disabled"), since
	 *  `onBusyChange` below only notifies of FUTURE transitions, not current state. */
	public currentBusy(): CompendiumBusyKind | null {
		return this.busyKind;
	}

	/** GH #146: what a refused Sync, Migrate or "Move them to trash" (GH #277) tells the user: `MIGRATION_BUSY_NOTICE`
	 *  while a migration holds the lock, else `SYNC_BUSY_NOTICE`, also during a check for updates (SC-243). A refused check has its own text. */
	public busyNotice(): string {
		return this.busyKind === "migrate" ? MIGRATION_BUSY_NOTICE : SYNC_BUSY_NOTICE;
	}

	/** SC-243/O1 — subscribe to busy-state transitions; returns the unsubscribe, same
	 *  contract as `ManifestStore.onChange` (SC-140), which the settings row copies. */
	public onBusyChange(listener: BusyListener): () => void {
		this.busyListeners.add(listener);
		return () => {
			this.busyListeners.delete(listener);
		};
	}

	private notifyBusy(): void {
		for (const listener of [...this.busyListeners]) {
			try {
				listener(this.busyKind);
			} catch (error) {
				console.error("Draw Steel Elements: a compendium busy listener threw", error);
			}
		}
	}

	/**
	 * SC-243/O3 — acquires the busy lock for `kind`, or returns null when ANY operation
	 * (sync, check or migration) is already in flight — the caller must then show its own Notice
	 * and bail without starting work (never start a second run).
	 *
	 * This is the re-entrant seam that keeps `main.syncCompendium` from refusing itself
	 * (B3's "no self-deadlock/self-refusal" requirement): `syncCompendium` calls this
	 * directly, BEFORE its own reconcile/manifest-load/migration-detection prelude, and
	 * holds the returned token across that whole prelude. When the prelude decides to
	 * proceed, it hands that SAME token into `sync()`'s `heldToken` param instead of
	 * letting `sync()` try (and fail) to acquire its own — so the lock is acquired
	 * exactly once per user-initiated sync, not twice by two different pieces of code
	 * racing their own acquisition.
	 */
	public beginOperation(kind: CompendiumBusyKind): BusyToken | null {
		if (this.busyKind !== null) return null;
		this.busyKind = kind;
		this.busyToken = Symbol(kind);
		this.notifyBusy();
		return this.busyToken;
	}

	/** Releases the lock IFF `token` is still the one currently held. */
	public endOperation(token: BusyToken): void {
		if (this.busyToken !== token) return;
		this.busyKind = null;
		this.busyToken = null;
		this.notifyBusy();
	}

	/**
	 * Diff `incoming` (root-relative path → content) against the old manifest and
	 * apply it to the vault. Saves the new manifest on completion. GH #272: when it
	 * fails part-way, `recordPartialSync` adds what it had installed until then.
	 */
	public async applySync(
		incoming: Map<string, Uint8Array>,
		oldManifest: CompendiumManifest | null,
		options: SyncOptions,
		releaseTag: string,
		onProgress?: (done: number, total: number) => void,
	): Promise<{ report: SyncReport; manifest: CompendiumManifest }> {
		const newFiles: Record<string, string> = {};
		try {
			return await this.applyRelease(incoming, oldManifest, options, releaseTag, newFiles, onProgress);
		} catch (error: unknown) {
			await this.recordPartialSync(newFiles, oldManifest, options, releaseTag);
			throw error;
		}
	}

	/**
	 * GH #272: a Sync stopped by an error has written files that no manifest lists. The next one would take them for the
	 * user's: ask about the folder, and never update them again. So they are added to what the old manifest lists, whose
	 * release tag stays. With no old manifest the tag is `incomplete:<tag>`, never a real one, so `checkForUpdates` keeps
	 * offering the release. (After a failed Sync to an OLDER pinned release the kept tag still names the newer one.)
	 *
	 * Known limit: not after a Destination change (or a renamed folder). A manifest describes one folder, and the old
	 * folder's entries are still needed (Phase 2, and the offer to trash it). The files written to the new folder stay
	 * unrecorded, as before: the next Sync asks about the folder, or skips those that a newer release changed.
	 */
	private async recordPartialSync(
		installed: Record<string, string>,
		oldManifest: CompendiumManifest | null,
		options: SyncOptions,
		releaseTag: string,
	): Promise<void> {
		if (Object.keys(installed).length === 0) return;
		if (oldManifest !== null && !isInstalledAt(oldManifest, options.root)) return;
		try {
			const before: CompendiumManifest = oldManifest ?? {
				schemaVersion: MANIFEST_SCHEMA_VERSION,
				source: COMPENDIUM_SOURCE,
				releaseTag: `incomplete:${releaseTag}`,
				locale: options.locale,
				format: COMPENDIUM_FORMAT,
				root: options.root,
				syncedAt: new Date().toISOString(),
				files: {},
			};
			await this.store.save({ ...before, files: { ...before.files, ...installed } });
		} catch (error: unknown) {
			// the Sync's own error is the one to report
			console.error("Draw Steel Elements: could not record the files of a failed compendium sync:", error);
		}
	}

	/** `applySync`'s work. `newFiles` is filled as files are installed, so the caller has them when this throws. */
	private async applyRelease(
		incoming: Map<string, Uint8Array>,
		oldManifest: CompendiumManifest | null,
		options: SyncOptions,
		releaseTag: string,
		newFiles: Record<string, string>,
		onProgress?: (done: number, total: number) => void,
	): Promise<{ report: SyncReport; manifest: CompendiumManifest }> {
		// SC-643 (D3): the write boundary itself. `sync()` refuses first; this is the backstop
		// for any other caller of `applySync` (it joins `options.root` onto every write).
		if (isVaultRootPath(options.root)) {
			throw new Error("the compendium folder can't be the vault root, outside the vault, or a folder whose name starts with a dot");
		}
		const report: SyncReport = {
			releaseTag, created: [], updated: [], unchanged: [],
			skippedConflicts: [], trashed: [], keptModified: [], keptEdited: [], rejectedPaths: [],
		};
		// Defense-in-depth write-boundary guard (review F2): reject any incoming path
		// that could escape `options.root` before it ever reaches a vault write. The
		// zip-extraction layer (Task 10) is expected to filter these too, but neither
		// Obsidian's normalizePath nor this file's join resolves ".." segments.
		const entries = [...incoming.entries()].filter(([relativePath]) => {
			if (isUnsafeRelativePath(relativePath)) {
				report.rejectedPaths.push(relativePath);
				return false;
			}
			return true;
		});

		// SC-706: the old manifest's file list says what the plugin installed under the OLD root. When the
		// Destination changed since, a file at `<options.root>/<rel>` is the user's, whatever the old list
		// says about `<rel>` — skipped or adopted (identical), never overwritten — UNLESS it holds exactly
		// the bytes the manifest recorded for `<rel>`: that is the plugin's own install, moved or renamed
		// with its folder, and updating it overwrites nothing the user wrote (see the arm below).
		const installedHere = oldManifest !== null && isInstalledAt(oldManifest, options.root);

		// GH #366: a release path is read and written where its folders are, whatever their letter case (the same
		// rule as the migration, so both agree). The manifest keys stay the release's own paths. One index per sync.
		const caseIndex = buildFolderCaseIndex(this.app);
		const root = normalizePath(options.root);
		const locate = (under: string, relativePath: string): string =>
			resolveFolderCase(caseIndex, normalizePath(`${under}/${relativePath}`), under);
		/** The path to show the user: the release's own, unless the file is somewhere spelled differently. */
		const shown = (under: string, relativePath: string, vaultPath: string): string =>
			vaultPath === normalizePath(`${under}/${relativePath}`) ? relativePath
				: vaultPath.slice(under === "/" ? 0 : under.length + 1); // an old manifest's folder can read "/"
		// A release that changes only a folder's capital letters gives one file two keys: the old one's recorded
		// hash still speaks for it.
		const goneKeys = new Map<string, string[]>();
		for (const key of Object.keys(oldManifest?.files ?? {})) {
			if (incoming.has(key)) continue;
			const folded = folderCaseKey(key);
			goneKeys.set(folded, [...(goneKeys.get(folded) ?? []), key]);
		}
		const recordedFor = (relativePath: string, vaultPath: string): string | undefined => {
			const exact = oldManifest?.files[relativePath];
			if (exact !== undefined) return exact;
			const twin = goneKeys.get(folderCaseKey(relativePath))?.find((key) => locate(root, key) === vaultPath);
			return twin === undefined ? undefined : oldManifest?.files[twin];
		};
		/** Files phase 1 has dealt with: phase 2 never trashes one of them. */
		const handled = new Set<string>();

		// Phase 1 — create / update / skip, batched with UI yields.
		for (let i = 0; i < entries.length; i += BATCH_SIZE) {
			const batch = entries.slice(i, i + BATCH_SIZE);
			// GH #272: `allSettled` waits for the whole batch, so every file it wrote is in `newFiles` when a failure is rethrown.
			const results = await Promise.allSettled(batch.map(async ([relativePath, content]) => {
				const vaultPath = locate(root, relativePath);
				handled.add(vaultPath);
				const incomingHash = await sha256Hex(content);
				const existing = this.app.vault.getAbstractFileByPath(vaultPath);

				if (existing === null) {
					await ensureParentFolders(this.app, vaultPath, caseIndex, root);
					try {
						await this.app.vault.createBinary(vaultPath, toArrayBuffer(content));
					} catch (error: unknown) {
						// A disk that ignores letter case holds `Burrow.md` or `burrow.md`, not both: this one page is
						// skipped, like any file of the user's in the way.
						if (!this.isNameTaken(error, vaultPath, handled)) throw error;
						report.skippedConflicts.push(shown(root, relativePath, vaultPath));
						return;
					}
					report.created.push(relativePath);
					newFiles[relativePath] = incomingHash;
					return;
				}
				if (!(existing instanceof TFile)) {
					// A folder squats on a compendium file path — never touch it.
					report.skippedConflicts.push(shown(root, relativePath, vaultPath));
					return;
				}
				const currentHash = await sha256Hex(await this.app.vault.readBinary(existing));
				if (currentHash === incomingHash) {
					// Already identical (covers re-adopting an intact install) — no write churn.
					report.unchanged.push(relativePath);
					newFiles[relativePath] = incomingHash;
					return;
				}
				const recordedHash = recordedFor(relativePath, vaultPath);
				if (recordedHash !== undefined && (installedHere || currentHash === recordedHash)) {
					if (currentHash !== recordedHash) {
						// SC-694 (D1): the user edited this note since the plugin installed it → Sync never
						// writes it. The manifest keeps the RECORDED hash so the note stays managed: edits
						// keep being detected, an upstream removal goes to `keptModified`, and reverting to
						// the installed bytes resumes updates. Only a release that changed the file is
						// reported (D2): an unchanged release withholds nothing.
						newFiles[relativePath] = recordedHash;
						if (incomingHash === recordedHash) report.unchanged.push(relativePath);
						else report.keptEdited.push(shown(root, relativePath, vaultPath));
						return;
					}
					// We installed it and the user has not touched it → safe to update in place (no
					// delete/recreate churn). After a Destination change only a file with the
					// manifest's recorded hash counts (SC-706), which is this arm.
					await this.app.vault.modifyBinary(existing, toArrayBuffer(content));
					report.updated.push(relativePath);
					newFiles[relativePath] = incomingHash;
				} else {
					// User content squatting on a compendium path — skip and report.
					report.skippedConflicts.push(shown(root, relativePath, vaultPath));
				}
			}));
			const failed = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
			if (failed !== undefined) throw failed.reason;
			onProgress?.(Math.min(i + BATCH_SIZE, entries.length), entries.length);
			// `window.setTimeout`, never the bare global: Obsidian's popout-window rule. The Node unit
			// project has no `window`, so test/setup/node-window.ts provides its timer slice.
			await new Promise((resolve) => window.setTimeout(resolve, 0)); // yield to the UI thread
		}

		// Phase 2 — old-manifest files absent upstream. Resolved against the OLD
		// manifest's root (the root setting may have changed between syncs).
		// Files never in any manifest are NEVER considered here: homebrew is safe
		// by construction — it never enters `oldManifest.files` in the first place.
		const oldRoot = normalizePath(oldManifest?.root ?? options.root);
		// GH #277: the vault paths the new manifest tracks. After a Destination change (`!installedHere`) with one
		// Destination inside the other, an old path can be a file Phase 1 just installed or adopted under the new root:
		// that file is never trashed, and it is reported nowhere, since it is simply the new manifest's (deliberate).
		// Compared without case: on macOS and Windows "DS Compendium" and "ds compendium" are one folder, so a
		// Destination changed only in case must never offer the new copy's own files for the trash. A Sync into the
		// same folder does not use it, so Phase 2 there is as before (a file whose own name the release changed only in
		// case is still trashed on Linux, where the two names are two files; a folder's case is `handled`'s). After a Destination
		// changed only in case on Linux, such a file in the old folder is kept rather than trashed (the skip errs
		// toward keeping).
		const nowTracked = new Set(Object.keys(newFiles).map((rel) => pathKey(`${options.root}/${rel}`)));
		// GH #277 / #366: after a Destination change, a file whose folder the release only spells in another letter case is
		// one it still has: not trashed here, but offered below, by the release's own path for it.
		const releasePathOf = releasePathFinder(entries.map(([path]) => path));
		for (const relativePath of Object.keys(oldManifest?.files ?? {})) {
			if (incoming.has(relativePath)) continue;
			if (!installedHere && releasePathOf(relativePath) !== undefined) continue;
			const vaultPath = locate(oldRoot, relativePath);
			if (handled.has(vaultPath)) continue; // the same file under its new key
			if (!installedHere && nowTracked.has(pathKey(vaultPath))) continue;
			const existing = this.app.vault.getAbstractFileByPath(vaultPath);
			if (!(existing instanceof TFile)) continue; // already gone — nothing to do
			const currentHash = await sha256Hex(await this.app.vault.readBinary(existing));
			if (currentHash === oldManifest!.files[relativePath]) {
				await this.app.fileManager.trashFile(existing); // follows "Deleted files" (permanent under "Permanently delete"); only an unmodified compendium file
				report.trashed.push(relativePath);
			} else {
				report.keptModified.push(shown(oldRoot, relativePath, vaultPath)); // user modified it — leave in place
			}
		}

		// GH #277: after a Destination change, the old folder's files the release still has were never looked at:
		// Phase 2 only handles those it dropped. Collect what is left there for the caller to offer to trash.
		// Only a file whose copy Phase 1 created, updated or found identical in the new folder (`newFiles`) is
		// collected: a file skipped there for a conflict keeps its only installed copy in the old folder. (Phase 1's
		// arm for a file the user edited needs `installedHere`, so it is not reached on this path.) Never collected: a
		// path the new manifest tracks (one Destination inside the other), an unsafe recorded path, or an old root
		// that is the vault root or not a plain in-vault path.
		// A Destination changed only in case is not `installedHere` (which compares with case), but on macOS and
		// Windows it is the same folder, so it is skipped here outright, not left to `nowTracked` path by path. On
		// Linux the two names are two folders, and the old one is not offered (it stays, as it did before GH #277).
		if (!installedHere && oldManifest !== null && typeof oldManifest.root === "string"
			&& pathKey(oldRoot) !== pathKey(options.root)
			&& !isVaultRootPath(oldManifest.root) && !isUnsafeRelativePath(oldManifest.root)) {
			const left: Record<string, string> = {};
			let maybeEdited = 0;
			let looked = 0;
			// The 7.0 migration recorded each file it moved as it was on disk, with any edit the user had made. Such a file
			// is untouched for certain only when it holds this release's own text. The `migrated:` tag marks a manifest with
			// nothing else in it, except what a Sync that failed since installed (GH #272: treated as migrated too, which can
			// only keep more). A migration run again after a real Sync adds its files to that Sync's manifest, which keeps its
			// release tag, so those are known by the migration's own list. (A list from another folder's migration can only
			// make this keep more.)
			const allMigrated = typeof oldManifest.releaseTag === "string" && oldManifest.releaseTag.startsWith("migrated:");
			const migrated = new Set(this.movedPaths === null ? [] : await this.movedPaths());
			for (const [relativePath, recordedHash] of Object.entries(oldManifest.files ?? {})) {
				const newHash = newFiles[releasePathOf(relativePath) ?? relativePath];
				if (newHash === undefined || isUnsafeRelativePath(relativePath)) continue;
				const vaultPath = locate(oldRoot, relativePath);
				if (nowTracked.has(pathKey(vaultPath))) continue;
				const existing = this.app.vault.getAbstractFileByPath(vaultPath);
				if (!(existing instanceof TFile)) continue;
				try {
					const currentHash = await sha256Hex(await this.app.vault.readBinary(existing));
					const provenUntouched = currentHash === recordedHash
						&& (!(allMigrated || migrated.has(relativePath)) || currentHash === newHash);
					if (provenUntouched) left[relativePath] = recordedHash;
					else maybeEdited++;
				} catch (error) {
					// one unreadable file must not fail a Sync that has already written the new copy: it stays where it is,
					// is never offered for the trash, and is left out of both counts (nothing is known about its text)
					console.error(`Draw Steel Elements: could not read "${vaultPath}" while checking the old compendium folder:`, error);
				}
				// A whole compendium is thousands of files: yield to the UI every BATCH_SIZE files read, as Phase 1 does.
				if (++looked % BATCH_SIZE === 0) await new Promise((resolve) => window.setTimeout(resolve, 0));
			}
			if (Object.keys(left).length > 0 || maybeEdited > 0) report.leftInOldRoot = { root: oldRoot, files: left, maybeEdited };
		}

		const manifest: CompendiumManifest = {
			schemaVersion: MANIFEST_SCHEMA_VERSION,
			source: COMPENDIUM_SOURCE,
			releaseTag,
			locale: options.locale,
			format: COMPENDIUM_FORMAT,
			root: options.root,
			syncedAt: new Date().toISOString(),
			files: newFiles,
		};
		if (this.beforeManifestSave !== null) await this.beforeManifestSave();
		await this.store.save(manifest);
		return { report, manifest };
	}

	/**
	 * GH #277: move the previous Destination's untouched compendium files (`SyncReport.leftInOldRoot.files`) to the
	 * trash with `fileManager.trashFile`, as Phase 2 does for a file the release dropped (it follows Obsidian's
	 * "Deleted files" option; each file holds exactly the bytes the plugin installed). Each file is hashed again
	 * first, right before its own move: one changed since the Sync stays (an edit that lands between that read and the
	 * move is the only window left). A path the CURRENT manifest tracks is never trashed: a Sync that ran while the
	 * window was open may have taken the folder back, or moved the Destination elsewhere. Nor is a file whose new copy
	 * is gone (the current manifest does not list it, or no file is at its path, e.g. deleted on another device while
	 * the window was open): the old one may be the only copy left, so it stays, counted in `noCopy`. A file the trash refuses is
	 * counted in `failed` (so is one that cannot be read) and the rest go on. Busy-locked like a Sync (the "sync" kind,
	 * as the legacy window's trash); `null` when another operation runs. A Sync and a migration take the
	 * same lock (GH #146), so neither can change the tracked paths read at the start.
	 */
	public async trashOldRootFiles(
		left: { root: string; files: Record<string, string> },
	): Promise<{ trashed: number; changed: number; failed: number; noCopy: number } | null> {
		if (isVaultRootPath(left.root) || isUnsafeRelativePath(left.root)) {
			// never collected by applySync; a defence for any other caller
			console.error(`Draw Steel Elements: refusing to trash files under "${left.root}": not a plain folder in the vault.`);
			return { trashed: 0, changed: 0, failed: 0, noCopy: 0 };
		}
		const token = this.beginOperation("sync");
		if (token === null) return null;
		let notice: Notice | null = null;
		try {
			const total = Object.keys(left.files).length;
			if (total === 0) return { trashed: 0, changed: 0, failed: 0, noCopy: 0 };
			notice = new Notice(`Draw Steel Elements: moving old compendium files to the trash… 0/${total}`, 0);
			const current = await this.store.load();
			const tracked = new Set(current !== null && typeof current.root === "string"
				? Object.keys(current.files ?? {}).map((rel) => pathKey(`${current.root}/${rel}`))
				: []);
			// GH #366: both copies are looked for where their folders are, whatever their letter case, as the Sync does
			const caseIndex = buildFolderCaseIndex(this.app);
			const locate = (under: string, relativePath: string): string =>
				resolveFolderCase(caseIndex, normalizePath(`${under}/${relativePath}`), normalizePath(under));
			const releasePathOf = releasePathFinder(Object.keys(current?.files ?? {}));
			let trashed = 0;
			let changed = 0;
			let failed = 0;
			let noCopy = 0;
			let done = 0;
			for (const [relativePath, recordedHash] of Object.entries(left.files)) {
				// the count before this file; between batches, yield so the Notice repaints (as the Sync's own loops do)
				if (done > 0 && done % BATCH_SIZE === 0) {
					notice.setMessage(`Draw Steel Elements: moving old compendium files to the trash… ${done}/${total}`);
					await new Promise((resolve) => window.setTimeout(resolve, 0));
				}
				done++;
				if (isUnsafeRelativePath(relativePath)) continue;
				const vaultPath = locate(left.root, relativePath);
				if (tracked.has(pathKey(vaultPath))) continue;
				const existing = this.app.vault.getAbstractFileByPath(vaultPath);
				if (!(existing instanceof TFile)) continue;
				const copyKey = releasePathOf(relativePath);
				const copyPath = current !== null && typeof current.root === "string" && copyKey !== undefined
					? locate(current.root, copyKey)
					: null;
				if (copyPath === null || !(this.app.vault.getAbstractFileByPath(copyPath) instanceof TFile)) {
					noCopy++;
					continue;
				}
				try {
					if (await sha256Hex(await this.app.vault.readBinary(existing)) !== recordedHash) {
						changed++;
						continue;
					}
					// A file renamed or moved while it was read keeps its TFile, now at a path the user did not agree to
					// trash: it is kept, and counted with the files that changed since the Sync.
					if (existing.path !== vaultPath) {
						changed++;
						continue;
					}
					// the new copy is looked at again too: deleted during the read, the old file is its only copy
					if (!(this.app.vault.getAbstractFileByPath(copyPath) instanceof TFile)) {
						noCopy++;
						continue;
					}
					await this.app.fileManager.trashFile(existing);
					trashed++;
				} catch (error) {
					console.error(`Draw Steel Elements: could not move "${vaultPath}" to the trash:`, error);
					failed++;
				}
			}
			return { trashed, changed, failed, noCopy };
		} finally {
			try {
				notice?.hide();
			} finally {
				this.endOperation(token); // released even if the Notice could not be made or hidden
			}
		}
	}

	/**
	 * F2 Task 10 — the full user-facing sync: resolve the release → download the
	 * locale/format asset → unzip it → applySync. A single updating Notice tracks
	 * progress; on failure the Notice is replaced with an error Notice and the error
	 * rethrown (callers, e.g. main.ts's syncCompendium, don't need their own try/catch
	 * for the common path).
	 *
	 * SC-243/B3/B4 — busy-locked. `heldToken`, when passed, must be a token THIS SAME
	 * caller already holds (from its own `beginOperation('sync')`); `sync` then runs
	 * entirely under that lock without acquiring or releasing it itself — see
	 * `beginOperation`'s doc for why `main.syncCompendium`'s prelude needs exactly this.
	 * The other callers in main.ts (`LegacyCompendiumModal`'s choice and `syncAnyway`,
	 * SC-243 fix round 1, review L1, and `syncAfter`, GH #146) acquire their OWN lock
	 * first and pass its token through, as `syncCompendium` does. A caller that omits
	 * `heldToken` makes `sync` acquire its own lock and release it in `finally`; a
	 * refusal leaves the lock with the operation that holds it.
	 * Returns null, WITHOUT starting any work, when the lock could not be acquired (a
	 * genuinely concurrent caller) — the `busyNotice()` text (B3's, or GH #146's during a migration) is shown
	 * either here (a bare call) or by the caller's own earlier guard, never both.
	 *
	 * SC-243 fix round 1 (review L2): a `heldToken` is trusted only when it is the token
	 * CURRENTLY held (`=== this.busyToken`) — a stale token (already released) or one
	 * from a caller that never actually held the lock would otherwise run completely
	 * unguarded, including while a genuinely different operation (e.g. a `check`) holds
	 * it. Every real caller passes a token it just got from its own `beginOperation`, so
	 * this never fires in practice; it exists so a future caller's bug degrades to a
	 * refusal, not a silent double-run.
	 *
	 * #268: `beforeApply` runs once the release is downloaded and read, right before the first vault write: the
	 * place for a step that must not happen when the download fails ("Move old compendium to trash"). When it
	 * returns false the sync stops there, writes nothing and returns null; the callback has told the user why.
	 * When it throws, the sync fails like any other error.
	 */
	public async sync(
		options: SyncOptions, heldToken?: BusyToken, beforeApply?: () => Promise<boolean>,
	): Promise<SyncReport | null> {
		// SC-643 (D3): defence in depth behind `main.syncOptions()` — a root that is the vault
		// root (or outside the vault) never reaches the network or a vault write. A caller
		// holding its own token still releases it itself.
		if (isVaultRootPath(options.root)) {
			new Notice(DESTINATION_REFUSED_NOTICE, 8000);
			return null;
		}
		if (heldToken !== undefined && heldToken !== this.busyToken) {
			new Notice(this.busyNotice());
			return null;
		}
		const token = heldToken ?? this.beginOperation("sync");
		if (token === null) {
			new Notice(this.busyNotice());
			return null;
		}
		try {
			const notice = new Notice("Draw Steel Elements: resolving compendium release…", 0);
			try {
				const { tag, assetUrl } = await this.resolveRelease(options);
				notice.setMessage(`Draw Steel Elements: downloading ${tag}…`);
				const zipBuffer = await this.downloadAsset(assetUrl);
				notice.setMessage("Draw Steel Elements: reading archive…");
				const incoming = await this.readZip(zipBuffer);
				const oldManifest = await this.store.load();
				if (beforeApply !== undefined && !(await beforeApply())) {
					notice.hide();
					return null;
				}
				const { report } = await this.applySync(
					incoming, oldManifest, options, tag,
					(done, total) => notice.setMessage(
						`Draw Steel Elements: syncing compendium… ${done}/${total}`));
				notice.hide();
				this.showSummary(report);
				if (report.leftInOldRoot !== undefined && this.afterSyncLeftOldRoot !== null) {
					// The Sync succeeded and its manifest is saved: a failure to OFFER the cleanup is logged, never
					// reported as a failed Sync.
					try {
						this.afterSyncLeftOldRoot(report, options.root);
					} catch (error) {
						console.error("Draw Steel Elements: offering to trash the old compendium folder failed:", error);
					}
				}
				return report;
			} catch (error) {
				notice.hide();
				const message = error instanceof Error ? error.message : String(error);
				console.error("Draw Steel Elements: compendium sync failed:", error);
				new Notice(`Draw Steel Elements: compendium sync failed — ${message}`, 8000);
				throw error;
			}
		} finally {
			// Only release a lock WE acquired — a caller that handed us its own token
			// (heldToken !== undefined) owns that token's release, same as it owns
			// clearing busy on hand-off to a modal without ever calling sync() at all.
			if (heldToken === undefined) this.endOperation(token);
		}
	}

	/**
	 * Metadata-only update check (one GitHub API request; unauthenticated rate limit
	 * is 60/hr) — never downloads or extracts the asset.
	 *
	 * SC-243/O3 — busy-locked the same way as `sync`'s bare-call path: refuses (Notice +
	 * null, no request made) while ANY compendium operation (sync, check or migration) is already
	 * in flight, and always releases its own lock in `finally`.
	 */
	public async checkForUpdates(): Promise<{
		installedTag: string | null; latestTag: string; upToDate: boolean;
	} | null> {
		const token = this.beginOperation("check");
		if (token === null) {
			new Notice("Draw Steel Elements: a compendium operation is already running.");
			return null;
		}
		try {
			const { tag } = await this.resolveRelease({ root: "", locale: "en" });
			const manifest = await this.store.load();
			return {
				installedTag: manifest?.releaseTag ?? null,
				latestTag: tag,
				upToDate: manifest?.releaseTag === tag,
			};
		} finally {
			this.endOperation(token);
		}
	}

	/** Resolves the release (latest, or `options.releaseTag` pinned) and locates the
	 *  `{format}-unified-{locale}.zip` asset within it — one GitHub API request. */
	private async resolveRelease(options: SyncOptions): Promise<{ tag: string; assetUrl: string }> {
		const base = `https://api.github.com/repos/${COMPENDIUM_SOURCE}/releases`;
		const url = options.releaseTag
			? `${base}/tags/${encodeURIComponent(options.releaseTag)}`
			: `${base}/latest`;
		const response = await this.requestUrlFn({
			url, method: "GET",
			headers: { Accept: "application/vnd.github.v3+json" },
			throw: false,
		});
		if (response.status !== 200) {
			throw new Error(`GitHub release lookup failed (HTTP ${response.status}) for ${url}`);
		}
		const release = response.json as GithubRelease;
		const assetName = `${COMPENDIUM_FORMAT}-unified-${options.locale}.zip`;
		const asset = (release.assets ?? []).find((a) => a.name === assetName);
		if (!asset) {
			throw new Error(
				`Release ${release.tag_name} has no asset named ${assetName}. ` +
				`The data-unified release pipeline may not have published this locale/format yet.`);
		}
		return { tag: release.tag_name, assetUrl: asset.url };
	}

	private async downloadAsset(assetUrl: string): Promise<ArrayBuffer> {
		const response = await this.requestUrlFn({
			url: assetUrl, method: "GET",
			headers: { Accept: "application/octet-stream" },
			throw: false,
		});
		if (response.status !== 200) {
			throw new Error(`Asset download failed (HTTP ${response.status})`);
		}
		if (!response.arrayBuffer || response.arrayBuffer.byteLength === 0) {
			throw new Error("Downloaded compendium asset is empty.");
		}
		return response.arrayBuffer;
	}

	/** Zip root IS the incoming-set root (class/…, monster/… at top level — F2 §3.2),
	 *  matching data-unified's real release layout (content at zip root). fflate's
	 *  `unzipSync` is synchronous (main thread, same as the 6.0.2 hotfix — its async
	 *  `unzip` spins Web Workers, not wanted here) and returns a flat
	 *  `Record<path, Uint8Array>`; directory entries are keys ending in "/" with no
	 *  separate `dir` flag the way JSZip exposed one. A zero-byte FILE entry (a key
	 *  NOT ending in "/") is kept, matching JSZip's behavior. */
	private async readZip(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
		// SC-328 fix round 1 INFO-1: unzipSync is synchronous and, on the real asset,
		// takes 94-167ms on desktop (slower on mobile) with no yield in between — long
		// enough that the "reading archive…" Notice set right before this call may never
		// actually paint. One macrotask yield gives the event loop a chance to render it
		// before the main thread blocks on the unzip. Same `window.setTimeout` yield as
		// applySync's batch loop above.
		await new Promise((resolve) => window.setTimeout(resolve, 0));
		let files: Record<string, Uint8Array>;
		try {
			files = unzipSync(new Uint8Array(buffer));
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw new Error(`Downloaded archive is not a valid zip file (${message}).`);
		}
		const incoming = new Map<string, Uint8Array>();
		for (const [entryPath, data] of Object.entries(files)) {
			// SC-328 fix round 1 INFO-5: an entry named "" (only a malicious archive
			// would carry one) normalizes to the root folder path — skip it same as any
			// other directory-shaped entry, rather than letting it collide with the
			// vault root on write.
			if (entryPath === "" || entryPath.endsWith("/")) continue;
			incoming.set(entryPath, data);
		}
		if (incoming.size === 0) throw new Error("Downloaded archive contains no files.");
		return incoming;
	}

	private showSummary(report: SyncReport): void {
		new Notice(
			`Draw Steel Elements: compendium ${report.releaseTag} synced — ` +
			`${report.created.length} new, ${report.updated.length} updated, ` +
			`${report.trashed.length} removed` +
			(report.keptEdited.length > 0 ? `, ${report.keptEdited.length} kept (you edited ${report.keptEdited.length === 1 ? "it" : "them"})` : "") +
			`.`);
		// SC-694: a note the user edited is never overwritten. Name the ones the release changed (up to
		// 5, then "and N more"; the full list is in the console payload below) and the way out.
		if (report.keptEdited.length > 0) {
			// Phase 1 settles files in parallel, so the report's order is not stable: sort by path.
			const kept = [...report.keptEdited].sort();
			const names = keptNoteNames(kept);
			const shown = names.length > KEPT_EDITED_NAMES_SHOWN
				? `${names.slice(0, KEPT_EDITED_NAMES_SHOWN).join(", ")} and ${names.length - KEPT_EDITED_NAMES_SHOWN} more`
				: names.join(", ");
			const many = names.length > 1;
			new Notice(
				`Draw Steel Elements: kept ${names.length} compendium ${many ? "notes" : "note"} you edited ` +
				`(${shown}). The new release changed ${many ? "them" : "it"}. ` +
				`To get the new version, delete the note and Sync again.`, 10000);
			console.warn(
				"Draw Steel Elements: sync kept these compendium notes you edited (the new release changed them; delete one and Sync again to get the release version):",
				{ keptEditedNotes: kept });
		}
		// F2 final-review MUST-FIX #2: rejectedPaths (the path-traversal defense above)
		// was populated but never surfaced — a malformed/malicious archive silently
		// dropped files with no user- or console-visible trace. Folded into the same
		// skipped-count + console.warn payload as the other two skip reasons.
		const skipped = report.skippedConflicts.length + report.keptModified.length + report.rejectedPaths.length;
		if (skipped > 0) {
			new Notice(
				`Draw Steel Elements: ${skipped} file(s) skipped to protect your changes — ` +
				`see the developer console for the list.`, 10000);
			console.warn(
				"Draw Steel Elements: sync skipped these paths (user content is never overwritten):",
				{
					squattingOnCompendiumPaths: report.skippedConflicts,
					userModifiedRemovedUpstream: report.keptModified,
					rejectedUnsafePaths: report.rejectedPaths,
				});
		}
	}

	/**
	 * `createBinary` refused `vaultPath` because a file whose name differs only in letter case holds it, and that file
	 * is not one of this sync's own (`ours`): a release holding both spellings still fails.
	 */
	private isNameTaken(error: unknown, vaultPath: string, ours: Set<string>): boolean {
		if (!(error instanceof Error) || !error.message.includes("already exists")) return false;
		const nameAt = vaultPath.lastIndexOf("/");
		const folder = this.app.vault.getAbstractFileByPath(vaultPath.slice(0, nameAt));
		const name = vaultPath.slice(nameAt + 1).toLowerCase();
		return folder instanceof TFolder
			&& folder.children.some((child) => child instanceof TFile && child.name.toLowerCase() === name && !ours.has(child.path));
	}
}

/** How many kept-note names the "kept" Notice lists before "and N more". */
const KEPT_EDITED_NAMES_SHOWN = 5;

/**
 * The names the "kept" Notice shows: `Heroes/Kits/Panther.md` → `Panther`. The compendium has many files with one
 * name (`perk.md`, `skill.md`, in a folder per class and level), so a name that another kept note shares grows by
 * parent folders until it is unique within the list: `fury/level-2/perk` and `summoner/level-2/perk`. A path that
 * has no more folders to add is shown as it is.
 */
export function keptNoteNames(relativePaths: string[]): string[] {
	const parts = relativePaths.map((path) => path.replace(/\.md$/i, "").split("/"));
	const suffix = (p: string[], depth: number): string => p.slice(-depth).join("/");
	// One count per (depth, suffix) over the whole list, so each name is looked up instead of compared with every
	// other path (a whole-vault change by another plugin can keep thousands of notes at once).
	const deepest = parts.reduce((most, p) => Math.max(most, p.length), 0);
	const counts: Array<Map<string, number>> = [];
	for (let depth = 1; depth < deepest; depth++) {
		const seen = new Map<string, number>();
		for (const p of parts) {
			const key = suffix(p, depth);
			seen.set(key, (seen.get(key) ?? 0) + 1);
		}
		counts[depth] = seen;
	}
	return parts.map((p) => {
		for (let depth = 1; depth < p.length; depth++) {
			const mine = suffix(p, depth);
			if (counts[depth].get(mine) === 1) return mine;
		}
		return p.join("/");
	});
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/** GH #277 / #366: finds the path among `paths` that names the same compendium file as a given one: that very path,
 *  else one whose folders differ from it only in letter case. */
function releasePathFinder(paths: string[]): (relativePath: string) => string | undefined {
	const exact = new Set<string>(paths);
	const byFolderCase = new Map<string, string>();
	for (const path of paths) byFolderCase.set(folderCaseKey(path), path);
	return (relativePath) => exact.has(relativePath) ? relativePath : byFolderCase.get(folderCaseKey(relativePath));
}

/** GH #277: a vault path as a key for "is this the same file": normalised, and without case (one file on macOS and
 *  Windows). Used only to SKIP a file, so on a case-sensitive file system it can only keep more files, never trash
 *  one more. */
function pathKey(path: string): string {
	return normalizePath(path).toLowerCase();
}

/**
 * Rejects any incoming path that could escape `options.root` when joined and written.
 * Absolute paths (leading slash/backslash, or a Windows drive prefix) are checked on the
 * raw path, since normalizePath strips a leading slash rather than flagging it. ".."
 * segments are checked after normalizePath (which only unifies separators — it does not
 * resolve dot segments, so a literal ".." survives straight through to the vault write).
 */
function isUnsafeRelativePath(relativePath: string): boolean {
	if (/^[\\/]/.test(relativePath) || /^[a-zA-Z]:[\\/]/.test(relativePath)) return true;
	return normalizePath(relativePath).split("/").includes("..");
}
