// SC-443 — the in-fence key / enum autocomplete as tables: which keys each element offers, which enum values, where it triggers, which
// block's schema it uses when a note holds two, and what accepting one writes (the key or value, no other byte).
import { DsSchemaSuggest } from '../../../src/authoring/schemaSuggest';
import { DsElementSuggest } from '../../../src/authoring/suggest';
import { createElementRegistry } from '../../../src/framework/registry';
import { setExperimental } from '../../../src/framework/experimental';
import { registerFrameworkElementDefinitions } from 'main';
import { App } from '../../mocks/obsidian';
import { CmEditor } from './_cmEditor';

const registry = () => {
	const r = createElementRegistry();
	registerFrameworkElementDefinitions(r);
	return r;
};
const make = () => new DsSchemaSuggest(new App() as any, registry());
afterEach(() => setExperimental(true)); // the suite default (test/setup/experimental-on.ts)

/** Open the list at the end of the last line of `doc`; null when it does not trigger. */
function offered(s: DsSchemaSuggest, doc: string): { kind: 'key' | 'enum' | 'none'; values: string[]; query: string } | null {
	const editor = new CmEditor(doc);
	const line = editor.lineCount() - 1;
	const info = s.onTrigger({ line, ch: editor.getLine(line).length }, editor as never, null);
	if (!info) return null;
	const values = s.getSuggestions({ editor: editor as never, file: null as never, ...info }) as string[];
	const mode = (s as unknown as { mode: { kind: 'key' | 'enum' } | null }).mode;
	return { kind: values.length ? (mode?.kind ?? 'none') : 'none', values, query: info.query };
}

describe('the keys each element offers on an empty body line (its schema, allOf and $ref resolved)', () => {
	const COLLAPSE = ['collapsible', 'collapse_default'];
	// [fence, keys in schema order]
	const CASES: Array<[fence: string, keys: string[]]> = [
		['ds-skills', [...COLLAPSE, 'only_show_selected', 'style', 'skills', 'custom_skills']],
		['ds-stam', [...COLLAPSE, 'max_stamina', 'current_stamina', 'temp_stamina', 'recoveries', 'recoveries_max', 'height', 'style']],
		['ds-stamina', [...COLLAPSE, 'max_stamina', 'current_stamina', 'temp_stamina', 'recoveries', 'recoveries_max', 'height', 'style']],
		['ds-stamina-bar', [...COLLAPSE, 'max_stamina', 'current_stamina', 'temp_stamina', 'recoveries', 'recoveries_max', 'height', 'style']],
		['ds-roll', ['name', 'roll', 'mode', 'characteristic', 'skill', 'edges', 'banes', 'bonus', 'difficulty', 'main_action', 'dice', 'tiers', 'crit', 'auto_roll']],
		['ds-power-roll', ['name', 'roll', 'mode', 'characteristic', 'skill', 'edges', 'banes', 'bonus', 'difficulty', 'main_action', 'dice', 'tiers', 'crit', 'auto_roll']],
		['ds-conditions', ['conditions']],
		['ds-resource', ['class', 'type', 'current', 'min', 'max']],
		['ds-surges', ['surges', 'highest_characteristic']],
		['ds-tokens', ['label', 'tokens']],
		// SC-707: no def.schema, a suggestions-only authoring.suggestSchema (the keys an author writes; none the tracker writes itself)
		['ds-initiative', ['name', 'round', 'heroes', 'enemy_groups', 'malice']],
		['ds-it', ['name', 'round', 'heroes', 'enemy_groups', 'malice']],
		['ds-init', ['name', 'round', 'heroes', 'enemy_groups', 'malice']],
		['ds-initiative-tracker', ['name', 'round', 'heroes', 'enemy_groups', 'malice']],
		['ds-hero', ['name', 'level', 'ancestry', 'class', 'subclass', 'kits', 'characteristics', 'skills', 'abilities', 'max_stamina', 'recoveries_max', 'resource', 'titles', 'perks', 'treasures', 'complication', 'state']],
	];
	test.each(CASES)('%s (gate on)', (fence, keys) => {
		expect(offered(make(), '```' + fence + '\n')).toEqual({ kind: 'key', values: keys, query: '' });
	});

	test.each(['ds-roll', 'ds-conditions', 'ds-resource', 'ds-surges', 'ds-tokens', 'ds-hero'])('%s gets nothing with the gate off (SC-406: its block is an inert card)', (fence) => {
		setExperimental(false);
		expect(offered(make(), '```' + fence + '\n')).toBeNull();
	});

	test.each(['ds-skills', 'ds-stam', 'ds-stamina-bar'])('%s keeps its keys with the gate off', (fence) => {
		setExperimental(false);
		expect(offered(make(), '```' + fence + '\n')?.values.length).toBeGreaterThan(5);
	});

	test.each(['ds-hr', 'ds-nt', 'ds-ft', 'ds-fb', 'ds-sb', 'ds-ct', 'ds-vr', 'ds-char', 'ds-scc', 'ds-montage'])('%s has no schema, so it offers no keys (even though its scaffold is a valid block)', (fence) => {
		expect(offered(make(), '```' + fence + '\n')).toBeNull();
	});
});

