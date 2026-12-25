// SC-340 (spec §6.1–§6.4) — the ViewRegistry: a plugin-scoped Component that OWNS every
// reading-mode ElementView, so a view can outlive the section it was drawn in.
//
// Why ownership lives here from the start: Obsidian's Component.removeChild always unloads
// (B8), so a view that was ever a child of the block's MarkdownRenderChild could never be
// rescued. The render child now only SIGNALS: when the host's CURRENT render child unloads,
// the host calls release(), which unloads the view — Components unload their own registered
// callbacks LIFO, so the flush-on-unload (registered first, at mount) runs AFTER callbacks
// registered later (e.g. a modal's close).
//
// Adoption (Task 4) adds claim tickets: host.replaceSource records the body it is about to
// write (noteWrite) BEFORE Vault.process, because Obsidian fires `modify` and runs the new
// section's code-block processor inside/just after it (B1, B2). The processor then asks
// claim(docId, sourcePath, source) whether a live view wrote exactly this body.
import { Component } from 'obsidian';
import type { ReadingModeBlockHost } from './ReadingModeBlockHost';
import { normalizeBody } from './ReadingModeBlockHost';
import { stashForReplug } from './replugRemount';
import { PressCarry } from './pressCarry';

/** A write's claim ticket is valid this long (spec §6.2; the rebuild arrives ~5 ms after modify). */
export const CLAIM_WINDOW_MS = 3000;

/** One write's claim ticket: valid for CLAIM_WINDOW_MS, consumed by the rebuild it caused. */
export interface ClaimTicket {
	body: string;
	at: number;
}

export interface ViewRegistryEntry {
	readonly view: Component;
	readonly host: ReadingModeBlockHost;
	readonly root: HTMLElement;
	/** Bodies this view wrote, oldest first; each one is a ticket for one rebuild. */
	tickets: ClaimTicket[];
	/** True between a successful claim() and finishClaim(). */
	claiming: boolean;
	released: boolean;
	/** Why the entry was released (diagnostics; the gate reads it). */
	releasedBy: string | null;
}

/** The index of the NEWEST ticket (scanning from the end — tickets are oldest-first) that is
 *  still within CLAIM_WINDOW_MS of `at` and whose normalized body equals `wanted`. -1 if none.
 *  (Array.prototype.findLastIndex needs an ES2023 lib the project doesn't target — ES6/ES7.) */
function findLastMatchingTicketIndex(tickets: Array<{ body: string; at: number }>, at: number, wanted: string): number {
	for (let i = tickets.length - 1; i >= 0; i--) {
		if (at - tickets[i].at < CLAIM_WINDOW_MS && normalizeBody(tickets[i].body) === wanted) return i;
	}
	return -1;
}

/** The slice of ElementView the registry reads to answer pendingWrites(). */
interface WriteTrackingView {
	hasPendingWrite(): boolean;
	flushPendingWrite(): void;
}

export interface ViewRegistryStats {
	claims: number;
	misses: number;
	releases: number;
	ambiguous: number;
	collisions: number;
}

export class ViewRegistry extends Component {
	/** Kill switch (spec §6.6): false = claim() always misses = today's behaviour. */
	enabled: boolean;
	readonly stats: ViewRegistryStats = { claims: 0, misses: 0, releases: 0, ambiguous: 0, collisions: 0 };
	private readonly entries = new Set<ViewRegistryEntry>();
	/** SC-544: set while `flushPendingWrites` runs, so a sibling's nested call returns at once (see there). */
	private flushingPendingWrites = false;
	private readonly now: () => number;
	/** GitHub #342 / #368: a mouse or Space press whose card is redrawn before it comes up (pressCarry.ts). */
	readonly presses = new PressCarry(() => this.liveEntries());

	constructor(options: { enabled: boolean; now?: () => number }) {
		super();
		this.enabled = options.enabled;
		this.now = options.now ?? (() => Date.now());
	}

	get size(): number {
		return this.entries.size;
	}

	liveEntries(): readonly ViewRegistryEntry[] {
		return [...this.entries];
	}

	/**
	 * SC-408: the live entries whose view still has an edit on its way to disk (a persist()
	 * waiting out its debounce, or a replaceSource() write in flight). Empty = write-idle.
	 * The e2e driver polls this to prove a negative ("nothing was written") without a fixed
	 * quiet window. Views that do not track writes (no hasPendingWrite) never appear.
	 */
	pendingWrites(): readonly ViewRegistryEntry[] {
		return [...this.entries].filter((e) => (e.view as Partial<WriteTrackingView>).hasPendingWrite?.() === true);
	}

