// SC-707 — nested completion in the in-block autocomplete: the cursor's YAML path (indentation and `- ` list entries) resolved against the schema.
// Real elements (the initiative tracker's suggestions-only schema, ds-roll's `tiers`, ds-skills' `custom_skills`) plus a synthetic schema for the
// shapes no shipped element has. A list is what `offered` returns at the END of the document: null = the list does not open at all.
import { keyScopeAt } from '../../../src/authoring/schemaPath';
import { nodeFromSchemaYaml } from '../../../src/authoring/schemaShape';
import { DsSchemaSuggest } from '../../../src/authoring/schemaSuggest';
import { createElementRegistry } from '../../../src/framework/registry';
import type { ElementDefinition } from '../../../src/framework/registry';
import { setExperimental } from '../../../src/framework/experimental';
import { registerFrameworkElementDefinitions } from 'main';
import { App } from '../../mocks/obsidian';
import { CmEditor } from './_cmEditor';

const real = () => {
	const r = createElementRegistry();
	registerFrameworkElementDefinitions(r);
	return r;
};
const SYNTH = `
type: object
properties:
  title: { type: string }
  mode: { type: string, enum: [fast, slow] }
  note: { type: string }
  tags:
    type: array
    items: { type: string, enum: [a, b] }
  entries:
    type: array
    items:
      type: object
      properties:
        id: { type: string }
        kind: { type: string, enum: [one, two] }
        parts:
          type: array
          items:
            type: object
            properties:
              label: { type: string }
              size: { type: string, enum: [s, m, l] }
  mixed:
    type: array
    items:
      oneOf:
        - type: string
        - type: object
          properties:
            key: { type: string }
  box:
    type: object
    properties:
      width: { type: number }
      inner:
        type: object
        properties:
          depth: { type: number }
          unit: { type: string, enum: [cm, in] }
`;
const synth = () => {
	const r = createElementRegistry();
	r.register({ id: 'x', name: 'X', aliases: ['ds-x'], shape: 'static', schema: SYNTH, parse: (d: unknown) => d, createView: () => ({} as never) } as ElementDefinition);
	return r;
};

function offered(registry: ReturnType<typeof real>, fence: string, body: string): string[] | null {
	const s = new DsSchemaSuggest(new App() as any, registry);
	const editor = new CmEditor('```' + fence + '\n' + body);
	const line = editor.lineCount() - 1;
	const info = s.onTrigger({ line, ch: editor.getLine(line).length }, editor as never, null);
	return info === null ? null : (s.getSuggestions({ editor: editor as never, file: null as never, ...info }) as string[]);
}
const init = (body: string) => offered(real(), 'ds-initiative', body);
const x = (body: string) => offered(synth(), 'ds-x', body);

const HERO_KEYS = ['name', 'max_stamina', 'statblock', 'current_stamina', 'temp_stamina', 'image', 'conditions'];
const CREATURE_KEYS = ['name', 'max_stamina', 'amount', 'statblock', 'image', 'squad_role', 'captain_of', 'squad_id', 'with_captain_stamina'];
/** #281: `keys` without the ones the cursor's object already has (they are left out of the list). */
const without = (keys: string[], ...written: string[]) => keys.filter((k) => !written.includes(k));

