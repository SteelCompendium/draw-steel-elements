// D6 Task 10 (spec §4) — CompendiumSearchModal (fuzzy search + type:/source: filters +
// empty-index sync CTA) and the compendiumInsert.ts action functions/commands.
import * as fs from 'fs';
import * as path from 'path';
// Editor/Plugin/App are imported from the mock directly (not the bare 'obsidian'
// specifier): the real obsidian.d.ts declares them abstract/constructor-less, so `new`
// only type-checks against the concrete jest-free mock — established pattern (see
// test/dom/authoring/insert.test.ts).
import { App, Editor, Plugin } from '../../mocks/obsidian';
import { createCompendiumIndex } from '@/services/CompendiumIndex';
import type { CompendiumIndex, CompendiumEntry } from '@/services/CompendiumIndex';
import { SccResolver } from '@/refs/SccResolver';
import { DEFAULT_SETTINGS } from '@model/Settings';
// `loadMdDseFixture` (not test/fakes/fakeObsidian.ts's `loadFixtureIntoVault`): this test
// runs under the `dom` (jsdom) jest project, and that fake's `FakeVault.setText` calls the
// global `TextEncoder`, which isn't polyfilled there (it's only ever been exercised from
// the `unit` project's node environment before now). `_refHarness.ts`'s `FakeVault.setFile`
// is a plain-string store, already proven under test/dom/**.
import {
	loadMdDseFixture,
	extractDsBlockText,
	makeCompendiumDeps,
	makeHost as makeRenderHost,
} from '../elements/_refHarness';
import { parseYaml, stringifyYaml } from 'obsidian';
import { ElementPipeline } from '@/framework/pipeline';
import type { ElementDefinition } from '@/framework/registry';
import { statblockElement } from '@/elements/statblock/definition';
import { featureElement } from '@/elements/feature/definition';
import { featureblockElement } from '@/elements/featureblock/definition';
import { CompendiumSearchModal, isSyncCtaEntry, parseCompendiumQuery } from '@/authoring/CompendiumSearchModal';
import {
	insertReferenceBlock,
	insertInlineLink,
	insertFullBlock,
	copyCode,
	dispatchReferenceChoice,
	dispatchBlockChoice,
	registerCompendiumInsertCommands,
} from '@/authoring/compendiumInsert';
import { adapterForType, referenceAliasForType, snapshotAliasForType } from '@/services/typeAdapters';
import { createPreferenceStore, registerPrefsForApp } from '@/framework/seams/prefs';
import { DSE_PREF_DESCRIPTORS } from '@/prefs/catalog';
import type { CompendiumSyncService } from '@/data/CompendiumSyncService';
import { INSERT_COMPENDIUM_REFERENCE } from '@/authoring/commandNames';
import { SCC_INSERT_HINT } from '@/elements/scc/definition';

const KIT = 'mcdm.heroes.v1/kit/panther';
const COND = 'mcdm.heroes.v1/condition/bleeding';
const GOBLIN = 'mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker';
// SC-232 round 10 fix (r9 review MEDIUM-1): a retainer statblock and a malice
// featureblock — the two shapes whose snapshot silently lost its kind-noun/eyebrow.
const GNOLL_RETAINER = 'mcdm.heroes.v1/monster.retainer.warrior/gnoll-gnasher';
const DEVIL_MALICE = 'mcdm.monsters.v1/monster.devil/devil-malice';

function setup(empty = false): { index: CompendiumIndex; app: App } {
	const app = new App();
	if (!empty) {
		loadMdDseFixture(app.vault, 'kit/panther.md');
		loadMdDseFixture(app.vault, 'condition/bleeding.md');
		loadMdDseFixture(app.vault, 'monster/goblin/statblock/goblin-stinker.md');
	}
	const resolver = new SccResolver(app as any, DEFAULT_SETTINGS);
	return { app, index: createCompendiumIndex(app as any, resolver) };
}

afterEach(() => {
	document.body.innerHTML = '';
});

describe('parseCompendiumQuery', () => {
	test('a bare query has no filters', () => {
		expect(parseCompendiumQuery('panth')).toEqual({ text: 'panth', filters: {} });
	});
	test('type: prefix is extracted, remaining text is empty', () => {
		expect(parseCompendiumQuery('type:condition ')).toEqual({ text: '', filters: { type: 'condition' } });
	});
	test('source: prefix is extracted, remaining text is empty', () => {
		expect(parseCompendiumQuery('source:mcdm.monsters.v1 ')).toEqual({
			text: '',
			filters: { source: 'mcdm.monsters.v1' },
		});
	});
	test('a type: prefix combined with free text keeps both', () => {
		expect(parseCompendiumQuery('type:kit panth')).toEqual({ text: 'panth', filters: { type: 'kit' } });
	});
	test('both type: and source: in the same query parse together', () => {
		expect(parseCompendiumQuery('type:kit source:mcdm.heroes.v1 panth')).toEqual({
			text: 'panth',
			filters: { type: 'kit', source: 'mcdm.heroes.v1' },
		});
	});
	test('a colon adjacent to non-keyword text falls through to plain fuzzy text', () => {
		expect(parseCompendiumQuery('Anti-type:hero')).toEqual({
			text: 'Anti-type:hero',
			filters: {},
		});
		expect(parseCompendiumQuery('Open source: License')).toEqual({
			text: 'Open source: License',
			filters: {},
		});
	});
});

