// GH #366 — the one rule for picking a folder (both the sync and the migration engine use it).
import { buildFolderCaseIndex, ensureParentFolders, resolveFolderCase } from "@/data/vaultPaths";
import { makeFakeApp } from "../../fakes/fakeObsidian";

async function setup(folders: string[], files: string[] = []) {
	const { app, vault } = makeFakeApp();
	for (const folder of folders) await vault.createFolder(folder);
	for (const file of files) vault.setText(file, "x");
	return { app, vault, index: buildFolderCaseIndex(app) };
}

describe("resolveFolderCase", () => {
	test("segment by segment: the exact folder, else one differing only in case (first in string order), else as written", async () => {
		const { index } = await setup(["C", "C/movement", "C/Movement", "C/Movement/ab", "C/KIT", "C/Kit"]);
		expect(resolveFolderCase(index, "C/movement/a.md")).toBe("C/movement/a.md");
		expect(resolveFolderCase(index, "C/MOVEMENT/Ab/a.md")).toBe("C/Movement/ab/a.md");
		expect(resolveFolderCase(index, "C/kit/A.md")).toBe("C/KIT/A.md"); // the file name is never changed
		expect(resolveFolderCase(index, "C/career/a.md")).toBe("C/career/a.md");
	});

	test("an empty folder counts, and so does one a file only implies, without getAllLoadedFiles", async () => {
		const { app, vault } = await setup(["Career"], ["Kit/a.md"]);
		expect(resolveFolderCase(buildFolderCaseIndex(app), "career/x.md")).toBe("Career/x.md");
		(vault as unknown as { getAllLoadedFiles: undefined }).getAllLoadedFiles = undefined;
		expect(resolveFolderCase(buildFolderCaseIndex(app), "kit/x.md")).toBe("Kit/x.md");
	});

	test("the folder must be under the parent already chosen", async () => {
		const { index } = await setup(["ds", "ds/career", "DS"]);
		expect(resolveFolderCase(index, "DS/career/a.md")).toBe("DS/career/a.md");
	});

	test("below a given root: the root is taken exactly as written", async () => {
		const { index } = await setup(["ds compendium", "ds compendium/Career"]);
		expect(resolveFolderCase(index, "DS Compendium/career/a.md", "DS Compendium")).toBe("DS Compendium/career/a.md");
		expect(resolveFolderCase(index, "ds compendium/career/a.md", "ds compendium")).toBe("ds compendium/Career/a.md");
	});
});

describe("ensureParentFolders with an index", () => {
	test("creates only what is missing, under the spelling resolved, and remembers it", async () => {
		const { app, vault, index } = await setup(["C", "C/Movement"]);
		await expect(ensureParentFolders(app, "C/movement/Sub/a.md", index, "C")).resolves.toBe("C/Movement/Sub/a.md");
		expect([...vault.folders].sort()).toEqual(["C", "C/Movement", "C/Movement/Sub"]);
		expect(resolveFolderCase(index, "C/movement/sub/b.md")).toBe("C/Movement/Sub/b.md");
	});

	test("never swaps the given root for another spelling", async () => {
		const { app, index } = await setup(["ds compendium"]);
		await expect(ensureParentFolders(app, "DS Compendium/a/b.md", index, "DS Compendium")).resolves.toBe("DS Compendium/a/b.md");
	});
});
