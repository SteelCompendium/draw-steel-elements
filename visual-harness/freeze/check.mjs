#!/usr/bin/env node
// visual-harness/freeze/check.mjs — the byte-level FREEZE gate for the visual harness (`npm run freeze`).
//
// WHAT IT MEANS. visual-harness/shots/ is gitignored, so `git status` says nothing about it. The
// frozen class is every `*--steel-print.png` (the on-screen print twin) and every
// `*--steel-realprint.png` (real @media print) that `npm run shots` writes. `baseline.sha256`
// (next to this file, `<sha256>  <name>` lines) pins their bytes: a CHANGE that moves the pixels of
// an already-frozen shot must be a deliberate, reviewed decision, never a side effect.
//
//   listed file, different bytes          -> FAIL (exit 1), names listed
//   listed file, absent from the shots    -> FAIL in a full run (the baseline and the fixtures are versioned
//                                            together); `--allow-missing` makes it "not produced, not fatal"
//                                            and says so in the summary, for narrowed `--element=` runs
//   produced frozen-class file, unlisted  -> NOT a failure (a new fixture cannot collide with an existing
//                                            name), but counted, named, and a ::warning:: under GitHub Actions
//   no shots dir / unreadable or malformed or duplicated baseline -> exit 2
//   `--allow-missing` and NOT ONE baseline file present  -> exit 2 (nothing was checked; "OK" would be a lie)
//
// The bytes are portable on Linux because shoot.mjs runs Chromium on the vendored fontconfig in
// visual-harness/fonts/ (see its README). On macOS/Windows they are not; use the Linux CI result.
//
// A Playwright / Chromium bump is a REBASELINE event: the bytes depend on the browser build as well as on the
// fonts, so a bump can move frozen PNGs although no plugin file changed, and that needs the maintainer's
// explicit approval like any other change to an existing baseline line. `npm ci` (the lockfile, currently
// Playwright 1.61.1 / chromium-1228), not the `^` range in package.json, decides the browser you and CI run.
//
// NEVER edit baseline.sha256 to make a mismatch go away — that defeats the whole gate. A line that has
// to change (a sanctioned rebaseline) needs the maintainer's explicit approval, and a line may be
// ADDED for a new fixture (a widening) without it. This script never writes the baseline;
// `--print-lines` only prints ready-to-paste `<sha256>  <name>` lines for the maintainer to review.
// See the dse-verify skill, "Freeze semantics".
//
// #330: FROZEN_CLASS lives in frozen-class.mjs, next to the helpers a full `npm run shots` uses to clear the
// frozen-class PNGs earlier runs left in shots/. This gate only reads those PNGs and never deletes anything.
//
// Usage: node visual-harness/freeze/check.mjs [--shots-dir=<dir>] [--baseline=<file>]
//          [--allow-missing] [--print-lines] [--collect=<dir>]
//   --print-lines  summary goes to stderr; stdout carries only the lines for mismatched + unbaselined files
//   --collect=<d>  copy the mismatched PNGs into <d> and write <d>/freeze-lines.txt (CI artifact; never touches the baseline)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FROZEN_CLASS } from './frozen-class.mjs';

export { FROZEN_CLASS };

/** Baseline text -> Map(name -> lowercase sha256). Throws on a malformed line or a duplicated name. */
export function parseBaseline(text) {
	const out = new Map();
	for (const raw of text.split('\n')) {
		const line = raw.trim();
		if (!line) continue;
		const m = /^([0-9a-fA-F]{64})[ \t]+\*?(\S.*)$/.exec(line);
		if (!m) throw new Error(`malformed baseline line: ${JSON.stringify(raw)}`);
		if (out.has(m[2])) throw new Error(`duplicate name in the baseline: ${m[2]}`);
		out.set(m[2], m[1].toLowerCase());
	}
	return out;
}

/**
 * The decision. Pure: two name -> sha256 maps in, a verdict out.
 * @param {Map<string,string>} baseline   every pinned name
 * @param {Map<string,string>} produced   every frozen-class file present in the shots dir
 * @param {{allowMissing?: boolean}} [opts]
 */
export function evaluateFreeze(baseline, produced, opts = {}) {
	const allowMissing = !!opts.allowMissing;
	const mismatched = [];
	const missing = [];
	let ok = 0;
	for (const [name, want] of baseline) {
		const got = produced.get(name);
		if (got === undefined) missing.push(name);
		else if (got !== want) mismatched.push(name);
		else ok++;
	}
	const unbaselined = [...produced.keys()].filter((n) => !baseline.has(n)).sort();
	const violated = mismatched.length > 0 || (missing.length > 0 && !allowMissing);
	return { violated, ok, total: baseline.size, mismatched, missing, unbaselined, allowMissing };
}

/** True when the run compared nothing: no baseline file was produced, so there is no verdict to give (only reachable with `--allow-missing`; without it the missing files already fail the run). */
export function nothingChecked(r) {
	return !r.violated && r.ok === 0;
}

