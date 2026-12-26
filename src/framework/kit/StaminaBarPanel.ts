// D7 Task 1 (spec §2.1/§2.3) — StaminaBarPanel: the `.dse-stamina` render core lifted
// verbatim from stamina-bar/view.ts's private `renderBar`/`updateBarDisplay` (D2 §3.5),
// so the standalone StaminaBarView and a future hero-sheet StaminaPanel both build the
// identical bar off the same code. A thin function pair (not a HeroPanel subclass —
// the D7 spec is explicit about this: the standalone element already owns its own
// ElementView lifecycle; a HeroPanel wrapper would just be indirection).
//
// `updateStaminaBar` re-queries its four sub-elements from the bar root by class (no
// stored field references) so it stays a pure (root, values) -> void pair — the DOM
// identity is untouched either way (F1 §6 "explicit targeted update, no rebuild").
//
// SC-5 (D2 §5): the ONLY .style access is setProperty("--dse-*", …) — zero inline
// color, zero inline width.
import { setIcon, setTooltip } from 'obsidian';
import type { Component } from 'obsidian';
import { renderStaminaGauge, staminaState, updateStaminaGauge } from './staminaGauge';
import type { StaminaGaugeOptions } from './staminaGauge';
import { stampControl } from './controlId';

/** SC-393: the numbers a bar can draw. A non-finite one (NaN from a malformed `max_stamina`, or the `.nan` the old tracker bug wrote) is
 *  drawn as 0 and `known` is false: the bar then says NO state word, instead of "Steady" for a number that is not one.
 *  The exception is a non-finite max, whose TEXT is "?" (#181, `maxText`); its geometry is still 0. */
function sanitize(s: StaminaBarValues): { values: StaminaBarValues; known: boolean } {
	const finite = (n: number | undefined): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0);
	const ok = (n: number | undefined): boolean => n === undefined || (typeof n === 'number' && Number.isFinite(n));
	return {
		values: { current: finite(s.current), temp: finite(s.temp), max: finite(s.max) },
		known: ok(s.current) && ok(s.temp) && ok(s.max),
	};
}

/** #181: how a max is written. "?" when it is not a finite number (an unknown max is not 0); an absent one keeps writing 0. */
export function maxText(max: number | undefined): string {
	return max !== undefined && !Number.isFinite(max) ? '?' : String(max ?? 0);
}

/** The three numbers a stamina bar renders — deliberately NOT the `StaminaBar` model
 *  (kit stays decoupled from element-owned model shapes); callers map their model's
 *  `current_stamina`/`temp_stamina`/`max_stamina` (or hero equivalents) onto this. */
export interface StaminaBarValues {
	current: number;
	temp: number;
	max: number;
}

export interface StaminaBarRenderOptions {
	/** YAML/model `height` field (em units on the track); defaults to 1. */
	height?: number;
	/** `style: sheet` renders the "not implemented" notice instead of the bar. */
	style?: string;
	/** Whether the bar is interactive (F1 §4.4 canPersist). */
	canPersist: boolean;
	/** Click handler, registered via `owner.registerDomEvent` when canPersist. */
	onClick?: () => void;
	/** Component that owns the click listener's lifecycle. Required when canPersist
	 *  is true and onClick is supplied. */
	owner?: Component;
	/** Hover tooltip text applied when NOT canPersist (F1 §4.4 inert-but-visible). */
	readOnlyTooltip?: string;
	/** SC-408: `data-dse-control` id for the clickable bar (stamped only when it is clickable). */
	control?: string;
	/** SC-498: make the clickable bar a keyboard tab stop (Enter/Space open it like a click).
	 *  Default true. Only ever applies when the bar is clickable at all — a read-only bar, or one
	 *  with no handler, is never a tab stop. A caller that already offers its own keyboard route
	 *  to the same modal (the initiative tracker's real numeric button) passes false so a row does
	 *  not gain a second, duplicate stop. */
	keyboard?: boolean;
	/** SC-132: build the Steel cluster (default true). The modal previews mount their own
	 *  gauge directly and pass false — they are not the whole instrument. */
	cluster?: boolean;
	/** SC-183: options for the cluster's gauge. Defaults to `{ dyingZone: true }` (the
	 *  hero coordinate model every pre-SC-183 caller implicitly got). The initiative
	 *  tracker passes `{ dyingZone: false }` for creature bars (no negative range —
	 *  creatures die at 0) and `{ dyingZone: false, ticks }` for a squad's shared minion
	 *  pool (per-minion death graduations, the same ticks MinionStaminaPoolModal draws). */
	gauge?: StaminaGaugeOptions;
}

