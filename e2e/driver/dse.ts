// SC-408 e2e driver: the ONLY module specs import (plus knownBug). Every action is real input -
// wdio element.click() / browser.keys() -> chromedriver -> CDP Input.* - never a synthetic
// el.click(), because the bug classes this layer exists for (SC-377's click shield, B7's
// blur-swallowed click) are invisible to synthetic events.
//
//   import { dse, knownBug } from '../../driver/dse';
//
// Importing this module registers the per-test machinery (see session.ts): recorder marks,
// the post-test invariants, failure artifacts and result tallying.
import { $, $$, browser, expect } from '@wdio/globals';
import { loadYaml } from './loadYaml';
import type { ChainablePromiseElement } from 'webdriverio';
import { fs, path } from './node';
import { closeEverything, closeModals, waitWriteIdle } from './cleanup';
import { diskData } from './settings';
import { CONFIG_DIR, E2E } from './env';
import { fencesOf } from './noteFences';
import { ev, REGISTRY, waitFor, waitForMenu } from './page';
import { eventsSince, mark } from './recorders';
import { readFixture, recordDrive, state } from './state';
import './session';

export { knownBug } from './knownBug';

type El = ChainablePromiseElement;

/**
 * How a spec names a control. A bare string is a stable `data-dse-control` id (stamped on the
 * kit factories; ids never depend on copy or classes) - the form every driven control uses,
 * because the exercised-set gate keys on ids. `{ css }` / `{ name }` remain for READING
 * incidental nodes (a label's text, a status badge); driving one is flagged by the gate.
 */
export type ControlRef = string | { css: string } | { name: string };

export interface ControlOptions {
	/** The n-th (0-based) match, for ids stamped on repeated nodes (`recov.marker`). */
	nth?: number;
}

export interface Scope {
	/** The scope's root element (block root, or the modal's dialog). */
	readonly root: El;
	/** A control inside this scope. Coverage is recorded when it is driven (click/type/press). */
	control(ref: ControlRef, opts?: ControlOptions): El;
}

/**
 * Obsidian's own chrome has no `data-dse-control`; the manifest still names these host controls
 * by id and the driver resolves them from Obsidian's selectors. (`.modal-header-button` is the
 * 1.14 close X, `.modal-close-button` the older one.) The backdrop is a sibling of the dialog,
 * so host ids resolve page-wide, except through a modal scope (`scopeOf(root, true)`), which resolves
 * them inside its own `.modal-container`.
 */
const HOST_CONTROLS: Record<string, string> = {
	'modal.close': '.modal-container .modal-close-button, .modal-container .modal-header-button',
	'modal.backdrop': '.modal-container .modal-bg',
	// SC-439: the negotiation's Reset items are nodes of Obsidian's native Menu, outside the card; focus stays on the options button while the menu's
	// own Scope takes ArrowDown / Enter, so a key for it is `aimedAt` (the same case as the modal X).
	'negotiation.menu.reset': '.menu [data-dse-control="negotiation.menu.reset"]',
	'negotiation.menu.reset-argument': '.menu [data-dse-control="negotiation.menu.reset-argument"]', // GH #21, the menu's second item
};

const READING = '.workspace-leaf.mod-active .markdown-reading-view';
const LIVE_PREVIEW = '.workspace-leaf.mod-active .markdown-source-view';
/** The view `block()` looks in: where `openNote` last opened the note (SC-455). */
const viewSelector = (): string => (state.viewMode === 'live-preview' ? LIVE_PREVIEW : READING);
const controlLabels = new WeakMap<object, string>();
/** A fence of a note a `block()` scope was taken from (SC-435). */
interface BlockRef {
	elementId: string;
	n: number;
	rel: string;
}
/** Elements handed out by a `block()` scope -> the block they live in (see `scopeOf`, `markEdited`). */
const blockOf = new WeakMap<object, BlockRef>();

export function selectorOf(ref: ControlRef): string {
	if (typeof ref === 'string') return HOST_CONTROLS[ref] ?? `[data-dse-control="${ref}"]`;
	if ('css' in ref) return ref.css;
	return `[aria-label="${ref.name}"]`;
}
const labelOfRef = (ref: ControlRef): string =>
	typeof ref === 'string' ? ref : 'css' in ref ? `css:${ref.css}` : `name:${ref.name}`;

