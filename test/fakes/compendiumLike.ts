// SC-653 — fixtures for "does this folder look like a compendium?": relative paths taken from the SHIPPED migration map that the first-sync check
// counts as compendium files (7.0.0 paths) without being pre-7.0.0 paths (so they never start the migration offer).
import { LEGACY_DETECTION_THRESHOLD, migrationMap } from '../../src/data/CompendiumMigration';
import type { FakeVault } from '../mocks/obsidian';

/** `count` relative paths (default: exactly LEGACY_DETECTION_THRESHOLD) of 7.0.0 compendium files that are not pre-7.0.0 paths. */
export function compendiumLikePaths(count = LEGACY_DETECTION_THRESHOLD): string[] {
	const map = migrationMap();
	const legacy = new Set(Object.keys(map.paths));
	return [...new Set(Object.values(map.paths).map((entry) => entry[0]))].filter((p) => !legacy.has(p)).slice(0, count);
}

/** The jest mock vault (test/mocks/obsidian-core.ts): a folder at `root` whose `children` hold `count` compendium-looking files. Returns the folder. */
export async function seedMockCompendiumFolder(vault: FakeVault, root: string, count = LEGACY_DETECTION_THRESHOLD) {
	const folder = await vault.createFolder(root);
	for (const rel of compendiumLikePaths(count)) folder.children.push(vault.setFile(`${root}/${rel}`, `compendium ${rel}`));
	return folder;
}