/** SC-498: the cue a screen reader gets on the keyboard bar (see `makeKeyboardOperable`). */
const KEYBOARD_HINT = 'Press Enter or Space to open the Stamina editor';

const SHEET_STYLE_NOTICE = 'Sheet style is not implemented, use default style';

/** Ports StaminaBar.vue's `calculatePercentFromStamina` 1:1, re-expressed against
 *  `max` rather than a `StaminaBar` model.
 *
 *  FOLLOWUPS #28 LOW: full-degrade (every ref fails, no authored `max_stamina`
 *  override) leaves `max=0`, so `totalStamina` is also 0 — the SFC's original
 *  division-by-zero would feed `NaN%` to a `--dse-*` CSS custom property (silently
 *  ignored by CSS, but not a defined value). Guard `totalStamina === 0` and return a
 *  defined 0% (empty bar) instead. */
function calculatePercentFromStamina(max: number, stamina: number, ignoreDying = false): number {
	const dyingStamina = Math.floor((max ?? 0) / 2);
	const totalStamina = (max ?? 0) + dyingStamina;
	if (totalStamina === 0) return 0;
	const absoluteStamina = ignoreDying ? stamina : stamina + dyingStamina;
	return (absoluteStamina / totalStamina) * 100;
}

/*  The [data-state] ladder (healthy | winded | dying) now lives in ./staminaGauge, so
    the cluster, the gauge and the modal previews cannot disagree about where "winded"
    starts. FOLLOWUPS #27a fix, preserved there verbatim: winded is "at half Stamina max
    OR BELOW" (reference/draw-steel-reference.md:274-278, "Stamina and Death" — cited as
    RR §8 by StaminaBar.isWinded's own comment) — an inclusive `<=`, matching the winded
    badge. It was a strict `<` before that fix, so the two indicators disagreed at
    exactly half stamina.                                                             */

/** Ports StaminaBar.vue's `overlayWidth` computed 1:1 (the dying/winded zone width). */
function overlayWidthPercent(s: StaminaBarValues): number {
	return calculatePercentFromStamina(s.max, Math.floor((s.max ?? 0) / 2), true);
}

/**
 * Renders the `.dse-stamina` bar into `root` (lifted verbatim from
 * StaminaBarView.renderBar, stamina-bar/view.ts:73). Returns the created `.dse-stamina`
 * element, or `null` when `opts.style === 'sheet'` (the notice is rendered instead and
 * there is no bar to return / update).
 */
export function renderStaminaBar(
	root: HTMLElement,
	s: StaminaBarValues,
	opts: StaminaBarRenderOptions,
): HTMLElement | null {
	if (opts.style === 'sheet') {
		root.createDiv({ cls: 'dse-stamina__notice', text: SHEET_STYLE_NOTICE });
		return null;
	}

	// Clickable (pointer cursor, ring subject) exactly when a click does something: a writable host
	// that also supplied the owner + handler. A writable bar with no handler is inert, and must not
	// look otherwise.
	const hasHandler = opts.canPersist && !!opts.owner && !!opts.onClick;
	const bar = root.createDiv({
		cls: hasHandler ? 'dse-stamina dse-stamina--clickable' : 'dse-stamina',
	});
	// Sanctioned --dse-* geometry (D2 §5): the height feeds the track height.
	bar.style.setProperty('--dse-bar-h', `${opts.height ?? 1}em`);

	const trackEl = bar.createDiv({ cls: 'dse-stamina__track' });
	trackEl.createDiv({ cls: 'dse-stamina__fill' });
	trackEl.createDiv({ cls: 'dse-stamina__temp' });
	const dying = trackEl.createDiv({ cls: 'dse-stamina__threshold dse-stamina__threshold--dying' });
	dying.createSpan({ cls: 'dse-stamina__pill', text: 'Dying' });
	const winded = trackEl.createDiv({ cls: 'dse-stamina__threshold dse-stamina__threshold--winded' });
	winded.createSpan({ cls: 'dse-stamina__pill', text: 'Winded' });
	const num = trackEl.createDiv({ cls: 'dse-stamina__num' });
	num.createSpan({ cls: 'dse-stamina__pill' });

	// SC-132: the Steel cluster. Built UNCONDITIONALLY and hidden by the base sheet —
	// the same convention kit/crest.ts uses, and the only correct one here: the theme is
	// a live CSS attribute (seams/theme.ts stamps `data-dse-theme`; nothing re-renders on
	// a theme switch), so a DOM that branched on the theme would be wrong the instant the
	// user flipped it. Legacy and print therefore keep the legacy track above, byte for
	// byte, and the Steel screen layer swaps which of the two is visible.
	if (opts.cluster !== false) buildCluster(bar, { dyingZone: true, ...opts.gauge });

	updateStaminaBar(bar, s);

	// F1 §4.4: canPersist === false renders read-only (visible but inert) instead of a
	// dead-end click.
	if (opts.canPersist) {
		if (opts.owner && opts.onClick) {
			const onBarClick = opts.onClick;
			opts.owner.registerDomEvent(bar, 'click', (evt: MouseEvent) => {
				// SC-492: the framework chrome panel (`.dse-chrome` — the Edit pencil,
				// collapse, pin…) is mounted inside this bar's cluster plate, so its clicks
				// bubble here. They belong to the chrome button alone. The event is NOT
				// stopped at the panel instead: document-level listeners (a popover's
				// click-outside close, Obsidian's own handlers) still need to see it.
				// Only a panel INSIDE this bar counts: a `.dse-chrome` further up the tree is some
				// other block's panel and must not swallow a click on the bar.
				const chrome = (evt.target as Element | null)?.closest?.('.dse-chrome');
				if (chrome && bar.contains(chrome)) return;
				onBarClick();
			});
			if (opts.keyboard !== false) makeKeyboardOperable(bar, s, opts.owner);
			stampControl(bar, opts.control);
		}
	} else if (opts.readOnlyTooltip !== undefined) {
		setTooltip(bar, opts.readOnlyTooltip);
	}

	return bar;
}

