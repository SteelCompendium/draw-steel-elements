import { execFileSync } from 'child_process';
import path from 'path';
import grayMatterStub from '../../../src/utils/grayMatterStub';

// SC-737 — build gate: the production main.js must never contain `require("fs")` or
// `eval(`. Both used to come from gray-matter (pulled in by steel-compendium-sdk's
// CommonJS barrel), which Obsidian's review flagged as direct filesystem access.
// esbuild.config.mjs now aliases `gray-matter` to src/utils/grayMatterStub.ts and runs
// scripts/check-no-fs-eval.mjs after every production build. The wired-in gate is already
// exercised for real by `cssNesting.test.ts`, whose beforeAll runs the production build
// (a hit exits 1 and fails that suite), so this file covers the detector and the stub.
//
// scripts/check-no-fs-eval.mjs is ESM and jest has no ESM support here, so the detector
// runs in a real `node --input-type=module -e` subprocess, as checkNoDynamicScript.test.ts does.

const repoRoot = path.resolve(__dirname, '../../..');
const gateModule = path.join(repoRoot, 'scripts/check-no-fs-eval.mjs');

interface Hit { kind: string; offset: number; context: string }

function findHits(source: string): Hit[] {
	const stdout = execFileSync('node', ['--input-type=module', '-e', `
		import { findFsAndEval } from ${JSON.stringify(gateModule)};
		console.log(JSON.stringify(findFsAndEval(${JSON.stringify(source)})));
	`], { cwd: repoRoot, encoding: 'utf8' });
	return JSON.parse(stdout.trim().split('\n').pop() as string) as Hit[];
}

describe('SC-737: scripts/check-no-fs-eval.mjs detector', () => {
	test('flags require("fs") and require("node:fs") in any quote style — and nothing that merely resembles them', () => {
		const sample = [
			'var a=require("fs");',
			"var b=require('node:fs')",
			'var c=require(`fs`)',
			'var d = require ( "fs" )',
			'var e=require("fs-extra")', // must NOT match
			'var f=require("./fs")', // must NOT match
			'var g=require("path")', // must NOT match
			'var h=myrequire("fs")', // must NOT match
		].join('\n');
		const hits = findHits(sample);
		expect(hits).toHaveLength(4);
		expect(hits.every((hit) => hit.kind === 'require("fs")')).toBe(true);
	});

	test('flags require("fs/promises"), require("node:fs/promises") and require("original-fs") — and lookalike names do NOT match', () => {
		const sample = [
			'var a=require("fs/promises")',
			"var b=require('node:fs/promises')",
			'var c=require(`original-fs`)',
			'var d=require("fs/promises-extra")', // must NOT match
			'var e=require("original-fs-extra")', // must NOT match
			'var f=require("node:path")', // must NOT match
		].join('\n');
		const hits = findHits(sample);
		expect(hits).toHaveLength(3);
		expect(hits.every((hit) => hit.kind === 'require("fs")')).toBe(true);
	});

	test('flags eval( calls — and retrieval(, $eval( or an `eval` word in a string do NOT match', () => {
		const sample = [
			'eval("1+1")',
			'x = window.eval (code)',
			'y = retrieval(z)', // must NOT match
			'z = $eval(q)', // must NOT match
			'var s = "we eval things"', // must NOT match
		].join('\n');
		const hits = findHits(sample);
		expect(hits).toHaveLength(2);
		expect(hits.every((hit) => hit.kind === 'eval(')).toBe(true);
	});

	test('does not flag new Function (ajv schema compilation is accepted), and reports offset and context in order', () => {
		const prefix = 'const a = new Function("return 1");\n';
		const sample = prefix + 'eval(x);\nrequire("fs");';
		const hits = findHits(sample);
		expect(hits.map((hit) => hit.kind)).toEqual(['eval(', 'require("fs")']);
		expect(hits[0].offset).toBe(prefix.length);
		expect(hits[0].context).toContain('eval(x)');
		expect(hits[1].offset).toBeGreaterThan(hits[0].offset);
	});
});

describe('SC-737: the gray-matter stub', () => {
	test('throws a clear error when called, so a Markdown reader fails loudly instead of silently', () => {
		expect(() => (grayMatterStub as (...args: unknown[]) => unknown)('---\na: 1\n---')).toThrow(/does not bundle gray-matter/);
	});
});
