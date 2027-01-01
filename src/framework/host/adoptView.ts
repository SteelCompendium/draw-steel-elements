// SC-340 §6.2 — adopt: re-point the writer's host at the new section and move the view's
// root into the new (still detached, B6) `el` SYNCHRONOUSLY, so Obsidian measures and
// inserts the section with its real content (the spike's wait-for-insert variant stalled at
// its backstop in 2/71 adoptions). Obsidian takes the section out of the document during
// its render (B7/B11), so a focused input blurs and every scroll container goes back to 0;
// focus and caret are restored once `el` is inserted, scroll offsets once the root is back in
// the document. Popout-safe: both wait on a document read BEFORE the move, not on `el`'s
// (focus: the FOCUSED element's own, FocusState.doc — fix round 1, M-5; scroll: the root's).
import type { MarkdownPostProcessorContext } from 'obsidian';
import type { ViewRegistry, ViewRegistryEntry } from './viewRegistry';

export interface FocusState {
	el: HTMLElement;
	start: number | null;
	end: number | null;
	/** Fix round 1 (M-5): the focused element's OWN document, captured BEFORE the section
	 *  moves — used (not `el`'s, resolved only once the move is already in flight) to decide
	 *  which document's body to observe and which document's activeElement to read. */
	doc: Document;
	/** SC-428 review M2: did the element show its focus ring (`:focus-visible`)? A mouse-set
	 *  focus (no ring) must come back without one, a keyboard one with it. */
	visible: boolean;
}

/** The focused element inside `root` (and its text selection), or null. */
export function captureFocus(root: HTMLElement): FocusState | null {
	const doc = root.ownerDocument;
	const active = doc.activeElement as HTMLElement | null;
	if (!active || !root.contains(active)) return null;
	let start: number | null = null;
	let end: number | null = null;
	try {
		start = (active as HTMLInputElement).selectionStart ?? null;
		end = (active as HTMLInputElement).selectionEnd ?? null;
	} catch {
		// number/checkbox inputs throw on selectionStart: focus only
	}
	let visible = true;
	try {
		visible = active.matches(':focus-visible');
	} catch {
		// an engine without :focus-visible: keep the old behaviour (plain focus())
	}
	return { el: active, start, end, doc, visible };
}

/** A scrolled element and its offsets. */
export interface ScrollState {
	el: Element;
	left: number;
	top: number;
}
/** Offsets not put back yet, by root: a root moved again before its section arrived reads 0 everywhere. */
const pendingScroll = new WeakMap<HTMLElement, ScrollState[]>();

/**
 * GH #191: every scrolled element in `root`. A scroll container loses its offset when it leaves the document, with no `scroll` event
 * and no ResizeObserver callback, so this is read before the move.
 */
export function captureScroll(root: HTMLElement): ScrollState[] {
	if (!root.isConnected) return pendingScroll.get(root) ?? [];
	return [root, ...Array.from(root.querySelectorAll('*'))]
		.map((el) => ({ el, left: el.scrollLeft, top: el.scrollTop }))
		.filter(({ left, top }) => left !== 0 || top !== 0);
}

/**
 * Put `state`'s offsets back once `root` is in the document (before it is painted). It waits for
 * `root`, not for the section it was moved into: when it was moved on since, that section may be inserted without it.
 */
export function restoreScrollWhenConnected(root: HTMLElement, doc: Document, state: ScrollState[]): void {
	if (state.length === 0) {
		pendingScroll.delete(root);
		return;
	}
	pendingScroll.set(root, state);
	whenConnected(root, doc, () => {
		if (!pendingScroll.delete(root)) return; // the wait of another move has put them back
		for (const { el: scrolled, left, top } of state) {
			scrolled.scrollLeft = left;
			scrolled.scrollTop = top;
		}
	});
}

