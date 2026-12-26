// GitHub #342 / #368 - deliver a press (mouse, or Space) whose card was redrawn between its down and its up.
//
// Chromium drops the press's click target when that node leaves the document, even for an instant: the release then sends no `click`, or (when the
// old node is back in the page, on another block or in a re-inserted section) one on the nearest common ancestor, outside every card. A save's redraw
// does exactly that: Reading view, embeds and hover previews MOVE the card (adoptView.ts), Live Preview draws a new one, and with identical blocks
// either surface can hand the pressed node to a twin, still connected.
//
// So: at a primary mouse press on an owned card, remember which block and which control was pressed, and watch whether the pressed node is taken out of
// the document. At the release, when it was and the browser sent no click into a card, find the same block's card again and, if the same control of it is
// under the pointer, dispatch one click to it. Everything else (released elsewhere, another control there now, the block gone, two candidates): no click.
// Cards nest (a card inside a card's text): the outer root's click shield (pipeline.ts) stops the press there, so only the outermost card tracks it.
//
// Space (#368) is the same loss: the browser clicks a button, summary, checkbox or radio when Space comes UP, only on the node that took the key down
// (Enter clicks at the key down and is not affected). Same tracker, with focus in place of the hit test: the same control of the redrawn card has
// it, or nothing does (the redraw dropped it). The press is over, with no click, when focus goes anywhere else, another key goes down, the pointer is
// pressed or the window loses focus. The added click is `el.click()`, which reads as a keyboard press (`detail` 0), as the browser's own would.
import type { ViewRegistryEntry } from './viewRegistry';
import type { DrawnPosition } from './ReadingModeBlockHost';
import { CHROME_HOLD_ATTR } from './adoptView';
import { CONTROL_ATTR } from '../kit/controlId';

/** How long after the release the redrawn card is waited for (it may be out of the document, or not built yet, when the button comes up). */
export const REDRAW_WAIT_MS = 500;

const ROOT = '[data-dse-element]';
const EMBED = '.internal-embed, .markdown-embed';
const CONTROL = `button, a, input, select, textarea, label, summary, [role], [tabindex], [${CONTROL_ATTR}]`;
/** What must read the same for a control to be the same one. Not `aria-controls`: it names a region by an id that is new at every mount
 *  (kit/collapsible.ts, kit/tabs.ts), so a collapse header or a tab on a card drawn anew would never match. */
const SIGNATURE = /^(aria-(?!controls)|data-dse-|role$|href$)/;
/** #368: the controls the BROWSER clicks when Space comes up. What has a key handler of its own acts at the key down (and prevents its default). */
const SPACE_CLICKS = 'button, summary, input[type="checkbox"], input[type="radio"]';
/** #368: a key that goes down on its own with nothing to do with the press. */
const MODIFIER_KEY = /^(Shift|Control|Alt|AltGraph|Meta|CapsLock)$/;

const scopeOf = (el: Element): Element | null => el.closest(EMBED) ?? el.closest('.workspace-leaf') ?? el.closest('.popover');
/**
 * What the card shows, and what is filled into its boxes (`draftsOf`). A card with no edit of its own on the way is compared with its bare numbers masked: another pane's + on the same counter changes
 * the number, not which counter it is. A card that has one is compared exactly: when its save's redraw overtakes a later edit, the card drawn first shows
 * the block BEFORE that edit, and a click on it would write over the edit; the redraw that follows shows it.
 */
