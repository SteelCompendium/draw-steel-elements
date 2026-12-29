// Plan 15 Task 3 (D9 §2.2) — the /ds EditorSuggest scaffolder. One suggester covers every
// element: type "/ds", filter by name/alias, pick, and the trigger token is REPLACED with
// the scaffold (start..end only — the rest of the line is kept, on a line of its own below the block). First-class Obsidian
// API; works in source mode + Live-Preview editing (independent of the LP render deferral).
import { EditorSuggest } from 'obsidian';
import type { App, Editor, EditorPosition, EditorSuggestContext, EditorSuggestTriggerInfo, TFile } from 'obsidian';
import { stampControl } from '@/framework/kit/controlId';
import { isDefinitionHidden } from '@/framework/registry';
import type { ElementDefinition, ElementRegistry } from '@/framework/registry';
import { insertBlock, insertRefusalFor } from './blockInsert';
import { buildScaffold } from './scaffold';
import { decideStalePick, markPicked } from './stalePick';

/** `/ds` optionally followed by a query, anchored to a word boundary so it never fires mid-word. */
const TRIGGER = /(?:^|\s)\/ds([a-z-]*)$/i;

// Trap guarded here (not deferred to Task 4's in-fence autocomplete): without this, typing "/ds" as free text INSIDE existing structure (as part of a
// value, in an unrelated ```js block, in the note's properties) would open this list, for a pick that must not be written there. The guard is the insert's
// own refusal (#259: `insertRefusalFor`, the position scan `insertBlock` runs at the write), asked for the typed token: a fence of any language, a block
// indented under a list item or in a callout, a fence's opening line after its marker and the properties all keep it closed.
// Task 4's DsSchemaSuggest is a *different* suggester that does the opposite, for a ds-* fence only: key/enum completion inside it, by a simpler scan
// of its own (`scanOpenFence`, ./fenceScan).

export class DsElementSuggest extends EditorSuggest<ElementDefinition> {
	constructor(
		app: App,
		private readonly registry: ElementRegistry,
	) {
		super(app);
	}

	onTrigger(cursor: EditorPosition, editor: Editor, _file: TFile | null): EditorSuggestTriggerInfo | null {
		const before = editor.getLine(cursor.line).slice(0, cursor.ch);
		const m = TRIGGER.exec(before);
		if (!m) return null;
		const tokenLength = m[1].length + 3; // "/ds" + query
		const start = { line: cursor.line, ch: cursor.ch - tokenLength };
		if (insertRefusalFor(editor, { start, end: cursor }) !== null) return null; // reads the whole note, so only once a token is there
		return { start, end: cursor, query: m[1].toLowerCase() };
	}

	getSuggestions(context: EditorSuggestContext): ElementDefinition[] {
		const q = context.query;
		// SC-190: `hidden` defs (e.g. `ds-hero`) stay registered but never appear in `/ds` —
		// this is a discovery surface, and the whole point is that nobody stumbles onto it.
		const advertised = this.registry.all().filter((d) => !isDefinitionHidden(d));
		if (q === '') return advertised;
		return advertised.filter((d) => d.name.toLowerCase().includes(q) || d.aliases.some((a) => a.includes(q)));
	}

	renderSuggestion(def: ElementDefinition, el: HTMLElement): void {
		// SC-443: the row is the control (obsidian delegates the click to `.suggestion-item` and the keys to the list's scope).
		stampControl(el, 'authoring.ds.item');
		el.createDiv({ cls: 'dse-suggest__title', text: def.name });
		el.createDiv({ cls: 'dse-suggest__alias', text: def.aliases[0] });
	}

	selectSuggestion(def: ElementDefinition, _evt: MouseEvent | KeyboardEvent): void {
		if (!this.context) return;
		const { editor, file, start, end, query } = this.context;
		// SC-675: the block gets its own lines (text before / after the token stays on separate lines, every line carries the list / callout prefix).
		// #259: no list opens inside a block or the properties, and a pick from a list that was open when the note changed around its token writes
		// nothing there and shows no Notice (the trigger run below answers null); the typed token stays as typed.
		// SC-682: close the list after EVERY pick, a written one too, and even when the write throws (measured in Obsidian 1.14.4). Obsidian does not
		// close it after an accept: for some blocks, depending on the block and where the token was (Stamina bar and Skills on an empty line, for
		// example), it keeps the old row on screen, the context is already gone so Enter does nothing, and a click is no different; and just after the
		// pick a second Enter picks again with the old token range (a second block written over the first under a list item).
		// Closing it here makes the next Enter a plain new line. SC-679 did the same for the in-block key / value list.
		// SC-693: the context is from before the last edit when the pick follows it within 50-70 ms (Obsidian refreshes it that much later), so the token
		// is read again at the cursor and stalePick.ts decides what to write and where: the fresh range, or nothing.
		try {
			const fresh = this.onTrigger(editor.getCursor(), editor, file);
			const rows = fresh ? this.getSuggestions({ editor, file, ...fresh }) : [];
			const write = decideStalePick({ start, end, query }, fresh, def, rows, (a, b) => a.id === b.id);
			if (write) {
				insertBlock(editor, buildScaffold(write.item), { start: write.start, end: write.end });
				if (write.stale) markPicked(editor); // the key list must not open over the new block on the leftover trigger of the last typed letter
			}
		} finally {
			this.close();
		}
	}
}