function pick(from: { $(sel: string): El; $$(sel: string): unknown }, ref: ControlRef, opts?: ControlOptions): El {
	const sel = selectorOf(ref);
	const el = opts?.nth !== undefined ? ((from.$$(sel) as El[])[opts.nth]) : from.$(sel);
	controlLabels.set(el, labelOfRef(ref));
	return el;
}

/** The host selectors relative to ONE `.modal-container` (the X and the backdrop are both inside it). */
const withinContainer = (sel: string): string => sel.replace(/\.modal-container /g, '');

/**
 * `isModal`: the root is a modal's dialog element. Its host ids (Obsidian's own X / backdrop) then
 * resolve inside ITS `.modal-container` only (SC-432): with a confirmation open over the stamina
 * modal, `dialog.control('modal.close')` must hit the confirmation's X, not the one underneath.
 * Other scopes (a block, a toast) keep the page-wide lookup.
 */
function scopeOf(root: El, isModal = false, owner?: BlockRef): Scope {
	// SC-435 (R2 LOW-1): an element handed out by a block's scope remembers its block, so a click / type / press on
	// it (and only that) declares the block as edited. Reading it (text, attribute, state) declares nothing.
	const tag = (el: El): El => {
		if (owner) blockOf.set(el, owner);
		return el;
	};
	tag(root);
	return {
		root,
		control(ref, opts) {
			// Host ids (Obsidian's own X / backdrop) live outside the dialog element, in its container.
			if (typeof ref === 'string' && HOST_CONTROLS[ref]) {
				if (isModal) {
					const container = root.parentElement();
					return tag(pick({ $: (sel) => container.$(withinContainer(sel)), $$: (sel) => container.$$(withinContainer(sel)) }, ref, opts));
				}
				return tag(pick({ $: (sel) => $(sel), $$: (sel) => $$(sel) }, ref, opts));
			}
			return tag(pick(root, ref, opts));
		},
	};
}

/** `ds-stamina-bar` / `stamina-bar` / `ds-stamina` all name the same element. */
const ELEMENT_ALIASES: Record<string, string> = { stam: 'stamina-bar', stamina: 'stamina-bar' };
function elementIdOf(lang: string): string {
	const bare = lang.replace(/^ds-/, '');
	return ELEMENT_ALIASES[bare] ?? bare;
}

/** What each modal kind must contain, so `modal('stamina-edit')` cannot match some other modal. */
const MODAL_KINDS: Record<string, string> = {
	'stamina-edit': '.dse-sedit__row',
	conditions: '.dse-condal__addwrap',
	// SC-435: the minion squad's stamina pool modal (it has no `.dse-sedit__row`, so match its own stepper).
	'minion-pool': '[data-dse-control="pool.stamina.input"]',
	// SC-432: the small confirmation OVER the stamina modal (two .dse-modal are open at once then).
	'free-heal-confirm': '[data-dse-control="sedit.free-heal.confirm"]',
	// SC-500: initiative's "Reset encounter state" confirmation.
	'reset-encounter': '[data-dse-control="init.reset-encounter.confirm"]',
	// SC-393: initiative's "Set max Stamina" prompt, opened from a "Stamina not set" row.
	'set-max-stamina': '[data-dse-control="init.setmax.confirm"]',
	// SC-438: the montage tracker's modals (SC-690 added Remove a hero), each matched by one of its own control ids.
	'montage-log': '[data-dse-control="montage.log.submit"]',
	'montage-add-hero': '[data-dse-control="montage.add-hero.submit"]',
	'montage-remove-hero': '[data-dse-control="montage.remove-hero.submit"]',
	'montage-limits': '[data-dse-control="montage.limits.save"]',
};

// ------------------------------------------------------------------------- note + blocks

/** Every file of the shipped fixture vault outside `.obsidian`, as { vault path: text }. */
function fixtureFiles(): Record<string, string> {
	const out: Record<string, string> = {};
	const walk = (dir: string): void => {
		for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, e.name);
			if (e.isDirectory()) {
				if (e.name !== CONFIG_DIR) walk(full);
			} else out[path.relative(E2E.fixtureVault, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
		}
	};
	walk(E2E.fixtureVault);
	return out;
}

