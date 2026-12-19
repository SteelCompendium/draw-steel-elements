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
