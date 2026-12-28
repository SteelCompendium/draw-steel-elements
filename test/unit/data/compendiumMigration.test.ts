// SC-125 — the migration engine. Runs against a synthetic map (so the assertions
// read as prose rather than as compendium trivia) plus one pass over the SHIPPED map
// for the detection thresholds.
//
// The load-bearing tests, in order of how much they'd cost to get wrong:
//   1. rename-only — `fileManager.renameFile` and nothing else; zero trashes, zero deletes;
//   2. the handoff — after migrating, the NEXT sync updates the moved files in place
//      instead of skipping them as user content (without the manifest adoption step
//      the migration would strand every file at legacy content forever);
//   3. the trigger — never fires on a fresh install;
//   4. idempotency, abort, occupied destinations.
import {
	CHECKPOINT_INTERVAL, CompendiumMigrationService, LEGACY_DETECTION_THRESHOLD,
	backupFolderName, describePlan, migrationMap,
} from "@/data/CompendiumMigration";
import type { ExecuteOptions, MigrationMap } from "@/data/CompendiumMigration";
import { CompendiumSyncService } from "@/data/CompendiumSyncService";
import { ManifestStore, MANIFEST_SCHEMA_VERSION, sha256Hex } from "@/data/manifest";
import type { CompendiumManifest } from "@/data/manifest";
import { MigrationStateStore, emptyMigrationState } from "@/data/migrationState";
import { makeFakeApp } from "../../fakes/fakeObsidian";

const MIGRATION_MAP = migrationMap();

const ROOT = "DS Compendium";

const bytes = (text: string) => new TextEncoder().encode(text);

async function hashOf(text: string): Promise<string> {
	return (await sha256Hex(bytes(text))).slice(0, 16);
}

/** A three-entry map: one pristine, one we will edit, one historical (no hash). */
async function testMap(): Promise<MigrationMap> {
	return {
		schemaVersion: 1,
		oldSource: "SteelCompendium/data-md-dse",
		oldFinalRelease: "v3.20260403152914",
		oldReleasesCovered: 243,
		newSource: "SteelCompendium/data-unified",
		newFormat: "md-dse",
		newLocale: "en",
		newSnapshot: "test",
		newRelease: "v4.20260803143953",
		counts: {},
		paths: {
			"Rules/Careers/Disciple.md": ["career/disciple.md", await hashOf("disciple text")],
			"Rules/Careers/Sage.md": ["career/sage.md", await hashOf("sage text")],
			"Careers/Retired.md": ["career/retired.md"],
		},
	};
}

/** N entries `Old/i.md` → `new/i.md`, enough to cross a checkpoint boundary. */
async function bigMap(count: number): Promise<MigrationMap> {
	const map = await testMap();
	map.paths = {};
	for (let i = 0; i < count; i++) {
		map.paths[`Old/file-${String(i).padStart(4, "0")}.md`] = [`new/file-${String(i).padStart(4, "0")}.md`];
	}
	return map;
}

async function setup(map?: MigrationMap) {
	const { app, vault, fileManager, metadataCache } = makeFakeApp();
	const store = new ManifestStore(app, "draw-steel-elements");
	const stateStore = new MigrationStateStore(app, "draw-steel-elements");
	const service = new CompendiumMigrationService(app, store, stateStore, map ?? (await testMap()));
	return { app, vault, fileManager, metadataCache, store, stateStore, service };
}

/** A second service over the SAME vault + stores — models a plugin reload. */
async function reopen(
	ctx: Awaited<ReturnType<typeof setup>>,
	map?: MigrationMap,
): Promise<CompendiumMigrationService> {
	return new CompendiumMigrationService(
		ctx.app, ctx.store, ctx.stateStore, map ?? (await testMap()));
}

function seedLegacyVault(vault: ReturnType<typeof makeFakeApp>["vault"]): void {
	vault.setText(`${ROOT}/Rules/Careers/Disciple.md`, "disciple text");
	vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text");
	vault.setText(`${ROOT}/Rules/_Index.md`, "an index page with no counterpart");
	vault.setText(`${ROOT}/My Homebrew.md`, "mine");
}

describe("detect — the trigger", () => {
	test("a fresh install never trips it: empty vault, no compendium folder", async () => {
		const { service } = await setup();
		const detection = service.detect(ROOT);
		expect(detection.filesInRoot).toBe(0);
		expect(detection.legacyPaths).toBe(0);
		expect(detection.isLegacyLayout).toBe(false);
	});

	test("a folder of the user's own notes never trips it, however many files it holds", async () => {
		const { vault, service } = await setup();
		for (let i = 0; i < 200; i++) vault.setText(`${ROOT}/session-notes/${i}.md`, "notes");
		const detection = service.detect(ROOT);
		expect(detection.filesInRoot).toBe(200);
		expect(detection.legacyPaths).toBe(0);
		expect(detection.isLegacyLayout).toBe(false);
	});

	// The threshold is pinned to its literal value on purpose. Writing these two tests
	// in terms of the constant would make them self-adjusting — lowering the threshold
	// to 1 would still "pass", which is exactly the regression they exist to catch.
	test("the documented threshold is 20", () => {
		expect(LEGACY_DETECTION_THRESHOLD).toBe(20);
	});

	test("five coincidental legacy paths are not a compendium — no prompt", async () => {
		const { app, vault } = await setup();
		const service = new CompendiumMigrationService(
			app, new ManifestStore(app, "x"), new MigrationStateStore(app, "x"), MIGRATION_MAP);
		for (const path of Object.keys(MIGRATION_MAP.paths).slice(0, 5)) {
			vault.setText(`${ROOT}/${path}`, "x");
		}
		const detection = service.detect(ROOT);
		expect(detection.legacyPaths).toBe(5);
		expect(detection.isLegacyLayout).toBe(false);
	});

	test("twenty of them is a legacy install", async () => {
		const { app, vault } = await setup();
		const service = new CompendiumMigrationService(
			app, new ManifestStore(app, "x"), new MigrationStateStore(app, "x"), MIGRATION_MAP);
		for (const path of Object.keys(MIGRATION_MAP.paths).slice(0, 20)) {
			vault.setText(`${ROOT}/${path}`, "x");
		}
		expect(service.detect(ROOT).isLegacyLayout).toBe(true);
	});

	test("an already-migrated vault reads as new-layout, not legacy", async () => {
		const { vault, service } = await setup();
		vault.setText(`${ROOT}/career/disciple.md`, "disciple text");
		vault.setText(`${ROOT}/career/sage.md`, "sage text");
		const detection = service.detect(ROOT);
		expect(detection.legacyPaths).toBe(0);
		expect(detection.newLayoutPaths).toBe(2);
		expect(detection.isLegacyLayout).toBe(false);
	});
});

