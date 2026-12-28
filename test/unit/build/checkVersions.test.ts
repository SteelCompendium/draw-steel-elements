import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

// #359 — manifest.json, package.json, package-lock.json and versions.json must agree on the
// plugin version; a hand-made bump that forgets one turns this red.
//
// scripts/check-versions.mjs is ESM and jest has no ESM support here, so it runs in a real
// `node` subprocess, as checkNoFsEval.test.ts does.

const repoRoot = path.resolve(__dirname, '../../..');
const gateModule = path.join(repoRoot, 'scripts/check-versions.mjs');
const FILES = ['manifest.json', 'package.json', 'package-lock.json', 'versions.json'];

// The fields the cases write, across the four files; `packages` exists only in the lockfile,
// and versions.json is a plain map (the index signature).
interface Json {
	version: string;
	minAppVersion: string;
	packages: Record<string, { version: string }>;
	[key: string]: unknown;
}

function problemsIn(dir: string): string[] {
	const stdout = execFileSync('node', ['--input-type=module', '-e', `
		import { checkVersions } from ${JSON.stringify(gateModule)};
		console.log(JSON.stringify(checkVersions(${JSON.stringify(dir)})));
	`], { cwd: repoRoot, encoding: 'utf8' });
	return JSON.parse(stdout.trim().split('\n').pop() as string) as string[];
}

describe('#359: scripts/check-versions.mjs', () => {
	let dir: string;

	const edit = (file: string, change: (json: Json) => void): void => {
		const target = path.join(dir, file);
		const json = JSON.parse(fs.readFileSync(target, 'utf8')) as Json;
		change(json);
		fs.writeFileSync(target, JSON.stringify(json));
	};

	/** Writes `version` into every file of the copy, except the ones named in `leftBehind`. */
	const bump = (version: string, ...leftBehind: string[]): void => {
		const to = (file: string, change: (json: Json) => void): void => {
			if (!leftBehind.includes(file)) edit(file, change);
		};
		to('manifest.json', (json) => { json.version = version; });
		to('package.json', (json) => { json.version = version; });
		to('package-lock.json', (json) => {
			json.version = version;
			json.packages[''].version = version;
		});
		to('versions.json', (json) => { json[version] = '1.13.0'; });
	};

	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-check-versions-'));
		for (const file of FILES) fs.copyFileSync(path.join(repoRoot, file), path.join(dir, file));
		let current = '';
		edit('manifest.json', (json) => { json.minAppVersion = '1.13.0'; current = json.version; });
		edit('versions.json', (json) => { json[current] = '1.13.0'; });
	});

	afterEach(() => {
		fs.rmSync(dir, { recursive: true, force: true });
	});

	test('the repo itself has no problems', () => {
		expect(problemsIn(repoRoot)).toEqual([]);
	});

	test('a copy with every file bumped has no problems', () => {
		bump('999.0.0');
		expect(problemsIn(dir)).toEqual([]);
	});

	test('manifest.json left behind', () => {
		bump('999.0.0', 'manifest.json');
		const problems = problemsIn(dir);
		expect(problems).toHaveLength(3);
		expect(problems.every((problem) => problem.includes('is "999.0.0", manifest.json has'))).toBe(true);
	});

	test('package.json left behind', () => {
		bump('999.0.0', 'package.json');
		expect(problemsIn(dir)).toEqual([expect.stringMatching(/^package\.json version is /)]);
	});

	test('package-lock.json left behind, in both of its version fields', () => {
		bump('999.0.0', 'package-lock.json');
		expect(problemsIn(dir)).toEqual([
			expect.stringMatching(/^package-lock\.json version is /),
			expect.stringMatching(/^package-lock\.json packages\[""\]\.version is /),
		]);
	});

	test('versions.json left behind', () => {
		bump('999.0.0', 'versions.json');
		expect(problemsIn(dir)).toEqual([expect.stringMatching(/^versions\.json row for "999\.0\.0" is "undefined"/)]);
	});

	test('an rc version, even when every file has it', () => {
		bump('999.0.0-rc.1');
		expect(problemsIn(dir)).toEqual(['manifest.json version "999.0.0-rc.1" is not x.y.z']);
	});

	test('a versions.json row that is not minAppVersion', () => {
		bump('999.0.0');
		edit('versions.json', (json) => { json['999.0.0'] = '0.15.0'; });
		expect(problemsIn(dir)).toEqual([expect.stringContaining('is "0.15.0", manifest.json minAppVersion is "1.13.0"')]);
	});

	test('run directly, it prints one OK line, or the problems and exit 1', () => {
		const run = (target: string) => spawnSync('node', [gateModule, target], { encoding: 'utf8' });
		bump('999.0.0');
		const good = run(dir);
		expect(good.status).toBe(0);
		expect(good.stdout.trim().split('\n')).toEqual([expect.stringContaining('check-versions: OK')]);

		bump('999.0.1', 'package.json');
		const bad = run(dir);
		expect(bad.status).toBe(1);
		expect(bad.stderr).toContain('package.json version is "999.0.0", manifest.json has "999.0.1"');
	});
});
