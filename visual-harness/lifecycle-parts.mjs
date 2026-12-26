// visual-harness/lifecycle-parts.mjs — GitHub #323.
//
// The seven parts the 69 lifecycle scenarios are run in (one CI job each, or `--part=N/7` locally), the
// drift guard over them, and the command-line parser of obsidian-lifecycle.mjs. Pure: importing this
// file launches nothing and touches nothing (obsidian-lifecycle.mjs itself runs main() at import, which
// is why jest could not import it; test/unit/build/lifecycleParts.test.ts runs this module in a node
// subprocess because the jest config has no ESM support).
//
// The parts are sized by measured seconds (183 / 324 / 403 / 294 / 391 / 292 / 203 on one machine), not by
// topic; parts 1 and 4 are not contiguous (G-S370, G-S378 and G-S56 are late in SCENARIOS). `checkParts` makes a scenario that is in
// no part a failure: obsidian-lifecycle.mjs calls it on EVERY run, and `--check-parts` (a step of the
// `test` job) calls it without needing Obsidian. After adding a scenario, add its id to a part here.

export const LIFECYCLE_PARTS = [
	['G-S7a', 'G-S7b', 'G-S6a', 'G-S6b', 'G-S6u', 'G-S28', 'G-S5n', 'G-S1', 'G-S2', 'G-S3', 'G-S4', 'G-S5', 'G-S6c', 'G-S6d', 'G-S6e', 'G-S6f', 'G-S6g', 'G-S6h', 'G-S6i', 'G-S8', 'G-S9a', 'G-S370', 'G-S378'],
	['G-S9b', 'G-S9d', 'G-S9e', 'G-S9f', 'G-S9c', 'G-S10', 'G-S11', 'G-S12', 'G-S13', 'G-S15', 'G-S14', 'G-S18', 'G-S32', 'G-S36', 'G-S33', 'G-S40'],
	['G-S45', 'G-S44', 'G-S42', 'G-S50', 'G-S53', 'G-S54', 'G-S52', 'G-S63', 'G-S64'],
	['G-S57', 'G-S62', 'G-S61', 'G-S56'],
	['G-S59', 'G-S49', 'G-S73', 'G-S77', 'G-S83', 'G-S87', 'G-S91'],
	['G-S92', 'G-S96', 'G-S97', 'G-S99'],
	['G-S108', 'G-S112', 'G-S115', 'G-S340', 'G-S342', 'G-S367'],
];

/** The problems in a part table against the scenario ids (an empty array = the table is sound): a scenario in
 *  no part (it would be silently skipped), in two parts (run twice), a part id that is no scenario, an empty part. */
export function checkParts(scenarioIds, parts) {
	const problems = [];
	const known = new Set(scenarioIds);
	const seen = new Map(); // id -> the 1-based parts naming it
	parts.forEach((ids, i) => {
		if (!ids.length) problems.push(`part ${i + 1} is empty`);
		for (const id of ids) {
			if (!known.has(id)) problems.push(`part ${i + 1} names ${id}, which is not a scenario`);
			seen.set(id, [...(seen.get(id) ?? []), i + 1]);
		}
	});
	for (const [id, where] of seen) if (where.length > 1) problems.push(`${id} is in more than one part (${where.join(', ')})`);
	for (const id of scenarioIds) if (!seen.has(id)) problems.push(`${id} is in no part`);
	return problems;
}

/** One line per part: "part N/T: n scenario(s): ids". */
export function formatPartTable(parts) {
	return parts.map((ids, i) => `part ${i + 1}/${parts.length}: ${ids.length} scenario(s): ${ids.join(' ')}`);
}

const VALUE_FLAGS = ['--only', '--part', '--obsidian'];

/** Parses obsidian-lifecycle.mjs's arguments (argv without node and the script). Returns
 *  `{ only, part, obsidian, checkParts, errors }`; a non-empty `errors` is a usage error (exit 2).
 *  A value flag needs `=` (`--only=A,B`, `--part=3/7`, `--obsidian=installed|pinned`): `--part 3/7` used to be
 *  ignored without a word and run EVERYTHING, so a bare flag, an empty value and an unknown flag are errors; so is a
 *  value flag given twice (the last one used to win silently: `--part=3/7 --part=4/7` ran part 4 and said nothing). */
export function parseLifecycleArgs(argv, partCount) {
	const out = { only: null, part: null, obsidian: null, checkParts: false, errors: [] };
	const err = (m) => out.errors.push(m);
	const seen = new Set();
	let bare = false; // a value flag given without `=`: the next word is probably its value, already explained by that error
	for (const a of argv) {
		const name = a.split('=')[0];
		if (bare && !a.startsWith('-')) {
			bare = false;
			continue;
		}
		bare = false;
		if (a === '--check-parts') out.checkParts = true;
		else if (VALUE_FLAGS.includes(a)) {
			bare = true;
			err(`${a} needs a value with an equals sign, e.g. ${a}=${{ '--only': 'G-S7a,G-S6a', '--part': `3/${partCount}`, '--obsidian': 'installed' }[a]} (a space makes the next word a separate argument)`);
		} else if (VALUE_FLAGS.includes(name)) {
			const v = a.slice(name.length + 1);
			if (seen.has(name)) {
				err(`${name} is given twice (${a}); give it once, the last one would otherwise win without a word`);
				continue;
			}
			seen.add(name);
			if (!v) err(`${name}= has no value`);
			else if (name === '--only') {
				out.only = v.split(',').filter(Boolean);
				if (!out.only.length) err(`--only=${v} names no scenario`);
			} else if (name === '--obsidian') {
				if (v === 'pinned' || v === 'installed') out.obsidian = v;
				else err(`--obsidian must be pinned or installed, got ${JSON.stringify(v)}`);
			} else {
				const m = /^(\d+)\/(\d+)$/.exec(v);
				if (!m) err(`--part must look like N/${partCount}, got ${JSON.stringify(v)}`);
				else if (Number(m[2]) !== partCount) err(`--part=${v}: this harness has ${partCount} parts, so the total must be ${partCount} (the CI matrix and the part table disagree)`);
				else if (Number(m[1]) < 1 || Number(m[1]) > partCount) err(`--part=${v}: the part number must be 1 to ${partCount}`);
				else out.part = { n: Number(m[1]), total: Number(m[2]) };
			}
		} else err(`unknown argument ${JSON.stringify(a)} (known: --only=, --part=N/${partCount}, --obsidian=pinned|installed, --check-parts)`);
	}
	if (out.only && out.part) err('--part and --only cannot be combined');
	if (out.checkParts && (out.only || out.part || out.obsidian)) err('--check-parts takes no other argument');
	return out;
}
