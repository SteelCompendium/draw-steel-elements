// visual-harness/hermetic-fonts.mjs — the shots harness's own fontconfig (#323).
//
// WHY. Chromium on Linux resolves every non-web font through ITS bundled fontconfig, and that
// reads the HOST's config: which system fonts exist (`system-ui` -> the default sans, `'Arial'`
// on paper -> Arimo or Liberation Sans, mono digits) and the rendering parameters (subpixel
// `rgba` moves every screen-media text glyph). So the same tree rendered different bytes on
// the maintainer's machine and on GitHub's runner, and the frozen `*--steel-print.png` /
// `*--steel-realprint.png` hashes could only be checked where they were made.
//
// WHAT. `fonts/` holds the font files (sha256-pinned in `fonts/SHA256SUMS`) and a config
// template. `prepareHermeticFonts()` verifies the files, writes the effective config into
// `dist/` (gitignored; the template has no machine path, the real one needs an absolute
// <dir>) and returns the env that shoot.mjs hands to `chromium.launch({ env })`. That env
// OVERRIDES whatever FONTCONFIG_* the calling shell exported. It also pins the browser's
// LOCALE (see HERMETIC_LOCALE_ENV): Blink follows `LANG`, and under a Turkish locale the 18
// `text-transform: uppercase` rules draw `İ`, which moves PNG bytes the same way a font does.
//
// A missing, altered or UNLISTED font file is an ERROR, never a fallback (fontconfig scans fonts/ and the emoji directory by content, so a stray file would be loaded): a silently substituted font
// is exactly the failure this removes. The one exception is the emoji font: it is not vendored
// (11 MB) but fetched, sha256-pinned, into dist/ by `emoji-font.mjs`; when it is not available
// the template's emoji block is dropped (emoji draw as missing-glyph boxes) and shoot.mjs warns
// -- or, under DSE_SHOTS_STRICT=1, fails.
//
// Pure helpers (parseSha256Sums, renderFontsConf, compareManifest) are jest-tested; the rest
// is thin fs glue.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FONTS_DIR = path.join(here, 'fonts');
export const DIST_DIR = path.join(here, 'dist');

/** `<sha256>  <name>` lines (sha256sum format) -> Map(name -> lowercase hash). Throws on a malformed or duplicated line. */
export function parseSha256Sums(text) {
	const out = new Map();
	for (const raw of text.split('\n')) {
		const line = raw.trim();
		if (!line) continue;
		const m = /^([0-9a-fA-F]{64})[ \t]+\*?(\S.*)$/.exec(line);
		if (!m) throw new Error(`malformed SHA256SUMS line: ${JSON.stringify(raw)}`);
		if (out.has(m[2])) throw new Error(`duplicate SHA256SUMS entry: ${m[2]}`);
		out.set(m[2], m[1].toLowerCase());
	}
	return out;
}

/**
 * Compare the manifest with the hashes of the files found. Returns a list of human-readable
 * problems (empty = fine): a listed file that is missing, one whose bytes differ, and a font
 * file in the directory that the manifest does not list (an unpinned font would be loaded).
 * @param {Map<string,string>} manifest name -> expected sha256
 * @param {Map<string,string>} actual   name -> sha256 of every font file present
 */
export function compareManifest(manifest, actual) {
	const problems = [];
	for (const [name, want] of manifest) {
		const got = actual.get(name);
		if (got === undefined) problems.push(`missing: ${name}`);
		else if (got !== want) problems.push(`sha256 differs: ${name} (expected ${want.slice(0, 12)}…, found ${got.slice(0, 12)}…)`);
	}
	for (const name of actual.keys()) if (!manifest.has(name)) problems.push(`not in SHA256SUMS: ${name}`);
	return problems;
}

const xmlEscape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const EMOJI_BLOCK = /[ \t]*<!-- @EMOJI:BEGIN@ -->[\s\S]*?<!-- @EMOJI:END@ -->\n?/;

/**
 * Fill the template's placeholders (paths are XML-escaped). The block between the
 * `@EMOJI:BEGIN@` / `@EMOJI:END@` markers is kept (with `@EMOJI_DIR@` filled) only when
 * `emojiDir` is given, else it is removed.
 */