describe('the key list: prefix match on the word before the cursor', () => {
	test.each([
		['cur', ['current_stamina']],
		['CUR', ['current_stamina']], // case-insensitive
		['max', ['max_stamina']],
		['stamina', []], // a prefix, not a substring
		['re', ['recoveries', 'recoveries_max']],
		['zz', []],
	])('/ds-stam block, "%s"', (typed, keys) => {
		const got = offered(make(), '```ds-stam\n' + typed);
		expect(got === null ? [] : got.values).toEqual(keys);
	});
});

describe('the enum list: the values of the key before the cursor, prefix match', () => {
	test.each([
		['mode: ', ['power-roll', 'test', 'opposed', 'flat']],
		['mode:', ['power-roll', 'test', 'opposed', 'flat']],
		['mode: te', ['test']],
		['mode: TE', ['test']],
		['mode: zz', []],
		['difficulty: ', ['easy', 'medium', 'hard']],
		['difficulty: m', ['medium']],
		['name: ', []], // a string with no enum
		['no_such_key: ', []],
		['edges: ', []],
	])('ds-roll block, "%s"', (typed, values) => {
		const got = offered(make(), '```ds-roll\n' + typed);
		expect(got === null ? [] : got.values).toEqual(values);
	});

	test('the value list is the enum mode: a key row and a value row are different lists', () => {
		expect(offered(make(), '```ds-roll\nmode: ')?.kind).toBe('enum');
		expect(offered(make(), '```ds-roll\nmod')?.kind).toBe('key');
	});
});

