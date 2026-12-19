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
// OVERRIDES whatever FONTCONFIG_* the calling shell exported.
//
// A missing or altered font file is an ERROR, never a fallback: a silently substituted font
// is exactly the failure this removes.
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

/** Fill the template's two placeholders (paths are XML-escaped). */
export function renderFontsConf(template, fontDir, cacheDir) {
	return template.replaceAll('@FONT_DIR@', xmlEscape(fontDir)).replaceAll('@CACHE_DIR@', xmlEscape(cacheDir));
}

const FONT_EXT = /\.(ttf|otf|ttc|woff2?|pfb)$/i;

function hashFile(file) {
	return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/**
 * Verify the vendored fonts, write dist/fonts.conf, return what to launch Chromium with.
 * @param {{platform?: string, fontsDir?: string, distDir?: string}} [opts]
 * @returns {{portable: boolean, env: Record<string,string>|null, fileCount: number, line: string}}
 *   throws Error when a vendored file is missing / altered / unlisted, or the template is gone.
 */
export function prepareHermeticFonts(opts = {}) {
	const platform = opts.platform ?? process.platform;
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
	for (const name of fs.readdirSync(fontsDir)) {
		if (FONT_EXT.test(name)) actual.set(name, hashFile(path.join(fontsDir, name)));
	}
	const problems = compareManifest(manifest, actual);
	if (problems.length) {
		throw new Error(
			`shots fonts: the vendored font set in ${fontsDir} does not match fonts/SHA256SUMS:\n  ${problems.join('\n  ')}\n` +
				'  A missing or substituted font would silently change every frozen PNG; restore the files (git checkout -- visual-harness/fonts).',
		);
	}
	const cacheDir = path.join(distDir, 'fontconfig-cache');
	fs.mkdirSync(cacheDir, { recursive: true });
	const confPath = path.join(distDir, 'fonts.conf');
	fs.writeFileSync(confPath, renderFontsConf(fs.readFileSync(templatePath, 'utf8'), fontsDir, cacheDir));
	return {
		portable: true,
		// This object is the browser's WHOLE env: every FONTCONFIG_* the caller exported is dropped first.
		env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('FONTCONFIG_'))), FONTCONFIG_FILE: confPath, FONTCONFIG_PATH: distDir },
		fileCount: manifest.size,
		line: `shots fonts: harness fontconfig (${manifest.size} files, sha256-verified, rgba none) — ${path.relative(process.cwd(), confPath) || confPath}`,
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
};

/**
 * Pure verdict over what the browser reported.
 * @param {Record<string,string|null>} platformFamilies CSS family -> platform font family Chromium used
 * @param {number} colouredPixels pixels of black-on-white text whose R, G, B differ (subpixel antialiasing)
 * @returns {string[]} problems (empty = the harness config is in force)
 */
export function fontSelfCheckProblems(platformFamilies, colouredPixels) {
	const problems = [];
	for (const [css, want] of Object.entries(EXPECTED_PLATFORM_FONTS)) {
		const got = platformFamilies[css];
		if (got !== want) problems.push(`font-family ${css} drew with ${got === undefined ? 'nothing' : JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
	}
	if (colouredPixels !== 0) problems.push(`text is subpixel-antialiased (${colouredPixels} coloured pixels); the harness config says rgba none`);
	return problems;
}

/**
 * Ask the launched browser what it really draws with (its own context; leaves the caller's alone).
 * @param {import('playwright').Browser} browser
 * @returns {Promise<{problems: string[], platformFamilies: Record<string,string|null>, colouredPixels: number}>}
 */
export async function selfCheckBrowserFonts(browser) {
	const context = await browser.newContext({ viewport: { width: 400, height: 300 }, deviceScaleFactor: 2 });
	try {
		const page = await context.newPage();
		const families = Object.keys(EXPECTED_PLATFORM_FONTS);
		await page.setContent(
			`<body style="margin:0;background:#fff;color:#000;font-size:20px">${families
				.map((f, i) => `<p id="f${i}" style="margin:4px;font-family:${f.includes(' ') ? JSON.stringify(f) : f}">Hamburgefonstiv 0123</p>`)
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
		return { problems: fontSelfCheckProblems(platformFamilies, colouredPixels), platformFamilies, colouredPixels };
	} finally {
		await context.close();
	}
}