/** Run `then` once `el` is in the document, now if it is; give up after `timeoutMs`. `doc`: the one whose body `el` is to arrive in. */
function whenConnected(el: HTMLElement, doc: Document, then: () => void, timeoutMs = 5000): void {
	const win = doc.defaultView;
	if (el.isConnected || !win) {
		then();
		return;
	}
	const observer = new win.MutationObserver(() => {
		if (!el.isConnected) return;
		observer.disconnect();
		win.clearTimeout(timer);
		then();
	});
	observer.observe(doc.body, { childList: true, subtree: true });
	const timer = win.setTimeout(() => {
		observer.disconnect();
		// Fix round 1 (M-5): a last direct check before giving up — if `el` is connected but
		// the observer (watching `doc`'s body) never fired, this is the only remaining chance.
		if (el.isConnected) then();
	}, timeoutMs);
}

/** Refocus `state.el` (and its caret) once `el` is in the document; give up after `timeoutMs`. */
export function restoreFocusWhenConnected(el: HTMLElement, state: FocusState, timeoutMs = 5000): void {
	const doc = state.doc;
	const restore = (): void => {
		if (!state.el.isConnected || doc.activeElement === state.el) return;
		// Fix round 1 (M-5): a real move measures ~41 ms between blur and reinsertion — long
		// enough for the user to click into a DIFFERENT control in the meantime. Only take
		// focus back when nothing else has claimed it (activeElement is body, or null in some
		// embedding contexts); never fight the user for it.
		if (doc.activeElement !== doc.body && doc.activeElement !== null) return;
		// `focusVisible` (Chromium 124+) restores the ring state; older engines ignore the key.
		const focusOptions: FocusOptions & { focusVisible: boolean } = { preventScroll: true, focusVisible: state.visible };
		state.el.focus(focusOptions);
		if (state.start !== null) {
			try {
				(state.el as HTMLInputElement).setSelectionRange(state.start, state.end ?? state.start);
			} catch {
				// not a text control
			}
		}
	};
	whenConnected(el, doc, restore, timeoutMs);
}

/** The marker `adoptView` stamps on `entry.root` for the duration of the DOM move (fix
 *  round 1, I-1). A stepper (or any other commit-on-blur control) uses `closest()` to
 *  find it — see stepper.ts's blur handler. */
export const MOVING_ATTR = 'data-dse-moving';

/** Keeps the chrome panel of an adopted root revealed until the next `mousemove` or `mouseover` (the reveal rule in styles-source.css). */
export const CHROME_HOLD_ATTR = 'data-dse-chrome-hold';

/** Ends a hold that no pointer event ended (a root that never comes back into the document, say). */
export const CHROME_HOLD_BACKSTOP_MS = 10_000;

/** Where the pointer was last seen, in viewport coordinates. */
export interface PointerAt {
	x: number;
	y: number;
}
interface Hold {
	end: () => void;
	/** Is the panel there to be revealed? */
	drawn: () => boolean;
	at: PointerAt | null;
}
/** The running holds. */
const chromeHolds = new Map<HTMLElement, Hold>();

/** Is a hovering pointer on `root`? A running hold says yes too: no mouse event has ended it, so the pointer is taken not to have left. */
export function isUnderPointer(root: HTMLElement): boolean {
	const win = root.ownerDocument.defaultView;
	// Touch: `:hover` stays on whatever was tapped last, so a tap on + must not hold the panel up.
	if (!win || typeof win.matchMedia !== 'function' || !win.matchMedia('(hover: hover)').matches) return false;
	// Qualified: a popout window's document is in quirks mode, where a bare `:hover` matches links only.
	return chromeHolds.has(root) || root.matches('[data-dse-element]:hover');
}

/**
 * GitHub #332 / #334: keep `root`'s chrome panel revealed across the move. A moved element loses `:hover` until the pointer
 * comes back onto it, and the panel is drawn OUTSIDE the card's box and is click-through until the card is hovered: a pointer
 * resting on the pencil could never bring it back, and a click there went to the text behind. The first `mousemove` or
 * `mouseover` after the root is back in the document hands over to the real `:hover`. `mouseover` as well, because scrolling
 * moves the card from under a still pointer and fires no `mousemove`, while the browser's own re-hover after the redraw does
 * fire `mouseover`. A Live Preview pane rebuilds the card instead of moving it: `livePreviewChromeHold.ts` puts the same
 * hold on the new root.
 *
 * `doc` is the document the root was in BEFORE the move (a popout's, perhaps), as in FocusState.
 *
 * `drawn`: a rebuilt card has no panel until it has mounted. Nothing is revealed before that, so a mouse event then ends nothing: it
 * only says where the pointer is (`at`, which the caller may already know), and `settleChromeHold` judges that.
 */
