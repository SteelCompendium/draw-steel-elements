import { describe, test, expect } from '@jest/globals';
import fs from 'fs';
import path from 'path';

/**
 * SC-203 — the plugin-wide host re-grounding block (foot of styles-source.css).
 *
 * The BEHAVIOUR is gated by `assertBtnHostLeak` in visual-harness/shoot.mjs, which
 * injects Obsidian's real `button` rules over the whole gallery and fails if any
 * sampled property moves. That gate can only see the RESTING state, so it cannot
 * protect the one genuinely fragile thing about this block: it sits at (0,2,0), which
 * is the same specificity as three kit STATE rules that appear EARLIER in the file
 * (`.dse-collapse__header:hover`, `.dse-tabs__tab:hover`,
 * `.dse-tabs__tab[aria-selected='true']`). Source order would hand those ties to the
 * new block and silently kill a hover fill and the selected tab's accent bar.
 *
 * These are source-text contracts for the same reason the sibling suites are
 * (steelTypography / controlDensity / scaleRules): jsdom cascades no var(), computes
 * no calc(), and lays out nothing, so rule text is the only thing assertable here.
 * Comments are text, and the block's own prose names every selector below, so every
 * match runs against a comment-stripped copy.
 */

const rawCss = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'styles-source.css'), 'utf8');
/** Only the SC-203 block. The same anchor is used by the Controls font-family/font-size
 *  rules (~:5717/5738) with a BARE `.dse-btn` subject, and those are a different contract
 *  — a whole-file scan would drag them into the :where() assertion below. */
