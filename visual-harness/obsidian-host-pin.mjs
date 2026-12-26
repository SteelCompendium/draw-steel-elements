// visual-harness/obsidian-host-pin.mjs — SC-205.
//
// `shoot.mjs` carries OBSIDIAN_HOST_BUTTON_CSS: a hand-maintained MODEL of the rules
// Obsidian's own app.css aims at an ordinary desktop plugin button. Every conclusion the
// host-leak gate draws is only as true as that model, and the model has been wrong twice:
//   * SC-189 rounds 3-4 transcribed two of the six rules and missed `height`.
//   * SC-203 re-read it out of a live Obsidian by walking `document.styleSheets` and
//     concluded `button:hover` "no longer exists" — it does; it lives inside
//     `@media (hover: hover)`, which that walk did not descend into. SC-205 measured
//     app.css 1.13.7 still shipping it.
// A THIRD copy of the same model lives in styles-source.css's re-grounding preamble and had
// rotted the same way; `assertHostCopyPinnedToObsidian` now pins that listing too.
//
// A model nothing checks rots silently, and a rotted model makes the gate report a
// leak-free plugin. So `shoot.mjs` compares its copy with the app.css of the PINNED Obsidian
// (`LIFECYCLE_OBSIDIAN.app`, the one CI has): the button-REACHING rules (text) and the token
// VALUES those rules read (resolved in a browser by the caller). A difference fails the run;
// no readable pinned asar is a printed PARTIAL, never a silent pass. A newer installed
// Obsidian is compared too, but only reported.
//
// It reads the asar directly rather than shelling out to `npx asar` so the gate has no
// network/toolchain dependency: the asar format is an 8-byte pickle header, a JSON index,
// then the file bytes uncompressed.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { LIFECYCLE_OBSIDIAN } from './obsidian-lifecycle.pin.mjs';

/**
 * The Obsidian version OBSIDIAN_HOST_BUTTON_CSS was extracted from. Bump it in the same commit
 * that re-extracts the copy. The pinned Obsidian the copy is compared with
 * (`LIFECYCLE_OBSIDIAN.app`) must not be older than this (jest checks it).
 *
 * SC-202 pin-bump round (2026-09-02): 1.13.7 -> 1.14.0. The machine this pin is maintained
 * on self-updated mid-session; 1.14.0's base `button` rule gained exactly one new
 * declaration (`transition: var(--button-transition)`, last in source order) versus 1.13.7
 * — everything else in the six button-reaching rules is byte-identical. This bump is
 * UNRELATED to SC-202's own round-1 starting pin for the real app.css (still 1.13.7, sha256
 * f612f1e8f36486fa57f3b8bd45f0c848409d5b168002e757a13c6d286a7b4c41 — that pin is this
 * ticket's own later fetch/pin round's decision to revisit, not this commit's).
 *
 * SC-497 pin-bump round (2026-10-23): 1.14.0 -> 1.15.0. The machine self-updated (the
 * 1.14.4 asar is still in the config dir beside it) and `npm run shots` exited 1 with
 * HOST COPY DRIFTED on rules #3, #5 and #6. 1.15.0 ships its app.css minified, and that was
 * the whole difference: the six button-reaching rules and the 14 pinned tokens are
 * semantically identical to 1.14.x. Only the spelling differs, and the comparison is text
 * (whitespace/quote-normalized, not parsed further), so the copy was re-extracted verbatim:
 * `@media(hover:hover)` / `@media(forced-colors:active)` (no spaces), unquoted attribute
 * values (`[aria-disabled=true]`), `opacity:.7`. The comparator was NOT loosened — that is
 * parser work (SC-276), not a pin bump. Zero rendered bytes moved. This pin is still
 * UNRELATED to `OBSIDIAN_APP_CSS_PIN` (`obsidian-app-css.pin.mjs`, still 1.13.7).
 */
export const PINNED_OBSIDIAN = '1.15.0';

const parseVersion = (v) => {
	const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v).trim());
	return m ? [+m[1], +m[2], +m[3]] : null;
};

/** -1 / 0 / +1, or null if either side is not an x.y.z version. */
export function compareVersions(a, b) {
	const pa = parseVersion(a);
	const pb = parseVersion(b);
	if (!pa || !pb) return null;
	for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
	return 0;
}