describe('onTrigger: where the lists open, and which block\'s schema they use', () => {
	// [name, doc (cursor at the end), expected: keys-list / enum-list / null]
	const CASES: Array<[name: string, doc: string, want: 'key' | 'enum' | 'none' | null]> = [
		['a blank line inside the block', '```ds-roll\n', 'key'],
		['a block opened with extra info words (SC-476)', '```ds-roll   extra words\nmod', 'key'],
		['a tilde fence', '~~~ds-roll\nmod', 'key'],
		['a four-backtick fence', '````ds-roll\nmod', 'key'],
		['a fence indented three spaces', '   ```ds-roll\nmod', 'key'],
		['after prose and another block\'s closing fence, inside a new one', 'text\n```js\nx\n```\n```ds-roll\nmod', 'key'],
		['outside any fence', 'mod', null],
		['after the block closed', '```ds-roll\nmode: flat\n```\nmod', null],
		['on the opening fence line', '```ds-roll', null],
		['on the closing fence line', '```ds-roll\nmode: flat\n```', null],
		['an unknown language', '```ds-nothing\nmod', null],
		['a language written in another case (it never renders)', '```DS-Roll\nmod', null],
		['a non-ds fence', '```js\nmod', null],
		['an indented line with no parent key above it', '```ds-roll\n  mod', null],
		['an indented key: value line with no parent key above it', '```ds-roll\n  mode: ', null],
		['SC-707: an indented key under a nested object (tiers) opens its key list', '```ds-roll\ntiers:\n  t', 'key'],
		['SC-707: a nested key list is the nested object\'s: `tiers` is not offered inside `tiers:` (the word matches no t1 / t2 / t3)', '```ds-roll\ntiers:\n  mod', 'none'],
		['SC-707: a top-level enum key written inside a nested object offers nothing (`mode` is not a `tiers` key)', '```ds-roll\ntiers:\n  mode: ', 'none'],
		['a comment line', '```ds-roll\n# mod', null],
		['a value that already has a space in it', '```ds-roll\nmode: power roll', null],
		['a list item', '```ds-roll\n- mod', null],
		['#398: a callout', '> [!note] T\n> ```ds-roll\n> mod', 'key'],
		['#398: a callout, no space after the marker', '>```ds-roll\n>mod', 'key'],
		['#398: a callout in a callout', '> > ```ds-roll\n> > mod', 'key'],
		['#398: a value in a callout', '> ```ds-roll\n> mode: ', 'enum'],
		['#398: a nested key in a callout', '> ```ds-roll\n> tiers:\n>   t', 'key'],
		['#398: a new line in a callout, before a letter is typed', '> ```ds-roll\n> ', null],
		['#398: ... and an indented one', '> ```ds-roll\n> tiers:\n>   ', null],
		['#398: ... and a list entry\'s', '> ```ds-init\n> heroes:\n>   - ', null],
		['#398: under a list item, two spaces', '- a\n  ```ds-roll\n  mod', 'key'],
		['#398: under a nested list item, four spaces', '- a\n  - b\n    ```ds-roll\n    mod', 'key'],
		['#398: a nested key there', '- a\n  - b\n    ```ds-roll\n    tiers:\n      t', 'key'],
		['#398: a value there', '- a\n  - b\n    ```ds-roll\n    mode: ', 'enum'],
		['#398: under a numbered item', '10. a\n    ```ds-roll\n    mod', 'key'],
		['#398: indented with tabs', '- a\n\t- b\n\t\t```ds-roll\n\t\tmod', 'key'],
		['#398: on the item\'s own line', '- ```ds-roll\n  mod', 'key'],
		['#398: a list item in a callout', '> - a\n>   ```ds-roll\n>   mod', 'key'],
		['#398: an empty line of the block, indented', '- a\n  - b\n    ```ds-roll\n    ', 'key'],
		['#398: ... and one that stops short of the item\'s text', '- a\n  - b\n    ```ds-roll\n', null],
		['#398: text left of the item\'s text', '- a\n  - b\n    ```ds-roll\nmod', null],
		['#398: a line of the callout\'s block without its marker', '> ```ds-roll\nmod', null],
		['#398: ... or below such a line', '> ```ds-roll\nx\n> mod', null],
		['#398: a tab that is only partly the item\'s indentation', '- a\n  ```ds-roll\n\tmod', null],
		['#398: indented four spaces under no list item (code text, not a block)', 'a\n\n    ```ds-roll\n    mod', null],
		['the key line of a value being typed', '```ds-roll\nmode: ', 'enum'],
		['two blocks: the second is a ds-roll', '```ds-stam\nmax_stamina: 5\n```\n\n```ds-roll\nmod', 'key'],
	];
	test.each(CASES)('%s', (_name, doc, want) => {
		expect(offered(make(), doc)?.kind ?? null).toBe(want);
	});

	test('two blocks in one note: autocomplete in the second uses the second\'s language, and in the first the first\'s', () => {
		const note = (cursor: string) => '```ds-stam\n' + (cursor === 'first' ? 'ma' : 'max_stamina: 5') + '\n```\n\n```ds-roll\n' + (cursor === 'second' ? 'ma' : 'mode: flat') + '\n```';
		const at = (doc: string, line: number) => {
			const editor = new CmEditor(doc);
			const s = make();
			const info = s.onTrigger({ line, ch: editor.getLine(line).length }, editor as never, null)!;
			return s.getSuggestions({ editor: editor as never, file: null as never, ...info }) as string[];
		};
		expect(at(note('first'), 1)).toEqual(['max_stamina']);
		expect(at(note('second'), 5)).toEqual(['main_action']);
	});
});

