// SC-736 — e2e/driver/loadYaml.ts replaced js-yaml's `load` in the e2e driver. An empty block body must stay
// `undefined` (CTR-W14 tells it from an explicit null); other empty-ish text is `null`, as js-yaml gave.
import { loadYaml } from '../../../e2e/driver/loadYaml';

describe('SC-736: loadYaml keeps js-yaml load semantics for empty input', () => {
	test("'' is undefined; whitespace-only and comment-only text is null; a value is parsed; a syntax error throws", () => {
		expect(loadYaml('')).toBeUndefined();
		expect(loadYaml('   \n')).toBeNull();
		expect(loadYaml('# only a comment\n')).toBeNull();
		expect(loadYaml('~')).toBeNull();
		expect(loadYaml('count: 5\nnames: [a, b]\n')).toEqual({ count: 5, names: ['a', 'b'] });
		expect(() => loadYaml('a: [unclosed')).toThrow();
	});
});
