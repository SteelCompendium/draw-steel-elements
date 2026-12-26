import { execFileSync } from 'child_process';
import path from 'path';
import os from 'os';
import fs from 'fs';

// GitHub #349 — `npm run shots` compares its hand-kept button CSS with the PINNED Obsidian,
// not the newest installed one. Same child-process pattern as obsidianAppCssPin.test.ts
// (jest cannot import `.mjs`). Fake HOMEs and fake asars only: no network, no real ~/.config.

const repoRoot = path.resolve(__dirname, '../../..');
const hostPinModule = path.join(repoRoot, 'visual-harness/obsidian-host-pin.mjs');
const lifecyclePinModule = path.join(repoRoot, 'visual-harness/obsidian-lifecycle.pin.mjs');

function runModuleScript(code: string): unknown {
	const stdout = execFileSync('node', ['--input-type=module', '-e', code], { cwd: repoRoot, encoding: 'utf8' });
	return JSON.parse(stdout.trim().split('\n').pop() as string);
}

/** A minimal asar holding one `app.css` (the layout `readAsarFile` reads). */
function writeAsar(file: string, css: string): void {
	const data = Buffer.from(css, 'utf8');
	const json = Buffer.from(JSON.stringify({ files: { 'app.css': { size: data.length, offset: '0' } } }), 'utf8');
	const head = Buffer.alloc(16);
	head.writeUInt32LE(4, 0);
	head.writeUInt32LE(8 + json.length, 4);
	head.writeUInt32LE(json.length + 4, 8);
	head.writeUInt32LE(json.length, 12);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, Buffer.concat([head, json, data]));
}

describe('#349: findPinnedObsidianAsar', () => {
	const VERSION = '1.15.1';
	const FILE = `obsidian-${VERSION}.asar`;
	let scratch: string;
	let home: string;
	let inConfig: string;
	let inCache: string;

	beforeEach(() => {
		scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'gh349-hostpin-'));
		home = path.join(scratch, 'home');
		inConfig = path.join(home, '.config', 'obsidian', FILE);
		inCache = path.join(home, '.cache', 'dse-e2e-obsidian', 'obsidian-app', FILE);
	});

	afterEach(() => {
		fs.rmSync(scratch, { recursive: true, force: true });
	});

	const find = (env: Record<string, string> = {}) =>
		runModuleScript(`
			import { findPinnedObsidianAsar } from ${JSON.stringify(hostPinModule)};
			console.log(JSON.stringify(findPinnedObsidianAsar(${JSON.stringify({ home, env, version: VERSION })})));
		`) as { path: string | null; css: string | null; lookedAt: string[] };

	it('finds the pinned asar in the config dir', () => {
		writeAsar(inConfig, 'config');
		expect(find()).toMatchObject({ path: inConfig, css: 'config' });
	});

	it('finds it in the download cache when the config dir has none', () => {
		writeAsar(inCache, 'cache');
		expect(find()).toMatchObject({ path: inCache, css: 'cache' });
	});

	it('prefers the config dir when both have it', () => {
		writeAsar(inConfig, 'config');
		writeAsar(inCache, 'cache');
		expect(find()).toMatchObject({ path: inConfig, css: 'config' });
	});

	it('falls through to the cache when the config copy cannot be read', () => {
		writeAsar(inConfig, 'config');
		fs.truncateSync(inConfig, 20);
		writeAsar(inCache, 'cache');
		expect(find()).toMatchObject({ path: inCache, css: 'cache' });
	});

	it('reports both places it looked when neither has it', () => {
		expect(find()).toMatchObject({ path: null, css: null, lookedAt: [inConfig, inCache] });
	});

	it('does not take a newer installed Obsidian for the pinned one', () => {
		writeAsar(path.join(home, '.config', 'obsidian', 'obsidian-1.16.2.asar'), 'newer');
		expect(find().path).toBeNull();
	});

	it('honours OBSIDIAN_CACHE, then XDG_CACHE_HOME', () => {
		const own = path.join(scratch, 'own-cache');
		const xdg = path.join(scratch, 'xdg');
		writeAsar(path.join(own, 'obsidian-app', FILE), 'own');
		writeAsar(path.join(xdg, 'dse-e2e-obsidian', 'obsidian-app', FILE), 'xdg');
		expect(find({ OBSIDIAN_CACHE: own, XDG_CACHE_HOME: xdg }).css).toBe('own');
		expect(find({ XDG_CACHE_HOME: xdg }).css).toBe('xdg');
	});

	it('treats an empty OBSIDIAN_CACHE or XDG_CACHE_HOME as unset', () => {
		writeAsar(inCache, 'cache');
		expect(find({ OBSIDIAN_CACHE: '', XDG_CACHE_HOME: '' })).toMatchObject({ path: inCache, css: 'cache' });
	});

	it('looks for the lifecycle-pinned version, which is not older than the one the copy came from', () => {
		const result = runModuleScript(`
			import { findPinnedObsidianAsar, compareVersions, PINNED_OBSIDIAN } from ${JSON.stringify(hostPinModule)};
			import { LIFECYCLE_OBSIDIAN } from ${JSON.stringify(lifecyclePinModule)};
			console.log(JSON.stringify({
				looked: findPinnedObsidianAsar(${JSON.stringify({ home: '/nonexistent', env: {} })}).version,
				lifecycle: LIFECYCLE_OBSIDIAN.app,
				cmp: compareVersions(LIFECYCLE_OBSIDIAN.app, PINNED_OBSIDIAN),
			}));
		`) as { looked: string; lifecycle: string; cmp: number | null };
		expect(result.looked).toBe(result.lifecycle);
		expect(result.cmp).not.toBeNull();
		expect(result.cmp).toBeGreaterThanOrEqual(0);
	});
});