	/**
	 * SC-544: write now every OTHER live view of `sourcePath` whose edit is still waiting out its debounce. A host calls this just
	 * before it writes the note: the write makes Obsidian redraw the note's identical blocks and hand old elements to twins (Reading
	 * view, Live Preview code blocks and callouts alike), so an edit flushed after that rebuild would be placed through an element
	 * that now sits on a twin. Flushed here, each edit's section is read while its element is still on its own block.
	 *
	 * Re-entrancy: a sibling's flush runs its own `replaceSource`, which calls this again. That nested call returns at once: this loop
	 * already reaches every sibling, and a nested loop would flush the WRITER's own waiting view (`except` only guards the direct call)
	 * and put the writes in the reverse order. So the writes are enqueued in the order the views were mounted, once each, and the writer's own write comes last. Reset in a `finally`, so a throw
	 * from a sibling's write cannot leave the guard on.
	 */
	flushPendingWrites(sourcePath: string, except: ViewRegistryEntry | null): void {
		if (this.flushingPendingWrites) return;
		this.flushingPendingWrites = true;
		try {
			for (const entry of [...this.entries]) {
				if (entry === except || entry.released || entry.host.sourcePath !== sourcePath) continue;
				(entry.view as Partial<WriteTrackingView>).flushPendingWrite?.();
			}
		} finally {
			this.flushingPendingWrites = false;
		}
	}

	/** Take ownership of a freshly mounted reading-mode view. */
	own(view: Component, host: ReadingModeBlockHost, root: HTMLElement): ViewRegistryEntry {
		const entry: ViewRegistryEntry = { view, host, root, tickets: [], claiming: false, released: false, releasedBy: null };
		this.entries.add(entry);
		host.attachEntry(entry);
		this.presses.watch(entry);
		this.addChild(view);
		// SC-340 fix round 1 (Important-1): the host's render child can have unloaded WHILE
		// this view was still being built (prepareModel's refs/validation await outlives the
		// section it started under) — own() runs after that race is already lost, so check the
		// host's own record of it rather than relying on a release() that already happened.
		if (host.renderChildGone) this.release(entry, 'render-child-gone-before-own');
		return entry;
	}

	/** Record a claim ticket for `body` (called by the host BEFORE Vault.process). Returns
	 *  the ticket so the caller can drop it again (dropTicket) if the write turns out to
	 *  change nothing — see dropTicket's doc. */
	noteWrite(entry: ViewRegistryEntry, body: string): ClaimTicket {
		const at = this.now();
		const ticket: ClaimTicket = { body, at };
		if (entry.released) return ticket;
		entry.tickets = entry.tickets.filter((t) => at - t.at < CLAIM_WINDOW_MS);
		entry.tickets.push(ticket);
		return ticket;
	}

	/** GH #249: whether this entry holds a ticket for `body` that is still within CLAIM_WINDOW_MS. Consumes nothing. */
	hasTicket(entry: ViewRegistryEntry, body: string): boolean {
		return findLastMatchingTicketIndex(entry.tickets, this.now(), normalizeBody(body)) >= 0;
	}

	/**
	 * SC-340 Task 4 review (carried fix): a write that changes nothing on disk ('abort',
	 * 'miss', or a spliced body identical to what was already there) causes no rebuild, so
	 * its ticket would otherwise linger up to CLAIM_WINDOW_MS and could let claim() hand
	 * this view to an unrelated rebuild of an identical-body TWIN block. Removes exactly
	 * that one ticket (by reference); a no-op if it was already consumed/expired/removed.
	 */
	dropTicket(entry: ViewRegistryEntry, ticket: ClaimTicket): void {
		const index = entry.tickets.indexOf(ticket);
		if (index >= 0) entry.tickets.splice(index, 1);
	}

