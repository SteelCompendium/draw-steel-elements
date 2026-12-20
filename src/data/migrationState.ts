import { App, normalizePath } from "obsidian";

/**
 * SC-125 (review H1/H2) — the migration's own durable state, beside the sync manifest
 * in the plugin's config folder.
 *
 * It exists because the manifest cannot answer two questions:
 *
 *  1. **"Which files did the MIGRATION move?"** The manifest only records "files the
 *     plugin manages". Adoption has to be able to converge after an interrupted run,
 *     and the obvious shortcut — sweep every file sitting at a known destination path
 *     — would happily adopt a user's own note that happens to occupy one, handing it
 *     to the next sync to overwrite. Recording what the migration actually moved makes
 *     convergence exact and keeps it incapable of claiming a file it never touched.
 *
 *  2. **"Is the offer still owed?"** Declining, or stopping half-way, must bring the
 *     prompt back on the next sync attempt. After a partial run the manifest is no
 *     longer null, so the manifest-absence trigger can never fire again — the flags
 *     here are what keep the door open.
 *
 * Missing or unreadable fails SAFE in the same sense the manifest does: no recorded
 * migrations (adoption converges to nothing extra) and no pending flags (the ordinary
 * first-sync trigger still applies).
 */

export const MIGRATION_STATE_SCHEMA_VERSION = 1 as const;

export interface MigrationState {
	schemaVersion: typeof MIGRATION_STATE_SCHEMA_VERSION;
	/** Compendium root the migration ran against. */
	root: string;
	/**
	 * Root-relative NEW-layout paths this plugin's migration has moved since the last real Sync; every real Sync
	 * empties it before saving its manifest (SC-710). A later run appends its own.
	 */
	migrated: string[];
	/**
	 * GH #366: the files of `migrated` that did not land at their own path, because the move reused the spelling of a
	 * folder that already existed (`movement/climb-or-swim.md` → `Movement/climb-or-swim.md`). Written before the move;
	 * `reconcile` adopts from here, and never guesses by letter case. Optional: absent when every file landed at its
	 * own path, and in a state written by an older version.
	 */
	landed?: Record<string, string>;
	/**
	 * GH #366: the old path of each claim of the window being moved (new-layout path → old path, root-relative).
	 * While the old file is still there the claim is not adopted. Filled while a run is under way, or after the
	 * process died during one; otherwise empty. ABSENT only in a record an older version wrote, which never took a
	 * claim back: there `reconcile` looks at every old path of the page instead.
	 */
	pending?: Record<string, string>;
	/**
	 * GH #277: paths moved since the last real Sync in a folder this record no longer describes (the Destination
	 * changed). Only `CompendiumMigrationService.movedPaths` reads them, so that a file edited before its move is not
	 * taken for an untouched one and offered for the trash. `reconcile` never adopts from here. The next real Sync
	 * removes the field.
	 */
	movedElsewhere?: string[];
	/** The user answered "Not now" (or dismissed the dialog) — re-offer next time. */
	declined: boolean;
	/** A run stopped with renames still owed — re-offer next time. */
	incomplete: boolean;
	updatedAt: string;
}

export function emptyMigrationState(root: string): MigrationState {
	return {
		schemaVersion: MIGRATION_STATE_SCHEMA_VERSION,
		root,
		migrated: [],
		pending: {},
		declined: false,
		incomplete: false,
		updatedAt: new Date().toISOString(),
	};
}

/** GH #277: an empty record for `root` that still knows which paths `previous` had moved, in its own folder or an earlier one. */
export function stateForOtherFolder(previous: MigrationState, root: string): MigrationState {
	const movedElsewhere = [...new Set([...(previous.movedElsewhere ?? []), ...previous.migrated])];
	return { ...emptyMigrationState(root), ...(movedElsewhere.length > 0 ? { movedElsewhere } : {}) };
}

/** Set where `relative` landed (`undefined`: at its own path). True when the record changed. */
export function setLanding(state: MigrationState, relative: string, landed: string | undefined): boolean {
	if (state.landed?.[relative] === landed) return false;
	const next = { ...state.landed };
	if (landed === undefined) delete next[relative];
	else next[relative] = landed;
	if (Object.keys(next).length === 0) delete state.landed;
	else state.landed = next;
	return true;
}

function isMap(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPathMap(value: unknown): value is Record<string, string> {
	return isMap(value) && Object.values(value).every((entry) => typeof entry === "string");
}

/** A missing or malformed `landed` reads as "none"; an entry that is not a text is dropped. */
function readPaths(value: unknown): Record<string, string> | undefined {
	if (!isMap(value)) return undefined;
	const entries = Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string");
	return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

export class MigrationStateStore {
	constructor(private app: App, private pluginId: string) {}

	private statePath(): string {
		return normalizePath(
			`${this.app.vault.configDir}/plugins/${this.pluginId}/compendium-migration-state.json`);
	}

	public async load(): Promise<MigrationState | null> {
		const path = this.statePath();
		try {
			if (!(await this.app.vault.adapter.exists(path))) return null;
			const parsed: unknown = JSON.parse(await this.app.vault.adapter.read(path));
			const candidate = parsed as { schemaVersion?: unknown; migrated?: unknown } | null;
			if (candidate?.schemaVersion !== MIGRATION_STATE_SCHEMA_VERSION
				|| !Array.isArray(candidate.migrated)) {
				console.warn(
					"Draw Steel Elements: unrecognized compendium migration state — treating as absent.");
				return null;
			}
			const state = parsed as MigrationState;
			const landed = readPaths(state.landed);
			if (landed === undefined) delete state.landed;
			else state.landed = landed;
			// kept when empty (see `pending`); anything but a map of texts counts as absent, the stricter reading
			if (!isPathMap(state.pending)) delete state.pending;
			if (!Array.isArray(state.movedElsewhere)) delete state.movedElsewhere;
			return state;
		} catch (error) {
			console.warn(
				"Draw Steel Elements: unreadable compendium migration state — treating as absent.", error);
			return null;
		}
	}

	public async save(state: MigrationState): Promise<void> {
		const path = this.statePath();
		state.updatedAt = new Date().toISOString();
		await this.app.vault.adapter.write(path, JSON.stringify(state, null, 2));
	}
}