describe('SC-707 nested keys: the initiative tracker', () => {
	test('the first key on a `- ` line of a hero: the hero\'s keys (max_stamina is one), not the top level\'s', () => {
		expect(init('heroes:\n  - ')).toEqual(HERO_KEYS);
		expect(init('heroes:\n  - max')).toEqual(['max_stamina']);
		expect(init('heroes:\n- max')).toEqual(['max_stamina']); // the non-indented list style
	});

	test('a key aligned under the `- name:` line of a hero is a sibling in that hero', () => {
		expect(init('heroes:\n  - name: Frodo\n    max')).toEqual(['max_stamina']);
		expect(init('heroes:\n  - name: Frodo\n    ')).toEqual(without(HERO_KEYS, 'name')); // #281: the entry's `name:` above is not offered again
	});

	test('the second hero is resolved like the first (the previous entry\'s keys do not leak)', () => {
		expect(init('heroes:\n  - name: Frodo\n    max_stamina: 80\n  - name: Sam\n    ima')).toEqual(['image']);
	});

	test('a creature, two lists deep (enemy_groups > creatures): the creature\'s keys', () => {
		const doc = 'enemy_groups:\n  - name: Orcs\n    creatures:\n      - name: Orc\n        ';
		expect(init(doc)).toEqual(without(CREATURE_KEYS, 'name'));
		expect(init(doc + 'max')).toEqual(['max_stamina']);
		expect(init('enemy_groups:\n  - name: Orcs\n    creatures:\n      - max')).toEqual(['max_stamina']);
	});

	test('the group level (between the list and its creatures) is the group\'s keys', () => {
		expect(init('enemy_groups:\n  - name: Orcs\n    ')).toEqual(['creatures', 'is_squad']);
		expect(init('enemy_groups:\n  - name: Orcs\n    creatures:\n      - name: Orc\n    is_')).toEqual(['is_squad']);
	});

	test('the malice object: its own keys', () => {
		expect(init('malice:\n  ')).toEqual(['value', 'round_gain']);
		expect(init('malice:\n  round')).toEqual(['round_gain']);
	});

	test('an enum nested under a creature: `squad_role:` offers the roles, on a `- ` line and under it', () => {
		const head = 'enemy_groups:\n  - name: Squad\n    creatures:\n';
		expect(init(head + '      - name: G\n        squad_role: ')).toEqual(['minion', 'captain', 'attached']);
		expect(init(head + '      - name: G\n        squad_role: ca')).toEqual(['captain']);
		expect(init(head + '      - squad_role: ')).toEqual(['minion', 'captain', 'attached']);
	});

	test('an enum key that is not in the nested object offers no values (`name` has none)', () => {
		expect(init('heroes:\n  - name: ')).toEqual([]);
		expect(init('heroes:\n  - squad_role: ')).toEqual([]);
	});

	test('a top-level key is never offered inside a nested object (`heroes`, `malice`, `round` are not hero keys)', () => {
		for (const typed of ['hero', 'mal', 'rou', 'enemy']) expect(init('heroes:\n  - name: A\n    ' + typed)).toEqual([]);
		expect(init('malice:\n  hero')).toEqual([]);
	});

	test('a bare word in a `conditions:` list is a condition name, never a key (the entries are strings or objects: no entry schema)', () => {
		expect(init('heroes:\n  - name: A\n    conditions:\n      - gra')).toBeNull();
		expect(init('heroes:\n  - name: A\n    conditions:\n      - ')).toBeNull();
		expect(init('heroes:\n  - name: A\n    conditions:\n      - key: grabbed\n        dur')).toBeNull();
	});

	test('the top level is untouched: a bare word at column 0 after nested content still lists the top-level keys', () => {
		expect(init('heroes:\n  - name: A\n    max_stamina: 5\nmal')).toEqual(['malice']);
		expect(init('heroes:\n  - name: A\nround: ')).toEqual([]);
	});
});

describe('SC-707 nested keys: other elements with nested objects', () => {
	test('ds-roll `tiers:` offers t1 / t2 / t3, and `tiers` itself is not offered inside it', () => {
		expect(offered(real(), 'ds-roll', 'tiers:\n  ')).toEqual(['t1', 't2', 't3']);
		expect(offered(real(), 'ds-roll', 'tiers:\n  t')).toEqual(['t1', 't2', 't3']);
		expect(offered(real(), 'ds-roll', 'tiers:\n  tie')).toEqual([]);
	});

	test('ds-skills `custom_skills:` entries (a list of objects behind allOf / $ref): the entry\'s keys, and a `- ` first key', () => {
		expect(offered(real(), 'ds-skills', 'custom_skills:\n  - ')).toEqual(['name', 'has_skill', 'skill_group', 'description']);
		expect(offered(real(), 'ds-skills', 'custom_skills:\n  - name: Juggling\n    has')).toEqual(['has_skill']);
		// the entries of `skills:` are plain strings: a bare word there is a skill name, not a key
		expect(offered(real(), 'ds-skills', 'skills:\n  - cl')).toBeNull();
	});

	test('ds-conditions `conditions:` entries are a string-or-object choice: nothing is offered in them', () => {
		expect(offered(real(), 'ds-conditions', 'conditions:\n  - ')).toBeNull();
		expect(offered(real(), 'ds-conditions', 'conditions:\n  - key: grabbed\n    ')).toBeNull();
	});
});

