import { spawnSync, execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

// #323: the in-repo byte-level freeze gate (`visual-harness/freeze/check.mjs`, `npm run freeze`).
// ESM `.mjs` and no ESM support in this repo's jest config, so — like `captureViewport.test.ts`
// — the pure decision functions run in a `node --input-type=module` subprocess, and the CLI is
// spawned for real against a scratch shots dir.

const repoRoot = path.resolve(__dirname, '../../..');
const mod = path.join(repoRoot, 'visual-harness/freeze/check.mjs');

function run(expr: string): any {
	const stdout = execFileSync(
		'node',
		['--input-type=module', '-e', `import * as m from ${JSON.stringify(mod)}; console.log(JSON.stringify(${expr}));`],
		{ cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
	);
	return JSON.parse(stdout.trim().split('\n').pop() as string);
}

const h = (c: string) => c.repeat(64);
const mapExpr = (o: Record<string, string>) => `new Map(${JSON.stringify(Object.entries(o))})`;
const decide = (baseline: Record<string, string>, produced: Record<string, string>, opts = '{}') =>
	run(`m.evaluateFreeze(${mapExpr(baseline)}, ${mapExpr(produced)}, ${opts})`);

describe('#323 freeze — the decision', () => {
	it('is OK when every listed file is present with the same bytes', () => {
		const r = decide({ 'a--steel-print.png': h('a') }, { 'a--steel-print.png': h('a') });
		expect(r).toMatchObject({ violated: false, ok: 1, total: 1, mismatched: [], missing: [], unbaselined: [] });
	});

	it('fails on a listed file whose bytes differ, and names it', () => {
		const r = decide({ 'a--steel-print.png': h('a'), 'b--steel-realprint.png': h('b') }, { 'a--steel-print.png': h('c'), 'b--steel-realprint.png': h('b') });
		expect(r.violated).toBe(true);
		expect(r.mismatched).toEqual(['a--steel-print.png']);
		expect(r.ok).toBe(1);
	});

	it('fails on a listed file that is absent in a full run, but only reports it under allowMissing', () => {
		const base = { 'a--steel-print.png': h('a'), 'b--steel-print.png': h('b') };
		const prod = { 'a--steel-print.png': h('a') };
		const full = decide(base, prod);
		expect(full.violated).toBe(true);
		expect(full.missing).toEqual(['b--steel-print.png']);
		const narrowed = decide(base, prod, '{ allowMissing: true }');
		expect(narrowed.violated).toBe(false);
		expect(narrowed.missing).toEqual(['b--steel-print.png']);
		// a mismatch is fatal in both modes
		expect(decide(base, { 'a--steel-print.png': h('z') }, '{ allowMissing: true }').violated).toBe(true);
	});

	it('does not fail on a produced frozen-class file with no baseline line, but names it', () => {
		const r = decide({ 'a--steel-print.png': h('a') }, { 'a--steel-print.png': h('a'), 'new--steel-realprint.png': h('n'), 'new--steel-print.png': h('m') });
		expect(r.violated).toBe(false);
		expect(r.unbaselined).toEqual(['new--steel-print.png', 'new--steel-realprint.png']);
	});

	it('rejects a duplicated name and a malformed line in the baseline', () => {
		expect(() => run(`m.parseBaseline("${h('a')}  x--steel-print.png\\n${h('b')}  x--steel-print.png\\n")`)).toThrow();
		expect(() => run(`m.parseBaseline("not a hash  x--steel-print.png\\n")`)).toThrow();
		expect(run(`[...m.parseBaseline("${h('A')}  x--steel-print.png\\n\\n")]`)).toEqual([['x--steel-print.png', h('a')]]);
	});

	it('words the verdict like the old script: freeze OK (N/N …) / FREEZE VIOLATED (…)', () => {
		const ok = run(`m.summaryLines(m.evaluateFreeze(${mapExpr({ 'a--steel-print.png': h('a') })}, ${mapExpr({ 'a--steel-print.png': h('a'), 'n--steel-print.png': h('n') })}))`);
		expect(ok[0]).toMatch(/^freeze OK \(1\/1 frozen print PNGs byte-identical/);
		expect(ok[0]).toMatch(/1 produced frozen-class PNGs have no baseline line/);
		expect(ok).toContain('unbaselined: n--steel-print.png');
		const bad = run(`m.summaryLines(m.evaluateFreeze(${mapExpr({ 'a--steel-print.png': h('a') })}, ${mapExpr({ 'a--steel-print.png': h('b') })}))`);
		expect(bad).toEqual(['FREEZE VIOLATED (1 checksum mismatches, 0 missing)', 'mismatch: a--steel-print.png']);
		const part = run(`m.summaryLines(m.evaluateFreeze(${mapExpr({ 'a--steel-print.png': h('a'), 'b--steel-print.png': h('b') })}, ${mapExpr({ 'a--steel-print.png': h('a') })}, { allowMissing: true }))`);
		expect(part[0]).toMatch(/^freeze OK \(1\/2 producible OK, 1 not produced in this run \(--allow-missing\), 0 checksum mismatches/);
	});
});

describe('#323 freeze — the CLI', () => {
	let tmp: string;
	let shots: string;
	let baseline: string;
	const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
	// GITHUB_ACTIONS is already 'true' when this suite runs in CI and would add `::error`/`::warning` lines to stdout.
	const cli = (...args: string[]) =>
		spawnSync('node', [mod, `--shots-dir=${shots}`, `--baseline=${baseline}`, ...args], { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } });

	beforeEach(() => {
		tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-freeze-'));
		shots = path.join(tmp, 'shots');
		fs.mkdirSync(shots);
		baseline = path.join(tmp, 'baseline.sha256');
		fs.writeFileSync(path.join(shots, 'a--steel-print.png'), 'AAA');
		fs.writeFileSync(path.join(shots, 'b--steel-realprint.png'), 'BBB');
		fs.writeFileSync(path.join(shots, 'a--steel-dark.png'), 'not frozen class');
		fs.writeFileSync(baseline, `${sha('AAA')}  a--steel-print.png\n${sha('BBB')}  b--steel-realprint.png\n`);
	});
	afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

	it('exits 0 with the OK line when everything matches', () => {
		const r = cli();
		expect(r.status).toBe(0);
		expect(r.stdout).toMatch(/^freeze OK \(2\/2 /);
	});

	it('exits 1 naming the file when one byte moves, and never writes the baseline', () => {
		const before = fs.readFileSync(baseline, 'utf8');
		fs.writeFileSync(path.join(shots, 'a--steel-print.png'), 'AAB');
		const r = cli('--print-lines', `--collect=${path.join(tmp, 'out')}`);
		expect(r.status).toBe(1);
		expect(r.stderr).toMatch(/FREEZE VIOLATED \(1 checksum mismatches/);
		expect(r.stderr).toMatch(/mismatch: a--steel-print\.png/);
		expect(r.stdout.trim()).toBe(`${sha('AAB')}  a--steel-print.png`); // --print-lines: only the paste-ready line on stdout
		expect(fs.readFileSync(path.join(tmp, 'out', 'a--steel-print.png'), 'utf8')).toBe('AAB');
		expect(fs.readFileSync(baseline, 'utf8')).toBe(before);
	});

	it('exits 1 for an absent listed file, 0 with --allow-missing', () => {
		fs.rmSync(path.join(shots, 'b--steel-realprint.png'));
		expect(cli().status).toBe(1);
		const r = cli('--allow-missing');
		expect(r.status).toBe(0);
		expect(r.stdout).toMatch(/--allow-missing/);
	});

	it('--allow-missing with NOT ONE baseline file present exits 2 and says nothing was checked (never "freeze OK")', () => {
		fs.rmSync(path.join(shots, 'a--steel-print.png'));
		fs.rmSync(path.join(shots, 'b--steel-realprint.png'));
		fs.writeFileSync(path.join(shots, 'other--steel-print.png'), 'unbaselined'); // a frozen-class file the baseline does not list does not count
		const r = cli('--allow-missing');
		expect(r.status).toBe(2);
		expect(r.stdout).not.toMatch(/freeze OK/);
		expect(r.stderr).toMatch(/nothing was checked: none of the 2 baseline files is in /);
		// without the flag the same state is the ordinary missing-file failure
		expect(cli().status).toBe(1);
		// one file present again: the narrowed-run case the flag exists for still passes
		fs.writeFileSync(path.join(shots, 'a--steel-print.png'), 'AAA');
		expect(cli('--allow-missing').status).toBe(0);
	});

	it('exits 0 and warns under GitHub Actions for an unbaselined fixture', () => {
		fs.writeFileSync(path.join(shots, 'new--steel-print.png'), 'N');
		const r = spawnSync('node', [mod, `--shots-dir=${shots}`, `--baseline=${baseline}`], { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true' } });
		expect(r.status).toBe(0);
		expect(r.stdout.match(/^::warning title=freeze::/gm)).toHaveLength(1);
		expect(r.stdout).toMatch(/new--steel-print\.png/);
	});

	it('exits 2 for a missing shots dir, an unreadable baseline, and a baseline with a duplicate name', () => {
		expect(spawnSync('node', [mod, `--shots-dir=${path.join(tmp, 'nope')}`, `--baseline=${baseline}`], { encoding: 'utf8' }).status).toBe(2);
		expect(spawnSync('node', [mod, `--shots-dir=${shots}`, `--baseline=${path.join(tmp, 'nope.sha256')}`], { encoding: 'utf8' }).status).toBe(2);
		fs.appendFileSync(baseline, `${sha('AAA')}  a--steel-print.png\n`);
		const r = cli();
		expect(r.status).toBe(2);
		expect(r.stderr).toMatch(/duplicate name in the baseline: a--steel-print\.png/);
	});
});
