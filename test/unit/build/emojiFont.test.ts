import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

// #323: the pinned Noto Color Emoji fetch (`visual-harness/emoji-font.mjs` + `emoji-font.pin.mjs`)
// and the strict-mode app.css source list. ESM `.mjs` modules, so — like hermeticFonts.test.ts —
// each case spawns a real `node --input-type=module` subprocess and reads back JSON. No network:
// every call passes its own `fetchImpl` and a scratch `distDir`.

const repoRoot = path.resolve(__dirname, '../../..');
const emojiModule = path.join(repoRoot, 'visual-harness/emoji-font.mjs');
const pinModule = path.join(repoRoot, 'visual-harness/emoji-font.pin.mjs');
const cssModule = path.join(repoRoot, 'visual-harness/fetch-obsidian-app-css.mjs');

const BYTES = Buffer.from('not really a font, but pinned by hash all the same');
const HASH = crypto.createHash('sha256').update(BYTES).digest('hex');

function runScript(body: string): any {
	const stdout = execFileSync('node', ['--input-type=module', '-e', body], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	return JSON.parse(stdout.trim().split('\n').pop() as string);
}

/** resolveEmojiFont against a scratch dist dir, a test pin and `fetchSrc` (a JS expression for fetchImpl); also lists what is left in the emoji dir. */
function resolve(dist: string, fetchSrc: string, pinHash = HASH): any {
	return runScript(`
		import fs from 'node:fs';
		import { resolveEmojiFont } from ${JSON.stringify(emojiModule)};
		const pin = { file: 'NotoColorEmoji.ttf', sha256: ${JSON.stringify(pinHash)}, bytes: ${BYTES.length}, source: 'https://example.invalid/NotoColorEmoji.ttf' };
		let calls = 0;
		const fetchImpl = async (url, init) => { calls++; return (${fetchSrc})(url, init); };
		const r = await resolveEmojiFont({ pin, fetchImpl, distDir: ${JSON.stringify(dist)}, timeoutMs: 5000 });
		const dir = ${JSON.stringify(path.join(dist, 'emoji-font'))};
		console.log(JSON.stringify({ ...r, calls, left: fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null }));
	`);
}
const OK_FETCH = `() => ({ ok: true, arrayBuffer: async () => Uint8Array.from(${JSON.stringify([...BYTES])}).buffer })`;

describe('#323 — the pinned emoji font', () => {
	let dist: string;
	beforeEach(() => {
		dist = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-emoji-font-'));
	});
	afterEach(() => {
		fs.rmSync(dist, { recursive: true, force: true });
	});

	it('the committed pin names an immutable upstream tag URL, a sha256 and the licence', () => {
		const pin = runScript(`import { EMOJI_FONT_PIN as p } from ${JSON.stringify(pinModule)}; console.log(JSON.stringify(p));`);
		expect(pin.source).toMatch(/^https:\/\/raw\.githubusercontent\.com\/googlefonts\/noto-emoji\/v\d+\.\d+\/fonts\/NotoColorEmoji\.ttf$/);
		expect(pin.source).toContain(`/${pin.release}/`);
		expect(pin.sha256).toMatch(/^[0-9a-f]{64}$/);
		expect(pin.bytes).toBeGreaterThan(1_000_000);
		expect(pin.licence).toMatch(/OFL|Open Font License/);
	});

	it('absent: downloads, verifies, stores it atomically (no temp file left) and uses it', () => {
		const r = resolve(dist, OK_FETCH);
		expect(r).toMatchObject({ available: true, source: 'pinned-fetch', sha256: HASH, calls: 1 });
		expect(r.left).toEqual(['NotoColorEmoji.ttf']);
		expect(fs.readFileSync(path.join(dist, 'emoji-font', 'NotoColorEmoji.ttf')).equals(BYTES)).toBe(true);
	});

	it('a verified cache hit is used without any network call', () => {
		resolve(dist, OK_FETCH);
		const again = resolve(dist, `() => { throw new Error('offline'); }`);
		expect(again).toMatchObject({ available: true, source: 'pinned-cache', calls: 0 });
	});

	it('a cached file that does not match the pin is deleted and fetched once more', () => {
		fs.mkdirSync(path.join(dist, 'emoji-font'));
		fs.writeFileSync(path.join(dist, 'emoji-font', 'NotoColorEmoji.ttf'), 'truncated');
		const r = resolve(dist, OK_FETCH);
		expect(r).toMatchObject({ available: true, source: 'pinned-fetch', calls: 1 });
		expect(fs.readFileSync(path.join(dist, 'emoji-font', 'NotoColorEmoji.ttf')).equals(BYTES)).toBe(true);
	});

	it('a download whose bytes do not match the pin is unavailable, says so, and is never stored', () => {
		const r = resolve(dist, OK_FETCH, 'f'.repeat(64));
		expect(r.available).toBe(false);
		expect(r.reason).toMatch(/HASH MISMATCH/);
		expect(r.reason).toContain(HASH);
		expect(r.left).toBeNull();
	});

	it('an unreachable URL or an HTTP error is unavailable with the reason, not a throw', () => {
		const net = resolve(dist, `() => { throw new TypeError('fetch failed'); }`);
		expect(net.available).toBe(false);
		expect(net.reason).toMatch(/download failed .*fetch failed/);
		const http = resolve(dist, `() => ({ ok: false, status: 404 })`);
		expect(http).toMatchObject({ available: false, reason: expect.stringMatching(/HTTP 404/) });
		expect(http.left).toBeNull();
	});
});

describe('#323 — strict shots accepts exactly the app.css sources whose bytes are the pinned ones', () => {
	it('pinned-fetch, pinned-cache and installed-pinned pass; installed-fallback does not', () => {
		const list = runScript(`import { STRICT_ACCEPTED_SOURCES as s } from ${JSON.stringify(cssModule)}; console.log(JSON.stringify(s));`);
		expect(list).toEqual(['pinned-fetch', 'pinned-cache', 'installed-pinned']);
		expect(list).not.toContain('installed-fallback');
	});
});
