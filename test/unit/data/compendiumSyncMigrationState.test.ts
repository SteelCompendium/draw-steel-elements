// SC-710 — a real Sync empties the migration's list of moved paths right before it saves its manifest, so the
// sync-start `reconcile` can never put a path the Sync dropped (a kept edited note, a deleted note, the user's own note)
// back into the manifest. U1-U3: `forgetMovedPaths`. U4-U5: the `beforeManifestSave` hook of `applySync`. U6: the two
// engines together, the ticket's sequence.
import { CompendiumMigrationService, migrationMap } from "@/data/CompendiumMigration";
import { CompendiumSyncService } from "@/data/CompendiumSyncService";
import { ManifestStore, sha256Hex } from "@/data/manifest";
import { MigrationStateStore, emptyMigrationState } from "@/data/migrationState";
import { makeFakeApp } from "../../fakes/fakeObsidian";

const ROOT = "DS Compendium";
const STATE_PATH = ".obsidian/plugins/draw-steel-elements/compendium-migration-state.json";
const bytes = (text: string) => new TextEncoder().encode(text);

async function setup() {
	const { app, vault, fileManager } = makeFakeApp();
	const store = new ManifestStore(app, "draw-steel-elements");
	const stateStore = new MigrationStateStore(app, "draw-steel-elements");
	const migration = new CompendiumMigrationService(app, store, stateStore, migrationMap());
	const sync = new CompendiumSyncService(app, store);
	return { app, vault, fileManager, store, stateStore, migration, sync };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

describe("forgetMovedPaths", () => {
	test("U1: empties the list and leaves the root and both flags as they were", async () => {
		const { stateStore, migration } = await setup();
		await stateStore.save({ ...emptyMigrationState(ROOT), migrated: ["x.md", "y.md"], declined: true, incomplete: true });
		await migration.forgetMovedPaths();
		expect(await stateStore.load()).toMatchObject({ root: ROOT, migrated: [], declined: true, incomplete: true });
	});

	test("U2: no state file: writes nothing and creates none", async () => {
		const { app, migration } = await setup();
		const write = jest.spyOn(app.vault.adapter, "write");
		await migration.forgetMovedPaths();
		expect(write).not.toHaveBeenCalled();
		expect(await app.vault.adapter.exists(STATE_PATH)).toBe(false);
	});

	test("U3: an already empty list: writes nothing", async () => {
		const { app, stateStore, migration } = await setup();
		await stateStore.save(emptyMigrationState(ROOT));
		const write = jest.spyOn(app.vault.adapter, "write");
		await migration.forgetMovedPaths();
		expect(write).not.toHaveBeenCalled();
	});
});

describe("applySync beforeManifestSave", () => {
	const incoming = () => new Map([["career/a.md", bytes("A")]]);

	test("U4: runs after the vault writes and BEFORE the manifest is saved (that order is what survives a crash)", async () => {
		const { vault, store, sync } = await setup();
		const order: string[] = [];
		const realSave = store.save.bind(store);
		jest.spyOn(store, "save").mockImplementation(async (m) => { order.push("save"); return realSave(m); });
		sync.beforeManifestSave = async () => { order.push(`hook (a.md written: ${vault.files.has(`${ROOT}/career/a.md`)})`); };
		await sync.applySync(incoming(), null, { root: ROOT, locale: "en" }, "v1");
		expect(order).toEqual(["hook (a.md written: true)", "save"]);
	});

	test("U5: a throwing hook fails the Sync; the manifest keeps the old release tag and every path it had (GH #272: with the text now on disk)", async () => {
		const { store, sync } = await setup();
		const first = await sync.applySync(incoming(), null, { root: ROOT, locale: "en" }, "v1");
		sync.beforeManifestSave = async () => { throw new Error("EIO state"); };
		await expect(sync.applySync(
			new Map([["career/a.md", bytes("A2")]]), first.manifest, { root: ROOT, locale: "en" }, "v2",
		)).rejects.toThrow("EIO state");
		const onDisk = (await store.load())!;
		expect(onDisk.releaseTag).toBe("v1");
		expect(onDisk.files).toEqual({ "career/a.md": await sha256Hex(bytes("A2")) });
	});
});

// The destinations the shipped map gives its first three legacy paths.
function threeNotes(): Array<{ oldRelative: string; newRelative: string }> {
	return Object.entries(migrationMap().paths).slice(0, 3).map(([oldRelative, entry]) => ({ oldRelative, newRelative: entry[0] }));
}

/** What `main.syncCompendium` does around the engine: reconcile at the start, then the real Sync. */
async function runSync(ctx: Ctx, files: Record<string, string>, tag: string): Promise<void> {
	await ctx.migration.reconcile(ROOT);
	await ctx.sync.applySync(
		new Map(Object.entries(files).map(([p, t]) => [p, bytes(t)])),
		await ctx.store.load(), { root: ROOT, locale: "en" }, tag);
}

describe("U6: the migration and the sync engine together, the ticket's sequence", () => {
	async function migratedWorld() {
		const ctx = await setup();
		ctx.sync.beforeManifestSave = () => ctx.migration.forgetMovedPaths();
		const notes = threeNotes();
		for (const n of notes) ctx.vault.setText(`${ROOT}/${n.oldRelative}`, `legacy ${n.oldRelative}`);
		await ctx.migration.execute(await ctx.migration.plan(ROOT), { writeReportNote: false });
		const [a, b] = notes.map((n) => n.newRelative);
		expect(ctx.vault.files.has(`${ROOT}/${b}`)).toBe(true);
		return { ctx, a, b };
	}
	const trashedCount = (ctx: Ctx, path: string): number => ctx.fileManager.trashed.filter((p) => p === path).length;

	test("P8c: edit b, a release changes it (kept), the next removes it (kept), the same release again: b keeps your bytes and is never trashed", async () => {
		const { ctx, a, b } = await migratedWorld();
		await runSync(ctx, { [a]: "A4", [b]: "B4" }, "v4");
		ctx.vault.setText(`${ROOT}/${b}`, "B4 + mine");
		await runSync(ctx, { [a]: "A4", [b]: "B5" }, "v5");
		await runSync(ctx, { [a]: "A4" }, "v6");
		await runSync(ctx, { [a]: "A4" }, "v6");
		expect(ctx.vault.text(`${ROOT}/${b}`)).toBe("B4 + mine");
		expect(trashedCount(ctx, `${ROOT}/${b}`)).toBe(0);
	});

	test("P8d: edit b, v6 removes it (kept), v6 again, v7 again: b keeps your bytes and is never trashed", async () => {
		const { ctx, a, b } = await migratedWorld();
		await runSync(ctx, { [a]: "A4", [b]: "B4" }, "v4");
		ctx.vault.setText(`${ROOT}/${b}`, "B4 + mine");
		await runSync(ctx, { [a]: "A4" }, "v6");
		await runSync(ctx, { [a]: "A4" }, "v6");
		await runSync(ctx, { [a]: "A7" }, "v7");
		expect(ctx.vault.text(`${ROOT}/${b}`)).toBe("B4 + mine");
		expect(trashedCount(ctx, `${ROOT}/${b}`)).toBe(0);
		expect((await ctx.stateStore.load())!.migrated).toEqual([]);
	});

	test("CAN-FAIL PROOF: without the hook the same sequence trashes the kept note on the second Sync", async () => {
		const { ctx, a, b } = await migratedWorld();
		ctx.sync.beforeManifestSave = null;
		await runSync(ctx, { [a]: "A4", [b]: "B4" }, "v4");
		ctx.vault.setText(`${ROOT}/${b}`, "B4 + mine");
		await runSync(ctx, { [a]: "A4" }, "v6");
		expect(trashedCount(ctx, `${ROOT}/${b}`)).toBe(0);
		await runSync(ctx, { [a]: "A4" }, "v6");
		expect(trashedCount(ctx, `${ROOT}/${b}`)).toBe(1);
	});
});