	/**
	 * SC-340 §6.2: the ONE live, unclaimed view in this rendered document (docId) and file
	 * whose recent own write produced exactly `body`. Consumes that ticket and older ones.
	 */
	claim(docId: string, sourcePath: string, body: string): ViewRegistryEntry | null {
		if (!this.enabled) return null;
		const at = this.now();
		const wanted = normalizeBody(body);
		const hits: Array<{ entry: ViewRegistryEntry; index: number }> = [];
		for (const entry of this.entries) {
			if (entry.released || entry.claiming) continue;
			if (!(entry.view as unknown as { _loaded: boolean })._loaded) continue;
			if (entry.host.docId !== docId || entry.host.sourcePath !== sourcePath) continue;
			// Final review fix: a matching ticket is not enough on its own. A view writes X then
			// Y; Y's rebuild never comes (preview hidden in Source mode); an external revert/undo
			// then puts the disk back to exactly X within CLAIM_WINDOW_MS. That rebuild's ticket
			// search still finds the (unconsumed) X ticket and would hand the view back — but the
			// view's own model/knownBody has already moved on to Y, so the view no longer matches
			// the document it would be claiming against. Require the CANDIDATE'S CURRENT known
			// body to also equal what the rebuild wants, not just one of its past tickets. A normal
			// adoption (including a coalesced A, B, A) always satisfies this — the ticket that
			// matches is always the one that produced the view's current knownBody.
			if (normalizeBody(entry.host.lastKnownBody ?? '') !== wanted) continue;
			// Fix round 1 (M-2): spec §6.2 — "the entry with the newest ticket wins". Tickets
			// are oldest-first, so the LAST matching index is the newest matching ticket — a
			// coalesced rebuild for writes A, B, A must match the SECOND A, not the first
			// (findIndex would pick the oldest and leave ['B','A'] stranded live).
			const index = findLastMatchingTicketIndex(entry.tickets, at, wanted);
			if (index >= 0) hits.push({ entry, index });
		}
		if (hits.length === 0) {
			this.stats.misses++;
			return null;
		}
		if (hits.length > 1) this.stats.ambiguous++;
		hits.sort((a, b) => b.entry.tickets[b.index].at - a.entry.tickets[a.index].at);
		const { entry, index } = hits[0];
		// Spec §4 B4 / §6.2: two live views of the SAME block under ONE docId means docId no
		// longer tells instances apart — refuse, so the view can never go to the wrong one.
		// Fix round 1 (I-1): compare LIVE positions (host.getBlockInfo(), which re-reads the
		// section AND refreshes the host's cache), not the cached lastKnownLineStart alone —
		// that cache only refreshes when a host happens to read its own section, and under B5
		// an edit above the block re-renders neither instance, so two hosts at the SAME true
		// block can carry different STALE cached lines and slip past a cache-only comparison.
		// SC-481: the winner's line is where its write LANDED. Its element can already be Obsidian's reuse for an
		// identical block below (the old element moves to the twin's line without a processor call), and a live read of
		// that element reports the twin's line: it then equals the discarded twin's remembered line and a first write to
		// the upper of two identical blocks looked like a second copy of one block. (No write recorded: read it live.)
		const winnerLine = entry.host.lastWriteLineStart ?? entry.host.getBlockInfo()?.lineStart ?? entry.host.lastKnownLineStart;
		for (const other of this.entries) {
			if (other === entry || other.released) continue;
			if (other.host.docId !== docId || other.host.sourcePath !== sourcePath) continue;
			// Fix round 1 (Minor-2): a leaked entry whose CURRENT render child never loaded is
			// not a real second instance of anything on screen — without this, one leaked
			// never-loaded entry at this docId+line would collide with EVERY later claim for
			// that block, forever, silently disabling adoption for it.
			if (!other.host.renderChildLoaded) continue;
			const otherLine = other.host.getBlockInfo()?.lineStart ?? other.host.lastKnownLineStart;
			// Fix round 1 (Minor-3): either side's line never having resolved (null, live read
			// AND cache both) can't be proven to collide with anything — skipped, not matched.
			if (winnerLine === null || otherLine === null) continue;
			if (otherLine === winnerLine) {
				this.stats.collisions++;
				return null;
			}
		}
		entry.tickets.splice(0, index + 1);
		entry.claiming = true;
		this.stats.claims++;
		return entry;
	}

	finishClaim(entry: ViewRegistryEntry): void {
		entry.claiming = false;
	}

	/** SC-602: told of every release while the entry's root is still in place (livePreviewFocusCarry.ts). Must not throw. */
	beforeRelease: ((entry: ViewRegistryEntry, reason: string) => void) | null = null;

	/** Unload a view for real. Idempotent. Its registered flush-on-unload writes first. */
	release(entry: ViewRegistryEntry, reason: string): void {
		if (entry.released) return;
		try {
			this.beforeRelease?.(entry, reason);
		} catch (err) {
			console.warn('[DSE] beforeRelease hook failed', err);
		}
		entry.released = true;
		entry.releasedBy = reason;
		entry.claiming = false;
		this.entries.delete(entry);
		this.stats.releases++;
		this.removeChild(entry.view);
	}

	onunload(): void {
		this.presses.dispose();
		// The children (views) were already unloaded, LIFO, before this runs: each flushed its pending write first.
		// SC-545: leave the cards Obsidian will not redraw (Live Preview callout and embed widgets) for the next instance, while the
		// entries still know their elements. Before the entries are cleared.
		stashForReplug(this.entries);
		for (const entry of this.entries) {
			entry.released = true;
			entry.releasedBy = 'registry-unload';
		}
		this.entries.clear();
	}
}