// SC-653 — does a folder LOOK like a compendium? The one question the "Existing compendium folder found" window asks before it offers to
// trash the folder. A compendium file is a file at a known compendium path (the same two counts `detect` makes) or one whose own frontmatter
// (`file_dpath` + `file_basename`) names the path it sits at. At least LEGACY_DETECTION_THRESHOLD of them make a compendium.
describe("assessFolder — does the folder look like a compendium (SC-653)", () => {
	/** `count` files at paths the shipped map does not know, each carrying frontmatter that names its own path (as the cache would hold it). */
	function seedSelfLocating(ctx: Awaited<ReturnType<typeof setup>>, count: number, root = ROOT, offset = 0): string[] {
		const rels: string[] = [];
		for (let i = offset; i < offset + count; i++) {
			const rel = `kobold/statblock/kobold-${i}.md`;
			ctx.vault.setText(`${root}/${rel}`, "body");
			ctx.metadataCache.frontmatter.set(`${root}/${rel}`, { file_dpath: "kobold/statblock", file_basename: `kobold-${i}` });
			rels.push(rel);
		}
		return rels;
	}
	const shippedService = async (): Promise<Awaited<ReturnType<typeof setup>>> => {
		const ctx = await setup();
		return { ...ctx, service: new CompendiumMigrationService(ctx.app, ctx.store, ctx.stateStore, MIGRATION_MAP) };
	};
	const newLayoutPaths = (count: number): string[] => {
		const keys = new Set(Object.keys(MIGRATION_MAP.paths));
		return [...new Set(Object.values(MIGRATION_MAP.paths).map((entry) => entry[0]))].filter((p) => !keys.has(p)).slice(0, count);
	};

	test("a folder of the user's own notes does not look like a compendium, and counts every file", async () => {
		const { vault, service } = await setup();
		for (let i = 0; i < 200; i++) vault.setText(`${ROOT}/session-notes/${i}.md`, "notes");
		expect(service.assessFolder(ROOT)).toEqual({ root: ROOT, filesInRoot: 200, compendiumFiles: 0, looksLikeCompendium: false });
	});

	test("a folder with no file in it (missing, or only empty folders) holds 0 files", async () => {
		const { vault, service } = await setup();
		expect(service.assessFolder(ROOT).filesInRoot).toBe(0);
		vault.folders.add(ROOT);
		vault.folders.add(`${ROOT}/class`);
		expect(service.assessFolder(ROOT)).toMatchObject({ filesInRoot: 0, compendiumFiles: 0, looksLikeCompendium: false });
	});

	test("the vault root is never assessed", async () => {
		const { vault, service } = await setup();
		vault.setText("Notes/a.md", "x");
		expect(service.assessFolder("/")).toMatchObject({ filesInRoot: 0, looksLikeCompendium: false });
		expect(service.assessFolder("")).toMatchObject({ filesInRoot: 0, looksLikeCompendium: false });
	});

	test("twenty files at 7.0.0 compendium paths look like a compendium; nineteen do not", async () => {
		const ctx = await shippedService();
		const paths = newLayoutPaths(20);
		expect(paths).toHaveLength(20);
		for (const rel of paths.slice(0, 19)) ctx.vault.setText(`${ROOT}/${rel}`, "x");
		expect(ctx.service.assessFolder(ROOT)).toMatchObject({ filesInRoot: 19, compendiumFiles: 19, looksLikeCompendium: false });
		ctx.vault.setText(`${ROOT}/${paths[19]}`, "x");
		expect(ctx.service.assessFolder(ROOT)).toMatchObject({ filesInRoot: 20, compendiumFiles: 20, looksLikeCompendium: true });
	});

	test("the path count is the same one detect() makes: legacy paths plus 7.0.0 paths", async () => {
		const ctx = await shippedService();
		for (const rel of Object.keys(MIGRATION_MAP.paths).slice(0, 12)) ctx.vault.setText(`${ROOT}/${rel}`, "x");
		for (const rel of newLayoutPaths(8)) ctx.vault.setText(`${ROOT}/${rel}`, "x");
		const detection = ctx.service.detect(ROOT);
		const assessment = ctx.service.assessFolder(ROOT);
		expect(assessment.compendiumFiles).toBe(detection.legacyPaths + detection.newLayoutPaths);
		expect(assessment.filesInRoot).toBe(detection.filesInRoot);
		expect(assessment.looksLikeCompendium).toBe(true);
	});

	test("files whose frontmatter names their own path count too (a data-unified tree is mostly such files)", async () => {
		const ctx = await setup();
		seedSelfLocating(ctx, 19);
		expect(ctx.service.assessFolder(ROOT)).toMatchObject({ filesInRoot: 19, compendiumFiles: 19, looksLikeCompendium: false });
		seedSelfLocating(ctx, 1, ROOT, 19);
		expect(ctx.service.assessFolder(ROOT)).toMatchObject({ filesInRoot: 20, compendiumFiles: 20, looksLikeCompendium: true });
	});

	test("a file at a mapped path that also names itself is counted once", async () => {
		const ctx = await shippedService();
		const [rel] = newLayoutPaths(1);
		ctx.vault.setText(`${ROOT}/${rel}`, "x");
		const slash = rel.lastIndexOf("/");
		ctx.metadataCache.frontmatter.set(`${ROOT}/${rel}`, { file_dpath: rel.slice(0, slash), file_basename: rel.slice(slash + 1).replace(/\.md$/, "") });
		expect(ctx.service.assessFolder(ROOT).compendiumFiles).toBe(1);
	});

	test("a user note that merely shares a basename with a compendium file is not counted", async () => {
		const ctx = await setup();
		// twenty notes of the user's, each carrying a compendium file's basename, in the wrong folder or with no folder key at all
		for (let i = 0; i < 10; i++) {
			ctx.vault.setText(`${ROOT}/Mine/kobold-${i}.md`, "mine");
			ctx.metadataCache.frontmatter.set(`${ROOT}/Mine/kobold-${i}.md`, { file_dpath: "kobold/statblock", file_basename: `kobold-${i}` });
			ctx.vault.setText(`${ROOT}/Loose/ogre-${i}.md`, "mine");
			ctx.metadataCache.frontmatter.set(`${ROOT}/Loose/ogre-${i}.md`, { file_basename: `ogre-${i}` });
		}
		expect(ctx.service.assessFolder(ROOT)).toEqual({ root: ROOT, filesInRoot: 20, compendiumFiles: 0, looksLikeCompendium: false });
	});

	test("frontmatter that is not text (a number, a list) never counts, and never throws", async () => {
		const ctx = await setup();
		ctx.vault.setText(`${ROOT}/a/b.md`, "x");
		ctx.metadataCache.frontmatter.set(`${ROOT}/a/b.md`, { file_dpath: ["a"], file_basename: 5 });
		ctx.vault.setText(`${ROOT}/c.md`, "x");
		ctx.metadataCache.frontmatter.set(`${ROOT}/c.md`, { file_dpath: 1, file_basename: "c" });
		expect(ctx.service.assessFolder(ROOT).compendiumFiles).toBe(0);
	});

	test("a file the metadata cache has nothing for falls back to its path alone", async () => {
		const ctx = await setup();
		seedSelfLocating(ctx, 25);
		ctx.metadataCache.frontmatter.clear(); // start-up: the cache has not read the files yet
		expect(ctx.service.assessFolder(ROOT)).toMatchObject({ filesInRoot: 25, compendiumFiles: 0, looksLikeCompendium: false });
	});

	test("a compendium with a few notes of the user's: the other files are counted", async () => {
		const ctx = await setup();
		seedSelfLocating(ctx, 30);
		ctx.vault.setText(`${ROOT}/My homebrew.md`, "mine");
		ctx.vault.setText(`${ROOT}/Session/1.md`, "mine");
		ctx.vault.setText(`${ROOT}/Session/2.md`, "mine");
		const a = ctx.service.assessFolder(ROOT);
		expect(a).toMatchObject({ filesInRoot: 33, compendiumFiles: 30, looksLikeCompendium: true });
		expect(a.filesInRoot - a.compendiumFiles).toBe(3);
	});

	test("compendium paths are counted relative to the folder: a PARENT of a compendium folder does not look like one", async () => {
		const ctx = await shippedService();
		for (const rel of newLayoutPaths(25)) ctx.vault.setText(`Notes/${ROOT}/${rel}`, "x");
		for (let i = 0; i < 25; i++) {
			ctx.vault.setText(`Notes/${ROOT}/kobold/statblock/kobold-${i}.md`, "x");
			ctx.metadataCache.frontmatter.set(`Notes/${ROOT}/kobold/statblock/kobold-${i}.md`, { file_dpath: "kobold/statblock", file_basename: `kobold-${i}` });
		}
		ctx.vault.setText("Notes/Session 1.md", "mine");
		expect(ctx.service.assessFolder("Notes")).toMatchObject({ filesInRoot: 51, compendiumFiles: 0, looksLikeCompendium: false });
		expect(ctx.service.assessFolder(`Notes/${ROOT}`)).toMatchObject({ compendiumFiles: 50, looksLikeCompendium: true });
	});

	test("a sibling folder whose name starts the same is not under the folder", async () => {
		const ctx = await setup();
		ctx.vault.setText(`${ROOT} Notes/x.md`, "x");
		expect(ctx.service.assessFolder(ROOT).filesInRoot).toBe(0);
	});
});

describe("plan — the dry run", () => {
	test("maps what it knows, leaves what it doesn't, and touches nothing", async () => {
		const { vault, fileManager, service } = await setup();
		seedLegacyVault(vault);
		const before = new Map(vault.files);

		const plan = await service.plan(ROOT);
		expect(plan.renames.map((r) => [r.oldRelative, r.newRelative])).toEqual([
			["Rules/Careers/Disciple.md", "career/disciple.md"],
			["Rules/Careers/Sage.md", "career/sage.md"],
		]);
		expect(plan.unmapped.sort()).toEqual([`${ROOT}/My Homebrew.md`, `${ROOT}/Rules/_Index.md`]);
		expect(plan.blocked).toEqual([]);

		expect([...vault.files.keys()].sort()).toEqual([...before.keys()].sort());
		expect(fileManager.renamed).toEqual([]);
		expect(fileManager.trashed).toEqual([]);
	});

	test("flags a file whose content differs from the final legacy release — and still plans to move it", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text WITH MY OWN NOTES");
		const plan = await service.plan(ROOT);
		expect(plan.renames.map((r) => [r.oldRelative, r.modified])).toEqual([
			["Rules/Careers/Disciple.md", false],
			["Rules/Careers/Sage.md", true],
		]);
	});

	test("a historical-only path (no shipped hash) reports modified: null, not a false alarm", async () => {
		const { vault, service } = await setup();
		vault.setText(`${ROOT}/Careers/Retired.md`, "anything at all");
		const plan = await service.plan(ROOT);
		expect(plan.renames).toHaveLength(1);
		expect(plan.renames[0].modified).toBeNull();
	});

	test("a file already sitting at the destination blocks that move — nothing is overwritten", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		vault.setText(`${ROOT}/career/disciple.md`, "SOMETHING ELSE ALREADY HERE");
		const plan = await service.plan(ROOT);
		expect(plan.renames.map((r) => r.oldRelative)).toEqual(["Rules/Careers/Sage.md"]);
		expect(plan.blocked).toEqual([
			{ fromPath: `${ROOT}/Rules/Careers/Disciple.md`, toPath: `${ROOT}/career/disciple.md` },
		]);
	});

	test("describePlan says the numbers out loud, including that nothing is deleted", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		const text = describePlan(await service.plan(ROOT));
		expect(text).toContain("2 file(s) will be moved");
		expect(text).toContain("nothing is deleted");
		expect(text).toContain("Rules/Careers/Disciple.md  →  career/disciple.md");
	});
});