/**
 * Put every vault note back to fixture state, through Obsidian's own vault API (so its caches
 * and views see ordinary `modify` events): rewrite changed notes, recreate missing ones, delete
 * strays. Deliberately not wdio-obsidian-service's resetVault, which needs Node >= 20.12.
 */
async function resetFixtures(): Promise<void> {
	await ev(`(async () => {
		const fixtures = ${JSON.stringify(fixtureFiles())};
		for (const [rel, text] of Object.entries(fixtures)) {
			const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
			if (dir && !app.vault.getAbstractFileByPath(dir)) await app.vault.createFolder(dir);
			const f = app.vault.getAbstractFileByPath(rel);
			if (!f) await app.vault.create(rel, text);
			else if ((await app.vault.read(f)) !== text) await app.vault.modify(f, text);
		}
		for (const f of app.vault.getFiles()) if (!(f.path in fixtures)) await app.vault.delete(f);
	})()`);
}

/** GH #200: which creature a tracker has open is session state, not note content, so putting the fixtures back does not reset it.
 *  Drops the plugin's whole session store. `openNote` does it for `Initiative/` notes; a spec that draws a tracker another way (the
 *  pinned sidebar) calls it itself. */
async function forgetSession(): Promise<void> {
	await ev(`app.plugins.plugins['draw-steel-elements'].frameworkV2.services.session.clear()`);
}

/** Obsidian's own Reading view / editing toggle on the open note (`markdown:toggle-preview`): the same tab, which keeps the other
 *  mode's cards alive. `block()` looks in the new mode afterwards. Waits until it shows a `lang` card and the plugin is write-idle. */
async function toggleMode(lang: string): Promise<void> {
	await ev(`(() => { app.commands.executeCommandById('markdown:toggle-preview'); return true; })()`);
	state.viewMode = state.viewMode === 'reading' ? 'live-preview' : 'reading';
	const card = `${viewSelector()} [data-dse-element="${elementIdOf(lang)}"]`;
	await waitFor(`Array.from(document.querySelectorAll(${JSON.stringify(card)})).some((e) => e.offsetParent !== null)`, `the ${lang} card after the mode toggle`);
	await waitWriteIdle();
}

/**
 * Reset the vault to fixture state, close anything a previous test left behind, open `rel` in
 * Reading view (or, with `{ mode: 'live-preview' }`, in Live Preview with the cursor parked on
 * line 0 so every callout is drawn rather than shown as source) and wait until its DSE blocks
 * are mounted and the plugin is write-idle. Marks the recorders just before the open, so errors
 * while rendering the note are caught too.
 */
// (The wait below also accepts "every root has a live registry entry": an embedded note's blocks belong to the EMBEDDED
// file (`host.sourcePath`), so counting entries by the opened path alone never sees them.)
async function openNote(rel: string, opts: { mode?: 'reading' | 'live-preview'; errorCard?: boolean } = {}): Promise<void> {
	const mode = opts.mode ?? 'reading';
	const errorCard = opts.errorCard === true;
	await closeEverything();
	await resetFixtures();
	if (rel.startsWith('Initiative/')) await forgetSession();
	state.touched.add(rel);
	state.currentNote = rel;
	state.viewMode = mode;
	state.mark = await mark();
	const viewState = mode === 'reading' ? "{ mode: 'preview' }" : "{ mode: 'source', source: false }";
	await ev(`(async () => {
		const leaf = app.workspace.getLeaf('tab');
		await leaf.setViewState({ type: 'markdown', state: { file: ${JSON.stringify(rel)}, ...${viewState} }, active: true });
		app.workspace.setActiveLeaf(leaf, { focus: true });
	})()`);
	const scope = mode === 'reading' ? '.markdown-reading-view' : '.markdown-source-view';
	await waitFor(
		`(() => {
			const view = app.workspace.getMostRecentLeaf()?.view;
			if (!view || view.file?.path !== ${JSON.stringify(rel)} || !view.containerEl) return false;
			// SC-638: with the errorCard option the note is EXPECTED to draw an error card (a block whose parse refused it, stamped data-dse-error-stage). It is
			// drawn but never mounted, so it has no registry entry by design. Without the option an error card is not a drawn block (a test that
			// forgot it times out here instead of passing on a broken card).
			const roots = Array.from(view.containerEl.querySelectorAll('${scope} [data-dse-element]')).filter((r) => r.isConnected && !r.parentElement.closest('[data-dse-element]') && !(${errorCard} && r.hasAttribute('data-dse-error-stage')));
			const cards = ${errorCard} ? view.containerEl.querySelectorAll('${scope} [data-dse-element][data-dse-error-stage]').length : 0;
			const mine = ${REGISTRY}.liveEntries().filter((e) => e.host.sourcePath === ${JSON.stringify(rel)} && e.root.isConnected);
			const all = ${REGISTRY}.liveEntries();
			return roots.length + cards > 0 && (mine.length >= roots.length || roots.every((r) => all.some((e) => e.root === r)));
		})()`,
		`${rel} to render its blocks in ${mode === 'reading' ? 'Reading view' : 'Live Preview'}`,
	);
	if (mode === 'live-preview') await ev(`app.workspace.getMostRecentLeaf().view.editor.setCursor({ line: 0, ch: 0 })`);
	await waitWriteIdle();
}

