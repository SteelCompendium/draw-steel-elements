// test/unit/parity/compare.test.ts — SC-110: the parity gate's own gate.
//
// `visual-harness/parity/compare.cjs` decides whether `npm run parity` passes. Its new
// contract is: exit 0 iff 0 GAPs AND 0 undeclared WARNs, where the ONLY escape is an
// explicit `declaredDeferrals` entry citing a FOLLOWUPS number or a Linear ticket. An
// allowlist nobody can prove fails is a mute button, not a gate — so the load-bearing
// case here is the can-fail one: an undeclared WARN must flip the run to a failure.
import * as fs from 'fs';
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires -- CommonJS require() in a test file, kept as written
const parity = require('../../../visual-harness/parity/compare.cjs');
const { validateMap, checkBaselineCoverage, compare, ALL_RULES, NON_DECLARABLE_RULES, RULE_CLASS, KNOWN_RULES } =
	parity;

const PARITY_DIR = path.join(__dirname, '../../../visual-harness/parity');

/** A full computed-style sample; overrides drift one property at a time. */
const styles = (over: Record<string, string> = {}): Record<string, string> => ({
	'background-image': 'none',
	'background-color': 'rgb(20, 20, 20)',
	'box-shadow': 'none',
	'border-top-color': 'rgb(0, 0, 0)',
	'border-top-width': '0px',
	'border-top-style': 'none',
	'border-bottom-color': 'rgb(0, 0, 0)',
	'border-bottom-width': '0px',
	'border-bottom-style': 'none',
	'border-radius': '0px',
	color: 'rgb(10, 20, 30)',
	'font-family': '"Source Serif 4", serif',
	'font-size': '16px',
	'font-weight': '400',
	'font-variant-caps': 'normal',
	'letter-spacing': 'normal',
	'text-transform': 'none',
	'padding-top': '0px',
	'padding-right': '0px',
	'padding-bottom': '0px',
	'padding-left': '0px',
	'margin-top': '0px',
	'margin-bottom': '0px',
	'line-height': '27.2px',
	...over,
});

const inv = (sel: string, over: Record<string, string> = {}) => ({
	capturedAt: '2026-01-01T00:00:00.000Z',
	entries: {
		'page--dark': { [sel]: styles(over) },
		'page--light': { [sel]: styles(over) },
	},
});

const onePairMap = (extra: Record<string, unknown> = {}) => ({
	pairs: [{ id: 'p', site: '.s', plugin: '.p', why: 'test pair' }],
	...extra,
});

/** What diff.mjs does with the counts: the whole exit-code story. */
const wouldExitZero = (r: { counts: { gap: number; warn: number }; deadDeclarations: unknown[] }) =>
	r.counts.gap === 0 && r.counts.warn === 0 && r.deadDeclarations.length === 0;

describe('parity compare — severities and the exit contract', () => {
	test('identical inventories report nothing at all', () => {
		const r = compare({ site: inv('.s'), plug: inv('.p'), map: onePairMap() });
		expect(r.rows).toHaveLength(0);
		expect(r.counts).toEqual({ gap: 0, warn: 0, declared: 0 });
		expect(wouldExitZero(r)).toBe(true);
	});

	test('a real difference is a GAP in BOTH schemes and fails the gate', () => {
		const r = compare({
			site: inv('.s'),
			plug: inv('.p', { 'font-size': '20px' }),
			map: onePairMap(),
		});
		expect(r.counts.gap).toBe(2);
		expect(r.rows.map((x: { scheme: string }) => x.scheme).sort()).toEqual(['dark', 'light']);
		expect(r.rows[0].rule).toBe('font-size');
		expect(wouldExitZero(r)).toBe(false);
	});

	test('a declaration converts a matching GAP to DECLARED and the gate passes', () => {
		const r = compare({
			site: inv('.s'),
			plug: inv('.p', { 'font-size': '20px' }),
			map: onePairMap({
				declaredDeferrals: [{ pair: 'p', rule: 'font-size', why: 'FOLLOWUPS #99 — deliberate' }],
			}),
		});
		expect(r.counts).toEqual({ gap: 0, warn: 0, declared: 2 });
		expect(r.rows[0].why).toContain('FOLLOWUPS #99');
		expect(wouldExitZero(r)).toBe(true);
	});

	// ── THE CAN-FAIL PROOF ────────────────────────────────────────────────────────────
	// Before SC-110 a WARN was printed and ignored, so a pair could go blind (a renamed
	// class, a page that stopped emitting the node) with the gate still green. These two
	// tests are the same scenario with and without a declaration; if the first ever goes
	// green the mechanism has stopped being a gate.
	test('an UNDECLARED warn (plugin node never rendered) FLIPS the gate to failing', () => {
		const r = compare({
			site: inv('.s'),
			plug: inv('.something-else'),
			map: onePairMap(),
		});
		expect(r.counts.gap).toBe(0); // nothing was *compared* …
		expect(r.counts.warn).toBe(2); // … and that is precisely the failure
		expect(r.rows[0].rule).toBe('capture-plugin');
		expect(r.rows[0].msg).toContain('never rendered');
		expect(wouldExitZero(r)).toBe(false);
	});

	test('the same warn passes only once it is explicitly declared', () => {
		const r = compare({
			site: inv('.s'),
			plug: inv('.something-else'),
			map: onePairMap({
				declaredDeferrals: [{ pair: 'p', rule: 'capture-plugin', why: 'SC-110 — pair is off the fixture set' }],
			}),
		});
		expect(r.counts).toEqual({ gap: 0, warn: 0, declared: 2 });
		expect(wouldExitZero(r)).toBe(true);
	});

	test('an unparseable value is an undeclared WARN, never a silent skip', () => {
		const r = compare({
			site: inv('.s'),
			plug: inv('.p', { 'line-height': 'normal' }),
			map: onePairMap(),
		});
		expect(r.counts.warn).toBe(2);
		expect(r.rows[0].msg).toContain('not comparable');
		expect(wouldExitZero(r)).toBe(false);
	});

	test('a scheme-scoped declaration covers ONLY that scheme', () => {
		const r = compare({
			site: inv('.s'),
			plug: inv('.p', { 'font-size': '20px' }),
			map: onePairMap({
				declaredDeferrals: [{ pair: 'p', rule: 'font-size', scheme: 'dark', why: 'FOLLOWUPS #99' }],
			}),
		});
		expect(r.counts).toEqual({ gap: 1, warn: 0, declared: 1 });
		expect(wouldExitZero(r)).toBe(false);
	});

	test('a declaration that matches nothing is reported as dead (anti-rot)', () => {
		const r = compare({
			site: inv('.s'),
			plug: inv('.p'),
			map: onePairMap({
				declaredDeferrals: [{ pair: 'p', rule: 'ink', why: 'FOLLOWUPS #99 — long since fixed' }],
			}),
		});
		expect(r.deadDeclarations).toHaveLength(1);
		expect(r.deadDeclarations[0].rule).toBe('ink');
		expect(wouldExitZero(r)).toBe(false);
	});
});