describe("execute — the move", () => {
	test("moves via fileManager.renameFile ONLY: no trash, no delete, content preserved", async () => {
		const { vault, fileManager, service } = await setup();
		seedLegacyVault(vault);
		const report = await service.execute(await service.plan(ROOT), { writeReportNote: false });

		expect(fileManager.renamed).toEqual([
			{ from: `${ROOT}/Rules/Careers/Disciple.md`, to: `${ROOT}/career/disciple.md` },
			{ from: `${ROOT}/Rules/Careers/Sage.md`, to: `${ROOT}/career/sage.md` },
		]);
		expect(fileManager.trashed).toEqual([]);
		expect(report.migrated).toHaveLength(2);
		expect(report.failed).toEqual([]);
		expect(vault.text(`${ROOT}/career/disciple.md`)).toBe("disciple text");
		// The files it was never told about are exactly as they were.
		expect(vault.text(`${ROOT}/My Homebrew.md`)).toBe("mine");
		expect(vault.text(`${ROOT}/Rules/_Index.md`)).toBe("an index page with no counterpart");
		expect(report.unmapped.sort()).toEqual([`${ROOT}/My Homebrew.md`, `${ROOT}/Rules/_Index.md`]);
	});

	test("creates the destination folders on the way", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		expect(vault.folders.has(`${ROOT}/career`)).toBe(false);
		await service.execute(await service.plan(ROOT), { writeReportNote: false });
		expect(vault.folders.has(`${ROOT}/career`)).toBe(true);
	});

	test("is idempotent: a second run has nothing left to plan", async () => {
		const { vault, fileManager, service } = await setup();
		seedLegacyVault(vault);
		await service.execute(await service.plan(ROOT), { writeReportNote: false });
		const renamesAfterFirstRun = fileManager.renamed.length;

		const second = await service.plan(ROOT);
		expect(second.renames).toEqual([]);
		await service.execute(second, { writeReportNote: false });
		expect(fileManager.renamed).toHaveLength(renamesAfterFirstRun);
	});

	test("abort stops the run, reports what is left, and leaves the moved files moved", async () => {
		const { vault, fileManager, service } = await setup();
		seedLegacyVault(vault);
		vault.setText(`${ROOT}/Careers/Retired.md`, "retired");
		const plan = await service.plan(ROOT);
		expect(plan.renames).toHaveLength(3);

		let moved = 0;
		const report = await service.execute(plan, {
			writeReportNote: false,
			// Count MOVES only: the backup phase reports progress too, and aborting on
			// its very first tick would test a different thing (covered separately).
			onProgress: (_done, _total, phase) => { if (phase === "move") moved++; },
			shouldAbort: () => moved >= 1, // stop after the first file completes
		});
		expect(report.aborted).toBe(true);
		expect(report.migrated).toHaveLength(1);
		expect(report.remaining).toBe(2);
		expect(fileManager.renamed).toHaveLength(1);
		// Everything not reached is untouched — an aborted run is not a broken vault.
		expect(vault.text(`${ROOT}/Rules/Careers/Sage.md`)).toBe("sage text");
	});

	test("a rename that throws is reported and the rest still run", async () => {
		const { vault, fileManager, service } = await setup();
		seedLegacyVault(vault);
		jest.spyOn(fileManager, "renameFile").mockImplementationOnce(() => {
			throw new Error("Obsidian said no");
		});
		const report = await service.execute(await service.plan(ROOT), { writeReportNote: false });
		expect(report.failed).toEqual([{
			fromPath: `${ROOT}/Rules/Careers/Disciple.md`,
			toPath: `${ROOT}/career/disciple.md`,
			error: "Obsidian said no",
		}]);
		expect(report.migrated.map((r) => r.newRelative)).toEqual(["career/sage.md"]);
	});

	test("reports a modified file as migrated AND flagged", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text, edited by me");
		const report = await service.execute(await service.plan(ROOT), { writeReportNote: false });
		expect(report.migrated).toHaveLength(2);
		expect(report.migratedModified.map((r) => r.newRelative)).toEqual(["career/sage.md"]);
		expect(vault.text(`${ROOT}/career/sage.md`)).toBe("sage text, edited by me");
	});
});