describe('CompendiumSearchModal (spec §4.2)', () => {
	test('getSuggestions("panth") fuzzy-matches item_name and returns the kit entry', () => {
		const { app, index } = setup();
		const modal = new CompendiumSearchModal(app as any, index, jest.fn());
		const results = modal.getSuggestions('panth');
		expect(results.map((r) => r.scc)).toContain(KIT);
	});

	test('getSuggestions("type:condition ") filters to conditions', () => {
		const { app, index } = setup();
		const modal = new CompendiumSearchModal(app as any, index, jest.fn());
		const results = modal.getSuggestions('type:condition ');
		expect(results.map((r) => r.scc)).toEqual([COND]);
	});

	test('getSuggestions("source:mcdm.monsters.v1 ") filters by book', () => {
		const { app, index } = setup();
		const modal = new CompendiumSearchModal(app as any, index, jest.fn());
		const results = modal.getSuggestions('source:mcdm.monsters.v1 ');
		expect(results.map((r) => r.scc)).toEqual([GOBLIN]);
	});

	test('an empty index yields the single synthetic "Sync compendium" affordance', () => {
		const { app, index } = setup(true);
		const modal = new CompendiumSearchModal(app as any, index, jest.fn());
		const results = modal.getSuggestions('');
		expect(results).toHaveLength(1);
		expect(isSyncCtaEntry(results[0])).toBe(true);
	});

	test('choosing the sync CTA calls onSyncRequested, never the ctor onChoose', () => {
		const { app, index } = setup(true);
		const onChoose = jest.fn();
		const onSyncRequested = jest.fn();
		const modal = new CompendiumSearchModal(app as any, index, onChoose, { onSyncRequested });
		const [cta] = modal.getSuggestions('');
		modal.onChooseSuggestion(cta, {} as MouseEvent);
		expect(onSyncRequested).toHaveBeenCalledTimes(1);
		expect(onChoose).not.toHaveBeenCalled();
	});

	test('SC-646: choosing the sync CTA when the sync rejects leaves no unhandled promise rejection (the service already reported it)', async () => {
		const { app, index } = setup(true);
		const onSyncRequested = jest.fn().mockRejectedValue(new Error('GitHub release lookup failed (HTTP 404)'));
		const modal = new CompendiumSearchModal(app as any, index, jest.fn(), { onSyncRequested });
		const [cta] = modal.getSuggestions('');
		// Jest fails a test on an unhandled promise rejection; a few real macrotasks let Node report one.
		modal.onChooseSuggestion(cta, {} as MouseEvent);
		for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
		expect(onSyncRequested).toHaveBeenCalledTimes(1);
	});

	test('choosing a real entry calls onChoose with the entry and event', () => {
		const { app, index } = setup();
		const onChoose = jest.fn();
		const modal = new CompendiumSearchModal(app as any, index, onChoose);
		const [entry] = modal.getSuggestions('panth');
		const evt = {} as MouseEvent;
		modal.onChooseSuggestion(entry, evt);
		expect(onChoose).toHaveBeenCalledWith(entry, evt);
	});

	test('selectSuggestion (real click/Enter path) dispatches through onChooseSuggestion then closes', () => {
		const { app, index } = setup();
		const onChoose = jest.fn();
		const modal = new CompendiumSearchModal(app as any, index, onChoose);
		modal.open();
		const [entry] = modal.getSuggestions('panth');
		modal.selectSuggestion(entry, {} as MouseEvent);
		expect(onChoose).toHaveBeenCalledWith(entry, expect.anything());
		expect(document.body.contains((modal as any).containerEl)).toBe(false);
	});

	// SC-159 — the row must be STRUCTURED, not one text run. The predecessor of this
	// test asserted `el.textContent` contained each field, which is true of a correct row
	// AND of the bug it shipped with: four unstyled inline spans rendering as
	// "Panther" + "kit" + "mcdm.heroes.v1" with nothing between them (the real capture
	// read "Goblin Stinkerstatblockmcdm.monsters.v1"). A textContent assertion cannot
	// tell those apart, so this one goes element by element.
	test('renderSuggestion puts name, type and source in DISTINCT elements, plus the bare code', () => {
		const { app, index } = setup();
		const modal = new CompendiumSearchModal(app as any, index, jest.fn());
		const [entry] = modal.getSuggestions('panth');
		const el = document.createElement('div');
		modal.renderSuggestion(entry, el);

		const name = el.querySelector('.dse-compendium-suggest__name');
		const type = el.querySelector('.dse-compendium-suggest__type');
		const source = el.querySelector('.dse-compendium-suggest__source');
		const code = el.querySelector('code.dse-compendium-suggest__code');

		// Each field owns a node, and that node holds EXACTLY its own field — no
		// neighbour's text bleeding in.
		expect(name?.textContent).toBe('Panther');
		expect(type?.textContent).toBe('kit');
		expect(source?.textContent).toBe('mcdm.heroes.v1');
		expect(code?.textContent).toBe(KIT);

		// Four separate nodes, not one (or two) doing double duty.
		expect(new Set([name, type, source, code]).size).toBe(4);

		// The specific regression: name and type are not siblings in one inline run —
		// the chips live in their own meta container, which is what the stylesheet
		// pushes to the right of the name.
		const meta = el.querySelector('.dse-compendium-suggest__meta');
		expect(meta).not.toBeNull();
		expect(meta!.contains(type!)).toBe(true);
		expect(meta!.contains(source!)).toBe(true);
		expect(meta!.contains(name!)).toBe(false);

		// The code is a LINE, not a trailing inline node: it is a sibling of the head
		// row, not inside it.
		const head = el.querySelector('.dse-compendium-suggest__head');
		expect(head?.contains(name!)).toBe(true);
		expect(head?.contains(code!)).toBe(false);
		expect(code!.parentElement).toBe(el);
	});

	// The row is only readable because a stylesheet backs those class names — that is the
	// entire fix. A rename on either side silently reinstates the run-together bug, so the
	// contract is pinned across both files.
	test('every class the row emits is actually styled in styles-source.css', () => {
		const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
		const { app, index } = setup();
		const modal = new CompendiumSearchModal(app as any, index, jest.fn());
		const [entry] = modal.getSuggestions('panth');
		const el = document.createElement('div');
		modal.renderSuggestion(entry, el);

		const emitted = new Set<string>();
		for (const node of el.querySelectorAll('*')) {
			for (const cls of Array.from(node.classList)) {
				if (cls.startsWith('dse-compendium-suggest')) emitted.add(cls);
			}
		}
		expect(emitted.size).toBeGreaterThan(0);
		// `__head` and `__meta` are pure layout containers and are styled; every emitted
		// class must appear as a selector somewhere in the sheet.
		for (const cls of emitted) {
			expect(sheet).toContain(`.${cls}`);
		}
	});

	// SC-149: the snapshot command passes `filter` so only snapshottable families are
	// offered. Applied AFTER the query filters, so `type:kit` cannot type past it.
	test('opts.filter removes non-matching entries, including from a type: query', () => {
		const { app, index } = setup();
		const modal = new CompendiumSearchModal(app as any, index, jest.fn(), {
			filter: (entry) => snapshotAliasForType(entry.type) !== null,
		});
		expect(modal.getSuggestions('').map((r) => r.scc)).toEqual([GOBLIN]);
		expect(modal.getSuggestions('type:kit ')).toEqual([]);
	});

	test('renderSuggestion of the sync CTA shows the sync prompt, not a code chip', () => {
		const { app, index } = setup(true);
		const modal = new CompendiumSearchModal(app as any, index, jest.fn());
		const [cta] = modal.getSuggestions('');
		const el = document.createElement('div');
		modal.renderSuggestion(cta, el);
		expect(el.textContent).toContain('Sync compendium');
		expect(el.querySelector('code')).toBeNull();
	});
});