describe('parity compare — `owns` may MOVE a rule, never drop or double-count it', () => {
	const split = (a: string[], b: string[]) => ({
		pairs: [
			{ id: 'box', site: '.wrap', plugin: '.p', why: 'box', owns: a },
			{ id: 'text', site: '.wrap .tag', plugin: '.p', why: 'text', owns: b },
		],
	});
	const complement = (owned: string[]) => ALL_RULES.filter((r: string) => !owned.includes(r));

	test('a valid partition of a collapsed node passes validation', () => {
		expect(validateMap(split(['ink'], complement(['ink'])))).toEqual([]);
	});

	test('dropping a rule when splitting a node is a hard error', () => {
		const errs = validateMap(split(['ink'], complement(['ink', 'letter-spacing'])));
		expect(errs.join('\n')).toContain('letter-spacing');
		expect(errs.join('\n')).toContain('owned by NO pair');
	});

	test('two pairs claiming the same rule on one node is a hard error', () => {
		const errs = validateMap(split(['ink'], complement([])));
		expect(errs.join('\n')).toContain('owned by both');
	});

	test('sharing a plugin node without declaring `owns` is a hard error', () => {
		const errs = validateMap({
			pairs: [
				{ id: 'a', site: '.x', plugin: '.p', why: '' },
				{ id: 'b', site: '.y', plugin: '.p', why: '' },
			],
		});
		expect(errs.join('\n')).toContain('MUST declare "owns"');
	});

	test('an unknown rule name in `owns` is a hard error', () => {
		const errs = validateMap({ pairs: [{ id: 'a', site: '.x', plugin: '.p', owns: ['inkk'] }] });
		expect(errs.join('\n')).toContain('unknown rule "inkk"');
	});

	test('the `owns` filter really suppresses the rule it moves away', () => {
		const map = {
			pairs: [
				{ id: 'box', site: '.s', plugin: '.p', owns: complement(['font-size']) },
				{ id: 'text', site: '.s2', plugin: '.p', owns: ['font-size'] },
			],
		};
		const site = {
			capturedAt: 'x',
			entries: {
				'page--dark': { '.s': styles({ 'font-size': '99px' }), '.s2': styles() },
				'page--light': { '.s': styles({ 'font-size': '99px' }), '.s2': styles() },
			},
		};
		// `box` no longer owns font-size, and `text` (which does) agrees — so the 99px on
		// the box pair's site node must NOT be reported.
		const r = compare({ site, plug: inv('.p'), map });
		expect(r.rows).toHaveLength(0);
	});
});

