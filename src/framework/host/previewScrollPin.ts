// SC-198 — PreviewScrollPin: keep reading mode's scroll position across Obsidian's own
// post-write preview rebuild.
//
// THE PROBLEM, AS FIRST MEASURED (SC-198, a real Obsidian 1.13.7 over CDP; full write-up in
// the SC-198 root-cause doc; history — the 1.14.4 re-measurement is the next section, and
// it narrows "any write" below to "a write that draws a DSE block fresh"). Any write to
// the open note makes Obsidian run `setViewData -> previewMode.set -> renderer.set ->
// queueRender`, which tears the rendered sections down and re-measures from scratch. This
// is NOT plugin-specific — a bare one-character `vault.process` with the plugin uninvolved
// reproduces it identically — so there is nothing to "stop doing" on our side. During that
// rebuild `.markdown-preview-sizer`'s inline `min-height` collapses (measured 4331px -> 246px), the
// scroller's `scrollHeight` drops to `clientHeight`, and the browser **passively clamps**
// `scrollTop` to `scrollHeight - clientHeight` — i.e. to 0 for any note that is mostly one
// tall element. Nothing actively scrolls: the clamp is a layout consequence.
//
// THE FIX. Because the loss is a clamp and not a scroll, it is enough to stop the scroller
// from ever getting short. Immediately before our write we pin the sizer's `min-height` to
// the height the document has right now, hold it across the rebuild, and drop it when the
// rebuild is over (SC-472: see RELEASE ON THE REDRAW below; SC-198 dropped it on a 2.5 s timer).
// `scrollHeight` never falls below `scrollTop + clientHeight`, so the clamp never
// happens and `scrollTop` is never touched by anyone — no save/restore bookkeeping, no
// restore that could fight the user, and nothing that has to guess when the element
// re-mounts (which lazy rendering makes unreliable). Measured on the root-cause doc's
// scenario C note: `scrollTop` 2596 -> 0 unpinned, 2596 -> 2596 (min == max == 2596, never
// moved for a single frame) pinned.
//
// RE-MEASURED ON OBSIDIAN 1.14.4 (SC-459; the pin is still needed, but as a backstop).
// In SC-459's measurements (a 260-line code fence, a 220-row table, 220 paragraphs, and
// head/EOF edits; async-rendered non-DSE content such as images, embeds, other plugins' code
// blocks, Mermaid or math was NOT measured) the collapse came only from a DSE block drawn
// FRESH: Obsidian keeps unchanged sections (edits elsewhere in the note never touch the
// sizer), re-renders a changed non-DSE section synchronously (those shapes never clamped,
// even when the tall element itself was edited), but a changed DSE block empties its
// section while the view mounts asynchronously, and that is when the sizer's inline
// `min-height` collapses. Bare one-character `vault.process` on a one-tracker note, tracker
// text changed: `scrollTop` 2416 -> 0 and 4831 -> 0, sizer inline `min-height` 5276px -> 93px.
// The writer's OWN write normally never reaches that path, because SC-340 view adoption
// (viewRegistry.ts) keeps the writer's tracker DOM, so nothing is redrawn and the sizer holds
// at full height. Hence the unpinned scrollTop held 8/8 on the default path. The pin is
// the backstop for every write adoption misses (claim miss, collision, `viewAdoption: false`):
// with adoption off, unpinned, the lifecycle G-S8 note went `scrollTop` 2779 -> 2001 (sizer
// 5501px -> 2446px; the 2486px step is where scrollTop settles); pinned, it held. G-S8
// asserts exactly that adoption-off case, so never inserting the rule fails it. (Since
// SC-470 the `modify` pin below also covers the writer, so disabling only the call in
// ReadingModeBlockHost no longer fails G-S8: measured 3/3 ok.)
//
// EVERY READING VIEW OF THE NOTE, ON EVERY WRITE (SC-470). Pinning only the writer's scroller
// left two clamps (SC-459 F1): a second reading view of the same note (writer-only adoption,
// G-S4, so that view is redrawn fresh: 3020 -> 0) and any write that is not ours (Sync, git,
// another device or plugin: 2416 -> 0). The plugin therefore also pins from the vault
// `modify` event (`pinReadingViewsOf`, registered in registerFrameworkElements). Measured on
// 1.14.4 for our own write, an external `vault.process`/`vault.modify`, `adapter.write`, and a
// write from outside the app picked up by the file watcher: `modify` fires while every view of
// the note still shows the OLD render (the DSE root still connected, the sizer's inline
// min-height still full), 0-3 frames before the first collapse, and a listener registered
// after the views opened sees the same. So the height captured there is never a collapsed one.
// The writer's view is pinned twice (its callback, then `modify` 1-2 ms later); the second
// pin re-arms the release and never lowers the height (see RE-PINS). The writer-side call in
// ReadingModeBlockHost is KEPT as the writer's own backstop: it is redundant on 1.14.4 timing
// (disabling it leaves G-S8 and G-S15 ok), but it costs nothing and would still protect the
// writer if a future Obsidian deferred `modify` past the rebuild.
// Only Reading views that show a DSE block are pinned: a note without one never collapses
// (SC-459 M1), so it never gets phantom space. Live Preview / Source panes are not touched here:
// Live Preview loses its position by a different mechanism and has its own fix
// (livePreviewScrollHold.ts, SC-478).
//
// EMBEDS: THE HOST NOTE'S SCROLLER (SC-479). A DSE block in note B embedded (`![[B]]`) in note A
// lives in the embed's OWN inner `.markdown-preview-view` (not scrollable: `.markdown-embed-content`
// caps it at 4000px), inside A's scroller. A write to B redraws only the embed (A's own renderer and
// its sizer are untouched), and the embed's inner sizer collapses for part of one task (measured,
// 1.15.0: inner min-height 3165px -> 110px, the embed 3190px -> 135px, back before the next frame).
// No frame ever shows it, yet a layout inside that task moves A's scrollTop and nothing moves it back:
// with A parked at its end, mostly one tall embed, scrollTop 2887 -> 0 on every write that redraws
// the embed (vault.process, a write on disk, another pane's DSE write, the embed's own write when
// adoption misses). Two browser mechanisms do it, measured separately: scroll anchoring (Chrome's
// `overflow-anchor: auto` picks an anchor inside the embed's collapsing content and drives scrollTop
// to 0; with anchoring off it ends at 2375) and the passive clamp (A's sizer min-height is Obsidian's
// estimate, 3332px, under the real 3844px content, so the collapsed scroller's max scrollTop is 2375).
// A tall host with the embed well above or inside the viewport held (anchoring adjusts down and back up
// by the same amount there), which is why only some geometries show it. The fix therefore pins A's
// scroller (`pinReadingViewsOf`: every Reading view that shows a DSE block embedded from the modified
// note; `pin`: the OUTERMOST Reading scroller, not the embed's inner one, which never scrolls) and,
// for those host pins only, takes the host's EMBEDS out of scroll anchoring's anchor candidates for the
// pin's lifetime (a second rule in the same `<style>`: `.internal-embed { overflow-anchor: none }`
// under the pinned scroller). The sizer pin alone did NOT hold (2887 -> 0, anchoring still moved it);
// both together held (2887 -> 2887, second pane 3574 -> 3574, the viewport fully inside the embed too).
// WHY THE EMBEDS AND NOT THE SCROLLER (SC-479 r3, measured). The first version switched anchoring off
// on A's scroller. That also held the end geometry, but with anchoring off a height change ABOVE the
// viewport moves the text on screen instead of being compensated: a write that adds or removes a
// tracker row while the reader is below the embed shifted the text by 110 px (16 -> -94 and 16 -> 126;
// stock: 0, Chrome adjusts scrollTop 6869 -> 6759), and so did any other content growing above the
// viewport during the pin (+200 px -> 216). Excluding only the embeds leaves anchoring on for
// everything else in the host: the anchor is picked outside the collapsing embed, and the embed's own
// height change is compensated as on stock (every shift case 0 px, every end/in case held). Anchoring
// stays on for a note's own pins too: there the collapse spans frames and anchoring is what keeps
// text below a redrawn block still.
// Measured with the fix (1.15.0, lifecycle G-S42): a host pin costs the same 3-14 ms to set and 3-17 ms to
// clear as a note's own pin; the embed scan that decides whether a Reading view is a host runs once per
// Reading view on every `modify` of any note: median 0.1 ms, max 0.9 ms. `modify` fires before the embed
// redraws, as for a note's own views, so the height captured there is never a collapsed one.
// NESTED EMBEDS: A embeds N embeds B. The inner embed's `src` is the link as written in N, so each embed's link
// is resolved from the path of the note that directly contains it (the DOM nests an embed's content inside its
// embed element, so the chain is read off the ancestors with one `closest` per level, memoised per scan); only a
// link that cannot be resolved falls back to the host's path. A relative link or an ambiguous basename in the
// middle note therefore names the file Obsidian shows.
// THE EMBED STOP IS GATED BY WHERE THE READER IS (SC-479 r5/r6, measured at pin time; `embedStopWanted`). Excluding
// the embeds is right when the reader would be anchored INSIDE the collapsing tracker, and wrong when the anchor
// that keeps the text still is a paragraph inside the embed but outside its tracker: a reader parked inside a tall
// embed BELOW its hero list (B = tracker + 25 paragraphs, 3602px, viewport 150 or 500 px under the tracker) saw
// the text move by +110 px (add a hero) / -109 px (remove one) with the stop on; stock moved it 0 px, Chrome
// adjusting scrollTop 4031 -> 4141 / 3922 instead. So the stop is applied when (i) a DSE root inside an embed
// intersects the viewport (the anchor could land in the tracker: the end geometry, the viewport inside the
// tracker), or (ii) no DSE-bearing embed intersects the viewport at all (the reader is outside the embeds, e.g.
// below them: 0 px there, where stock moves the text 110 px), and NOT when the viewport meets a DSE-bearing embed
// but none of its DSE roots (inside the embed's other content: anchoring compensates correctly, as on stock, 0 px).
// The host still gets the sizer pin in that case. The decision is taken once, when the pin is set, and held for its
// life; an existing pin is only ever upgraded to the stop, never downgraded.
// RISK, ACCEPTED (SC-479 ruling): the pin is taken on EVERY `modify` of a note embedded in a Reading view,
// including a write nothing redraws (an adopted own write), so such a host may carry phantom bottom space for
// up to the backstop (PIN_TTL_MS plus 30 painted frames, about 3 s; the same trade as SC-470, bounded, it never clamps). With a DSE root on screen and the
// viewport wholly inside a tall tracker the stop is on, so a row added ABOVE the viewport shifts the text by
// the row height instead of being compensated (the same as a note's own pin, SC-198/SC-470).
// NOT COVERED HERE: a Live Preview host (`.cm-scroller`, `![[B]]` rendered by CodeMirror) is a different mechanism
// (6800 -> 3745 measured with the embed near the end of the note), fixed in livePreviewScrollHold.ts (SC-522), which
// reuses `embedsBlockOf` to find the host's embeds of the written note.
//
// THE PIN IS A FLOOR, NOT A CAP (SC-470 r4). The rule's `!important` min-height REPLACES
// Obsidian's own inline sizer min-height, and Obsidian's Reading view is virtualised, so the
// sizer's height IS that min-height: while the pin is held `scrollHeight` reads back as the
// pinned px plus the scroller's padding no matter how large the note becomes (measured, 1.14.4:
// Obsidian wanted 5901 / 7101px, the pin held 5565px for up to 12s while autosave kept
// re-pinning, so new text at the end was unreachable). Reading `scrollHeight` therefore cannot
// show growth. What can: Obsidian keeps WRITING its inline `min-height` (the style attribute
// still changes under the rule). A MutationObserver on the pinned scroller (subtree, `style`
// attribute + childList, so a replaced sizer is seen too; the scroller's own window's
// MutationObserver, popout-safe; disconnected at release / the backstop / `releaseAll`) raises the rule
// to max(held px, that inline value) by rewriting the pin's `<style>` text. It never lowers: a
// collapsed inline value (46px, 2446px) is below the held px. The observer only watches the
// scroller's subtree; the `<style>` lives in `<head>` and the pin attribute is outside the
// `style` filter, so our own writes cannot re-enter it.
//
// RE-PINS. A re-pin of an already-pinned scroller re-arms the release (SC-472) and applies the same max
// over (held px, the sizer's current inline min-height, scrollHeight MINUS the scroller's
// vertical padding). The last term only matters when the rule was not holding the sizer; it
// subtracts the padding because with the sizer held at S px the scroller reads S + padding
// (64px on 1.14.4), and the raw scrollHeight would ratchet the pin up by that on every
// re-pin. A re-pin that lands while the sizer is collapsed can never lower the height.
//
// POPOUTS CLOSED WHILE PINNED (SC-470 r4). A closed window's timers never fire, so its backstop would
// never release the pin and the `pins` Map would keep the detached Reading-view DOM until
// unload. Every pin call therefore sweeps entries whose scroller is disconnected or whose
// window is closed, and registerFrameworkElements also releases a window's pins on the
// workspace `window-close` event (`releaseWindow`).
//
// WHY `!important` VIA A STYLESHEET AND NOT AN INLINE STYLE. Obsidian owns
// `sizer.style.minHeight` and rewrites it during the rebuild; an inline pin is simply
// clobbered (measured — the inline variant still clamped to 0). The pin therefore lives in a
// stylesheet rule that outranks Obsidian's inline value for exactly as long as it exists:
//     `.markdown-preview-view[data-dse-scroll-pin="<id>"] > .markdown-preview-sizer {
//          min-height: <px>px !important; }`
// The attribute goes on the SCROLLER, not on the sizer, so the pin survives Obsidian
// replacing the sizer node wholesale. The CHILD combinator is load-bearing: an embed inside the
// note renders its own `.markdown-preview-view > .markdown-preview-sizer`, and a descendant
// selector grew it 535 -> 4024px for the whole pin (measured, SC-470 r3), moving the visible
// text by 3489px while scrollTop "held".
//
// WHY A PER-PIN `<style>` AND NOT A STATIC RULE + CUSTOM PROPERTY (SC-470). The SC-198
// original carried the height in a custom property on the scroller
// (`min-height: var(--dse-scroll-pin) !important`, rule in styles-source.css). A custom
// property is inherited, so setting and clearing it restyled the whole preview subtree:
// measured on 1.14.4 (a 2415-descendant Reading view) about 220-265 ms of style recalc to
// set the pin and about 235 ms to clear it, per pinned view. With the `modify` pin above that
// cost would be paid on every write to a note with a DSE block and by every other Reading
// view of it, and it also delays the rebuild itself (the external-write collapse moved from
// 13-31 ms to 310-400 ms after `modify`; the popout redraw towards the backstop, SC-472). So each
// pin injects its own `<style>` element into the scroller's OWN `ownerDocument.head` (a
// popout window has its own document) holding the one rule above, keyed on a unique id kept
// in the attribute's value, and no custom property is set: measured 2-4 ms to set, 2-32 ms
// to clear. One `<style>` per pinned scroller, not one shared per document: a pin lives
// for a redraw or a few seconds, there are a handful at most, and an element owned by exactly one pin needs no
// reference counting to be removed (`release`, the backstop and `releaseAll` all just remove it). The
// attribute value is the only key; a re-pin keeps its id.
//
// FAIL-SAFE BY CONSTRUCTION. Every early return below (no scroller, no window, document not
// scrolled, already at the top) leaves today's behaviour exactly as it is, and the backstop
// guarantees the pin is released even if the rebuild never comes (20 s at the very latest). The worst
// case is a few hundred px of phantom scroll space at the bottom of the note for the backstop's life.
//
// RELEASE ON THE REDRAW (SC-472). A fixed 2.5 s timer ran out BEFORE a redraw that a busy main thread pushed
// late. Another pane's redraw (a Live Preview pane of the same note, a second Reading pane, a heavy embed) holds the
// main thread for 3-10 s, and the redraw of the pane we watch then starts 8.6-11.4 s after `modify` (CDP 8x CPU
// throttle; 3.0-6.2 s under real load). The timer task then ran right after the collapse task and dropped the pin
// while the sizer was still collapsed: scrollTop 2779 -> 2001 in 3 of 4 writes (a Reading pane + a Live Preview pane
// of one note, an outside `vault.process`), and 7486 -> 3745 in 2 of 3 redrawn writes for the SC-522 embed hold. A
// 10 s timer still clamped 1 of 4 (redraw at +11.4 s): the latency has no bound, so no timer length is right.
// So every pin is released by the redraw it protects, and the timer is only a backstop:
//  - The redraw STARTS only with evidence that Obsidian RE-RENDERED since the last arm (`redrawStarted`): (a) a protected
//    sizer fell below its arm-time height (a collapse), or (c) an arm-time root is back under a section it was not in at the
//    arm (an adopted view in its new section). A root merely leaving or re-entering the document is NOT evidence: Obsidian's
//    scroll virtualisation does that to a reader who scrolls while a redraw is late, with the sizer untouched, and counting
//    it released the pin before the redraw that then collapsed the sizer (SC-472 r3: scrollTop 7456 -> 3889; stock holds).
//    Nor is a root that is new since the arm: Obsidian renders a block for the first time when the reader scrolls it into
//    view (r5: a second tracker scrolled in during a late redraw, 10111 -> 6544; stock holds). Without (a) or (c) the pin
//    waits for the backstop, about 3 s, which cannot clamp because the sizer was never collapsed. Every redraw of a DSE block
//    that was measured collapses the sizer, so no redrawn write waits for the backstop: pin life of redrawn writes, with and
//    without the old evidence (b), 0.5-1.4 s either way (adopted click, adoption-off click, outside write with a Live Preview
//    sibling, Reading host with an embed). It is OVER (`redrawDone`, checked one animation frame after a mutation
//    once it started) when every root of ours in the scroller is mounted again and every protected sizer is back at
//    the height it had at the last arm, within 2 px: the scroller's own sizer (at least as high as the viewport's
//    bottom needs, min(arm-time value, scrollTop + clientHeight - padding), so releasing cannot clamp) and the
//    inner sizer of each embed that shows a block of ours (keyed by its `.internal-embed`, which outlives the redraw
//    of its content). This covers the note's own pins and SC-479's host pins alike.
//  - A pin call (a re-pin) RE-ARMS: the roots and heights are read again, `started` is cleared and a check queued by
//    the redraw before it is cancelled, so a redraw that began before the latest write does not release the pin.
//    The heights it waits for are never lowered by a re-pin (one that lands while the sizer is collapsed keeps the
//    higher value, as the pin's own floor does).
//  - The BACKSTOP (redrawBackstop.ts) fires after PIN_TTL_MS (2500 ms, unchanged) of wall clock AND 30 painted
//    frames, the last 2 of them without a watched mutation. It never fires while a root of ours is still empty
//    (the view is mounting), nor while a redraw has started and is not over, unless 60 frames pass without a mutation
//    (a redraw that SHRANK the note never reaches the arm-time height); the hard cap is 20 s. A busy main thread
//    paints no frames, so the backstop waits for it. The 30 frames are counted after the 2.5 s, so frames that
//    were painted while the main thread was free do not count.
// Measured (1.15.0, `Emulation.setCPUThrottlingRate` 8x, lifecycle G-S59 and the SC-472 r1 probes): the clamp case
// above held 13 of 13 writes (stock 3 of 4 clamped), the SC-522 two-pane case 4 of 4 (stock 2 of 3; release on the
// redraw with a plain 2.5 s backstop 3 of 4 clamped), real load (24 busy loops) 4 of 4. Unloaded: a redrawn
// write is released 0.24-0.56 s after `modify` (one frame after the sizer is back; stock 2.5 s); a write
// Obsidian never redraws is released at +2.99 s (stock 2.5 s). Cost: the check is 0.34-0.36 ms per frame that has a
// mutation, only between a write and its redraw; the arm-time scan 0.09-0.11 ms; setting a pin 1.9 ms (stock 2.8).
// THE 64 PX PHANTOM (SC-472). The first pin used the scroller's `scrollHeight`, which includes its vertical
// padding (64px on 1.15.0), while the rule fixes the SIZER's min-height: every pin held 64px more than the note,
// and a reader parked at the end who scrolled into that space was snapped back 64px (2887 -> 2951 -> 2887) when the
// pin was released. The first pin now holds `scrollHeight - padding`, as re-pins already did.
// A LEAF THAT NAVIGATES (SC-472 r4). A leaf shown another note keeps its Reading scroller. The pin records the note
// (`view.file.path`) at the `modify` pin and is dropped as soon as its view shows another one: on the next mutation in
// the scroller, on any pin call, and on the workspace `file-open` event (`releaseNavigated`, registerFrameworkElements).
// Without it the old note's floor stayed for the backstop's 3.5 s on the new, short note (4544 px of empty scroll space; stock 2.5 s).
// KNOWN LIMITS (SC-472). (1) A write that shrinks the note at its end (a block deleted) is released only after the
// 60 quiet frames: the blank band is about 1 s longer than the stock 2.5 s (measured, Reading view, the last of two
// trackers deleted, reader at the end: pin off at +3.5-3.8 s, stock +2.5 s, +0.98 to +1.32 s over 8 runs; the settled
// scrollTop 3160 in both, and the band has no extra 64px any more). (2) A hidden or occluded window paints no frames:
// its pin lasts until the 20 s cap (invisible there; it fires after 30 frames once they resume). (3) The floor is the arm-time sizer height and is never raised to
// content Obsidian measures during the hold: a reader who scrolls into sections that were not measured at the arm while a
// redraw is late (to the end of a long note) can end up to about 500 px higher once the redraw is over (measured: -512 px
// here, -448 px on stock; the collapse clamp it protects against is 3.5k px). A block that is rendered for the first time because
// the reader scrolled it into view does not start the redraw (see above). (4) The release keys on Obsidian's own inline `min-height` writes to the sizer and on
// our roots; if Obsidian stops writing the inline value, `redrawDone` never passes and the backstop releases the pin
// (today's behaviour plus about 0.5 s). Lifecycle G-S59 covers the late-redraw case; G-S8, G-S15 and G-S42 the rest.

