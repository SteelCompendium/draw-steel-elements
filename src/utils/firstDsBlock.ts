import { App, parseYaml, TFile } from "obsidian";

/** Narrow an unknown `catch` binding down to a displayable message without assuming
 *  it's an `Error` (thrown values aren't guaranteed to be). */
function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * Extract and parse the first `ds-*` fenced code block of a file.
 * Shared by the reference seam (framework/seams/refs.ts) and SccRefProvider.
 * Requires the OD-1(A) md-dse shape for compendium statblocks (ds-sb blocks).
 * Returns the raw parsed YAML payload — shape is caller-defined (statblock DTO,
 * arbitrary ds-* block, etc.), so callers narrow/cast at their own boundary, same
 * as `framework/seams/refs.ts`'s `ResolvedRef.data: unknown`.
 */
export async function extractFirstDsBlock(app: App, file: TFile): Promise<unknown> {
    const content = await app.vault.read(file);
    // Matches ```ds-<something> ... ``` or ~~~ds-<something> ... ~~~
    const blockRegex = /^([`~]{3,})ds-[\w-]+\s*\n([\s\S]+?)\n^\1/m;
    const match = content.match(blockRegex);
    if (!match) {
        const type: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.type;
        throw new Error(
            `No Draw Steel Elements code block (ds-*) found in ${file.path}` +
            (typeof type === "string" ? ` (frontmatter type: ${type})` : "") +
            `. If this is a compendium file, re-sync the compendium to get the latest format.`);
    }
    try {
        return parseYaml(match[2]);
    } catch (e: unknown) {
        throw new Error(`Failed to parse YAML in ${file.path}: ${errorMessage(e)}`);
    }
}