// ── M-1: rule coverage is enforced on EVERY pair, not only on collapsed nodes ────────
// The original partition check ran only when a plugin selector was named by two or more
// pairs (`if (group.length < 2) continue`). A pair whose plugin node nobody else named
// could therefore narrow `owns` to anything and the remaining rules were never compared,
// never warned about, never recorded — a second mute button, bypassing all five
// declaration checks. It was live: the shipped `statblock-wrap` pair was hiding two real
// line-height rows through it.
describe('parity compare — narrowing `owns` on an UNSHARED plugin node cannot drop rules', () => {
	const complement = (owned: string[]) => ALL_RULES.filter((r: string) => !owned.includes(r));

	test('a lone pair narrowing `owns` is a hard error naming every dropped rule', () => {
		const errs = validateMap({
			pairs: [{ id: 'solo', site: '.s', plugin: '.p', why: 'lone node', owns: ['margin-top', 'margin-bottom'] }],
		});
		const joined = errs.join('\n');
		expect(joined).toContain('owned by NO pair');
		for (const r of complement(['margin-top', 'margin-bottom'])) expect(joined).toContain(r);
		expect(joined).toContain('Silence is not an option');
	});

	test('the same pair with no `owns` at all is valid — full coverage is the default', () => {
		expect(validateMap({ pairs: [{ id: 'solo', site: '.s', plugin: '.p', why: 'lone node' }] })).toEqual([]);
	});

	// THE CAN-FAIL TWIN: the narrowing that validation now rejects is exactly the one that
	// used to erase a real finding. Without the coverage check the run reports nothing.
	test('the drop it used to hide really was a finding (can-fail proof)', () => {
		const map = {
			pairs: [{ id: 'solo', site: '.s', plugin: '.p', why: 'lone node', owns: ['margin-top'] }],
		};
		const r = compare({ site: inv('.s'), plug: inv('.p', { 'font-size': '99px' }), map });
		expect(r.rows).toHaveLength(0); // the comparison silently did not happen …
		expect(wouldExitZero(r)).toBe(true); // … and the gate would have gone green
		expect(validateMap(map).join('\n')).toContain('owned by NO pair'); // — so validation kills it first
	});

	test('the erasure attack on the SHIPPED map is now rejected (review probe P7)', () => {
		const shipped = JSON.parse(fs.readFileSync(path.join(PARITY_DIR, 'selector-map.json'), 'utf8'));
		const wrap = shipped.pairs.find((p: { id: string }) => p.id === 'statblock-wrap');
		wrap.owns = ['margin-top']; // narrow it, then delete the declarations it excused
		shipped.declaredDeferrals = shipped.declaredDeferrals.filter(
			(d: { pair: string }) => d.pair !== 'statblock-wrap',
		);
		expect(validateMap(shipped).join('\n')).toContain('owned by NO pair');
	});

	test('`excludes` is the ONLY drop, and it must cite a FOLLOWUPS number or ticket', () => {
		// Material rules stay OWNED here (excluding one is its own hard error, covered
		// below) — this test is only about the citation requirement on a legal exclude.
		const kept = ['margin-top', 'margin-bottom', ...NON_DECLARABLE_RULES];
		const drop = (why: string) => ({
			pairs: [
				{
					id: 'solo',
					site: '.s',
					plugin: '.p',
					owns: kept,
					excludes: complement(kept).map((rule: string) => ({ rule, why })),
				},
			],
		});
		expect(validateMap(drop('SC-110 — the site node carries nothing else'))).toEqual([]);
		expect(validateMap(drop('it looks fine to me')).join('\n')).toContain('must cite');
	});

	test('a rule cannot be both owned and excluded', () => {
		const errs = validateMap({
			pairs: [
				{
					id: 'solo',
					site: '.s',
					plugin: '.p',
					owns: ALL_RULES,
					excludes: [{ rule: 'ink', why: 'SC-110' }],
				},
			],
		});
		expect(errs.join('\n')).toContain('owned or excluded, never both');
	});

	test('`excludes` without `owns` is inert and therefore an error', () => {
		const errs = validateMap({
			pairs: [{ id: 'solo', site: '.s', plugin: '.p', excludes: [{ rule: 'ink', why: 'SC-110' }] }],
		});
		expect(errs.join('\n')).toContain('inert');
	});

	test('a sibling cannot exclude a rule its partner owns', () => {
		const errs = validateMap({
			pairs: [
				{ id: 'box', site: '.s', plugin: '.p', owns: complement(['ink']) },
				{ id: 'text', site: '.s2', plugin: '.p', owns: ['ink'], excludes: [{ rule: 'bg', why: 'SC-110' }] },
			],
		});
		expect(errs.join('\n')).toContain('excluded by "text" but owned by "box"');
	});
});