describe('#349: diffButtonRules and the newer-Obsidian notice', () => {
	const MODEL = 'button { color: red; }\nbutton:hover { color: blue; }';

	const diff = (appCss: string) =>
		(
			runModuleScript(`
				import { diffButtonRules, extractReachingButtonRules } from ${JSON.stringify(hostPinModule)};
				const model = extractReachingButtonRules(${JSON.stringify(MODEL)});
				console.log(JSON.stringify(diffButtonRules(${JSON.stringify(appCss)}, model)));
			`) as { drift: string[] }
		).drift;

	it('reports nothing for the same rules in another spelling', () => {
		expect(diff('button{color:red}button:hover{color:blue}')).toEqual([]);
	});

	it('names a changed declaration', () => {
		const drift = diff('button{color:green}button:hover{color:blue}');
		expect(drift).toHaveLength(1);
		expect(drift[0]).toContain('"color: green"');
	});

	it('names a rule the copy does not model', () => {
		expect(diff(`${MODEL}\n.view button { margin: 0; }`)).toEqual([
			'Obsidian has a rule the copy does not model: .view button { margin: 0 }',
		]);
	});

	it('names a rule Obsidian no longer has', () => {
		expect(diff('button { color: red; }')).toEqual([
			'the copy models a rule Obsidian no longer has: button:hover { color: blue }',
		]);
	});

	it('names a rule that moved to another selector or at-rule with the same declarations', () => {
		expect(diff('button{color:red}button:focus{color:blue}')).toEqual(['rule #2 is button:focus in Obsidian but button:hover in the copy']);
		expect(diff('button{color:red}@media(hover:hover){button:hover{color:blue}}')).toEqual([
			'rule #2 is @media(hover:hover) { button:hover } in Obsidian but button:hover in the copy',
		]);
	});

	it('names a selector it cannot classify', () => {
		const drift = diff(`${MODEL}\nbutton:HOVER { margin: 0; }`);
		expect(drift).toHaveLength(1);
		expect(drift[0]).toContain('unclassifiable selector');
	});

	it('writes a notice that strict mode cannot mistake for a skip, a PARTIAL, an OK or a failure', () => {
		const notice = runModuleScript(`
			import { newerObsidianNotice } from ${JSON.stringify(hostPinModule)};
			console.log(JSON.stringify(newerObsidianNotice(${JSON.stringify({
				version: '1.16.2',
				path: '/x/obsidian-1.16.2.asar',
				pinnedVersion: '1.15.1',
				drift: ['one difference'],
			})})));
		`) as string;
		expect(notice).toContain('1.16.2');
		expect(notice).toContain('one difference');
		expect(notice).toContain('does not fail the run');
		expect(notice).not.toMatch(/SKIPPED|host-copy pin|HOST COPY DRIFTED|FAIL/);
	});
});
