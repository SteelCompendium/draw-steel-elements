// SC-736 — Obsidian's automated community review rejected 7.0.0 for lint-disable comments and a few
// dependency / DOM findings. These tests keep the repo from sliding back, independent of `npm run lint`
// (which enforces the same two rules through eslint-plugin-eslint-comments, see eslint.config.mjs).
import * as fs from 'fs';
import * as path from 'path';

const repo = path.resolve(__dirname, '../../..');

/** Every source file the review (or this repo's lint) reads. Skips generated and vendored trees. */
function sourceFiles(dir: string, out: string[] = []): string[] {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			if (['node_modules', '.git', '.out', 'dist', 'shots', 'demo-vault', 'docs', 'assets'].includes(entry.name)) continue;
			sourceFiles(full, out);
		} else if (/\.(ts|mts|mjs|cjs|js)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) {
			out.push(full);
		}
	}
	return out;
}

// Built from parts so this file does not match its own scan.
const DIRECTIVE = new RegExp(String.raw`(?://|/\*)\s*eslint-` + String.raw`(?:disable|disable-next-line|disable-line)\b([^\n]*)`, 'g');

function directives(): { file: string; line: number; text: string }[] {
	const found: { file: string; line: number; text: string }[] = [];
	for (const file of sourceFiles(repo)) {
		const lines = fs.readFileSync(file, 'utf8').split('\n');
		lines.forEach((text, i) => {
			DIRECTIVE.lastIndex = 0;
			if (DIRECTIVE.test(text)) found.push({ file: path.relative(repo, file), line: i + 1, text: text.trim() });
		});
	}
	return found;
}

describe('SC-736: the community review rejects disable comments for these rules', () => {
	test('no file in the repo disables an obsidianmd/* rule or @typescript-eslint/no-explicit-any', () => {
		const offenders = directives().filter((d) => /obsidianmd\/|no-explicit-any/.test(d.text));
		expect(offenders.map((d) => `${d.file}:${d.line}`)).toEqual([]);
	});

	test('every remaining lint directive carries a "-- reason"', () => {
		const bare = directives().filter((d) => !/\s--\s+\S/.test(d.text));
		expect(bare.map((d) => `${d.file}:${d.line}`)).toEqual([]);
	});

	test('eslint.config.mjs fails lint on a restricted disable and on an undescribed directive, and lint covers every directory', () => {
		const config = fs.readFileSync(path.join(repo, 'eslint.config.mjs'), 'utf8');
		expect(config).toMatch(/eslint-comments\/no-restricted-disable"\s*:\s*\["error"/);
		expect(config).toMatch(/RESTRICTED_DISABLES\s*=\s*\["obsidianmd\/\*",\s*"@typescript-eslint\/no-explicit-any"\]/);
		expect(config).toMatch(/eslint-comments\/require-description"\s*:\s*"error"/);
		const lint = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).scripts.lint as string;
		for (const dir of ['src', 'main.ts', 'e2e', 'test', 'visual-harness', 'tools', 'scripts', 'jest.config.ts']) {
			expect(lint.split(/\s+/)).toContain(dir);
		}
	});
});

describe('SC-736: the pre-submission mirror and the dependency findings', () => {
	const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')) as {
		scripts: Record<string, string>;
		dependencies?: Record<string, string>;
		devDependencies?: Record<string, string>;
	};

	test('`npm run lint:review` runs the separate review config over the review scope', () => {
		const script = pkg.scripts['lint:review'];
		expect(script).toContain('-c eslint.review.config.mjs');
		for (const target of ['src', 'main.ts', 'e2e', 'visual-harness', 'jest.config.ts']) expect(script.split(/\s+/)).toContain(target);
		expect(fs.existsSync(path.join(repo, 'eslint.review.config.mjs'))).toBe(true);
	});

	test('package.json no longer lists builtin-modules or js-yaml, and the bundle reads Node built-ins from node:module', () => {
		const all = { ...pkg.dependencies, ...pkg.devDependencies };
		expect(all).not.toHaveProperty('builtin-modules');
		expect(all).not.toHaveProperty('js-yaml');
		expect(all).not.toHaveProperty('@types/js-yaml');
		const esbuild = fs.readFileSync(path.join(repo, 'esbuild.config.mjs'), 'utf8');
		expect(esbuild).toContain('from "node:module"');
		expect(esbuild).not.toContain('from "builtin-modules"');
	});

	test('the harness shim writes no innerHTML (the review blocks on it)', () => {
		const shim = fs.readFileSync(path.join(repo, 'visual-harness/shim/obsidian.ts'), 'utf8');
		expect(shim).not.toMatch(/\.(inner|outer)HTML\s*=[^=]/);
	});
});
