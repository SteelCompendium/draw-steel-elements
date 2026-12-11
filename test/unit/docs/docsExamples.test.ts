// SC-419 -- the docs' own examples are a contract: every complete `ds-*` block a docs page (or the README) shows
// (a plain fence, or one nested inside a four-backtick wrapper) must go through that element's real
// parse path -- `prepareModel`, the same function the render pipeline runs (YAML read, `prefs:` and
// collapse keys popped, schema validated, references resolved, `def.parse`) -- without an error.
// A failing example is a docs bug: fix the page, not this test.
//
// A page that shows a mistake on purpose puts `<!-- docs-example: expect-error -->` on the line
// before the fence (before the four-backtick wrapper, for a nested one). That example must FAIL.
//
// Not covered here: the view (a card drawing is DOM, see test/dom), compendium lookups (a
// reference parses to a pending `ref`; resolving it needs a synced compendium), and the YAML
// fragments (` ```yaml title="Inside the block" `), which are not whole blocks.
import fs from 'fs';
import path from 'path';
import { registerFrameworkElementDefinitions, FRAMEWORK_V2_DEPENDENCY_SCHEMAS } from 'main';
import { prepareModel } from '../../../src/framework/pipeline';
import { createElementRegistry } from '../../../src/framework/registry';
import type { ElementDefinition } from '../../../src/framework/registry';
import { createPreferenceStore } from '../../../src/framework/seams/prefs';
import type { ReferenceService } from '../../../src/framework/seams/refs';
import { createValidationService } from '../../../src/framework/validation';
import { DSE_PREF_DESCRIPTORS } from '../../../src/prefs/catalog';

const DOCS_DIR = path.resolve(__dirname, '../../../docs');
/** Pages that are not hand-written user docs: the generated migration map (`docs/superpowers/` is a sub-directory, so it is never listed). */
const SKIPPED_PAGES = new Set(['compendium-migration-map.md']);
const EXPECT_ERROR = '<!-- docs-example: expect-error -->';

interface DocsExample {
	/** 1-based line of the example's opening fence in the page. */
	line: number;
	alias: string;
	body: string;
	expectError: boolean;
}

const OPEN_FENCE = /^( *)(`{3,})\s*(.*)$/;

/** Every `ds-*` fence in `markdown`, including one nested in a longer wrapper fence. Indented fences (tabs, admonitions) are de-indented. */
function extractDsExamples(markdown: string): DocsExample[] {
	const lines = markdown.split('\n');
	const found: DocsExample[] = [];

	function previousNonBlank(index: number): string {
		for (let i = index - 1; i >= 0; i--) if (lines[i].trim() !== '') return lines[i].trim();
		return '';
	}
	/** Index of the line that closes the fence opened at `open`, or lines.length when it never closes. */
	function closeOf(open: number, indent: number, ticks: number): number {
		const closer = new RegExp(`^ {0,${indent + 3}}\`{${ticks},}\\s*$`);
		for (let i = open + 1; i < lines.length; i++) if (closer.test(lines[i])) return i;
		return lines.length;
	}

	let i = 0;
	while (i < lines.length) {
		const open = OPEN_FENCE.exec(lines[i]);
		if (!open) {
			i++;
			continue;
		}
		const indent = open[1].length;
		const ticks = open[2].length;
		const word = open[3].trim().split(/\s+/)[0] ?? '';
		const end = closeOf(i, indent, ticks);
		const marked = previousNonBlank(i) === EXPECT_ERROR;
		const strip = (l: string): string => (l.startsWith(' '.repeat(indent)) ? l.slice(indent) : l.trimStart());
		const inner = lines.slice(i + 1, end).map(strip);
		if (word.startsWith('ds-')) {
			found.push({ line: i + 1, alias: word, body: inner.join('\n'), expectError: marked });
		} else {
			// A wrapper (```` ````markdown ````): look inside it for ds-* fences, one level deep.
			for (const nested of extractDsExamples(inner.join('\n'))) {
				found.push({ ...nested, line: i + 1 + nested.line, expectError: nested.expectError || marked });
			}
		}
		i = end + 1;
	}
	return found;
}

// ---- the real parse path ------------------------------------------------------------------------
const registry = createElementRegistry();
registerFrameworkElementDefinitions(registry);

/** A reference service that "finds" every statblock: the examples point at made-up notes and compendium codes. */
const refs = {
	register: () => () => undefined,
	resolve: async () => ({ data: { name: 'Referenced creature', stamina: 10 } }),
	resolveBarePath: async () => ({ data: { name: 'Referenced creature', stamina: 10 } }),
	resolveDeep: async (data: unknown) => data,
} as unknown as ReferenceService;