/** SC-498: the bar is operable from the keyboard — one tab stop, Enter or Space opens it.
 *
 *  Structure: the focusable thing is the `.dse-stamina` bar itself, and it cannot be
 *  `role="button"`. The framework chrome panel (the Edit pencil, collapse, pin) mounts INSIDE
 *  the bar's cluster plate, and ARIA makes a button's children presentational, which would
 *  delete those real buttons from the accessibility tree (the montage board's cells ruled the
 *  same way). The bar is a `role="group"` instead, named for what it does ("Edit Stamina: 31 of
 *  48", the action-then-value wording the montage cells and the initiative title use) and
 *  described with the key cue a button role would have given ("Press Enter or Space ..."): a
 *  group says nothing about being operable, and `aria-haspopup` is not allowed on it.
 *
 *  The key rule mirrors the click guard above: only a key pressed ON the bar itself counts.
 *  A key from a chrome button is that button's own — it is neither acted on nor swallowed, so
 *  the browser still turns it into the button's click.
 *
 *  SC-597: the key ACTIVATES the bar with a click (`bar.click()`), the way a browser turns Enter or Space on a real
 *  `<button>` into one, and the bar's own click listener above opens the modal. Calling the opener directly is not the
 *  same thing: in a hover preview, Obsidian marks the preview focused (so its hover timer stops closing it) only when a
 *  click goes through the preview, and with no click the preview, and the modal with it, closed about 300 ms after
 *  the key. A click also lets DseModal's SC-595 keymap re-push order itself after the preview's own (it arms from
 *  the opening click's window bubble phase). */
function makeKeyboardOperable(bar: HTMLElement, s: StaminaBarValues, owner: Component): void {
	bar.setAttribute('tabindex', '0');
	bar.setAttribute('role', 'group');
	bar.setAttribute('aria-description', KEYBOARD_HINT);
	updateBarLabel(bar, s);
	owner.registerDomEvent(bar, 'keydown', (evt: KeyboardEvent) => {
		if (evt.target !== bar) return;
		if (evt.key !== 'Enter' && evt.key !== ' ') return;
		// Not a shortcut, and not a held key: auto-repeat would otherwise re-fire into the modal.
		if (evt.ctrlKey || evt.metaKey || evt.altKey || evt.repeat || evt.defaultPrevented) return;
		evt.preventDefault(); // Space would otherwise scroll the page
		bar.click(); // SC-597: the click listener opens the modal; see the doc above
	});
}

/** The keyboard bar's accessible name, kept current by `updateStaminaBar`. Only the bars
 *  `makeKeyboardOperable` stamped carry a `tabindex`, so that attribute is the gate. */
