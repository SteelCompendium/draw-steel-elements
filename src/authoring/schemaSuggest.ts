// Plan 15 Task 4 (D9 §5.1) — key/enum autocomplete inside a ds-* fence. A supported
// EditorSuggest (NOT a CM6 extension — the squiggle linter, §5.2, stays deferred per OD-3).
// onTrigger asks the top-down fence scan (./fenceScan `openBlockAt`) which block the cursor
// is in, resolves the element by the fence's language, and offers either property names or, after "key:",
// that key's enum values. Reads def.schema, else authoring.suggestSchema (parsed once per id, cached).
//
// Fix round 1 (review findings):
//  - schemaFor now resolves `allOf` + `$ref` (Finding 1). ds-skills/ds-stam schemas are
//    `type: object` + `allOf: [{$ref: component-wrapper}, {properties: {...}}]` — their own
//    properties live under allOf[1], not the schema root, so the old direct
//    `parsed.properties` read yielded NOTHING for those two elements (autocomplete was dead).
//    The merge/resolve logic (mergeShape/resolveRef) now lives in ./schemaShape (Task 5,
//    D9 §3.1): formModel.ts's fieldsFromSchema needs the SAME allOf/$ref resolution to build
//    form fields for ds-skills/ds-stam, so it was extracted to one shared resolver rather
//    than duplicated. shapeFromSchemaYaml there walks the root plus every allOf entry
//    (recursively, so a nested allOf/$ref also resolves), merging `properties` and
//    `required` from each; `$ref` entries resolve against FRAMEWORK_V2_DEPENDENCY_SCHEMAS —
//    the SAME dependency-schema data ValidationService.addDependencySchema registers into
//    AJV (main.ts onload) — rather than a hand-copied list of component-wrapper property
//    names, so the two stay in sync by construction. That constant lives in
//    ./dependencySchemas (not main.ts): main.ts imports DsSchemaSuggest (via this file), so
//    importing it FROM main.ts here would cycle (main.ts -> schemaSuggest.ts -> main.ts);
//    main.ts re-exports it for existing external call sites (tests, visual-harness) that
//    still `import { ... } from 'main'`.
//  - onTrigger's key-suggestion context bailed on any indented line (Finding 2): the old keyCtx regex matched a bare word at ANY
//    indentation, then resolved it against the flat, top-level property map — so typing an indented key under a nested object (e.g. `t`
//    under ds-roll's `tiers:`) could offer a TOP-LEVEL key (`tiers`) as if it were valid there. A wrong suggestion is worse than none, so
//    indented lines suppressed key suggestions entirely rather than resolve against the wrong scope. Enum-value completion got the same
//    bail: it resolved `key` against the flat top-level map too, so an indented `style:` could name-match a top-level property that is not
//    in scope there.
//
// SC-707 replaced that blanket bail with a scope walk (./schemaPath, `keyScopeAt`). An indented line, or a `- ` list item, is
// resolved against the schema by the block structure above the cursor: each `key:` with an empty value above it, at a smaller indentation,
// opens that key's `properties[key]`; a `- ` steps into the parent's `items`; the first key on a `- key:` line and the keys aligned under
// it are siblings in that entry. The keys (and enum values after `key:`) offered are those of the object the walk ends in, never the top
// level's. It offers NOTHING unless every step resolves to a schema node: flow style (`{` `[`), block scalars (`|` `>`), a multi-line
// quote, tabs, odd indentation, an unknown key, or a list whose entries are not one described object all
// leave the list empty. The top-level lines (no indentation, no `- `) are answered as before, apart from #281's written keys (below).
// The walk reuses schemaShape's one allOf/$ref resolver (`shapeOfNode`, `itemsOfNode`); there is no second one.
//
// #281: the key list, top level included (`topLevelWritten`), leaves out the fields the cursor's object already has above the cursor and
// below it: the scope walk's `written`. Picking one used to write a duplicate key. When the block above does not resolve, nothing is left
// out. The lines below are read down to the block's closing fence, stopping when the cursor's object closes (`linesBelow` says
// when none is read). A line the walk cannot read stops the scan, and only the keys found before it are left out.
//
// SC-707 also lets an element with no `schema` of its own (the initiative tracker, whose parse is its validator) complete through
// `authoring.suggestSchema` — read here and nowhere else (see AuthoringHint).
//
// #398: a block in a callout or a quote, or indented under a list item, is read without the `> ` and the indentation in front of its lines
// (`OpenBlock`), so all of the above holds there as at the left margin. Only a pick's range is in the note's own columns. One difference: in a quoted
// block the key list needs a letter. Obsidian opens a list only after typed input. In a quote its Enter counts as typed input (it writes the
// next `> `); in other blocks it does not. Without this rule every Enter in a quoted block would open the list, and a second Enter would write
// its first key.
import { EditorSuggest } from 'obsidian';
import type { App, Editor, EditorPosition, EditorSuggestContext, EditorSuggestTriggerInfo, TFile } from 'obsidian';
import { stampControl } from '@/framework/kit/controlId';
import { isDefinitionDeferredOff } from '@/framework/registry';
import type { ElementDefinition, ElementRegistry } from '@/framework/registry';
import { nodeFromSchemaYaml, shapeFromSchemaYaml, shapeOfNode, type RawSchemaNode, type SchemaShape } from './schemaShape';
import { linesOf, openBlockAt, type OpenBlock } from './fenceScan';
import { keyScopeAt } from './schemaPath';
import { decideStalePick, markPicked, pickLeftover } from './stalePick';