/**
 * The NEWEST installed Obsidian, i.e. the app.css that is actually running: Obsidian self-updates
 * by dropping `obsidian-<x.y.z>.asar` into its config dir and prefers the newest one over the
 * (often years older) installer asar in /opt, which carries no version in its name.
 *
 * @returns {{ path: string, version: string } | null}
 */
export function findObsidianAsar() {
	const configDir = path.join(os.homedir(), '.config', 'obsidian');
	let entries = [];
	try {
		entries = fs.readdirSync(configDir);
	} catch {
		entries = [];
	}
	const versioned = entries
		.map((f) => /^obsidian-(\d+)\.(\d+)\.(\d+)\.asar$/.exec(f))
		.filter(Boolean)
		.sort((a, b) => +a[1] - +b[1] || +a[2] - +b[2] || +a[3] - +b[3]);
	if (versioned.length) {
		const newest = versioned[versioned.length - 1];
		return { path: path.join(configDir, newest[0]), version: `${newest[1]}.${newest[2]}.${newest[3]}` };
	}
	const installed = '/opt/Obsidian/resources/obsidian.asar';
	if (fs.existsSync(installed)) return { path: installed, version: '(unversioned installer asar)' };
	return null;
}

/** The download cache `npm run e2e` and `npm run obsidian-lifecycle` use for Obsidian.
 *  An empty variable counts as unset, as in `${XDG_CACHE_HOME:-~/.cache}`. */
export function obsidianCacheDir(env = process.env, home = os.homedir()) {
	return path.resolve(env.OBSIDIAN_CACHE || path.join(env.XDG_CACHE_HOME || path.join(home, '.cache'), 'dse-e2e-obsidian'));
}

/**
 * The app asar of the pinned Obsidian: the config dir first, then the download cache. A copy
 * whose app.css cannot be read falls through to the next place. Nothing is downloaded.
 *
 * @returns {{ version: string, path: string | null, css: string | null, lookedAt: string[], cacheDir: string }}
 *   `path` and `css` are null when neither place holds a readable one
 */
export function findPinnedObsidianAsar({ home = os.homedir(), env = process.env, version = LIFECYCLE_OBSIDIAN.app } = {}) {
	const file = `obsidian-${version}.asar`;
	const cacheDir = obsidianCacheDir(env, home);
	const lookedAt = [path.join(home, '.config', 'obsidian', file), path.join(cacheDir, 'obsidian-app', file)];
	for (const candidate of lookedAt) {
		const css = readAsarFile(candidate, 'app.css');
		if (css) return { version, path: candidate, css, lookedAt, cacheDir };
	}
	return { version, path: null, css: null, lookedAt, cacheDir };
}

/**
 * Pull one file out of an asar archive by its archive-relative name.
 * Layout: `uint32 4 | uint32 headerPickleSize | uint32 headerPayloadSize | uint32 jsonLen |
 * json | pad | data`, and every file's `offset` is relative to `8 + headerPickleSize`.
 * @returns {string | null} the file's utf8 contents, or null if the archive has no such entry
 */
export function readAsarFile(asarPath, name) {
	// SC-205 R3 / LOW-4: everything here is guarded, because Obsidian self-updates by dropping
	// a new asar into the very directory this module scans — so a run that starts mid-download
	// meets a truncated file. Unguarded, the JSON.parse threw, `npm run shots` reported
	// `FAIL sweep (exception)`, and that ALSO skipped the button sweep and the print-twin
	// parity check. A bad asar must degrade to the loud SKIP path, never kill the battery.
	let fd;
	try {
		fd = fs.openSync(asarPath, 'r');
		const head = Buffer.alloc(16);
		if (fs.readSync(fd, head, 0, 16, 0) < 16) return null;
		const headerPickleSize = head.readUInt32LE(4);
		const jsonLen = head.readUInt32LE(12);
		if (!jsonLen || jsonLen > fs.fstatSync(fd).size) return null;
		const json = Buffer.alloc(jsonLen);
		if (fs.readSync(fd, json, 0, jsonLen, 16) < jsonLen) return null;
		const index = JSON.parse(json.toString('utf8'));
		const entry = index?.files?.[name];
		if (!entry || typeof entry.size !== 'number') return null;
		const out = Buffer.alloc(entry.size);
		if (fs.readSync(fd, out, 0, entry.size, 8 + headerPickleSize + Number(entry.offset)) < entry.size) return null;
		return out.toString('utf8');
	} catch {
		return null;
	} finally {
		if (fd !== undefined) fs.closeSync(fd);
	}
}