function updateBarLabel(bar: HTMLElement, raw: StaminaBarValues): void {
	if (!bar.hasAttribute('tabindex')) return;
	const s = sanitize(raw).values;
	const temp = s.temp ?? 0;
	bar.setAttribute(
		'aria-label',
		`Edit Stamina: ${s.current ?? 0} of ${maxText(raw.max)}${temp > 0 ? `, ${temp} temporary` : ''}`,
	);
}

/**
 * Targeted DOM update (F1 §6 "explicit targeted update methods", no reactivity lib) —
 * lifted verbatim from StaminaBarView.updateBarDisplay (stamina-bar/view.ts:119):
 * re-expresses the SFC's barColor/overlayWidth/calculatePercentFromStamina computeds in
 * place, without rebuilding the DOM. `bar` is the element `renderStaminaBar` returned.
 */
export function updateStaminaBar(bar: HTMLElement, raw: StaminaBarValues): void {
	const { values: s, known } = sanitize(raw);
	const fillEl = bar.querySelector<HTMLElement>(':scope > .dse-stamina__track > .dse-stamina__fill');
	const tempEl = bar.querySelector<HTMLElement>(':scope > .dse-stamina__track > .dse-stamina__temp');
	const trackEl = bar.querySelector<HTMLElement>(':scope > .dse-stamina__track');
	const numPillEl = bar.querySelector<HTMLElement>(':scope > .dse-stamina__track > .dse-stamina__num > .dse-stamina__pill');
	if (!fillEl || !tempEl || !trackEl || !numPillEl) return;

	const current = s.current ?? 0;
	const temp = s.temp ?? 0;
	const max = s.max ?? 0;

	fillEl.style.setProperty('--dse-fill', `${calculatePercentFromStamina(max, current)}%`);
	fillEl.setAttribute('data-state', staminaState(s));
	tempEl.style.setProperty('--dse-temp-fill', `${calculatePercentFromStamina(max, temp, true)}%`);
	// ONE zone width on the track feeds both threshold regions and the numeric region
	// (inherited custom property).
	trackEl.style.setProperty('--dse-zone', `${overlayWidthPercent(s)}%`);

	// CB-17 fix (preserved from the pre-extraction code): explicit `> 0` check, not the
	// SFC's `?? 0 > 0` operator-precedence bug.
	numPillEl.setText(`(${current}/${maxText(raw.max)}${temp > 0 ? ' + ' + temp : ''})`);

	updateCluster(bar, s, known, maxText(raw.max));
	updateBarLabel(bar, raw);
}

/* ==================================================================== */
/*  SC-132 — the Steel stamina cluster                                   */
/* ==================================================================== */
/*
   Scott's layout, in his own words (Linear SC-132, comment 67763d6d):

     "Left-aligned crest which effectively splits all the space to the right of it into
      two rows. The bottom row is the stamina bar. The top row has all the other data —
      the winded/dying text is left-aligned in the top row … The current stamina (in
      larger font), max stamina, and the temp stamina chip are in the top row and
      right-aligned."

        ┌──────┬────────────────┬──────────────┐
        │      │ winded         │      11 / 30 │   row 1  (baseline-aligned)
        │crest ├────────────────┴──────────────┤
        │      │ ▓▓▓▓▓▓▓▓░░░░░░░░░░░░░░░░░░░░░ │   row 2  (the gauge)
        └──────┴───────────────────────────────┘

   All four boxes are DIRECT children of the cluster, because one grid has to contain
   both the crest (spanning two rows) and the gauge (row 2, spanning two columns). The
   design rounds needed a `display: contents` wrapper to express that against a fixed
   candidate DOM; production owns its own DOM and simply does not build the wrapper.

   THE CREST IS A LIVING ICON, not a live crest — Scott's own correction: "I do think the
   crest itself is stable (un-animated) and the icon itself gets the animation; otherwise
   its too noisy." The SILHOUETTE ladder below is the first channel (shield →
   shield-alert → skull) and is real before a single frame of animation, so motion is
   never the only thing saying the state.
*/

/** The state's silhouette. Three different shapes, so the ladder survives a grayscale
 *  glance and a colourblind one — hue is never the only channel (DESIGN.md; Scott is
 *  colourblind, disclosed on this very ticket). */
const STATE_ICON: Record<'healthy' | 'winded' | 'dying', string> = {
	healthy: 'shield',
	winded: 'shield-alert',
	dying: 'skull',
};

/** The state's word. "Steady" is built but never shown — the Steel layer hides the word
 *  at healthy, because a status that is always on stops being a status. */
const STATE_LABEL: Record<'healthy' | 'winded' | 'dying', string> = {
	healthy: 'Steady',
	winded: 'Winded',
	dying: 'Dying',
};

