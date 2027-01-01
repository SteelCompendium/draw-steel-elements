import { CompendiumSyncService, SyncOptions, keptNoteNames } from "@/data/CompendiumSyncService";
import { CompendiumManifest, ManifestStore, MANIFEST_SCHEMA_VERSION, sha256Hex } from "@/data/manifest";
import { makeFakeApp, FakeVault, FakeFileManager } from "../../fakes/fakeObsidian";

const OPTIONS: SyncOptions = { root: "DS Compendium", locale: "en" };

function bytes(text: string): Uint8Array { return new TextEncoder().encode(text); }

function incomingOf(entries: Record<string, string>): Map<string, Uint8Array> {
	return new Map(Object.entries(entries).map(([p, c]) => [p, bytes(c)]));
}

async function manifestOf(root: string, entries: Record<string, string>): Promise<CompendiumManifest> {
	const files: Record<string, string> = {};
	for (const [p, c] of Object.entries(entries)) files[p] = await sha256Hex(bytes(c));
	return {
		schemaVersion: MANIFEST_SCHEMA_VERSION, source: "SteelCompendium/data-unified",
		releaseTag: "v4.old", locale: "en", format: "md-dse", root,
		syncedAt: "2026-06-01T00:00:00.000Z", files,
	};
}

function setup() {
	const { app, vault, fileManager } = makeFakeApp();
	const store = new ManifestStore(app, "draw-steel-elements");
	const service = new CompendiumSyncService(app, store);
	return { app, vault, fileManager, store, service };
}