describe('SC-707 the path walk on a synthetic schema', () => {
	test('two levels of objects, and an enum at the bottom', () => {
		expect(x('box:\n  inner:\n    ')).toEqual(['depth', 'unit']);
		expect(x('box:\n  inner:\n    unit: ')).toEqual(['cm', 'in']);
		expect(x('box:\n  ')).toEqual(['width', 'inner']);
	});

	test('a list inside a list entry: the inner entry\'s keys', () => {
		expect(x('entries:\n  - id: 1\n    parts:\n      - label: a\n        ')).toEqual(['size']);
		expect(x('entries:\n  - id: 1\n    parts:\n      - label: a\n        size: ')).toEqual(['s', 'm', 'l']);
		expect(x('entries:\n  - id: 1\n    parts:\n      - label: a\n    ')).toEqual(['kind']);
	});

	test('a key above the cursor with a value does not open a child: an indented line under it resolves to nothing', () => {
		expect(x('title: Foo\n  ')).toBeNull();
		expect(x('title: Foo\n  bar')).toBeNull();
		expect(x('note:\n  ')).toBeNull(); // a string-typed key: no properties to offer
	});

	test('an unknown key opens nothing', () => {
		expect(x('nothing:\n  ')).toBeNull();
		expect(x('"quoted key":\n  ')).toBeNull();
	});

	test('a list of plain strings, and a string-or-object list, offer no keys', () => {
		expect(x('tags:\n  - ')).toBeNull();
		expect(x('mixed:\n  - ')).toBeNull();
		expect(x('mixed:\n  - ke')).toBeNull();
	});

	test('odd indentation: a line that matches no open level offers nothing', () => {
		expect(x('box:\n    inner:\n  ')).toBeNull(); // 2 is neither the children\'s column (4) nor the top level
		expect(x('box:\n    inner:\n      unit: cm\n     ')).toBeNull(); // 5, between the two levels (4 and 6)
		expect(x('entries:\n  - id: 1\n   ')).toBeNull(); // 3, between the dash and its keys
	});

	test('a tab in the indentation (the cursor line or above it) offers nothing', () => {
		expect(x('box:\n\t')).toBeNull();
		expect(x('box:\n\twidth: 1\n  ')).toBeNull();
	});

	test('flow style: nothing inside a flow collection, and a flow value does not open a child', () => {
		expect(x('box: { width: 1,\n  ')).toBeNull();
		expect(x('tags: [a,\n  ')).toBeNull();
		expect(x('box: { width: 1 }\n  ')).toBeNull();
		expect(x('entries:\n  - { id: 1 }\n  - ')).toEqual(['id', 'kind', 'parts']);
	});

	test('block scalars: the text of one is not a key, and the line after it is read again', () => {
		expect(x('note: |\n  some text\n  ')).toBeNull();
		expect(x('note: >-\n  some text\n  more')).toBeNull();
		expect(x('box:\n  inner:\n    unit: cm\n  note: |\n    text\n  ')).toEqual(['width']);
	});

	test('a quoted string that runs over lines is not a key line', () => {
		expect(x('note: "one\n  two\n  ')).toBeNull();
		expect(x('note: "one\n  two"\nbox:\n  ')).toEqual(['width', 'inner']);
	});

	test('comments and blank lines between the parent and the cursor are ignored', () => {
		expect(x('box:\n\n  # a note\n  ')).toEqual(['width', 'inner']);
		expect(x('entries:  # the list\n  - id: 1 # first\n    ')).toEqual(['kind', 'parts']);
	});

	test('a value after a comment-only tail still opens the child; a wrapped scalar line above does not break the walk', () => {
		expect(x('note: one\n  more text\nbox:\n  ')).toEqual(['width', 'inner']);
	});

	// A `#` inside a quoted value is text, not a comment: it must not read as an unclosed quote and freeze the walk on the wrong object.
	test('a quoted value with a ` #` in it (a name like "Bob #1") does not freeze the walk: the next group offers the group\'s keys', () => {
		const head = (q: string) => `heroes:\n  - name: ${q}Bob #1${q}\n    max_stamina: 3\nenemy_groups:\n  - name: ${q}Orcs${q}\n    `;
		expect(init(head('"'))).toEqual(['creatures', 'is_squad']);
		expect(init(head("'"))).toEqual(['creatures', 'is_squad']);
	});

	test('directly under a hero named "Bob #1" the hero keys are offered (double and single quotes)', () => {
		expect(init('heroes:\n  - name: "Bob #1"\n    ')).toEqual(without(HERO_KEYS, 'name'));
		expect(init("heroes:\n  - name: 'Bob #1'\n    ")).toEqual(without(HERO_KEYS, 'name'));
	});

	test('a flow list holding a quoted `#` closes where it ends: the group after it still gets the group keys', () => {
		const doc = 'heroes:\n  - name: A\n    conditions: [grabbed, "x #y"]\nenemy_groups:\n  - name: G\n    ';
		expect(init(doc)).toEqual(['creatures', 'is_squad']);
		expect(init('heroes:\n  - { name: "a #b", max_stamina: 1 }\n  - ')).toEqual(HERO_KEYS);
	});

	test('a real trailing comment after a quoted value is still a comment, and an apostrophe in a plain word opens no quote', () => {
		expect(init('heroes:\n  - name: "Bob" # the first\nenemy_groups:\n  - name: G\n    ')).toEqual(['creatures', 'is_squad']);
		expect(init("heroes:\n  - name: Bob's # first\nenemy_groups:\n  - name: G\n    ")).toEqual(['creatures', 'is_squad']);
	});

	// SC-707 round 5: the rules of the quote-aware comment strip, each pinned (a quote opens only where a scalar starts; `\"` and `''` escape; a
	// flow item's comment is stripped; a string that runs over lines is text on every line).
	const GROUP_KEYS = ['name', 'creatures', 'is_squad'];
	const groupAfter = (hero: string) => init(`heroes:\n  - name: A\n${hero}\nenemy_groups:\n  - name: G\n    `);

	test('a quote does not open after a space inside a plain word: `Bob \'x` and `it\'s` in a flow list leave the comment a comment', () => {
		expect(groupAfter("    conditions: [Bob 'x, y] # {")).toEqual(without(GROUP_KEYS, 'name'));
		expect(groupAfter("    conditions: [it's, grabbed] # don't [")).toEqual(without(GROUP_KEYS, 'name'));
		// with a stray `}` on the next line the old reading kept the flow open and offered the HERO keys inside the group
		expect(init("heroes:\n  - name: A\n    conditions: [Bob 'x, y] # {\nenemy_groups:\n  - name: G}\n    ")).toEqual(without(GROUP_KEYS, 'name'));
	});

	test('a string that runs over lines inside a flow list: the walk gives up (nothing), and a stray `]` later never yields the hero keys', () => {
		expect(groupAfter('    conditions: [a, "b\n      c # d", e]')).toBeNull();
		expect(init('heroes:\n  - name: A\n    conditions: [a, "b\n      c # d", e]\nenemy_groups:\n  - name: G]\n    ')).toBeNull();
	});

	test('the same give-up on a CONTINUATION line of a flow list (the string starts on a later line than the `[`)', () => {
		expect(groupAfter('    conditions: [a,\n      "b\n      c # d", e]')).toBeNull();
	});

	test('... and a stray `]` after it never yields the hero keys inside the group', () => {
		expect(init('heroes:\n  - name: A\n    conditions: [a,\n      "b\n      c # d", e]\nenemy_groups:\n  - name: G]\n    ')).toBeNull();
	});

	test('inside a quote that runs over lines, a line that starts with `#` is text, not a comment', () => {
		expect(init('heroes:\n  - name: "Bob\n      #1 the Orc"\n    max_stamina: 3\nenemy_groups:\n  - name: "Orcs"\n    ')).toEqual(without(GROUP_KEYS, 'name'));
	});

	test('a flow item\'s trailing comment is stripped before its brackets are counted', () => {
		expect(init('heroes:\n  - {name: "a #b"} # c {\n  - ')).toEqual(HERO_KEYS);
	});

	test('an escaped quote (`\\"`) and a doubled single quote (`\'\'`) do not end the string, so the `#` after them stays text', () => {
		expect(init('heroes:\n  - name: "Bob \\" #1"\nenemy_groups:\n  - name: G\n    ')).toEqual(without(GROUP_KEYS, 'name'));
		expect(init("heroes:\n  - name: 'Bob''s #1'\nenemy_groups:\n  - name: G\n    ")).toEqual(without(GROUP_KEYS, 'name'));
	});

	test('#398: a nested key in a callout-quoted block resolves as at the left margin; the range is in the note\'s own columns', () => {
		const s = new DsSchemaSuggest(new App() as any, synth());
		const editor = new CmEditor('> ```ds-x\n> box:\n>   wi');
		expect(s.onTrigger({ line: 2, ch: 6 }, editor as never, null)).toEqual({ start: { line: 2, ch: 4 }, end: { line: 2, ch: 6 }, query: 'wi' });
	});

	test('a comment line, a list-in-list and a flow item on the cursor line offer nothing', () => {
		expect(x('box:\n  # wi')).toBeNull();
		expect(x('entries:\n  - - ')).toBeNull();
		expect(x('entries:\n  - {')).toBeNull();
	});

	test('the deferred-off check (SC-406) still covers nested lines', () => {
		const r = real();
		setExperimental(false);
		expect(offered(r, 'ds-roll', 'tiers:\n  t')).toBeNull();
		setExperimental(true);
		expect(offered(r, 'ds-roll', 'tiers:\n  t')).toEqual(['t1', 't2', 't3']);
	});
});

