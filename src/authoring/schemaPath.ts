// SC-707 — which schema object does a key typed at the cursor belong to? The in-block autocomplete (schemaSuggest.ts) used to answer only for
// the top level of a block. This module reads the block body above the cursor (and, for #281, below it) as YAML BLOCK STRUCTURE (indentation
// and `- ` list items, nothing else) and walks the schema down to the object the cursor line sits in:
//   - a `key:` line with nothing after the colon opens a child: its value is the schema's `properties[key]`;
//   - the next, deeper line is then either a key of that child object, or a `- ` item (the child's `items`);
//   - the first key on a `- key:` line and the keys aligned under it are siblings in the same list item;
//   - a line at the same indentation as a key is a sibling; a shallower one closes the deeper levels.
// The answer is the schema node plus the keys the object already has (#281), or null. Null is the default: this never guesses. It is null on
// a tab in the indentation (outside the text of a quote, a block scalar or a flow collection), a flow collection (`{` `[`) or block scalar
// (`|` `>`) the cursor could sit in, a quoted string that runs over lines, odd indentation (a line that matches no open level), a key the
// schema does not know, and a list whose entries the schema does not describe as one object. A line ABOVE the cursor that does not fit is
// skipped as the continuation of whatever it follows (a wrapped plain scalar); only the cursor line must resolve.
// The schema walk is the one resolver of schemaShape.ts (`shapeOfNode`: properties + allOf + $ref; `itemsOfNode`).
// #281: the walk also records the keys each open mapping has, and `keyScopeAt` runs it on past the cursor line until the cursor's object
// closes, so the key list can leave out a field the object already has, above or below the cursor (picking it used to write a duplicate key). The
// lines below are read by the same rules as the ones above: a line inside a quote, a flow collection or a block scalar is never a key, and
// neither is one inside a value the cursor line itself opens. A tab inside a quote, a block scalar or a flow collection is text, not indentation.
import { itemsOfNode, shapeOfNode } from './schemaShape';
import type { RawSchemaNode } from './schemaShape';

/** A level the block structure has open. `map`: a mapping whose keys sit at `col`, `node` its schema, `keys` the key names it has on the lines
 *  read so far (#281, `keyName`). `seq`: a list whose `- ` sit at `col`, `node` its entry schema. A null node is a level the schema does not
 *  describe. */
type MapFrame = { kind: 'map'; col: number; node: RawSchemaNode | null; keys: string[] };
type Frame = MapFrame | { kind: 'seq'; col: number; node: RawSchemaNode | null };

/** A `key:` with nothing after the colon: the next deeper line is its value. `node` is the schema of that value. */
interface Pending {
	keyCol: number;
	node: RawSchemaNode | null;
}

interface State {
	frames: Frame[];
	pending: Pending | null;
	/** Lines indented deeper than this are the text of a block scalar (`|` / `>`) and are skipped. */
	scalarCol: number | null;
	/** Open `{` / `[` depth of a flow collection that runs over lines. */
	flowDepth: number;
	/** The quote character of a quoted scalar that runs over lines. */
	quote: '"' | "'" | null;
	/** A line the walk cannot read safely (a flow collection with a string that runs over lines). Above the cursor the answer is null; on
	 *  the cursor line or below it (#281), the scan for written keys stops there. */
	giveUp: boolean;
}