// SC-149 retarget of the former `typeToAlias` suite: one lookup became two, because a
// reference and a snapshot no longer answer the same question. Reference = ds-scc for
// everything except the three public typed families; snapshot = those three families only.
// SC-422 — the modal is a SuggestModal: not an element root, not a DseModal, so nothing
// stamped the Small / Control text-size prefs on it and its type/source chips, code line and
// empty-index hint (all `--dse-fs-*` roles) ignored them. onOpen now makes its dialog box a
// chrome root, owned by a Component that onClose unloads.
describe('CompendiumSearchModal text-size prefs (SC-422)', () => {
	function openWithPrefs() {
		const { app, index } = setup();
		const prefs = createPreferenceStore({ get: async () => undefined, set: async () => {} });
		prefs.describe(DSE_PREF_DESCRIPTORS);
		registerPrefsForApp(app as any, prefs);
		const modal = new CompendiumSearchModal(app as any, index, jest.fn());
		modal.open();
		// The dialog box (`.modal.prompt`): the mock SuggestModal builds it like the real host does.
		return { modal, prefs, root: modal.modalEl };
	}
	const scaleOf = (el: HTMLElement, knob: string) => el.style.getPropertyValue(`--dse-fs-${knob}-scale`);

	test('opening makes the dialog box a chrome root that carries all three knobs as they change', async () => {
		const { modal, prefs, root } = openWithPrefs();
		// The stamp lands on the production branch: `.prompt` (modalEl), not the `.modal-container` fallback.
		expect(root.classList.contains('prompt')).toBe(true);
		expect(root.classList.contains('dse-fs-root')).toBe(true);
		expect(modal.containerEl.classList.contains('dse-fs-root')).toBe(false);
		await prefs.set('smallTextScale', 1.2);
		await prefs.set('largeTextScale', 0.8);
		await prefs.set('controlTextScale', 1.2);
		expect([scaleOf(root, 'small'), scaleOf(root, 'large'), scaleOf(root, 'control')]).toEqual(['1.2', '0.8', '1.2']);
	});

	test('the suggestion rows the modal renders sit inside the stamped root', () => {
		const { modal, root } = openWithPrefs();
		const row = modal.resultContainerEl.createDiv({ cls: 'suggestion-item' }); // rows live under modalEl, as in Obsidian
		modal.renderSuggestion(modal.getSuggestions('panth')[0], row);
		expect(row.querySelector('.dse-compendium-suggest__code')?.closest('.dse-fs-root')).toBe(root);
	});

	test('closing releases the subscription: a later pref change no longer writes to the closed modal', async () => {
		const { modal, prefs, root } = openWithPrefs();
		await prefs.set('smallTextScale', 1.2);
		modal.close();
		await prefs.set('smallTextScale', 0.8);
		expect(scaleOf(root, 'small')).toBe('1.2');
	});

	test('with no prefs registered for the app it still opens and closes (a bare App)', () => {
		const { app, index } = setup();
		const modal = new CompendiumSearchModal(app as any, index, jest.fn());
		expect(() => {
			modal.open();
			modal.close();
		}).not.toThrow();
	});
});

describe('referenceAliasForType (spec §4.3, SC-149)', () => {
	// N-2: the fence written into the note is the element's CANONICAL alias (`ds-sb`),
	// not TYPE_ADAPTERS' internal long-form family identifier (`ds-statblock`). Both
	// resolve; the canonical one is what the rest of the plugin writes.
	test('a fully-qualified statblock type keeps its own typed fence, canonically named', () => {
		expect(referenceAliasForType('monster.goblin.statblock')).toBe('ds-sb');
	});
	test('a namespaced feature type keeps its own typed fence', () => {
		expect(referenceAliasForType('feature.fury.level-1')).toBe('ds-feature');
	});
	test('a featureblock type keeps its own typed fence', () => {
		expect(referenceAliasForType('monster.angulotl.featureblock')).toBe('ds-featureblock');
	});
	test('a bare kit type references through ds-scc (ds-kit is no longer public)', () => {
		expect(referenceAliasForType('kit')).toBe('ds-scc');
	});
	test('a bare condition type references through ds-scc', () => {
		expect(referenceAliasForType('condition')).toBe('ds-scc');
	});
	test('the model-less rule family references through ds-scc', () => {
		expect(referenceAliasForType('rule.combat')).toBe('ds-scc');
	});
	test('an unrecognized type references through ds-scc', () => {
		// SC-141's own last assertion was `typeToAlias('nonsense.unknown-type') === 'ds-rule'`
		// — the generic-card fallback. `ds-rule` is no longer a registered element, and
		// `ds-scc` IS the generic destination now (it renders an unknown type through that
		// same generic card, by resolved type). Same intent, current answer.
		expect(referenceAliasForType('nonsense.unknown-type')).toBe('ds-scc');
	});
});

