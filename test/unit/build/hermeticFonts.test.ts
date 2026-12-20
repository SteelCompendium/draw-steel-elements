/**
 * @jest-environment jsdom
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

// #323: the shots harness's own fontconfig (`visual-harness/hermetic-fonts.mjs`). It is an ESM
// `.mjs` module and this repo's jest config has no ESM support, so — like
// `captureViewport.test.ts` — these tests spawn a real `node --input-type=module` subprocess
// and read back JSON.

const repoRoot = path.resolve(__dirname, '../../..');
const mod = path.join(repoRoot, 'visual-harness/hermetic-fonts.mjs');
const fontsDir = path.join(repoRoot, 'visual-harness/fonts');

function run(expr: string): any {
	const stdout = execFileSync(
		'node',
		[
			'--input-type=module',
			'-e',
			`import * as m from ${JSON.stringify(mod)};
			 const r = await (async () => (${expr}))();
			 console.log(JSON.stringify(r));`,
		],
		{ cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }, // keep the expected-throw stderr out of jest's output
	);
	return JSON.parse(stdout.trim().split('\n').pop() as string);
}

const H1 = 'a'.repeat(64);
const H2 = 'b'.repeat(64);

describe('#323 — the harness fontconfig', () => {
	it('parses sha256sum lines and rejects a malformed or duplicated one', () => {
		expect(run(`[...m.parseSha256Sums("${H1}  A.ttf\\n${H2} *B.ttf\\n\\n")]`)).toEqual([
			['A.ttf', H1],
			['B.ttf', H2],
		]);
		expect(() => run(`m.parseSha256Sums("nothex  A.ttf")`)).toThrow();
		expect(() => run(`m.parseSha256Sums("${H1}  A.ttf\\n${H2}  A.ttf")`)).toThrow();
	});

	it('compareManifest: silent when files and manifest agree, names a missing, altered or unlisted font', () => {
		const ok = `m.compareManifest(new Map([["A.ttf","${H1}"]]), new Map([["A.ttf","${H1}"]]))`;
		expect(run(ok)).toEqual([]);
		const bad = run(
			`m.compareManifest(new Map([["A.ttf","${H1}"],["B.ttf","${H1}"]]), new Map([["A.ttf","${H2}"],["C.ttf","${H1}"]]))`,
		);
		expect(bad).toHaveLength(3);
		expect(bad.join('\n')).toMatch(/sha256 differs: A\.ttf/);
		expect(bad.join('\n')).toMatch(/missing: B\.ttf/);
		expect(bad.join('\n')).toMatch(/not in SHA256SUMS: C\.ttf/);
	});

	it('renderFontsConf fills the placeholders and XML-escapes the paths', () => {
		const out: string = run(`m.renderFontsConf("<dir>@FONT_DIR@</dir><cachedir>@CACHE_DIR@</cachedir><dir>@FONT_DIR@</dir>", "/a&b/<f>", "/c")`);
		expect(out).toBe('<dir>/a&amp;b/&lt;f&gt;</dir><cachedir>/c</cachedir><dir>/a&amp;b/&lt;f&gt;</dir>');
	});

	it('renderFontsConf keeps the emoji block (with its directory) only when an emoji directory is given', () => {
		const tpl = 'A<!-- @EMOJI:BEGIN@ -->\n  <dir>@EMOJI_DIR@</dir>\n  <!-- @EMOJI:END@ -->\nB';
		expect(run(`m.renderFontsConf(${JSON.stringify(tpl)}, "/f", "/c")`)).toBe('AB');
		const withEmoji: string = run(`m.renderFontsConf(${JSON.stringify(tpl)}, "/f", "/c", "/d/e&e")`);
		expect(withEmoji).toContain('<dir>/d/e&amp;e</dir>');
		expect(withEmoji).not.toContain('@EMOJI_DIR@');
	});

	it('the committed template is hermetic: one vendored font dir (plus the emoji block\'s one), no conf.d include, rgba none, no machine path', () => {
		const tpl = fs.readFileSync(path.join(fontsDir, 'fonts.conf.in'), 'utf8');
		expect(tpl.match(/<dir>/g)).toHaveLength(2);
		const without: string = run(`m.renderFontsConf(${JSON.stringify(tpl)}, "/some/fonts", "/some/cache")`);
		expect(without.match(/<dir>/g)).toEqual(['<dir>']);
		expect(without).not.toMatch(/<family>Noto Color Emoji|@EMOJI:/);
		const withEmoji: string = run(`m.renderFontsConf(${JSON.stringify(tpl)}, "/some/fonts", "/some/cache", "/some/emoji")`);
		expect(withEmoji.match(/<dir>[^<]*<\/dir>/g)).toEqual(['<dir>/some/fonts</dir>', '<dir>/some/emoji</dir>']);
		expect(tpl).not.toMatch(/<include/);
		expect(tpl).not.toMatch(/\/usr\/|\/home\/|~\/|\.local|\.fonts/);
		expect(tpl).toMatch(/name="rgba"[^>]*><const>none</);
	});

	it('the template defines the sentinel family (strongly bound to a vendored face) and the self-check expects exactly that answer', () => {
		const tpl = fs.readFileSync(path.join(fontsDir, 'fonts.conf.in'), 'utf8');
		const conf: string = run(`m.renderFontsConf(${JSON.stringify(tpl)}, "/some/fonts", "/some/cache")`);
		expect(conf).toMatch(/<test name="family"><string>dse-hermetic-sentinel<\/string><\/test>\s*<edit name="family" mode="assign" binding="strong"><string>DejaVu Serif<\/string><\/edit>/);
		expect(run(`m.EXPECTED_PLATFORM_FONTS['dse-hermetic-sentinel']`)).toBe('DejaVu Serif');
		// the answer is a vendored face that no host config maps the sentinel to
		expect(fs.readdirSync(fontsDir)).toContain('DejaVuSerif.ttf');
	});

	it('the committed template and the config rendered from it are well-formed XML (Chromium silently falls back to the HOST fontconfig on a parse error)', () => {
		// Regression: a `--` inside a comment ("--font-print") made fontconfig refuse the whole file.
		const tpl = fs.readFileSync(path.join(fontsDir, 'fonts.conf.in'), 'utf8');
		const rendered: string = run(`m.renderFontsConf(${JSON.stringify(tpl)}, "/some/fonts", "/some/cache")`);
		const renderedEmoji: string = run(`m.renderFontsConf(${JSON.stringify(tpl)}, "/some/fonts", "/some/cache", "/some/emoji")`);
		const parser = new DOMParser();
		for (const text of [rendered, renderedEmoji]) {
			const doc = parser.parseFromString(text, 'application/xml');
			expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
			expect(doc.documentElement.tagName).toBe('fontconfig');
		}
		// and the check can fail: the same text with a double hyphen in a comment is rejected
		const broken = parser.parseFromString(rendered.replace('<!--', '<!-- bad -- comment'), 'application/xml');
		expect(broken.getElementsByTagName('parsererror').length).toBeGreaterThan(0);
	});

	it('fontSelfCheckProblems: silent when the browser resolved every family to the vendored font with grayscale text, names every deviation otherwise', () => {
		const good = `{ "sans-serif": "Liberation Sans", "system-ui": "DejaVu Sans", "monospace": "DejaVu Sans Mono", "serif": "Liberation Serif", "Arial": "Liberation Sans", "Times New Roman": "Liberation Serif", "dse-hermetic-sentinel": "DejaVu Serif" }`;
		expect(run(`m.fontSelfCheckProblems(${good}, 0)`)).toEqual([]);
		// what a host-config fallback looks like on the maintainer's machine: Arial -> Arimo, plus subpixel text
		const hostFallback = `{ "sans-serif": "Liberation Sans", "system-ui": "DejaVu Sans", "monospace": "DejaVu Sans Mono", "serif": "Liberation Serif", "Arial": "Arimo", "Times New Roman": "Liberation Serif", "dse-hermetic-sentinel": "DejaVu Serif" }`;
		const p = run(`m.fontSelfCheckProblems(${hostFallback}, 312)`);
		expect(p).toHaveLength(2);
		expect(p[0]).toMatch(/Arial drew with "Arimo", expected "Liberation Sans"/);
		expect(p[1]).toMatch(/subpixel-antialiased \(312 coloured pixels\)/);
		expect(run(`m.fontSelfCheckProblems({}, 0)`)).toHaveLength(7);
		// r5a M2: a host whose own config answers the six real families like the harness's (the GitHub runner) is told apart by the sentinel alone
		const runnerLike = good.replace('"dse-hermetic-sentinel": "DejaVu Serif"', '"dse-hermetic-sentinel": "Liberation Serif"');
		const q = run(`m.fontSelfCheckProblems(${runnerLike}, 0)`);
		expect(q).toHaveLength(1);
		expect(q[0]).toMatch(/font-family dse-hermetic-sentinel drew with "Liberation Serif", expected "DejaVu Serif"/);
	});

	it('fontSelfCheckProblems: with the emoji font configured, an emoji that drew with anything else (or nothing) fails the check', () => {
		const good = `{ "sans-serif": "Liberation Sans", "system-ui": "DejaVu Sans", "monospace": "DejaVu Sans Mono", "serif": "Liberation Serif", "Arial": "Liberation Sans", "Times New Roman": "Liberation Serif", "dse-hermetic-sentinel": "DejaVu Serif" }`;
		expect(run(`m.fontSelfCheckProblems(${good}, 0, { "star": "Noto Color Emoji" })`)).toEqual([]);
		const p = run(`m.fontSelfCheckProblems(${good}, 0, { "star": "Noto Color Emoji", "sparkle": "DejaVu Sans", "x": null })`);
		expect(p).toHaveLength(2);
		expect(p[0]).toMatch(/emoji sparkle drew with "DejaVu Sans", expected "Noto Color Emoji"/);
		expect(p[1]).toMatch(/emoji x drew with nothing/);
		// not configured (no third argument): nothing is asked of emoji
		expect(run(`m.fontSelfCheckProblems(${good}, 0)`)).toEqual([]);
	});

	it('the vendored files match SHA256SUMS exactly (nothing missing, altered or unlisted) and are listed in the README', () => {
		const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-hermetic-fonts-'));
		try {
			const res = run(`(() => { const r = m.prepareHermeticFonts({ platform: 'linux', distDir: ${JSON.stringify(dist)} });
				return { portable: r.portable, fileCount: r.fileCount, line: r.line, env: r.env && { f: r.env.FONTCONFIG_FILE, p: r.env.FONTCONFIG_PATH } }; })()`);
			expect(res.portable).toBe(true);
			expect(res.fileCount).toBe(12);
			expect(res.line).toMatch(/^shots fonts: harness fontconfig \(12 vendored files sha256-verified \+ emoji UNAVAILABLE: emoji draw as boxes, rgba none\)/);
			const conf = fs.readFileSync(res.env.f, 'utf8');
			expect(conf).toContain(`<dir>${fontsDir}</dir>`);
			expect(conf).not.toContain('<family>Noto Color Emoji</family>');
			expect(res.env.f.startsWith(dist)).toBe(true);
			const readme = fs.readFileSync(path.join(fontsDir, 'README.md'), 'utf8');
			for (const line of fs.readFileSync(path.join(fontsDir, 'SHA256SUMS'), 'utf8').trim().split('\n')) {
				const [hash, name] = line.split(/\s+/);
				expect(readme).toContain(`\`${name}\``);
				expect(readme).toContain(hash);
			}
		} finally {
			fs.rmSync(dist, { recursive: true, force: true });
		}
	});

	it('with the emoji font available the config lists its directory and the start line says where it came from', () => {
		const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-hermetic-fonts-emoji-'));
		try {
			const emojiDir = path.join(dist, 'emoji-font');
			fs.mkdirSync(emojiDir);
			fs.writeFileSync(path.join(emojiDir, 'NotoColorEmoji.ttf'), 'x');
			const res = run(`(() => { const r = m.prepareHermeticFonts({ platform: 'linux', distDir: ${JSON.stringify(dist)}, emoji: { available: true, dir: ${JSON.stringify(emojiDir)}, file: ${JSON.stringify(path.join(emojiDir, 'NotoColorEmoji.ttf'))}, source: 'pinned-cache' } });
				return { emoji: r.emoji, line: r.line, f: r.env.FONTCONFIG_FILE }; })()`);
			expect(res.emoji).toBe(true);
			expect(res.line).toMatch(/\+ emoji pinned-cache, rgba none\)/);
			const conf = fs.readFileSync(res.f, 'utf8');
			expect(conf).toContain(`<dir>${emojiDir}</dir>`);
			expect(conf).toContain('<family>Noto Color Emoji</family>');
			// an emoji answer that is not available is the same as none
			const none = run(`m.prepareHermeticFonts({ platform: 'linux', distDir: ${JSON.stringify(dist)}, emoji: { available: false, reason: 'x' } }).emoji`);
			expect(none).toBe(false);
		} finally {
			fs.rmSync(dist, { recursive: true, force: true });
		}
	});

	it('a missing or altered vendored font fails the run instead of falling back', () => {
		const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-hermetic-fonts-bad-'));
		try {
			for (const f of fs.readdirSync(fontsDir)) fs.copyFileSync(path.join(fontsDir, f), path.join(tmp, f));
			const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-hermetic-fonts-bad-dist-'));
			const call = `m.prepareHermeticFonts({ platform: 'linux', fontsDir: ${JSON.stringify(tmp)}, distDir: ${JSON.stringify(outside)} }).fileCount`;
			expect(run(call)).toBe(12);
			fs.appendFileSync(path.join(tmp, 'DejaVuSans.ttf'), 'x'); // altered
			expect(() => run(call)).toThrow(/sha256 differs: DejaVuSans\.ttf/);
			fs.copyFileSync(path.join(fontsDir, 'DejaVuSans.ttf'), path.join(tmp, 'DejaVuSans.ttf'));
			fs.rmSync(path.join(tmp, 'LiberationSans-Bold.ttf')); // missing
			expect(() => run(call)).toThrow(/missing: LiberationSans-Bold\.ttf/);
			fs.copyFileSync(path.join(fontsDir, 'LiberationSans-Bold.ttf'), path.join(tmp, 'LiberationSans-Bold.ttf'));
			expect(run(call)).toBe(12);
			fs.rmSync(outside, { recursive: true, force: true });
		} finally {
			fs.rmSync(tmp, { recursive: true, force: true });
		}
	});

	it('an UNLISTED file in fonts/ is a start-up failure whatever its name (fontconfig loads by content, not extension), and so is a subdirectory (r5a L1)', () => {
		const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-hermetic-fonts-extra-'));
		const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-hermetic-fonts-extra-dist-'));
		try {
			for (const f of fs.readdirSync(fontsDir)) fs.copyFileSync(path.join(fontsDir, f), path.join(tmp, f));
			const call = `m.prepareHermeticFonts({ platform: 'linux', fontsDir: ${JSON.stringify(tmp)}, distDir: ${JSON.stringify(outside)} }).fileCount`;
			expect(run(call)).toBe(12);
			fs.copyFileSync(path.join(fontsDir, 'DejaVuSans.ttf'), path.join(tmp, 'zz-extra.bin'));
			expect(() => run(call)).toThrow(/not in SHA256SUMS: zz-extra\.bin/);
			fs.rmSync(path.join(tmp, 'zz-extra.bin'));
			fs.mkdirSync(path.join(tmp, 'sub'));
			expect(() => run(call)).toThrow(/directory sub\//);
			fs.rmdirSync(path.join(tmp, 'sub'));
			expect(run(call)).toBe(12);
			// the non-font files (README, licences, template, manifest) are not fonts and never trip it
			expect(['README.md', 'SHA256SUMS', 'fonts.conf.in', 'LICENSE-DejaVu.txt', 'LICENSE-Liberation.txt'].map((n) => run(`m.isNonFontFile(${JSON.stringify(n)})`))).toEqual([true, true, true, true, true]);
			expect(run(`m.isNonFontFile('LICENSE-x.bin')`)).toBe(false);
		} finally {
			fs.rmSync(tmp, { recursive: true, force: true });
			fs.rmSync(outside, { recursive: true, force: true });
		}
	});

	it('the emoji directory must hold exactly the one verified file: a stray file (a crashed download\'s leftover, a planted font) fails the run (r5a L1)', () => {
		const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-hermetic-fonts-emoji-extra-'));
		try {
			const emojiDir = path.join(dist, 'emoji-font');
			fs.mkdirSync(emojiDir);
			fs.writeFileSync(path.join(emojiDir, 'NotoColorEmoji.ttf'), 'x');
			const call = `m.prepareHermeticFonts({ platform: 'linux', distDir: ${JSON.stringify(dist)}, emoji: { available: true, dir: ${JSON.stringify(emojiDir)}, file: ${JSON.stringify(path.join(emojiDir, 'NotoColorEmoji.ttf'))}, source: 'pinned-cache' } }).emoji`;
			expect(run(call)).toBe(true);
			fs.writeFileSync(path.join(emojiDir, 'NotoColorEmoji.ttf.123.tmp'), 'half a download');
			expect(() => run(call)).toThrow(/unlisted file in the emoji directory .*: NotoColorEmoji\.ttf\.123\.tmp/);
			fs.rmSync(path.join(emojiDir, 'NotoColorEmoji.ttf.123.tmp'));
			fs.rmSync(path.join(emojiDir, 'NotoColorEmoji.ttf'));
			expect(() => run(call)).toThrow(/missing from the emoji directory/);
		} finally {
			fs.rmSync(dist, { recursive: true, force: true });
		}
	});

	it('off Linux it says the bytes are not portable and returns no env (carries on)', () => {
		const r = run(`m.prepareHermeticFonts({ platform: 'darwin' })`);
		expect(r.portable).toBe(false);
		expect(r.env).toBeNull();
		expect(r.line).toMatch(/NOT PORTABLE on darwin/);
	});

	it('the browser env drops a FONTCONFIG_FILE the caller exported', () => {
		const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-hermetic-fonts-env-'));
		try {
			const stdout = execFileSync(
				'node',
				[
					'--input-type=module',
					'-e',
					`import { prepareHermeticFonts } from ${JSON.stringify(mod)};
					 const e = prepareHermeticFonts({ platform: 'linux', distDir: ${JSON.stringify(dist)} }).env;
					 console.log(JSON.stringify({ f: e.FONTCONFIG_FILE, sysroot: e.FONTCONFIG_SYSROOT ?? null }));`,
				],
				{ cwd: repoRoot, encoding: 'utf8', env: { ...process.env, FONTCONFIG_FILE: '/hostile/fonts.conf', FONTCONFIG_SYSROOT: '/hostile' } },
			);
			const out = JSON.parse(stdout.trim().split('\n').pop() as string);
			expect(out.f).toBe(path.join(dist, 'fonts.conf'));
			expect(out.sysroot).toBeNull();
		} finally {
			fs.rmSync(dist, { recursive: true, force: true });
		}
	});

	it('the browser locale is fixed, whatever LANG the caller has (a tr_TR host would draw PREREQU\u0130S\u0130TE and move frozen bytes)', () => {
		const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-hermetic-fonts-locale-'));
		try {
			const stdout = execFileSync(
				'node',
				[
					'--input-type=module',
					'-e',
					`import { prepareHermeticFonts, HERMETIC_BROWSER_ARGS } from ${JSON.stringify(mod)};
					 const e = prepareHermeticFonts({ platform: 'linux', distDir: ${JSON.stringify(dist)} }).env;
					 console.log(JSON.stringify({ lang: e.LANG, all: e.LC_ALL, language: e.LANGUAGE, args: HERMETIC_BROWSER_ARGS }));`,
				],
				{ cwd: repoRoot, encoding: 'utf8', env: { ...process.env, LANG: 'tr_TR.UTF-8', LC_ALL: 'tr_TR.UTF-8', LANGUAGE: 'tr' } },
			);
			expect(JSON.parse(stdout.trim().split('\n').pop() as string)).toEqual({ lang: 'C.UTF-8', all: 'C.UTF-8', language: '', args: ['--lang=en-US'] });
		} finally {
			fs.rmSync(dist, { recursive: true, force: true });
		}
	});
});