export function renderFontsConf(template, fontDir, cacheDir, emojiDir) {
	const body = emojiDir ? template : template.replace(EMOJI_BLOCK, '');
	return body.replaceAll('@FONT_DIR@', xmlEscape(fontDir)).replaceAll('@CACHE_DIR@', xmlEscape(cacheDir)).replaceAll('@EMOJI_DIR@', emojiDir ? xmlEscape(emojiDir) : '');
}

/**
 * The browser's locale, fixed (r5a M1). Chromium's default locale follows `LANG` / `LC_ALL` /
 * `LANGUAGE` of the process that launches it, and `text-transform: uppercase` is locale-aware:
 * under `tr_TR` / `az_AZ` an `i` upper-cases to `İ` (`PREREQUISITE` -> `PREREQUİSİTE`), so a
 * Turkish contributor's frozen PNGs would move although nothing they changed touched them.
 * C.UTF-8 needs no installed locale (an unknown one falls back to C); HERMETIC_BROWSER_ARGS
 * sets Blink's own UI/content locale to en-US on top of it.
 */
export const HERMETIC_LOCALE_ENV = { LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', LANGUAGE: '' };
export const HERMETIC_BROWSER_ARGS = ['--lang=en-US'];

/**
 * The files in `fonts/` that are NOT fonts. Everything else there is a font as far as fontconfig is concerned
 * (it scans by CONTENT, not by extension, and descends into subdirectories), so everything else must be listed
 * in SHA256SUMS or the run fails (r5a L1: a stray `zz-extra.bin` used to be loaded unchecked).
 */
export const isNonFontFile = (name) => name === 'README.md' || name === 'SHA256SUMS' || name === 'fonts.conf.in' || /^LICENSE-[\w.-]+\.txt$/.test(name);

function hashFile(file) {
	return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/**
 * Verify the vendored fonts, write dist/fonts.conf, return what to launch Chromium with.
 * @param {{platform?: string, fontsDir?: string, distDir?: string, emoji?: {available: boolean, dir?: string, source?: string}}} [opts]
 *   `emoji` is `resolveEmojiFont()`'s answer; absent or unavailable = no emoji font in the config.
 * @returns {{portable: boolean, env: Record<string,string>|null, fileCount: number, emoji?: boolean, line: string}}
 *   throws Error when a vendored file is missing / altered / unlisted, or the template is gone.
 */
export function prepareHermeticFonts(opts = {}) {
	const platform = opts.platform ?? process.platform;
	const emojiDir = opts.emoji?.available ? opts.emoji.dir : undefined;
	const fontsDir = opts.fontsDir ?? FONTS_DIR;
	const distDir = opts.distDir ?? DIST_DIR;
	if (platform !== 'linux') {
		return {
			portable: false,
			env: null,
			fileCount: 0,
			line: `shots fonts: NOT PORTABLE on ${platform} (Chromium has no fontconfig here; text is drawn by the OS font stack, so the PNG bytes cannot match the Linux baseline). Carrying on.`,
		};
	}
	const manifestPath = path.join(fontsDir, 'SHA256SUMS');
	const templatePath = path.join(fontsDir, 'fonts.conf.in');
	if (!fs.existsSync(manifestPath)) throw new Error(`shots fonts: ${manifestPath} is missing`);
	if (!fs.existsSync(templatePath)) throw new Error(`shots fonts: ${templatePath} is missing`);
	const manifest = parseSha256Sums(fs.readFileSync(manifestPath, 'utf8'));
	const actual = new Map();
	const dirs = [];
	for (const name of fs.readdirSync(fontsDir)) {
		if (isNonFontFile(name)) continue;
		const full = path.join(fontsDir, name);
		if (fs.statSync(full).isDirectory()) dirs.push(name);
		else actual.set(name, hashFile(full));
	}
	const problems = [...compareManifest(manifest, actual), ...dirs.map((d) => `directory ${d}/ (fontconfig would scan it; fonts must sit directly in fonts/)`)];
	// The emoji directory is scanned whole too: it must hold exactly the one verified file (emoji-font.mjs writes
	// its temp file OUTSIDE it, so only a foreign file or a pre-r7 leftover can be in there).
	if (emojiDir) {
		const want = opts.emoji.file ? path.basename(opts.emoji.file) : null;
		const have = fs.existsSync(emojiDir) ? fs.readdirSync(emojiDir) : [];
		for (const name of have) if (name !== want) problems.push(`unlisted file in the emoji directory ${emojiDir}: ${name} (delete it, or delete the directory and re-run \`npm run emoji-font\`)`);
		if (want && !have.includes(want)) problems.push(`missing from the emoji directory ${emojiDir}: ${want} (re-run \`npm run emoji-font\`)`);
	}
	if (problems.length) {
		throw new Error(
			`shots fonts: the font files the harness would load are not exactly the verified set (${fontsDir} vs fonts/SHA256SUMS${emojiDir ? `, and ${emojiDir} vs the emoji pin` : ''}):\n  ${problems.join('\n  ')}\n` +
				'  A missing, substituted or unlisted font would silently change every frozen PNG; restore the files (git checkout -- visual-harness/fonts; remove any file that is not in git).',
		);
	}
	const cacheDir = path.join(distDir, 'fontconfig-cache');
	fs.mkdirSync(cacheDir, { recursive: true });
	const confPath = path.join(distDir, 'fonts.conf');
	fs.writeFileSync(confPath, renderFontsConf(fs.readFileSync(templatePath, 'utf8'), fontsDir, cacheDir, emojiDir));
	return {
		portable: true,
		// This object is the browser's WHOLE env: every FONTCONFIG_* the caller exported is dropped first, and the locale is fixed.
		env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('FONTCONFIG_'))), ...HERMETIC_LOCALE_ENV, FONTCONFIG_FILE: confPath, FONTCONFIG_PATH: distDir },
		fileCount: manifest.size,
		emoji: Boolean(emojiDir),
		line:
			`shots fonts: harness fontconfig (${manifest.size} vendored files sha256-verified + ` +
			`${emojiDir ? `emoji ${opts.emoji.source ?? 'pinned'}` : 'emoji UNAVAILABLE: emoji draw as boxes'}, rgba none) — ${path.relative(process.cwd(), confPath) || confPath}`,
	};
}

