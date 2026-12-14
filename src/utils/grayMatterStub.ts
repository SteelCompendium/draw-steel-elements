// src/utils/grayMatterStub.ts — SC-737 (D1). The production build aliases the `gray-matter`
// package to this file (esbuild.config.mjs `alias`), so the real package never reaches main.js.
//
// Why: steel-compendium-sdk is CommonJS and its root barrel re-exports
// `io/markdown/MarkdownFeatureblockReader`, the only module that requires `gray-matter`.
// esbuild cannot tree-shake a CommonJS barrel, so the real package (with its `require("fs")`
// file reader and its `eval(`-based JavaScript front-matter engine) used to ship in main.js,
// and Obsidian's review flagged it as direct filesystem access. DSE never calls it: it reads
// SDK models only through `YamlReader` and the `modelDTOAdapter` functions, never through a
// Markdown reader. The build guard (`scripts/check-no-fs-eval.mjs`) fails the production
// build if a `require("fs")` or `eval(` ever comes back.
//
// Jest does not use the alias: it resolves the real package, so no test changes.

/** Stands in for gray-matter's default export. Throws if anything ever calls it. */
export default function grayMatterStub(): never {
	throw new Error(
		"Draw Steel Elements does not bundle gray-matter, so the SDK's Markdown readers are unavailable. " +
		"Read compendium data through YamlReader or a modelDTOAdapter instead.",
	);
}