describe('SC-707 accepting a nested suggestion writes the key or value and nothing else', () => {
	test('a nested key replaces the typed prefix and the cursor lands behind it', () => {
		const s = new DsSchemaSuggest(new App() as any, real());
		const editor = new CmEditor('```ds-initiative\nheroes:\n  - name: A\n    max', { line: 3, ch: 7 });
		const info = s.onTrigger({ line: 3, ch: 7 }, editor as never, null)!;
		s.getSuggestions({ editor: editor as never, file: null as never, ...info });
		s.context = { editor: editor as never, file: null as never, ...info };
		s.selectSuggestion('max_stamina');
		expect(editor.getValue()).toBe('```ds-initiative\nheroes:\n  - name: A\n    max_stamina');
		expect(editor.getCursor()).toEqual({ line: 3, ch: 15 });
	});

	test('a nested enum value is written after the colon with one space, over the value word', () => {
		const s = new DsSchemaSuggest(new App() as any, real());
		const doc = '```ds-initiative\nenemy_groups:\n  - name: S\n    creatures:\n      - name: G\n        squad_role:';
		const editor = new CmEditor(doc, { line: 5, ch: 19 });
		const info = s.onTrigger({ line: 5, ch: 19 }, editor as never, null)!;
		s.context = { editor: editor as never, file: null as never, ...info };
		s.selectSuggestion('minion');
		expect(editor.getValue()).toBe(doc + ' minion');
	});
});

