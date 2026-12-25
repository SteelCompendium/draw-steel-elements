// GitHub #334 — keep the menu panel shown under a resting pointer across a card's OWN save in Live Preview.
//
// Read `livePreviewFocusCarry.ts`'s header first: same capture point, same reasons. A Live Preview pane does not move the card into the
// redrawn section (as `adoptView` does in Reading view): it builds a NEW root. The panel is drawn outside the card's box and is
// click-through until the card is hovered, so a pointer resting on the pencil cannot get it back. This carries one fact, "the pointer
// was on this card", to the new root, which then gets the hold `adoptView` uses (`data-dse-chrome-hold`).
//
// CAPTURE: `carryOwnSaveChromeHold`, from `beforeRelease` (and a CodeMirror `setViewData` update, for an identical twin): the old root
// is in `.cm-content`, has a fresh own-write ticket and is under a hovering pointer. Keyed by the written block, scoped to the pane or
// embed, one-shot, gone after the state carry's TTL.
//
// CLAIM: `takeChromeHold`, by the pipeline for the next mount, BEFORE `view.mount`, so the panel is revealed as soon as it exists.
//
// HAS THE POINTER LEFT? A moving pointer may be moving ON the pencil, and a hold dropped for that could never be had again. So until
// the new card has its panel, a mouse event only records where the pointer is (a wheel turn, or leaving the window, still drops the
// carry), and the pipeline's `settleChromeHold` hit-tests that point once the card has mounted. Chromium's own `mouseover` for the
// redraw lands at no fixed moment of this (measured, 1.15.1: before the claim for a card that reads other notes, before the panel, or
// after it). From then on the first mouse event ends the hold, as for a moved card.
import { ViewPlugin } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { endChromeHold, holdChromeReveal, isUnderPointer } from './adoptView';
import type { PointerAt } from './adoptView';
import { writtenBlockKey } from './livePreviewFocusCarry';
import { CARRY_TTL_MS } from './livePreviewStateCarry';
import { CLAIM_WINDOW_MS } from './viewRegistry';
import type { ClaimTicket, ViewRegistry, ViewRegistryEntry } from './viewRegistry';

interface Carry {
	/** The pane (or embed) the old root sat in: only a mount in the same one may take it (the same note in two panes). */
	scope: Element | null;
	/** Where the pointer was last seen since the capture. */
	at: PointerAt | null;
	/** Removes the listeners that watch the pointer until the claim, and the timer. */
	stop: () => void;
}
const carries = new Map<string, Carry>();

/** Tickets already looked at: one own write is judged once (the twin's editor update, then its later release). */
const used = new WeakSet<ClaimTicket>();

const LEAF = '.workspace-leaf';
const EMBED = '.internal-embed, .markdown-embed';
/** The copy a root belongs to: the innermost embed around it, else its pane (as in livePreviewStateCarry.ts). */
const scopeOf = (el: Element): Element | null => el.closest(EMBED) ?? el.closest(LEAF);

function drop(key: string): void {
	carries.get(key)?.stop();
	carries.delete(key);
}

/** Arm a hold for the redraw if `entry`'s own save is what is being redrawn in Live Preview under the pointer. Exported for jest. */
export function carryOwnSaveChromeHold(entry: ViewRegistryEntry, now = Date.now()): boolean {
	const root = entry.root;
	if (!root.isConnected || !root.closest('.cm-content')) return false;
	const fresh = entry.tickets.filter((t) => now - t.at < CLAIM_WINDOW_MS && !used.has(t));
	if (fresh.length === 0) return false;
	for (const t of entry.tickets) used.add(t);
	const key = writtenBlockKey(entry);
	drop(key);
	const doc = root.ownerDocument;
	const win = doc.defaultView;
	if (!win || !isUnderPointer(root)) return false;
	// A hold this card still had (a second write): the old root is going, and what it saw of the pointer goes on.
	const carry: Carry = { scope: scopeOf(root), at: endChromeHold(root), stop: () => undefined };
	const seen = (e: MouseEvent): void => {
		carry.at = { x: e.clientX, y: e.clientY };
	};
	const gone = (): void => drop(key);
	doc.addEventListener('mousemove', seen, true);
	doc.addEventListener('mouseover', seen, true);
	doc.addEventListener('wheel', gone, { capture: true, passive: true });
	doc.documentElement.addEventListener('mouseleave', gone);
	const timer = win.setTimeout(gone, CARRY_TTL_MS); // a redraw that never mounts must not leave its listeners
	carry.stop = () => {
		doc.removeEventListener('mousemove', seen, true);
		doc.removeEventListener('mouseover', seen, true);
		doc.removeEventListener('wheel', gone, true);
		doc.documentElement.removeEventListener('mouseleave', gone);
		win.clearTimeout(timer);
	};
	carries.set(key, carry);
	return true;
}

/** Does `root` have its own menu panel in it (not only one of a card nested inside it)? */
const hasOwnPanel = (root: HTMLElement): boolean =>
	Array.from(root.querySelectorAll('.dse-chrome')).some((panel) => panel.closest('[data-dse-element]') === root);

/**
 * The pipeline's claim: call it BEFORE `view.mount`. Puts the hold on `root` when it is the one (in the document, in a CodeMirror
 * editor, the same block, the same pane / embed) and takes the carry (one-shot). Returns whether it did.
 */
export function takeChromeHold(blockKey: () => string, root: HTMLElement): boolean {
	if (carries.size === 0 || !root.isConnected || !root.closest('.cm-content')) return false;
	const key = blockKey();
	const c = carries.get(key);
	if (!c) return false;
	if (c.scope && scopeOf(root) !== c.scope) return false;
	drop(key);
	holdChromeReveal(root, root.ownerDocument, () => hasOwnPanel(root), c.at);
	return true;
}

/** The identical-twin hand-off (see livePreviewFocusCarry.ts): called from the editor's update. Exported for jest. */
export function onEditorUpdateChromeHold(u: Pick<ViewUpdate, 'docChanged' | 'view' | 'transactions'>, registry: ViewRegistry): void {
	if (!u.docChanged) return;
	if (!u.transactions.filter((tr) => tr.docChanged).every((tr) => tr.isUserEvent('set'))) return; // only Obsidian's setViewData
	try {
		for (const entry of registry.liveEntries()) if (!entry.released && u.view.dom.contains(entry.root)) carryOwnSaveChromeHold(entry);
	} catch (err) {
		console.warn('[DSE] Live Preview menu hold failed', err);
	}
}

/** The CodeMirror extension. Pass to `plugin.registerEditorExtension`. */
export function livePreviewChromeHoldExtension(registry: ViewRegistry): Extension {
	return ViewPlugin.define(() => ({ update: (u: ViewUpdate) => onEditorUpdateChromeHold(u, registry) }));
}

/** Forget every carry: plugin unload (registerFrameworkElements) and jest. */
export function clearCarriedChromeHolds(): void {
	for (const key of Array.from(carries.keys())) drop(key);
}