// SC-141's `typeToAlias` assertions, ported (SC-149 C2). SC-149 split that one lookup into
// referenceAliasForType/snapshotAliasForType, so these must be re-stated on BOTH — the
// whole point of SC-141 is that these types are ds-feature/ds-featureblock CONTENT, which
// under SC-149's scheme means they keep the typed public fence for a reference AND stay
// snapshottable (their YAML is the documented ds-feature/ds-fb format). Dropping them at
// the rebase would have silently un-fixed 716 ability/trait files plus 35 dynamic-terrain
// ones for the insert commands.
describe('SC-141 type scopes, on both insert lookups (SC-149 C2 port)', () => {
	// steel-etl writes the LEAF of the SCC type segment into frontmatter, so an ability
	// file says `type: ability` (not `feature.ability.*`) and a trait file says `type:
	// trait`. Both are ds-feature-block files; before SC-141 both fell through to the
	// generic fallback, which is what made 716 corpus files unrenderable.
	test.each(['ability', 'trait', 'ability.tactician', 'feature.fury.level-1'])(
		'%s is ds-feature for a reference AND for a snapshot',
		(type) => {
			expect(referenceAliasForType(type)).toBe('ds-feature');
			expect(snapshotAliasForType(type)).toBe('ds-feature');
		},
	);

	test('featureblock still wins over the widened feature scope', () => {
		expect(referenceAliasForType('featureblock')).toBe('ds-featureblock');
		expect(snapshotAliasForType('featureblock')).toBe('ds-featureblock');
	});

	// SC-141 fix round (M2): the corpus's 35 dynamic-terrain files are ds-fb content whose
	// frontmatter type is the ROOT of their SCC segment (`dynamic-terrain.mechanisms`), not
	// the leaf. Unclaimed before, so Insert-reference wrapped all 35 in the wrong fence.
	test.each(['dynamic-terrain', 'dynamic-terrain.mechanisms'])(
		'%s is ds-featureblock for a reference AND for a snapshot',
		(type) => {
			expect(referenceAliasForType(type)).toBe('ds-featureblock');
			expect(snapshotAliasForType(type)).toBe('ds-featureblock');
		},
	);
});

// SC-149 fix round (C3): both commands route on the EXPORTED family regexes
// TYPE_ADAPTERS itself dispatches on, so a family that widens (SC-141 widens
// FEATURE_TYPE_RE to claim the corpus's `ability`/`trait` types) carries its routing with
// it. This pins the invariant rather than the current type list: for EVERY type, "the
// insert commands treat this as a typed family" must equal "TYPE_ADAPTERS renders it with
// a ds-block adapter". A future leaf added to one branch and not the other fails here.
describe('insert routing agrees with TYPE_ADAPTERS about family membership (SC-149 C3)', () => {
	const DS_BLOCK_ALIASES = new Set(['ds-statblock', 'ds-feature', 'ds-featureblock']);
	test.each([
		'monster.goblin.statblock',
		'statblock',
		'monster.angulotl.featureblock',
		'featureblock',
		'feature',
		'feature.fury.level-1',
		'feature.ability.tactician.level-1',
		// SC-141's real widened scopes, now landed — the leaf types steel-etl actually
		// writes, and the dynamic-terrain root. These are the cases the invariant exists
		// for: they moved family without either branch being edited.
		'ability',
		'trait',
		'dynamic-terrain',
		'dynamic-terrain.mechanisms',
		'kit',
		'condition',
		'rule.combat',
		'nonsense.unknown-type',
		'',
	])('%s: typed-family routing matches the adapter family', (type) => {
		const isTypedByAdapter = DS_BLOCK_ALIASES.has(adapterForType(type)?.alias ?? '');
		expect(snapshotAliasForType(type) !== null).toBe(isTypedByAdapter);
		expect(referenceAliasForType(type) !== 'ds-scc').toBe(isTypedByAdapter);
	});

	test('the whole feature family rides the typed ds-feature path, both commands', () => {
		for (const type of ['feature', 'feature.fury.level-1', 'ability', 'trait']) {
			expect(referenceAliasForType(type)).toBe('ds-feature');
			expect(snapshotAliasForType(type)).toBe('ds-feature');
		}
	});
});

describe('snapshotAliasForType (SC-149)', () => {
	test.each([
		['monster.goblin.statblock', 'ds-sb'],
		['feature.fury.level-1', 'ds-feature'],
		['monster.angulotl.featureblock', 'ds-featureblock'],
	])('%s is snapshottable as %s', (type, alias) => {
		expect(snapshotAliasForType(type)).toBe(alias);
	});
	test.each(['kit', 'condition', 'treasure', 'ancestry', 'culture', 'career', 'class', 'title', 'perk', 'complication', 'rule.combat', 'nonsense.unknown-type'])(
		'%s has no snapshot form',
		(type) => {
			expect(snapshotAliasForType(type)).toBeNull();
		},
	);
});