// ── M-2: material divergences are NEVER declarable ───────────────────────────────────
describe('parity compare — MATERIAL rules can never be declared away', () => {
	test('every known rule has exactly one property class', () => {
		for (const r of KNOWN_RULES) expect(typeof RULE_CLASS[r]).toBe('string');
		expect(Object.keys(RULE_CLASS).sort()).toEqual([...KNOWN_RULES].sort());
	});

	test('the non-declarable set is exactly the material rules', () => {
		expect(NON_DECLARABLE_RULES).toEqual(['bg', 'bg-polarity', 'bg-color', 'shadow', 'hairline-top', 'hairline-bottom']);
	});

	test.each(['bg', 'bg-polarity', 'bg-color', 'shadow', 'hairline-top', 'hairline-bottom'])(
		'declaring "%s" is a hard contract error',
		(rule) => {
			const errs = validateMap(
				onePairMap({ declaredDeferrals: [{ pair: 'p', rule, why: 'FOLLOWUPS #99 — looks fine' }] }),
			);
			expect(errs.join('\n')).toContain('can NEVER be declared');
			expect(errs.join('\n')).toContain('plan 19');
		},
	);

	// HIGH-1 (r3 review, ledger D5): `excludes` is ALSO a mute button, and before this fix
	// it obeyed no class gate at all — a pair could `excludes` a material rule and
	// `validateMap` would wave it through, exactly like the `declaredDeferrals` path this
	// suite already guards above. Same rules, same rejection voice, mirrored onto the
	// other drop mechanism.
	test.each(['bg', 'bg-polarity', 'bg-color', 'shadow', 'hairline-top', 'hairline-bottom'])(
		'excluding "%s" is a hard contract error (HIGH-1)',
		(rule) => {
			const errs = validateMap({
				pairs: [
					{
						id: 'p',
						site: '.s',
						plugin: '.p',
						owns: ALL_RULES.filter((r: string) => r !== rule),
						excludes: [{ rule, why: 'SC-126 — looks fine' }],
					},
				],
			});
			expect(errs.join('\n')).toContain('can NEVER be excluded');
		},
	);

	// CAN-FAIL, reproducing the r3 review's runtime probe: before HIGH-1's fix, `excludes`
	// let a pair drop `bg-color` over a REAL, live regression (the plugin's sunken wash
	// vanishing entirely — SC-126 step 2's own reason for existing) and `npm run parity`
	// went green anyway. The malicious map must now be rejected at validation — which is
	// what stops the real pipeline, since `diff.mjs` calls `validateMap` and dies on any
	// error before `compare()` is ever reached.
	test('excluding `bg-color` cannot hide the wash-vanished regression (HIGH-1 runtime probe)', () => {
		const maliciousMap = {
			pairs: [
				{
					id: 'p',
					site: '.s',
					plugin: '.p',
					owns: ALL_RULES.filter((r: string) => r !== 'bg-color'),
					excludes: [
						{ rule: 'bg-color', why: 'SC-126 -- r3 probe: can a material rule be dropped via excludes?' },
					],
				},
			],
		};
		expect(validateMap(maliciousMap).join('\n')).toContain('can NEVER be excluded');

		// And the regression the exclude was hiding is real: on the honest map (bg-color
		// owned, not excluded), the same inventories GAP in both schemes.
		const siteInv = {
			capturedAt: '2026-01-01T00:00:00.000Z',
			entries: {
				'page--dark': { '.s': styles({ 'background-color': 'rgba(0, 0, 0, 0.18)' }) },
				'page--light': { '.s': styles({ 'background-color': 'rgba(0, 0, 0, 0.02)' }) },
			},
		};
		const plugInv = {
			capturedAt: '2026-01-01T00:00:00.000Z',
			entries: {
				'page--dark': { '.p': styles({ 'background-color': 'rgba(0, 0, 0, 0)' }) },
				'page--light': { '.p': styles({ 'background-color': 'rgba(0, 0, 0, 0)' }) },
			},
		};
		const r = compare({ site: siteInv, plug: plugInv, map: onePairMap() });
		const hits = r.rows.filter((x: { rule: string }) => x.rule === 'bg-color');
		expect(hits.map((x: { scheme: string; sev: string }) => `${x.scheme}:${x.sev}`).sort()).toEqual([
			'dark:GAP',
			'light:GAP',
		]);
		expect(wouldExitZero(r)).toBe(false);
	});

	test.each(['font-size', 'line-height', 'letter-spacing', 'body-font', 'padding-top', 'margin-top', 'ink'])(
		'declaring "%s" (geometry/typography/ink) stays legal',
		(rule) => {
			expect(validateMap(onePairMap({ declaredDeferrals: [{ pair: 'p', rule, why: 'FOLLOWUPS #99' }] }))).toEqual([]);
		},
	);

	// CAN-FAIL: the flat-surface GAP is real, and the declaration that used to convert it
	// to DECLARED is now rejected before `compare` ever runs — so it stays fatal.
	test('a flat-surface GAP cannot be converted to DECLARED (plan 19 failure mode)', () => {
		const map = onePairMap({
			declaredDeferrals: [{ pair: 'p', rule: 'bg', why: 'FOLLOWUPS #99 — deliberate' }],
		});
		expect(validateMap(map).join('\n')).toContain('can NEVER be declared');
		const r = compare({
			site: inv('.s', { 'background-image': 'linear-gradient(#111, #222)' }),
			plug: inv('.p'),
			map: onePairMap(),
		});
		expect(r.counts.gap).toBe(2);
		expect(wouldExitZero(r)).toBe(false);
	});
});

// ── SC-126 step 1: the `bg-polarity` wash-direction check ────────────────────────────
// `bg` (rule 1) only ever compares `background-image`, so SC-117's entire defect class —
// 13 declaration sites washed translucent-WHITE where the site sits on translucent-BLACK,
// both schemes — sailed through fully green (git 169d62f documents the historical values
// reconstructed below). This is the can-fail proof for the rule that closes that hole.
describe('parity compare — `bg-polarity` catches the SC-117 wrong-wash-direction defect', () => {
	// The real historical defect, reconstructed from git history (169d62f^, pre-fix
	// `--dse-surface-sunken`): Steel dark resolved to a 6%-WHITE wash, Steel light to an
	// OPAQUE near-white plate. The site's own `.sc-ability__section` measures translucent
	// BLACK in both schemes (post-fix baseline, still true today).
	test('the real SC-117 dark-scheme value (6%-white wash) is a GAP against the site black', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'rgba(0, 0, 0, 0.18)' }),
			plug: inv('.p', { 'background-color': 'rgba(220, 226, 230, 0.06)' }),
			map: onePairMap(),
		});
		const hit = r.rows.find((x: { rule: string; scheme: string }) => x.rule === 'bg-polarity' && x.scheme === 'dark');
		expect(hit).toBeDefined();
		expect(hit.sev).toBe('GAP');
		expect(wouldExitZero(r)).toBe(false);
	});

	test('the real SC-117 light-scheme value (opaque near-white) is a GAP against the site black', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'rgba(0, 0, 0, 0.02)' }),
			plug: inv('.p', { 'background-color': 'rgb(234, 238, 239)' }),
			map: onePairMap(),
		});
		const hit = r.rows.find((x: { rule: string; scheme: string }) => x.rule === 'bg-polarity' && x.scheme === 'light');
		expect(hit).toBeDefined();
		expect(hit.sev).toBe('GAP');
		expect(wouldExitZero(r)).toBe(false);
	});

	test('`bg-polarity` is MATERIAL — the defect cannot be declared away', () => {
		const errs = validateMap(
			onePairMap({ declaredDeferrals: [{ pair: 'p', rule: 'bg-polarity', why: 'FOLLOWUPS #99 — looks fine' }] }),
		);
		expect(errs.join('\n')).toContain('can NEVER be declared');
	});

	// ── noise guards: today's real tree is either transparent or a same-family wash on
	// both sides in every mapped pair, and this rule must stay silent on all of it. ──
	test('identical washes on both sides never fire (today\'s real green state)', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'rgba(0, 0, 0, 0.18)' }),
			plug: inv('.p', { 'background-color': 'rgba(0, 0, 0, 0.18)' }),
			map: onePairMap(),
		});
		expect(r.rows.filter((x: { rule: string }) => x.rule === 'bg-polarity')).toHaveLength(0);
	});

	test('fully transparent on both sides never fires, even with opposite RGB literals', () => {
		// The textbook false positive named in the ticket: rgba(0,0,0,0) vs
		// rgba(255,255,255,0) are pixel-identical (invisible) and must not be flagged.
		const r = compare({
			site: inv('.s', { 'background-color': 'rgba(0, 0, 0, 0)' }),
			plug: inv('.p', { 'background-color': 'rgba(255, 255, 255, 0)' }),
			map: onePairMap(),
		});
		expect(r.rows.filter((x: { rule: string }) => x.rule === 'bg-polarity')).toHaveLength(0);
	});

	test('a mid-grey on either side is left unclassified, not forced into a bucket', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'rgba(0, 0, 0, 0.18)' }),
			plug: inv('.p', { 'background-color': 'rgba(128, 128, 128, 0.5)' }),
			map: onePairMap(),
		});
		expect(r.rows.filter((x: { rule: string }) => x.rule === 'bg-polarity')).toHaveLength(0);
	});

	test('a site value that is transparent never fires against a plugin wash of the opposite family', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'rgba(0, 0, 0, 0)' }),
			plug: inv('.p', { 'background-color': 'rgba(255, 255, 255, 0.5)' }),
			map: onePairMap(),
		});
		expect(r.rows.filter((x: { rule: string }) => x.rule === 'bg-polarity')).toHaveLength(0);
	});
});