describe("the handoff to the sync engine", () => {
	test("adopts the moved files into the manifest, at their NEW relative paths", async () => {
		const { vault, store, service } = await setup();
		seedLegacyVault(vault);
		await service.execute(await service.plan(ROOT), { writeReportNote: false });

		const manifest = (await store.load())!;
		expect(Object.keys(manifest.files).sort()).toEqual(["career/disciple.md", "career/sage.md"]);
		expect(manifest.files["career/disciple.md"]).toBe(await sha256Hex(bytes("disciple text")));
		expect(manifest.root).toBe(ROOT);
		// Never a real data-unified tag: an update is still owed.
		expect(manifest.releaseTag).toBe("migrated:v3.20260403152914");
	});

	test("THE POINT: the next sync UPDATES the moved files instead of skipping them as user content", async () => {
		const { app, vault, store, service } = await setup();
		seedLegacyVault(vault);
		await service.execute(await service.plan(ROOT), { writeReportNote: false });

		const sync = new CompendiumSyncService(app, store);
		const incoming = new Map([
			["career/disciple.md", bytes("NEW disciple text")],
			["career/sage.md", bytes("NEW sage text")],
		]);
		const { report } = await sync.applySync(
			incoming, await store.load(), { root: ROOT, locale: "en" }, "v4.new");

		expect(report.updated.sort()).toEqual(["career/disciple.md", "career/sage.md"]);
		expect(report.skippedConflicts).toEqual([]);
		expect(vault.text(`${ROOT}/career/disciple.md`)).toBe("NEW disciple text");
	});

	test("CAN-FAIL PROOF: without the migration the same sync skips both as squatters", async () => {
		const { app, vault, store } = await setup();
		// Same end state, reached WITHOUT migrating (files placed at the new paths with
		// no manifest) — the sync must refuse to touch them.
		vault.setText(`${ROOT}/career/disciple.md`, "disciple text");
		vault.setText(`${ROOT}/career/sage.md`, "sage text");

		const sync = new CompendiumSyncService(app, store);
		const incoming = new Map([
			["career/disciple.md", bytes("NEW disciple text")],
			["career/sage.md", bytes("NEW sage text")],
		]);
		const { report } = await sync.applySync(incoming, null, { root: ROOT, locale: "en" }, "v4.new");

		expect(report.updated).toEqual([]);
		expect(report.skippedConflicts.sort()).toEqual(["career/disciple.md", "career/sage.md"]);
		expect(vault.text(`${ROOT}/career/disciple.md`)).toBe("disciple text");
	});

	test("merges into an existing manifest rather than replacing it", async () => {
		const { vault, store, service } = await setup();
		await store.save({
			schemaVersion: 1, source: "SteelCompendium/data-unified", releaseTag: "v4.real",
			locale: "en", format: "md-dse", root: ROOT, syncedAt: "2026-08-01T00:00:00.000Z",
			files: { "rule/combat/turn.md": "deadbeef" },
		});
		seedLegacyVault(vault);
		await service.execute(await service.plan(ROOT), { writeReportNote: false });

		const manifest = (await store.load())!;
		expect(Object.keys(manifest.files).sort())
			.toEqual(["career/disciple.md", "career/sage.md", "rule/combat/turn.md"]);
		expect(manifest.releaseTag).toBe("v4.real"); // a real tag is never overwritten
	});

	// SC-706: the Destination was changed to a folder holding a pre-7.0.0 compendium and the migration ran
	// there. The manifest still belongs to the OLD folder; the run must re-key it to the folder it moved
	// files into, or the next sync skips every moved file as user content forever.
	describe.each([
		["the old folder's manifest lists the same rels", true],
		["the old folder's manifest lists other rels", false],
	])("SC-706 a migration into a changed Destination (%s)", (_name, sameRels) => {
		const OLD = "Old Root";
		async function arrange() {
			const ctx = await setup();
			const oldFiles: Record<string, string> = sameRels
				? { "career/disciple.md": await sha256Hex(bytes("v4 disciple")), "career/sage.md": await sha256Hex(bytes("v4 sage")) }
				: { "rule/combat/turn.md": await sha256Hex(bytes("turn")) };
			await ctx.store.save({
				schemaVersion: 1, source: "SteelCompendium/data-unified", releaseTag: "v4.old",
				locale: "en", format: "md-dse", root: OLD, syncedAt: "2026-08-01T00:00:00.000Z", files: oldFiles,
			});
			seedLegacyVault(ctx.vault);
			await ctx.service.execute(await ctx.service.plan(ROOT), { writeReportNote: false });
			return ctx;
		}

		test("the manifest moves to the migrated folder and claims exactly the moved files", async () => {
			const { store } = await arrange();
			const manifest = (await store.load())!;
			expect(manifest.root).toBe(ROOT);
			expect(Object.keys(manifest.files).sort()).toEqual(["career/disciple.md", "career/sage.md"]);
			expect(manifest.files["career/disciple.md"]).toBe(await sha256Hex(bytes("disciple text")));
			// Never a real data-unified tag: the moved files are legacy content, an update is still owed.
			expect(manifest.releaseTag).toBe("migrated:v3.20260403152914");
		});

		test("THE POINT: the next sync into that folder updates the moved files instead of skipping them", async () => {
			const { app, vault, store } = await arrange();
			const sync = new CompendiumSyncService(app, store);
			const { report } = await sync.applySync(new Map([
				["career/disciple.md", bytes("NEW disciple text")],
				["career/sage.md", bytes("NEW sage text")],
			]), await store.load(), { root: ROOT, locale: "en" }, "v4.new");
			expect(report.skippedConflicts).toEqual([]);
			expect(report.updated.sort()).toEqual(["career/disciple.md", "career/sage.md"]);
			expect(vault.text(`${ROOT}/career/disciple.md`)).toBe("NEW disciple text");
		});
	});

	test("SC-706: reconcile() without the re-key flag (the one a sync runs first) leaves another folder's manifest where it is", async () => {
		const { store, stateStore, service, vault } = await setup();
		await store.save({
			schemaVersion: 1, source: "SteelCompendium/data-unified", releaseTag: "v4.old",
			locale: "en", format: "md-dse", root: "Old Root", syncedAt: "2026-08-01T00:00:00.000Z",
			files: { "rule/combat/turn.md": "deadbeef" },
		});
		await stateStore.save({ ...emptyMigrationState(ROOT), migrated: ["career/disciple.md"] });
		vault.setText(`${ROOT}/career/disciple.md`, "disciple text");
		expect(await service.reconcile(ROOT)).toBe(0);
		const manifest = (await store.load())!;
		expect(manifest.root).toBe("Old Root");
		expect(Object.keys(manifest.files)).toEqual(["rule/combat/turn.md"]);
	});

	test("SC-706: a second migration into ANOTHER Destination never claims the user's own note at a path the first run moved; the next sync leaves it alone", async () => {
		const MINE = "MY OWN notes, written by the user, at a compendium path";
		const { app, vault, store, service } = await setup();
		vault.setText("A/Rules/Careers/Disciple.md", "disciple text");
		vault.setText("A/Rules/Careers/Sage.md", "sage text");
		await service.execute(await service.plan("A"), { writeReportNote: false });
		const sync = new CompendiumSyncService(app, store);
		await sync.applySync(new Map([["career/disciple.md", bytes("v4 disciple")], ["career/sage.md", bytes("v4 sage")]]),
			await store.load(), { root: "A", locale: "en" }, "v4.latest");
		// B: a legacy Sage, and the user's own note at the 7.0.0 path the A run moved.
		vault.setText("B/Rules/Careers/Sage.md", "sage text");
		vault.setText("B/career/disciple.md", MINE);
		await service.execute(await service.plan("B"), { writeReportNote: false });
		const manifest = (await store.load())!;
		expect(manifest.root).toBe("B");
		expect(Object.keys(manifest.files)).toEqual(["career/sage.md"]); // only what THIS run moved
		const { report } = await sync.applySync(new Map([["career/disciple.md", bytes("v5 disciple")], ["career/sage.md", bytes("v5 sage")]]),
			manifest, { root: "B", locale: "en" }, "v5");
		expect(report.updated).toEqual(["career/sage.md"]);
		expect(report.skippedConflicts).toEqual(["career/disciple.md"]);
		expect(vault.text("B/career/disciple.md")).toBe(MINE);
	});

	test("GH #277: a file edited before a migration that ran again after a real Sync is not offered for the trash (the manifest keeps the Sync's release tag)", async () => {
		const { app, vault, store, service } = await setup();
		vault.setText("A/Rules/Careers/Disciple.md", "disciple text");
		await service.execute(await service.plan("A"), { writeReportNote: false });
		const sync = new CompendiumSyncService(app, store);
		sync.beforeManifestSave = () => service.forgetMovedPaths();
		sync.movedPaths = () => service.movedPaths();
		const release = new Map([["career/disciple.md", bytes("v4 disciple")]]);
		await sync.applySync(release, await store.load(), { root: "A", locale: "en" }, "v4.latest");
		// a second legacy file turns up, with the user's edits, and is migrated into the synced folder
		vault.setText("A/Rules/Careers/Sage.md", "sage text WITH MY OWN NOTES");
		await service.execute(await service.plan("A"), { writeReportNote: false });
		const manifest = (await store.load())!;
		expect(manifest.releaseTag).toBe("v4.latest");
		expect(manifest.files["career/sage.md"]).toBe(await sha256Hex(bytes("sage text WITH MY OWN NOTES")));
		const { report } = await sync.applySync(new Map([["career/disciple.md", bytes("v5 disciple")], ["career/sage.md", bytes("v5 sage")]]), manifest, { root: "B", locale: "en" }, "v5.latest");
		// the disciple file is offered although the release changed it: the first Sync took it off the moved list
		expect(report.leftInOldRoot).toEqual({ root: "A", files: { "career/disciple.md": manifest.files["career/disciple.md"] }, maybeEdited: 1 });
	});

	// markSettled(B) is covered through the plugin in syncOldRootWindow.test.ts; a run into B replaces the record the same way
	test("GH #277: movedPaths still names what was moved in A after runs into B and C replaced the record, and a real Sync empties it", async () => {
		const { stateStore, service, vault } = await setup();
		await stateStore.save({ ...emptyMigrationState("A"), migrated: ["career/old-run.md"] });
		vault.setText("B/Rules/Careers/Sage.md", "sage text");
		await service.execute(await service.plan("B"), { writeReportNote: false });
		vault.setText("C/Rules/Careers/Disciple.md", "disciple text");
		await service.execute(await service.plan("C"), { writeReportNote: false });
		expect((await stateStore.load())!.migrated).toEqual(["career/disciple.md"]);
		expect([...await service.movedPaths()].sort()).toEqual(["career/disciple.md", "career/old-run.md", "career/sage.md"]);
		await service.forgetMovedPaths();
		expect(await service.movedPaths()).toEqual([]);
		expect(await stateStore.load()).not.toHaveProperty("movedElsewhere");
	});

	test("GH #277: a real Sync empties the list of another folder's moves also when it is the only one left", async () => {
		const { stateStore, service } = await setup();
		await stateStore.save({ ...emptyMigrationState("B"), movedElsewhere: ["career/sage.md"] });
		await service.forgetMovedPaths();
		expect(await service.movedPaths()).toEqual([]);
	});

	test("GH #277: reconcile adopts nothing from movedElsewhere, also when the record and the manifest are this folder's", async () => {
		const { store, stateStore, service, vault } = await setup();
		const manifest: CompendiumManifest = {
			schemaVersion: MANIFEST_SCHEMA_VERSION, source: "SteelCompendium/data-unified", releaseTag: "v4.old",
			locale: "en", format: "md-dse", root: "B", syncedAt: "2026-08-01T00:00:00.000Z", files: {},
		};
		await store.save(manifest);
		// one real move beside it, so that reconcile does not stop at an empty `migrated`
		await stateStore.save({ ...emptyMigrationState("B"), migrated: ["career/disciple.md"], movedElsewhere: ["career/sage.md"] });
		vault.setText("B/career/disciple.md", "disciple text");
		vault.setText("B/career/sage.md", "the user's own note");
		expect(await service.reconcile("B", true)).toBe(1);
		expect(Object.keys((await store.load())!.files)).toEqual(["career/disciple.md"]);
	});

	test("GH #277: a stored movedElsewhere that is not a list is ignored", async () => {
		const { stateStore, service } = await setup();
		await stateStore.save({ ...emptyMigrationState("A"), migrated: ["career/sage.md"], movedElsewhere: { a: 1 } as unknown as string[] });
		expect(await service.movedPaths()).toEqual(["career/sage.md"]);
	});

	test("SC-706: reconcile(root, rekey) adopts nothing from a state recorded for ANOTHER folder (the manifest stays put)", async () => {
		const { store, stateStore, service, vault } = await setup();
		const manifest: CompendiumManifest = {
			schemaVersion: MANIFEST_SCHEMA_VERSION, source: "SteelCompendium/data-unified", releaseTag: "v4.old",
			locale: "en", format: "md-dse", root: "A", syncedAt: "2026-08-01T00:00:00.000Z", files: { "career/sage.md": "deadbeef" },
		};
		await store.save(manifest);
		await stateStore.save({ ...emptyMigrationState("A"), migrated: ["career/disciple.md"] });
		vault.setText("B/career/disciple.md", "the user's own note");
		expect(await service.reconcile("B", true)).toBe(0);
		expect(await store.load()).toEqual(manifest);
	});

	test("SC-706: a run into another folder replaces the stored state, so the old folder's moved paths are not carried over", async () => {
		const { stateStore, service, vault } = await setup();
		await stateStore.save({ ...emptyMigrationState("A"), migrated: ["career/old-run.md"] });
		vault.setText("B/Rules/Careers/Sage.md", "sage text");
		await service.execute(await service.plan("B"), { writeReportNote: false });
		const state = (await stateStore.load())!;
		expect(state.root).toBe("B");
		expect(state.migrated).toEqual(["career/sage.md"]);
	});

	test("SC-706: a run STOPPED in A, then the Destination set to B (the user's own notes): markSettled(B) + Keep everything + a second sync never claim or overwrite the user's note", async () => {
		const MINE = "MY OWN sage notes";
		const { app, vault, store, stateStore, service } = await setup();
		const sync = new CompendiumSyncService(app, store);
		const release = (v: string) => new Map([["career/disciple.md", bytes(`${v} disciple`)], ["career/sage.md", bytes(`${v} sage`)]]);
		vault.setText("A/Rules/Careers/Disciple.md", "disciple text");
		vault.setText("A/Rules/Careers/Sage.md", "sage text");
		let moved = 0;
		const stopped = await service.execute(await service.plan("A"), {
			writeReportNote: false,
			onProgress: (_d, _t, phase) => { if (phase === "move") moved++; },
			shouldAbort: () => moved >= 1,
		});
		expect(stopped.aborted).toBe(true);
		vault.setText("B/career/sage.md", MINE);
		vault.setText("B/Session 1.md", "my session");
		// Sync 1 into B, in main.syncCompendium's order: reconcile, pending + nothing to migrate -> markSettled, then the sync (Keep everything).
		await service.reconcile("B");
		expect(await service.isPending()).toBe(true);
		await service.markSettled("B");
		const state = (await stateStore.load())!;
		expect(state.root).toBe("B");
		expect(state.migrated).toEqual([]);
		await sync.applySync(release("v5"), await store.load(), { root: "B", locale: "en" }, "v5");
		expect(vault.text("B/career/sage.md")).toBe(MINE);
		// Sync 2 (the manifest is "here" now: no window).
		await service.reconcile("B");
		const manifest = (await store.load())!;
		expect(manifest.files["career/sage.md"]).toBeUndefined();
		const { report } = await sync.applySync(release("v6"), manifest, { root: "B", locale: "en" }, "v6");
		expect(report.skippedConflicts).toContain("career/sage.md");
		expect(vault.text("B/career/sage.md")).toBe(MINE);
	});

	test("SC-706: markSettled for the SAME folder keeps the moved-paths record and only clears the flags", async () => {
		const { stateStore, service } = await setup();
		await stateStore.save({ ...emptyMigrationState("A"), migrated: ["career/sage.md"], declined: true });
		await service.markSettled("A");
		const state = (await stateStore.load())!;
		expect(state.migrated).toEqual(["career/sage.md"]);
		expect([state.declined, state.incomplete]).toEqual([false, false]);
	});

	test("SC-706: reconcile() without the re-key flag adopts nothing from a state recorded for ANOTHER folder than the manifest's", async () => {
		const { store, stateStore, service, vault } = await setup();
		const manifest: CompendiumManifest = {
			schemaVersion: MANIFEST_SCHEMA_VERSION, source: "SteelCompendium/data-unified", releaseTag: "v4.old",
			locale: "en", format: "md-dse", root: "A", syncedAt: "2026-08-01T00:00:00.000Z", files: {},
		};
		await store.save(manifest);
		await stateStore.save({ ...emptyMigrationState("B"), migrated: ["career/sage.md"] });
		vault.setText("A/career/sage.md", "the user's own note under A");
		expect(await service.reconcile("A")).toBe(0);
		expect(await store.load()).toEqual(manifest);
	});

	test("SC-706: an interrupted run RESUMED in the same folder still self-heals, also when the manifest belongs to another folder (the re-key branch)", async () => {
		const { app, vault, store, stateStore, service } = await setup();
		const sync = new CompendiumSyncService(app, store);
		await store.save({
			schemaVersion: MANIFEST_SCHEMA_VERSION, source: "SteelCompendium/data-unified", releaseTag: "v4.latest",
			locale: "en", format: "md-dse", root: "Old", syncedAt: "2026-08-01T00:00:00.000Z", files: { "rule/turn.md": "x" },
		});
		vault.setText("B/Rules/Careers/Disciple.md", "disciple text");
		vault.setText("B/Rules/Careers/Sage.md", "sage text");
		let moved = 0;
		const realSave = store.save.bind(store);
		let failSaves = true;
		jest.spyOn(store, "save").mockImplementation(async (m) => { if (failSaves) throw new Error("disk full"); return realSave(m); });
		await service.execute(await service.plan("B"), {
			writeReportNote: false,
			onProgress: (_d, _t, phase) => { if (phase === "move") moved++; },
			shouldAbort: () => moved >= 1,
		});
		failSaves = false;
		expect((await stateStore.load())!.root).toBe("B");
		await service.execute(await service.plan("B"), { writeReportNote: false });
		const manifest = (await store.load())!;
		expect(manifest.root).toBe("B");
		expect(Object.keys(manifest.files).sort()).toEqual(["career/disciple.md", "career/sage.md"]);
		const { report } = await sync.applySync(new Map([["career/disciple.md", bytes("v5 disciple")], ["career/sage.md", bytes("v5 sage")]]),
			manifest, { root: "B", locale: "en" }, "v5");
		expect(report.skippedConflicts).toEqual([]);
		expect(report.updated.sort()).toEqual(["career/disciple.md", "career/sage.md"]);
	});

	test("a run that moved nothing does not write a manifest at all", async () => {
		const { store, service } = await setup();
		const report = await service.execute(await service.plan(ROOT), { writeReportNote: false });
		expect(report.migrated).toEqual([]);
		expect(await store.load()).toBeNull();
	});
});

