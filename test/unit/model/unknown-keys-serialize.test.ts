// #264 — stamina bar and project: a key the element does not read (`note_to_self:`, `extra: {a: 1}`) survives parse -> serialize. Both wrote
// the block from the model alone, so the first write deleted it. The counter's own version of this is in counter-serialize.test.ts (SC-671).
import { parseYaml } from '../../mocks/obsidian';
import * as project from '../../../src/elements/project/model';
import * as stamina from '../../../src/elements/stamina-bar/model';
import { recordingUnknownKeys, stringifyWithUnknownKeys } from '../../../src/elements/shared/unknownKeys';
import { StaminaBar } from '../../../src/model/StaminaBar';

const UNKNOWN = ['note_to_self: keep me', 'extra:', '  a: 1', '  deep:', '    - x', 'nothing:', 'tags: [a, b]'];
const UNKNOWN_VALUES = { note_to_self: 'keep me', extra: { a: 1, deep: ['x'] }, nothing: null, tags: ['a', 'b'] };
const UNKNOWN_KEYS = Object.keys(UNKNOWN_VALUES);

interface Case {
	name: string;
	/** The element's own lines, every key it reads, in the order it writes them. */
	known: string[];
	/** Parse `source`, change one value the way a write does, serialize. */
	write: (source: string) => string;
	roundTrip: (source: string) => string;
	changed: Record<string, unknown>;
	/** The fewest keys a block needs. */
	minimal: string;
}

const CASES: Case[] = [
	{
		name: 'stamina bar',
		known: [
			'collapsible: false', 'collapse_default: true', 'max_stamina: 20', 'current_stamina: 15', 'temp_stamina: 2', 'recoveries: 3', 'recoveries_max: 6',
			'height: 2', 'style: sheet', '_dse_anchor: abc123',
		],
		write: (source) => {
			const m = stamina.parse(parseYaml(source), source);
			m.current_stamina = 12;
			return stamina.serialize(m);
		},
		roundTrip: (source) => stamina.serialize(stamina.parse(parseYaml(source), source)),
		changed: { current_stamina: 12 },
		minimal: 'max_stamina: 20',
	},
	{
		name: 'project',
		known: [
			'goal_name: Airship', 'goal_code: some/code', 'goal_points: 100', 'accrued: 5', 'prerequisites:\n  item: lodestone', 'rolls:\n  - respite: 1\n    roll: 5\n    points: 5',
			'current_respite: 2', '_dse_anchor: abc123',
		],
		write: (source) => {
			const m = project.parse(parseYaml(source), source);
			m.accrued = 12;
			return project.serialize(m);
		},
		roundTrip: (source) => project.serialize(project.parse(parseYaml(source), source)),
		changed: { accrued: 12 },
		minimal: 'goal_name: Airship',
	},
];

describe.each(CASES)('#264: $name unknown keys', ({ known, write, roundTrip, changed, minimal }) => {
	const knownKeys = known.map((line) => line.split(':')[0]);

	test('a scalar, a nested map, a null and a list come back with the same values after a write, after the known keys, in their original order', () => {
		// the unknown keys come first and the known ones last in the source, so the order below is the writer's
		const data = parseYaml(write([...UNKNOWN, ...known].join('\n')));
		expect(data).toMatchObject({ ...UNKNOWN_VALUES, ...changed });
		expect(Object.keys(data)).toEqual([...knownKeys, ...UNKNOWN_KEYS]);
	});

	test('a block with no unknown keys is written as before: the same bytes back', () => {
		expect(roundTrip(known.join('\n'))).toBe(known.join('\n'));
	});

	test('no default is added beside an unknown key (SC-466 / SC-482 still hold)', () => {
		expect(roundTrip(`note_to_self: keep me\n${minimal}`)).toBe(`${minimal}\nnote_to_self: keep me`);
	});

	test('the plugin\'s own output is stable: a second and a third pass change nothing', () => {
		const first = roundTrip([...UNKNOWN, ...known].join('\n'));
		expect(roundTrip(first)).toBe(first);
		expect(roundTrip(roundTrip(first))).toBe(first);
	});

	test('keys named like members or the prototype are plain keys; nothing is polluted', () => {
		const out = roundTrip(`${minimal}\n__proto__:\n  polluted: yes\nconstructor: c\ntoJSON: j`);
		expect(({} as Record<string, unknown>).polluted).toBeUndefined();
		expect(Object.keys(parseYaml(out)).slice(1)).toEqual(['__proto__', 'constructor', 'toJSON']);
		expect(parseYaml(out)).toMatchObject({ constructor: 'c', toJSON: 'j' });
		expect(out).toContain('polluted');
	});
});

describe('#264: the shared helper', () => {
	test('a key that looks like an integer is written first, quoted (JavaScript key order, as in the counter), and is stable on the next pass', () => {
		const source = 'goal_name: A\nnote: x\n2024: year';
		const out = project.serialize(project.parse(parseYaml(source), source));
		expect(out).toBe('"2024": year\ngoal_name: A\nnote: x');
		expect(project.serialize(project.parse(parseYaml(out), out))).toBe(out);
	});

	test('two models keep each their own keys, and a re-parse carries only its own source\'s keys', () => {
		const parse = (source: string) => project.parse(parseYaml(source), source);
		const a = parse('goal_name: A\nkeep: 1\ngone: 2');
		const b = parse('goal_name: A\nkeep: 1\nadded: 3');
		expect(project.serialize(a)).toBe('goal_name: A\nkeep: 1\ngone: 2');
		expect(project.serialize(b)).toBe('goal_name: A\nkeep: 1\nadded: 3');
	});

	test('a key the model owns but the known list misses is written with the live value, once', () => {
		const parse = recordingUnknownKeys((data) => ({ ...(data as { step: number }) }), new Set<string>());
		const m = parse({ step: 5 }, '');
		m.step = 6;
		expect(stringifyWithUnknownKeys(m)).toBe('step: 6');
	});

	test.each([[null], ['text'], [['a', 'b']]])('a body that is not a mapping (%j) carries nothing', (data) => {
		const m = recordingUnknownKeys(() => ({ name: 'x' }), new Set(['name']))(data, '');
		expect(stringifyWithUnknownKeys(m)).toBe('name: x');
	});
});