/** The human-readable summary: first line is the verdict (`freeze OK (…)` / `FREEZE VIOLATED (…)`). */
export function summaryLines(r) {
	const lines = [];
	const unb = r.unbaselined.length ? `; ${r.unbaselined.length} produced frozen-class PNGs have no baseline line (new fixtures, not checked)` : '';
	if (r.violated) {
		lines.push(`FREEZE VIOLATED (${r.mismatched.length} checksum mismatches, ${r.missing.length} missing${r.allowMissing ? ' [allowed]' : ''})`);
		for (const n of r.mismatched) lines.push(`mismatch: ${n}`);
		if (!r.allowMissing) for (const n of r.missing) lines.push(`missing: ${n}`);
	} else if (r.missing.length > 0) {
		lines.push(`freeze OK (${r.ok}/${r.total} producible OK, ${r.missing.length} not produced in this run (--allow-missing), 0 checksum mismatches${unb})`);
	} else {
		lines.push(`freeze OK (${r.ok}/${r.total} frozen print PNGs byte-identical — steel-print twin + steel-realprint${unb})`);
	}
	if (r.unbaselined.length) for (const n of r.unbaselined) lines.push(`unbaselined: ${n}`);
	return lines;
}

/** `<sha256>  <name>` lines for every mismatched and unbaselined file (sorted by name), ready to paste. */
export function printLines(r, produced) {
	return [...r.mismatched, ...r.unbaselined].sort().map((n) => `${produced.get(n)}  ${n}`);
}

function hashFile(file) {
	return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function parseArgs(argv) {
	const o = { allowMissing: false, printLines: false, shotsDir: null, baseline: null, collect: null };
	for (const a of argv) {
		if (a === '--allow-missing') o.allowMissing = true;
		else if (a === '--print-lines') o.printLines = true;
		else if (a.startsWith('--shots-dir=')) o.shotsDir = a.slice(12);
		else if (a.startsWith('--baseline=')) o.baseline = a.slice(11);
		else if (a.startsWith('--collect=')) o.collect = a.slice(10);
		else throw new Error(`unknown argument ${a}`);
	}
	return o;
}

function main() {
	const here = path.dirname(fileURLToPath(import.meta.url));
	let o;
	try {
		o = parseArgs(process.argv.slice(2));
	} catch (e) {
		console.error(`freeze: ${e.message}\nusage: node visual-harness/freeze/check.mjs [--shots-dir=<dir>] [--baseline=<file>] [--allow-missing] [--print-lines] [--collect=<dir>]`);
		return 2;
	}
	const shotsDir = path.resolve(o.shotsDir ?? path.join(here, '..', 'shots'));
	const baselinePath = path.resolve(o.baseline ?? path.join(here, 'baseline.sha256'));
	if (!fs.existsSync(shotsDir) || !fs.statSync(shotsDir).isDirectory()) {
		console.error(`freeze: no shots directory at ${shotsDir} (run \`npm run shots\` first)`);
		return 2;
	}
	let baseline;
	try {
		baseline = parseBaseline(fs.readFileSync(baselinePath, 'utf8'));
	} catch (e) {
		console.error(`freeze: cannot use the baseline ${baselinePath}: ${e.message}`);
		return 2;
	}
	if (baseline.size === 0) {
		console.error(`freeze: the baseline ${baselinePath} is empty`);
		return 2;
	}
	const produced = new Map();
	for (const name of fs.readdirSync(shotsDir)) {
		if (FROZEN_CLASS.test(name)) produced.set(name, hashFile(path.join(shotsDir, name)));
	}
	const r = evaluateFreeze(baseline, produced, { allowMissing: o.allowMissing });
	if (nothingChecked(r)) {
		console.error(
			`freeze: nothing was checked: none of the ${r.total} baseline files is in ${shotsDir} (${produced.size} frozen-class PNGs found there). ` +
				'`--allow-missing` is for a narrowed run that produced SOME of them; run `npm run shots` (or the element whose print shots are baselined) or point --shots-dir at the right folder.',
		);
		return 2;
	}
	const out = o.printLines ? console.error : console.log;
	for (const l of summaryLines(r)) out(l);
	if (o.printLines) {
		console.error('# ready-to-paste lines for the mismatched + unbaselined files; this script NEVER writes the baseline');
		for (const l of printLines(r, produced)) console.log(l);
	}
	if (o.collect) {
		fs.mkdirSync(o.collect, { recursive: true });
		for (const n of r.mismatched) fs.copyFileSync(path.join(shotsDir, n), path.join(o.collect, n));
		fs.writeFileSync(path.join(o.collect, 'freeze-lines.txt'), printLines(r, produced).join('\n') + '\n');
	}
	if (process.env.GITHUB_ACTIONS === 'true') {
		if (r.unbaselined.length) {
			console.log(`::warning title=freeze::${r.unbaselined.length} frozen-class PNGs have no baseline line (new fixtures; widen visual-harness/freeze/baseline.sha256): ${r.unbaselined.join(', ')}`);
		}
		if (r.violated) {
			console.log(`::error title=freeze::FREEZE VIOLATED — ${r.mismatched.length} mismatched, ${r.missing.length} missing (${[...r.mismatched, ...r.missing].slice(0, 20).join(', ')})`);
		}
	}
	return r.violated ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	process.exitCode = main();
}
