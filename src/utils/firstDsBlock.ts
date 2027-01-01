import { App, parseYaml, TFile } from "obsidian";
import { iterateFences } from "@/framework/sidebar/anchor";

/** Narrow an unknown `catch` binding down to a displayable message without assuming
 *  it's an `Error` (thrown values aren't guaranteed to be). */
function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * The text of a note's first non-blank `ds-*` block, or null when there is none. Read with
 * `iterateFences`, the scanner saving and the sidebar use (GH #190), so a block inside a callout or a
 * quote is found and comes back without its `> ` prefix, and an example block shown inside another
 * code block is skipped.
 */
export function firstDsBlockText(content: string): string | null {
    for (const { info, body } of iterateFences(content, null)) {
        if (/^ds-[\w-]+$/.test(info.language) && body.trim() !== "") return body;
    }
    return null;
}

/**
 * Extract and parse the first non-blank `ds-*` fenced code block of a file.
 * Shared by the reference seam (framework/seams/refs.ts) and SccRefProvider.
 * Requires the OD-1(A) md-dse shape for compendium statblocks (ds-sb blocks).
 * Returns the raw parsed YAML payload — shape is caller-defined (statblock DTO,
 * arbitrary ds-* block, etc.), so callers narrow/cast at their own boundary, same
 * as `framework/seams/refs.ts`'s `ResolvedRef.data: unknown`.
 */
export async function extractFirstDsBlock(app: App, file: TFile): Promise<unknown> {
    const text = firstDsBlockText(await app.vault.read(file));
    if (text === null) {
        const type: unknown = app.metadataCache.getFileCache(file)?.frontmatter?.type;
        throw new Error(
            `No Draw Steel Elements code block (ds-*) found in ${file.path}` +
            (typeof type === "string" ? ` (frontmatter type: ${type})` : "") +
            `. If this is a compendium file, re-sync the compendium to get the latest format.`);
    }
    try {
        return parseYaml(text);
    } catch (e: unknown) {
        throw new Error(`Failed to parse YAML in ${file.path}: ${errorMessage(e)}`);
    }
}