// ── SC-126 step 2: the FULL `bg-color` value comparison ──────────────────────────────
// `bg-polarity` above only ever buckets into black/white/unclassified. This is the
// can-fail proof for the rule that compares the actual value: premultiplied
// deposit+alpha, ground-independent (see the derivation comment in compare.cjs), either
// axis fires. All three defect classes below are ones `bg-polarity` is silent on —
// asserted explicitly per case.
describe('parity compare — `bg-color` catches what `bg-polarity` cannot', () => {
	test('same-family wrong alpha: Steel .18 vs the :root fallback .2 GAPs (bg-polarity silent)', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'rgba(0, 0, 0, 0.18)' }),
			plug: inv('.p', { 'background-color': 'rgba(0, 0, 0, 0.2)' }),
			map: onePairMap(),
		});
		const hit = r.rows.find((x: { rule: string; scheme: string }) => x.rule === 'bg-color' && x.scheme === 'dark');
		expect(hit).toBeDefined();
		expect(hit.sev).toBe('GAP');
		// LOW-1: the firing axis (alpha) is marked FIRES; the silent axis (deposit) is
		// NOT claimed to exceed its tolerance — it must read "≤", never "> 2".
		expect(hit.msg).toMatch(/alpha Δ0\.020 > 0\.01 FIRES/);
		expect(hit.msg).toMatch(/deposit Δ0\.000 ≤ 2/);
		expect(hit.msg).not.toMatch(/deposit Δ0\.000 > 2/);
		expect(r.rows.filter((x: { rule: string }) => x.rule === 'bg-polarity')).toHaveLength(0);
		expect(wouldExitZero(r)).toBe(false);
	});

	test('tinted vs achromatic: same alpha, different hue GAPs on deposit alone (alpha axis silent)', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'rgba(0, 0, 0, 0.18)' }),
			plug: inv('.p', { 'background-color': 'rgba(90, 0, 0, 0.18)' }),
			map: onePairMap(),
		});
		const hit = r.rows.find((x: { rule: string; scheme: string }) => x.rule === 'bg-color' && x.scheme === 'dark');
		expect(hit).toBeDefined();
		expect(hit.sev).toBe('GAP');
		// LOW-1: this time deposit is the firing axis and alpha is silent — the message
		// must not claim alpha exceeds its tolerance when it did not.
		expect(hit.msg).toMatch(/alpha Δ0\.000 ≤ 0\.01/);
		expect(hit.msg).not.toMatch(/alpha Δ0\.000 > 0\.01/);
		expect(hit.msg).toMatch(/deposit Δ16\.200 > 2 FIRES/);
		expect(r.rows.filter((x: { rule: string }) => x.rule === 'bg-polarity')).toHaveLength(0);
	});

	// LOW-1 (r3 review, ledger D5): before this fix, `toFixed(1)` could round a FIRING
	// deposit delta back to a string that reads as inside tolerance — rgb(20,20,20) vs
	// rgb(22.01,22.01,22.01) at alpha 1 scores dep = 2.01*255/255... = 2.01 > 2 (fires),
	// but printed as "Δ2.0 > 2", indistinguishable from a genuinely-borderline non-fire.
	// 3 decimals fixes the precision; this also proves the FIRES marker is present.
	test('a deposit delta just over tolerance is never rounded back under it (rounding-edge probe)', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'rgb(20, 20, 20)' }),
			plug: inv('.p', { 'background-color': 'rgb(22.01, 22.01, 22.01)' }),
			map: onePairMap(),
		});
		const hit = r.rows.find((x: { rule: string; scheme: string }) => x.rule === 'bg-color' && x.scheme === 'dark');
		expect(hit).toBeDefined();
		expect(hit.sev).toBe('GAP');
		expect(hit.msg).toMatch(/deposit Δ2\.010 > 2 FIRES/);
		expect(hit.msg).not.toMatch(/Δ2\.0 > 2(?!\d)/);
	});

	// The live hole this rule exists to close, written against the REAL `section` pair
	// values (styles-source.css / steel-ability-cards.css): if the plugin's sunken wash
	// vanished entirely in both schemes, `bg` (background-image both `none`) and
	// `bg-polarity` (alpha 0 -> unclassified) both stay silent today.
	test('wash vanished entirely: real `section` values GAP in both schemes (the live hole)', () => {
		const siteInv = {
			capturedAt: '2026-01-01T00:00:00.000Z',
			entries: {
				'page--dark': { '.s': styles({ 'background-color': 'rgba(0, 0, 0, 0.18)' }) },
				'page--light': { '.s': styles({ 'background-color': 'rgba(0, 0, 0, 0.02)' }) },
			},
		};
		const plugInv = {
			capturedAt: '2026-01-01T00:00:00.000Z',
			entries: {
				'page--dark': { '.p': styles({ 'background-color': 'rgba(0, 0, 0, 0)' }) },
				'page--light': { '.p': styles({ 'background-color': 'rgba(0, 0, 0, 0)' }) },
			},
		};
		const r = compare({ site: siteInv, plug: plugInv, map: onePairMap() });
		const hits = r.rows.filter((x: { rule: string }) => x.rule === 'bg-color');
		expect(hits.map((x: { scheme: string; sev: string }) => `${x.scheme}:${x.sev}`).sort()).toEqual([
			'dark:GAP',
			'light:GAP',
		]);
		expect(r.rows.filter((x: { rule: string }) => ['bg', 'bg-polarity', 'shadow', 'hairline-top', 'hairline-bottom'].includes(x.rule))).toHaveLength(0);
		expect(wouldExitZero(r)).toBe(false);
	});

	test('`bg-color` is MATERIAL — cannot be declared away', () => {
		const errs = validateMap(
			onePairMap({ declaredDeferrals: [{ pair: 'p', rule: 'bg-color', why: 'FOLLOWUPS #99 — looks fine' }] }),
		);
		expect(errs.join('\n')).toContain('can NEVER be declared');
	});

	test('an unparseable background-color WARNs, never crashes', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'color-mix(in srgb, red, blue)' }),
			plug: inv('.p', { 'background-color': 'rgba(0, 0, 0, 0.18)' }),
			map: onePairMap(),
		});
		const hit = r.rows.find((x: { rule: string; scheme: string }) => x.rule === 'bg-color' && x.scheme === 'dark');
		expect(hit).toBeDefined();
		expect(hit.sev).toBe('WARN');
		expect(hit.msg).toContain('not comparable');
		expect(wouldExitZero(r)).toBe(false);
	});

	// ── noise guards ──────────────────────────────────────────────────────────────────
	test('fully transparent on both sides never fires, even with opposite RGB literals', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'rgba(0, 0, 0, 0)' }),
			plug: inv('.p', { 'background-color': 'rgba(255, 255, 255, 0)' }),
			map: onePairMap(),
		});
		expect(r.rows.filter((x: { rule: string }) => x.rule === 'bg-color')).toHaveLength(0);
	});

	test('one-quantisation-step alpha drift never fires (authored .024 vs .0235-rounding noise)', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'rgba(0, 0, 0, 0.024)' }),
			plug: inv('.p', { 'background-color': 'rgba(0, 0, 0, 0.02)' }),
			map: onePairMap(),
		});
		expect(r.rows.filter((x: { rule: string }) => x.rule === 'bg-color')).toHaveLength(0);
	});

	test('byte-identical values never fire', () => {
		const r = compare({
			site: inv('.s', { 'background-color': 'rgba(0, 0, 0, 0.18)' }),
			plug: inv('.p', { 'background-color': 'rgba(0, 0, 0, 0.18)' }),
			map: onePairMap(),
		});
		expect(r.rows.filter((x: { rule: string }) => x.rule === 'bg-color')).toHaveLength(0);
	});
});