/** Record that fence of `rel` (default: the open note) as a block the test edits (see `markEdited`; the review R1 L-3 invariant). */
function declareTarget(elementId: string, n: number, rel = state.currentNote): void {
	if (!rel) return;
	let seen = -1;
	fencesOf(readFixture(rel)).forEach((f, i) => {
		if (elementIdOf(f.lang) !== elementId) return;
		seen++;
		if (seen === n) {
			if (!state.targets.has(rel)) state.targets.set(rel, new Set());
			state.targets.get(rel)!.add(i);
		}
	});
}

/** A real input (click, type, press, dblclick) on an element inside a `block()` scope: that block is now one the test edits. */
function markEdited(el: El): void {
	const b = blockOf.get(el);
	if (b) declareTarget(b.elementId, b.n, b.rel);
}

/** The fence indexes of `rel` the test has declared it edits so far (read-only; for the driver's own self-test). */
const editedFences = (rel: string): number[] => [...(state.targets.get(rel) ?? [])].sort((a, b) => a - b);

/**
 * A note that EMBEDS another (`![[Other]]`) renders the other note's blocks, and a write from one of them lands in the OTHER file.
 * Declare which of its blocks the test edits (and that the note is checked at all), the way a click inside a `block()` does for the opened note.
 */
function embeddedTarget(rel: string, lang: string, n = 0): void {
	state.touched.add(rel);
	declareTarget(elementIdOf(lang), n, rel);
}

/**
 * The n-th (0-based) block of `lang` in the visible view (Reading view, or Live Preview when `openNote` was told so).
 * Taking the scope declares nothing (SC-435, SC-408 R2 LOW-1): only a click / type / dblclick / press on one of its
 * elements marks the block as edited, so a test that merely reads a block cannot hide a stray write to it.
 */
function block(lang: string, n = 0): Scope {
	return scopeOf($$(`${viewSelector()} [data-dse-element="${elementIdOf(lang)}"]`)[n], false, {
		elementId: elementIdOf(lang),
		n,
		rel: state.currentNote,
	});
}

/** The single open DSE modal of `kind` (matched by what it contains, so a confirmation open over
 *  the stamina modal does not make `modal('stamina-edit')` ambiguous). Fails if none opens, or if
 *  more than one of that kind is open. */
async function modal(kind: keyof typeof MODAL_KINDS  ): Promise<Scope> {
	const must = MODAL_KINDS[kind];
	if (!must) throw new Error(`unknown modal kind "${kind}" (known: ${Object.keys(MODAL_KINDS).join(', ')})`);
	const css = `.modal-container .dse-modal:has(${must})`;
	await browser.waitUntil(async () => (await $$(css).length) > 0, {
		timeout: 8000,
		interval: 40,
		timeoutMsg: `no ${kind} modal opened`,
	});
	const count = await $$(css).length;
	if (count !== 1) throw new Error(`expected exactly one open ${kind} modal, found ${count}`);
	return scopeOf($(css), true);
}