// ---------------------------------------------------------------------------
// Review fix round — the findings that had executable reproductions.
// ---------------------------------------------------------------------------

/**
 * Simulate PROCESS DEATH, not an orderly abort.
 *
 * The distinction is the whole of review round 2's H1: `shouldAbort` unwinds through
 * the `finally`, which is precisely the path a force-quit does NOT take. Here the run
 * is killed by making the Nth rename throw a sentinel that escapes `execute()`
 * entirely — every write that had already reached disk stays, and nothing that would
 * only have happened at the end does.
 */
async function crashDuring(
	ctx: Awaited<ReturnType<typeof setup>>,
	service: CompendiumMigrationService,
	afterRenames: number,
): Promise<void> {
	let done = 0;
	let hung = false;
	const real = ctx.fileManager.renameFile.bind(ctx.fileManager);
	const spy = jest.spyOn(ctx.fileManager, "renameFile").mockImplementation(async (file, to) => {
		// Death is not an exception — an exception would be CAUGHT (the engine records a
		// failed rename and carries on to its `finally`, which is the very thing a
		// force-quit skips). The Nth call simply never returns, the run is abandoned
		// mid-loop, and only what already reached disk survives.
		if (done >= afterRenames) {
			hung = true;
			return new Promise<void>(() => { /* the process is gone */ });
		}
		done++;
		await real(file, to);
	});
	const abandoned = service.execute(await service.plan(ROOT), { writeReportNote: false });
	void abandoned.catch(() => { /* nobody is left to hear it */ });

	// Wait for the hang, then for the on-disk state to go QUIESCENT — never a fixed
	// tick budget. A fixed budget is a race dressed up as a constant: a 250-file plan
	// with a 200-file reconcile behind it needs more turns of the loop than a 3-file
	// one, and the difference only shows up as an unreproducible failure once every
	// few thousand runs.
	let stable = 0;
	let previous = "";
	for (let tick = 0; tick < 5000 && stable < 5; tick++) {
		await new Promise((resolve) => setTimeout(resolve, 0));
		if (!hung) continue;
		const snapshot = JSON.stringify(await ctx.stateStore.load());
		if (snapshot === previous) stable++;
		else { stable = 0; previous = snapshot; }
	}
	expect(hung).toBe(true);   // the run really did reach the point of death
	expect(stable).toBe(5);    // …and everything it was going to write, it wrote
	spy.mockRestore();
}

describe("H1 — an interrupted run must not strand its files", () => {
	test("SCENARIO A: real process death mid-run, then re-run — EVERY moved file ends up managed", async () => {
		const ctx = await setup();
		seedLegacyVault(ctx.vault);
		ctx.vault.setText(`${ROOT}/Careers/Retired.md`, "retired");

		// Die after the first rename. Nothing unwinds: `execute()` is simply abandoned
		// mid-loop, so its `finally` never runs and the ONLY bookkeeping that survives is
		// what was already written to disk ahead of the work.
		await crashDuring(ctx, ctx.service, 1);

		// The offer must come back: `incomplete` was written BEFORE the loop, so it is
		// on disk no matter where the process died.
		const service2 = await reopen(ctx);
		expect(await service2.isPending()).toBe(true);

		await service2.execute(await service2.plan(ROOT), { writeReportNote: false });

		const manifest = (await ctx.store.load())!;
		expect(Object.keys(manifest.files).sort())
			.toEqual(["career/disciple.md", "career/retired.md", "career/sage.md"]);

		// …and the proof that this is the property that matters: the next sync updates
		// all three in place rather than skipping the run-1 file as a squatter.
		const sync = new CompendiumSyncService(ctx.app, ctx.store);
		const { report } = await sync.applySync(
			new Map([
				["career/disciple.md", bytes("NEW disciple")],
				["career/retired.md", bytes("NEW retired")],
				["career/sage.md", bytes("NEW sage")],
			]),
			await ctx.store.load(), { root: ROOT, locale: "en" }, "v4.new");
		expect(report.updated.sort())
			.toEqual(["career/disciple.md", "career/retired.md", "career/sage.md"]);
		expect(report.skippedConflicts).toEqual([]);
	});

	test("C1: death BEFORE the first checkpoint still leaves the moved file recorded", async () => {
		// The window that used to strand up to CHECKPOINT_INTERVAL-1 files. The
		// destinations are claimed write-ahead, before their renames, so the record is
		// already on disk when the process dies.
		const ctx = await setup();
		seedLegacyVault(ctx.vault);
		await crashDuring(ctx, ctx.service, 1);

		const state = (await ctx.stateStore.load())!;
		expect(state.migrated).toContain("career/disciple.md");
		expect(state.incomplete).toBe(true);

		// A bare reconcile — no further migration — is enough to rescue it.
		const service2 = await reopen(ctx);
		expect(await service2.reconcile(ROOT)).toBe(1);
		expect(Object.keys((await ctx.store.load())!.files)).toEqual(["career/disciple.md"]);
	});

	test("C3: a refused rename inside a window must not leave the next window's files unrecorded", async () => {
		// No crash needed — this run COMPLETES, and reports success. The old checkpoint
		// counted successful renames while the window slices counted plan indices, so
		// every entry that produced no rename slid the two apart: the entries in the gap
		// moved and were claimed by no window at all, and the next sync then treated them
		// as user content squatting on compendium paths.
		const REFUSED = 20;
		const TOTAL = CHECKPOINT_INTERVAL + 100;
		const map = await bigMap(TOTAL);
		const ctx = await setup(map);
		for (const oldPath of Object.keys(map.paths)) ctx.vault.setText(`${ROOT}/${oldPath}`, oldPath);

		let seen = 0;
		const real = ctx.fileManager.renameFile.bind(ctx.fileManager);
		jest.spyOn(ctx.fileManager, "renameFile").mockImplementation(async (file, to) => {
			if (seen++ < REFUSED) throw new Error("Obsidian refused this one");
			await real(file, to);
		});

		const report = await ctx.service.execute(await ctx.service.plan(ROOT), { writeReportNote: false });
		expect(report.aborted).toBe(false);
		expect(report.failed).toHaveLength(REFUSED);
		expect(report.migrated).toHaveLength(TOTAL - REFUSED);

		// EVERY file that actually moved is recorded — no gap between the windows.
		const recorded = new Set((await ctx.stateStore.load())!.migrated);
		const unrecorded = report.migrated
			.map((rename) => rename.newRelative)
			.filter((relative) => !recorded.has(relative));
		expect(unrecorded).toEqual([]);

		// …and the property that actually matters: the next sync strands none of them.
		const manifest = (await ctx.store.load())!;
		expect(Object.keys(manifest.files)).toHaveLength(TOTAL - REFUSED);
		const sync = new CompendiumSyncService(ctx.app, ctx.store);
		const incoming = new Map(report.migrated.map((rename) =>
			[rename.newRelative, bytes(`fresh ${rename.newRelative}`)] as const));
		const { report: syncReport } = await sync.applySync(
			incoming, manifest, { root: ROOT, locale: "en" }, "v4.new");
		expect(syncReport.skippedConflicts).toEqual([]);
		expect(syncReport.updated).toHaveLength(TOTAL - REFUSED);
	});

	test("C2: death AFTER a checkpoint still re-offers — it must never fall through to a silent sync", async () => {
		// The regression this round exists to kill. A checkpoint had written a manifest,
		// so `manifest === null` was false; `incomplete` was only set in the finally, so
		// `isPending()` was false too — and the next sync ran unprompted, created the
		// remaining destinations, and shut the door for good.
		const map = await bigMap(CHECKPOINT_INTERVAL + 50);
		const ctx = await setup(map);
		for (const oldPath of Object.keys(map.paths)) ctx.vault.setText(`${ROOT}/${oldPath}`, oldPath);

		await crashDuring(ctx, ctx.service, CHECKPOINT_INTERVAL + 10);

		// A checkpoint really did land a manifest — the condition that used to silence
		// the offer.
		const manifest = await ctx.store.load();
		expect(manifest).not.toBeNull();
		expect(Object.keys(manifest!.files).length).toBeGreaterThanOrEqual(CHECKPOINT_INTERVAL);

		// …and the offer still comes back.
		const service2 = await reopen(ctx, map);
		expect(await service2.isPending()).toBe(true);

		const second = await service2.plan(ROOT);
		expect(second.renames.length).toBe(50 - 10);
		await service2.execute(second, { writeReportNote: false });

		// Everything is managed, and nothing is left at a legacy path.
		const finalManifest = (await ctx.store.load())!;
		expect(Object.keys(finalManifest.files)).toHaveLength(CHECKPOINT_INTERVAL + 50);
		expect(await service2.isPending()).toBe(false);
	});

	test("reconcile() alone repairs an unadopted move, without any further migration", async () => {
		const ctx = await setup();
		seedLegacyVault(ctx.vault);
		let moved = 0;
		await ctx.service.execute(await ctx.service.plan(ROOT), {
			writeReportNote: false,
			onProgress: (_done, _total, phase) => { if (phase === "move") moved++; },
			shouldAbort: () => moved >= 1,
		});
		// Wipe the manifest the way a failed write or a restored backup might.
		await ctx.store.save({
			schemaVersion: 1, source: "SteelCompendium/data-unified", releaseTag: "v4.x",
			locale: "en", format: "md-dse", root: ROOT, syncedAt: "2026-08-01T00:00:00.000Z",
			files: {},
		});
		const service2 = await reopen(ctx);
		expect(await service2.reconcile(ROOT)).toBe(1);
		expect(Object.keys((await ctx.store.load())!.files)).toEqual(["career/disciple.md"]);
	});

	test("reconcile() claims ONLY what the migration moved — never a user note parked on a destination", async () => {
		const ctx = await setup();
		// No migration has ever run here; the user simply has a note at a path that
		// happens to be a migration destination. A "sweep every destination" adoption
		// would hand it to the next sync to overwrite.
		ctx.vault.setText(`${ROOT}/career/disciple.md`, "MY notes, at that path by coincidence");
		expect(await ctx.service.reconcile(ROOT)).toBe(0);
		expect(await ctx.store.load()).toBeNull();
	});
});