describe("CompendiumSyncService.applySync (F2 §3.4)", () => {
	test("fresh sync creates files + folders and writes the manifest", async () => {
		const { vault, store, service } = setup();
		const incoming = incomingOf({
			"monster/goblin/statblock/goblin-stinker.md": "goblin!",
			"rule/combat/turn.md": "turn!",
		});
		const { report } = await service.applySync(incoming, null, OPTIONS, "v4.new");
		expect(report.created.sort()).toEqual([
			"monster/goblin/statblock/goblin-stinker.md", "rule/combat/turn.md"]);
		expect(vault.text("DS Compendium/rule/combat/turn.md")).toBe("turn!");
		const manifest = (await store.load())!;
		expect(manifest.releaseTag).toBe("v4.new");
		expect(manifest.root).toBe("DS Compendium");
		expect(Object.keys(manifest.files).sort()).toEqual([
			"monster/goblin/statblock/goblin-stinker.md", "rule/combat/turn.md"]);
	});

	test("manifest-tracked files are updated in place; unchanged files are not rewritten", async () => {
		const { vault, service } = setup();
		vault.setText("DS Compendium/a.md", "old a");
		vault.setText("DS Compendium/b.md", "same b");
		const old = await manifestOf("DS Compendium", { "a.md": "old a", "b.md": "same b" });
		const modifySpy = jest.spyOn(vault, "modifyBinary");
		const { report } = await service.applySync(
			incomingOf({ "a.md": "new a", "b.md": "same b" }), old, OPTIONS, "v4.new");
		expect(report.updated).toEqual(["a.md"]);
		expect(report.unchanged).toEqual(["b.md"]);
		expect(vault.text("DS Compendium/a.md")).toBe("new a");
		expect(modifySpy).toHaveBeenCalledTimes(1); // b.md skipped — hash-identical
	});

	test("GH #277: a Sync into the same folder trashes a file the release renamed only in case, as before (two files on Linux)", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/kit/Panther.md", "panther A");
		const old = await manifestOf("DS Compendium", { "kit/Panther.md": "panther A" });
		const { report } = await service.applySync(incomingOf({ "kit/panther.md": "panther A" }), old, OPTIONS, "v4.new");
		expect(report.trashed).toEqual(["kit/Panther.md"]);
		expect(fileManager.trashed).toEqual(["DS Compendium/kit/Panther.md"]);
		expect(vault.text("DS Compendium/kit/panther.md")).toBe("panther A");
	});

	test("user file squatting on a compendium path is skipped, reported, and NOT adopted into the manifest", async () => {
		const { vault, store, service } = setup();
		vault.setText("DS Compendium/rule/combat/turn.md", "MY personal notes on turns");
		const { report } = await service.applySync(
			incomingOf({ "rule/combat/turn.md": "official turn text" }), null, OPTIONS, "v4.new");
		expect(report.skippedConflicts).toEqual(["rule/combat/turn.md"]);
		expect(vault.text("DS Compendium/rule/combat/turn.md")).toBe("MY personal notes on turns");
		expect((await store.load())!.files["rule/combat/turn.md"]).toBeUndefined();
	});

	test("upstream-removed + user-untouched → trashFile (recoverable), never vault.delete", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/gone.md", "installed content");
		vault.setText("DS Compendium/stays.md", "stays");
		const old = await manifestOf("DS Compendium", { "gone.md": "installed content", "stays.md": "stays" });
		const { report } = await service.applySync(
			incomingOf({ "stays.md": "stays" }), old, OPTIONS, "v4.new");
		expect(report.trashed).toEqual(["gone.md"]);
		expect(fileManager.trashed).toEqual(["DS Compendium/gone.md"]);
		expect(vault.text("DS Compendium/gone.md")).toBeUndefined();
	});

	test("upstream-removed + user-MODIFIED → left in place and reported", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/gone.md", "user edited this after install");
		const old = await manifestOf("DS Compendium", { "gone.md": "original installed content" });
		const { report } = await service.applySync(incomingOf({}), old, OPTIONS, "v4.new");
		expect(report.keptModified).toEqual(["gone.md"]);
		expect(fileManager.trashed).toEqual([]);
		expect(vault.text("DS Compendium/gone.md")).toBe("user edited this after install");
	});

	// ────────────────────────────────────────────────────────────────────────
	// THE INVARIANT (Global Constraints): homebrew inside the compendium root
	// is NEVER deleted, NEVER modified, NEVER trashed — across repeated syncs
	// that create, update, and remove managed files around it.
	// ────────────────────────────────────────────────────────────────────────
	test("INVARIANT: homebrew never touched across two full syncs", async () => {
		const { vault, fileManager, store, service } = setup();
		const homebrew = "# My homebrew monster\nNever in any manifest.";
		vault.setText("DS Compendium/homebrew/my-monster.md", homebrew);

		// Sync 1: fresh install around the homebrew.
		await service.applySync(incomingOf({
			"monster/a.md": "a v1", "monster/b.md": "b v1",
		}), null, OPTIONS, "v4.one");

		// Sync 2: update a, remove b — homebrew still not in the incoming set.
		const manifestAfterFirst = await store.load();
		await service.applySync(incomingOf({
			"monster/a.md": "a v2",
		}), manifestAfterFirst, OPTIONS, "v4.two");

		expect(vault.text("DS Compendium/homebrew/my-monster.md")).toBe(homebrew);
		expect(fileManager.trashed).not.toContain("DS Compendium/homebrew/my-monster.md");
		const finalManifest = (await store.load())!;
		expect(finalManifest.files["homebrew/my-monster.md"]).toBeUndefined();
		// And the managed churn worked as designed:
		expect(vault.text("DS Compendium/monster/a.md")).toBe("a v2");
		expect(vault.text("DS Compendium/monster/b.md")).toBeUndefined();
		expect(fileManager.trashed).toEqual(["DS Compendium/monster/b.md"]);
	});

	test("removals resolve against the OLD manifest's root (root renamed between syncs)", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("Old Root/gone.md", "installed content");
		const old = await manifestOf("Old Root", { "gone.md": "installed content" });
		const { report } = await service.applySync(
			incomingOf({ "new.md": "new" }), old, { ...OPTIONS, root: "New Root" }, "v4.new");
		expect(fileManager.trashed).toEqual(["Old Root/gone.md"]);
		expect(vault.text("New Root/new.md")).toBe("new");
		expect(report.created).toEqual(["new.md"]);
	});

	// SC-706: the old manifest's file list says what the plugin installed under the OLD root only.
	test("SC-706: root changed + a DIFFERING file at the new root is the user's: skipped, bytes untouched, never modifyBinary", async () => {
		const { vault, store, service } = setup();
		vault.setText("Old Root/class/shadow.md", "shadow A");
		vault.setText("New Root/class/shadow.md", "MY own notes about the shadow class");
		const old = await manifestOf("Old Root", { "class/shadow.md": "shadow A" });
		const modifySpy = jest.spyOn(vault, "modifyBinary");
		const { report } = await service.applySync(
			incomingOf({ "class/shadow.md": "shadow B" }), old, { ...OPTIONS, root: "New Root" }, "v4.new");
		expect(report.skippedConflicts).toEqual(["class/shadow.md"]);
		expect(report.updated).toEqual([]);
		expect(modifySpy).not.toHaveBeenCalled();
		expect(vault.text("New Root/class/shadow.md")).toBe("MY own notes about the shadow class");
		expect((await store.load())!.files["class/shadow.md"]).toBeUndefined(); // not adopted either
	});

	test("SC-706: a manifest with no usable root cannot vouch for a file: skipped, untouched, no throw", async () => {
		const { vault, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "MY own notes");
		const old = { ...(await manifestOf("x", { "class/shadow.md": "shadow A" })), root: undefined } as unknown as CompendiumManifest;
		const { report } = await service.applySync(incomingOf({ "class/shadow.md": "shadow B" }), old, OPTIONS, "v4.new");
		expect(report.skippedConflicts).toEqual(["class/shadow.md"]);
		expect(vault.text("DS Compendium/class/shadow.md")).toBe("MY own notes");
	});

	// SC-706 (O4): a file at the new root holding EXACTLY the bytes the manifest recorded is the plugin's own
	// install, moved or renamed with its folder, so it is updated; anything else there is the user's.
	test("SC-706: a renamed compendium folder (root changed, file still the recorded bytes) is updated in place and tracked", async () => {
		const { vault, store, service } = setup();
		vault.setText("Compendium/class/shadow.md", "shadow A");
		vault.setText("Compendium/kit/panther.md", "panther A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A", "kit/panther.md": "panther A" });
		const { report } = await service.applySync(
			incomingOf({ "class/shadow.md": "shadow B", "kit/panther.md": "panther A" }), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.updated).toEqual(["class/shadow.md"]);
		expect(report.unchanged).toEqual(["kit/panther.md"]);
		expect(report.skippedConflicts).toEqual([]);
		expect(vault.text("Compendium/class/shadow.md")).toBe("shadow B");
		const saved = (await store.load())!;
		expect(saved.root).toBe("Compendium");
		expect(Object.keys(saved.files).sort()).toEqual(["class/shadow.md", "kit/panther.md"]);
		// and the next sync, now at the same root, keeps updating it
		const again = await service.applySync(incomingOf({ "class/shadow.md": "shadow C", "kit/panther.md": "panther A" }), saved, { ...OPTIONS, root: "Compendium" }, "v4.newer");
		expect(again.report.updated).toEqual(["class/shadow.md"]);
		expect(vault.text("Compendium/class/shadow.md")).toBe("shadow C");
	});

	test("SC-706: a renamed compendium folder with a file the user EDITED (hash differs from the recorded one) is skipped, bytes untouched", async () => {
		const { vault, service } = setup();
		vault.setText("Compendium/class/shadow.md", "shadow A, plus what I wrote");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A" });
		const modifySpy = jest.spyOn(vault, "modifyBinary");
		const { report } = await service.applySync(
			incomingOf({ "class/shadow.md": "shadow B" }), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.skippedConflicts).toEqual(["class/shadow.md"]);
		expect(modifySpy).not.toHaveBeenCalled();
		expect(vault.text("Compendium/class/shadow.md")).toBe("shadow A, plus what I wrote");
	});

	test("SC-706: a user's own note at a rel the manifest does NOT list is skipped even when the root changed", async () => {
		const { vault, service } = setup();
		vault.setText("Notes/class/other.md", "my note");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A" });
		const { report } = await service.applySync(
			incomingOf({ "class/other.md": "official" }), old, { ...OPTIONS, root: "Notes" }, "v4.new");
		expect(report.skippedConflicts).toEqual(["class/other.md"]);
		expect(vault.text("Notes/class/other.md")).toBe("my note");
	});

	test("SC-706: root unchanged → a managed file is still updated in place (regression guard)", async () => {
		const { vault, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A" });
		const { report } = await service.applySync(
			incomingOf({ "class/shadow.md": "shadow B" }), old, OPTIONS, "v4.new");
		expect(report.updated).toEqual(["class/shadow.md"]);
		expect(report.skippedConflicts).toEqual([]);
		expect(vault.text("DS Compendium/class/shadow.md")).toBe("shadow B");
	});

	test("SC-706: root changed + an IDENTICAL file at the new root stays 'unchanged' (adopted, no write)", async () => {
		const { vault, store, service } = setup();
		vault.setText("New Root/class/shadow.md", "shadow B");
		const old = await manifestOf("Old Root", { "class/shadow.md": "shadow A" });
		const modifySpy = jest.spyOn(vault, "modifyBinary");
		const { report } = await service.applySync(
			incomingOf({ "class/shadow.md": "shadow B" }), old, { ...OPTIONS, root: "New Root" }, "v4.new");
		expect(report.unchanged).toEqual(["class/shadow.md"]);
		expect(report.skippedConflicts).toEqual([]);
		expect(modifySpy).not.toHaveBeenCalled();
		expect((await store.load())!.files["class/shadow.md"]).toBeDefined();
	});

	test.each(["DS Compendium/", "DS Compendium//"])("SC-706: a manifest root spelled %j is the same root as 'DS Compendium' (updated in place)", async (spelling) => {
		const { vault, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		const old = await manifestOf(spelling, { "class/shadow.md": "shadow A" });
		const { report } = await service.applySync(
			incomingOf({ "class/shadow.md": "shadow B" }), old, OPTIONS, "v4.new");
		expect(report.updated).toEqual(["class/shadow.md"]);
		expect(vault.text("DS Compendium/class/shadow.md")).toBe("shadow B");
	});

	test("a folder squats on a compendium file path — skipped, reported, untouched", async () => {
		const { vault, store, service } = setup();
		// Nothing is literally AT "rule/combat/turn.md" — it's a folder, implied by a file
		// nested inside it. getAbstractFileByPath resolves it to a TFolder, not a TFile.
		vault.setText("DS Compendium/rule/combat/turn.md/nested.md", "someone's nested vault content");
		const { report } = await service.applySync(
			incomingOf({ "rule/combat/turn.md": "official turn text" }), null, OPTIONS, "v4.new");
		expect(report.skippedConflicts).toEqual(["rule/combat/turn.md"]);
		expect(report.created).toEqual([]);
		// The folder (and whatever lives inside it) is completely untouched.
		expect(vault.text("DS Compendium/rule/combat/turn.md/nested.md"))
			.toBe("someone's nested vault content");
		expect((await store.load())!.files["rule/combat/turn.md"]).toBeUndefined();
	});

	test("phase 2: manifest-tracked file already absent from the vault — silent no-op, not reported", async () => {
		const { vault, fileManager, service } = setup();
		const old = await manifestOf("DS Compendium", { "already-gone.md": "installed content" });
		// No file at "DS Compendium/already-gone.md" — e.g. deleted outside the plugin
		// (OS-level move, another sync tool) before this sync ran.
		const { report } = await service.applySync(incomingOf({}), old, OPTIONS, "v4.new");
		expect(report.trashed).toEqual([]);
		expect(report.keptModified).toEqual([]);
		expect(fileManager.trashed).toEqual([]);
		expect(vault.text("DS Compendium/already-gone.md")).toBeUndefined();
	});

	test("path-traversal / absolute incoming paths are rejected, never written outside the root", async () => {
		const { vault, store, service } = setup();
		const { report } = await service.applySync(
			incomingOf({
				"../../evil.md": "pwned",
				"/abs.md": "pwned",
				"safe.md": "official",
			}), null, OPTIONS, "v4.new");
		expect(report.rejectedPaths.sort()).toEqual(["../../evil.md", "/abs.md"]);
		expect(report.created).toEqual(["safe.md"]);
		// Nothing escaped the root: no file materialized anywhere named evil.md/abs.md.
		expect([...vault.files.keys()].some((p) => p.endsWith("evil.md"))).toBe(false);
		expect([...vault.files.keys()].some((p) => p.endsWith("abs.md"))).toBe(false);
		expect(vault.text("DS Compendium/safe.md")).toBe("official");
		const manifest = (await store.load())!;
		expect(Object.keys(manifest.files)).toEqual(["safe.md"]);
	});

	test("F1 pin (SC-694): managed file with BOTH a user edit AND an upstream change is kept: bytes untouched, keptEdited, install hash stays recorded", async () => {
		const { vault, store, service } = setup();
		vault.setText("DS Compendium/a.md", "user's own edits, not the installed content");
		const old = await manifestOf("DS Compendium", { "a.md": "originally installed content" });
		const modifySpy = jest.spyOn(vault, "modifyBinary");
		const { report } = await service.applySync(
			incomingOf({ "a.md": "new upstream content" }), old, OPTIONS, "v4.new");
		expect(report.keptEdited).toEqual(["a.md"]);
		expect(report.updated).toEqual([]);
		expect(modifySpy).not.toHaveBeenCalled();
		expect(vault.text("DS Compendium/a.md")).toBe("user's own edits, not the installed content");
		expect((await store.load())!.files["a.md"]).toBe(await sha256Hex(bytes("originally installed content")));
	});

	test("SC-694: edited + release unchanged for the file: no write, counted unchanged, not reported as kept, install hash stays recorded", async () => {
		const { vault, store, service } = setup();
		vault.setText("DS Compendium/a.md", "installed + my note");
		const old = await manifestOf("DS Compendium", { "a.md": "installed" });
		const modifySpy = jest.spyOn(vault, "modifyBinary");
		const { report } = await service.applySync(incomingOf({ "a.md": "installed" }), old, OPTIONS, "v4.new");
		expect(report.unchanged).toEqual(["a.md"]);
		expect(report.keptEdited).toEqual([]);
		expect(report.updated).toEqual([]);
		expect(modifySpy).not.toHaveBeenCalled();
		expect(vault.text("DS Compendium/a.md")).toBe("installed + my note");
		expect((await store.load())!.files["a.md"]).toBe(await sha256Hex(bytes("installed")));
	});

	test("SC-694: a kept edit stays managed: removed upstream on a later Sync it goes to keptModified, in place, and leaves the manifest", async () => {
		const { vault, service } = setup();
		vault.setText("DS Compendium/a.md", "v1 + my edit");
		const old = await manifestOf("DS Compendium", { "a.md": "v1" });
		const second = await service.applySync(incomingOf({ "a.md": "v2" }), old, OPTIONS, "v2");
		expect(second.report.keptEdited).toEqual(["a.md"]);
		const third = await service.applySync(incomingOf({ "other.md": "x" }), second.manifest, OPTIONS, "v3");
		expect(third.report.keptModified).toEqual(["a.md"]);
		expect(third.report.trashed).toEqual([]);
		expect(vault.text("DS Compendium/a.md")).toBe("v1 + my edit");
		expect(third.manifest.files["a.md"]).toBeUndefined();
	});

	test("SC-694: the user reverts a kept note to the installed bytes by hand: the next Sync updates it again", async () => {
		const { vault, service } = setup();
		vault.setText("DS Compendium/a.md", "v1 + my edit");
		const old = await manifestOf("DS Compendium", { "a.md": "v1" });
		const second = await service.applySync(incomingOf({ "a.md": "v2" }), old, OPTIONS, "v2");
		expect(second.report.keptEdited).toEqual(["a.md"]);
		vault.setText("DS Compendium/a.md", "v1"); // the user undoes the edit
		const third = await service.applySync(incomingOf({ "a.md": "v2" }), second.manifest, OPTIONS, "v3");
		expect(third.report.updated).toEqual(["a.md"]);
		expect(third.report.keptEdited).toEqual([]);
		expect(vault.text("DS Compendium/a.md")).toBe("v2");
		expect(third.manifest.files["a.md"]).toBe(await sha256Hex(bytes("v2")));
	});

	test("SC-694: the user deletes a kept note: the next Sync re-creates it at the release text", async () => {
		const { vault, service } = setup();
		vault.setText("DS Compendium/a.md", "v1 + my edit");
		const old = await manifestOf("DS Compendium", { "a.md": "v1" });
		const second = await service.applySync(incomingOf({ "a.md": "v2" }), old, OPTIONS, "v2");
		expect(second.report.keptEdited).toEqual(["a.md"]);
		vault.files.delete("DS Compendium/a.md");
		const third = await service.applySync(incomingOf({ "a.md": "v2" }), second.manifest, OPTIONS, "v3");
		expect(third.report.created).toEqual(["a.md"]);
		expect(vault.text("DS Compendium/a.md")).toBe("v2");
		expect(third.manifest.files["a.md"]).toBe(await sha256Hex(bytes("v2")));
	});

	test("SC-694: two edited notes and an unedited one in the same Sync: only the unedited one is written", async () => {
		const { vault, service } = setup();
		vault.setText("DS Compendium/a.md", "A1 + edit");
		vault.setText("DS Compendium/b.md", "B1 + edit");
		vault.setText("DS Compendium/c.md", "C1");
		const old = await manifestOf("DS Compendium", { "a.md": "A1", "b.md": "B1", "c.md": "C1" });
		const modifySpy = jest.spyOn(vault, "modifyBinary");
		const { report } = await service.applySync(
			incomingOf({ "a.md": "A2", "b.md": "B2", "c.md": "C2" }), old, OPTIONS, "v2");
		expect(report.keptEdited.sort()).toEqual(["a.md", "b.md"]);
		expect(report.updated).toEqual(["c.md"]);
		expect(modifySpy).toHaveBeenCalledTimes(1);
		expect(vault.text("DS Compendium/a.md")).toBe("A1 + edit");
		expect(vault.text("DS Compendium/b.md")).toBe("B1 + edit");
		expect(vault.text("DS Compendium/c.md")).toBe("C2");
	});

	test("F3 pin: first sync (no manifest) adopts a pre-existing hash-identical file without treating it as a skip", async () => {
		const { vault, store, service } = setup();
		vault.setText("DS Compendium/already-here.md", "matches incoming exactly");
		const { report } = await service.applySync(
			incomingOf({ "already-here.md": "matches incoming exactly" }), null, OPTIONS, "v4.new");
		expect(report.unchanged).toEqual(["already-here.md"]);
		expect(report.skippedConflicts).toEqual([]);
		expect(report.created).toEqual([]);
		const manifest = (await store.load())!;
		expect(manifest.files["already-here.md"]).toBeDefined();
	});

	test("F6 pin / GH #272: a mid-sync write failure keeps the old manifest's tag and entries, and adds the files it did write", async () => {
		const { vault, store, service } = setup();
		const old = await manifestOf("DS Compendium", { "a.md": "old a" });
		vault.setText("DS Compendium/a.md", "old a");
		await store.save(old); // seed the on-disk manifest via the real save path

		const adapterKeysBefore = [...vault.adapter.store.keys()].sort();
		const contentBefore = await store.load();

		const originalCreateBinary = vault.createBinary.bind(vault);
		jest.spyOn(vault, "createBinary").mockImplementation(async (path, data) => {
			if (path.endsWith("/c.md")) throw new Error("simulated write failure on c.md"); // by name: a batch's writes have no fixed order
			return originalCreateBinary(path, data);
		});

		const incoming = incomingOf({ "b.md": "b1", "c.md": "c1", "d.md": "d1" });
		await expect(service.applySync(incoming, old, OPTIONS, "v4.new")).rejects.toThrow(
			"simulated write failure on c.md");

		const written = await manifestOf("DS Compendium", { "b.md": "b1", "d.md": "d1" });
		expect(await store.load()).toEqual({ ...contentBefore, files: { ...contentBefore?.files, ...written.files } });
		expect([...vault.adapter.store.keys()].sort()).toEqual(adapterKeysBefore); // no stray .tmp file either
	});

	// SC-140: the settings tab's sync-status line stays current by subscribing to the
	// store, so a completed sync MUST reach that seam — this is the production wiring
	// (applySync → store.save → listeners), not the view's fake of it.
	test("a completed sync notifies ManifestStore subscribers with the new manifest", async () => {
		const { store, service } = setup();
		const seen: (CompendiumManifest | null)[] = [];
		store.onChange((manifest) => seen.push(manifest));
		await service.applySync(incomingOf({ "a.md": "a1" }), null, OPTIONS, "v4.new");
		expect(seen).toHaveLength(1);
		expect(seen[0]?.releaseTag).toBe("v4.new");
		expect(Object.keys(seen[0]?.files ?? {})).toEqual(["a.md"]);
	});

	test("progress callback fires and covers the full set", async () => {
		const { service } = setup();
		const progress: Array<[number, number]> = [];
		await service.applySync(
			incomingOf(Object.fromEntries(
				Array.from({ length: 45 }, (_, i) => [`f${i}.md`, `c${i}`]))),
			null, OPTIONS, "v4.new",
			(done, total) => progress.push([done, total]));
		expect(progress[progress.length - 1]).toEqual([45, 45]);
		expect(progress.every(([, total]) => total === 45)).toBe(true);
	});
});