export function holdChromeReveal(root: HTMLElement, doc: Document, drawn: () => boolean = () => true, at: PointerAt | null = null): void {
	endChromeHold(root);
	const win = doc.defaultView;
	if (!win) return;
	const end = (): void => {
		doc.removeEventListener('mousemove', onMouse, true);
		doc.removeEventListener('mouseover', onMouse, true);
		doc.documentElement.removeEventListener('mouseleave', end);
		win.clearTimeout(timer);
		chromeHolds.delete(root);
		root.removeAttribute(CHROME_HOLD_ATTR);
	};
	const hold: Hold = { end, drawn, at };
	const onMouse = (e: MouseEvent): void => {
		if (!drawn()) hold.at = { x: e.clientX, y: e.clientY };
		else if (root.isConnected) end();
	};
	doc.addEventListener('mousemove', onMouse, true);
	doc.addEventListener('mouseover', onMouse, true);
	doc.documentElement.addEventListener('mouseleave', end); // the pointer left the window
	const timer = win.setTimeout(end, CHROME_HOLD_BACKSTOP_MS);
	chromeHolds.set(root, hold);
	root.setAttribute(CHROME_HOLD_ATTR, '');
}

/** End `root`'s hold now, if it has one (its listeners and its timer go with it). Returns where it last saw the pointer. */
export function endChromeHold(root: HTMLElement): PointerAt | null {
	const hold = chromeHolds.get(root);
	hold?.end();
	return hold?.at ?? null;
}

/**
 * A rebuilt card has mounted, or failed to: its hold stays only if it has its panel and the pointer, where it was last seen, is on
 * the card. Never seen: no mouse event since the old card was under it.
 */
export function settleChromeHold(root: HTMLElement): void {
	const hold = chromeHolds.get(root);
	if (!hold) return;
	if (hold.drawn()) {
		if (!hold.at) return;
		const under = root.ownerDocument.elementFromPoint(hold.at.x, hold.at.y);
		if (under && root.contains(under)) return;
	}
	hold.end();
}

/** Plugin unload: no hold leaves its listeners or its timer behind. */
export function endAllChromeHolds(): void {
	for (const hold of Array.from(chromeHolds.values())) hold.end();
}

/**
 * Adopt `entry`'s live view into the new section `el`. Always ends the claim.
 *
 * Fix round 1 (I-1): a real-Chromium probe (headless 149) showed `blur`/`change`/
 * `focusout` fire SYNCHRONOUSLY during `appendChild` itself — while the moved node is
 * STILL CONNECTED, before it is actually detached and reinserted — not after, as jsdom's
 * behavior (and the original `!el.isConnected` guard) assumed. `el.isConnected` alone
 * therefore never catches the adoption blur in a real browser. `entry.root` is marked
 * `data-dse-moving` for the exact duration of the `appendChild` call (order-independent:
 * it covers the move whichever side of it a listener happens to fire on), so a listener
 * can tell "fired because of this move" apart from a genuine user blur regardless of
 * `isConnected`.
 */
export function adoptView(
	registry: ViewRegistry,
	entry: ViewRegistryEntry,
	el: HTMLElement,
	ctx: MarkdownPostProcessorContext,
): void {
	try {
		entry.host.rebind(el, ctx);
		const focus = captureFocus(entry.root);
		const doc = entry.root.ownerDocument;
		const underPointer = isUnderPointer(entry.root);
		const scroll = captureScroll(entry.root);
		entry.root.setAttribute(MOVING_ATTR, '');
		try {
			el.appendChild(entry.root);
		} finally {
			entry.root.removeAttribute(MOVING_ATTR);
		}
		if (underPointer) holdChromeReveal(entry.root, doc);
		restoreScrollWhenConnected(entry.root, doc, scroll);
		if (focus) restoreFocusWhenConnected(el, focus);
	} finally {
		registry.finishClaim(entry);
	}
}