// ── LOW-R5-1 (r5 re-review, ledger D7): rule 7 (`ink`) gets `bg-color`'s per-axis shape ──
// The pre-existing `ink miss` message printed both deltas against "> tol" unconditionally,
// same defect class as LOW-1 — and unlike LOW-1's hypothetical, this one is LIVE: the
// `pr-chars` declared deferrals (a real, committed, always-firing divergence — see
// selector-map.json `declaredDeferrals`) print a false `alpha 0.00 > 0.03` on every green
// run. No test previously locked the message text down at all.
describe('parity compare — `ink` prints a per-axis verdict, not a blanket false comparison', () => {
	test('RGB axis fires alone: message marks it FIRES and states alpha is silent (≤, not >)', () => {
		const r = compare({
			site: inv('.s', { color: 'rgb(10, 20, 30)' }),
			plug: inv('.p', { color: 'rgb(200, 20, 30)' }),
			map: onePairMap(),
		});
		const hit = r.rows.find((x: { rule: string; scheme: string }) => x.rule === 'ink' && x.scheme === 'dark');
		expect(hit).toBeDefined();
		expect(hit.sev).toBe('GAP');
		expect(hit.msg).toMatch(/max channel 190\.000 > 2 FIRES/);
		expect(hit.msg).toMatch(/alpha 0\.000 ≤ 0\.03/);
		expect(hit.msg).not.toMatch(/alpha 0\.000 > 0\.03/);
	});

	test('alpha axis fires alone: message marks it FIRES and states RGB is silent (≤, not >) — the live `pr-chars` shape', () => {
		const r = compare({
			site: inv('.s', { color: 'rgba(10, 20, 30, 1)' }),
			plug: inv('.p', { color: 'rgba(10, 20, 30, 0.9)' }),
			map: onePairMap(),
		});
		const hit = r.rows.find((x: { rule: string; scheme: string }) => x.rule === 'ink' && x.scheme === 'dark');
		expect(hit).toBeDefined();
		expect(hit.sev).toBe('GAP');
		expect(hit.msg).toMatch(/max channel 0\.000 ≤ 2/);
		expect(hit.msg).not.toMatch(/max channel 0\.000 > 2/);
		expect(hit.msg).toMatch(/alpha 0\.100 > 0\.03 FIRES/);
	});
});