// ── Start-up self-check ────────────────────────────────────────────────────────────────────
// Chromium's bundled fontconfig does NOT fail loudly when it cannot load FONTCONFIG_FILE (an
// XML error in the config, an unreadable path): it prints one line to the browser's stderr and
// silently falls back to the HOST config, which is exactly what this module exists to avoid. So
// after launch the harness asks the browser what it actually draws with.

/** What the harness config must make Chromium resolve each CSS family to. */
export const EXPECTED_PLATFORM_FONTS = {
	// Chromium's own default for the generic sans-serif is "Arial" (-> Liberation Sans here, Arimo on a host that has it);
	// `system-ui` is the fontconfig default sans, which is what the pages' --font-default reaches.
	'sans-serif': 'Liberation Sans',
	'system-ui': 'DejaVu Sans',
	monospace: 'DejaVu Sans Mono',
	serif: 'Liberation Serif', // Chromium's own default for the generic serif is "Times New Roman"
	Arial: 'Liberation Sans',
	'Times New Roman': 'Liberation Serif',
	// The sentinel (r5a M2): defined ONLY by fonts/fonts.conf.in (a strong match onto a vendored face no host maps this name to),
	// so a browser that fell back to the host's fontconfig answers anything else. The six rows above cannot prove that on a
	// host (the GitHub runner) whose own config gives the same answers.
	'dse-hermetic-sentinel': 'DejaVu Serif',
};

/** The family the pinned emoji file registers under, and the samples the self-check draws (U+2B50 is not in the vendored text fonts; U+2747 + VS16 is, in DejaVu, as a text glyph). */
export const EMOJI_FAMILY = 'Noto Color Emoji';
export const EMOJI_SAMPLES = { '\u2B50 (U+2B50)': '\u2B50', '\u2747\uFE0F (U+2747 U+FE0F)': '\u2747\uFE0F' };

/**
 * Pure verdict over what the browser reported.
 * @param {Record<string,string|null>} platformFamilies CSS family -> platform font family Chromium used
 * @param {number} colouredPixels pixels of black-on-white text whose R, G, B differ (subpixel antialiasing)
 * @param {Record<string,string|null>} [emojiFamilies] emoji sample -> platform font family; pass it only when the emoji font is configured
 * @returns {string[]} problems (empty = the harness config is in force)
 */