/** Builds the cluster into `bar`. Ornament (the crest) is aria-hidden; the numerals are
 *  ordinary text, so AT reads "Stamina 11 / 30 +4" without any ARIA of its own. */
function buildCluster(bar: HTMLElement, gaugeOpts: StaminaGaugeOptions): HTMLElement {
	const cluster = bar.createDiv({ cls: 'dse-stamina__cluster' });

	// Column 1, both rows. `.dse-crest` is the kit's own heraldic shield frame, so the
	// cluster inherits SC-130's shape and optical-centring machinery instead of growing
	// a second shield.
	const crest = cluster.createSpan({ cls: 'dse-crest dse-stamina__crest' });
	crest.setAttribute('aria-hidden', 'true');
	crest.createSpan({ cls: 'dse-crest__glyph dse-stamina__crest-glyph' });

	// Row 1 left: the label and the state word.
	const id = cluster.createDiv({ cls: 'dse-stamina__cid' });
	id.createSpan({ cls: 'dse-stamina__clabel', text: 'Stamina' });
	id.createSpan({ cls: 'dse-stamina__cstate' });

	// Row 1 right: the readout.
	const nums = cluster.createDiv({ cls: 'dse-stamina__cnums' });
	nums.createSpan({ cls: 'dse-stamina__ccur' });
	nums.createSpan({ cls: 'dse-stamina__cslash', text: '/' });
	nums.createSpan({ cls: 'dse-stamina__cmax' });
	nums.createSpan({ cls: 'dse-stamina__ctemp' });

	// Row 2: the gauge, full remaining width.
	renderStaminaGauge(cluster, gaugeOpts);
	return cluster;
}

/** Targeted refresh of the cluster (no rebuild). No-op when no cluster was built. */
function updateCluster(bar: HTMLElement, s: StaminaBarValues, known: boolean, shownMax: string): void {
	const cluster = bar.querySelector<HTMLElement>(':scope > .dse-stamina__cluster');
	if (!cluster) return;

	const current = s.current ?? 0;
	const temp = s.temp ?? 0;
	const state = staminaState(s);

	cluster.setAttribute('data-state', state);
	cluster.setAttribute('data-temp', temp > 0 ? 'on' : 'off');

	const glyph = cluster.querySelector<HTMLElement>('.dse-stamina__crest-glyph');
	// Guarded so a refresh that does not change the state does not tear down and rebuild
	// an SVG (and, with it, restart the breathing animation on every stamina tick).
	if (glyph && glyph.getAttribute('data-icon') !== STATE_ICON[state]) {
		glyph.setAttribute('data-icon', STATE_ICON[state]);
		glyph.empty();
		setIcon(glyph, STATE_ICON[state]);
	}
	cluster.querySelector<HTMLElement>('.dse-stamina__cstate')?.setText(known ? STATE_LABEL[state] : '');
	cluster.querySelector<HTMLElement>('.dse-stamina__ccur')?.setText(String(current));
	cluster.querySelector<HTMLElement>('.dse-stamina__cmax')?.setText(shownMax);
	const tempEl = cluster.querySelector<HTMLElement>('.dse-stamina__ctemp');
	if (tempEl) {
		tempEl.setText(temp > 0 ? `+${temp}` : '');
		// SC-196 round 3/4: the plate's purple border is otherwise the only signal that
		// "+N" means temporary Stamina (§4.7) — name it in words on hover, whenever the
		// badge is showing anything at all. Hover-only (MEDIUM-2's finding applies here
		// too, not just the roll rows): `tempEl` is a roleless <span>, so the aria-label
		// this also sets is name-prohibited (ARIA 1.2) and reaches no screen reader.
		if (temp > 0) setTooltip(tempEl, `Temporary Stamina: ${temp}`);
		else tempEl.removeAttribute('aria-label');
	}

	const gauge = cluster.querySelector<HTMLElement>(':scope > .dse-stamina__gauge');
	// SC-183: the gauge is self-describing — renderStaminaGauge stamps `data-zone="off"`
	// when built without the dying reserve, so a targeted update re-derives the SAME
	// geometry option from the DOM instead of threading render-time options through
	// `updateStaminaBar`'s pure (root, values) signature. (`ticks` never matter here:
	// they are placed at build and staminaGaugeGeometry does not read them.)
	if (gauge) updateStaminaGauge(gauge, s, { dyingZone: gauge.getAttribute('data-zone') !== 'off' });
}
