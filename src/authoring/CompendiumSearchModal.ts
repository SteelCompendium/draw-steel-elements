// D6 Task 10 (spec §4.2) — the compendium search modal: fuzzy over `item_name` via
// CompendiumIndex.query (§6), with `type:`/`source:` prefix filters parsed out of the
// search text. The FIRST SuggestModal in this repo (test/mocks/obsidian-core.ts gained a
// minimal mock base in this same commit — see its doc comment).
//
// `cx`-free by design (binding note 2, task-10-brief.md): the modal takes the
// CompendiumIndex directly rather than a RenderContext, so it can be opened from a plain
// editor command with no pipeline/element machinery in scope.
import { Component, SuggestModal } from 'obsidian';
import type { App } from 'obsidian';
import { stampControl } from '@/framework/kit/controlId';
import { guardHoverPreviewClicks } from '@/framework/kit/hoverPreviewGuard';
import { stampTextScaleRoot } from '@/framework/kit/textScaleRoot';
import { prefsForApp } from '@/framework/seams/prefs';
import type { CompendiumEntry, CompendiumIndex } from '@/services/CompendiumIndex';

/** Sentinel `scc` value for the synthetic "Sync compendium" row (empty-index state, spec
 *  §4.2). Not a real code — never resolvable, never rendered as a result outside that one
 *  state — so a NUL-prefixed string can't collide with any real "source/type/item" code. */
const SYNC_CTA_SCC = '\u0000sync-compendium';

/** The synthetic "Sync compendium" row. It is a `CompendiumEntry` without a `file`: there is no
 *  note behind it, and `CompendiumEntry.file` stays non-optional for every real consumer rather than
 *  being loosened for this one placeholder. Narrow a suggestion with {@link isSyncCtaEntry}. */
export type SyncCtaEntry = Omit<CompendiumEntry, 'file'> & { file?: undefined };

/** What the modal lists: real index entries, or the lone sync row of the empty-index state. */
export type CompendiumSuggestion = CompendiumEntry | SyncCtaEntry;

function syncCtaEntry(): SyncCtaEntry {
	return {
		scc: SYNC_CTA_SCC,
		type: '',
		name: 'Sync compendium…',
		source: '',
	};
}

/** True for the synthetic empty-index row `getSuggestions` returns in place of real
 *  results — checked before any `entry.file` access (narrows away to a real entry on false). */
export function isSyncCtaEntry(entry: CompendiumSuggestion): entry is SyncCtaEntry {
	return entry.scc === SYNC_CTA_SCC;
}

export interface CompendiumSearchModalOptions {
	placeholder?: string;
	/** Spec §4.2's empty-index CTA: called instead of the ctor's `onChoose` when the user
	 *  selects the synthetic "Sync compendium" row. Wired by compendiumInsert.ts to the
	 *  plugin's existing `syncCompendium()` (reuses the F2 settings action, per spec). */
	onSyncRequested?: () => void | Promise<void>;
	/** SC-149 — restrict which entries this modal offers at all (applied AFTER the
	 *  `type:`/`source:` query filters, so a user cannot type their way past it). The
	 *  snapshot command uses it to list only the three snapshottable families; omit it
	 *  and every indexed entry is offered, as before. */
	filter?: (entry: CompendiumEntry) => boolean;
	/** SC-601 — the element the target editor lives in (the commands pass the editor's container). When it sits inside a hover preview
	 *  (`.hover-popover`) the modal keeps that preview open for as long as it is open: Obsidian's popover hides itself on the first
	 *  click that reaches its window outside it, which closed the editing preview and sent the later pick into a dead editor. Outside a
	 *  preview nothing changes. See `guardHoverPreviewClicks` (the SC-595 guard `DseModal` uses). */
	anchor?: HTMLElement | null;
}

/** `type:<value>` / `source:<value>` prefix tokens are stripped from the query text and
 *  turned into exact-match CompendiumIndex filters; whatever remains (trimmed, collapsed
 *  whitespace) is the fuzzy `item_name` text. Tokens may appear anywhere in the query and
 *  in either order. */
export function parseCompendiumQuery(query: string): {
	text: string;
	filters: { type?: string; source?: string };
} {
	const filters: { type?: string; source?: string } = {};
	const text = query
		.replace(/(^|\s)(type|source):(\S+)/gi, (_m, _pre, key: string, value: string) => {
			if (key.toLowerCase() === 'type') filters.type = value;
			else filters.source = value;
			return ' ';
		})
		.trim()
		.replace(/\s+/g, ' ');
	return { text, filters };
}

export class CompendiumSearchModal extends SuggestModal<CompendiumSuggestion> {
	/**
	 * SC-422 — lifetime owner of this modal's text-size pref subscription. A SuggestModal is
	 * neither an element root nor a DseModal, so nothing stamps the Small / Control knobs on
	 * it (the type/source chips, the code line and the empty-index hint all read `--dse-fs-*`
	 * roles). Loaded in onOpen, unloaded in onClose: the subscription dies with the modal.
	 * One-shot, like DseModal's `lifecycle` — Obsidian modals are not reopened.
	 */
	private readonly prefsOwner = new Component();