describe("keptNoteNames (the names in the SC-694 kept Notice)", () => {
	/** The plain definition: the shortest folder suffix no other path in the list shares (quadratic, kept here as the reference). */
	function reference(paths: string[]): string[] {
		const parts = paths.map((path) => path.replace(/\.md$/i, "").split("/"));
		const suffix = (p: string[], depth: number): string => p.slice(-depth).join("/");
		return parts.map((p, i) => {
			for (let depth = 1; depth < p.length; depth++) {
				const mine = suffix(p, depth);
				if (!parts.some((q, j) => j !== i && suffix(q, depth) === mine)) return mine;
			}
			return p.join("/");
		});
	}
	const SEGMENTS = ["a", "b", "c", "level-1", "level-2", "perk", "skill", "x"];
	function generated(count: number): string[] {
		let seed = 7;
		const next = (): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
		return Array.from({ length: count }, () => {
			const depth = 1 + Math.floor(next() * 5);
			return Array.from({ length: depth }, () => SEGMENTS[Math.floor(next() * SEGMENTS.length)]).join("/") + ".md";
		});
	}

	test("gives the same names as the plain definition, including collisions of every depth, duplicates and an empty list", () => {
		for (const size of [0, 1, 2, 5, 12, 40]) expect(keptNoteNames(generated(size))).toEqual(reference(generated(size)));
		expect(keptNoteNames(["feature/fury/level-2/perk.md", "feature/summoner/level-2/perk.md", "kit/panther.md"]))
			.toEqual(["fury/level-2/perk", "summoner/level-2/perk", "panther"]);
		expect(keptNoteNames(["a/b.md", "a/b.md"])).toEqual(["a/b", "a/b"]);
	});

	test("a whole vault of kept notes (3000) is named in well under the quadratic time", () => {
		const paths = generated(3000).map((p, i) => `${p.slice(0, -3)}-${i % 400}.md`);
		const started = Date.now();
		const names = keptNoteNames(paths);
		expect(Date.now() - started).toBeLessThan(300);
		expect(names).toHaveLength(3000);
	});
});