/** SC-707: the schema text the autocomplete reads — the element's own `schema`, else its suggestions-only `authoring.suggestSchema`
 *  (never read by validation, the form editor or the scaffold; see AuthoringHint). */
function schemaYamlOf(def: ElementDefinition): string | undefined {
	return def.schema || def.authoring?.suggestSchema || undefined;
}

type Props = Record<string, RawSchemaNode | undefined>;

/** #261: one character of a key, as the key list's trigger reads it (`keyCtx`); an accept mid-word replaces through the last of them. */
const KEY_CHAR = /[A-Za-z0-9_-]/;
/** `props`: the properties of the NESTED object the list was resolved in (SC-707); absent for a top-level list, which reads the element's root shape.
 *  `written`: the keys that object already has (#281), left out of the key list. */
type Mode = { kind: 'key'; id: string; props?: Props; written: string[] } | { kind: 'enum'; id: string; key: string; props?: Props };

// SC-707: a line that is not at the top level. Spaces only (a tab in the indentation resolves nothing); an optional `- ` (the first key of a list
// entry); then the key being typed, or `key:` and the value typed so far. Not `-foo`: a word that starts with a dash is not a key being typed here.
const NESTED_KEY = /^( *)(-[ ]+)?((?:[A-Za-z0-9_][A-Za-z0-9_-]*)?)$/;
const NESTED_ENUM = /^( *)(-[ ]+)?([A-Za-z0-9_-]+):[ ]*(\S*)$/;

/** #398: a cheap first check of the note's own line up to the cursor. It passes whatever the key and value patterns of `onTrigger` match, with quote
 *  markers and indentation in front; keep it as wide as they are. */
const TYPED_KEY = /^[\s>]*(?:-[ ]+)?(?:[A-Za-z0-9_-]*|[A-Za-z0-9_-]+:\s*\S*)$/;

/** A line of a block that looks like a fence marker line, also behind quote markers; group 1 is what follows the marker. Which line opens or closes
 *  a block is not decided here (`openBlockAt`). */