describe('compendiumInsert action functions (spec §4.3)', () => {
	const kitEntry: CompendiumEntry = {
		scc: KIT,
		type: 'kit',
		name: 'Panther',
		source: 'mcdm.heroes.v1',
		file: {} as any,
	};

	test('insertReferenceBlock writes a fenced ds-scc block whose body is the bare code', () => {
		const editor = new Editor('');
		insertReferenceBlock(editor as any, kitEntry);
		expect(editor.writes).toHaveLength(1);
		expect(editor.writes[0].text).toBe(`\`\`\`ds-scc\n${KIT}\n\`\`\`\n`);
		expect(editor.writes[0].from).toEqual(editor.writes[0].to); // pure insert
	});

	// SC-149: the three public typed families keep their own reference fence — only the
	// display families were folded into ds-scc.
	test('insertReferenceBlock keeps the typed fence for a statblock entry', () => {
		const editor = new Editor('');
		insertReferenceBlock(editor as any, {
			scc: GOBLIN,
			type: 'monster.goblin.statblock',
			name: 'Goblin Stinker',
			source: 'mcdm.monsters.v1',
			file: {} as any,
		});
		expect(editor.writes[0].text).toBe(`\`\`\`ds-sb\n${GOBLIN}\n\`\`\`\n`);
	});

	test('insertInlineLink writes a scc.v1 markdown link', () => {
		const editor = new Editor('');
		insertInlineLink(editor as any, kitEntry);
		expect(editor.writes).toHaveLength(1);
		expect(editor.writes[0].text).toBe(`[Panther](scc.v1:${KIT})`);
	});

	test('insertFullBlock serializes the resolved entity model DTO as YAML inside a ds-<alias> block', async () => {
		const { index } = setup();
		const entity = await index.getEntity(GOBLIN);
		const editor = new Editor('');
		expect(await insertFullBlock(editor as any, entity!)).toBe(true);
		expect(editor.writes).toHaveLength(1);
		const text = editor.writes[0].text;
		expect(text.startsWith('```ds-sb\n')).toBe(true);
		expect(text.trim().endsWith('```')).toBe(true);
		expect(text).toContain('name: Goblin Stinker');
	});

	// SC-149 (Scott, firm): a snapshot of a display-family entry dumps an internal,
	// unstable YAML shape into the user's note, where it then silently goes stale. The
	// snapshot command no longer offers those entries at all (see the modal filter below);
	// this pins the function-level refusal for every other caller.
	test('insertFullBlock refuses a display-family entry and writes nothing', async () => {
		const { Notice: NoticeMock } = await import('../../mocks/obsidian');
		NoticeMock.notices.length = 0;
		const { index } = setup();
		const entity = await index.getEntity(KIT);
		const editor = new Editor('');
		expect(await insertFullBlock(editor as any, entity!)).toBe(false);
		expect(editor.writes).toHaveLength(0);
		expect(NoticeMock.notices.join('\n')).toContain('Panther');
	});

	test('insertFullBlock refuses the model-less rule family too', async () => {
		const app = new App();
		loadMdDseFixture(app.vault, 'rule/combat/turn.md');
		const resolver = new SccResolver(app as any, DEFAULT_SETTINGS);
		const index = createCompendiumIndex(app as any, resolver);
		const entity = await index.getEntity('mcdm.heroes.v1/rule.combat/turn');
		const editor = new Editor('');
		expect(await insertFullBlock(editor as any, entity!)).toBe(false);
		expect(editor.writes).toHaveLength(0);
	});

	test('copyCode writes scc:<code> to the clipboard when available', async () => {
		const writeText = jest.fn().mockResolvedValue(undefined);
		(navigator as any).clipboard = { writeText };
		await copyCode(kitEntry);
		expect(writeText).toHaveBeenCalledWith(`scc:${KIT}`);
		delete (navigator as any).clipboard;
	});

	test('copyCode always shows a Notice with the copied text on success', async () => {
		const { Notice: NoticeMock } = await import('../../mocks/obsidian');
		NoticeMock.notices.length = 0;
		const writeText = jest.fn().mockResolvedValue(undefined);
		(navigator as any).clipboard = { writeText };
		await copyCode(kitEntry);
		expect(NoticeMock.notices).toContain(`Copied scc:${KIT}`);
		delete (navigator as any).clipboard;
	});

	test('copyCode shows a Notice even when clipboard is unavailable (older mobile webviews)', async () => {
		const { Notice: NoticeMock } = await import('../../mocks/obsidian');
		NoticeMock.notices.length = 0;
		delete (navigator as any).clipboard;
		await copyCode(kitEntry);
		expect(NoticeMock.notices).toContain(`Copied scc:${KIT}`);
	});

	test('#260: copyCode with a clipboard that refuses resolves, and its only Notice says the code was not copied', async () => {
		const { Notice: NoticeMock } = await import('../../mocks/obsidian');
		NoticeMock.notices.length = 0;
		(navigator as any).clipboard = { writeText: jest.fn().mockRejectedValue(new Error('NotAllowedError: Document is not focused')) };
		try {
			await expect(copyCode(kitEntry)).resolves.toBeUndefined();
			expect(NoticeMock.notices).toEqual([`Could not copy scc:${KIT} to the clipboard.`]);
		} finally {
			delete (navigator as any).clipboard;
		}
	});
});