describe('#398: a block in a callout or under a list item reads like the same block at the left margin', () => {
	/** The list at `|`, and the note after picking `pick` from it. */
	const at = (spec: string, pick?: string): { values: string[]; text: string } | null => {
		const before = spec.slice(0, spec.indexOf('|')).split('\n');
		const cursor = { line: before.length - 1, ch: before[before.length - 1].length };
		const editor = new CmEditor(spec.replace('|', ''), cursor);
		const s = make();
		const info = s.onTrigger(cursor, editor as never, null);
		if (!info) return null;
		const context = { editor: editor as never, file: null as never, ...info };
		const values = s.getSuggestions(context) as string[];
		if (pick !== undefined) {
			s.context = context;
			s.selectSuggestion(pick);
		}
		return { values, text: editor.getValue() };
	};
	const SHAPES: Array<[name: string, lead: string, first: string, rest: string]> = [
		['in a callout', '> [!note] T\n', '> ', '> '],
		['in a callout, no space after the marker', '', '>', '>'],
		['in a nested callout', '> > [!note] T\n', '> > ', '> > '],
		['under a list item', '- a\n', '  ', '  '],
		['under a nested list item', '- a\n  - b\n', '    ', '    '],
		['under a nested list item, with tabs', '- a\n\t- b\n', '\t\t', '\t\t'],
		['on a list item\'s own line', '', '- ', '  '],
		['under a list item in a callout', '> - a\n', '>   ', '>   '],
		['at the left margin, indented three spaces', '', '   ', '   '],
	];
	// [block, pick, the block after the pick]
	const BLOCKS: Array<[name: string, block: string, pick: string, after: string]> = [
		['a top-level key; the one below is left out', '```ds-stam\nre|\nrecoveries: 3\n```', 'recoveries_max', '```ds-stam\nrecoveries_max\nrecoveries: 3\n```'],
		['a top-level key; the one above is left out', '```ds-stam\nrecoveries: 3\nre|\n```', 'recoveries_max', '```ds-stam\nrecoveries: 3\nrecoveries_max\n```'],
		['a key in the middle of a word', '```ds-stam\nmax|_stam: 30\n```', 'max_stamina', '```ds-stam\nmax_stamina: 30\n```'],
		['a value right after the colon', '```ds-roll\nmode:|\n```', 'test', '```ds-roll\nmode: test\n```'],
		['a key in a hero entry', '```ds-initiative\nheroes:\n  - name: A\n    ma|\n  - name: B\n```', 'max_stamina', '```ds-initiative\nheroes:\n  - name: A\n    max_stamina\n  - name: B\n```'],
		['the first key of an entry', '```ds-initiative\nheroes:\n  - na|\n```', 'name', '```ds-initiative\nheroes:\n  - name\n```'],
		['another block opens before the close: nothing below is left out', '```ds-stam\nh|\n```ds-stam\nheight: 1\n```', 'height', '```ds-stam\nheight\n```ds-stam\nheight: 1\n```'],
	];
	const shaped = (block: string, [, lead, first, rest]: (typeof SHAPES)[number]): string =>
		lead + block.split('\n').map((l, i) => (i === 0 ? first : rest) + l).join('\n') + '\n\nafter';

	describe.each(BLOCKS)('%s', (_name, block, pick, after) => {
		const plain = at(block + '\n\nafter')!;
		test('the margin block offers it', () => expect(plain.values).toContain(pick));
		test.each(SHAPES)('%s', (...shape) => {
			const got = at(shaped(block, shape), pick)!;
			expect(got.values).toEqual(plain.values);
			expect(got.text).toBe(shaped(after, shape));
		});
	});

	test('the lines below are not read past the end of the quote or the list item: that block is not closed', () => {
		const keys = at('```ds-stam\nh|\n```')!.values;
		expect(keys).toEqual(['height']);
		expect(at('> ```ds-stam\n> h|\n\n```ds-stam\nheight: 1\n```')!.values).toEqual(keys);
		expect(at('- a\n  - b\n    ```ds-stam\n    h|\nheight: 1\n    ```')!.values).toEqual(keys);
	});

	test('typing prose does not read the note: only a line that can hold a key or a value is looked up', () => {
		const editor = new CmEditor('```ds-stam\nmax_stamina: 20\n```\nsome more words');
		const read = jest.spyOn(editor, 'getLine');
		expect(make().onTrigger({ line: 3, ch: 15 }, editor as never, null)).toBeNull();
		expect(read.mock.calls.every(([line]) => line === 3)).toBe(true);
	});

	test('the cursor in front of a fence-looking line inside the block offers nothing', () => {
		expect(at('````ds-stam\n|```\n````')).toBeNull();
		expect(at('- a\n  - b\n    ````ds-stam\n    |```\n    ````')).toBeNull();
		expect(at('> ````ds-stam\n> |```\n> ````')).toBeNull();
	});

	test('the cursor in front of the block\'s text (in the `> ` or the indentation) offers nothing', () => {
		expect(at('> ```ds-stam\n>| \n> ```')).toBeNull();
		expect(at('- a\n  - b\n    ```ds-stam\n  |  \n    ```')).toBeNull();
	});

	test('a fence in the note\'s properties is YAML text, not a block', () => {
		expect(at('---\nx: a\n```ds-stam\n|\n---\n')).toBeNull();
	});
});