/** The newest Notice (toast) on screen, as a scope: an older one still fading out can never be
 *  the match. Click controls inside it with `{ stable: true }` - toasts slide in. */
function toast(): Scope {
	return scopeOf($('.notice-container .notice:last-child'));
}

/** Resolve a control reference outside any scope (page-wide). */
function control(ref: ControlRef, opts?: ControlOptions): El {
	return pick({ $: (sel) => $(sel), $$: (sel) => $$(sel) }, ref, opts);
}

// ------------------------------------------------------------------------------ input

const labelOf = (el: El): string => controlLabels.get(el) ?? `selector:${String((el as unknown as { selector: unknown }).selector)}`;

/** --slow=<ms>: outline the target and hold so a human watching a headed run can follow. */
async function beforeAction(el: El): Promise<void> {
	if (!E2E.slowMs) return;
	try {
		const e = await el.getElement();
		await browser.execute('arguments[0].style.outline = "2px solid #ff3d9a"; arguments[0].style.outlineOffset = "2px";', e);
		await browser.pause(E2E.slowMs);
		await browser.execute('arguments[0].style.outline = ""; arguments[0].style.outlineOffset = "";', e);
	} catch {
		/* cosmetic only */
	}
}

/** Where on the element a click lands: its centre (default, which is usually a label span),
 *  or `inset` px in from its left edge at mid-height - the control's OWN surface (its padding),
 *  which is where a disabled button's own events (and S1's B7) live. */
export interface ClickOptions {
	inset?: number;
	/** Wait until the element's rect has stopped moving (toasts slide in) before pressing. */
	stable?: boolean;
}

/** Wait until `el`'s bounding rect is identical on three consecutive reads (about 100 ms). */
async function waitStable(el: El): Promise<void> {
	const e = await el.getElement();
	let last = '';
	let same = 0;
	await browser.waitUntil(
		async () => {
			const now: string = await browser.execute<string, [typeof e]>(
				'const r = arguments[0].getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10)).join(",");',
				e,
			);
			same = now === last ? same + 1 : 0;
			last = now;
			return same >= 2;
		},
		{ timeout: 3000, interval: 50, timeoutMsg: 'the control never stopped moving' },
	);
}

