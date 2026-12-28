// scripts/check-versions.mjs — #359: the files that carry the plugin version must agree.
//
// `npm version <x.y.z> --no-git-tag-version` writes all four (version-bump.mjs does manifest.json
// and versions.json). A hand edit can leave one behind: Obsidian reads the version in
// manifest.json and picks a build for older apps from versions.json. `just prep_release` runs
// this check, and jest runs it on the repo.
//
// Same shape as scripts/check-no-fs-eval.mjs.

import { readFileSync, realpathSync } from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// A committed version is plain `x.y.z`: a release candidate is never committed.
const PLAIN_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Returns one message per problem with the version files in `dir`; empty means they agree. */
export function checkVersions(dir) {
	const read = (file) => JSON.parse(readFileSync(path.join(dir, file), "utf8"));
	const { version, minAppVersion } = read("manifest.json");
	const lock = read("package-lock.json");
	const problems = [];
	if (!PLAIN_VERSION.test(version)) {
		problems.push(`manifest.json version "${version}" is not x.y.z`);
	}
	for (const [where, found] of [
		["package.json version", read("package.json").version],
		["package-lock.json version", lock.version],
		['package-lock.json packages[""].version', lock.packages?.[""]?.version],
	]) {
		if (found !== version) problems.push(`${where} is "${found}", manifest.json has "${version}"`);
	}
	const row = read("versions.json")[version];
	if (row !== minAppVersion) {
		problems.push(`versions.json row for "${version}" is "${row}", manifest.json minAppVersion is "${minAppVersion}"`);
	}
	return problems;
}

function main() {
	const dir = process.argv[2] ?? path.join(__dirname, "..");
	const problems = checkVersions(dir);
	if (problems.length > 0) {
		console.error(`check-versions: FOUND ${problems.length} problem(s) in ${dir}:`);
		for (const problem of problems) console.error(`  ${problem}`);
		process.exit(1);
	}
	console.log(`check-versions: OK — the version files in ${dir} agree`);
}

// Only run as a side effect when invoked directly (see the realpath comparison note in
// check-no-dynamic-script.mjs), not when imported (jest).
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
	main();
}