function shownOn(root: HTMLElement, exact: boolean): string {
	if (exact) return [root.textContent ?? '', ...Array.from(root.querySelectorAll('input'), (i) => i.value), draftsOf(root)].join('\n');
	// Only a text run that is nothing but a number is a value; a number beside a word, a symbol or a # is a name ("Goblin 2", "🐉 2", "Ogre #2") and
	// must read the same. What this cannot tell apart: rows named by nothing but a number (punctuation aside) that carry no key below (hero rows named
	// "1" and "2"), and rows that read and are keyed exactly alike.
	const runs: string[] = [];
	const walk = root.ownerDocument.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
	for (let n = walk.nextNode(); n; n = walk.nextNode()) {
		const run = n.nodeValue ?? '';
		runs.push(/[\p{L}\p{So}#]/u.test(run) ? run : run.replace(/\d+/g, '0'));
	}
	return [...runs, draftsOf(root)].join('\n');
}

/**
 * What the user typed or ticked in the card that no write carries (the party's "Victories to award", the project's roll form): a card drawn anew has these
 * boxes filled in again (draftBoxes.ts) or, when it cannot, as they start, and the pressed button would act on that. A stepper's box is left out: it shows a value of the note, which another pane may change.
 */
function draftsOf(root: HTMLElement): string {
	return Array.from(root.querySelectorAll<HTMLInputElement>('input, textarea'), (i) => (i.closest('.dse-stepper') ? '' : `${i.checked} ${i.value}`)).join('\n');
}

/**
 * The rows and cells `el` sits in, by the key each one carries: the tracker's creature instance (detail row, roster cell) and captain badge, the montage's
 * hero, round and cell. Controls repeated per row often read the same in every one ("Remove condition: Grabbed"), so the text alone cannot say which row.
 */
const ROW_KEY = /^data-(detail-key|instance-key|captain-for|hero|round|dse-focus-at)$/;
function rowOf(el: Element, root: HTMLElement): string {
	const keys: string[] = [];
	for (let n: Element | null = el; n && n !== root; n = n.parentElement) for (const a of Array.from(n.attributes)) if (ROW_KEY.test(a.name)) keys.push(`${a.name}=${a.value}`);
	return keys.join('\n');
}

function controlOf(el: Element | null, root: HTMLElement): Element | null {
	const control = el?.closest(CONTROL) ?? null;
	return control && control !== root && root.contains(control) ? control : null;
}
const signatureOf = (el: Element): string => [el.tagName, ...Array.from(el.attributes, (a) => (SIGNATURE.test(a.name) ? `${a.name}=${a.value}` : '')).filter(Boolean).sort()].join('\n');
const isDisabled = (el: Element | null): boolean => !!el && el.matches(':disabled, [aria-disabled="true"]');
/** For a pressed `summary`, whether its own `<details>` is open: the click toggles it, so on a redraw that did, it would undo what was asked for.
 *  Only the pressed one: another `<details>` of the card has no say in a press on +. */
const openOf = (control: Element | null): boolean | undefined => (control?.matches('summary') ? control.closest('details')?.open : undefined);

/** What is under the release while `root`'s chrome panel is revealed. A card drawn anew has no `:hover` until the mouse moves, and its panel is
 *  click-through without it (styles-source.css, the reveal rule), so a plain hit test looks through the very button that was pressed. A hold that is
 *  already running (the card's own save: adoptView.ts, livePreviewChromeHold.ts) is left as it is. */
function underRevealed(root: HTMLElement, up: PointerEvent, doc: Document): Element | null {
	const held = root.hasAttribute(CHROME_HOLD_ATTR);
	root.setAttribute(CHROME_HOLD_ATTR, '');
	const under = doc.elementFromPoint(up.clientX, up.clientY);
	if (!held) root.removeAttribute(CHROME_HOLD_ATTR);
	return under;
}

/** `el`'s place under `root`: the index and tag of every element from the root down. */
function pathOf(el: Element, root: HTMLElement): string[] {
	const path: string[] = [];
	for (let n: Element = el; n !== root; n = n.parentElement!) path.unshift(`${Array.prototype.indexOf.call(n.parentElement!.children, n)} ${n.tagName}`);
	return path;
}
function follow(path: readonly string[], root: HTMLElement): Element | null {
	let n: Element = root;
	for (const step of path) {
		const [index, tag] = step.split(' ');
		const next = n.children[Number(index)];
		if (!next || next.tagName !== tag) return null;
		n = next;
	}
	return n;
}

/** What was pressed, in terms that outlive the node. */
interface Pressed {
	/** The host of the pressed card: it still answers for what that card wrote after the card is gone. */
	host: ViewRegistryEntry['host'];
	position: DrawnPosition;
	scope: Element | null;
	path: string[];
	control: string | null;
	/** `openOf` the control. */
	open: boolean | undefined;
	row: string;
	/** The card had an edit of its own not settled on disk (`ElementView.hasPendingWrite`). */
	exact: boolean;
	shown: string;
}

type Found = Element | 'wait' | 'no';

/** Is the release still on what was pressed? Where the click goes on the redrawn card (`target`, the `control` around it), or null: no click. */
type Aim = (root: HTMLElement, target: Element, control: Element | null) => Element | null;

/** What differs between a mouse press and a Space press. */
interface Gesture<E extends Event> {
	/** The type of the release, and whether such an event releases THIS press. */
	up: 'pointerup' | 'keyup';
	isUp(e: E): boolean;
	aim(up: E, ...card: Parameters<Aim>): Element | null;
	click(on: Element, up: E): void;
	/** The control already acted at the down: no second action. */
	acted(): boolean;
	/** Events that, before the release, end the press with no click when the test says so. */
	cancels: Array<[string, (e: Event) => boolean]>;
	/** A redraw after the release is looked at in a task of its own, after that redraw's focus restore (adoptView.ts) has run. */
	later: boolean;
}

/** Presses not settled yet; `dispose` (registry unload) drops them all. */
export class PressCarry {
	private readonly live = new Set<() => void>();

	constructor(private readonly entries: () => readonly ViewRegistryEntry[]) {}

	dispose(): void {
		for (const drop of [...this.live]) drop();
	}

	/** Watch the presses on an owned card (called by ViewRegistry.own). */
	watch(entry: ViewRegistryEntry): void {
		// Through the view, so the listener goes with it: a card Obsidian keeps past a plugin unload carries no dead one.
		entry.view.registerDomEvent(entry.root, 'pointerdown', (evt) => this.press(entry, evt), { capture: true });
		entry.view.registerDomEvent(entry.root, 'keydown', (evt) => this.keyPress(entry, evt), { capture: true });
	}

	private press(entry: ViewRegistryEntry, down: PointerEvent): void {
		// Touch: the browser finds the tap's target at the END of the tap, so nothing is lost there (measured) and a click of ours would be a second one.
		if (down.pointerType !== 'mouse' || down.button !== 0) return;
		const root = entry.root;
		const target = down.target as Element | null;
		const win = root.ownerDocument.defaultView;
		// Out of the card already: the shield's blur runs first on this same `pointerdown` and may rebuild what was pressed.
		if (!target || target === root || !root.contains(target) || !win) return;
		const doc = root.ownerDocument;
		this.track<PointerEvent>(entry, target, {
			up: 'pointerup',
			isUp: (up) => up.pointerId === down.pointerId && up.button === 0,
			aim: (up, card, node, control) => {
				const under = control?.closest('.dse-chrome') ? underRevealed(card, up, doc) : doc.elementFromPoint(up.clientX, up.clientY);
				if (!under || !card.contains(under)) return null;
				if (control ? controlOf(under, card) !== control : under !== node) return null;
				// As the browser does it: the nearest common ancestor of what was pressed and what is under the release.
				let common: Element = node;
				while (!common.contains(under)) common = common.parentElement!;
				return common;
			},
			click: (on, up) => void on.dispatchEvent(clickFrom(up, win)),
			// The click shield prevents every mouse press's default (pipeline.ts): no mouse press acts before its release.
			acted: () => false,
			cancels: [
				['pointercancel', () => true],
				// The button is up and no `pointerup` said so (a release the page never got): the press is over.
				['pointermove', (e) => { const move = e as PointerEvent; return move.pointerId === down.pointerId && !(move.buttons & 1); }],
				['contextmenu', () => true],
				// The release was never seen (outside the window, a debugger) and the mouse has not moved since: the next press starts over.
				['pointerdown', (e) => e !== down],
			],
			later: false,
		});
	}

	/** #368: Space on a focused control that the browser clicks when the key comes up. */
	private keyPress(entry: ViewRegistryEntry, down: KeyboardEvent): void {
		if (down.key !== ' ' || down.repeat || down.ctrlKey || down.altKey || down.metaKey) return;
		const root = entry.root;
		const target = down.target as Element | null;
		const win = root.ownerDocument.defaultView;
		// A nested card: the outer one tracks it, as with the mouse (whose press its click shield stops).
		if (!target?.matches(SPACE_CLICKS) || !root.contains(target) || !win || root.parentElement?.closest(ROOT)) return;
		const doc = root.ownerDocument;
		/** What took the focus during the press: only the same control of the redrawn card (its focus restore), or a node since redrawn away, may. */
		const focused: Element[] = [];
		const control = signatureOf(target);
		this.track<KeyboardEvent>(entry, target, {
			up: 'keyup',
			isUp: (up) => up.key === ' ',
			aim: (_up, _card, _node, found) => {
				const active = doc.activeElement;
				if (active && active !== doc.body && active !== found) return null;
				return focused.every((n) => n === found || !n.isConnected) ? found : null;
			},
			click: (on) => (on as HTMLElement).click(),
			// Asked at the release: the control's own key handler runs after this capture listener.
			acted: () => down.defaultPrevented,
			cancels: [
				// Another key, or Space afresh (its release was never seen: that press starts over). A repeat of the Space that is held is this press.
				['keydown', (e) => { const key = e as KeyboardEvent; return !MODIFIER_KEY.test(key.key) && !(key.key === ' ' && key.repeat); }],
				['pointerdown', () => true],
				['blur', (e) => e.target === win],
				[
					'focusin',
					(e) => {
						const to = e.target as Element;
						if (signatureOf(to) !== control) return true;
						focused.push(to);
						return false;
					},
				],
			],
			later: true,
		});
	}

	/** Remember what was pressed, watch it leave the page, and after the release click the same control of the same block's card. */
	private track<E extends Event>(entry: ViewRegistryEntry, target: Element, gesture: Gesture<E>): void {
		const root = entry.root;
		const win = root.ownerDocument.defaultView!;
		const position = entry.host.drawnPosition();
		const control = controlOf(target, root);
		const exact = (entry.view as { hasPendingWrite?: () => boolean }).hasPendingWrite?.() === true;
		if (!position || isDisabled(control)) return;
		const pressed: Pressed = {
			host: entry.host,
			position,
			scope: scopeOf(root),
			path: pathOf(target, root),
			control: control && signatureOf(control),
			open: openOf(control),
			row: rowOf(target, root),
			exact,
			shown: shownOn(root, exact),
		};

		const doc = root.ownerDocument;
		let moved = false;
		/** True once the task of the release is over, so the browser's own click, if any, has been seen. */
		let settling = false;
		let clicked = false;
		let released: E | null = null;
		let releasedAt = 0;
		let timer: number | undefined;
		const note = (records: MutationRecord[]): void => {
			if (!moved) moved = records.some((r) => Array.from(r.removedNodes).some((n) => n.contains(target)));
		};
		const watcher = new win.MutationObserver((records) => {
			note(records);
			if (!settling) return;
			if (!gesture.later) return attempt();
			win.clearTimeout(timer);
			timer = win.setTimeout(attempt, 0);
		});
		const drop = (): void => {
			watcher.disconnect();
			win.clearTimeout(timer);
			for (const [type, fn] of listeners) win.removeEventListener(type, fn, true);
			this.live.delete(drop);
		};
		const attempt = (): void => {
			const found = this.find(pressed, (...card) => gesture.aim(released!, ...card), doc, moved ? null : target);
			if (found === 'wait' && win.performance.now() - releasedAt < REDRAW_WAIT_MS) {
				win.clearTimeout(timer);
				timer = win.setTimeout(attempt, 16);
				return;
			}
			drop(); // before the click: its handlers may throw, redraw the card or start anything else
			if (found !== 'wait' && found !== 'no') gesture.click(found, released!);
		};
		const listeners: Array<[string, (e: Event) => void]> = [
			[
				gesture.up,
				(e) => {
					if (released || !gesture.isUp(e as E)) return;
					if (gesture.acted()) return drop();
					note(watcher.takeRecords());
					released = e as E;
					releasedAt = win.performance.now();
					// The browser's own click, if it sends one, comes in the same task as the release: look after it.
					timer = win.setTimeout(() => {
						if (clicked) return drop();
						settling = true;
						attempt();
					}, 0);
				},
			],
			// A click on the common ancestor outside every card is no click on the control; one inside any card is the browser's answer to this press.
			['click', (e) => { if (e.isTrusted && released && (e.target as Element | null)?.closest?.(ROOT)) clicked = true; }],
			...gesture.cancels.map(([type, cancels]): [string, (e: Event) => void] => [type, (e) => { if (!released && cancels(e)) drop(); }]),
		];
		for (const [type, fn] of listeners) win.addEventListener(type, fn, true);
		watcher.observe(doc.body, { childList: true, subtree: true });
		this.live.add(drop);
	}

	/** Where the click goes: a node of the pressed block's card, 'no' (nothing to click), or 'wait' (the card is not drawn yet). */
	private find(pressed: Pressed, aim: Aim, doc: Document, unmoved: Element | null): Found {
		const cards = this.entries().filter(
			(e) =>
				!e.released &&
				e.host.sourcePath === pressed.host.sourcePath &&
				e.root.isConnected &&
				e.root.ownerDocument === doc &&
				scopeOf(e.root) === pressed.scope &&
				e.root.getClientRects().length > 0 &&
				e.host.isDrawnFrom(pressed.position, pressed.host.lastKnownBody),
		);
		if (cards.length !== 1) return cards.length === 0 ? 'wait' : 'no';
		const root = cards[0].root;
		const target = follow(pressed.path, root);
		if (target !== null && target === unmoved) return 'no'; // nothing was redrawn: the browser's own answer stands
		if (!target || shownOn(root, pressed.exact) !== pressed.shown) return 'wait'; // still being built, or changed: the deadline refuses it
		const control = controlOf(target, root);
		if ((control && signatureOf(control)) !== pressed.control || openOf(control) !== pressed.open || rowOf(target, root) !== pressed.row || isDisabled(control)) return 'no';
		return aim(root, target, control) ?? 'no';
	}
}

/** `detail` 1: a click with `detail` 0 reads as a keyboard press (focusHandoff.ts, `isKeyboardClick`), which is why this is no `el.click()`. */
function clickFrom(up: PointerEvent, win: Window): MouseEvent {
	const PointerEventOf = (win as unknown as { PointerEvent: typeof PointerEvent }).PointerEvent;
	return new PointerEventOf('click', {
		bubbles: true,
		cancelable: true,
		composed: true,
		view: win,
		detail: 1,
		button: 0,
		buttons: 0,
		clientX: up.clientX,
		clientY: up.clientY,
		screenX: up.screenX,
		screenY: up.screenY,
		ctrlKey: up.ctrlKey,
		shiftKey: up.shiftKey,
		altKey: up.altKey,
		metaKey: up.metaKey,
		pointerId: up.pointerId,
		pointerType: up.pointerType,
		isPrimary: up.isPrimary,
	});
}