const DASH = /^-(?:[ ]+|$)/;
const BLANK_OR_COMMENT = /^\s*(#.*)?$/;
const KEY_LINE = /^([A-Za-z0-9_-]+):(?:[ ]+(.*))?$/;
// Any other mapping key (quoted, dotted, a merge key): the name is unknown, the structure is the same.
const OTHER_KEY_LINE = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#&*!|>{[\]%@`,-][^#]*?)[ ]*:(?:[ ]+(.*))?$/;

/** #281: the name of the key on a key line, for the keys a mapping already has. Called only on lines KEY_LINE or OTHER_KEY_LINE matched,
 *  and deliberately a little wider than KEY_LINE: a plain key (`name:`, also with spaces before the colon), or a quoted one with its quotes taken off
 *  (`"name":`, `'name':`). Null for anything else (a dotted key, a merge key): such a key is not recorded, so at worst a field the object
 *  has is offered again, never one left out that it does not have. A double-quoted key is decoded by JSON's rules (`\u0064`); a YAML-only
 *  escape (`\x64`) is kept as written, so such a key is offered again: the safe direction. */
function keyName(rest: string): string | null {
	const m = /^([A-Za-z0-9_-]+|"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')[ ]*:(?:[ ]|$)/.exec(rest);
	if (!m) return null;
	const raw = m[1];
	if (raw[0] === "'") return raw.slice(1, -1).replace(/''/g, "'");
	if (raw[0] === '"') {
		try {
			return JSON.parse(raw) as string;
		} catch {
			return raw.slice(1, -1); // a YAML escape JSON does not know (`\x41`): kept as written, so it matches no schema name
		}
	}
	return raw;
}

/** What the schema says the value of `key` in `mapNode` is: its `properties[key]`, or null (unknown map, unknown key). */
function childNode(mapNode: RawSchemaNode | null, key: string | null): RawSchemaNode | null {
	if (!mapNode || key === null) return null;
	return shapeOfNode(mapNode).properties[key] ?? null;
}

/** `text` without its trailing comment (`# ...` after whitespace), quote-aware: a `#` inside a quoted piece (`"Bob #1"`, `'a #b'`) is text, not a
 *  comment. `quote` is the quote still open at the end of `text` (a string that runs over lines), else null. As in YAML, a quote only opens where a
 *  scalar starts: at the start of the text, or after `[ { , :` (spaces allowed), never after a space inside a plain word (`Bob 'x`, `it's`). */
function scanComment(text: string): { text: string; quote: '"' | "'" | null } {
	let quote: '"' | "'" | null = null;
	let prev = ''; // the last non-space character before `i`
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (quote === '"') {
			if (ch === '\\') i++;
			else if (ch === '"') quote = null;
		} else if (quote === "'") {
			if (ch === "'") {
				if (text[i + 1] === "'") i++;
				else quote = null;
			}
		} else if ((ch === '"' || ch === "'") && (prev === '' || '[{,:'.includes(prev))) {
			quote = ch;
		} else if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) {
			return { text: text.slice(0, i), quote: null };
		}
		if (!/\s/.test(ch)) prev = ch;
	}
	return { text, quote };
}

/** The value text after a `key:` with its trailing comment (quote-aware) and the whitespace around it removed. */
function valueOf(text: string | undefined): string {
	return scanComment(text ?? '').text.trim();
}

