import { spawnSync } from 'child_process';
import path from 'path';

// GitHub #323 — the lifecycle part table (visual-harness/lifecycle-parts.mjs), its drift guard and the
// harness's argument parser. The modules are ESM (.mjs) and this repo's jest config has no ESM support, so —
// the same pattern as obsidianAppCssPin.test.ts — each case runs a small module script in a real `node`
// subprocess and reads back one JSON line. The last test runs the real harness with --check-parts, which
// launches nothing: it is the check the `test` job runs, so a scenario added to SCENARIOS without a part
// fails here as well as in CI.

const repoRoot = path.resolve(__dirname, '../../..');
const partsModule = path.join(repoRoot, 'visual-harness/lifecycle-parts.mjs');
const pinModule = path.join(repoRoot, 'visual-harness/obsidian-lifecycle.pin.mjs');
const harness = path.join(repoRoot, 'visual-harness/obsidian-lifecycle.mjs');

function runModuleScript(code: string): unknown {
	const r = spawnSync('node', ['--input-type=module', '-e', code], { cwd: repoRoot, encoding: 'utf8' });
	if (r.status !== 0) throw new Error(`node exited ${r.status}: ${r.stderr}`);
	return JSON.parse(r.stdout.trim().split('\n').pop() as string);
}

const check = (ids: string[], parts: string[][]): string[] =>
	runModuleScript(`
		import { checkParts } from ${JSON.stringify(partsModule)};
		console.log(JSON.stringify(checkParts(${JSON.stringify(ids)}, ${JSON.stringify(parts)})));
	`) as string[];

const parse = (argv: string[], partCount = 7) =>
	runModuleScript(`
		import { parseLifecycleArgs } from ${JSON.stringify(partsModule)};
		console.log(JSON.stringify(parseLifecycleArgs(${JSON.stringify(argv)}, ${partCount})));
	`) as { only: string[] | null; part: { n: number; total: number } | null; obsidian: string | null; checkParts: boolean; errors: string[] };

describe('GitHub #323: checkParts (a scenario in no part must fail, not be skipped)', () => {
	it('is clean when every scenario is in exactly one part', () => {
		expect(check(['A', 'B', 'C'], [['A', 'C'], ['B']])).toEqual([]);
	});

	it('names a scenario that is in no part', () => {
		expect(check(['A', 'B', 'C'], [['A'], ['B']])).toEqual(['C is in no part']);
	});

	it('names a scenario that is in two parts', () => {
		expect(check(['A', 'B'], [['A', 'B'], ['B']])).toEqual(['B is in more than one part (1, 2)']);
	});

	it('names a part id that is not a scenario', () => {
		expect(check(['A'], [['A', 'Z']])).toEqual(['part 1 names Z, which is not a scenario']);
	});

	it('names an empty part', () => {
		expect(check(['A'], [['A'], []])).toEqual(['part 2 is empty']);
	});
});

describe('GitHub #323: parseLifecycleArgs', () => {
	it('reads --part=N/T, --only=, --obsidian= and --check-parts', () => {
		expect(parse(['--part=3/7']).part).toEqual({ n: 3, total: 7 });
		expect(parse(['--only=G-S7a,G-S6a']).only).toEqual(['G-S7a', 'G-S6a']);
		expect(parse(['--obsidian=installed']).obsidian).toBe('installed');
		expect(parse(['--check-parts']).checkParts).toBe(true);
		expect(parse([]).errors).toEqual([]);
	});

	it('refuses the space form of a value flag instead of running everything', () => {
		for (const argv of [['--part', '3/7'], ['--only', 'G-S7a'], ['--obsidian', 'installed']]) {
			const r = parse(argv);
			expect(r.errors).toHaveLength(1);
			expect(r.errors[0]).toMatch(/needs a value with an equals sign/);
		}
	});

	it('refuses a part total that is not the table length, or a part number out of range', () => {
		expect(parse(['--part=3/8']).errors[0]).toMatch(/must be 7/);
		expect(parse(['--part=0/7']).errors[0]).toMatch(/1 to 7/);
		expect(parse(['--part=8/7']).errors[0]).toMatch(/1 to 7/);
		expect(parse(['--part=x']).errors[0]).toMatch(/N\/7/);
	});

	it('refuses a value flag given twice (the last one used to win silently), once per flag', () => {
		for (const argv of [['--part=3/7', '--part=4/7'], ['--only=G-S1', '--only=G-S2'], ['--obsidian=pinned', '--obsidian=installed'], ['--part=3/7', '--part=3/7']]) {
			const r = parse(argv);
			expect(r.errors).toHaveLength(1);
			expect(r.errors[0]).toMatch(/--(part|only|obsidian) is given twice/);
		}
		// different flags once each are still fine
		expect(parse(['--only=G-S1', '--obsidian=installed']).errors).toEqual([]);
	});

	it('refuses --part with --only, an empty value, an unknown flag and a bad --obsidian', () => {
		expect(parse(['--part=1/7', '--only=G-S7a']).errors).toEqual(['--part and --only cannot be combined']);
		expect(parse(['--only=']).errors[0]).toMatch(/no value/);
		expect(parse(['--onyl=G-S7a']).errors[0]).toMatch(/unknown argument/);
		expect(parse(['--obsidian=latest']).errors[0]).toMatch(/pinned or installed/);
	});
});

describe('GitHub #323: the committed part table and pin', () => {
	it('the pin names an x.y.z app and installer, the installer not newer than the app', () => {
		const pin = runModuleScript(`
			import { LIFECYCLE_OBSIDIAN } from ${JSON.stringify(pinModule)};
			console.log(JSON.stringify(LIFECYCLE_OBSIDIAN));
		`) as { app: string; installer: string };
		expect(pin.app).toMatch(/^\d+\.\d+\.\d+$/);
		expect(pin.installer).toMatch(/^\d+\.\d+\.\d+$/);
		const n = (v: string) => v.split('.').reduce((acc, p) => acc * 1000 + Number(p), 0);
		expect(n(pin.installer)).toBeLessThanOrEqual(n(pin.app));
	});

	it('covers every scenario of the real harness exactly once (--check-parts, launches nothing)', () => {
		const r = spawnSync('node', [harness, '--check-parts'], { cwd: repoRoot, encoding: 'utf8' });
		expect(r.stdout).toMatch(/OBSIDIAN-LIFECYCLE parts ok: 7 parts, \d+ scenarios, each in exactly one part/);
		expect(r.status).toBe(0);
	});
});