// SC-165 — the snapshot BODY's editability contract, one level below SC-147/SC-148's
// fence-and-shape regressions (`compendiumInsertScenarios.test.ts`, which pins that the
// snapshot is one fence of parseable single-level YAML and not the raw file). This suite
// asks the next question: is every line in that YAML a line the user can actually edit?
//
// It was not. The SDK DTOs carry a `metadata` slot that steel-etl fills with provenance
// (`scc`/`source`) and, for a feature, a MIRROR of the whole entry — name, effects, flavor,
// target, action type. Nothing on the render path read it, so a user who edited a value
// under `metadata:` saw the card not change: a silent-edit trap in the one feature whose
// purpose is "take it and edit it".
//
// SC-232 W1/W8 (round 8a) narrowed that claim, and W2/W3 (round 8b) narrowed it further:
// `renderFeature.ts`'s `leftDeckOf`/`kindNounOf`/`levelOf`/`rightPrimaryOf` now read nine
// `metadata` subkeys (`ancestry`/`class`/`kit`/`subclass`/`feature_source`/`type`/`level`/
// `scc`/`subtype`) for the cardHead left-deck provenance line, the "Feature" kind-noun,
// the "Level N" chip and the "Signature" fallback — so for the FEATURE family only,
// `compendiumInsert.ts`'s `trimSnapshotDTO` now keeps a metadata sub-object holding
// exactly those nine keys, dropping the rest (the bulk name/effects/flavor/… mirror is
// still dead weight and still dropped). Statblock and featureblock are unaffected —
// neither element ever reads `.metadata` — and still carry no `metadata:` block at all.
//
// Driven over the real corpus bytes for all three snapshottable families, and deliberately
// asserting the contract in both directions:
//   1. `metadata` is gone for statblock/featureblock, and NARROWED (not gone) for feature
//      (and the fixture really had a full one, so the assertion can't go vacuous when a
//      fixture is refreshed);
//   2. putting the FULL metadata back renders byte-identical DOM — the proof that what
//      was trimmed away (beyond the six kept keys) is render-inert rather than merely
//      unwanted;
//   3. removing any OTHER surviving top-level key DOES change the DOM — the proof that
//      nothing render-live was removed, and that no new inert field can slip in later.
describe('SC-165 — the snapshot body is trimmed to the fields the renderer reads', () => {
	/** [family, element definition, SCC code, fixture path, delete-is-a-no-op keys]. */
	const SNAPSHOT_CASES: [string, ElementDefinition<any>, string, string, string[]][] = [
		[
			'statblock',
			statblockElement,
			GOBLIN,
			'monster/goblin/statblock/goblin-stinker.md',
			// `type` is the one surviving DOCUMENTED constant: every DTO stamps it from the
			// model's own `modelType()` and the DTO constructor overwrites whatever a user
			// types, so it cannot change a render. It stays because it is part of the
			// documented block format — every element's `example.yaml` opens with it and the
			// docs describe it. `metadata` is ALSO inert for this ONE fixture, but only by
			// coincidence: goblin-stinker's own `metadata.scc`
			// (`monster.goblin.statblock`) buckets to `statblockKindNoun`'s "Monster"
			// DEFAULT — the exact same value the no-metadata fallback produces — so removing
			// it changes nothing HERE. The gnoll-retainer and devil-malice cases below prove
			// `metadata`/`kind` are genuinely live in general (their kind-noun/eyebrow
			// changes when the field is removed).
			['type', 'metadata'],
		],
		[
			'feature',
			featureElement,
			'mcdm.heroes.v1/feature.ability.shadow.level-1/coat-the-blade',
			'feature/ability/shadow/level-1/coat-the-blade.md',
			// `feature_type` is the feature family's second documented constant. The card's
			// ability-vs-trait branch does NOT read it — `renderFeature.actionTypeOf` asks
			// `config.feature.isTrait()`, which the SDK recomputes from shape (no keywords,
			// usage, distance or target) — so editing or deleting it changes nothing here.
			// It stays anyway: it opens the documented `ds-feature` format, `FeatureblockConfig`
			// normalizes nested entries on it, and it is the SDK's declared ability/trait/
			// subtrait discriminator. Keeping a documented key the current renderer happens to
			// ignore is the safe direction; dropping it would silently narrow the format.
			['type', 'feature_type'],
		],
		[
			'featureblock',
			featureblockElement,
			'mcdm.monsters.v1/dynamic-terrain.mechanisms/pillar',
			'dynamic-terrain/mechanisms/pillar.md',
			['type'],
		],
		// SC-232 round 10 fix (r9 review MEDIUM-1): a retainer statblock and a malice
		// featureblock — `kind`/`metadata.scc` are now LIVE keys for these two (they
		// weren't in the pillar/goblin cases above, which carry neither `kind` nor a
		// non-"Monster" `metadata.scc`), so neither appears in the inert-keys list.
		[
			'statblock',
			statblockElement,
			GNOLL_RETAINER,
			'monster/retainer/gnoll-gnasher.md',
			['type'],
		],
		[
			'featureblock',
			featureblockElement,
			DEVIL_MALICE,
			'monster/devil/devil-malice.md',
			['type'],
		],
	];

	/** Runs the real insert command over a real fixture and hands back both the pipeline
	 *  deps (to render with) and the snapshot's fence + body. */
	async function snapshot(code: string, rel: string) {
		const { vault, index, deps } = makeCompendiumDeps();
		const content = loadMdDseFixture(vault, rel);
		const entity = await index.getEntity(code);
		expect(entity).not.toBeNull();
		const editor = new Editor('');
		expect(await insertFullBlock(editor as any, entity!)).toBe(true);
		const written = editor.writes[0].text;
		const body = written.replace(/^```[\w-]+\n/, '').replace(/\n```\s*$/, '');
		return { deps, written, body, parsed: parseYaml(body) as Record<string, unknown>, content };
	}

	/** Renders a block body through the real pipeline and returns the card's innerHTML.
	 *  `dse-pr-<N>-head` ids come off a module-level counter that advances per render, so
	 *  they're normalized away exactly as statblockRef.test.ts does. */
	async function renderBody(deps: any, element: ElementDefinition<any>, body: string): Promise<string> {
		const host = makeRenderHost();
		await new ElementPipeline(deps).run(element, body, host);
		const root = host.containerEl.firstElementChild as HTMLElement;
		return root.innerHTML.replace(/dse-pr-\d+-head/g, 'dse-pr-N-head');
	}

	// SC-232 W1/W8 (round 8a) + W2/W3 (round 8b): `metadata` is no longer a clean drop
	// for the FEATURE family — see the describe-block comment above.
	// `FEATURE_METADATA_RENDER_KEYS` below is a literal copy of `compendiumInsert.ts`'s
	// own list, same convention as `SNAPSHOT_CASES`' `['type', 'feature_type']`
	// constants above (this suite pins the CONTRACT, not an import of the
	// implementation's private const).
	const FEATURE_METADATA_RENDER_KEYS = [
		'ancestry',
		'class',
		'kit',
		'subclass',
		'feature_source',
		'type',
		'level',
		'scc',
		'subtype',
	];

	test.each(SNAPSHOT_CASES)(
		'%s: the snapshot carries no metadata: block (feature: a NARROWED one, six render-relevant keys only), though the synced entry\'s is the full mirror',
		async (family, _element, code, rel) => {
			const { body, parsed, content } = await snapshot(code, rel);
			const source = parseYaml(extractDsBlockText(content)) as Record<string, unknown>;
			// Can't-go-vacuous guard: the SOURCE really does ship a (full) metadata block,
			// for every family — this suite asserts a trim, not the absence of a field that
			// was never there.
			expect(source.metadata).toBeDefined();

			if (family === 'feature') {
				const metadata = parsed.metadata as Record<string, unknown> | undefined;
				expect(metadata).toBeDefined();
				expect(body).toMatch(/^metadata:/m);
				// Narrowed, not the full mirror: every surviving key is one of the nine, and
				// none of the bulk dead-copy fields (name/effects/flavor/…) survived.
				for (const key of Object.keys(metadata!)) {
					expect(FEATURE_METADATA_RENDER_KEYS).toContain(key);
				}
				expect(Object.keys(metadata!).length).toBeLessThan(Object.keys(source.metadata as object).length);
			} else if (family === 'statblock') {
				// SC-232 round 10 fix (r9 review MEDIUM-1): narrowed to `{scc}` only — not
				// gone (the pre-fix behavior that silently pasted every retainer/summon as
				// "Monster") and not the full mirror either.
				const metadata = parsed.metadata as Record<string, unknown> | undefined;
				expect(metadata).toBeDefined();
				expect(body).toMatch(/^metadata:/m);
				expect(Object.keys(metadata!)).toEqual(['scc']);
				expect(Object.keys(metadata!).length).toBeLessThan(Object.keys(source.metadata as object).length);
			} else {
				// featureblock: `metadata` itself carries nothing render-relevant (round 10
				// fix MEDIUM-1 restores `kind` as a separate top-level field instead — see
				// the dedicated featureblock `kind` test below).
				expect(parsed.metadata).toBeUndefined();
				expect(body).not.toMatch(/^metadata:/m);
			}
		},
	);

	// SC-232 round 10 fix (r9 review MEDIUM-1): `kind` is undeclared on the SDK's
	// `Featureblock` model, so it never survives `toDTO()` at all — there is no DTO key
	// for `trimSnapshotDTO` to "keep"; it has to be read off the ORIGINAL model and added
	// back. This is a featureblock-only assertion, not a `SNAPSHOT_CASES` generic one,
	// because no OTHER family has an undeclared-field-added-back shape.
	test('featureblock: `kind` survives the snapshot as a bare top-level field (read off the model, not the DTO — it never reaches toDTO() at all)', async () => {
		const { body, parsed } = await snapshot(DEVIL_MALICE, 'monster/devil/devil-malice.md');
		expect(parsed.kind).toBe('malice');
		expect(body).toMatch(/^kind: malice$/m);
	});

	test.each(SNAPSHOT_CASES)(
		'%s: putting metadata back renders identical DOM — what was trimmed is render-inert',
		async (_family, element, code, rel) => {
			const { deps, body, parsed, content } = await snapshot(code, rel);
			const source = parseYaml(extractDsBlockText(content)) as Record<string, unknown>;
			const withMetadata = stringifyYaml({ ...parsed, metadata: source.metadata }).trimEnd();
			expect(withMetadata).toMatch(/^metadata:/m);
			expect(await renderBody(deps, element, body)).toBe(
				await renderBody(deps, element, withMetadata),
			);
		},
	);

	// The FIDELITY axis, which the two sweeps around it leave open (SC-165 review, L3): both
	// compare the snapshot only against MUTATIONS OF ITSELF, so a future SDK/DTO change that
	// stopped emitting a live field altogether would sail past them — the key would simply
	// never appear for the delete sweep to try, and the round trip would still match. This
	// pins what a user actually cares about: the block you paste renders the SAME card as the
	// entry you copied it from. Byte-identical for all three families today, so it costs
	// nothing to hold.
	test.each(SNAPSHOT_CASES)(
		'%s: the snapshot renders the same card as the synced block it was taken from',
		async (_family, element, code, rel) => {
			const { deps, body, content } = await snapshot(code, rel);
			expect(await renderBody(deps, element, body)).toBe(
				await renderBody(deps, element, extractDsBlockText(content)),
			);
		},
	);

	test.each(SNAPSHOT_CASES)(
		'%s: every other surviving top-level key changes the render when removed',
		async (_family, element, code, rel, constants) => {
			const { deps, body, parsed } = await snapshot(code, rel);
			const base = await renderBody(deps, element, body);
			const inert: string[] = [];
			for (const key of Object.keys(parsed)) {
				const without = { ...parsed };
				delete without[key];
				const rendered = await renderBody(deps, element, stringifyYaml(without).trimEnd());
				if (rendered === base) inert.push(key);
			}
			// Anything new showing up here is a field the snapshot pastes that the user
			// cannot edit — i.e. the SC-165 bug returning under a different key name.
			expect(inert).toEqual(constants);
		},
	);

	// The two survivors the liveness sweep excuses are DOCUMENTED format keys, not leftovers:
	// both appear in the elements' own authoring examples, which is the line between "a key
	// the user may edit even if today's renderer ignores it" and "transport the user must
	// never be handed".
	test.each([
		['statblock', statblockElement, ['type']],
		['feature', featureElement, ['type', 'feature_type']],
		['featureblock', featureblockElement, ['type']],
	] as [string, ElementDefinition<any>, string[]][])(
		'%s: each excused key is part of the documented block format (its example.yaml)',
		(family, element, constants) => {
			const example = fs.readFileSync(
				path.join(__dirname, `../../../src/elements/${family}/example.yaml`),
				'utf8',
			);
			for (const key of constants) expect(example).toMatch(new RegExp(`^${key}:`, 'm'));
			// …and the element really is the one this family snapshots into.
			expect(element.id).toBe(family);
		},
	);
});