/** How many `{[` minus `}]` the text opens, quoted pieces and a trailing comment ignored; null when the text ends inside a quoted string (it runs over lines). */
function flowBalance(text: string): number | null {
	const scanned = scanComment(text);
	if (scanned.quote) return null;
	const bare = scanned.text.replace(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'/g, '');
	let depth = 0;
	for (const ch of bare) {
		if (ch === '{' || ch === '[') depth++;
		else if (ch === '}' || ch === ']') depth--;
	}
	return depth;
}

/** A flow collection starts on this text: remember how deep it is still open. A string inside it that runs over lines: the walk gives up (`giveUp`). */
function startFlow(st: State, text: string): void {
	const balance = flowBalance(text);
	if (balance === null) st.giveUp = true;
	else st.flowDepth = Math.max(0, balance);
}

/** Does `text` close the quote a multi-line quoted scalar opened (an unescaped quote of that kind)? */
function closesQuote(text: string, quote: '"' | "'"): boolean {
	return quote === '"' ? /(^|[^\\])"/.test(text.replace(/\\\\/g, '')) : text.replace(/''/g, '').includes("'");
}

/**
 * Brings the open levels in line with a line at column `col` (a `- ` when `dash`), and returns the schema node the line's content belongs to:
 * the mapping for a key line, the list's entry schema for a `- ` line. Null when the line fits no open level (odd indentation, or a key
 * under a key that has a value). Mutates `st`.
 */
function enter(st: State, col: number, dash: boolean): { node: RawSchemaNode | null; frame: Frame } | null {
	const { frames } = st;
	while (frames.length > 0 && frames[frames.length - 1].col > col) frames.pop();
	// A key at the column of a list's dashes ends the list (`heroes:` then `- a` then `malice:`, the non-indented list style).
	if (!dash) while (frames.length > 0 && frames[frames.length - 1].kind === 'seq' && frames[frames.length - 1].col === col) frames.pop();
	let pending = st.pending;
	st.pending = null;
	if (pending && (dash ? col < pending.keyCol : col <= pending.keyCol)) pending = null;
	const top = frames[frames.length - 1];
	if (dash) {
		if (top && top.kind === 'seq' && top.col === col) return { node: top.node, frame: top };
		if (pending) {
			const seq: Frame = { kind: 'seq', col, node: itemsOfNode(pending.node) };
			frames.push(seq);
			return { node: seq.node, frame: seq };
		}
		return null;
	}
	if (top && top.kind === 'map' && top.col === col) return { node: top.node, frame: top };
	if (pending) {
		const map: Frame = { kind: 'map', col, node: pending.node, keys: [] };
		frames.push(map);
		return { node: pending.node, frame: map };
	}
	return null;
}

/** Reads what follows a key on its line: an empty value opens a child, a block scalar / flow collection / multi-line quote sets its skip state. */
function afterKey(st: State, keyCol: number, mapNode: RawSchemaNode | null, name: string | null, rawValue: string | undefined): void {
	const value = valueOf(rawValue);
	if (value === '' || /^[&!]\S*$/.test(value)) {
		st.pending = { keyCol, node: childNode(mapNode, name) };
	} else if (value[0] === '|' || value[0] === '>') {
		st.scalarCol = keyCol;
	} else if (value[0] === '{' || value[0] === '[') {
		startFlow(st, value);
	} else if ((value[0] === '"' || value[0] === "'") && !closesQuote(value.slice(1), value[0])) {
		st.quote = value[0];
	}
}

/** Feeds one line of the block body (above the cursor, or below it for #281) into the structure. A line that fits no open level is skipped (see the file header). */
function feed(st: State, line: string): 'ok' | 'abort' {
	// Inside a string that runs over lines every line is text: one that starts with `#` is not a comment.
	if (st.quote) {
		if (closesQuote(line, st.quote)) st.quote = null;
		return 'ok';
	}
	if (BLANK_OR_COMMENT.test(line)) return 'ok';
	if (st.flowDepth > 0) {
		const balance = flowBalance(line);
		if (balance === null) st.giveUp = true;
		else st.flowDepth = Math.max(0, st.flowDepth + balance);
		return 'ok';
	}
	const indent = /^ */.exec(line)![0].length;
	if (st.scalarCol !== null) {
		if (indent > st.scalarCol) return 'ok';
		st.scalarCol = null;
	}
	// A tab in the indentation is structure the walk cannot read: abort. (The text of a quote, a block scalar or a flow collection returned above.)
	if (/^ *\t/.test(line)) return 'abort';
	let col = indent;
	let rest = line.slice(indent);
	let dash = DASH.exec(rest);
	if (dash) {
		const entry = enter(st, col, true);
		if (!entry) return 'ok'; // a `- ` that fits no open level: skipped
		let item = entry.node;
		let dashCol = col;
		col += dash[0].length;
		rest = rest.slice(dash[0].length);
		// A list inside a list entry (`- - a`): a list the schema does not describe.
		while ((dash = DASH.exec(rest))) {
			st.frames.push({ kind: 'seq', col, node: null });
			item = null;
			dashCol = col;
			col += dash[0].length;
			rest = rest.slice(dash[0].length);
		}
		if (BLANK_OR_COMMENT.test(rest)) {
			// A bare `-`: the entry's keys start on the next, deeper line.
			st.pending = { keyCol: dashCol, node: item };
			return 'ok';
		}
		const key = KEY_LINE.exec(rest);
		const other = key ? null : OTHER_KEY_LINE.exec(rest);
		if (key || other) {
			const name = keyName(rest);
			st.frames.push({ kind: 'map', col, node: item, keys: name === null ? [] : [name] });
			afterKey(st, col, item, key ? key[1] : null, key ? key[2] : other![1]);
		} else if (rest[0] === '{' || rest[0] === '[') {
			startFlow(st, rest);
		}
		return 'ok';
	}
	const key = KEY_LINE.exec(rest);
	const other = key ? null : OTHER_KEY_LINE.exec(rest);
	if (!key && !other) {
		// Text that is not a key: a scalar value on its own line, or a wrapped one. It is the value of the `key:` above it.
		st.pending = null;
		if (rest[0] === '{' || rest[0] === '[') startFlow(st, rest);
		return 'ok';
	}
	const at = enter(st, col, false);
	if (!at) return 'ok'; // a key at odd indentation, or under a key that has a value: a continuation line, skipped
	const name = keyName(rest);
	if (at.frame.kind === 'map' && name !== null) at.frame.keys.push(name);
	afterKey(st, col, at.node, key ? key[1] : null, key ? key[2] : other![1]);
	return 'ok';
}

/**
 * Returns the schema node of the object the cursor's key belongs to and (#281, `written`) the key names that object already has, on the lines
 * above the cursor and on `below`; or null when nothing should be suggested.
 *   `above`      the lines of the block body above the cursor line, top first (the line after the opening fence down to the line before the cursor);
 *   `cursorLine` the cursor line;
 *   `below`      the block body under the cursor line, top first, up to the closing fence (empty when the written keys are not wanted);
 *   `indent`     the cursor line's leading spaces;
 *   `dashWidth`  the width of the cursor line's `- ` (0 when it has none): the key being typed is the first one of a new list entry, at
 *                `indent + dashWidth`;
 *   `root`       the element's schema root.
 * The cursor line must resolve: its indentation must match an open level of the block above it. Its key is the one being typed and is not
 * recorded, but a value it opens (`note: "first`, `tags: [a,`, `text: |`) is followed, so the lines of that value are not read as keys. The
 * walk reads `below` by the same rules as the lines above and stops once a line closes the cursor's object: a key or `- ` at a smaller column
 * (a key between the entry's dash column and its key column also closes it; shallower text that is neither a key nor a `- ` does not). A line
 * below that the walk cannot read (a tab in the indentation, a string it cannot follow) also ends it; the keys found before it stay. So does a
 * value on the cursor line the walk cannot follow (a quote inside a flow collection that runs over lines): then nothing below is read, and
 * only the keys above the cursor are left out.
 */
export function keyScopeAt(
	above: readonly string[],
	cursorLine: string,
	below: Iterable<string>,
	indent: number,
	dashWidth: number,
	root: RawSchemaNode,
): { node: RawSchemaNode | null; written: string[] } | null {
	const st: State = { frames: [{ kind: 'map', col: 0, node: root, keys: [] }], pending: null, scalarCol: null, flowDepth: 0, quote: null, giveUp: false };
	for (const raw of above) {
		if (feed(st, raw.replace(/\r$/, '')) === 'abort' || st.giveUp) return null;
	}
	// The cursor line sits inside a block scalar, a flow collection or a multi-line quote: it is text, not a key.
	if (st.quote || st.flowDepth > 0 || (st.scalarCol !== null && indent > st.scalarCol)) return null;
	// A cursor line at or left of a block scalar's key ends that scalar, as `feed` does for any such line. This runs before the cursor
	// line's own value is read (below), so a `note: |` it opens still counts.
	st.scalarCol = null;
	const at = enter(st, indent, dashWidth > 0);
	if (!at) return null;
	// The cursor's object: after a `- `, the new entry's mapping, whose keys line up with the cursor's key; else the mapping `enter` returned.
	const keyCol = indent + dashWidth;
	let target: MapFrame;
	if (dashWidth > 0) {
		// `enter` with a dash has left the list's seq frame on top: the new entry's mapping goes above it, as feed's dash branch does.
		target = { kind: 'map', col: keyCol, node: at.node, keys: [] };
		st.frames.push(target);
	} else if (at.frame.kind === 'map') {
		target = at.frame;
	} else {
		return null; // unreachable: `enter` with no dash returns a map frame
	}
	// Whatever value the cursor line opens, without recording its key (the one being typed), as `feed` reads a line.
	const rest = cursorLine.replace(/\r$/, '').slice(keyCol);
	const key = KEY_LINE.exec(rest);
	const other = key ? null : OTHER_KEY_LINE.exec(rest);
	if (key || other) afterKey(st, keyCol, target.node, key ? key[1] : null, key ? key[2] : other![1]);
	else if (rest[0] === '{' || rest[0] === '[') startFlow(st, rest);
	// A value the walk cannot follow (a quote inside a flow collection that runs over lines): what follows is not readable as keys.
	if (!st.giveUp) {
		for (const raw of below) {
			// The cursor's object has closed once `enter` pops its frame: a key or `- ` left of its keys.
			if (feed(st, raw.replace(/\r$/, '')) === 'abort' || st.giveUp || !st.frames.includes(target)) break;
		}
	}
	return { node: at.node, written: [...target.keys] };
}