describe("H2 — declining or stopping must re-arm the offer", () => {
	test("markDeclined makes the migration pending; markSettled clears it", async () => {
		const { service } = await setup();
		expect(await service.isPending()).toBe(false);
		await service.markDeclined(ROOT);
		expect(await service.isPending()).toBe(true);
		await service.markSettled(ROOT);
		expect(await service.isPending()).toBe(false);
	});

	test("an aborted run leaves the migration pending", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		vault.setText(`${ROOT}/Careers/Retired.md`, "retired");
		let moved = 0;
		const report = await service.execute(await service.plan(ROOT), {
			writeReportNote: false,
			onProgress: (_done, _total, phase) => { if (phase === "move") moved++; },
			shouldAbort: () => moved >= 1,
		});
		expect(report.aborted).toBe(true);
		expect(await service.isPending()).toBe(true);
	});

	test("a completed run is not pending — and clears a decline recorded earlier", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		await service.markDeclined(ROOT);
		await service.execute(await service.plan(ROOT), { writeReportNote: false });
		expect(await service.isPending()).toBe(false);
	});
});

describe("H3 — the per-path lists survive the dialog", () => {
	test("writes a report note naming every skipped and flagged file", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text, edited by me");
		const report = await service.execute(await service.plan(ROOT));

		expect(report.reportNotePath).not.toBeNull();
		const note = vault.text(report.reportNotePath!)!;
		expect(note).toContain("career/sage.md");                    // flagged as modified
		expect(note).toContain(`${ROOT}/Rules/_Index.md`);           // unmapped
		expect(note).toContain(`${ROOT}/My Homebrew.md`);            // unmapped
		expect(note).toContain("Nothing was deleted");
		// The note must warn that the sync will overwrite the file the user edited.
		expect(note).toContain("overwrites them with the current official text");
	});

	test("the report note never overwrites an existing file", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		const first = await service.execute(await service.plan(ROOT));
		vault.setText(`${ROOT}/Rules/Careers/Disciple.md`, "disciple text");
		const second = await service.execute(await service.plan(ROOT));
		expect(second.reportNotePath).not.toBe(first.reportNotePath);
		expect(vault.text(first.reportNotePath!)).toBeDefined();
	});

	test("a no-op run writes no note at all", async () => {
		const { vault, service } = await setup();
		const report = await service.execute(await service.plan(ROOT));
		expect(report.reportNotePath).toBeNull();
		expect([...vault.files.keys()]).toEqual([]);
	});
});

// GH #339: the note claims Obsidian updated the links only when the setting was on when the move started.
describe("#339 — what the report note says about links", () => {
	const HEAD = `Moved **2** file(s) in \`${ROOT}\` to the 7.0.0 layout.`;
	const LEAD = "**Some links in your notes may need fixing.** ";
	const OFF = '"Automatically update internal links" was off when the move started, so where another note links to a ' +
		"moved file, Obsidian updated those links only if you told it to; a link it did not update may no longer work.";
	const UNKNOWN = "Where another note links to a moved file, Obsidian updated those links if " +
		'"Automatically update internal links" was on, or if it was off and you told it to; a link it did not update ' +
		"may no longer work.";
	const BACKUP_COPY = " Or it may open the copy in the backup folder instead of the moved file.";
	const FIX = 'To fix a link, open the note it is in and change the link to the file\'s new path. The list ' +
		'"Where each file went" at the end of this note gives the old and the new path of every file this run moved. ' +
		"In a link written as `[text](path)`, a space is written as `%20`: look the file up in the list with ordinary " +
		"spaces, and write the new path with `%20` for each space. Turning the setting on now (Settings → Files and " +
		"links) does not repair a link that is already broken.";
	const EARLIER = "**An earlier run stopped before it finished.** The files it moved are not listed in this note. If " +
		"that run wrote its own report note, look there for them, and for links to them that may need fixing.";
	// #353: the finishing run also counts the one file the stopped run moved.
	const IN_PLACE = "**1** file(s) were already at their 7.0.0 path, so this run left them where they are.";
	/** The note's paragraphs between its title and its first section. */
	const intro = (note: string) => note.split("\n\n## ")[0].split("\n\n").slice(1);
	const PAIRS = [
		`- \`${ROOT}/Rules/Careers/Disciple.md  →  ${ROOT}/career/disciple.md\``,
		`- \`${ROOT}/Rules/Careers/Sage.md  →  ${ROOT}/career/sage.md\``,
	];
	const list = (items: string[]) => [
		`## Where each file went — ${items.length}`, "", "The old path and the new path of every file this run moved.", "", ...items,
	].join("\n");

	async function run(options: ExecuteOptions, seed = seedLegacyVault) {
		const { vault, service } = await setup();
		seed(vault);
		const report = await service.execute(await service.plan(ROOT), options);
		return { report, note: vault.text(report.reportNotePath!)! };
	}

	test("on: the opening paragraph claims the links were updated, and no list of moved files follows", async () => {
		const { report, note } = await run({ linksAutomatic: true });
		expect(report.linksAutomatic).toBe(true);
		expect(note.split("\n")[2]).toBe(`${HEAD} Obsidian updated the links in your notes. Nothing was deleted.`);
		expect(note).not.toContain("may need fixing");
		expect(note).not.toContain("Where each file went");
	});

	test.each<[string, ExecuteOptions, string]>([
		["off", { linksAutomatic: false }, OFF],
		["unknown (the option omitted)", {}, UNKNOWN],
		["unknown (null)", { linksAutomatic: null }, UNKNOWN],
	])("%s, no backups: no claim; the two links paragraphs, and every moved file's old and new path in the last section",
		async (_name, options, sentence) => {
			const { report, note } = await run(options);
			expect(report.linksAutomatic).toBe(options.linksAutomatic ?? null);
			expect(report.backedUp).toEqual([]);
			expect(intro(note)).toEqual([`${HEAD} Nothing was deleted.`, `${LEAD}${sentence}`, FIX]);
			expect(note.endsWith(`Remove them yourself whenever you like.\n\n${list(PAIRS)}`)).toBe(true);
		});

	const editedSage = (vault: Parameters<typeof seedLegacyVault>[0]) => {
		seedLegacyVault(vault);
		vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text, edited");
	};

	test.each<[string, false | null, string]>([["off", false, OFF], ["unknown", null, UNKNOWN]])(
		"%s, with a backup: the first paragraph also says a link may open the backup copy", async (_name, linksAutomatic, sentence) => {
			const { note } = await run({ linksAutomatic }, editedSage);
			const [opening, links, fix, backups] = intro(note);
			expect([opening, links, fix]).toEqual([`${HEAD} Nothing was deleted.`, `${LEAD}${sentence}${BACKUP_COPY}`, FIX]);
			expect(backups).toContain("**1 file(s) were copied to");
		});

	test("on, with a backup: no word about a link opening the backup copy", async () => {
		const { note } = await run({ linksAutomatic: true }, editedSage);
		expect(intro(note)).toHaveLength(2);
		expect(note).not.toContain("copy in the backup folder instead");
	});

	test.each([[true], [false], [null]])("nothing moved (the setting is %p): not a word about links, and no list", async (linksAutomatic) => {
		const { note } = await run({ linksAutomatic }, (vault) => vault.setText(`${ROOT}/My Homebrew.md`, "mine"));
		expect(note.split("\n")[2]).toBe(`Moved **0** file(s) in \`${ROOT}\` to the 7.0.0 layout. Nothing was deleted.`);
		expect(note).not.toMatch(/links in your notes|Where each file went|update internal links/);
	});

	test("a stopped run with the setting off lists only the files that run moved", async () => {
		let asks = 0;
		// Sage is edited, so the backup phase polls once before the move loop does: stop at the third poll.
		const { report, note } = await run({ linksAutomatic: false, shouldAbort: () => ++asks > 2 }, (vault) => {
			seedLegacyVault(vault);
			vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text, edited");
		});
		expect(report.migrated.map((r) => r.newRelative)).toEqual(["career/disciple.md"]);
		expect(report.aborted).toBe(true);
		expect(note.endsWith(list([PAIRS[0]]))).toBe(true);
		expect(note).not.toContain(PAIRS[1]);
	});

	// Three renames, so that the run that continues a stopped one can be stopped again.
	const three = (vault: Parameters<typeof seedLegacyVault>[0]) => {
		seedLegacyVault(vault);
		vault.setText(`${ROOT}/Careers/Retired.md`, "retired text");
	};
	/** A run stopped after one move, then the run(s) the user starts afterwards. */
	async function stopped(seed = seedLegacyVault) {
		const ctx = await setup();
		seed(ctx.vault);
		const go = async (options: ExecuteOptions) => {
			const report = await ctx.service.execute(await ctx.service.plan(ROOT), options);
			return { report, note: ctx.vault.text(report.reportNotePath!)! };
		};
		const stopAt = (moves: number) => () => ctx.fileManager.renamed.length >= moves;
		const first = await go({ linksAutomatic: false, shouldAbort: stopAt(1) });
		expect(first.report).toMatchObject({ aborted: true, continuesStoppedRun: false });
		expect(first.note).not.toContain("An earlier run stopped");
		return { ...ctx, go, stopAt };
	}
	const HEAD_ONE = `Moved **1** file(s) in \`${ROOT}\` to the 7.0.0 layout.`;

	test("a run that finishes a stopped one, setting off: after the links paragraphs, it points at the earlier note", async () => {
		const { go } = await stopped();
		const { report, note } = await go({ linksAutomatic: false });
		expect(report.continuesStoppedRun).toBe(true);
		// only this run's one file is in the list
		expect(intro(note)).toEqual([`${HEAD_ONE} Nothing was deleted.`, `${LEAD}${OFF}`, FIX, EARLIER, IN_PLACE]);
		expect(note.endsWith(list([PAIRS[1]]))).toBe(true);
	});

	test("a run that finishes a stopped one, setting on: the earlier-run paragraph is there all the same", async () => {
		const { go } = await stopped();
		const { note } = await go({ linksAutomatic: true });
		expect(intro(note)).toEqual([`${HEAD_ONE} Obsidian updated the links in your notes. Nothing was deleted.`, EARLIER, IN_PLACE]);
	});

	test("a finishing run that is stopped too: the earlier-run paragraph comes before \"Stopped early\"", async () => {
		const { go, stopAt } = await stopped(three);
		const { note } = await go({ linksAutomatic: true, shouldAbort: stopAt(2) });
		const paragraphs = intro(note);
		expect(paragraphs[1]).toBe(EARLIER);
		expect(paragraphs[2]).toBe(IN_PLACE);
		expect(paragraphs[3]).toContain("**Stopped early — 1 file(s) were not moved.**");
	});

	test("a run after a completed one says nothing about an earlier run", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		await service.execute(await service.plan(ROOT), { linksAutomatic: true });
		vault.setText(`${ROOT}/Careers/Retired.md`, "retired text");
		const report = await service.execute(await service.plan(ROOT), { linksAutomatic: true });
		expect(report.migrated).toHaveLength(1);
		expect(report.continuesStoppedRun).toBe(false);
		expect(vault.text(report.reportNotePath!)!).not.toContain("An earlier run stopped");
	});

	test("a declined offer is not an earlier run", async () => {
		const { vault, service, stateStore } = await setup();
		await stateStore.save({ ...emptyMigrationState(ROOT), declined: true });
		seedLegacyVault(vault);
		const report = await service.execute(await service.plan(ROOT), { linksAutomatic: true });
		expect(report.continuesStoppedRun).toBe(false);
		expect(vault.text(report.reportNotePath!)!).not.toContain("An earlier run stopped");
	});

	test("an unfinished run recorded for ANOTHER folder is not this run's earlier run", async () => {
		const { vault, service, stateStore } = await setup();
		await stateStore.save({ ...emptyMigrationState("Other folder"), incomplete: true });
		seedLegacyVault(vault);
		const report = await service.execute(await service.plan(ROOT), { linksAutomatic: true });
		expect(report.continuesStoppedRun).toBe(false);
		expect(vault.text(report.reportNotePath!)!).not.toContain("An earlier run stopped");
	});
});