describe('dispatchReferenceChoice modifier-key dispatch (spec §4.3)', () => {
	const kitEntry: CompendiumEntry = {
		scc: KIT,
		type: 'kit',
		name: 'Panther',
		source: 'mcdm.heroes.v1',
		file: {} as any,
	};

	test('no modifiers -> reference block (the default, OD-D6-6)', () => {
		const editor = new Editor('');
		dispatchReferenceChoice(editor as any, kitEntry, {});
		expect(editor.writes[0].text).toBe(`\`\`\`ds-scc\n${KIT}\n\`\`\`\n`);
	});

	test('shift -> inline link', () => {
		const editor = new Editor('');
		dispatchReferenceChoice(editor as any, kitEntry, { shiftKey: true });
		expect(editor.writes[0].text).toBe(`[Panther](scc.v1:${KIT})`);
	});

	test('ctrl/cmd -> copy code, editor untouched', () => {
		const writeText = jest.fn().mockResolvedValue(undefined);
		(navigator as any).clipboard = { writeText };
		const editor = new Editor('');
		dispatchReferenceChoice(editor as any, kitEntry, { ctrlKey: true });
		expect(editor.writes).toHaveLength(0);
		expect(writeText).toHaveBeenCalledWith(`scc:${KIT}`);
		delete (navigator as any).clipboard;
	});
});

