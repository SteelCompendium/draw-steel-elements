// GitHub #370 - keep what the user typed or ticked in a card's boxes when the card is drawn again.
//
// For boxes that no write carries (the project's roll form, the party's "Victories to award"). Opt-in, per view: one `DraftBoxes` field, `keep` for every
// such box when it is built, `reset` in the button that uses it. Two ways a box is lost:
//  - the card rebuilds itself (`ElementView.update`, also the pinned sidebar's refresh): same view, so the drafts just stay in this object;
//  - Obsidian draws the card again, whoever caused it: a NEW view, which takes the drafts over from the old one when it is constructed.
//
// WHEN there is an old one to take from (measured, Obsidian 1.15.1). Reading view, an embed, a hover preview: the new card is constructed while the old
// view is still loaded (its render child unloads 10-20 ms later). Live Preview: the old view unloads first, and the new card is constructed in the SAME
// task. So a view hands over while it is loaded and, once unloaded, until the next timer (Chromium can hold it back until the next frame after a key press
// or click), or not at all when its card has no place any more: the note was closed, or the pane shows another. That keeps a draft from coming back after
// that, or after the block was deleted and typed again. A view whose parse waits for the disk is built later: in Live Preview it may take nothing.
//
// WHICH one: the card of the same block, in the same Reading view, editor or embed. The same block is the one at the same place (`isDrawnFrom`), or the
// one that moved but reads the same and is the only one of the note that does, before and after. Identical blocks that cannot be told apart: none.
// The block's place is read each time something is typed and at every change of the note, before that change is drawn: at the redraw itself the old
// element has no place any more, or already an identical block's (Live Preview). A card that by then stands on what may be another block (its own was
// deleted and Obsidian moved the element to an identical one) shows its boxes as they are, but hands nothing over until something is typed again.
// The old card's boxes go back to how they were built: Obsidian may have put its element on an identical block (remountReused.ts), which has no draft.
import type { Component } from 'obsidian';
import type { RenderContext } from '../context';
import { ReadingModeBlockHost, countByBody, normalizeBody } from './ReadingModeBlockHost';
import type { DrawnPosition } from './ReadingModeBlockHost';

interface Filled {
	value: string;
	checked: boolean;
}
const read = (box: HTMLInputElement): Filled => ({ value: box.value, checked: box.checked });
const fill = (box: HTMLInputElement, to: Filled): void => void Object.assign(box, to);

/** The cards something was typed in that are drawn, or can still hand over (see the header). */
const holders = new Set<DraftBoxes>();

/** The embed, editor or Reading view `el` is drawn in. (Not the pane: it can hold an editor and a Reading view of the note, one of them hidden.) */
const surfaceOf = (el: Element): Element | null => el.closest('.internal-embed, .markdown-embed') ?? el.closest('.cm-content, .markdown-reading-view');
const readsOnce = (at: DrawnPosition): boolean => countByBody(at.text, at.language, at.body) === 1;

/** Is `host`'s card, drawn at `now`, of the block that was at `before`? `written`: the body the card drawn there has written since. */
function isSameBlock(before: DrawnPosition, host: ReadingModeBlockHost, now: DrawnPosition, written: string | null): boolean {
	const moved = before.language === now.language && normalizeBody(before.body) === normalizeBody(now.body) && readsOnce(before) && readsOnce(now);
	return moved || host.isDrawnFrom(before, written);
}

export class DraftBoxes {
	private readonly typed = new Map<string, Filled>();
	private readonly boxes = new Map<string, { box: HTMLInputElement; built: Filled }>();
	/** The block, as last drawn (see the header); null: not known. */
	private position: DrawnPosition | null = null;
	private surface: Element | null = null;
	/** Null in the sidebar, which refreshes its card in place. */
	private readonly host: ReadingModeBlockHost | null;

	constructor(view: Component, cx: RenderContext) {
		// A card drawn while the plugin is being turned off (its registry has unloaded) is never loaded, so nothing registered on it is ever undone.
		const host = cx.host instanceof ReadingModeBlockHost && (cx.host.registry as unknown as { _loaded: boolean } | null)?._loaded !== false ? cx.host : null;
		this.host = host;
		if (!host) return;
		this.takeOver(host);
		view.registerEvent(cx.app.vault.on('modify', (file) => void (file.path === host.sourcePath && this.follow(host))));
		view.register(() => {
			// Not redrawn but gone (the pane shows another note, or was closed): no place any more. Nothing to wait for: right after a key press or a
			// click Chromium holds timers back until the next frame (measured: up to 51 ms), and the note can be back in that time.
			if (!host.drawnPosition()) holders.delete(this);
			else window.setTimeout(() => holders.delete(this), 0);
		});
	}

	/** A box has just been built, as it is without a draft: put the draft called `name` in it, if there is one, and follow what is typed. */
	keep(name: string, box: HTMLInputElement, owner: Component): void {
		this.boxes.set(name, { box, built: read(box) });
		const draft = this.typed.get(name);
		if (draft) fill(box, draft);
		owner.registerDomEvent(box, 'input', () => {
			this.typed.set(name, read(box));
			this.locate();
		});
	}

	/** These drafts have been used: the boxes start fresh at the next build. */
	reset(...names: string[]): void {
		for (const name of names) this.typed.delete(name);
	}

	private locate(): void {
		if (!this.host) return;
		this.position = this.host.drawnPosition() ?? this.position;
		this.surface = surfaceOf(this.host.containerEl);
		holders.add(this);
	}

	/** The note has changed, and this card is still drawn as it was before that. */
	private follow(host: ReadingModeBlockHost): void {
		const now = this.position && host.drawnPosition();
		if (this.position && now) this.position = isSameBlock(this.position, host, now, host.lastKnownBody) ? now : null;
	}

	private takeOver(host: ReadingModeBlockHost): void {
		const now = holders.size > 0 ? host.drawnPosition() : null; // (usually nobody has typed anything)
		if (!now) return;
		const from = [...holders].filter((old) => old.typed.size > 0 && old.isRedrawnAs(host, now));
		if (from.length !== 1) return;
		for (const [name, draft] of from[0].typed) this.typed.set(name, draft);
		from[0].typed.clear();
		for (const { box, built } of from[0].boxes.values()) fill(box, built);
		this.locate();
	}

	/** Is `host`'s card, drawn at `now`, this one drawn again? */
	private isRedrawnAs(host: ReadingModeBlockHost, now: DrawnPosition): boolean {
		const old = this.host;
		const before = this.position;
		if (!old || !before || old.sourcePath !== host.sourcePath) return false;
		// A section that is scrolled away is drawn off the page: then the document id says it (one per Reading view or embed, a new one per editor widget).
		const surface = surfaceOf(host.containerEl);
		if (surface && this.surface ? surface !== this.surface : old.docId !== host.docId) return false;
		// This one still stands on the block: `host`'s is a second copy of it.
		if (!old.renderChildGone && old.drawnPosition()?.lineStart === now.lineStart) return false;
		return isSameBlock(before, host, now, old.lastKnownBody);
	}
}