// ── L-1/P8: the capture rows are directional ─────────────────────────────────────────
describe('parity compare — `capture` declarations are directional', () => {
	test('a capture-site declaration does NOT silence "plugin never rendered"', () => {
		const r = compare({
			site: inv('.s'),
			plug: inv('.something-else'),
			map: onePairMap({
				declaredDeferrals: [{ pair: 'p', rule: 'capture-site', why: 'SC-110 — page is off urls.json' }],
			}),
		});
		expect(r.counts.warn).toBe(2);
		expect(r.rows[0].rule).toBe('capture-plugin');
		expect(wouldExitZero(r)).toBe(false);
	});

	test('a capture-plugin declaration does NOT silence "site never captured"', () => {
		const r = compare({
			site: inv('.something-else'),
			plug: inv('.p'),
			map: onePairMap({
				declaredDeferrals: [{ pair: 'p', rule: 'capture-plugin', why: 'SC-110 — fixture is out of scope' }],
			}),
		});
		expect(r.counts.warn).toBe(2);
		expect(r.rows[0].rule).toBe('capture-site');
		expect(wouldExitZero(r)).toBe(false);
	});

	test('the old undirected "capture" name is rejected with the migration named', () => {
		const errs = validateMap(onePairMap({ declaredDeferrals: [{ pair: 'p', rule: 'capture', why: 'SC-110' }] }));
		expect(errs.join('\n')).toContain('now DIRECTIONAL');
	});
});

describe('parity compare — a declaration cannot be anonymous or inert', () => {
	test('a declaration with no FOLLOWUPS/ticket citation is a hard error', () => {
		const errs = validateMap(
			onePairMap({ declaredDeferrals: [{ pair: 'p', rule: 'ink', why: 'it looks fine to me' }] }),
		);
		expect(errs.join('\n')).toContain('must cite');
	});

	// P11: the citation proves shape, and the number has to be a plausible one. `SC-0` /
	// `FOLLOWUPS #0` name nothing that can ever exist, so they are shape-valid noise.
	test.each(['SC-0', 'FOLLOWUPS #0', 'SC-00', 'FOLLOWUPS #007'])('citation "%s" is rejected', (why) => {
		const errs = validateMap(onePairMap({ declaredDeferrals: [{ pair: 'p', rule: 'ink', why }] }));
		expect(errs.join('\n')).toContain('must cite');
	});

	test.each(['SC-1', 'SC-110', 'FOLLOWUPS #9', 'FOLLOWUPS #52'])('citation "%s" is accepted', (why) => {
		expect(validateMap(onePairMap({ declaredDeferrals: [{ pair: 'p', rule: 'ink', why }] }))).toEqual([]);
	});

	test('a declaration naming an unknown pair is a hard error', () => {
		const errs = validateMap(
			onePairMap({ declaredDeferrals: [{ pair: 'nope', rule: 'ink', why: 'FOLLOWUPS #99' }] }),
		);
		expect(errs.join('\n')).toContain('no pair with id "nope"');
	});

	test('a declaration naming an unknown rule is a hard error', () => {
		const errs = validateMap(
			onePairMap({ declaredDeferrals: [{ pair: 'p', rule: 'colour', why: 'FOLLOWUPS #99' }] }),
		);
		expect(errs.join('\n')).toContain('unknown rule "colour"');
	});

	test('declaring a rule the pair does not own is a hard error (it could never match)', () => {
		const errs = validateMap({
			pairs: [
				{ id: 'box', site: '.s', plugin: '.p', owns: ALL_RULES.filter((r: string) => r !== 'ink') },
				{ id: 'text', site: '.s2', plugin: '.p', owns: ['ink'] },
			],
			declaredDeferrals: [{ pair: 'box', rule: 'ink', why: 'FOLLOWUPS #99' }],
		});
		expect(errs.join('\n')).toContain('does not own rule "ink"');
	});
});

describe('parity compare — a stale baseline fails loudly with the human remedy', () => {
	test('a site selector missing from the baseline names `npm run parity:site`', () => {
		const errs = checkBaselineCoverage(inv('.s'), {
			pairs: [
				{ id: 'p', site: '.s', plugin: '.p' },
				{ id: 'q', site: '.brand-new', plugin: '.q' },
			],
		});
		expect(errs.join('\n')).toContain('STALE BASELINE');
		expect(errs.join('\n')).toContain('.brand-new');
		expect(errs.join('\n')).toContain('npm run parity:site');
	});

	test('a baseline covering every mapped selector is clean', () => {
		expect(checkBaselineCoverage(inv('.s'), { pairs: [{ id: 'p', site: '.s', plugin: '.p' }] })).toEqual([]);
	});
});