const blockStart = rawCss.indexOf('SC-203 — PLUGIN-WIDE HOST RE-GROUNDING');
const css = rawCss.slice(blockStart).replace(/\/\*[\s\S]*?\*\//g, '');
/** Whitespace-insensitive: the block wraps long selectors across lines. */
const flat = css.replace(/\s+/g, ' ');
const ANCHOR = ':is([data-dse-element], .dse-modal):not([data-dse-print="on"])';

test('the SC-203 block is still in the sheet', () => {
	expect(blockStart).toBeGreaterThan(0);
});

describe('SC-203 host re-grounding — the block exists and re-grounds what Obsidian sets', () => {
	test('the four button families get `height: auto` — never a pixel figure', () => {
		const m = flat.match(
			new RegExp(
				escape(ANCHOR) +
					' :where\\(\\.dse-btn, \\.dse-tabs__tab, \\.dse-collapse__header, \\.dse-pr__row\\) \\{([^}]*)\\}',
			),
		);
		expect(m).not.toBeNull();
		expect(m![1]).toContain('height: auto;');
		// A px height would freeze the box where the kit's `em` sizing tracks the user's
		// text/card-size prefs — the whole point of SC-189 round 4's `auto`.
		expect(m![1]).not.toMatch(/height:\s*\d/);
	});

	test('`white-space` is re-grounded to `inherit`, not `normal`', () => {
		// `white-space` is INHERITED and no UA rule sets it on <button>, so `normal`
		// would sever a real inheritance: `.dse-init__right` declares `nowrap` so the
		// roster's health readout cannot break mid-phrase, and `.dse-init__stamina`
		// inside it is a `.dse-btn`. Measured: writing `normal` made that one button
		// wrappable, which `inherit` does not.
		const m = flat.match(
			new RegExp(
				escape(ANCHOR) +
					' :where\\(\\.dse-btn, \\.dse-tabs__tab, \\.dse-collapse__header, \\.dse-pr__row\\) \\{([^}]*)\\}',
			),
		);
		expect(m).not.toBeNull();
		expect(m![1]).toContain('white-space: inherit;');
		expect(m![1]).not.toContain('white-space: normal;');
	});

	test('every re-grounding subject is wrapped in :where() — the specificity is the point', () => {
		// The block must stay at exactly the anchor's own (0,2,0): high enough to beat
		// Obsidian's `button` (0,0,1) and `button:not(.clickable-icon)` (0,1,1), low
		// enough that every component-level override in this sheet still wins.
		//
		// FIX ROUND 2 (SC-202 r3, scoped re-review LOW-B) — the scan regex requires a
		// SPACE right after the anchor text (`ANCHOR + ' ' + [^{]+ + '{'`), so two real
		// SC-202 r3 rules silently ESCAPE this invariant rather than satisfying it:
		//   1. `ANCHOR:not([data-dse-print="on"]) li > :is(ul, ol) { position: static; }`
		//      (styles-source.css's GROUP 6(c), the nested indentation-guide fix) — the
		//      anchor is immediately followed by a SECOND `:not(...)`, no space, so the
		//      regex never even sees it as a candidate.
		//   2. `ANCHOR { --indentation-guide-width: 0; }` (GROUP 6(d)) — the anchor is
		//      followed by a space then `{` with NOTHING between, so `[^{]+` (which
		//      requires at least one character) never matches at all.
		// Both are DELIBERATE: the doubled `:not()` genuinely climbs to (0,3,2) (needed to
		// beat Obsidian's own `.markdown-rendered.show-indentation-guide li > ul` at
		// (0,2,2) — a case `:where()`'s flat (0,2,0) cannot win, verified in
		// `listBlockquoteHostRegrounding.test.ts`'s own GROUP 6 specificity test), and the
		// bare-anchor rule is a custom-PROPERTY declaration, not a re-grounding subject at
		// all — there is no "subject" for it to wrap in `:where()`. Asserted explicitly
		// here (not merely left silent) so a FUTURE rule cannot slip past the same
		// text-shape accident and be mistaken for compliance.
		const anchored = [...flat.matchAll(new RegExp(escape(ANCHOR) + ' ([^{]+)\\{', 'g'))].map((x) =>
			x[1].trim(),
		);
		expect(anchored.length).toBeGreaterThanOrEqual(10);
		// SC-318 round 2 adds TWO MORE deliberate exception shapes (GROUP 1b/1d, the
		// "SC-202 r4 — HEADING + EMPHASIS + LINK HOST RE-GROUNDING" block's own foot),
		// same reasoning as the two documented above — each climbs specificity for a
		// real, needed reason, not by accident:
		//   3. `.dse-hero__name` (GROUP 1d) must OUTRANK the same-anchor `:where(h2)`
		//      GROUP 1 rule that precedes it in the file — at this invariant's own flat
		//      (0,2,0) the two would be a same-specificity TIE decided only by source
		//      order, exactly the fragile shape this test's own docstring warns against.
		//      The bare class selector lifts it to (0,3,0): unambiguous, order-independent.
		//   4. `:is(p, pre, table, ul, ol) + :where(hN)` ×6 (GROUP 1b, the adjacency
		//      margin-top bump — Obsidian's own "heading right after a block element"
		//      rule) must OUTRANK GROUP 1's own base per-level `margin-block` rule on
		//      `margin-block-start` alone, for the SAME reason: a flat (0,2,0) `:where()`
		//      wrap would tie the base rule instead of beating it. The extra
		//      `:is(p, pre, table, ul, ol)` compound (a real type-selector list, left
		//      OUTSIDE `:where()`) lifts it to (0,2,1).
		// Asserted explicitly (not merely excluded from the loop below) so both stay
		// proven exceptions, not a silent scope narrowing.
		const EXPECTED_EXCEPTIONS = new Set([
			'.dse-hero__name',
			...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((h) => `:is(p, pre, table, ul, ol) + :where(${h})`),
		]);
		const foundExceptions = new Set(anchored.filter((sel) => EXPECTED_EXCEPTIONS.has(sel)));
		expect([...foundExceptions].sort()).toEqual([...EXPECTED_EXCEPTIONS].sort());
		for (const sel of anchored) {
			if (EXPECTED_EXCEPTIONS.has(sel)) continue;
			expect(sel.startsWith(':where(')).toBe(true);
		}
	});

	test('SC-202 r3 GROUP 6(c)/(d): the two rules that deliberately escape the :where() invariant above are real, and exactly why', () => {
		// GROUP 6(c): doubled `:not([data-dse-print="on"])`, no space after the anchor —
		// specificity ANCHOR (0,2,0) + a second `:not()` (0,1,0) + `li` + `:is(ul, ol)`
		// (0,0,2) = (0,3,2), above Obsidian's own (0,2,2) ancestor.
		expect(flat).toContain(
			`${ANCHOR}:not([data-dse-print="on"]) li > :is(ul, ol) { position: static; }`,
		);
		// GROUP 6(d): a bare custom-property declaration directly on the anchor — no
		// selector subject exists to wrap in `:where()`.
		expect(flat).toContain(`${ANCHOR} { --indentation-guide-width: 0; }`);
	});
});

describe('SC-203 host re-grounding — the (0,2,0) state rules it must not beat', () => {
	test('the collapse header fill is guarded against its own :hover rule', () => {
		expect(flat).toContain(`${ANCHOR} :where(.dse-collapse__header:not(:hover)) { background-color: transparent; }`);
	});

	test('the tab fill is guarded against :hover AND the selected state', () => {
		expect(flat).toContain(
			`${ANCHOR} :where(.dse-tabs__tab:not(:hover):not([aria-selected='true'])) { background-color: var(--dse-surface); }`,
		);
	});

	test("the selected tab's accent bar is restated, not dropped", () => {
		// `box-shadow: none` in section B would otherwise erase it, so the tab is
		// excluded there and its own box-shadow is mirrored here.
		const m = flat.match(
			new RegExp(
				escape(ANCHOR) + " :where\\(\\.dse-tabs__tab\\[aria-selected='true'\\]:not\\(:hover\\)\\) \\{([^}]*)\\}",
			),
		);
		expect(m).not.toBeNull();
		expect(m![1]).toContain('box-shadow: inset 0 2px 0 0 var(--dse-accent);');
		expect(m![1]).toContain('background-color: var(--dse-surface-raised);');
	});

	test('the box-shadow reset excludes the selected tab', () => {
		const m = flat.match(new RegExp(escape(ANCHOR) + ' :where\\((.*?)\\) \\{ box-shadow: none; \\}'));
		expect(m).not.toBeNull();
		expect(m![1]).toContain(".dse-tabs__tab:not([aria-selected='true'])");
		// …and that the reset does reach the other four families. SC-338: `.dse-optchip`
		// joined this list so the host's `button:focus-visible` box-shadow ring never
		// stacks under the chip's own kit outline (~:14022) — (0,2,0) here beats the
		// host's (0,1,1) on both the rest AND focus-visible rules, and still loses
		// cleanly to the chip's own `[aria-pressed='true']` bevel at (0,4,0).
		for (const f of ['.dse-btn', '.dse-collapse__header', '.dse-pr__row', '.dse-optchip']) {
			expect(m![1]).toContain(f);
		}
	});
});

describe('SC-356 host re-grounding — the option chips (.dse-optchip), Scott\'s "A30" ruling', () => {
	// The BEHAVIOUR is gated by `assertModalBtnHostLeak` (visual-harness/shoot.mjs), which opens
	// every plugin modal and compares the chips with and without Obsidian's `button` rules. These
	// source-text contracts pin the three decisions that gate cannot see: the height FOLLOWS
	// Obsidian's control height (the gate only ever sees 30px), and the two (0,2,0) state rules
	// the block must not beat.
	const rule = (subject: string): string | null => {
		const m = flat.match(new RegExp(escape(ANCHOR) + ' :where\\(' + escape(subject) + '\\) \\{([^}]*)\\}'));
		return m ? m[1] : null;
	};

	test('the chip height follows Obsidian\'s control height, with a 30px fallback — never a bare pixel figure', () => {
		const body = rule('.dse-optchip');
		expect(body).not.toBeNull();
		// A bare `height: 30px` would pin a desktop figure and shrink every chip on a phone, where
		// Obsidian's own `button` height is the (taller) touch size.
		expect(body).toContain('height: var(--input-height, 30px);');
		expect(body).not.toMatch(/height:\s*\d/);
	});

	test('labels stay centred in that box (Obsidian\'s own display / alignment, restated)', () => {
		const body = rule('.dse-optchip');
		// `inline-flex`, Obsidian's own value (the block also overrides the icon choice's own
		// `inline-flex`, so it must not widen to `flex`): a chip in a non-flex parent stays inline.
		expect(body).toContain('display: inline-flex;');
		expect(body).not.toMatch(/display:\s*flex;/);
		expect(body).toContain('align-items: center;');
		expect(body).toContain('justify-content: center;');
	});

	test('the fill is the plugin surface and is guarded against the chip\'s own :hover rule', () => {
		const body = rule('.dse-optchip:not(:hover)');
		expect(body).not.toBeNull();
		expect(body).toContain('background-color: var(--dse-surface);');
	});

	test('the idle ink is the plugin muted ink and leaves the pressed chip and :hover alone', () => {
		const body = rule(".dse-optchip:not(:hover):not([aria-pressed='true'])");
		expect(body).not.toBeNull();
		expect(body).toContain('color: var(--dse-fg-muted);');
	});

	test('in-note negotiation chips (.dse-nt__chip also wears .dse-optchip) keep their own look: their rule is more specific and restates height, display, justify, ink and fill', () => {
		// The block is unscoped and its `[data-dse-element]` anchor reaches `.dse-nt__chip`, so what
		// keeps the in-note chips unchanged is `.dse-nt__chip`'s own restatement. It is nested in
		// `[data-dse-element="negotiation"] .dse-nt { … }`, i.e. (0,3,0), against the block's (0,2,0).
		const nestStart = rawCss.indexOf('[data-dse-element="negotiation"] .dse-nt {');
		expect(nestStart).toBeGreaterThan(0);
		const chipStart = rawCss.indexOf('\t.dse-nt__chip {', nestStart);
		expect(chipStart).toBeGreaterThan(nestStart);
		const chip = rawCss.slice(chipStart, rawCss.indexOf('}', chipStart)).replace(/\/\*[\s\S]*?\*\//g, '');
		for (const decl of [
			'display: inline-flex;',
			'justify-content: flex-start;',
			'height: auto;',
			'color: var(--dse-fg);',
			'background-color: var(--dse-surface);',
		]) {
			expect(chip).toContain(decl);
		}
		// …and the anchor of the SC-356 block really is (0,2,0): `:is([attr], .class)` takes its
		// highest argument (0,1,0), `:not([attr])` adds (0,1,0), `:where()` adds nothing.
		expect(ANCHOR).toBe(':is([data-dse-element], .dse-modal):not([data-dse-print="on"])');
	});

	test('the block never restates the pressed border / bevel or the focus ring', () => {
		// Those are the chip's own (0,3,0)+ rules (accent border, steel bevel, kit focus outline).
		for (const sel of ['.dse-optchip', '.dse-optchip:not(:hover)', ".dse-optchip:not(:hover):not([aria-pressed='true'])"]) {
			const body = rule(sel) ?? '';
			expect(body).not.toMatch(/border|outline|box-shadow|background-image/);
		}
	});
});

describe('SC-526 host re-grounding — the Recoveries popover buttons (.dse-stamina-rec__pop-btn / __pop-cb)', () => {
	// The BEHAVIOUR is gated by the button host-leak sweep once its mount opens the popover
	// (`staminaRecoveryPopover` on, real click on the hero's marker row). These source-text
	// contracts pin the decisions that gate cannot see: the height choice, the font, and the
	// two (0,2,0) rules the block must not beat.
	const POP = '.dse-stamina-rec__pop-btn, .dse-stamina-rec__pop-cb';
	const rule = (subject: string): string | null => {
		const m = flat.match(new RegExp(escape(ANCHOR) + ' :where\\(' + escape(subject) + '\\) \\{([^}]*)\\}'));
		return m ? m[1] : null;
	};

	test('the box: natural compact height, UA display and alignment restated over the host\'s', () => {
		const body = rule(POP);
		expect(body).not.toBeNull();
		expect(body).toContain('height: auto;');
		expect(body).toContain('display: inline-block;');
		expect(body).toContain('align-items: normal;');
		expect(body).toContain('justify-content: normal;');
	});

	test('the font is the card\'s family at the control-role size — never the UA default, never the `font` shorthand', () => {
		const body = rule(POP);
		expect(body).toContain('font-family: inherit;');
		expect(body).toContain('font-size: var(--dse-fs-control);');
		// `font:` would reset the authored `line-height: 1.2` and the Steel `font-weight: 700`.
		expect(body).not.toMatch(/(^|[;\s])font:/);
		expect(body).toContain('white-space: nowrap;');
	});

	test('the ink is the kit ink and leaves the disabled Catch breath to its own dim rule', () => {
		const body = rule('.dse-stamina-rec__pop-btn, .dse-stamina-rec__pop-cb:not([disabled])');
		expect(body).not.toBeNull();
		expect(body).toContain('color: var(--dse-fg);');
		// …and the authored disabled rule (SC-428) is still there to win for the disabled button.
		expect(rawCss).toContain('.dse-stamina-rec__pop-cb[disabled] {');
	});

	test('GH #211: on the Steel fill the - and + take the surface colour, not the kit ink', () => {
		// Anchored to the start of a rule: the one for both schemes, not a `body.theme-*` twin.
		const m = rawCss.replace(/\/\*[\s\S]*?\*\//g, '').match(/\}\s*\[data-dse-theme='steel'\]:not\(\[data-dse-print="on"\]\) \.dse-stamina-rec__pop-btn \{([^}]*)\}/);
		expect(m).not.toBeNull();
		expect(m![1]).toContain('background: var(--dse-metal-grad);');
		expect(m![1]).toMatch(/[;\s]color: var\(--dse-surface\);/);
	});

	test('box-shadow is reset by section B, and the keyboard ring joins the shared kit ring', () => {
		const m = flat.match(new RegExp(escape(ANCHOR) + ' :where\\((.*?)\\) \\{ box-shadow: none; \\}'));
		expect(m).not.toBeNull();
		for (const f of ['.dse-stamina-rec__pop-btn', '.dse-stamina-rec__pop-cb']) expect(m![1]).toContain(f);
		// The host also sets `outline: none`, so with its box-shadow ring reset the buttons would
		// have NO ring: they must be in the shared one-rule outline list (kit-index.test.ts allows one).
		const ring = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
		const ringRule = ring.match(/([^{}]*\.dse-stamina-rec__pop-btn:focus-visible[^{]*)\{([^}]*)\}/);
		expect(ringRule).not.toBeNull();
		expect(ringRule![1]).toContain('.dse-stamina-rec__pop-cb:focus-visible');
		expect(ringRule![2]).toContain('outline: 2px solid var(--dse-focus-ring);');
	});

	test('the block restates nothing the Steel skin or the legacy sizing owns', () => {
		for (const sel of [POP, '.dse-stamina-rec__pop-btn, .dse-stamina-rec__pop-cb:not([disabled])']) {
			const body = rule(sel) ?? '';
			// Steel skin (~:12807 / ~:12820): fill, border, radius, weight, caps. Legacy sizing: padding,
			// min-width, line-height. Disabled dimming: opacity, cursor.
			// Ink is not on the list: this block sets it, and Steel overrides it for the - / + (GH #211).
			expect(body).not.toMatch(/background|border|font-weight|font-variant|text-transform|letter-spacing|padding|min-width|line-height|opacity|cursor|box-shadow|outline/);
		}
	});
});

function escape(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