import type { Workspace } from 'obsidian';
import { BACKSTOP_REDRAW_QUIET_FRAMES, Backstop, PIN_TTL_MS } from './redrawBackstop';

export { PIN_TTL_MS };

/** Present on `.markdown-preview-view` for as long as a pin is held; its value is the pin's id. */
const PIN_ATTR = 'data-dse-scroll-pin';
/** Marks the injected `<style>`; its value is the pin's id (the rule's key, and how tests/probes find it). */
const STYLE_ATTR = 'data-dse-scroll-pin-style';
/** SC-472: a block root of ours (the redraw a pin waits for replaces or re-inserts these). */
const ROOT = '[data-dse-element]';

/** SC-472: a root of ours in `scroller` that is still empty (its view not mounted yet): a redraw is under way. */
function emptyRoot(scroller: HTMLElement): boolean {
	return Array.from(scroller.querySelectorAll(ROOT)).some((r) => r.childElementCount === 0);
}

/**
 * SC-472: the sizers whose height the pin protects, with their inline min-height at arm time: the scroller's own (key: the
 * scroller) and the inner sizer of every embed that shows a block of ours (key: the `.internal-embed`, which survives a
 * redraw of its content).
 */
function sizersAt(scroller: HTMLElement): Map<Element, number> {
	const m = new Map<Element, number>([[scroller, sizerInlineMinHeight(scroller)]]);
	for (const e of Array.from(scroller.querySelectorAll('.internal-embed'))) {
		if (!e.querySelector(ROOT)) continue;
		const z = e.querySelector<HTMLElement>('.markdown-preview-sizer');
		if (z) m.set(e, parseFloat(z.style.minHeight));
	}
	return m;
}

