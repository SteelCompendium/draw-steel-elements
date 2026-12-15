import { ConditionManager, conditionKeysEqual } from '@utils/Conditions';

// SC-197: taunted is one of the nine real Draw Steel rules conditions, but was filed
// under pseudoConditions from the start. These assert against the actual rules-defined
// set BY NAME (not a snapshot/count) so a future misfile of any of these nine trips a
// real failure instead of silently changing a number.
const RULES_CONDITIONS = [
	'bleeding',
	'dazed',
	'frightened',
	'grabbed',
	'prone',
	'restrained',
	'slowed',
	'taunted',
	'weakened',
] as const;

describe('SC-197: ConditionManager.getConditions() carries all nine rules conditions', () => {
	test('getConditions() contains exactly the nine Draw Steel rules conditions, by key', () => {
		const mgr = new ConditionManager();
		const keys = mgr.getConditions().map((c) => c.key);
		expect(new Set(keys)).toEqual(new Set(RULES_CONDITIONS));
		expect(keys).toHaveLength(RULES_CONDITIONS.length);
	});

	test.each(RULES_CONDITIONS)('%s is a real condition, not a pseudo condition', (key) => {
		const mgr = new ConditionManager();
		expect(mgr.getConditionByKey(key)).toBeDefined();
		expect(mgr.getPseudoConditionByKey(key)).toBeUndefined();
	});

	test('taunted specifically: real, not pseudo (the SC-197 regression)', () => {
		const mgr = new ConditionManager();
		expect(mgr.getConditionByKey('taunted')).toEqual({
			key: 'taunted',
			displayName: 'Taunted',
			iconName: 'mouse-pointer-click',
		});
		expect(mgr.getPseudoConditionByKey('taunted')).toBeUndefined();
	});

	test('getAnyConditionByKey still resolves taunted (consumer-facing lookup unaffected)', () => {
		const mgr = new ConditionManager();
		expect(mgr.getAnyConditionByKey('taunted')?.displayName).toBe('Taunted');
	});

	test('the two lists are disjoint — no key appears in both', () => {
		const mgr = new ConditionManager();
		const realKeys = new Set(mgr.getConditions().map((c) => c.key));
		const pseudoKeys = mgr.getPseudoConditions().map((c) => c.key);
		for (const key of pseudoKeys) {
			expect(realKeys.has(key)).toBe(false);
		}
	});
});

// SC-583: condition keys match regardless of case, through one helper.
describe('SC-583: conditionKeysEqual', () => {
	test('equal ignoring case, unequal otherwise', () => {
		expect(conditionKeysEqual('dazed', 'dazed')).toBe(true);
		expect(conditionKeysEqual('Dazed', 'dazed')).toBe(true);
		expect(conditionKeysEqual('DAZED', 'dAzEd')).toBe(true);
		expect(conditionKeysEqual('dazed', 'bleeding')).toBe(false);
	});
});

describe('#231: conditionKeysEqual compares by slug, so spaces and punctuation match too', () => {
	test('a key in name form is the same condition as its slug', () => {
		expect(conditionKeysEqual('high-ground', 'High Ground')).toBe(true);
		expect(conditionKeysEqual('Hex Mark', 'hex-mark')).toBe(true);
		expect(conditionKeysEqual('used triggered action', 'used-triggered-action')).toBe(true);
		expect(conditionKeysEqual(' Dazed ', 'dazed')).toBe(true);
		expect(conditionKeysEqual('Ünholy', 'unholy')).toBe(true); // the slugger's accent folding
		expect(conditionKeysEqual('high-ground', 'hidden')).toBe(false);
	});

	test('a space, hyphen, underscore or dot between words counts the same; no separator at all does not', () => {
		expect(conditionKeysEqual('high_ground', 'high-ground')).toBe(true);
		expect(conditionKeysEqual('High.Ground', 'high-ground')).toBe(true);
		expect(conditionKeysEqual('highground', 'high-ground')).toBe(false);
	});

	test('a key that is not plain words keeps the case-insensitive compare, so two different ones stay different', () => {
		// nothing left (punctuation only)
		expect(conditionKeysEqual('???', '!!!')).toBe(false);
		expect(conditionKeysEqual('???', '???')).toBe(true);
		expect(conditionKeysEqual('???', 'dazed')).toBe(false);
		// letters outside a-z would be dropped: `火傷 2` and `毒 2` both slug to `2`
		expect(conditionKeysEqual('火傷 2', '毒 2')).toBe(false);
		expect(conditionKeysEqual('火傷 2', '火傷 2')).toBe(true);
		expect(conditionKeysEqual('Straße', 'STRASSE')).toBe(false);
		expect(conditionKeysEqual('Straße', 'STRAßE')).toBe(true);
		// symbols would be dropped: `C++` and `C#` both slug to `c`, `🔥 2` and `❄ 2` to `2`, `™` to `tm`
		expect(conditionKeysEqual('C++', 'C#')).toBe(false);
		expect(conditionKeysEqual('🔥 2', '❄ 2')).toBe(false);
		expect(conditionKeysEqual('+2', '-2')).toBe(false);
		expect(conditionKeysEqual('™', 'tm')).toBe(false);
		expect(conditionKeysEqual('Marked!', 'marked')).toBe(false);
	});

	test('no length cap in the compare: two long keys that differ only after 64 characters stay different', () => {
		const shared = 'a'.repeat(70);
		expect(conditionKeysEqual(`${shared} one`, `${shared} two`)).toBe(false);
		expect(conditionKeysEqual(`${shared} One`, `${shared}-one`)).toBe(true);
	});

	test('the registry finds a hand-written name-form key and returns the canonical entry', () => {
		const mgr = new ConditionManager();
		expect(mgr.getPseudoConditionByKey('High Ground')?.key).toBe('high-ground');
		expect(mgr.getPseudoConditionByKey('Triggered Action Used')).toBeUndefined(); // the display name is not a key
		expect(mgr.getConditionByKey('Dazed ')?.key).toBe('dazed');
	});
});

describe('SC-583: ConditionManager lookups ignore key case', () => {
	test('a standard condition is found under any casing and returns its registry entry (canonical key kept)', () => {
		const mgr = new ConditionManager();
		expect(mgr.getConditionByKey('Dazed')).toBe(mgr.getConditionByKey('dazed'));
		expect(mgr.getConditionByKey('DAZED')?.key).toBe('dazed');
		expect(mgr.getAnyConditionByKey('Taunted')?.displayName).toBe('Taunted');
	});

	test('a pseudo condition is found under any casing', () => {
		const mgr = new ConditionManager();
		expect(mgr.getPseudoConditionByKey('High-Ground')?.key).toBe('high-ground');
		expect(mgr.getAnyConditionByKey('Winded')?.iconName).toBe('wind');
	});

	test('a casing of a standard key does not leak across the two lists, and an unknown key is still unknown', () => {
		const mgr = new ConditionManager();
		expect(mgr.getPseudoConditionByKey('Dazed')).toBeUndefined();
		expect(mgr.getConditionByKey('Marked')).toBeUndefined();
		expect(mgr.getAnyConditionByKey('Hexed')).toBeUndefined();
	});
});