/**
 * Every style rule in a sheet, with its at-rule context. Comments are stripped first (the
 * one shortcut here: a comment-close sequence inside a string literal would end a comment
 * early — app.css has none, and a wrong parse surfaces as a loud drift report, never as a
 * silent pass).
 * @returns {{ ctx: string, sel: string, body: string }[]}
 */
export function iterRules(css) {
	const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
	const out = [];
	const walk = (from, to, ctx) => {
		let i = from;
		let prelude = '';
		while (i < to) {
			const ch = src[i];
			if (ch === '{') {
				i += 1;
				const bodyStart = i;
				let depth = 1;
				while (i < to && depth > 0) {
					if (src[i] === '{') depth += 1;
					else if (src[i] === '}') depth -= 1;
					i += 1;
				}
				const bodyEnd = depth === 0 ? i - 1 : i;
				const sel = prelude.trim();
				prelude = '';
				if (sel.startsWith('@')) walk(bodyStart, bodyEnd, ctx ? `${ctx} ${sel}` : sel);
				else out.push({ ctx, sel, body: src.slice(bodyStart, bodyEnd) });
			} else if (ch === '}') {
				prelude = '';
				i += 1;
			} else if (ch === ';' && prelude.trim().startsWith('@')) {
				prelude = '';
				i += 1;
			} else {
				prelude += ch;
				i += 1;
			}
		}
	};
	walk(0, src.length, '');
	return out;
}

/**
 * Split one selector into its ANCESTOR SCOPE and its SUBJECT compound — the compound the
 * rule actually styles. `.is-phone .modal .setting-item-control button:not(.clickable-icon)`
 * → scope `.is-phone .modal .setting-item-control`, subject `button:not(.clickable-icon)`.
 * Combinators inside `(...)` or `[...]` are not combinators, hence the depth counter.
 */
export function splitSubject(sel) {
	const s = sel.trim();
	let depth = 0;
	let cut = 0;
	for (let i = 0; i < s.length; i += 1) {
		const c = s[i];
		if (c === '(' || c === '[') depth += 1;
		else if (c === ')' || c === ']') depth -= 1;
		else if (depth === 0 && (c === ' ' || c === '>' || c === '+' || c === '~')) cut = i + 1;
	}
	return { scope: s.slice(0, cut).trim().replace(/\s+/g, ' '), subject: s.slice(cut).trim() };
}

/**
 * Split a selector LIST on its top-level commas only (SC-205 R5 / R4-M2).
 *
 * `String.split(',')` shreds any functional pseudo-class carrying a comma list, and Obsidian
 * ships those: `:is(.markdown-rendered, .markdown-preview-view) button` and
 * `.setting-item:not(:is(.mod-toggle, .mod-navigable, …)) .setting-item-control button` both
 * became fragments that classified as neither reaching nor excluded, so the rules vanished
 * from BOTH halves of the partition — uncompared, uncounted, unmentioned. The first of those
 * is the exact hypothetical this module's docstring names as its reason to exist, written the
 * idiomatic way. `splitSubject` already carried the depth counter that does this correctly;
 * it just was not applied to commas.
 */
export function splitSelectorList(sel) {
	const out = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < sel.length; i += 1) {
		const c = sel[i];
		if (c === '(' || c === '[') depth += 1;
		else if (c === ')' || c === ']') depth -= 1;
		else if (c === ',' && depth === 0) {
			out.push(sel.slice(start, i));
			start = i + 1;
		}
	}
	out.push(sel.slice(start));
	return out.map((s) => s.trim()).filter(Boolean);
}

/** Strip every balanced `(...)` group, innermost first, until none is left. */
function stripBalancedParens(s) {
	let prev;
	let cur = s;
	do {
		prev = cur;
		cur = cur.replace(/\([^()]*\)/g, '');
	} while (cur !== prev);
	return cur;
}