// #281: the key list leaves out the fields the cursor's object already has, above the cursor or below it (down to the closing fence).
describe('#281: fields the object already has are not offered again', () => {
	/** The list at the end of `above`'s last line, with `below` under it and a closing fence after that. */
	function offeredAt(registry: ReturnType<typeof real>, fence: string, above: string, below: string): string[] | null {
		const s = new DsSchemaSuggest(new App() as any, registry);
		// The note's own lines after the closing fence use the schema's key names: reading past the closer would leave them out.
		const editor = new CmEditor('```' + fence + '\n' + above + '\n' + below + '\n```\nmode: fast\nnote: n\nbox: 1');
		const line = above.split('\n').length;
		const info = s.onTrigger({ line, ch: editor.getLine(line).length }, editor as never, null);
		return info === null ? null : (s.getSuggestions({ editor: editor as never, file: null as never, ...info }) as string[]);
	}

	test('the issue: a hero that has `max_stamina:` is not offered it again on a new line under it', () => {
		expect(init('heroes:\n  - name: Frodo\n    max_stamina: 30\n    ')).toEqual(without(HERO_KEYS, 'name', 'max_stamina'));
		expect(init('heroes:\n  - name: Frodo\n    max_stamina: 30\n    max')).toEqual([]);
	});

	test('a field written below the cursor in the same entry is left out; the next entry\'s fields are not', () => {
		expect(offeredAt(real(), 'ds-initiative', 'heroes:\n  - name: A\n    ', '    max_stamina: 3\n    conditions:\n      - grabbed\n  - name: B\n    image: b.png')).toEqual(
			without(HERO_KEYS, 'name', 'max_stamina', 'conditions'),
		);
	});

	test('a new `- ` entry starts with nothing written: the previous entry\'s fields are offered', () => {
		expect(init('heroes:\n  - name: A\n    max_stamina: 3\n  - ')).toEqual(HERO_KEYS);
	});

	test('keys of a child object do not count for its parent, and the parent\'s keys do not count inside the child', () => {
		expect(x('entries:\n  - id: 1\n    parts:\n      - label: a\n        size: s\n    ')).toEqual(['kind']);
		expect(x('entries:\n  - id: 1\n    kind: one\n    parts:\n      - ')).toEqual(['label', 'size']);
		expect(x('box:\n  width: 3\n  inner:\n    ')).toEqual(['depth', 'unit']);
	});

	test('the top level: keys above and below the cursor are left out, including keys after a list written at its key\'s column', () => {
		expect(offeredAt(synth(), 'ds-x', 'title: T\n', 'tags:\n- a\n- b\nmode: fast\nbox:\n  width: 1')).toEqual(['note', 'entries', 'mixed']);
	});

	test('the cursor line\'s own key is still offered, and a mid-word pick replaces it and keeps its value', () => {
		const s = new DsSchemaSuggest(new App() as any, synth());
		const doc = '```ds-x\ntitle: T\nmode: fast\nnote: n\n```';
		const editor = new CmEditor(doc, { line: 2, ch: 2 }); // `mo|de: fast`
		const info = s.onTrigger(editor.getCursor(), editor as never, null);
		expect(info).not.toBeNull();
		expect(s.getSuggestions({ editor: editor as never, file: null as never, ...info! })).toEqual(['mode']);
		s.context = { editor: editor as never, file: null as never, ...info! };
		s.selectSuggestion('mode');
		expect(editor.getValue()).toBe(doc);
		expect(editor.getCursor()).toEqual({ line: 2, ch: 4 }); // the pick was written (over the whole key), and the cursor is after it
	});

	test('a value the cursor line itself opens (a quote, a flow list, a block scalar) is followed: its lines below are not keys', () => {
		const at = (doc: string, line: number) => {
			const s = new DsSchemaSuggest(new App() as any, synth());
			const editor = new CmEditor('```ds-x\n' + doc + '\n```', { line, ch: 0 });
			const info = s.onTrigger(editor.getCursor(), editor as never, null);
			return info === null ? null : s.getSuggestions({ editor: editor as never, file: null as never, ...info });
		};
		// the cursor at the start of `note: "first`: the quote runs on to `mode: still quoted"`, which is not a key
		expect(at('title: T\nnote: "first\nmode: still quoted"\nbox: 1', 2)).toEqual(['mode', 'note', 'tags', 'entries', 'mixed']);
		expect(at('title: T\ntags: [a,\nmode: b]\nbox: 1', 2)).toEqual(['mode', 'note', 'tags', 'entries', 'mixed']);
		expect(at('title: T\nnote: |\n  mode: text\nbox: 1', 2)).toEqual(['mode', 'note', 'tags', 'entries', 'mixed']);
		// a quote inside a flow list that runs over lines: the walk cannot follow it, so nothing below is read (`mode` is offered, `box` too)
		expect(at('title: T\ntags: ["first\nmode: still quoted"]\nbox: 1', 2)).toEqual(['mode', 'note', 'tags', 'entries', 'mixed', 'box']);
	});

	test('the scan below ends at the fence that closes the block, not at another block\'s opener or a shorter fence', () => {
		const at = (doc: string, line: number) => {
			const s = new DsSchemaSuggest(new App() as any, synth());
			const editor = new CmEditor(doc, { line, ch: 0 });
			const info = s.onTrigger(editor.getCursor(), editor as never, null);
			return info === null ? null : s.getSuggestions({ editor: editor as never, file: null as never, ...info });
		};
		// still unclosed (`ds-y`'s opener has an info string, so it closes nothing): nothing below is read, all fields are offered
		expect(at('```ds-x\ntitle: T\n\nmode: prose\n```ds-y\nbox: 1', 2)).toEqual(['mode', 'note', 'tags', 'entries', 'mixed', 'box']);
		// a new block typed above a closed one: `ds-y`'s closer is not this block's, and `ds-y`'s keys are not its fields
		expect(at('```ds-x\ntitle: T\n\nsome prose\n```ds-y\nmode: fast\nbox: 1\n```', 2)).toEqual(['mode', 'note', 'tags', 'entries', 'mixed', 'box']);
		// a ```` fence: a ``` line inside it is text, and `mode` after it is still the block's
		expect(at('````ds-x\ntitle: T\n\n```\nmode: fast\n````', 2)).toEqual(['note', 'tags', 'entries', 'mixed', 'box']);
	});

	test('a cursor `- key:` with an empty value still counts the fields under it in the same entry', () => {
		const s = new DsSchemaSuggest(new App() as any, real());
		const editor = new CmEditor('```ds-initiative\nheroes:\n  - name:\n    max_stamina: 3\n```', { line: 2, ch: 4 }); // `- |name:`
		const info = s.onTrigger(editor.getCursor(), editor as never, null);
		expect(info).not.toBeNull();
		expect(s.getSuggestions({ editor: editor as never, file: null as never, ...info! })).toEqual(without(HERO_KEYS, 'max_stamina'));
	});

	test('a `- ` cursor in a list written at its key\'s column: the next `- ` ends the entry, so its keys are not counted', () => {
		expect(offeredAt(real(), 'ds-initiative', 'heroes:\n- ', '  max_stamina: 3\n- name: B\n  image: b.png')).toEqual(without(HERO_KEYS, 'max_stamina'));
	});

	test('the next `- ` entry below ends the cursor\'s entry: its keys are not counted; a key at an odd column between ends it too', () => {
		expect(offeredAt(real(), 'ds-initiative', 'heroes:\n  - name: A\n    ', '  - name: B\n    max_stamina: 1')).toEqual(without(HERO_KEYS, 'name'));
		expect(offeredAt(real(), 'ds-initiative', 'heroes:\n  - name: A\n    ', '   max_stamina: 1\n    image: x\n  - name: B')).toEqual(without(HERO_KEYS, 'name'));
	});

	test('a quoted key is decoded when JSON can read it; one with a YAML-only escape keeps its raw text, so that field is offered again', () => {
		expect(offeredAt(synth(), 'ds-x', 'title: T\n"mo\\u0064e": x\n', 'note: n')).toEqual(['tags', 'entries', 'mixed', 'box']);
		expect(offeredAt(synth(), 'ds-x', 'title: T\n"\\x6dode": x\n', 'note: n')).toEqual(['mode', 'tags', 'entries', 'mixed', 'box']);
	});

	test('a cursor line left of a block scalar above ends it: the siblings below are read again', () => {
		const s = new DsSchemaSuggest(new App() as any, real());
		const doc = '```ds-initiative\nheroes:\n  - name: |\n      Frodo\n  -   name: Sam\n      max_stamina: 30\n```';
		const editor = new CmEditor(doc, { line: 4, ch: 6 }); // `  -   |name: Sam`
		const info = s.onTrigger(editor.getCursor(), editor as never, null);
		expect(info).not.toBeNull();
		expect(s.getSuggestions({ editor: editor as never, file: null as never, ...info! })).toEqual(without(HERO_KEYS, 'max_stamina'));
	});

	test('a block with no closing fence yet reads nothing below the cursor: the note\'s text after it is not the block\'s', () => {
		const s = new DsSchemaSuggest(new App() as any, synth());
		const editor = new CmEditor('```ds-x\ntitle: T\n\nmode: a line of the note, not of the block', { line: 2, ch: 0 });
		const info = s.onTrigger(editor.getCursor(), editor as never, null);
		expect(info).not.toBeNull();
		expect(s.getSuggestions({ editor: editor as never, file: null as never, ...info! })).toEqual(['mode', 'note', 'tags', 'entries', 'mixed', 'box']);
	});

	test('below the cursor, a tab inside a block scalar is its text: the scan goes on to the keys after it', () => {
		expect(offeredAt(synth(), 'ds-x', 'title: T\n', 'note: |\n  \tcode\nmode: fast')).toEqual(['tags', 'entries', 'mixed', 'box']);
	});

	test('a stray `- x:` below the cursor at the top level fits no open level: it is skipped, and the scan goes on to the keys after it', () => {
		expect(offeredAt(synth(), 'ds-x', 'title: T\n', '- mode: x\nnote: n')).toEqual(['mode', 'tags', 'entries', 'mixed', 'box']);
	});

	test('a `- ` cursor line: the fields written under it, in the same entry, are left out; the next entry ends it', () => {
		expect(offeredAt(real(), 'ds-initiative', 'heroes:\n  - ', '    max_stamina: 3\n    image: a.png\n  - name: B\n    conditions: []')).toEqual(
			without(HERO_KEYS, 'max_stamina', 'image'),
		);
	});

	test('below the cursor, a line inside a quote or a flow collection is not a key, even at the key\'s column', () => {
		expect(offeredAt(synth(), 'ds-x', 'title: T\n', 'note: "line one\nmode: still the quote"\nbox: {\nentries: 1}')).toEqual(['mode', 'tags', 'entries', 'mixed']);
		expect(offeredAt(synth(), 'ds-x', 'title: T\n', 'note: |\n  mode: text\nbox:\n  width: 1')).toEqual(['mode', 'tags', 'entries', 'mixed']);
	});

	test('below the cursor, a line the walk cannot read (a tab) ends the scan; the keys found before it are still left out', () => {
		expect(offeredAt(synth(), 'ds-x', 'title: T\n', 'mode: fast\n\tbad: 1\nnote: n')).toEqual(['note', 'tags', 'entries', 'mixed', 'box']);
	});

	test('quoted keys and a space before the colon count as written', () => {
		expect(offeredAt(synth(), 'ds-x', '"title": T\n', "'mode': fast\nbox : 1\nnote: n")).toEqual(['tags', 'entries', 'mixed']);
	});

	test('a cursor `key:` with an empty value: the keys of its child below are not the object\'s, the sibling after them is', () => {
		const scope = keyScopeAt(['title: T'], 'box:', ['  width: 1', '  inner:', '    depth: 2', 'mode: fast'], 0, 0, nodeFromSchemaYaml(SYNTH)!);
		expect(scope).toEqual({ node: expect.anything(), written: ['title', 'mode'] });
		// The child is opened, not skipped: its block scalar is followed, so the tab in that text does not end the scan before `mode`.
		const scalar = keyScopeAt(['title: T'], 'box:', ['  description: |', '    \tcode', 'mode: fast'], 0, 0, nodeFromSchemaYaml(SYNTH)!);
		expect(scalar).toEqual({ node: expect.anything(), written: ['title', 'mode'] });
	});

	// The editor splits a CRLF note into lines without the `\r`, so this calls the walk directly with lines that keep it.
	test('lines that end in `\\r` (above, the cursor line, below) are read as if they did not', () => {
		const scope = keyScopeAt(['title: T\r'], 'note: "first\r', ['mode: still quoted"\r', 'box: 1\r'], 0, 0, nodeFromSchemaYaml(SYNTH)!);
		expect(scope).toEqual({ node: expect.anything(), written: ['title', 'box'] }); // `mode` is the quote's text, not a key
	});

	test('a block the walk cannot read above the cursor (a tab) leaves nothing out at the top level', () => {
		expect(offeredAt(synth(), 'ds-x', 'title: T\n\tbad: 1\n', 'note: n')).toEqual(['title', 'mode', 'note', 'tags', 'entries', 'mixed', 'box']);
	});
});