describe('selectSuggestion writes the key or value over the typed word only', () => {
	function accept(doc: string, pickValue: string): { editor: CmEditor; before: string } {
		const editor = new CmEditor(doc);
		const line = editor.lineCount() - 1;
		editor.setCursor({ line, ch: editor.getLine(line).length }); // the cursor is where the list was opened (SC-693: a pick reads it)
		const s = make();
		const info = s.onTrigger({ line, ch: editor.getLine(line).length }, editor as never, null)!;
		s.context = { editor: editor as never, file: null as never, ...info };
		const before = editor.getValue();
		s.selectSuggestion(pickValue);
		return { editor, before };
	}

	test.each([
		['a key: the typed prefix becomes the key (no colon is added)', '```ds-stam\nmax_stamina: 20\nrec', 'recoveries', '```ds-stam\nmax_stamina: 20\nrecoveries'],
		['an enum value: the typed prefix becomes the value', '```ds-roll\nmode: po', 'power-roll', '```ds-roll\nmode: power-roll'],
		['an empty query inserts at the cursor', '```ds-roll\n', 'name', '```ds-roll\nname'],
		['a CRLF note: the text above is kept (CodeMirror holds it as LF)', 'above\r\n```ds-roll\r\ndiff', 'difficulty', 'above\n```ds-roll\ndifficulty'],
	])('%s', (_name, doc, value, expected) => {
		const { editor } = accept(doc, value);
		expect(editor.getValue()).toBe(expected);
		expect(editor.writes).toHaveLength(1);
		expect(editor.writes[0]).toMatchObject({ via: 'replaceRange', text: value });
	});

	// SC-688: typing `mode:` opens the value list at once (the row in the trigger table above), and an accept there writes the space too, so the line is
	// the mapping entry the user meant (`mode:flat` is not one: the block would render a parse error card). Only the VALUE list does this: the key list is
	// untouched: it never adds a space (its mid-word accept, SC-678 / #261, is in authoringKnownBugs.test.ts).
	describe('an enum value accepted right after the colon (SC-688)', () => {
		const at = (doc: string, ch: number, value: string) => {
			const editor = new CmEditor(doc, { line: 1, ch });
			const s = make();
			const info = s.onTrigger({ line: 1, ch }, editor as never, null)!;
			s.context = { editor: editor as never, file: null as never, ...info };
			s.selectSuggestion(value);
			return editor;
		};

		test('`mode:` with nothing typed: the accepted line is `mode: flat`, the cursor is after it and the write is one replaceRange', () => {
			const editor = at('```ds-roll\nmode:', 5, 'flat');
			expect(editor.getLine(1)).toBe('mode: flat');
			expect(editor.getCursor()).toEqual({ line: 1, ch: 10 });
			expect(editor.writes).toHaveLength(1);
			expect(editor.writes[0]).toMatchObject({ via: 'replaceRange', text: ' flat' });
		});

		test('`mode:te` (a partial query, no space): `mode: test`, the cursor after it', () => {
			const editor = at('```ds-roll\nmode:te', 7, 'test');
			expect(editor.getLine(1)).toBe('mode: test');
			expect(editor.getCursor()).toEqual({ line: 1, ch: 10 });
		});

		test('`difficulty:` (another enum key): `difficulty: easy`', () => {
			const editor = at('```ds-roll\ndifficulty:', 11, 'easy');
			expect(editor.getLine(1)).toBe('difficulty: easy');
			expect(editor.getCursor()).toEqual({ line: 1, ch: 16 });
		});

		test('`mode:op|posed` (no space and the cursor mid-word): `mode: opposed`, the tail is not doubled', () => {
			const editor = at('```ds-roll\nmode:opposed', 7, 'opposed');
			expect(editor.getLine(1)).toBe('mode: opposed');
			expect(editor.getCursor()).toEqual({ line: 1, ch: 13 });
		});

		test('with a space already there, exactly one space is written (`mode: ` and `mode:  ` keep their spacing, no double space)', () => {
			expect(at('```ds-roll\nmode: ', 6, 'flat').getLine(1)).toBe('mode: flat');
			expect(at('```ds-roll\nmode:  ', 7, 'flat').getLine(1)).toBe('mode:  flat');
		});

		test('the lines above and below the block line are untouched', () => {
			const doc = 'intro\n```ds-roll\nname: x\nmode:\ndifficulty: easy\n```\nafter';
			const editor = new CmEditor(doc, { line: 3, ch: 5 });
			const s = make();
			const info = s.onTrigger({ line: 3, ch: 5 }, editor as never, null)!;
			s.context = { editor: editor as never, file: null as never, ...info };
			s.selectSuggestion('flat');
			expect(editor.getValue()).toBe('intro\n```ds-roll\nname: x\nmode: flat\ndifficulty: easy\n```\nafter');
		});
	});

	test('everything above and below the word is untouched', () => {
		const above = 'intro\n\n```ds-stam\nmax_stamina: 20\n';
		const { editor, before } = accept(above + 'cur', 'current_stamina');
		expect(editor.getValue().startsWith(above)).toBe(true);
		expect(editor.getValue()).toBe(before.slice(0, before.length - 3) + 'current_stamina');
	});
});

