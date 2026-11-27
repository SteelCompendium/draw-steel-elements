// Plan 15 Task 3 (D9 §2.2) — the /ds EditorSuggest: triggers on a /ds token, filters the
// registry by name/alias, and on select replaces the trigger token (start..end) with the
// scaffold — never touching anything else on the line.
import { DsElementSuggest } from '../../../src/authoring/suggest';
import { createElementRegistry } from '../../../src/framework/registry';
import { registerFrameworkElementDefinitions } from 'main';
// Editor/App are imported from the mock directly (not the bare 'obsidian' specifier): the
// real obsidian.d.ts declares Editor abstract and EditorSuggestContext.file non-nullable, so
// `new Editor(...)` and the `file: null` context stubs below only type-check against the
// concrete jest-free mock (established pattern — see
// test/dom/framework/register-framework-elements.test.ts).
import { Editor, App } from '../../mocks/obsidian';

function makeSuggest() {
	const registry = createElementRegistry();
	registerFrameworkElementDefinitions(registry);
	return new DsElementSuggest(new App() as any, registry);
}

test('onTrigger fires on a /ds token and reports the token range + query', () => {
	const s = makeSuggest();
	const editor = new Editor('  /dsroll');
	const info = s.onTrigger({ line: 0, ch: 9 }, editor as never, null);
	expect(info).not.toBeNull();
	expect(info!.query).toBe('roll');
	expect(info!.start).toEqual({ line: 0, ch: 2 }); // start of "/dsroll"
	expect(info!.end).toEqual({ line: 0, ch: 9 });
});

test('onTrigger does NOT fire mid-word (no leading boundary)', () => {
	const s = makeSuggest();
	const editor = new Editor('foo/dsx');
	expect(s.onTrigger({ line: 0, ch: 7 }, editor as never, null)).toBeNull();
});

test('onTrigger does NOT fire inside an existing ds-* fence (accepting would corrupt the block)', () => {
	const s = makeSuggest();
	const editor = new Editor('```ds-roll\nroll: /dsroll\n```');
	// cursor sits right after "/dsroll" typed as a value on the fenced block's second line
	expect(s.onTrigger({ line: 1, ch: 13 }, editor as never, null)).toBeNull();
});

test('onTrigger fires again once the cursor is back outside the fence', () => {
	const s = makeSuggest();
	const editor = new Editor('```ds-roll\nroll: 2d6\n```\n/dsroll');
	const info = s.onTrigger({ line: 3, ch: 7 }, editor as never, null);
	expect(info).not.toBeNull();
	expect(info!.query).toBe('roll');
});

// Carried fix from Task 3's re-review: the guard must be fence-TYPE-agnostic. Typing "/ds"
// inside a non-ds fence (e.g. ```js) must still be suppressed — accepting the suggestion
// would replaceRange a ds-* scaffold into the middle of an unrelated fenced code block,
// corrupting it just as badly as doing so inside a ds-* fence would.
test('onTrigger does NOT fire inside a non-ds fence (e.g. ```js) — fence-type-agnostic guard', () => {
	const s = makeSuggest();
	const editor = new Editor('```js\nconst x = /dsroll');
	expect(s.onTrigger({ line: 1, ch: 15 }, editor as never, null)).toBeNull();
});

test('onTrigger does NOT fire inside a ds-* fence indented 0-3 spaces', () => {
	const s = makeSuggest();
	const editor = new Editor('   ```ds-roll\n   roll: /dsroll');
	expect(s.onTrigger({ line: 1, ch: 14 }, editor as never, null)).toBeNull();
});

test('onTrigger does NOT fire inside a ds-* fence quoted in an Obsidian callout/blockquote', () => {
	const s = makeSuggest();
	const editor = new Editor('> ```ds-roll\n> roll: /dsroll');
	expect(s.onTrigger({ line: 1, ch: 14 }, editor as never, null)).toBeNull();
});

test('onTrigger does NOT fire inside a 4-backtick ds-* fence', () => {
	const s = makeSuggest();
	const editor = new Editor('````ds-roll\nroll: /dsroll');
	expect(s.onTrigger({ line: 1, ch: 13 }, editor as never, null)).toBeNull();
});

test('onTrigger fires again once the cursor is back outside a properly-closed fence (regression)', () => {
	const s = makeSuggest();
	const editor = new Editor('```ds-roll\nroll: 2d6\n```\n/dsroll');
	const info = s.onTrigger({ line: 3, ch: 7 }, editor as never, null);
	expect(info).not.toBeNull();
});

test('onTrigger does NOT fire when a still-open ds- fence is followed by a line that only ' +
	'LOOKS like a closer (too short to close a 4-backtick fence) — no first-delimiter-wins mis-clearing', () => {
	const s = makeSuggest();
	// The 4-backtick opener requires a 4+-backtick (or matching) closer; this bare 3-backtick
	// line can't close it, so it's just literal content — the ds- fence is still open at
	// line 3. A walk-upward first-match guard would wrongly stop at line 2 and report "not
	// inside a fence".
	const editor = new Editor('````ds-roll\nfoo: 1\n```\n/dsroll');
	expect(s.onTrigger({ line: 3, ch: 7 }, editor as never, null)).toBeNull();
});