/**
 * Is this compound a plain plugin `<button>` — an element whose only qualification is being
 * a button, possibly in some STATE? `button.mod-cta`,
 * `button:not(.clickable-icon).mobile-tap` and `button.mod-loading::after` are not (they
 * demand a class the plugin never sets, or paint a pseudo-element); `button`,
 * `button:not(.clickable-icon)`, `button:hover`, `button:focus-visible` and
 * `button[disabled]` are. A `:not(.x)` is stripped rather than rejected precisely because a
 * plugin button satisfies it.
 *
 * SC-205 R5 / R4-M2: the parenthesis stripping is BALANCED and iterative. The old single-pass
 * `\([^()]*\)` could not span a nested group, so `button:not(:is(.mod-cta))` — a rule reaching
 * every plugin button — classified as not-a-button and dropped out of the comparison entirely.
 */
export function classifySubject(subject) {
	const s = subject.trim();
	if (!/^button\b/.test(s)) return 'not-button'; // the button is an ancestor here, or absent
	if (s.includes('::')) return 'qualified'; // a pseudo-element box, not the button itself
	const bare = stripBalancedParens(s)
		.replace(/\[[^\]]*\]/g, '')
		.replace(/:[a-z-]+/g, '');
	if (bare === 'button') return 'plain';
	if (/^button[.#]/.test(bare)) return 'qualified'; // demands a class/id the plugin never sets
	return 'unparsed'; // a shape this parser does not understand — must never be silent
}

export function subjectIsPlainButton(subject) {
	return classifySubject(subject) === 'plain';
}

/**
 * THE PIN'S BOUNDARY, stated once and enforced (SC-205 R3 / MEDIUM-3).
 *
 * Round 1 selected rules with `/^button\b/` — the selector had to BEGIN with `button` — and
 * described the result as "the whole reaching set". It was not: 1.13.7's app.css has 26
 * rules whose SUBJECT is a plain button, and that filter saw only the 6 with no ancestor
 * scope. The filter was structurally the same shape as the bug the pin exists to prevent —
 * a future `.markdown-rendered button { … }` or `.view-content button { … }` reaches every
 * plugin button in every note, and a prefix filter would never have mentioned it.
 *
 * So the pin now selects on the SUBJECT compound and subtracts THIS list. Every entry is an
 * ancestor scope that cannot contain an in-note plugin element on desktop. A rule whose
 * subject is a plain button and whose scope matches nothing here is NOT quietly dropped: it
 * must be modelled in OBSIDIAN_HOST_BUTTON_CSS or the pin fails loudly. That is the whole
 * value — a new ancestor scope is loud instead of invisible.
 *
 * SCOPE BOUND (ticket-owner ruling 6, SC-205 R3): this gate measures the IN-NOTE gallery.
 * Modelling the modal / prompt / settings-tab surfaces is SC-202's general problem and is
 * deliberately NOT attempted here — which is why `.setting-item-control` scopes appear
 * below as exclusions rather than as coverage.
 */
export const EXCLUDED_ANCESTOR_SCOPES = [
	{
		pattern: /^(\.dialog\b|\.messageBar\b|#editorUndoBar\b)/,
		why: "Obsidian's bundled pdf.js viewer chrome — never inside a rendered note",
	},
	{
		pattern: /(^|\s)(\.is-phone|\.is-tablet|body\.emulate-mobile|\.mobile-[\w-]+)(\s|$)/,
		why: 'mobile/tablet scopes; the plugin gallery and the modelled tokens are desktop-only (see the token block in shoot.mjs)',
	},
	{
		pattern: /^(\.graph-color-button-container|\.publish-changes-info|\.slides-container|\.canvas-empty-embed-action-list)\b/,
		why: 'core-UI surfaces (graph view, Publish, slides, the empty-canvas placeholder) that never contain a rendered note',
	},
	{
		pattern: /^(\.open-vault-options|\.quick-start-container)\b/,
		why: 'the vault chooser / first-run screens — no vault is open, so no plugin element exists',
	},
	{
		pattern: /^\.bases-toolbar-menu-form\b/,
		why: "the core Bases toolbar's own form chrome, not note content",
	},
	{
		// SC-205 R5. Until R4-M2 fixed the comma split this rule was invisible to the partition
		// rather than excluded by it — out of scope BY ACCIDENT. Now that the parser sees it, it
		// needs a real entry, and per ticket-owner ruling 6 the answer is an exclusion, not
		// coverage: a settings tab is not an in-note surface, this gate sweeps the gallery, and
		// modelling the settings/modal/prompt surfaces is SC-202's general problem. If SC-202
		// ever takes it on, this entry is the thing to delete.
		pattern: /\.setting-item-control$/,
		why: "Obsidian's settings-tab row chrome — not an in-note surface; the settings/modal/prompt surfaces are SC-202's problem, deliberately not modelled by this gate",
	},
];

/** The excluded-scope entry that covers this scope, or null if nothing does. */
export function exclusionFor(scope) {
	if (!scope) return null;
	return EXCLUDED_ANCESTOR_SCOPES.find((e) => e.pattern.test(scope)) ?? null;
}

/** Whitespace/quote-normalized selector list, so formatting alone can never read as drift.
 *  Splits on top-level commas only (R4-M2) so a `:is(a, b)` group survives intact. */
export function normalizeSelector(sel) {
	return splitSelectorList(sel)
		.map((s) => s.replace(/\s+/g, ' ').replace(/'/g, '"'))
		.join(', ');
}

/** Declarations in source ORDER (order decides the cascade within a rule), normalized. */
export function normalizeDecls(body) {
	return body
		.split(';')
		.map((d) => d.trim())
		.filter(Boolean)
		.map((d) => d.replace(/\s+/g, ' ').replace(/\s*:\s*/, ': ').replace(/\s*,\s*/g, ', '))
		.join('; ');
}

/**
 * Every rule in a sheet whose subject is a plain plugin button, split into the set the pin
 * COMPARES and the set it deliberately EXCLUDES. A rule counts as reaching when at least one
 * of its selectors has a plain-button subject and an ancestor scope no exclusion covers; the
 * excluded list is returned too, so the gate can print the size of its own boundary instead
 * of implying there isn't one.
 *
 * A rule mixing a reaching selector with an excluded one lands in `reaching` — a new shape
 * worth a human look, and it will show up as drift rather than vanish.
 *
 * EXHAUSTIVENESS (SC-205 R5 / R4-M2). Every fragment that aims at the `button` type must end
 * up classified — reaching, excluded, or "not a plain-button subject" (a class-qualified
 * button like `button.mod-cta`, or a button used only as an ancestor). Anything left over is
 * returned in `unaccounted` and the caller FAILS the pin on it. This is the durable half of
 * the fix: the comma bug was invisible precisely because a mis-parsed rule silently left both
 * halves of the partition, and the audit that "proved" the partition complete used the same
 * broken split, so it agreed with the bug. A parser blind spot must now shrink nothing
 * quietly — it has to shout.
 *
 * @returns {{ reaching: {ctx,sel,decls}[], excluded: {ctx,sel,scope,why}[], unaccounted: {ctx,sel,fragment,why}[] }}
 */
export function partitionButtonRules(css) {
	const reaching = [];
	const excluded = [];
	const unaccounted = [];
	for (const r of iterRules(css)) {
		const ctx = r.ctx.replace(/\s+/g, ' ').trim();
		const fragments = splitSelectorList(r.sel);
		let reaches = false;
		let excuse = null;
		const loose = [];
		for (const one of fragments) {
			const { scope, subject } = splitSubject(one);
			const kind = classifySubject(subject);
			// `qualified` (button.mod-cta, button::after) and `not-button` (the button is an
			// ancestor, or absent) are legitimately outside the model and need no report.
			// `unparsed` is the parser admitting it does not understand the shape.
			if (kind === 'unparsed') loose.push(one);
			if (kind !== 'plain') continue;
			const ex = exclusionFor(scope);
			if (ex) excuse = excuse ?? { scope, why: ex.why };
			else reaches = true;
		}
		if (reaches) reaching.push({ ctx, sel: normalizeSelector(r.sel), decls: normalizeDecls(r.body) });
		else if (excuse) excluded.push({ ctx, sel: normalizeSelector(r.sel), scope: excuse.scope, why: excuse.why });
		for (const fragment of loose)
			unaccounted.push({
				ctx,
				sel: normalizeSelector(r.sel),
				fragment,
				why: 'names the `button` type but its subject compound could not be classified — the selector parser has a blind spot',
			});
	}
	return { reaching, excluded, unaccounted };
}

/**
 * The rules a sheet aims at a plain plugin button, in source order, normalized for
 * comparison.
 * @returns {{ ctx: string, sel: string, decls: string }[]}
 */
export function extractReachingButtonRules(css) {
	return partitionButtonRules(css).reaching;
}

/**
 * The rules of a real app.css against the hand-kept model, as one line per difference.
 * A selector the parser cannot classify is a difference too (SC-205 R4-M2): otherwise a rule
 * would leave both halves of the partition and never be compared.
 *
 * @param {string} css Obsidian's app.css
 * @param {{ctx,sel,decls}[]} model `extractReachingButtonRules` of the hand-kept copy
 * @returns {{ drift: string[], excluded: number }}
 */
export function diffButtonRules(css, model) {
	const drift = [];
	const { reaching: real, excluded, unaccounted } = partitionButtonRules(css);
	for (const u of unaccounted)
		drift.push(`unclassifiable selector in Obsidian's app.css: "${u.fragment}" (in \`${u.sel}\`) — ${u.why}`);
	for (let i = 0; i < Math.max(real.length, model.length); i += 1) {
		const r = real[i];
		const m = model[i];
		const name = (x) => (x ? `${x.ctx ? `${x.ctx} { ` : ''}${x.sel}${x.ctx ? ' }' : ''}` : '(nothing)');
		if (!m) drift.push(`Obsidian has a rule the copy does not model: ${name(r)} { ${r.decls} }`);
		else if (!r) drift.push(`the copy models a rule Obsidian no longer has: ${name(m)} { ${m.decls} }`);
		else if (r.ctx !== m.ctx || r.sel !== m.sel)
			drift.push(`rule #${i + 1} is ${name(r)} in Obsidian but ${name(m)} in the copy`);
		else if (r.decls !== m.decls)
			drift.push(`${name(r)} declares\n      "${r.decls}"\n    in Obsidian but\n      "${m.decls}"\n    in the copy`);
	}
	return { drift, excluded: excluded.length };
}

/** What `shoot.mjs` prints when a newer installed Obsidian differs from the model. Strict mode
 *  greps the run's output, so this must not contain its `SKIPPED` / `host-copy pin` phrases. */
export function newerObsidianNotice({ version, path: asarPath, pinnedVersion, drift }) {
	return (
		`\nOBSIDIAN HOST COPY NOTICE: the installed Obsidian ${version} (${asarPath}) is newer than the ` +
		`pinned ${pinnedVersion} and differs from the button host model:\n` +
		drift.map((d) => `  ${d}`).join('\n') +
		`\nThis does not fail the run. The model is compared with the pinned Obsidian, and is refreshed ` +
		`when the pin (visual-harness/obsidian-lifecycle.pin.mjs) moves.`
	);
}

/**
 * The custom properties the modelled rules read. `shoot.mjs` resolves these in a real
 * browser under BOTH sheets and compares — resolving var() chains by hand is how a
 * hand-curated token snapshot goes stale (SC-203 left `--interactive-hover` at a dark value
 * Obsidian had already moved).
 */
export const PINNED_TOKENS = [
	'--input-shadow',
	'--input-shadow-hover',
	'--interactive-normal',
	'--interactive-hover',
	'--text-normal',
	'--background-modifier-border-focus',
	'--font-ui-small',
	'--button-radius',
	'--button-corner-shape',
	'--input-height',
	'--input-font-weight',
	'--size-4-1',
	'--size-4-3',
	'--cursor',
];

/** Token values are compared on VALUE, not formatting: `.15` == `0.15`, `#ABC` == `#abc`. */
export function normalizeTokenValue(v) {
	return String(v)
		.trim()
		.replace(/\s+/g, ' ')
		.replace(/\s*,\s*/g, ',')
		.replace(/(^|[\s,(])\.(\d)/g, '$10.$2')
		.toLowerCase();
}