function makeDeps() {
	const prefs = createPreferenceStore({ get: async () => undefined, set: async () => {} });
	prefs.describe(DSE_PREF_DESCRIPTORS);
	const validation = createValidationService();
	for (const { id, schema } of FRAMEWORK_V2_DEPENDENCY_SCHEMAS) validation.addDependencySchema(id, schema);
	return { prefs, refs, validation, sourcePath: 'Docs example.md' };
}

/** `undefined` when the block parses; otherwise what went wrong. */
async function parseProblem(example: DocsExample): Promise<string | undefined> {
	const def = registry.get(example.alias) as ElementDefinition<unknown> | undefined;
	if (!def) return `\`${example.alias}\` is not a registered block name`;
	if (def.deferred === true) return `\`${example.alias}\` is a deferred element and must not appear in the docs`;
	try {
		const { model } = await prepareModel(def, example.body, makeDeps());
		// `ds-scc` reports a body that is not a single code as a value, not a throw.
		if ((model as { kind?: string } | null)?.kind === 'invalid') return (model as unknown as { message: string }).message;
		return undefined;
	} catch (error) {
		const errors = (error as { errors?: Array<{ path: string; message: string }> }).errors;
		if (Array.isArray(errors)) return errors.map((e) => `${e.path}: ${e.message}`).join('; ');
		return error instanceof Error ? error.message : String(error);
	}
}

// ---- the docs -------------------------------------------------------------------------------------
// The repo README shows a block too (its quick-start), so it is checked alongside `docs/*.md`.
const README_PATH = path.resolve(__dirname, '../../../README.md');
const pages = [
	...fs
		.readdirSync(DOCS_DIR)
		.filter((name) => name.endsWith('.md') && !SKIPPED_PAGES.has(name))
		.sort()
		.map((name) => ({ name, file: path.join(DOCS_DIR, name) })),
	{ name: 'README.md', file: README_PATH },
].map(({ name, file }) => ({ name, examples: extractDsExamples(fs.readFileSync(file, 'utf8')) }));

describe('docs examples: every complete ds-* block parses', () => {
	test.each(pages.filter((p) => p.examples.length > 0).map((p) => [p.name, p.examples] as const))(
		'%s',
		async (_name, examples) => {
			for (const example of examples) {
				const problem = await parseProblem(example);
				if (example.expectError) {
					expect({ line: example.line, errored: problem !== undefined }).toEqual({ line: example.line, errored: true });
				} else {
					expect({ line: example.line, alias: example.alias, problem }).toEqual({ line: example.line, alias: example.alias, problem: undefined });
				}
			}
		},
	);

	test('the docs have examples to check (a broken extractor must not pass silently)', () => {
		const total = pages.reduce((sum, p) => sum + p.examples.length, 0);
		expect(total).toBeGreaterThan(30);
		// Every element's own page shows at least one complete block.
		for (const name of ['statblock.md', 'Features.md', 'featureblock.md', 'initiative-tracker.md', 'stamina-bar.md', 'counter.md', 'skills-element.md', 'compendium-reference.md']) {
			expect(pages.find((p) => p.name === name)?.examples.length ?? 0).toBeGreaterThan(0);
		}
	});
});

describe('docs examples: the extractor', () => {
	const sample = [
		'Text.',
		'',
		'```ds-counter',
		'name: Plain',
		'```',
		'',
		'````markdown',
		'```ds-stamina-bar',
		'max_stamina: 20',
		'```',
		'````',
		'',
		'```yaml title="Inside the block"',
		'max_stamina: 20',
		'```',
		'',
		'=== "Tab"',
		'',
		'    ```ds-counter',
		'    name: Indented',
		'    ```',
		'',
		EXPECT_ERROR,
		'',
		'````markdown',
		'```ds-stamina-bar',
		'max_stamina:20',
		'```',
		'````',
	].join('\n');

	test('finds plain, nested and indented ds-* fences, and skips other languages', () => {
		const found = extractDsExamples(sample);
		expect(found.map((e) => [e.alias, e.body, e.line])).toEqual([
			['ds-counter', 'name: Plain', 3],
			['ds-stamina-bar', 'max_stamina: 20', 8],
			['ds-counter', 'name: Indented', 19],
			['ds-stamina-bar', 'max_stamina:20', 26],
		]);
	});

	test('an expect-error comment before a wrapper marks the fences inside it, and only those', () => {
		expect(extractDsExamples(sample).map((e) => e.expectError)).toEqual([false, false, false, true]);
	});

	test('a marked example must fail and an unmarked broken one is reported', async () => {
		const [, , , broken] = extractDsExamples(sample);
		expect(await parseProblem(broken)).toBeDefined();
		const [plain, nested] = extractDsExamples(sample);
		expect(await parseProblem(plain)).toBeUndefined();
		expect(await parseProblem(nested)).toBeUndefined();
	});

	test('a block name nobody registered is a problem, not a skip', async () => {
		expect(await parseProblem({ line: 1, alias: 'ds-no-such-element', body: 'x: 1', expectError: false })).toMatch(/not a registered block name/);
	});
});