const FENCE_LINE = /^(?:>\s?)*[ ]{0,3}(?:`{3,}|~{3,})(.*)$/;

/** #281: the block body under the cursor line, down to the line that closes the block. Nothing when:
 *  - the block has no close yet, or a line that is not one of its lines comes first (`OpenBlock.below`): the block is still being typed, the lines
 *    after it are the note's own text, and a `key:` line there must not hide a field;
 *  - a fence line with an info string comes first: by CommonMark it is text inside this block, but in a note it is almost always the opener of the
 *    next block, so this block is still being typed above it and the close found is that block's. */
function linesBelow(block: OpenBlock): string[] {
	const below = block.below();
	return below && !below.some((text) => FENCE_LINE.exec(text)?.[1].trim()) ? below : [];
}

/** SC-693: which list a mode is (kind, element, enum key, and for a nested list the names of the keys it offers), to tell that a pick is still for the list it was drawn for. */
const listKind = (mode: Mode | null): string => (mode ? [mode.kind, mode.id, mode.kind === 'enum' ? mode.key : '', Object.keys(mode.props ?? {}).join(',')].join('|') : '');

export class DsSchemaSuggest extends EditorSuggest<string> {
	private mode: Mode | null = null;
	private readonly schemaCache = new Map<string, SchemaShape | null>();
	private readonly rootCache = new Map<string, RawSchemaNode | null>();

	constructor(
		app: App,
		private readonly registry: ElementRegistry,
	) {
		super(app);
	}

	/** Resolved (root + allOf + $ref, Finding 1) shape for `id`'s schema, cached per id.
	 *  Shared with formModel.ts's fieldsFromSchema (Task 5) via ./schemaShape — no second
	 *  resolver. */
	private schemaFor(id: string): SchemaShape | null {
		if (!this.schemaCache.has(id)) {
			const def = this.registry.get(id);
			const yaml = def ? schemaYamlOf(def) : undefined;
			const shape = yaml ? shapeFromSchemaYaml(yaml) : null;
			this.schemaCache.set(id, shape);
		}
		return this.schemaCache.get(id) ?? null;
	}

	/** SC-707: the raw schema root for `id` (same text as `schemaFor`), cached per id, for the nested scope walk. */
	private rootFor(id: string): RawSchemaNode | null {
		if (!this.rootCache.has(id)) {
			const def = this.registry.get(id);
			const yaml = def ? schemaYamlOf(def) : undefined;
			this.rootCache.set(id, yaml ? nodeFromSchemaYaml(yaml) : null);
		}
		return this.rootCache.get(id) ?? null;
	}

	/** SC-707: the properties of the object the cursor's key belongs to, resolved from the block structure around the cursor line; null = offer nothing.
	 *  `dashWidth` is the width of the cursor line's `- ` (0 when it has none). #281: for a key list (`withWritten`), also the keys that object
	 *  already has above and below the cursor line (`written`); a value list does not read the lines below. */
	private scopeProps(
		block: OpenBlock,
		where: { id: string; indent: number },
		opts: { dashWidth: number; withWritten: boolean },
	): { props: Props; written: string[] } | null {
		const root = this.rootFor(where.id);
		if (!root) return null;
		const below = opts.withWritten ? linesBelow(block) : [];
		const scope = keyScopeAt(block.above, block.text, below, where.indent, opts.dashWidth, root);
		if (!scope?.node) return null;
		const props = shapeOfNode(scope.node).properties;
		if (Object.keys(props).length === 0) return null;
		return { props, written: scope.written };
	}

	/** #281: the keys a TOP-LEVEL key list leaves out, the block's own top-level keys above and below the cursor line (none when the block
	 *  above does not resolve, or the schema root has no properties). */
	private topLevelWritten(block: OpenBlock, id: string): string[] {
		return this.scopeProps(block, { id, indent: 0 }, { dashWidth: 0, withWritten: true })?.written ?? [];
	}

	onTrigger(cursor: EditorPosition, editor: Editor, _file: TFile | null): EditorSuggestTriggerInfo | null {
		// SC-693: the trigger run the last typed letter left pending lands after a fast pick, on the note exactly as the pick left it ('exact'), or, when a
		// second Enter got in first, on the next empty line within a moment of it ('early', checked below for the key list: an empty VALUE query is always the user's own `: `): not a new list.
		const leftover = pickLeftover(editor, cursor);
		if (leftover === 'exact') return null;

		// The scan reads the whole note, so not for a line that can't be a key or a value: most prose is out after a space or two.
		if (!TYPED_KEY.test(editor.getLine(cursor.line).slice(0, cursor.ch))) return null;
		const block = openBlockAt(linesOf(editor), cursor.line);
		if (!block || !block.lang || cursor.ch < block.start) return null;
		// Don't trigger on a fence-looking line inside the block either (`openBlockAt` has left out the opening and closing line): that's fence
		// syntax, not a key/value body line.
		if (FENCE_LINE.test(block.text)) return null;
		const def = this.registry.get(block.lang);
		// SC-406: a deferred element (switch off) gets no key/enum autocomplete either — its
		// block renders an inert card, so offering its schema's keys would advertise it.
		if (!def || !schemaYamlOf(def) || isDefinitionDeferredOff(def)) return null;

		const before = block.text.slice(0, cursor.ch - block.start);
		const needsLetter = leftover === 'early' || block.quoted; // no key list for an empty query: SC-693's leftover, or #398's new line in a quote
		const enumCtx = /^(\s*)([A-Za-z0-9_-]+):\s*(\S*)$/.exec(before);
		if (enumCtx && enumCtx[1].length === 0) {
			// The top level: `key` is resolved against the element's root property map.
			this.mode = { kind: 'enum', id: def.id, key: enumCtx[2] };
			return { start: { line: cursor.line, ch: cursor.ch - enumCtx[3].length }, end: cursor, query: enumCtx[3] };
		}
		const keyCtx = enumCtx ? null : /^([A-Za-z0-9_-]*)$/.exec(before);
		if (keyCtx) {
			if (needsLetter && keyCtx[1] === '') return null;
			this.mode = { kind: 'key', id: def.id, written: this.topLevelWritten(block, def.id) };
			return { start: { line: cursor.line, ch: cursor.ch - keyCtx[1].length }, end: cursor, query: keyCtx[1] };
		}
		// SC-707: an indented line, or a `- ` list entry (the top-level cases above are as they were, with #281's written keys). Resolved against
		// the schema by the block structure above the cursor (a key list also reads the lines below, #281); anything that does not resolve to an
		// object with properties offers nothing.
		const nestedEnum = NESTED_ENUM.exec(before);
		const nestedKey = nestedEnum ? null : NESTED_KEY.exec(before);
		const m = nestedEnum ?? nestedKey;
		if (!m || (m[1].length === 0 && !m[2])) return null;
		if (nestedKey && needsLetter && nestedKey[3] === '') return null;
		const scope = this.scopeProps(
			block,
			{ id: def.id, indent: m[1].length },
			{ dashWidth: m[2]?.length ?? 0, withWritten: !nestedEnum },
		);
		if (!scope) return null;
		const { props } = scope;
		if (nestedEnum) {
			this.mode = { kind: 'enum', id: def.id, key: nestedEnum[3], props };
			return { start: { line: cursor.line, ch: cursor.ch - nestedEnum[4].length }, end: cursor, query: nestedEnum[4] };
		}
		const query = nestedKey![3];
		this.mode = { kind: 'key', id: def.id, props, written: scope.written };
		return { start: { line: cursor.line, ch: cursor.ch - query.length }, end: cursor, query };
	}

	getSuggestions(context: EditorSuggestContext): string[] {
		if (!this.mode) return [];
		const props = this.mode.props ?? this.schemaFor(this.mode.id)?.properties ?? {};
		const q = context.query.toLowerCase();
		if (this.mode.kind === 'key') {
			const written = new Set(this.mode.written);
			return Object.keys(props).filter((k) => !written.has(k) && k.toLowerCase().startsWith(q));
		}
		const prop = props[this.mode.key];
		const values = Array.isArray(prop?.enum) ? prop.enum.map(String) : [];
		return values.filter((v) => v.toLowerCase().startsWith(q));
	}

	renderSuggestion(value: string, el: HTMLElement): void {
		// SC-443: a key row and an enum-value row are different controls (`mode` was set by the onTrigger that produced this list).
		stampControl(el, this.mode?.kind === 'enum' ? 'authoring.schema.value' : 'authoring.schema.key');
		el.setText(value);
	}

	selectSuggestion(value: string): void {
		if (!this.context) return;
		const { editor, file, start, end, query } = this.context;
		// SC-693: the context is from before the last edit when the pick follows it within 50-70 ms (Obsidian refreshes it that much later), and the
		// write used to land over the shorter prefix and leave the last typed letter behind it (`max_staminam`). The trigger is run again at the cursor
		// and stalePick.ts decides what to write and where: the fresh range, or nothing. A list of another kind (a key list that became a value list) is
		// not the list the pick was made from: nothing is written. close() runs on every path, a write that throws included.
		try {
			const drawnFor = listKind(this.mode);
			const fresh = this.onTrigger(editor.getCursor(), editor, file);
			const sameList = listKind(this.mode) === drawnFor;
			const rows = fresh && sameList ? this.getSuggestions({ editor, file, ...fresh }) : [];
			const write = decideStalePick({ start, end, query }, sameList ? fresh : null, value, rows);
			if (write) {
				this.write(editor, write.item, write.start, write.end);
				if (write.stale) markPicked(editor);
			}
		} finally {
			this.close();
		}
	}

	/** The write of one pick over [start, end) of the current token (the fresh range, SC-693), and the cursor behind it. */
	private write(editor: Editor, value: string, start: EditorPosition, end: EditorPosition): void {
		let text = value;
		if (this.mode?.kind === 'key' && end.ch > start.ch) {
			// #261 (SC-678): an accept replaces the whole key under the cursor, so `max|_stamina` + `max_stamina` is `max_stamina` and not
			// `max_stamina_stamina`. The range runs on over the key characters behind the cursor (KEY_CHAR) and stops at the first other character
			// (the `:`, a space), so the value survives. Only when something was typed: with nothing typed the key is written at the cursor as before
			// (SC-679), so a list opened at the start of `- name: x` never eats the `-`.
			const line = editor.getLine(start.line);
			let to = end.ch;
			while (to < line.length && KEY_CHAR.test(line[to])) to++;
			end = { line: end.line, ch: to };
		} else if (this.mode?.kind === 'enum') {
			// SC-688, the VALUE list (the key list's mid-word accept is the branch above, #261):
			//  - An accept replaces the whole value word under the cursor, not just the part before it, so `mode: op|posed` + `opposed` is
			//    `mode: opposed` and not `mode: opposedposed`: the range runs on to the next whitespace (or the end of the line).
			//  - The list opens on `mode:` with no space (the user already sees it there), so a value that starts right after the colon is written
			//    behind one space, `mode: power-roll`; `mode:power-roll` is not a mapping entry and the block renders a parse error card.
			const line = editor.getLine(start.line);
			let to = end.ch;
			while (to < line.length && !/\s/.test(line[to])) to++;
			end = { line: end.line, ch: to };
			if (start.ch > 0 && line[start.ch - 1] === ':') text = ' ' + value;
		}
		editor.replaceRange(text, start, end);
		// SC-679, two steps (measured in Obsidian 1.14.4):
		//  - With nothing typed (start == end) the write lands AT the cursor and a cursor at an insert point stays in front of it, so the next
		//    Enter wrote a second word ahead of the accepted one: put it behind the word, as the /ds suggester does.
		//  - Without close() the list stays up after an accept: Obsidian runs onTrigger again at the new cursor and refreshes the still-OPEN list
		//    (a one-row list repeating the accepted word), so the next Enter accepts it again (`heightheight`, `recoveriesoveries`). close() takes
		//    it down at once (selectSuggestion's finally, SC-693); Obsidian opens a CLOSED list again only on typed input, so nothing else is needed.
		editor.setCursor({ line: start.line, ch: start.ch + text.length });
	}
}