/**
 * Unique within one plugin load (a counter at module level, shared by every document). It
 * restarts at 1 when the plugin is disabled and enabled again; that is safe because
 * `releaseAll()` removes every rule at unload, so no rule from the previous load survives to
 * match a reused id.
 */
let nextPinId = 0;

/** Exported for the tests, which check the selector against nested sizers. */
export const pinRule = (id: string, px: number): string =>
	`.markdown-preview-view[${PIN_ATTR}="${id}"] > .markdown-preview-sizer { min-height: ${px}px !important; }`;

/**
 * SC-479: a host pin (the scroller of a note that EMBEDS the written note) also excludes the host's embeds from scroll
 * anchoring's anchor candidates, so Chrome cannot anchor inside the collapsing embed. The scroller itself keeps anchoring on
 * (switching it off moves on-screen text whenever content above the viewport changes height during the pin: r3 HIGH-1).
 */
export const anchorRule = (id: string): string => `.markdown-preview-view[${PIN_ATTR}="${id}"] .internal-embed { overflow-anchor: none !important; }`;

/** Resolves a link path from `sourcePath` to a vault path (`metadataCache.getFirstLinkpathDest(...)?.path`), or null. */
export type LinkResolver = (linkpath: string, sourcePath: string) => string | null;

/** The rule text a held pin needs: the sizer floor, plus the anchoring stop for a host pin. */
const ruleText = (held: { id: string; px: number; host: boolean }): string =>
	held.host ? `${pinRule(held.id, held.px)}\n${anchorRule(held.id)}` : pinRule(held.id, held.px);