// SC-693: the same window as the `/ds` list. Obsidian refreshes an open list's context 50-70 ms after an edit, so a pick right after the last typed
// letter used to write over the shorter prefix and leave the letter behind it (`max_staminam`).
describe('selectSuggestion with a context from before an edit (SC-693)', () => {
	type Pos = { line: number; ch: number };
	/** The list was drawn for `stored`; the note is `doc` NOW with the cursor at its end; `value` is the highlighted row. */
	function stalePick(doc: string, stored: { start: Pos; end: Pos; query: string }, value: string) {
		const editor = new CmEditor(doc);
		const line = editor.lineCount() - 1;
		editor.setCursor({ line, ch: editor.getLine(line).length });
		const s = make();
		s.onTrigger(editor.getCursor(), editor as never, null); // opens the list the way Obsidian did (sets the mode)
		s.context = { editor: editor as never, file: null as never, ...stored };
		const close = jest.spyOn(s, 'close');
		s.selectSuggestion(value);
		return { editor, closed: close.mock.calls.length };
	}
	const at = (line: number, ch: number): Pos => ({ line, ch });

	test('a key: one letter typed after the list drew, the highlighted key still matches: it is written over the whole current word, no letter is left behind', () => {
		const { editor, closed } = stalePick('```ds-stam\nmax_stam', { start: at(1, 0), end: at(1, 7), query: 'max_sta' }, 'max_stamina');
		expect(editor.getValue()).toBe('```ds-stam\nmax_stamina');
		expect(closed).toBe(1);
	});

	test('a key: the highlighted key no longer matches what was typed: the first key for it is written over the current word', () => {
		const { editor, closed } = stalePick('```ds-stam\nrec', { start: at(1, 0), end: at(1, 0), query: '' }, 'collapsible');
		expect(editor.getValue()).toBe('```ds-stam\nrecoveries');
		expect(closed).toBe(1);
	});

	test('a key: what was typed matches no key: nothing is written and the list is closed', () => {
		const { editor, closed } = stalePick('```ds-stam\nzzq', { start: at(1, 0), end: at(1, 0), query: '' }, 'collapsible');
		expect(editor.writes).toHaveLength(0);
		expect(editor.getValue()).toBe('```ds-stam\nzzq');
		expect(closed).toBe(1);
	});

	// The shape that tells the builds apart (measured in real Obsidian): the list drew on `mode: ` with `power-roll` highlighted, then `o` and Enter in a
	// burst. The old range was empty, so the pick wrote `power-roll`; the note holds `mode: o`, so the first value for `o` is written over it.
	test('a value: `mode: ` drew the list (power-roll highlighted), `o` was typed, then the pick: `mode: opposed`, not `mode: power-roll`', () => {
		const { editor, closed } = stalePick('```ds-roll\nmode: o', { start: at(1, 6), end: at(1, 6), query: '' }, 'power-roll');
		expect(editor.getValue()).toBe('```ds-roll\nmode: opposed');
		expect(closed).toBe(1);
	});

	// The list kind guard: a key list drawn for `mod` must not write a key's pick as a value after the note became `mode:` (a value list).
	test('a key list drawn for `mod`, the note is now `mode:` (a value list): nothing is written and the list is closed', () => {
		const editor = new CmEditor('```ds-roll\nmod');
		editor.setCursor({ line: 1, ch: 3 });
		const s = make();
		s.onTrigger(editor.getCursor(), editor as never, null); // the key list, as drawn
		s.context = { editor: editor as never, file: null as never, start: at(1, 0), end: at(1, 3), query: 'mod' };
		editor.replaceRange('e:', at(1, 3));
		editor.setCursor({ line: 1, ch: 5 });
		const close = jest.spyOn(s, 'close');
		s.selectSuggestion('mode');
		expect(editor.getValue()).toBe('```ds-roll\nmode:');
		expect(editor.writes).toHaveLength(1); // only the `e:` above
		expect(close).toHaveBeenCalledTimes(1);
	});

	test('a write that throws still closes the list (the list must not stay up after a failed pick)', () => {
		const editor = new CmEditor('```ds-stam\nrec');
		editor.setCursor({ line: 1, ch: 3 });
		jest.spyOn(editor, 'replaceRange').mockImplementation(() => {
			throw new Error('write failed');
		});
		const s = make();
		const info = s.onTrigger(editor.getCursor(), editor as never, null)!;
		s.context = { editor: editor as never, file: null as never, ...info };
		const close = jest.spyOn(s, 'close');
		expect(() => s.selectSuggestion('recoveries')).toThrow('write failed');
		expect(close).toHaveBeenCalledTimes(1);
	});

	test('after a pick on a stale context, a trigger run on the note exactly as the pick left it opens no list (the last typed letter leaves one pending); typing afterwards does', () => {
		const doc = '```ds-stam\nmax_stam';
		const editor = new CmEditor(doc);
		editor.setCursor({ line: 1, ch: 8 });
		const s = make();
		s.onTrigger(editor.getCursor(), editor as never, null);
		s.context = { editor: editor as never, file: null as never, start: { line: 1, ch: 0 }, end: { line: 1, ch: 7 }, query: 'max_sta' }; // drawn one letter ago
		s.selectSuggestion('max_stamina');
		expect(editor.getValue()).toBe('```ds-stam\nmax_stamina');
		expect(s.onTrigger(editor.getCursor(), editor as never, null)).toBeNull();
		editor.replaceRange('x', editor.getCursor());
		editor.setCursor({ line: 1, ch: 12 });
		expect(s.onTrigger(editor.getCursor(), editor as never, null)).not.toBeNull();
	});

	test('after a /ds pick on a stale context, the key list does not open on the first body line of the new block until something is typed', () => {
		const editor = new CmEditor('above\n/dsstam\n');
		editor.setCursor({ line: 1, ch: 7 });
		const ds = new DsElementSuggest(new App() as any, registry());
		ds.context = { editor: editor as never, file: null as never, start: { line: 1, ch: 0 }, end: { line: 1, ch: 6 }, query: 'sta' }; // drawn one letter ago
		ds.selectSuggestion(registry().get('stamina-bar')!, null as never);
		const keys = make();
		expect(keys.onTrigger(editor.getCursor(), editor as never, null)).toBeNull();
		editor.replaceRange('r', editor.getCursor());
		editor.setCursor({ line: 2, ch: 1 });
		expect(keys.onTrigger(editor.getCursor(), editor as never, null)).not.toBeNull();
	});

	test('a settled /ds pick (the token did not change) marks nothing: the key list opens on the first body line of the new block as for any other note', () => {
		const editor = new CmEditor('above\n/dsstam\n');
		editor.setCursor({ line: 1, ch: 7 });
		const ds = new DsElementSuggest(new App() as any, registry());
		const info = ds.onTrigger(editor.getCursor(), editor as never, null)!;
		ds.context = { editor: editor as never, file: null as never, ...info };
		ds.selectSuggestion(registry().get('stamina-bar')!, null as never);
		expect(make().onTrigger(editor.getCursor(), editor as never, null)).not.toBeNull();
	});

	// SC-693 (r3): the second Enter of a burst changes the note before the last letter's pending trigger runs, so the exact-state mark no longer
	// matches; that trigger is an empty-prefix one a moment after the pick and is not honoured either.
	test('a trigger with an empty query within a moment of a stale pick opens no list even when the note changed since; after that moment, or with a letter typed, it does', () => {
		let now = 1000;
		const clock = jest.spyOn(performance, 'now').mockImplementation(() => now);
		try {
			const editor = new CmEditor('```ds-stam\nmax_stam');
			editor.setCursor({ line: 1, ch: 8 });
			const s = make();
			s.onTrigger(editor.getCursor(), editor as never, null);
			s.context = { editor: editor as never, file: null as never, start: at(1, 0), end: at(1, 7), query: 'max_sta' };
			s.selectSuggestion('max_stamina'); // stale: marks, at t = 1000
			editor.replaceRange('\n', editor.getCursor()); // the second Enter of the burst: a new empty line
			editor.setCursor({ line: 2, ch: 0 });
			now = 1100;
			expect(s.onTrigger(editor.getCursor(), editor as never, null)).toBeNull();
			editor.replaceRange('r', editor.getCursor());
			editor.setCursor({ line: 2, ch: 1 });
			expect(s.onTrigger(editor.getCursor(), editor as never, null)).not.toBeNull(); // a letter typed: a real list
			editor.replaceRange('', at(2, 0), at(2, 1));
			editor.setCursor({ line: 2, ch: 0 });
			now = 1200; // past the moment
			expect(s.onTrigger(editor.getCursor(), editor as never, null)).not.toBeNull();
		} finally {
			clock.mockRestore();
		}
	});

	// The leftover of a stale pick lands on an empty KEY prefix. An empty VALUE query is one the user's own `: ` started: it is never hidden.
	test('a stale key pick, then `: ` typed within the early window: the value list opens (an empty value query is not a leftover)', () => {
		let now = 1000;
		const clock = jest.spyOn(performance, 'now').mockImplementation(() => now);
		try {
			const editor = new CmEditor('```ds-roll\nmode');
			editor.setCursor({ line: 1, ch: 4 });
			const s = make();
			s.onTrigger(editor.getCursor(), editor as never, null);
			s.context = { editor: editor as never, file: null as never, start: at(1, 0), end: at(1, 3), query: 'mod' }; // drawn one letter ago
			s.selectSuggestion('mode'); // stale: marks, at t = 1000
			editor.replaceRange(': ', editor.getCursor());
			editor.setCursor({ line: 1, ch: 6 });
			now = 1040;
			const info = s.onTrigger(editor.getCursor(), editor as never, null);
			expect(info).toMatchObject({ query: '' });
			expect(s.getSuggestions({ editor: editor as never, file: null as never, ...info! })).toEqual(['power-roll', 'test', 'opposed', 'flat']);
		} finally {
			clock.mockRestore();
		}
	});

	// The same early window for a NESTED key list (SC-707): a hero entry of a ds-initiative block.
	test('a stale pick in a hero entry, then a second Enter: the nested key list does not open on the new line within the window, and does for a typed letter or after it', () => {
		let now = 1000;
		const clock = jest.spyOn(performance, 'now').mockImplementation(() => now);
		try {
			const editor = new CmEditor('```ds-initiative\nheroes:\n  - name: Frodo\n    max_stam');
			editor.setCursor({ line: 3, ch: 12 });
			const s = make();
			expect(s.onTrigger(editor.getCursor(), editor as never, null)).toMatchObject({ query: 'max_stam' });
			s.context = { editor: editor as never, file: null as never, start: at(3, 4), end: at(3, 11), query: 'max_sta' }; // drawn one letter ago
			s.selectSuggestion('max_stamina'); // stale: marks, at t = 1000
			expect(editor.getLine(3)).toBe('    max_stamina');
			editor.replaceRange('\n    ', editor.getCursor()); // the second Enter of the burst: a new line, indented as the entry
			editor.setCursor({ line: 4, ch: 4 });
			now = 1100;
			expect(s.onTrigger(editor.getCursor(), editor as never, null)).toBeNull();
			editor.replaceRange('n', editor.getCursor());
			editor.setCursor({ line: 4, ch: 5 });
			expect(s.onTrigger(editor.getCursor(), editor as never, null)).toMatchObject({ query: 'n' });
			editor.replaceRange('', at(4, 4), at(4, 5));
			editor.setCursor({ line: 4, ch: 4 });
			now = 1200;
			expect(s.onTrigger(editor.getCursor(), editor as never, null)).toMatchObject({ query: '' });
		} finally {
			clock.mockRestore();
		}
	});
});