describe('the SHIPPED contract is itself valid', () => {
	const map = JSON.parse(fs.readFileSync(path.join(PARITY_DIR, 'selector-map.json'), 'utf8'));

	test('selector-map.json passes every structural check', () => {
		expect(validateMap(map)).toEqual([]);
	});

	test('the committed baseline covers every site selector the map names', () => {
		const site = JSON.parse(fs.readFileSync(path.join(PARITY_DIR, 'baseline', 'site-inventory.json'), 'utf8'));
		expect(checkBaselineCoverage(site, map)).toEqual([]);
	});

	test('every declared deferral cites its FOLLOWUPS number or ticket', () => {
		for (const d of map.declaredDeferrals) expect(d.why).toMatch(/(FOLLOWUPS #[1-9]\d*|SC-[1-9]\d*)/);
	});

	test('no shipped declaration names a material rule', () => {
		for (const d of map.declaredDeferrals) expect(NON_DECLARABLE_RULES).not.toContain(d.rule);
	});

	// Documented in README.md ("Declared deferrals") and the dse-verify skill. If this
	// number moves, the run either fixed a divergence (delete the entry) or grew a new one
	// (file a FOLLOWUPS item first) — it is never something to re-baseline quietly.
	// 2026-08-07 (SC-117 R1): 9 -> 8. `statblock-wrap:line-height` HEALED -- FOLLOWUPS #52's
	// one-selector fix (the statblock host joined the Plan 21 line-height group) closed the
	// divergence, `diff.mjs`'s anti-rot check reported the declaration as DEAD, and it was
	// deleted. That is the mechanism working end to end, not a re-baseline.
	// 2026-09-28 (SC-235, Scott's option-B ruling, comment 00d1a795, landed on develop ahead
	// of SC-232 — this branch rebased onto it): 8 -> 7. `section-tag:font-size`/
	// `:line-height`/`:letter-spacing` (was FOLLOWUPS #51) was site `.tag` at
	// 18px/30.6px/1.8px against the plugin's then-ambient 16px/27.2px/1.12px. This rule
	// compares computed style values only -- it cannot see the font face or whether small
	// caps are real glyphs or a browser synthesis. The site's Petrona has no smcp, so the
	// browser synthesizes small caps by shrinking capitals to 70%; the plugin's Source Serif
	// 4 Bold has real smcp glyphs, which render taller per unit font-size -- matching the
	// site's COMPUTED 18px would render the plugin's letters ~25% taller than the site's
	// despite equal computed values. Scott chose option B instead: font-size
	// `calc(var(--dse-fs-body) * 0.9375)` (15px) and letter-spacing `0.12em` (1.8px),
	// styles-source.css's Task-2 boxed-header rule ~8163 -- 15px of real smcp matches the
	// site's RENDERED letter height (8px of ink, both sides), a deliberate choice, not a
	// miss to close. `:letter-spacing` HEALS (0.12em at 15px computes to the site's own
	// 0.1em-at-18px 1.8px) and is not declared; `:font-size` and `:line-height` are declared
	// again, citing SC-235 and this rendered-height reasoning rather than FOLLOWUPS #51.
	// Net: 8 entries/16 rows -> 7 entries/14 rows.
	// 2026-09-25 (SC-232, rebased onto the SC-235 base above): 7 -> 15. SC-232 added four new
	// name-* pairs so the gate can see the card-head NAME's font-size/line-height for the
	// first time (no pair mapped .dse-head__primary--left before this ticket) — those two
	// rules pass cleanly with 0 new GAPs (against SC-235's now-7-entry base, not the old
	// FOLLOWUPS #51 8-entry one). Mapping the node also surfaces a real, PRE-EXISTING `ink`
	// divergence SC-232 never touches (color was never part of this ticket's rule table): the
	// site paints the generic name at the page's default body ink and the
	// ability/statblock/featureblock names at a dimmer accent, while the plugin paints all
	// four at one shared --dse-heading accent. 8 new scheme-scoped declarations (4 pairs x 2
	// schemes), filed under SC-368 (owner ruling, round 2 — SC-367 is sizes only,
	// crest/eyebrow/right-rail; this ink finding is a separate ticket).
	// 2026-09-25 (SC-232 round-3 fix, MEDIUM-1): 15 -> 17. Added `name-kit-signature`, the
	// kit's own inline signature ability (the ability-card family wearing the plugin's
	// nested sub-feature DOM shape, previously unmapped and silently falling through to
	// the generic rule at 27px instead of the site's 33.3px). font-size/line-height pass
	// with 0 new GAPs; the same SC-368 ink finding recurs on this node too (2 more
	// scheme-scoped rows).
	test('the declared set is exactly the documented 17 entries', () => {
		expect(
			map.declaredDeferrals.map(
				(d: { pair: string; rule: string; scheme?: string }) =>
					`${d.pair}:${d.rule}${d.scheme ? `[${d.scheme}]` : ''}`,
			),
		).toEqual([
			'pr-chars:ink',
			'section-tag:font-size',
			'section-tag:line-height',
			'statblock-wrap:margin-top',
			'statblock-wrap:margin-bottom',
			'featureblock-wrap:margin-top',
			'featureblock-wrap:margin-bottom',
			'name-generic:ink[dark]',
			'name-ability:ink[dark]',
			'name-statblock:ink[dark]',
			'name-featureblock:ink[dark]',
			'name-generic:ink[light]',
			'name-ability:ink[light]',
			'name-statblock:ink[light]',
			'name-featureblock:ink[light]',
			'name-kit-signature:ink[dark]',
			'name-kit-signature:ink[light]',
		]);
	});
});