/** The scroller's own sizer (a direct child, the node the rule targets) and its inline min-height in px, or NaN. */
function sizerInlineMinHeight(scroller: HTMLElement): number {
	const sizer = scroller.querySelector<HTMLElement>(':scope > .markdown-preview-sizer');
	return sizer ? parseFloat(sizer.style.minHeight) : NaN;
}

/** The scroller's own vertical padding (0 when unreadable): the part of scrollHeight the sizer's min-height does not hold. */
function verticalPadding(el: HTMLElement, win: Window): number {
	const cs = win.getComputedStyle(el);
	return (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
}

/**
 * SC-479: does `scroller` show a DSE block from an embed of `path`? Every `.internal-embed` in the rendered view is
 * checked, nested ones included (A embeds N embeds B: the inner embed's `src` names B). `src` is the link as written;
 * the subpath (`#heading`, `#^block`) is dropped, so `![[B#Section]]` counts as B. Each link is resolved from the path
 * of the note that WRITES it: the host's path for a top-level embed, and for a nested one the note its enclosing embed
 * resolved to (the DOM nests an embed's content inside the embed element, so the chain is read off the ancestors, one
 * `closest` per level). A link that cannot be resolved falls back to the host's path, which can only pin one view too
 * many (bounded by the backstop), never miss one.
 * Only embeds that contain a DSE block count: nothing else of ours can collapse them.
 * SC-522: `scroller` may itself be an embed (a Live Preview host's embed widget, a direct `.cm-content` child, is the
 * `.internal-embed`): it is then checked too, with its link resolved from the host's path. A Reading scroller never
 * matches, so SC-479's behaviour is unchanged.
 */
export function embedsBlockOf(scroller: HTMLElement, path: string, hostPath: string, resolveLink: LinkResolver): boolean {
	const target = new Map<Element, string | null>();
	const resolved = (embed: Element): string | null => {
		if (target.has(embed)) return target.get(embed) ?? null;
		const parent = embed.parentElement?.closest('.internal-embed[src]');
		const linkpath = (embed.getAttribute('src') ?? '').split('#')[0];
		const resolvedPath = linkpath ? resolveLink(linkpath, (parent && resolved(parent)) || hostPath) : null;
		target.set(embed, resolvedPath);
		return resolvedPath;
	};
	const embeds = Array.from(scroller.querySelectorAll<HTMLElement>('.internal-embed[src]'));
	if (scroller.matches('.internal-embed[src]')) embeds.unshift(scroller);
	for (const embed of embeds) {
		if (embed.querySelector('[data-dse-element]') && resolved(embed) === path) return true;
	}
	return false;
}

/**
 * SC-479 r6: should this HOST pin also exclude the host's embeds from scroll anchoring? Decided at pin time from the
 * viewport: yes when a DSE root inside an embed intersects it, or when no DSE-bearing embed does; no when it meets a
 * DSE-bearing embed but none of that embed's DSE roots (see the header: THE EMBED STOP IS GATED BY WHERE THE READER IS).
 */
function embedStopWanted(scroller: HTMLElement): boolean {
	const view = scroller.getBoundingClientRect();
	const onScreen = (el: Element): boolean => {
		const r = el.getBoundingClientRect();
		return r.bottom > view.top && r.top < view.bottom;
	};
	if (Array.from(scroller.querySelectorAll('.internal-embed [data-dse-element]')).some(onScreen)) return true; // (i)
	return !Array.from(scroller.querySelectorAll('.internal-embed')).some((embed) => embed.querySelector('[data-dse-element]') && onScreen(embed)); // (ii) / (iii)
}

/** The slice of MarkdownView `pinReadingViewsOf` reads (duck-typed: the jest mock has no MarkdownView). */
interface ReadingViewLike {
	file?: { path: string } | null;
	getMode?: () => string;
	previewMode?: { containerEl?: HTMLElement };
}

interface HeldPin {
	/** The window that owns the backstop's timers — a popout preview has its own (cf. view.ts's use of
	 *  `ownerDocument.defaultView` for the same reason). */
	readonly win: Window;
	/** SC-472: releases the pin when the redraw never comes (redrawBackstop.ts). */
	readonly backstop: Backstop;
	/** SC-472: the roots of ours in the scroller at the last arm; the redraw replaces or re-inserts one of them. */
	roots0: Set<Element>;
	/** SC-472: the section each root of `roots0` sat in at the last arm (an adopted view is put back under a NEW one). */
	parents0: Map<Element, Element | null>;
	/** SC-472: evidence of a re-render was seen since the last arm (`redrawStarted`). */
	started: boolean;
	/** SC-472: `sizersAt` at the last arm. */
	sizers0: Map<Element, number>;
	/** SC-472: the sizers of `sizers0` that were already collapsed at the last arm (a collapse seen later is the evidence, not these). */
	collapsed0: Set<Element>;
	/** SC-472 r4: the Reading view this pin protects and the note it showed at arm time; a pin whose view shows another note is dropped. */
	view: ReadingViewLike | null;
	path: string | null;
	/** SC-472: the pending end-of-redraw check (one animation frame after a watched mutation). */
	check: number | null;
	/** The height being held (the rule's px). Only ever raised: by a re-pin or by `observer`. */
	px: number;
	/** The attribute value keying this pin's rule. */
	readonly id: string;
	/** The rule's `<style>`, in the scroller's own document head. */
	readonly style: HTMLStyleElement;
	/** Keeps `px` at or above Obsidian's latest inline sizer min-height; null where the window has no MutationObserver. */
	observer: MutationObserver | null;
	/** SC-479: pinned as the host of an embed of the written note AND the viewport gate wanted the stop (`embedStopWanted`): its rule also stops the host's embeds being scroll anchors. Only ever set. */
	host: boolean;
}

/**
 * Plugin-scoped. One instance is created per `registerFrameworkElements` call and shared by
 * every ReadingModeBlockHost, so two blocks in the same note share (rather than fight over)
 * their common scroller's pin, and `releaseAll()` on plugin unload cannot leave a stray
 * `!important` rule (and its `<style>`, in whichever window it went) behind for a scroller the plugin no longer owns.
 */
export class PreviewScrollPin {
	private readonly pins = new Map<HTMLElement, HeldPin>();

	/**
	 * Hold the reading-view scroller containing `containerEl` at its current height until
	 * the redraw it guards is over (or the backstop, PIN_TTL_MS + 30 painted frames, gives up). Call synchronously immediately before a write that will make Obsidian
	 * rebuild the preview; a no-op (and safe) anywhere else.
	 */
	pin(containerEl: HTMLElement): void {
		const inner = containerEl.closest<HTMLElement>('.markdown-preview-view');
		if (!inner) return; // sidebar / canvas / LP: not a reading-view scroller
		// SC-479: inside an embed the nearest `.markdown-preview-view` is the embed's own (it never
		// scrolls); the scroller that can lose its position is the OUTERMOST one, the host note's.
		let scroller = inner;
		for (let up = inner.parentElement?.closest<HTMLElement>('.markdown-preview-view'); up; up = up.parentElement?.closest<HTMLElement>('.markdown-preview-view')) scroller = up;
		this.pinScroller(scroller, scroller !== inner);
	}

	/**
	 * SC-470: hold every open Reading view of `path` that shows a DSE block. Called from the
	 * vault `modify` event, which fires before any view of the note starts its rebuild (see the
	 * header), for our own writes and for everyone else's. A view already pinned by the
	 * writer is re-pinned, never lowered (see `pinScroller`); the release is re-armed a few ms later.
	 */
	pinReadingViewsOf(workspace: Workspace, path: string, resolveLink?: LinkResolver): void {
		for (const leaf of workspace.getLeavesOfType('markdown')) {
			const view = leaf.view as unknown as ReadingViewLike;
			if (!view.file || view.getMode?.() !== 'preview') continue;
			const own = view.file.path === path;
			// SC-479: a view of ANOTHER note is pinned when it shows a DSE block embedded from `path`.
			if (!own && !resolveLink) continue;
			// `previewMode.containerEl` is `.markdown-reading-view`; its scroller is the child (measured, 1.14.4).
			const scroller = view.previewMode?.containerEl?.querySelector<HTMLElement>(':scope > .markdown-preview-view');
			if (!scroller) continue;
			if (own ? !scroller.querySelector('[data-dse-element]') : !embedsBlockOf(scroller, path, view.file.path, resolveLink!)) continue; // nothing of ours can collapse it
			try {
				this.pinScroller(scroller, !own, view);
			} catch (err) {
				console.warn('[DSE] scroll pin failed for a reading view', err);
			}
		}
	}

	private pinScroller(scroller: HTMLElement, host = false, view: ReadingViewLike | null = null): void {
		const doc = scroller.ownerDocument;
		const win = doc.defaultView;
		if (!win || !doc.head) return;
		this.sweep();

		const existing = this.pins.get(scroller);
		if (existing && !existing.view && view) {
			existing.view = view; // the writer's pin() knows no view; the `modify` pin that follows it does
			existing.path = view.file?.path ?? null;
		}
		if (existing) {
			// A re-pin (rapid clicking, autosave) re-arms the release and never lowers the height; it
			// raises it to the sizer's current inline min-height or the content height when either
			// is larger (see the header: RE-PINS).
			if (host && !existing.host && embedStopWanted(scroller)) {
				existing.host = true; // a note's own pin that is now also a host pin: add the embed anchoring stop
				existing.style.textContent = ruleText(existing);
			}
			this.raise(existing, Math.max(sizerInlineMinHeight(scroller), scroller.scrollHeight - verticalPadding(scroller, win)));
			this.arm(existing, scroller); // SC-472: wait for THIS write's redraw (one that started before it does not count)
			return;
		}

		// Nothing can be clamped away if the document does not scroll, or if the user is
		// already at the top. Skipping those (much the commonest case) means the pin —
		// and its phantom scroll space — only ever exists when it is actually earning
		// its keep.
		if (scroller.scrollTop <= 0) return;
		if (scroller.scrollHeight <= scroller.clientHeight) return;

		host = host && embedStopWanted(scroller); // the embed anchoring stop only where it does not cost the reader (header)
		// SC-472: the sizer's height, not the scroller's: scrollHeight includes the scroller's vertical padding (64px on 1.15.0), so
		// the first pin added that much phantom space below the note (a reader parked at its end was snapped back by it at release).
		// Re-pins already subtract it.
		const px = scroller.scrollHeight - verticalPadding(scroller, win);
		const id = String(++nextPinId);
		// The rule first (created whole, then appended to <head>), then the attribute that selects it. The bare
		// global `createEl` (not `doc.head.createEl`): this is the transient scroll-pin rule, not a stylesheet to
		// load, and appending it adopts it into `doc`, which may be a popout window's document.
		const style = createEl('style', { attr: { [STYLE_ATTR]: id }, text: ruleText({ id, px, host }) });
		doc.head.appendChild(style);
		scroller.setAttribute(PIN_ATTR, id);
		// SC-472: never mid-redraw: a root of ours still mounting, or a redraw started and not over (the collapsed section can
		// hold no root at all) until the DOM has been quiet for BACKSTOP_REDRAW_QUIET_FRAMES (a redraw that shrank the note)
		const backstop = new Backstop(win, () => this.release(scroller), (quiet) => emptyRoot(scroller) || (held.started && quiet < BACKSTOP_REDRAW_QUIET_FRAMES && !this.redrawDone(scroller, held)));
		const held: HeldPin = { win, backstop, roots0: new Set(), parents0: new Map(), started: false, sizers0: new Map(), collapsed0: new Set(), view, path: view?.file?.path ?? null, check: null, px, id, style, observer: null, host };
		this.arm(held, scroller);
		const MO = (win as Window & { MutationObserver?: typeof MutationObserver }).MutationObserver;
		if (MO) {
			held.observer = new MO((records) => {
				try {
					this.raise(held, sizerInlineMinHeight(scroller));
					held.backstop.noteActivity();
					if (this.navigatedAway(held)) return this.release(scroller);
					if (!held.started) held.started = this.redrawStarted(scroller, held);
					if (held.started) this.scheduleCheck(scroller, held);
				} catch (err) {
					console.warn('[DSE] scroll pin floor update failed', err);
				}
			});
			held.observer.observe(scroller, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
		}
		this.pins.set(scroller, held);
	}

	/** SC-472: (re)start waiting for a redraw from now: the roots and sizer heights it must restore, and the backstop. */
	private arm(held: HeldPin, scroller: HTMLElement): void {
		this.cancelCheck(held); // a check queued by the redraw that began before this arm must not judge the new one
		held.observer?.takeRecords(); // ...nor the records still queued from it (a re-pin dispatched inside the same delivery)
		held.roots0 = new Set(Array.from(scroller.querySelectorAll(ROOT)));
		held.parents0 = new Map(Array.from(held.roots0, (r) => [r, r.parentElement]));
		held.started = false;
		const before = held.sizers0;
		held.sizers0 = sizersAt(scroller);
		// A re-pin that lands while a sizer is collapsed must not lower what the redraw has to restore (the pin's own floor
		// is never lowered either): keep the higher of the two.
		for (const [key, v] of held.sizers0) {
			const was = before.get(key);
			if (was !== undefined && Number.isFinite(was) && !(v >= was)) held.sizers0.set(key, was);
		}
		held.collapsed0 = new Set(Array.from(held.sizers0.keys()).filter((key) => this.collapsed(scroller, held, key)));
		held.backstop.arm();
	}

	private cancelCheck(held: HeldPin): void {
		if (held.check === null) return;
		if (typeof held.win.requestAnimationFrame === 'function') held.win.cancelAnimationFrame(held.check);
		else held.win.clearTimeout(held.check);
		held.check = null;
	}

	/** SC-472: the inline min-height of the sizer `key` stands for (the scroller's own, or an embed's inner one), NaN if none. */
	private sizerNow(scroller: HTMLElement, key: Element): number {
		const z = key === scroller ? scroller.querySelector<HTMLElement>(':scope > .markdown-preview-sizer') : key.querySelector<HTMLElement>('.markdown-preview-sizer');
		return z ? parseFloat(z.style.minHeight) : NaN;
	}

	/** SC-472: is the sizer `key` lower now than it was at the last arm (beyond the 2 px tolerance)? */
	private collapsed(scroller: HTMLElement, held: HeldPin, key: Element): boolean {
		const v0 = held.sizers0.get(key);
		if (v0 === undefined || !Number.isFinite(v0) || !key.isConnected) return false;
		return this.sizerNow(scroller, key) < v0 - 2;
	}

	/**
	 * SC-472: has Obsidian RE-RENDERED since the last arm? Evidence, either of: (a) a protected sizer fell below its arm-time
	 * height (a collapse); (c) an arm-time root is back under a section it was not in at the arm (an adopted view put into
	 * the new section). Nothing else counts. A root leaving or re-entering the document is NOT evidence: Obsidian's scroll
	 * virtualisation does that to a reader who scrolls, with the sizer untouched (SC-472 r3). Neither is a root of ours that
	 * is new since the arm: Obsidian renders a block for the first time when the reader scrolls it into view (SC-472 r5: a
	 * second tracker scrolled in during a late redraw released the pin, 10111 -> 6544; stock holds). Every redraw Obsidian
	 * makes of a DSE block collapses the sizer (the reason the pin exists), so waiting for (a) or (c) misses none; a redraw
	 * with neither leaves the sizer up, and the backstop (about 3 s) cannot clamp.
	 */
	private redrawStarted(scroller: HTMLElement, held: HeldPin): boolean {
		for (const key of held.collapsed0) if (!this.collapsed(scroller, held, key)) held.collapsed0.delete(key); // back up since the arm: the next collapse is a new one
		for (const key of held.sizers0.keys()) if (!held.collapsed0.has(key) && this.collapsed(scroller, held, key)) return true; // (a)
		for (const root of held.roots0) if (root.isConnected && root.parentElement !== held.parents0.get(root)) return true; // (c)
		return false;
	}

	/** SC-472 r4: does this pin's Reading view show another note than the one it was armed for (the leaf navigated)? */
	private navigatedAway(held: HeldPin): boolean {
		return !!held.view && held.path !== null && (held.view.file?.path ?? null) !== held.path;
	}

	/** SC-472 r4: drop every pin whose Reading view now shows another note (the workspace `file-open` handler; also checked on each mutation and pin call). */
	releaseNavigated(): void {
		for (const [scroller, held] of [...this.pins]) {
			if (this.navigatedAway(held)) this.release(scroller);
		}
	}

	/** SC-472: one frame after a mutation during the redraw, release if the redraw is over (`redrawDone`). */
	private scheduleCheck(scroller: HTMLElement, held: HeldPin): void {
		if (held.check !== null) return;
		const run = (): void => {
			held.check = null;
			if (this.pins.get(scroller) === held && this.redrawDone(scroller, held)) this.release(scroller);
		};
		held.check = typeof held.win.requestAnimationFrame === 'function' ? held.win.requestAnimationFrame(run) : held.win.setTimeout(run, 0);
	}

	/**
	 * SC-472: the redraw is over when every root of ours in the scroller is mounted and every protected sizer is back at its
	 * arm-time inline min-height (the scroller's own: at least as high as the viewport's bottom needs, so dropping the floor
	 * cannot clamp). A redraw that leaves a sizer lower (a block deleted) is not "over" here: the backstop releases it.
	 */
	private redrawDone(scroller: HTMLElement, held: HeldPin): boolean {
		if (emptyRoot(scroller)) return false;
		const need = scroller.scrollTop + scroller.clientHeight - verticalPadding(scroller, held.win);
		for (const [key, v0] of held.sizers0) {
			if (!Number.isFinite(v0) || !key.isConnected) continue;
			const cur = this.sizerNow(scroller, key);
			if (!(cur >= (key === scroller ? Math.min(v0, need) : v0) - 2)) return false;
		}
		return true;
	}

	/** Raise the held height (never lower it) and rewrite the pin's rule. */
	private raise(held: HeldPin, px: number): void {
		if (!Number.isFinite(px) || px <= held.px) return;
		held.px = px;
		held.style.textContent = ruleText(held);
	}

	/** Drop pins whose scroller left the document or whose window was closed (a closed window's backstop never fires). */
	private sweep(): void {
		for (const [scroller, held] of [...this.pins]) {
			if (!scroller.isConnected || held.win.closed || this.navigatedAway(held)) this.release(scroller);
		}
	}

	/** Release every pin held in `win` (the workspace `window-close` handler). */
	releaseWindow(win: Window): void {
		for (const [scroller, held] of [...this.pins]) {
			if (held.win === win) this.release(scroller);
		}
	}

	/** Drop the pin on one scroller (idempotent). */
	release(scroller: HTMLElement): void {
		const held = this.pins.get(scroller);
		if (!held) return;
		this.pins.delete(scroller);
		held.backstop.cancel();
		this.cancelCheck(held);
		held.observer?.disconnect();
		scroller.removeAttribute(PIN_ATTR);
		held.style.remove();
	}

	/** Drop every outstanding pin. Registered as plugin-unload cleanup. */
	releaseAll(): void {
		for (const scroller of [...this.pins.keys()]) this.release(scroller);
	}
}