	constructor(
		app: App,
		private readonly index: CompendiumIndex,
		private readonly onChoose: (entry: CompendiumEntry, evt: MouseEvent | KeyboardEvent) => void,
		private readonly opts: CompendiumSearchModalOptions = {},
	) {
		super(app);
		this.setPlaceholder(opts.placeholder ?? 'Search the compendium…');
	}

	onOpen(): void {
		// Modal.onOpen() is declared `Promise<void> | void`; the call is fire-and-forget (the
		// base is a no-op, and DseModal subclasses do the same — see FormModal.onOpen).
		void super.onOpen();
		this.prefsOwner.load();
		// SC-443: the search field is ours to name (obsidian's SuggestModal draws it); the result rows are stamped in renderSuggestion.
		stampControl(this.inputEl, 'authoring.search.input');
		// `modalEl` is the dialog box that holds the input AND the suggestion list; the F3
		// test mock only builds `containerEl`, so fall back to it (same as DseModal.dialogEl).
		stampTextScaleRoot(this.modalEl ?? this.containerEl, prefsForApp(this.app), this.prefsOwner);
		// SC-601: no keymap re-push and no `focusHoverPreviewNow` here, unlike DseModal: this modal is opened by a command or a key with
		// the preview already focused (measured in Obsidian 1.15.1: the popover's capture listener never fires for it), not by a click
		// inside the preview, so the click guard is all it needs.
		if (this.opts.anchor?.closest('.hover-popover')) guardHoverPreviewClicks(this.containerEl, this.prefsOwner);
	}

	onClose(): void {
		this.prefsOwner.unload();
		super.onClose();
	}

	getSuggestions(query: string): CompendiumSuggestion[] {
		// D6 Task 10 binding note 4 (task-10-brief.md): reconciled against Task 2's own
		// `available` divergence (task-2-review.md) rather than gating on manifest
		// presence. Search is a pure read over the frontmatter index CompendiumIndex
		// already maintains — it works the moment ANY code is indexed, regardless of
		// whether that content arrived via an F2 sync (manifest) or was hand-authored/
		// left over from an older install. Manifest presence is a sync-provenance
		// question (F2's concern); "can I search" is an index-nonempty question — this
		// is the practical gate for that.
		if (!this.index.available) return [syncCtaEntry()];
		const { text, filters } = parseCompendiumQuery(query);
		const results = this.index.query(text, filters);
		return this.opts.filter ? results.filter(this.opts.filter) : results;
	}

	renderSuggestion(entry: CompendiumSuggestion, el: HTMLElement): void {
		el.addClass('dse-compendium-suggest');
		// SC-443: obsidian delegates the click (and the keys, through the input) to the row, so the row is the control. The empty-index
		// "Sync compendium" row is a different control from a result row: choosing it starts a sync, not an insert.
		stampControl(el, isSyncCtaEntry(entry) ? 'authoring.search.sync' : 'authoring.search.result');
		if (isSyncCtaEntry(entry)) {
			el.createDiv({ cls: 'dse-compendium-suggest__title', text: entry.name });
			el.createDiv({
				cls: 'dse-compendium-suggest__hint',
				text: 'No compendium indexed yet — select to sync.',
			});
			return;
		}
		// SC-159 — the four fields are a two-LINE layout, not four inline spans. Before
		// this fix the row emitted exactly these nodes with no stylesheet behind them, so
		// the browser laid them out as one inline run and a result read
		// "Goblin Stinkerstatblockmcdm.monsters.v1". The DOM was never the problem; the
		// missing CSS was. Both live together now — `.dse-compendium-suggest` in
		// styles-source.css is the only thing that makes this readable, so if you rename a
		// class here, rename it there.
		//
		// Line 1: the name (prominent) + type/source as muted chips, right-aligned.
		// Line 2: the full SCC code, mono and dimmer — the precise identifier.
		// The chips DO restate what the code's first two segments already say (source is
		// literally `scc.slice(0, scc.indexOf('/'))`, see CompendiumIndex.sourceOf), and
		// that repetition is the point: the code is long and easy to skim past, so the
		// two facts you actually disambiguate on — is this a statblock or a feature, is it
		// from monsters or heroes — get to be short, scannable, and in a fixed position.
		const head = el.createDiv({ cls: 'dse-compendium-suggest__head' });
		head.createSpan({ cls: 'dse-compendium-suggest__name', text: entry.name });
		const meta = head.createDiv({ cls: 'dse-compendium-suggest__meta' });
		// Guarded: a hand-authored note can carry a blank type or source, and an empty
		// chip renders as a stray 2px pill rather than as nothing.
		if (entry.type) meta.createSpan({ cls: 'dse-compendium-suggest__type', text: entry.type });
		if (entry.source)
			meta.createSpan({ cls: 'dse-compendium-suggest__source', text: entry.source });
		el.createEl('code', { cls: 'dse-compendium-suggest__code', text: entry.scc });
	}

	onChooseSuggestion(entry: CompendiumSuggestion, evt: MouseEvent | KeyboardEvent): void {
		if (isSyncCtaEntry(entry)) {
			// SC-646: the catch is empty on purpose. A failure was already reported: by
			// CompendiumSyncService.sync (the "compendium sync failed" Notice and its
			// console.error; it rethrows by design), or logged by syncCompendium's own catch.
			Promise.resolve(this.opts.onSyncRequested?.()).catch(() => {});
			return;
		}
		this.onChoose(entry, evt);
	}
}