test('getSuggestions filters by name and alias; empty query lists all ADVERTISED elements', () => {
	const s = makeSuggest();
	s.context = { editor: null as never, file: null as never, start: { line: 0, ch: 0 }, end: { line: 0, ch: 0 }, query: '' };
	// SC-190: `hidden` defs (`ds-hero`) are excluded — empty query lists every NON-hidden
	// registered element, not every registered element.
	const advertisedCount = s['registry'].all().filter((d: { hidden?: boolean }) => !d.hidden).length;
	expect(s.getSuggestions({ ...s.context!, query: '' })).toHaveLength(advertisedCount);
	const stam = s.getSuggestions({ ...s.context!, query: 'stam' });
	expect(stam.some((d) => d.id === 'stamina-bar')).toBe(true);
});

// SC-190: `ds-hero` stays registered (typing the fence by hand still renders — see
// heroSheet.test.ts) but must never appear in `/ds`, empty query or filtered — the
// suggester IS a discovery surface, and hiding the element means it isn't in this list.
test('the /ds suggest never lists ds-hero, empty query or filtered (SC-190, unadvertised)', () => {
	const s = makeSuggest();
	expect(s['registry'].get('hero')).toBeDefined(); // still registered
	const all = s.getSuggestions({ editor: null as never, file: null as never, start: { line: 0, ch: 0 }, end: { line: 0, ch: 0 }, query: '' });
	expect(all.map((d) => d.id)).not.toContain('hero');
	const filtered = s.getSuggestions({ editor: null as never, file: null as never, start: { line: 0, ch: 0 }, end: { line: 0, ch: 0 }, query: 'hero' });
	expect(filtered.map((d) => d.id)).not.toContain('hero');
});

// D6 Task 11 (wiring sweep), retargeted by SC-149: the suggester is a pure loop over the
// registry — no per-element code — so what `registerFrameworkElementDefinitions` registers
// is exactly what `/ds` offers. That cuts both ways, which is the point of this test now:
// `ds-scc` appears with zero changes to this file, and the ten unregistered typed display
// elements CANNOT appear (a `/dskit` completion would be the public commitment Scott's
// ruling removes).
test('the /ds suggest lists ds-scc and never the eleven unregistered display elements', () => {
	const s = makeSuggest();
	const all = s.getSuggestions({ editor: null as never, file: null as never, start: { line: 0, ch: 0 }, end: { line: 0, ch: 0 }, query: '' });
	const ids = all.map((d) => d.id);
	expect(ids).toContain('scc');
	for (const id of ['kit', 'condition', 'treasure', 'ancestry', 'culture', 'career', 'class', 'title', 'perk', 'complication', 'rule']) {
		expect(ids).not.toContain(id);
	}
	const scc = all.find((d) => d.id === 'scc')!;
	expect(scc.aliases).toContain('ds-scc');
	// getSuggestions filters by alias substring too — confirm the query path picks up the
	// new alias, not just the empty-query "list everything" path above.
	const sccQuery = s.getSuggestions({ editor: null as never, file: null as never, start: { line: 0, ch: 0 }, end: { line: 0, ch: 0 }, query: 'scc' });
	expect(sccQuery.some((d) => d.id === 'scc')).toBe(true);
	const kitQuery = s.getSuggestions({ editor: null as never, file: null as never, start: { line: 0, ch: 0 }, end: { line: 0, ch: 0 }, query: 'kit' });
	expect(kitQuery.some((d) => d.id === 'kit')).toBe(false);
});

test('selectSuggestion replaces the token range with the scaffold', () => {
	const s = makeSuggest();
	const editor = new Editor('  /dsroll');
	editor.cursor = { line: 0, ch: 9 }; // the cursor is at the end of the token (SC-693: a pick reads it)
	s.context = { editor: editor as never, file: null as never, start: { line: 0, ch: 2 }, end: { line: 0, ch: 9 }, query: 'roll' };
	const roll = s['registry'].get('roll')!;
	s.selectSuggestion(roll, null as never);
	expect(editor.writes).toHaveLength(1);
	expect(editor.writes[0].from).toEqual({ line: 0, ch: 2 });
	expect(editor.writes[0].to).toEqual({ line: 0, ch: 9 });
	expect(editor.writes[0].text.startsWith('```ds-roll\n')).toBe(true);
});

test('selectSuggestion drops the cursor at the scaffold\'s first body character, on a non-zero line', () => {
	const s = makeSuggest();
	const editor = new Editor('l0\nl1\nl2\nl3\nl4\n  /dsroll');
	editor.cursor = { line: 5, ch: 9 }; // the cursor is at the end of the token (SC-693: a pick reads it)
	// trigger token "/dsroll" starts at ch 2 on line 5 (non-zero insertion line)
	s.context = { editor: editor as never, file: null as never, start: { line: 5, ch: 2 }, end: { line: 5, ch: 9 }, query: 'roll' };
	const roll = s['registry'].get('roll')!;
	s.selectSuggestion(roll, null as never);
	// scaffold text starts "```ds-roll\n" (11 chars, one newline) — cursorOffset lands right
	// after that newline, so the cursor moves to the next line. SC-675: the two spaces typed before
	// the token are the indentation of every line of the block, so the body starts at column 2.
	expect(editor.setCursorCalls).toHaveLength(1);
	expect(editor.setCursorCalls[0]).toEqual({ line: 6, ch: 2 });
	expect(editor.cursor).toEqual({ line: 6, ch: 2 });
});