/** Click through the CDP mouse path (pseudo-elements, odd hit areas). */
async function cdpClick(el: El, opts: ClickOptions): Promise<void> {
	const e = await el.getElement();
	const loc = await e.getLocation();
	const size = await e.getSize();
	const x = opts.inset !== undefined ? loc.x + opts.inset : loc.x + size.width / 2;
	const y = loc.y + size.height / 2;
	const base = { x, y, button: 'left', clickCount: 1 };
	await browser.sendCommandAndGetResult('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
	await browser.sendCommandAndGetResult('Input.dispatchMouseEvent', { type: 'mousePressed', buttons: 1, ...base });
	await browser.sendCommandAndGetResult('Input.dispatchMouseEvent', { type: 'mouseReleased', buttons: 0, ...base });
}

/**
 * Real pointer click (wdio element.click: scroll into view, hit-test, press/release).
 * "element click intercepted" is a genuine finding (something covers the control) and is
 * never papered over; only a non-interactable-geometry error falls back to the CDP path.
 * `{ inset }` clicks the control's own edge, not its label.
 */
async function click(el: El, opts: ClickOptions = {}): Promise<void> {
	markEdited(el);
	await el.waitForDisplayed({ timeout: 8000 });
	// SC-440: obsidian greys out a dependent settings row with `is-disabled` on the (still enabled) checkbox label: for a SETTINGS control that is a
	// disabled click too. Scoped to `settings.*` ids on purpose: other surfaces' labels carry the class (negotiation's modifier labels) and their
	// manifests declare their own kinds.
	const greyedSettingsRow = labelOf(el).startsWith('settings.') && /\bis-disabled\b/.test((await el.getAttribute('class')) ?? '');
	const enabled = (await el.isEnabled()) && !greyedSettingsRow;
	await beforeAction(el);
	if (opts.stable) await waitStable(el);
	try {
		if (opts.inset !== undefined) {
			const size = await el.getSize();
			await el.click({ x: Math.round(opts.inset - size.width / 2), y: 0 });
		} else await el.click();
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		if (/intercepted/i.test(msg) || !/not interactable|out of bounds/i.test(msg)) throw e;
		await cdpClick(el, opts);
	}
	// Recorded only once the click really happened: a click that throws drives nothing.
	recordDrive(labelOf(el), enabled ? 'click' : 'click-disabled');
}

/**
 * Real key events into a field: pointer-click to focus it (as a user would), select-all when
 * `replace`, else caret to the end, then type. Does NOT blur - focus stays in the field, which
 * is exactly the state S1's B7 / the blur-commit scenarios need.
 */
async function type(el: El, text: string, opts: { replace?: boolean } = {}): Promise<void> {
	markEdited(el);
	await el.waitForDisplayed({ timeout: 8000 });
	await beforeAction(el);
	await el.click();
	await browser.keys(opts.replace ? ['Control', 'a'] : ['End']);
	await browser.keys(text.split(''));
	recordDrive(labelOf(el), 'type');
}

/** Real pointer move onto the centre of `el` (no click, nothing recorded): reveals hover-only chrome, such as an
 *  element's chrome panel (opacity 0 until the pointer is over the element), the way a user would before pressing it. */
async function hover(el: El): Promise<void> {
	await el.waitForDisplayed({ timeout: 8000 });
	await el.moveTo();
}

/** Real double-click (two press/release pairs, so the browser fires `dblclick`). */
async function dblclick(el: El): Promise<void> {
	markEdited(el);
	await el.waitForDisplayed({ timeout: 8000 });
	await beforeAction(el);
	await el.doubleClick();
	recordDrive(labelOf(el), 'dblclick');
}

/**
 * Move focus off `el` the way a user does: a real click on neutral modal chrome (the title).
 * This is the "click away" half of the blur-commit scenarios (S1 S03/S14); `awayTarget` names another neutral
 * node to click when there is no modal (SC-437). Recorded as kind
 * `blur` on the control being left.
 */
async function blur(el: El, awayTarget?: El): Promise<void> {
	// "Blur" of a control that was never focused would record a pair nothing exercised.
	if (!(await hasFocusWithin(el))) throw new Error(`blur(${labelOf(el)}): the control does not have focus, so there is nothing to blur`);
	// SC-437: outside a modal (the tracker's title editor) the caller names the neutral spot to click: `awayTarget`.
	const away = awayTarget ?? $('.modal-container .dse-modal__title');
	await away.waitForDisplayed({ timeout: 8000 });
	await away.click();
	recordDrive(labelOf(el), 'blur');
}

/** Is `document.activeElement` the element or inside it? */
async function hasFocusWithin(el: El): Promise<boolean> {
	return Boolean(await browser.execute('return arguments[0].contains(document.activeElement);', await el.getElement()));
}

/**
 * Move keyboard focus onto `el` with real Tab presses (at most `max`), the way a keyboard user
 * gets there. Fails if it is not reached. Records no coverage (it drives no control).
 */
async function tabTo(el: El, max = 10): Promise<void> {
	const target = await el.getElement();
	for (let i = 0; i < max; i++) {
		const hit = await browser.execute('return document.activeElement === arguments[0];', target);
		if (hit) return;
		await browser.keys('Tab');
	}
	if (!(await browser.execute('return document.activeElement === arguments[0];', target))) {
		throw new Error(`Tab did not reach the control within ${max} presses`);
	}
}

/**
 * Give `el` keyboard focus by script (`focus({ focusVisible: true })`, so the ring shows), then check it holds it. For Live Preview, where a real
 * Tab from the editor would indent the note (a write) instead of reaching a widget (SC-602). `press` still refuses a control that lacks focus, so
 * the key is real and credited as usual. Records no coverage (it drives no control).
 */
async function focusByScript(el: El): Promise<void> {
	const held = await browser.execute('arguments[0].focus({ focusVisible: true }); return document.activeElement === arguments[0];', await el.getElement());
	if (!held) throw new Error(`focusByScript(${labelOf(el)}): the control did not take focus`);
}

/**
 * A host control the key is "aimed at" without it holding focus: Obsidian's own X / backdrop
 * (`modal.close`), which Escape reaches through the modal's Scope while focus is in a field.
 * Explicit, so a DSE control id can never be credited for a key that went somewhere else.
 */
export interface AimedAt {
	readonly aimedAt: string;
}
const AIMED = new WeakSet<object>(); // brand: `in` on a wdio element proxy is not trustworthy
const aimedAt = (hostId: keyof typeof HOST_CONTROLS  ): AimedAt => {
	if (!HOST_CONTROLS[hostId]) throw new Error(`aimedAt("${hostId}"): only host ids (${Object.keys(HOST_CONTROLS).join(', ')}) can be aimed at without focus`);
	const pseudo: AimedAt = { aimedAt: hostId };
	AIMED.add(pseudo);
	return pseudo;
};

/**
 * A key or chord ("Escape", "Enter", "Control+a") to whatever has focus. `target` is the control
 * the keystroke is for: a DSE control must actually hold focus (the press is refused otherwise,
 * so `press:Enter` on a control is only ever credited when that control was the key's recipient);
 * a host control needs an explicit `dse.aimedAt('modal.close')`. No target = the page.
 */
async function press(key: string, target?: El | AimedAt): Promise<void> {
	let label = '(page)';
	if (target && AIMED.has(target)) label = (target as AimedAt).aimedAt;
	else if (target) {
		const el = target as El;
		label = labelOf(el);
		if (HOST_CONTROLS[label]) throw new Error(`press(${key}, ${label}): host controls never hold focus; use dse.aimedAt('${label}')`);
		if (!(await hasFocusWithin(el))) throw new Error(`press(${key}, ${label}): the control does not have focus (focus is on ${await focusedControl()})`);
		markEdited(el);
		await beforeAction(el);
	}
	await browser.keys(key.includes('+') && key.length > 1 ? key.split('+') : key);
	recordDrive(label, `press:${key}`);
}

// -------------------------------------------------------------------------- write checks

/** Wait until the plugin is write-idle (no debounced or in-flight persist). */
const settle = (): Promise<void> => waitWriteIdle();

/** Page-side escape hatch for assertions the helpers do not cover (focus, hit-testing, counts). */
const page = <T = unknown>(expr: string): Promise<T> => ev<T>(expr);

/** The `data-dse-control` id of the focused element (or of its nearest ancestor that has one). */
const focusedControl = (): Promise<string | null> =>
	ev<string | null>(`document.activeElement?.closest('[data-dse-control]')?.getAttribute('data-dse-control') ?? null`);

/**
 * Edit a note from OUTSIDE the plugin (another process / sync tool / the user in another pane):
 * a plain vault.process, no DSE write path involved. `fnBody` is a page-side expression of `c`
 * (the note text), e.g. `c.replace('current_stamina: 15', 'current_stamina: 3')`.
 */
async function externalEdit(rel: string, fnBody: string): Promise<void> {
	state.exempt.add(rel); // the test edits this note itself, so its fences may legitimately differ
	await ev(`(async () => { await app.vault.process(app.vault.getAbstractFileByPath(${JSON.stringify(rel)}), (c) => ${fnBody}); })()`);
}

/** Current text of a note (through the vault). */
const noteText = (rel: string): Promise<string> =>
	ev<string>(`app.vault.read(app.vault.getAbstractFileByPath(${JSON.stringify(rel)}))`);

/**
 * Put DSE preference overrides in force (`{}` = the shipped defaults). Prefs are read from
 * data.json at plugin load, so this writes them there and reloads the plugin. Pair it with an
 * `after(() => dse.setPrefs({}))` in the spec so a failure cannot leak the override; reopen
 * notes (`openNote`) after calling it. `{ experimental: true }` also turns the experimental switch on (the
 * Pin / Unpin items exist only with it, SC-406); the shipped default is off, so pair it with the same `after`.
 */
async function setPrefs(prefs: Record<string, unknown>, opts: { experimental?: boolean } = {}): Promise<void> {
	const data: Record<string, unknown> = {};
	if (Object.keys(prefs).length) data.prefs = prefs;
	if (opts.experimental) data.experimental = true;
	await closeEverything();
	// The previous scenario's preference change is saved on a 250 ms debounce, and disabling the plugin below flushes that pending save: it would
	// land AFTER the `saveData` here and put the old preferences back (measured 3 of 3: a flip in the settings window, then `setPrefs({})`).
	// So the pending save goes first, and we wait until data.json on disk equals what the plugin holds, as `diskData` does; a bare `flush()` would
	// leave two writes of the file in flight with no order between them.
	await diskData();
	await ev(`(async () => {
		const id = 'draw-steel-elements';
		const p = app.plugins.plugins[id];
		await p.saveData(${JSON.stringify(data)});
		await app.plugins.disablePlugin(id);
		await app.plugins.enablePlugin(id);
		while (!(app.plugins.plugins[id] && app.plugins.plugins[id].viewRegistry)) await new Promise((r) => setTimeout(r, 25));
		return true;
	})()`);
}

const modsFor = (rel: string, since: number): Promise<number> =>
	ev<number>(`__dse.mods.filter((m) => m.n > ${since} && m.path === ${JSON.stringify(rel)}).length`);

/**
 * Run `action`, resolve when the note's vault `modify` fires (no sleeps), then wait for the
 * plugin to go write-idle and return how many writes landed - so "exactly one write" is a
 * real assertion, not a guess.
 */
async function waitForWrite(rel: string, action: () => Promise<unknown>): Promise<{ count: number }> {
	const m = await mark();
	await action();
	await browser.waitUntil(async () => (await modsFor(rel, m)) >= 1, {
		timeout: 8000,
		interval: 40,
		timeoutMsg: `no write to ${rel} after the action`,
	});
	await waitWriteIdle();
	return { count: await modsFor(rel, m) };
}

/** Run `action`, wait until the plugin is write-idle (debounce settled, nothing in flight),
 *  then fail if the note was written at all. */
async function expectNoWrite(rel: string, action: () => Promise<unknown>): Promise<void> {
	const m = await mark();
	await action();
	await waitWriteIdle();
	const n = await modsFor(rel, m);
	if (n !== 0) {
		const ev0 = await eventsSince(m);
		throw new Error(`expected no write to ${rel}, saw ${n} (${JSON.stringify(ev0.mods)})`);
	}
}

// ----------------------------------------------------------------------- note assertions

/** Read the note through the vault, take the n-th fence of `lang`, parse it as YAML (a fence inside
 *  a callout / blockquote is read without its `> ` prefix, SC-455). */
async function readBlock(rel: string, lang: string, n: number): Promise<unknown> {
	const text = await ev<string>(`app.vault.read(app.vault.getAbstractFileByPath(${JSON.stringify(rel)}))`);
	// SC-456: the product's fence grammar (``` / ~~~, any info string, a space before the type) via noteFences.
	const fence = fencesOf(text).filter((f) => f.lang === lang)[n];
	if (fence) return loadYaml(fence.body.join('\n'));
	throw new Error(`${rel} has no ${n + 1}-th \`\`\`${lang} block`);
}

function expectNoteBlock(rel: string, lang: string, n = 0) {
	return {
		/** Deep-subset match of the parsed block (jest toMatchObject semantics). */
		async toMatchObject(expected: Record<string, unknown>): Promise<void> {
			expect(await readBlock(rel, lang, n)).toMatchObject(expected);
		},
		/** Exact deep equality of the parsed block. */
		async toEqual(expected: unknown): Promise<void> {
			expect(await readBlock(rel, lang, n)).toEqual(expected);
		},
		/** The parsed block, for assertions the helpers above do not cover. */
		value: () => readBlock(rel, lang, n),
	};
}

export const dse = {
	openNote,
	block,
	embeddedTarget,
	forgetSession,
	toggleMode,
	editedFences,
	modal,
	toast,
	control,
	click,
	hover,
	type,
	dblclick,
	blur,
	press,
	aimedAt,
	tabTo,
	focusByScript,
	settle,
	page,
	waitFor,
	waitForMenu,
	focusedControl,
	externalEdit,
	noteText,
	setPrefs,
	waitForWrite,
	expectNoWrite,
	expectNoteBlock,
	closeModals,
};
