// visual-harness/emoji-font.mjs — #323: the pinned Noto Color Emoji for the shots harness.
//
// `resolveEmojiFont()` makes sure `dist/emoji-font/NotoColorEmoji.ttf` exists and is the pinned
// file (`emoji-font.pin.mjs`): a verified cache hit is used as is; otherwise the pinned URL is
// fetched, its sha256 verified, and the file stored atomically (temp file + rename). A bad
// cached copy is deleted and fetched once more. It NEVER throws for a download problem: the font
// is then "unavailable" and the caller decides (`shoot.mjs`: a warning by default, a failure under
// DSE_SHOTS_STRICT=1). Bytes that do not match the pin are never stored and never used.
//
// CLI (`npm run emoji-font`): prime the cache while online; exit 1 when unavailable.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EMOJI_FONT_PIN } from './emoji-font.pin.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DIST_DIR = path.join(here, 'dist');
/** Its own directory so the fontconfig `<dir>` loads this one file and nothing else from dist/. */
export const EMOJI_DIR_NAME = 'emoji-font';
export const EMOJI_FIX_COMMAND = 'npm run emoji-font';

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/**
 * @param {{pin?: typeof EMOJI_FONT_PIN, fetchImpl?: typeof fetch, urlOverride?: string, distDir?: string, timeoutMs?: number}} [opts]
 * @returns {Promise<{available: boolean, source?: 'pinned-cache'|'pinned-fetch', dir?: string, file?: string, sha256?: string, reason?: string}>}
 */
export async function resolveEmojiFont({ pin = EMOJI_FONT_PIN, fetchImpl = fetch, urlOverride, distDir = DEFAULT_DIST_DIR, timeoutMs = 120_000 } = {}) {
	const dir = path.join(distDir, EMOJI_DIR_NAME);
	const file = path.join(dir, pin.file);
	const url = urlOverride ?? pin.source;

	if (fs.existsSync(file)) {
		const got = sha256(fs.readFileSync(file));
		if (got === pin.sha256) return { available: true, source: 'pinned-cache', dir, file, sha256: got };
		console.warn(`\nshots emoji font: the cached ${file} does not match the pin (sha256 ${got}, expected ${pin.sha256}) — deleting it and fetching once.`);
		fs.rmSync(file, { force: true });
	}

	let buf;
	try {
		const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
		if (!res.ok) return { available: false, reason: `HTTP ${res.status} from ${url}` };
		buf = Buffer.from(await res.arrayBuffer());
	} catch (err) {
		return { available: false, reason: `download failed (${err?.cause?.code ?? err?.name ?? 'error'}: ${err?.message ?? err}) from ${url}` };
	}
	const got = sha256(buf);
	if (got !== pin.sha256) {
		return { available: false, reason: `HASH MISMATCH for the download from ${url}: got ${got} (${buf.length} bytes), the pin says ${pin.sha256} (${pin.bytes} bytes) — not stored` };
	}
	fs.mkdirSync(dir, { recursive: true });
	// The temp file lives NEXT to the emoji directory, not in it: fontconfig scans that whole directory, and a crash between the
	// write and the rename must not leave a stray file there (hermetic-fonts.mjs refuses a directory with anything else in it).
	const tmp = path.join(distDir, `${EMOJI_DIR_NAME}.${pin.file}.${process.pid}.tmp`);
	fs.writeFileSync(tmp, buf);
	fs.renameSync(tmp, file);
	return { available: true, source: 'pinned-fetch', dir, file, sha256: got };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const r = await resolveEmojiFont({ urlOverride: process.env.DSE_EMOJI_FONT_URL_OVERRIDE || undefined });
	if (!r.available) {
		console.error(`emoji font UNAVAILABLE: ${r.reason}\n  Go online and re-run \`${EMOJI_FIX_COMMAND}\` (pin: visual-harness/emoji-font.pin.mjs).`);
		process.exit(1);
	}
	console.log(`emoji font OK (${r.source}): ${path.relative(process.cwd(), r.file) || r.file} sha256 ${r.sha256}`);
}