// GH #277: after a Destination change, the old folder's compendium files the release still has are reported, so the
// plugin can offer to trash them; only the untouched ones are trashed, and only when asked.
describe("GH #277: the previous Destination's compendium files", () => {
	afterEach(() => jest.restoreAllMocks());

	const RELEASE = { "class/shadow.md": "shadow A", "kit/panther.md": "panther A", "rule/turn.md": "turn A" };

	test("a Sync into a new folder reports the old folder's untouched files (with their hashes) and counts the edited ones; it trashes none", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		vault.setText("DS Compendium/kit/panther.md", "panther A, plus my notes");
		vault.setText("DS Compendium/Session 1.md", "my session notes");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A", "kit/panther.md": "panther A", "rule/turn.md": "turn A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.leftInOldRoot).toEqual({
			root: "DS Compendium",
			files: { "class/shadow.md": await sha256Hex(bytes("shadow A")) },
			maybeEdited: 1, // panther; turn.md was already gone
		});
		expect(fileManager.trashed).toEqual([]);
		expect(vault.text("DS Compendium/class/shadow.md")).toBe("shadow A");
	});

	// The 7.0 migration records each moved file as it found it, so an edit made before it still matches the recorded hash.
	test.each([
		["every file, in a manifest the migration wrote", "migrated:v3.20260403152914", null],
		["the files on its list, in a manifest that keeps a real release's tag", "v4.old", ["class/shadow.md", "kit/panther.md"]],
	])("files the 7.0 migration recorded (%s): only one that holds the new release's text is offered", async (_name, releaseTag, moved) => {
		const { vault, fileManager, service } = setup();
		const before = { "class/shadow.md": "shadow A, edited before 7.0", "kit/panther.md": "panther A" };
		for (const [p, c] of Object.entries(before)) vault.setText(`DS Compendium/${p}`, c);
		const old = { ...await manifestOf("DS Compendium", before), releaseTag };
		if (moved !== null) service.movedPaths = async () => moved;
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.leftInOldRoot).toEqual({
			root: "DS Compendium", files: { "kit/panther.md": old.files["kit/panther.md"] }, maybeEdited: 1,
		});
		await service.trashOldRootFiles(report.leftInOldRoot!);
		expect(fileManager.trashed).toEqual(["DS Compendium/kit/panther.md"]);
		expect(vault.text("DS Compendium/class/shadow.md")).toBe("shadow A, edited before 7.0");
	});

	// GH #366: both copies are where their folders are, whatever the letter case of the release's path.
	test("folders spelled in another letter case, in the old folder and the new one: the old file is offered and trashed", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/Class/shadow.md", "shadow A");
		vault.setText("Compendium/CLASS/mine.md", "a note of the user's");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(vault.text("Compendium/CLASS/shadow.md")).toBe("shadow A");
		expect(report.leftInOldRoot).toEqual({ root: "DS Compendium", files: old.files, maybeEdited: 0 });
		expect(await service.trashOldRootFiles(report.leftInOldRoot!)).toEqual({ trashed: 1, changed: 0, failed: 0, noCopy: 0 });
		expect(fileManager.trashed).toEqual(["DS Compendium/Class/shadow.md"]);
	});

	// GH #366: a release that changes only a folder's letter case still has the file, so Phase 2 must not trash the old copy.
	test("the release spells a folder in another letter case: the old file is offered, never trashed by the Sync itself", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/Class/shadow.md", "shadow, last release");
		const old = await manifestOf("DS Compendium", { "Class/shadow.md": "shadow, last release" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(fileManager.trashed).toEqual([]);
		expect(report.keptModified).toEqual([]);
		expect(report.leftInOldRoot).toEqual({ root: "DS Compendium", files: old.files, maybeEdited: 0 });
		expect(await service.trashOldRootFiles(report.leftInOldRoot!)).toEqual({ trashed: 1, changed: 0, failed: 0, noCopy: 0 });
		expect(fileManager.trashed).toEqual(["DS Compendium/Class/shadow.md"]);
	});

	test("a file whose own NAME the release spells in another letter case is one it dropped: Phase 2 trashes it, as in one folder", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/kit/Panther.md", "panther A");
		const old = await manifestOf("DS Compendium", { "kit/Panther.md": "panther A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(fileManager.trashed).toEqual(["DS Compendium/kit/Panther.md"]);
		expect(report.leftInOldRoot).toBeUndefined();
	});

	test("the folder's case changed, with the new copy skipped for a note of the user's: the old file stays and is not offered", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/Class/shadow.md", "shadow A");
		vault.setText("Compendium/class/shadow.md", "MY OWN shadow note");
		const old = await manifestOf("DS Compendium", { "Class/shadow.md": "shadow A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.skippedConflicts).toEqual(["class/shadow.md"]);
		expect(report.leftInOldRoot).toBeUndefined();
		expect(fileManager.trashed).toEqual([]);
	});

	test("a file the user edited before the 7.0 migration, in a folder whose letter case the release changed: it stays, counted as maybe edited", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/Class/shadow.md", "shadow A, edited before 7.0");
		const old = { ...await manifestOf("DS Compendium", { "Class/shadow.md": "shadow A, edited before 7.0" }), releaseTag: "migrated:v3" };
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.leftInOldRoot).toEqual({ root: "DS Compendium", files: {}, maybeEdited: 1 });
		expect(fileManager.trashed).toEqual([]);
	});

	test("a file a real Sync installed is offered although the new release changed it, also beside migrated ones", async () => {
		const { vault, service } = setup();
		const files = { "class/shadow.md": "shadow, last release", "kit/panther.md": "panther, as the migration found it" };
		for (const [path, text] of Object.entries(files)) vault.setText(`DS Compendium/${path}`, text);
		const old = await manifestOf("DS Compendium", files);
		service.movedPaths = async () => ["kit/panther.md"];
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.leftInOldRoot).toEqual({ root: "DS Compendium", files: { "class/shadow.md": old.files["class/shadow.md"] }, maybeEdited: 1 });
	});

	test("the same folder: nothing is reported", async () => {
		const { vault, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, OPTIONS, "v4.new");
		expect(report.leftInOldRoot).toBeUndefined();
	});

	test("a renamed folder (the old one is gone): nothing is reported", async () => {
		const { vault, service } = setup();
		vault.setText("Compendium/class/shadow.md", "shadow A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.leftInOldRoot).toBeUndefined();
	});

	test("a new Destination that CONTAINS the old one (old \"Notes/class\", new \"Notes\"): the old file at the new manifest's \"class/shadow.md\" is not reported", async () => {
		const { vault, service } = setup();
		// old root "Notes/class", new root "Notes": the old "shadow.md" is at "Notes/class/shadow.md", which is the new "class/shadow.md"
		vault.setText("Notes/class/shadow.md", "shadow A");
		const old = await manifestOf("Notes/class", { "shadow.md": "shadow A" });
		const { report } = await service.applySync(incomingOf({ "class/shadow.md": "shadow A", "shadow.md": "shadow A" }), old, { ...OPTIONS, root: "Notes" }, "v4.new");
		expect(report.unchanged).toContain("class/shadow.md");
		expect(report.leftInOldRoot).toBeUndefined();
	});

	test("the old manifest's root spelled with a trailing slash (\"DS Compendium/\") is the same folder: nothing is reported", async () => {
		const { vault, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		const old = await manifestOf("DS Compendium/", { "class/shadow.md": "shadow A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, OPTIONS, "v4.new");
		expect(report.leftInOldRoot).toBeUndefined();
	});

	test("a Destination changed only in case (one folder on macOS and Windows): nothing is offered, and trashOldRootFiles skips the tracked files", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A" });
		// the fake vault is case-sensitive, so seed the "same" file at the new spelling, as a case-insensitive disk would show it
		vault.setText("ds compendium/class/shadow.md", "shadow A");
		const { report } = await service.applySync(incomingOf({ "class/shadow.md": "shadow A" }), old, { ...OPTIONS, root: "ds compendium" }, "v4.new");
		expect(report.leftInOldRoot).toBeUndefined();
		const hash = await sha256Hex(bytes("shadow A"));
		expect(await service.trashOldRootFiles({ root: "DS Compendium", files: { "class/shadow.md": hash } })).toEqual({ trashed: 0, changed: 0, failed: 0, noCopy: 0 });
		expect(fileManager.trashed).toEqual([]);
	});

	test("a file skipped for a conflict in the new folder is not offered: the old copy is the only installed one", async () => {
		const { vault, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		vault.setText("DS Compendium/kit/panther.md", "panther A");
		vault.setText("Compendium/class/shadow.md", "my own shadow note");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A", "kit/panther.md": "panther A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.skippedConflicts).toContain("class/shadow.md");
		expect(Object.keys(report.leftInOldRoot!.files)).toEqual(["kit/panther.md"]);
	});

	test("one Destination inside the other: a file the release dropped is not trashed when its old path is a file the new manifest adopted", async () => {
		const { vault, fileManager, service } = setup();
		// old root "Notes/class" tracked "shadow.md"; the release moved it to "class/shadow.md" (same bytes) and has no "shadow.md"
		vault.setText("Notes/class/shadow.md", "shadow A");
		const old = await manifestOf("Notes/class", { "shadow.md": "shadow A" });
		const { report, manifest } = await service.applySync(incomingOf({ "class/shadow.md": "shadow A" }), old, { ...OPTIONS, root: "Notes" }, "v4.new");
		expect(report.unchanged).toEqual(["class/shadow.md"]);
		expect(report.trashed).toEqual([]);
		expect(fileManager.trashed).toEqual([]);
		expect(vault.text("Notes/class/shadow.md")).toBe("shadow A");
		expect(Object.keys(manifest.files)).toEqual(["class/shadow.md"]);
	});

	test("an unsafe path recorded in the old manifest is never offered, and trashOldRootFiles skips one it is handed", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/../Secret.md", "shadow A"); // where unguarded code would look: normalizePath keeps "..". (The Sync also leaves it out because Phase 1 rejects the path.)
		const old = await manifestOf("DS Compendium", { "../Secret.md": "shadow A" });
		const { report } = await service.applySync(incomingOf({ ...RELEASE, "../Secret.md": "shadow A" }), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.rejectedPaths).toEqual(["../Secret.md"]);
		expect(report.leftInOldRoot).toBeUndefined();
		const hash = await sha256Hex(bytes("shadow A"));
		expect(await service.trashOldRootFiles({ root: "DS Compendium", files: { "../Secret.md": hash } })).toEqual({ trashed: 0, changed: 0, failed: 0, noCopy: 0 });
		expect(fileManager.trashed).toEqual([]);
	});

	test("trashOldRootFiles never trashes a file the CURRENT manifest tracks (a Sync took the old folder back while the window was open)", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A" });
		const first = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		await service.applySync(incomingOf(RELEASE), first.manifest, OPTIONS, "v4.new"); // back into "DS Compendium"
		expect(await service.trashOldRootFiles(first.report.leftInOldRoot!)).toEqual({ trashed: 0, changed: 0, failed: 0, noCopy: 0 });
		expect(fileManager.trashed).toEqual([]);
		expect(vault.text("DS Compendium/class/shadow.md")).toBe("shadow A");
	});

	test("trashOldRootFiles trashes only files still holding the recorded bytes, through fileManager.trashFile", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		vault.setText("DS Compendium/kit/panther.md", "panther A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A", "kit/panther.md": "panther A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		vault.setText("DS Compendium/kit/panther.md", "panther A, edited after the Sync");
		const result = await service.trashOldRootFiles(report.leftInOldRoot!);
		expect(result).toEqual({ trashed: 1, changed: 1, failed: 0, noCopy: 0 });
		expect(fileManager.trashed).toEqual(["DS Compendium/class/shadow.md"]);
		expect(vault.text("DS Compendium/kit/panther.md")).toBe("panther A, edited after the Sync");
	});

	test("an old manifest root that is not a plain in-vault path (\"Notes/../X\") is never offered or trashed", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("Notes/../X/class/shadow.md", "shadow A"); // as the unguarded code would look it up
		const old = await manifestOf("Notes/../X", { "class/shadow.md": "shadow A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.leftInOldRoot).toBeUndefined();
		const hash = await sha256Hex(bytes("shadow A"));
		expect(await service.trashOldRootFiles({ root: "Notes/../X", files: { "class/shadow.md": hash } })).toEqual({ trashed: 0, changed: 0, failed: 0, noCopy: 0 });
		expect(fileManager.trashed).toEqual([]);
	});

	test("trashOldRootFiles: a file the trash refuses is counted as failed and the rest still go; the lock is released", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		vault.setText("DS Compendium/kit/panther.md", "panther A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A", "kit/panther.md": "panther A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		const real = fileManager.trashFile.bind(fileManager);
		jest.spyOn(fileManager, "trashFile").mockImplementation(async (file) => {
			if (file.path === "DS Compendium/class/shadow.md") throw new Error("EPERM");
			return real(file);
		});
		jest.spyOn(console, "error").mockImplementation(() => {});
		expect(await service.trashOldRootFiles(report.leftInOldRoot!)).toEqual({ trashed: 1, changed: 0, failed: 1, noCopy: 0 });
		expect(fileManager.trashed).toEqual(["DS Compendium/kit/panther.md"]);
		expect(service.isBusy()).toBe(false);
	});

	test("trashOldRootFiles: a file renamed while it is read is kept at its new path and counted as changed; the rest still go", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		vault.setText("DS Compendium/kit/panther.md", "panther A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A", "kit/panther.md": "panther A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		const real = vault.readBinary.bind(vault);
		jest.spyOn(vault, "readBinary").mockImplementation(async (file) => {
			const content = await real(file);
			// Obsidian keeps the TFile and updates its path when the file is renamed or moved
			if (file.path === "DS Compendium/class/shadow.md") (file as { path: string }).path = "My notes/shadow.md";
			return content;
		});
		expect(await service.trashOldRootFiles(report.leftInOldRoot!)).toEqual({ trashed: 1, changed: 1, failed: 0, noCopy: 0 });
		expect(fileManager.trashed).toEqual(["DS Compendium/kit/panther.md"]);
	});

	test("trashOldRootFiles: a file that cannot be read is counted as failed and the rest still go", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		vault.setText("DS Compendium/kit/panther.md", "panther A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A", "kit/panther.md": "panther A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		const real = vault.readBinary.bind(vault);
		jest.spyOn(vault, "readBinary").mockImplementation(async (file) => {
			if (file.path === "DS Compendium/class/shadow.md") throw new Error("EIO");
			return real(file);
		});
		jest.spyOn(console, "error").mockImplementation(() => {});
		expect(await service.trashOldRootFiles(report.leftInOldRoot!)).toEqual({ trashed: 1, changed: 0, failed: 1, noCopy: 0 });
		expect(fileManager.trashed).toEqual(["DS Compendium/kit/panther.md"]);
	});

	test("a file in the old folder that cannot be read: the Sync still saves its manifest, and that file stays, neither offered nor counted", async () => {
		const { vault, service, store } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		vault.setText("DS Compendium/kit/panther.md", "panther A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A", "kit/panther.md": "panther A" });
		const real = vault.readBinary.bind(vault);
		jest.spyOn(vault, "readBinary").mockImplementation(async (file) => {
			if (file.path === "DS Compendium/class/shadow.md") throw new Error("EIO");
			return real(file);
		});
		const error = jest.spyOn(console, "error").mockImplementation(() => {});
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.leftInOldRoot).toEqual({ root: "DS Compendium", files: { "kit/panther.md": old.files["kit/panther.md"] }, maybeEdited: 0 }); // the unreadable one stays, uncounted
		expect((await store.load())!.root).toBe("Compendium");
		expect(error).toHaveBeenCalled();
	});

	test("an old manifest with a root but no files list: the Sync into a new folder completes and offers nothing", async () => {
		const { service, store } = setup();
		const old = { ...(await manifestOf("DS Compendium", {})), files: undefined } as unknown as Parameters<typeof service.applySync>[1];
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		expect(report.leftInOldRoot).toBeUndefined();
		expect((await store.load())!.root).toBe("Compendium");
	});

	test("trashOldRootFiles keeps an old file whose new copy is deleted while the old one is read", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		vault.setText("DS Compendium/kit/panther.md", "panther A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A", "kit/panther.md": "panther A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		const real = vault.readBinary.bind(vault);
		jest.spyOn(vault, "readBinary").mockImplementation(async (file) => {
			if (file.path === "DS Compendium/class/shadow.md") vault.files.delete("Compendium/class/shadow.md"); // another device's delete, synced in
			return real(file);
		});
		expect(await service.trashOldRootFiles(report.leftInOldRoot!)).toEqual({ trashed: 1, changed: 0, failed: 0, noCopy: 1 });
		expect(fileManager.trashed).toEqual(["DS Compendium/kit/panther.md"]);
	});

	test("trashOldRootFiles keeps an old file whose new copy is gone (deleted elsewhere while the window was open)", async () => {
		const { vault, fileManager, service } = setup();
		vault.setText("DS Compendium/class/shadow.md", "shadow A");
		vault.setText("DS Compendium/kit/panther.md", "panther A");
		const old = await manifestOf("DS Compendium", { "class/shadow.md": "shadow A", "kit/panther.md": "panther A" });
		const { report } = await service.applySync(incomingOf(RELEASE), old, { ...OPTIONS, root: "Compendium" }, "v4.new");
		vault.files.delete("Compendium/class/shadow.md"); // the new copy, gone
		expect(await service.trashOldRootFiles(report.leftInOldRoot!)).toEqual({ trashed: 1, changed: 0, failed: 0, noCopy: 1 });
		expect(fileManager.trashed).toEqual(["DS Compendium/kit/panther.md"]);
		expect(vault.getAbstractFileByPath("DS Compendium/class/shadow.md")).not.toBeNull();
	});

	test("trashOldRootFiles with nothing to move: no lock held afterwards, nothing trashed", async () => {
		const { fileManager, service } = setup();
		expect(await service.trashOldRootFiles({ root: "DS Compendium", files: {} })).toEqual({ trashed: 0, changed: 0, failed: 0, noCopy: 0 });
		expect(fileManager.trashed).toEqual([]);
		expect(await service.trashOldRootFiles({ root: "DS Compendium", files: {} })).not.toBeNull();
	});

	test("trashOldRootFiles refuses while another compendium operation runs", async () => {
		const { fileManager, service } = setup();
		const token = service.beginOperation("sync");
		expect(await service.trashOldRootFiles({ root: "DS Compendium", files: { "class/shadow.md": "x" } })).toBeNull();
		service.endOperation(token!);
		expect(fileManager.trashed).toEqual([]);
	});
});
