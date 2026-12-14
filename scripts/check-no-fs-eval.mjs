// scripts/check-no-fs-eval.mjs — SC-737 build gate.
//
// Obsidian's community-plugin review flags a bundle that reaches the file system outside the
// vault API ("Direct Filesystem Access": `require("fs")`) or runs `eval(`. Both used to come
// from `gray-matter`, which steel-compendium-sdk's barrel pulls in and esbuild cannot drop; the
// production build now aliases it to `src/utils/grayMatterStub.ts`. This script re-checks the
// PRODUCTION artifact after every production build (`npm run build` and `npm run build-no-check`
// both route through esbuild.config.mjs's production path, which imports `checkBuiltFile`
// here) so a future dependency can never silently bring either one back.
//
// Same shape as scripts/check-no-dynamic-script.mjs (SC-328): a source-text scan of the built
// bundle, with the pure detector exported for the jest coverage.
//
// `new Function` is deliberately NOT flagged: ajv compiles schemas with it (one site), which
// the review reports as a recommendation, not a rejection.

import { readFileSync, realpathSync } from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// `require("fs")` / `require('node:fs')` / require(`fs`), whitespace tolerated, and the other
// file-system module names: `fs/promises`, `node:fs/promises` and Electron's `original-fs`. The
// quoted name must be exactly one of those (so `require("fs-extra")` and `require("./fs")` do not match).
const FS_REQUIRE_PATTERN = /\brequire\s*\(\s*(["'`])(?:(?:node:)?fs(?:\/promises)?|original-fs)\1\s*\)/g;

// A call to `eval(` (whitespace before the paren tolerated): not preceded by an identifier
// character or `$`, so `retrieval(` and `$eval(` do not match, while `eval(` and `window.eval(` do.
const EVAL_CALL_PATTERN = /(?<![\w$])eval\s*\(/g;

const PATTERNS = [
	{ kind: 'require("fs")', pattern: FS_REQUIRE_PATTERN },
	{ kind: "eval(", pattern: EVAL_CALL_PATTERN },
];

/**
 * Scans `source` and returns one record per hit: which pattern (`kind`), the byte offset into
 * `source`, and ~80 chars of surrounding context (whitespace collapsed).
 */
export function findFsAndEval(source) {
	const hits = [];
	for (const { kind, pattern } of PATTERNS) {
		pattern.lastIndex = 0;
		let match;
		while ((match = pattern.exec(source)) !== null) {
			const offset = match.index;
			const start = Math.max(0, offset - 40);
			const end = Math.min(source.length, offset + match[0].length + 40);
			hits.push({ kind, offset, context: source.slice(start, end).replace(/\s+/g, " ").trim() });
		}
	}
	return hits.sort((a, b) => a.offset - b.offset);
}

/** Runs the gate against `targetPath` (defaults to the repo-root `main.js`). Returns the hits. */
export function checkBuiltFile(targetPath) {
	return findFsAndEval(readFileSync(targetPath, "utf8"));
}

function main() {
	const target = process.argv[2] ?? path.join(__dirname, "..", "main.js");
	let hits;
	try {
		hits = checkBuiltFile(target);
	} catch (error) {
		console.error(`check-no-fs-eval: could not read ${target}: ${error.message}`);
		process.exit(2);
		return;
	}
	if (hits.length > 0) {
		console.error(
			`check-no-fs-eval: FOUND ${hits.length} require("fs") / eval( hit(s) in ${target} — ` +
			`Obsidian's community-plugin review flags these:`);
		for (const hit of hits) {
			console.error(`  ${hit.kind} at byte offset ${hit.offset}: …${hit.context}…`);
		}
		process.exit(1);
	}
	console.log(`check-no-fs-eval: OK — 0 require("fs") and 0 eval( in ${target}`);
}

// Only run as a side effect when invoked directly (see the realpath comparison note in
// check-no-dynamic-script.mjs), not when imported (esbuild.config.mjs, jest).
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
	main();
}