describe('dispatchBlockChoice (spec §4.3, full-block command)', () => {
	test('resolves the entry to a CompendiumEntity and inserts the full-block snapshot', async () => {
		const { index } = setup();
		const editor = new Editor('');
		const [entry] = index.query('stinker');
		await dispatchBlockChoice(editor as any, index, entry);
		expect(editor.writes).toHaveLength(1);
		expect(editor.writes[0].text.startsWith('```ds-sb\n')).toBe(true);
	});

	test('a code that no longer resolves is a silent no-op', async () => {
		const { index } = setup();
		const editor = new Editor('');
		const ghost: CompendiumEntry = {
			scc: 'mcdm.heroes.v1/kit/does-not-exist',
			type: 'kit',
			name: 'Ghost',
			source: 'mcdm.heroes.v1',
			file: {} as any,
		};
		await dispatchBlockChoice(editor as any, index, ghost);
		expect(editor.writes).toHaveLength(0);
	});
});

describe('registerCompendiumInsertCommands (spec §4.1)', () => {
	function makeHost() {
		const { app, index } = setup();
		const plugin = new Plugin(app as any) as any;
		plugin.syncCompendium = jest.fn().mockResolvedValue(undefined);
		return { plugin, index };
	}

	test('registers exactly insert-compendium-reference and insert-compendium-block', () => {
		const { plugin, index } = makeHost();
		registerCompendiumInsertCommands(plugin, index, {} as CompendiumSyncService);
		const ids = plugin.commands.map((c: any) => c.id);
		expect(ids).toEqual(['insert-compendium-reference', 'insert-compendium-block']);
		expect(plugin.commands.every((c: any) => typeof c.editorCallback === 'function')).toBe(true);
	});

	test('#290: the reference command is registered under the name the "Unknown SCC code" card and ds-scc hints tell the user to run', () => {
		const { plugin, index } = makeHost();
		registerCompendiumInsertCommands(plugin, index, {} as CompendiumSyncService);
		const cmd = plugin.commands.find((c: any) => c.id === 'insert-compendium-reference');
		expect(cmd.name).toBe(INSERT_COMPENDIUM_REFERENCE);
		expect(INSERT_COMPENDIUM_REFERENCE).toBe('Insert Draw Steel: compendium reference');
		expect(SCC_INSERT_HINT).toContain(`"${INSERT_COMPENDIUM_REFERENCE}"`);
	});

	test('each command opens the search modal on invocation (real containerEl in the DOM)', () => {
		const { plugin, index } = makeHost();
		registerCompendiumInsertCommands(plugin, index, {} as CompendiumSyncService);
		const editor = new Editor('');
		for (const id of ['insert-compendium-reference', 'insert-compendium-block']) {
			document.body.innerHTML = '';
			const cmd = plugin.commands.find((c: any) => c.id === id);
			cmd.editorCallback(editor);
			expect(document.querySelector('.modal-container')).not.toBeNull();
		}
	});

	test('source hygiene: both commands wire opts.onSyncRequested to plugin.syncCompendium()', () => {
		// CompendiumSearchModal's own suite proves "choosing the sync CTA invokes
		// opts.onSyncRequested"; this proves the OTHER half of that wiring —
		// registerCompendiumInsertCommands actually threads plugin.syncCompendium() in as
		// that callback for both commands — without the fragility of spying on an ES class
		// constructor (jest can't reliably intercept `new` on a real class mid-suite
		// without module-mocking the whole file, which would break the modal's own
		// behavioral tests above).
		const src = fs.readFileSync(
			path.join(__dirname, '../../../src/authoring/compendiumInsert.ts'),
			'utf8',
		);
		expect(src).toMatch(/const onSyncRequested = \(\) => plugin\.syncCompendium\(\);/);
		expect(src.match(/\bonSyncRequested\b/g)?.length).toBeGreaterThanOrEqual(3);
	});
});