// GH #353: the files a stopped run already moved are not "files with no 7.0.0 counterpart".
describe("#353 — a file already at its 7.0.0 path is counted, not listed", () => {
	const ALREADY = /already at their 7\.0\.0 path/;
	const stopAfterOneMove = (ctx: Awaited<ReturnType<typeof setup>>) => () => ctx.fileManager.renamed.length >= 1;
	const LEFT = [`${ROOT}/My Homebrew.md`, `${ROOT}/Rules/_Index.md`];

	test("after a stop, the next plan and the finishing run's note count the moved file and do not list it", async () => {
		const ctx = await setup();
		seedLegacyVault(ctx.vault);
		await ctx.service.execute(await ctx.service.plan(ROOT), { shouldAbort: stopAfterOneMove(ctx), writeReportNote: false });

		const plan = await ctx.service.plan(ROOT);
		expect(plan.renames.map((r) => r.oldRelative)).toEqual(["Rules/Careers/Sage.md"]);
		expect(plan.alreadyInPlace).toEqual([`${ROOT}/career/disciple.md`]);
		expect(plan.unmapped.sort()).toEqual(LEFT);
		expect(describePlan(plan)).toContain("1 file(s) are already at their 7.0.0 path — nothing to do for them.");
		expect(describePlan(plan)).toContain("2 file(s) have no 7.0.0 counterpart");

		const report = await ctx.service.execute(plan, { linksAutomatic: true });
		expect(report.alreadyInPlace).toEqual([`${ROOT}/career/disciple.md`]);
		expect(report.unmapped.sort()).toEqual(LEFT);
		const note = ctx.vault.text(report.reportNotePath!)!;
		expect(note).toContain("**1** file(s) were already at their 7.0.0 path, so this run left them where they are.");
		expect(note).toContain("## Left in place — no 7.0.0 counterpart — 2");
		expect(note).not.toContain(`${ROOT}/career/disciple.md`);
	});

	test("every file under the folder is in exactly one of renames, blocked, unmapped and alreadyInPlace", async () => {
		const map = await testMap();
		map.paths["Self/same.md"] = ["Self/same.md"]; // never shipped (validateMigrationMap refuses it): the planner's own guard
		const ctx = await setup(map);
		seedLegacyVault(ctx.vault);
		ctx.vault.setText(`${ROOT}/career/sage.md`, "occupies Sage's destination, and is itself at a 7.0.0 path");
		ctx.vault.setText(`${ROOT}/career/retired.md`, "already moved");
		ctx.vault.setText(`${ROOT}/Self/same.md`, "maps to itself");
		ctx.vault.setText("Elsewhere/career/disciple.md", "outside the folder: in no bucket");

		const plan = await ctx.service.plan(ROOT);
		expect(plan.renames.map((r) => r.fromPath)).toEqual([`${ROOT}/Rules/Careers/Disciple.md`]);
		expect(plan.blocked.map((b) => b.fromPath)).toEqual([`${ROOT}/Rules/Careers/Sage.md`]);
		expect(plan.unmapped.sort()).toEqual(LEFT);
		expect(plan.alreadyInPlace).toEqual([`${ROOT}/Self/same.md`, `${ROOT}/career/retired.md`, `${ROOT}/career/sage.md`]);
		const bucketed = [
			...plan.renames.map((r) => r.fromPath), ...plan.blocked.map((b) => b.fromPath), ...plan.unmapped, ...plan.alreadyInPlace,
		];
		expect(bucketed.sort()).toEqual([...ctx.vault.files.keys()].filter((p) => p.startsWith(`${ROOT}/`)).sort());
	});

	test("a file the engine put in a differently spelled existing folder still counts as already in place", async () => {
		const ctx = await setup();
		ctx.vault.setText(`${ROOT}/Rules/Careers/Disciple.md`, "disciple text");
		ctx.vault.setText(`${ROOT}/Career/keep.md`, "something already here");
		await ctx.service.execute(await ctx.service.plan(ROOT), { writeReportNote: false });
		expect(ctx.vault.text(`${ROOT}/Career/disciple.md`)).toBe("disciple text");

		const second = await ctx.service.plan(ROOT);
		expect(second.alreadyInPlace).toEqual([`${ROOT}/Career/disciple.md`]);
		expect(second.unmapped).toEqual([`${ROOT}/Career/keep.md`]);
	});

	// The file name is matched exactly. In the shipped map `Movement/Burrow.md` is a real pre-7.0.0 page with no
	// counterpart while `movement/burrow.md` is a 7.0.0 path: ignoring case there would count the old page as moved.
	test("the folder's letter case is ignored, the file name's is not (the shipped map)", async () => {
		const ctx = await setup(MIGRATION_MAP);
		ctx.vault.setText(`${ROOT}/Movement/Burrow.md`, "the old page");
		ctx.vault.setText(`${ROOT}/Movement/crawl.md`, "a moved file in the old folder spelling");
		const plan = await ctx.service.plan(ROOT);
		expect(plan.unmapped).toEqual([`${ROOT}/Movement/Burrow.md`]);
		expect(plan.alreadyInPlace).toEqual([`${ROOT}/Movement/crawl.md`]);
	});

	test("a first run says nothing about it: no line in the preview text or the note", async () => {
		const ctx = await setup();
		seedLegacyVault(ctx.vault);
		const plan = await ctx.service.plan(ROOT);
		expect(plan.alreadyInPlace).toEqual([]);
		expect(describePlan(plan)).not.toMatch(ALREADY);
		const report = await ctx.service.execute(plan);
		expect(ctx.vault.text(report.reportNotePath!)!).not.toMatch(ALREADY);
	});
});

describe("M3 — case-insensitive filesystems", () => {
	test("reuses an existing folder that differs only by case instead of making a second one", async () => {
		const ctx = await setup();
		ctx.vault.setText(`${ROOT}/Rules/Careers/Disciple.md`, "disciple text");
		// A vault that already carries `Career/` (capital C) — on macOS/Windows this IS
		// the folder `career/`, so creating the lowercase spelling must not happen.
		ctx.vault.setText(`${ROOT}/Career/keep.md`, "something already here");

		await ctx.service.execute(await ctx.service.plan(ROOT), { writeReportNote: false });
		expect(ctx.fileManager.renamed).toEqual([
			{ from: `${ROOT}/Rules/Careers/Disciple.md`, to: `${ROOT}/Career/disciple.md` },
		]);
		expect(ctx.vault.folders.has(`${ROOT}/career`)).toBe(false);
		expect(ctx.vault.text(`${ROOT}/Career/keep.md`)).toBe("something already here");
	});
});

describe("L1/L2 — progress never stalls", () => {
	test("plan() reports progress and finishes at total/total", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		const ticks: Array<[number, number]> = [];
		const plan = await service.plan(ROOT, (done, total) => ticks.push([done, total]));
		expect(ticks[ticks.length - 1]).toEqual([4, 4]);
		expect(plan.renames).toHaveLength(2);
	});

	test("execute() ticks for entries it SKIPS, not only for the ones it moves", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		const plan = await service.plan(ROOT);
		// Make the first entry vanish between plan and execute — the skip branch.
		vault.files.delete(`${ROOT}/Rules/Careers/Disciple.md`);
		const ticks: number[] = [];
		const report = await service.execute(plan, {
			writeReportNote: false,
			onProgress: (done) => ticks.push(done),
		});
		expect(report.migrated).toHaveLength(1);
		expect(ticks).toEqual([1, 2]); // both entries advanced the bar
	});
});