export function fontSelfCheckProblems(platformFamilies, colouredPixels, emojiFamilies) {
	const problems = [];
	for (const [css, want] of Object.entries(EXPECTED_PLATFORM_FONTS)) {
		const got = platformFamilies[css];
		if (got !== want) problems.push(`font-family ${css} drew with ${got === undefined ? 'nothing' : JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
	}
	// Only when the emoji font is in the config: each emoji sample must resolve to it.
	for (const [sample, got] of Object.entries(emojiFamilies ?? {})) {
		if (got !== EMOJI_FAMILY) problems.push(`emoji ${sample} drew with ${got === null ? 'nothing' : JSON.stringify(got)}, expected ${JSON.stringify(EMOJI_FAMILY)}`);
	}
	if (colouredPixels !== 0) problems.push(`text is subpixel-antialiased (${colouredPixels} coloured pixels); the harness config says rgba none`);
	return problems;
}

/**
 * Ask the launched browser what it really draws with (its own context; leaves the caller's alone).
 * @param {import('playwright').Browser} browser
 * @param {{emoji?: boolean}} [opts] `emoji`: the emoji font is configured, so also check that emoji resolve to it
 * @returns {Promise<{problems: string[], platformFamilies: Record<string,string|null>, emojiFamilies?: Record<string,string|null>, colouredPixels: number}>}
 */
export async function selfCheckBrowserFonts(browser, opts = {}) {
	const context = await browser.newContext({ viewport: { width: 400, height: 300 }, deviceScaleFactor: 2 });
	try {
		const page = await context.newPage();
		const families = Object.keys(EXPECTED_PLATFORM_FONTS);
		await page.setContent(
			`<body style="margin:0;background:#fff;color:#000;font-size:20px">${families
				.map((f, i) => `<p id="f${i}" style="margin:4px;font-family:${f.includes(' ') ? `'${f}'` : f}">Hamburgefonstiv 0123</p>`)
				.join('')}</body>`,
		);
		const cdp = await context.newCDPSession(page);
		await cdp.send('DOM.enable');
		await cdp.send('CSS.enable');
		const { root } = await cdp.send('DOM.getDocument');
		const platformFamilies = {};
		for (let i = 0; i < families.length; i++) {
			const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: `#f${i}` });
			const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
			platformFamilies[families[i]] = fonts.length ? fonts.sort((a, b) => b.glyphCount - a.glyphCount)[0].familyName : null;
		}
		const png = (await page.screenshot({ type: 'png' })).toString('base64');
		const colouredPixels = await page.evaluate(async (b64) => {
			const img = new Image();
			img.src = `data:image/png;base64,${b64}`;
			await img.decode();
			const c = document.createElement('canvas');
			c.width = img.width;
			c.height = img.height;
			const g = c.getContext('2d');
			g.drawImage(img, 0, 0);
			const d = g.getImageData(0, 0, c.width, c.height).data;
			let n = 0;
			for (let i = 0; i < d.length; i += 4) if (d[i] !== d[i + 1] || d[i + 1] !== d[i + 2]) n++;
			return n;
		}, png);
		let emojiFamilies;
		if (opts.emoji) {
			// After the coloured-pixel screenshot: colour emoji would count as subpixel text.
			emojiFamilies = {};
			const samples = Object.entries(EMOJI_SAMPLES);
			await page.setContent(
				`<body>${samples.map(([, ch], i) => `<p id="e${i}" style="font-family:sans-serif;font-size:20px">${ch}</p>`).join('')}</body>`,
			);
			const doc = await cdp.send('DOM.getDocument');
			for (let i = 0; i < samples.length; i++) {
				const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: `#e${i}` });
				const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
				emojiFamilies[samples[i][0]] = fonts.length ? fonts.sort((a, b) => b.glyphCount - a.glyphCount)[0].familyName : null;
			}
		}
		return { problems: fontSelfCheckProblems(platformFamilies, colouredPixels, emojiFamilies), platformFamilies, emojiFamilies, colouredPixels };
	} finally {
		await context.close();
	}
}