describe("a transitional release: two old paths, one destination", () => {
	test("the first wins deterministically and the second is blocked, not overwritten", async () => {
		const map = await testMap();
		// Both spellings of the same entity, as a mid-2025 tree could carry.
		map.paths["Careers/Disciple.md"] = ["career/disciple.md"];
		const { vault, service } = await setup(map);
		vault.setText(`${ROOT}/Careers/Disciple.md`, "older layout copy");
		vault.setText(`${ROOT}/Rules/Careers/Disciple.md`, "disciple text");

		const plan = await service.plan(ROOT);
		expect(plan.renames.map((r) => r.oldRelative)).toEqual(["Careers/Disciple.md"]);
		expect(plan.blocked).toEqual([
			{ fromPath: `${ROOT}/Rules/Careers/Disciple.md`, toPath: `${ROOT}/career/disciple.md` },
		]);
		await service.execute(plan, { writeReportNote: false });
		expect(vault.text(`${ROOT}/career/disciple.md`)).toBe("older layout copy");
		expect(vault.text(`${ROOT}/Rules/Careers/Disciple.md`)).toBe("disciple text");
	});

	// GH #271: Sync carries on past a plan with no rename, and its Notice says each blocked file's 7.0.0 path is already taken. This pins
	// that a plan with no rename, including two old paths that share one destination, reports exactly the files whose destination is taken.
	test("GH #271: with no rename planned, every blocked file's 7.0.0 path is already in the vault", async () => {
		const map = await testMap();
		map.paths["Careers/Disciple.md"] = ["career/disciple.md"];
		const { vault, service } = await setup(map);
		vault.setText(`${ROOT}/Careers/Disciple.md`, "older layout copy");
		seedLegacyVault(vault);
		vault.setText(`${ROOT}/career/disciple.md`, "already here");
		vault.setText(`${ROOT}/career/sage.md`, "already here");

		const plan = await service.plan(ROOT);
		expect(plan.renames).toEqual([]);
		expect(plan.blocked.map((b) => b.fromPath).sort()).toEqual(
			[`${ROOT}/Careers/Disciple.md`, `${ROOT}/Rules/Careers/Disciple.md`, `${ROOT}/Rules/Careers/Sage.md`].sort());
		for (const b of plan.blocked) expect(vault.text(b.toPath)).toBe("already here");
	});
});


// ---------------------------------------------------------------------------
// Scott's approval condition — a backup of every file we cannot prove is untouched,
// taken BEFORE anything moves.
// ---------------------------------------------------------------------------

const BACKUP = `${ROOT} backup (pre-7.0.0)`;

describe("the pre-migration backup", () => {
	test("copies an edited file out BEFORE its rename — the ordering is the whole point", async () => {
		const ctx = await setup();
		seedLegacyVault(ctx.vault);
		ctx.vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text, with MY notes");

		// Record what existed at the moment of each rename. A backup taken afterwards
		// would still end up on disk — only the ordering distinguishes the two, and
		// only the ordering survives a crash between the two steps.
		const backupAtRenameTime: boolean[] = [];
		const real = ctx.fileManager.renameFile.bind(ctx.fileManager);
		jest.spyOn(ctx.fileManager, "renameFile").mockImplementation(async (file, to) => {
			backupAtRenameTime.push(
				ctx.vault.text(`${BACKUP}/Rules/Careers/Sage.md`) === "sage text, with MY notes");
			await real(file, to);
		});

		const plan = await ctx.service.plan(ROOT);
		expect(plan.backupCount).toBe(1);
		expect(plan.backupFolder).toBe(BACKUP);
		const report = await ctx.service.execute(plan, { writeReportNote: false });

		expect(backupAtRenameTime.every((present) => present)).toBe(true);
		expect(report.backupFolder).toBe(BACKUP);
		expect(report.backedUp).toEqual([{
			fromPath: `${ROOT}/Rules/Careers/Sage.md`,
			backupPath: `${BACKUP}/Rules/Careers/Sage.md`,
		}]);
		// The copy keeps the user's bytes even though the live file has moved on.
		expect(ctx.vault.text(`${BACKUP}/Rules/Careers/Sage.md`)).toBe("sage text, with MY notes");
		expect(ctx.vault.text(`${ROOT}/career/sage.md`)).toBe("sage text, with MY notes");
	});

	test("pristine files are not copied — the backup protects edits, not bulk", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault); // both mapped files are byte-identical to the release
		const report = await service.execute(await service.plan(ROOT), { writeReportNote: false });
		expect(report.backedUp).toEqual([]);
		expect(report.backupFolder).toBeNull();
		expect([...vault.folders].some((folder) => folder.startsWith(BACKUP))).toBe(false);
	});

	test("a file from a retired release (no shipped hash) IS copied — unknown is not the same as unchanged", async () => {
		const { vault, service } = await setup();
		vault.setText(`${ROOT}/Careers/Retired.md`, "whatever this was");
		const plan = await service.plan(ROOT);
		expect(plan.renames[0].modified).toBeNull();
		expect(plan.backupCount).toBe(1);
		const report = await service.execute(plan, { writeReportNote: false });
		expect(report.backedUp.map((entry) => entry.backupPath)).toEqual([`${BACKUP}/Careers/Retired.md`]);
	});

	test("a file we could not back up is NOT moved, and says why", async () => {
		const ctx = await setup();
		seedLegacyVault(ctx.vault);
		ctx.vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text, edited");
		ctx.vault.setText(`${ROOT}/Rules/Careers/Disciple.md`, "disciple text, also edited");
		jest.spyOn(ctx.vault, "createBinary").mockImplementationOnce(() => {
			throw new Error("disk full");
		});

		const report = await ctx.service.execute(await ctx.service.plan(ROOT), { writeReportNote: false });

		expect(report.failed).toHaveLength(1);
		expect(report.failed[0].error).toContain("could not back it up first");
		expect(report.failed[0].error).toContain("disk full");
		const unmoved = report.failed[0].fromPath;
		// It is still exactly where it was — we never hand an unbacked file to the sync.
		expect(ctx.vault.text(unmoved)).toBeDefined();
		expect(ctx.fileManager.renamed.map((entry) => entry.from)).not.toContain(unmoved);
		// …and the other one went through.
		expect(report.migrated).toHaveLength(1);
	});

	test("an existing backup folder is never written into — it gets an (n)", async () => {
		const ctx = await setup();
		ctx.vault.setText(`${BACKUP}/keep-me.md`, "a previous migration's safety net");
		seedLegacyVault(ctx.vault);
		ctx.vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text, edited");

		// The PREVIEW must already name the real destination: this is the one screen the
		// whole feature is about, and a user with an earlier backup must not be shown a
		// folder their copies will not go to.
		const plan = await ctx.service.plan(ROOT);
		expect(plan.backupFolder).toBe(`${BACKUP} (2)`);
		expect(describePlan(plan)).toContain(`${BACKUP} (2)`);

		const report = await ctx.service.execute(plan, { writeReportNote: false });
		expect(report.backupFolder).toBe(plan.backupFolder); // preview and outcome agree
		expect(ctx.vault.text(`${BACKUP} (2)/Rules/Careers/Sage.md`)).toBe("sage text, edited");
		expect(ctx.vault.text(`${BACKUP}/keep-me.md`)).toBe("a previous migration's safety net");
	});

	test("a folder that appears BETWEEN preview and run is still not written into", async () => {
		const ctx = await setup();
		seedLegacyVault(ctx.vault);
		ctx.vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text, edited");
		const plan = await ctx.service.plan(ROOT);
		expect(plan.backupFolder).toBe(BACKUP);

		// Something claims the previewed name while the dialog is open.
		ctx.vault.setText(`${BACKUP}/squatter.md`, "not ours");
		const report = await ctx.service.execute(plan, { writeReportNote: false });
		expect(report.backupFolder).toBe(`${BACKUP} (2)`);
		expect(ctx.vault.text(`${BACKUP}/squatter.md`)).toBe("not ours");
	});

	test("the backup folder is a SIBLING of the compendium, never inside it", async () => {
		// Inside the root the sync would walk it and report every copy as an unmanaged
		// stray; worse, a mapped path could collide with one.
		expect(backupFolderName(ROOT).startsWith(`${ROOT}/`)).toBe(false);
		const ctx = await setup();
		seedLegacyVault(ctx.vault);
		ctx.vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text, edited");
		await ctx.service.execute(await ctx.service.plan(ROOT), { writeReportNote: false });
		expect(ctx.service.detect(ROOT).filesInRoot).toBe(4); // the copies are not in there
		const manifest = (await ctx.store.load())!;
		expect(Object.keys(manifest.files).some((p) => p.includes("backup"))).toBe(false);
	});

	test("stopping during the backup moves nothing at all", async () => {
		const { vault, fileManager, service } = await setup();
		seedLegacyVault(vault);
		vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text, edited");
		vault.setText(`${ROOT}/Rules/Careers/Disciple.md`, "disciple text, edited");
		const report = await service.execute(await service.plan(ROOT), {
			writeReportNote: false,
			shouldAbort: () => true, // stop before the first copy
		});
		expect(report.aborted).toBe(true);
		expect(report.backedUp).toEqual([]);
		expect(report.migrated).toEqual([]);
		expect(fileManager.renamed).toEqual([]);
		expect(vault.text(`${ROOT}/Rules/Careers/Sage.md`)).toBe("sage text, edited");
	});

	test("describePlan and the report note both name the backup", async () => {
		const { vault, service } = await setup();
		seedLegacyVault(vault);
		vault.setText(`${ROOT}/Rules/Careers/Sage.md`, "sage text, edited");
		const plan = await service.plan(ROOT);
		expect(describePlan(plan)).toContain(`1 of them are copied to "${BACKUP}" first`);

		const report = await service.execute(plan);
		expect(report.backupFolder).toBe(plan.backupFolder);
		const note = vault.text(report.reportNotePath!)!;
		expect(note).toContain(`copied to \`${BACKUP}\` before`);
		expect(note).toContain(`${BACKUP}/Rules/Careers/Sage.md`);
	});
});
