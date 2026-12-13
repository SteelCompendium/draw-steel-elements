// D6 Task 3 (spec §1.5) — RefUnwrapView degrade ladder, driven through the REAL
// ElementPipeline (same harness convention as horizontal-rule.test.ts / scc-anchor-render
// .test.ts). The base def here is a trivial stub — full model resolution against real
// fixtures is exercised in Task 4/6; this file's whole focus is the ladder itself:
//   inline                                -> base view renders directly, no ref resolution
//   ref, no cx.compendium                 -> "compendium not installed" card
//   ref, cx.compendium.available === false -> same
//   ref, bare slug with 0/2+ candidates   -> "no match" / "ambiguous" card
//   ref, resolved code -> web             -> .dse-ref-web-card w/ steelcompendium.io link
//   ref, resolved code -> unresolved      -> "unknown SCC code" card naming the code
//   ref, resolved code -> vault, no model -> "found but not renderable" card
//   ref, resolved code -> vault, model    -> base view renders WITH the resolved model +
//                                             threads RefSource into a SourceAware base view
import { ElementPipeline } from '@/framework/pipeline';
import type { ElementPipelineDeps } from '@/framework/pipeline';
import type { ElementDefinition } from '@/framework/registry';
import { ElementView } from '@/framework/view';
import type { BlockHost, RenderMode } from '@/framework/host/BlockHost';
import { createThemeService } from '@/framework/seams/theme';
import { createPreferenceStore } from '@/framework/seams/prefs';
import { createRollService } from '@/framework/roll/service';
import type { PrefsStorage } from '@/framework/seams/prefs';
import { createReferenceService } from '@/framework/seams/refs';
import { createValidationService } from '@/framework/validation';
import { createSessionStore } from '@/framework/session';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { App, Plugin, parseYaml } from '../../mocks/obsidian';
import type { SccAnchorResolver } from '@/refs/rewriteSccAnchors';
import type { CompendiumIndex, CompendiumEntity } from '@/services/CompendiumIndex';
import type { RefProvider } from '@/framework/seams/refs';
import { fakeTFile } from '../../fakes/fakeObsidian';
import { withReference, type RefSource, type SourceAware } from '@/elements/shared/withReference';

const CODE = 'mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker';

interface BaseModel {
	text: string;
}

/** Plain base view — renders the model as a data attribute, no source-awareness. */
class BaseView extends ElementView<BaseModel> {
	protected onMount(root: HTMLElement, model: BaseModel): void {
		root.createDiv({ cls: 'test-base-view', attr: { 'data-test-model': model.text } });
	}
}

/** Source-aware base view (mirrors DisplayCardView's opt-in, §2.3) — records the RefSource
 *  threaded in by RefUnwrapView so the vault-success case can assert it was passed. */
class SourceAwareBaseView extends ElementView<BaseModel> implements SourceAware {
	lastSource?: RefSource;
	setSource(source: RefSource): void {
		this.lastSource = source;
	}
	protected onMount(root: HTMLElement, model: BaseModel): void {
		root.createDiv({
			cls: 'test-base-view',
			attr: { 'data-test-model': model.text, 'data-source-file': this.lastSource?.file.path ?? '' },
		});
	}
}

function baseDef(viewFactory: (cx: any) => ElementView<BaseModel> = (cx) => new BaseView(cx)): ElementDefinition<BaseModel> {
	return {
		id: 'test-base',
		name: 'Test Base',
		aliases: ['ds-test-base'],
		shape: 'static',
		parse: (data): BaseModel => ({
			text: data && typeof data === 'object' && 'text' in (data as any) ? String((data as any).text) : String(data),
		}),
		createView: viewFactory,
	};
}

/** A `raw`-driven base def (mirrors the REAL ds-block family shape --
 *  `(_data, raw) => X.readYaml(raw)`, statblock/feature/featureblock -- unlike `baseDef`
 *  above, which is `data`-driven and so can't distinguish RefUnwrapView.legacyRefRawText's
 *  two branches). Used by the fallback-branch test below (fix round 1, finding 3). */
function rawBaseDef(): ElementDefinition<BaseModel> {
	return {
		id: 'test-raw-base',
		name: 'Test Raw Base',
		aliases: ['ds-test-raw-base'],
		shape: 'static',
		parse: (_data, raw): BaseModel => {
			const parsed = parseYaml(raw);
			return {
				text: parsed && typeof parsed === 'object' && 'text' in parsed ? String((parsed as any).text) : String(parsed),
			};
		},
		createView: (cx) => new BaseView(cx),
	};
}

function makeHost(): BlockHost & { containerEl: HTMLElement } {
	const containerEl = document.createElement('div');
	return {
		mode: 'reading' as RenderMode,
		sourcePath: 'Note.md',
		containerEl,
		canPersist: true,
		addChild: (child) => child,
		getBlockInfo: () => ({ language: 'ds-test-base', lineStart: 0, lineEnd: 1 }),
		replaceSource: async () => true,
		blockKey: () => 'Note.md::ds-test-base::0',
	};
}

function makeDeps(opts?: { sccAnchors?: SccAnchorResolver; compendium?: CompendiumIndex }): ElementPipelineDeps {
	const app = new App();
	const plugin = new Plugin(app);
	const storage: PrefsStorage = { get: async () => undefined, set: async () => {} };
	const prefs = createPreferenceStore(storage);
	const theme = createThemeService(prefs, plugin as any);
	const refs = createReferenceService(app as any, DEFAULT_SETTINGS);
	const validation = createValidationService();
	const session = createSessionStore();
	return {
		app: app as any,
		plugin: plugin as any,
		settings: DEFAULT_SETTINGS,
		theme,
		prefs,
		refs,
		validation,
		session,
		roll: createRollService(prefs),
		sccAnchors: opts?.sccAnchors,
		compendium: opts?.compendium,
	};
}

/** Minimal fake CompendiumIndex — only the members RefUnwrapView actually calls
 *  (available/resolveSlug/getEntity) do real work; the rest throw if reached. */
function fakeCompendium(over: {
	available?: boolean;
	resolveSlug?: (slug: string, scope: string | RegExp) => string[];
	getEntity?: (code: string) => Promise<CompendiumEntity | null>;
}): CompendiumIndex {
	return {
		available: over.available ?? true,
		getEntry: () => {
			throw new Error('not stubbed');
		},
		getEntity: over.getEntity ?? (async () => null),
		getStatblock: async () => {
			throw new Error('not stubbed');
		},
		query: () => {
			throw new Error('not stubbed');
		},
		resolveSlug: over.resolveSlug ?? (() => []),
		registerWatchers: () => {},
	};
}

function fakeSccAnchors(resolve: SccAnchorResolver['resolve']): SccAnchorResolver {
	return { resolve: jest.fn(resolve) };
}

describe('RefUnwrapView (spec §1.5 degrade ladder)', () => {
	test('inline body: base view renders directly, no ref resolution attempted', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const pipeline = new ElementPipeline(makeDeps());
		const host = makeHost();

		await pipeline.run(def, 'text: hello inline', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		expect(root.querySelectorAll('.dse-error-card')).toHaveLength(0);
		const rendered = root.querySelector('.test-base-view')!;
		expect(rendered.getAttribute('data-test-model')).toBe('hello inline');
	});

	test('ref body, no cx.compendium at all: "compendium not installed" card', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const pipeline = new ElementPipeline(makeDeps());
		const host = makeHost();

		await pipeline.run(def, 'goblin-stinker', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		const card = root.querySelector('.dse-error-card-message');
		expect(card?.textContent).toContain('Compendium not installed');
	});

	test('ref body, cx.compendium.available === false: same "not installed" card', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const pipeline = new ElementPipeline(makeDeps({ compendium: fakeCompendium({ available: false }) }));
		const host = makeHost();

		await pipeline.run(def, 'goblin-stinker', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		const card = root.querySelector('.dse-error-card-message');
		expect(card?.textContent).toContain('Compendium not installed');
	});

	test('bare slug with no matching candidates: "no match" card', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const pipeline = new ElementPipeline(
			makeDeps({ compendium: fakeCompendium({ resolveSlug: () => [] }) }),
		);
		const host = makeHost();

		await pipeline.run(def, 'nonexistent-slug', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		const card = root.querySelector('.dse-error-card-message');
		expect(card?.textContent).toContain('No compendium entry matches');
		expect(card?.textContent).toContain('nonexistent-slug');
	});

	test('bare slug with 2+ matching candidates: "ambiguous" card listing them', async () => {
		const other = 'mcdm.monsters.v1/monster.goblin.statblock/goblin-boss';
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const pipeline = new ElementPipeline(
			makeDeps({ compendium: fakeCompendium({ resolveSlug: () => [CODE, other] }) }),
		);
		const host = makeHost();

		await pipeline.run(def, 'goblin', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		const card = root.querySelector('.dse-error-card-message');
		expect(card?.textContent).toContain('ambiguous');
		expect(card?.textContent).toContain(CODE);
		expect(card?.textContent).toContain(other);
	});

	test('resolved code classifies as web: renders .dse-ref-web-card with the steelcompendium.io link', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const sccAnchors = fakeSccAnchors(() => ({ kind: 'web', url: `https://steelcompendium.io/scc/${CODE}/` }));
		const compendium = fakeCompendium({ resolveSlug: () => [CODE] });
		const pipeline = new ElementPipeline(makeDeps({ sccAnchors, compendium }));
		const host = makeHost();

		await pipeline.run(def, 'goblin-stinker', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		expect(root.querySelectorAll('.dse-error-card')).toHaveLength(0);
		const card = root.querySelector('.dse-ref-web-card')!;
		expect(card).not.toBeNull();
		expect(card.getAttribute('data-scc')).toBe(CODE);
		const link = card.querySelector('.dse-ref-web-card__link') as HTMLAnchorElement;
		expect(link.getAttribute('href')).toBe(`https://steelcompendium.io/scc/${CODE}/`);
		expect(link.textContent).toBe('View on steelcompendium.io');
		expect(link.getAttribute('target')).toBe('_blank');
		// SC-317 — leaves the vault, so it carries `external-link` (the plugin-drawn icon's
		// hook), the same class Obsidian's own MarkdownRenderer stamps on a markdown-authored
		// external link.
		expect(link.classList.contains('external-link')).toBe(true);
	});

	test('resolved code classifies as unresolved: "unknown SCC code" card naming the code', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const sccAnchors = fakeSccAnchors(() => ({ kind: 'unresolved', code: CODE }));
		const compendium = fakeCompendium({ resolveSlug: () => [CODE] });
		const pipeline = new ElementPipeline(makeDeps({ sccAnchors, compendium }));
		const host = makeHost();

		await pipeline.run(def, 'goblin-stinker', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		const card = root.querySelector('.dse-error-card-message');
		expect(card?.textContent).toContain('Unknown SCC code');
		expect(card?.textContent).toContain(CODE);
		// #290: the card names the command as the command palette shows it.
		expect(card?.textContent).toContain('Try "Insert Draw Steel: compendium reference".');
	});

	test('resolved code classifies as vault but getEntity() finds nothing indexed: "not renderable" card', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const sccAnchors = fakeSccAnchors(() => ({
			kind: 'vault',
			file: fakeTFile('DS Compendium/monster/goblin/statblock/goblin-stinker.md'),
			linkpath: 'DS Compendium/monster/goblin/statblock/goblin-stinker.md',
		}));
		const compendium = fakeCompendium({ resolveSlug: () => [CODE], getEntity: async () => null });
		const pipeline = new ElementPipeline(makeDeps({ sccAnchors, compendium }));
		const host = makeHost();

		await pipeline.run(def, 'goblin-stinker', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		const card = root.querySelector('.dse-error-card-message');
		expect(card?.textContent).toContain('found but not renderable');
		expect(card?.textContent).toContain(CODE);
	});

	test('resolved code classifies as vault, entity found but model() undefined: "not renderable" card naming the entry', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const file = fakeTFile('DS Compendium/monster/goblin/statblock/goblin-stinker.md');
		const sccAnchors = fakeSccAnchors(() => ({ kind: 'vault', file, linkpath: file.path }));
		const entity: CompendiumEntity = {
			scc: CODE,
			type: 'monster.goblin.statblock',
			name: 'Goblin Stinker',
			source: 'mcdm.monsters.v1',
			file,
			frontmatter: { type: 'monster.goblin.statblock' },
			body: async () => 'body text',
			model: async () => undefined,
		};
		const compendium = fakeCompendium({ resolveSlug: () => [CODE], getEntity: async () => entity });
		const pipeline = new ElementPipeline(makeDeps({ sccAnchors, compendium }));
		const host = makeHost();

		await pipeline.run(def, 'goblin-stinker', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		const card = root.querySelector('.dse-error-card-message');
		expect(card?.textContent).toContain('found but not renderable');
		expect(card?.textContent).toContain('Goblin Stinker');
		// Minor fix (review round 1, spec §1.5): names the file path + frontmatter
		// `type`, not just the entity's display name.
		expect(card?.textContent).toContain(file.path);
		expect(card?.textContent).toContain('monster.goblin.statblock');
	});

	test('resolved code classifies as vault with a typed model: mounts the base view with the resolved model', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const file = fakeTFile('DS Compendium/monster/goblin/statblock/goblin-stinker.md');
		const sccAnchors = fakeSccAnchors(() => ({ kind: 'vault', file, linkpath: file.path }));
		const entity: CompendiumEntity = {
			scc: CODE,
			type: 'monster.goblin.statblock',
			name: 'Goblin Stinker',
			source: 'mcdm.monsters.v1',
			file,
			frontmatter: { type: 'monster.goblin.statblock' },
			body: async () => 'body text',
			model: async () => ({ text: 'Goblin Stinker Model' }),
		};
		// Full source/type/item code as the raw body -- exercises the "already a full code"
		// branch of toCode (no resolveSlug call needed).
		const compendium = fakeCompendium({
			resolveSlug: () => {
				throw new Error('resolveSlug should not be called for a full code');
			},
			getEntity: async () => entity,
		});
		const pipeline = new ElementPipeline(makeDeps({ sccAnchors, compendium }));
		const host = makeHost();

		await pipeline.run(def, CODE, host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		expect(root.querySelectorAll('.dse-error-card')).toHaveLength(0);
		const rendered = root.querySelector('.test-base-view')!;
		expect(rendered.getAttribute('data-test-model')).toBe('Goblin Stinker Model');
	});

	test('vault resolution threads RefSource into a SourceAware base view', async () => {
		const def = withReference(baseDef((cx) => new SourceAwareBaseView(cx)), { sccType: /statblock$/ });
		const file = fakeTFile('DS Compendium/monster/goblin/statblock/goblin-stinker.md');
		const sccAnchors = fakeSccAnchors(() => ({ kind: 'vault', file, linkpath: file.path }));
		const entity: CompendiumEntity = {
			scc: CODE,
			type: 'monster.goblin.statblock',
			name: 'Goblin Stinker',
			source: 'mcdm.monsters.v1',
			file,
			frontmatter: { type: 'monster.goblin.statblock' },
			body: async () => 'body text',
			model: async () => ({ text: 'Goblin Stinker Model' }),
		};
		const compendium = fakeCompendium({ getEntity: async () => entity });
		const pipeline = new ElementPipeline(makeDeps({ sccAnchors, compendium }));
		const host = makeHost();

		await pipeline.run(def, CODE, host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		const rendered = root.querySelector('.test-base-view')!;
		expect(rendered.getAttribute('data-source-file')).toBe(file.path);
	});
});

// Fix round 1 (Critical finding) — the legacy `@path` / `[[wikilink]]` whole-block
// forms D6 spec §1.1 headlines as "still works" were 0-for-2 end-to-end: `@Homebrew/
// Fireball` never survived the pipeline's own `parseYaml(source)` step (YAML reserves
// a leading `@` on a plain scalar), and `[[Thorn Dragon]]` — which DOES survive
// parsing — was misrouted through the SCC ladder (`cx.sccAnchors.resolve`, which only
// understands `scc:`/`scc.vN:`) instead of `cx.refs` (the ReferenceService's at-path/
// wikilink providers). Neither was exercised end-to-end through the REAL
// ElementPipeline before this fix round — that gap is exactly why the bugs shipped.
// These tests drive the real pipeline + real ReferenceService (no compendium seam at
// all — proof these forms don't depend on cx.sccAnchors/cx.compendium).
describe('RefUnwrapView — legacy @path / [[wikilink]] whole-block refs (D6 spec §1.1, fix round 1)', () => {
	const DS_BLOCK = (text: string) => ['```ds-test-base', `text: ${text}`, '```'].join('\n');

	test('@path body: pipeline parse-stage guard + cx.refs resolution renders the base card', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const deps = makeDeps();
		(deps.app as any).vault.setFile('Homebrew/Fireball.md', DS_BLOCK('Fireball Card'));
		const pipeline = new ElementPipeline(deps);
		const host = makeHost();

		await pipeline.run(def, '@Homebrew/Fireball', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		expect(root.querySelectorAll('.dse-error-card')).toHaveLength(0);
		const rendered = root.querySelector('.test-base-view')!;
		expect(rendered.getAttribute('data-test-model')).toBe('Fireball Card');
	});

	test('[[wikilink]] body: cx.refs resolution (not the SCC ladder) renders the base card', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const deps = makeDeps();
		(deps.app as any).vault.setFile('Bestiary/Thorn Dragon.md', DS_BLOCK('Thorn Dragon Card'));
		const pipeline = new ElementPipeline(deps);
		const host = makeHost();

		await pipeline.run(def, '[[Thorn Dragon]]', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		expect(root.querySelectorAll('.dse-error-card')).toHaveLength(0);
		const rendered = root.querySelector('.test-base-view')!;
		expect(rendered.getAttribute('data-test-model')).toBe('Thorn Dragon Card');
	});

	test('@path body that fails to resolve: error card surfaces the ReferenceService not-found message', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const pipeline = new ElementPipeline(makeDeps());
		const host = makeHost();

		await pipeline.run(def, '@NoSuchFile', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		const card = root.querySelector('.dse-error-card-message');
		expect(card?.textContent).toContain('Reference file (NoSuchFile) not found');
	});

	test('malformed multi-line body starting with @ still parse-error-cards (guard stays narrow)', async () => {
		const def = withReference(baseDef(), { sccType: /statblock$/ });
		const pipeline = new ElementPipeline(makeDeps());
		const host = makeHost();

		await pipeline.run(def, '@Homebrew/Fireball\nextra: [unterminated', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		expect(root.getAttribute('data-dse-error-stage')).toBe('parse');
	});

	// Fix round 1 (Low, task-4-review.md finding 3): `RefUnwrapView.resolveLegacyRef` now
	// prefers the byte-original block TEXT via `extractFirstDsBlockText(app, file)` (the
	// helper the by-SCC path uses) whenever `ResolvedRef.file` is present -- both built-in
	// providers (at-path/wikilink) always set it, so the two describe-block tests above
	// exercise that primary path. This test pins the OTHER branch: a `RefProvider`
	// (the public `ReferenceService.register` seam) that resolves data with NO backing
	// vault file, which can only fall back to the `stringifyYaml` round-trip -- there is
	// no file to re-read block text from. Uses `rawBaseDef`, which (like the real
	// statblock/feature/featureblock defs) parses `raw`, not `data`, so this actually
	// exercises `legacyRefRawText`'s fallback branch rather than being a no-op the way
	// `baseDef`'s `data`-driven parse would be.
	test('@path body resolved by a custom RefProvider with no backing file: falls back to the stringifyYaml round-trip', async () => {
		const def = withReference(rawBaseDef(), { sccType: /statblock$/ });
		const deps = makeDeps();
		const noFileProvider: RefProvider = {
			kind: 'at-path',
			canResolve: (raw) => raw.startsWith('@'),
			resolve: async () => ({ data: { text: 'No-File Card' } }),
		};
		deps.refs.register(noFileProvider);
		const pipeline = new ElementPipeline(deps);
		const host = makeHost();

		await pipeline.run(def, '@Anything', host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		expect(root.querySelectorAll('.dse-error-card')).toHaveLength(0);
		const rendered = root.querySelector('.test-base-view')!;
		expect(rendered.getAttribute('data-test-model')).toBe('No-File Card');
	});
});

// SC-536 -- the reference guard follows DOM ancestry (RefUnwrapView's REF_CHAIN), not block identity. These tests model
// REAL nesting: a base view that renders a reference inside its own card hands the nested block a FRESH host whose
// containerEl is INSIDE the card's root and whose blockKey is its own (Obsidian's docId fallback) -- and, like
// renderFeature's `void renderMd`, may or may not wait for it. (The old model ran the nested pipeline on the SAME host, which made
// the nested root a sibling with the same blockKey: the shape the old block-identity guard keyed on, and not what Obsidian does.)
interface NestModel {
	text: string;
	next?: string | string[];
}
/** Anything the guard shows in place of a card (absence assertions). */
const REFUSED = /nesting too deep|Reference loop/;
const LOOP = /Reference loop/;
const CAP = /nesting too deep/;
const loopMessage = (raw: string) => `Reference loop: ${raw} is already shown by a card this one is inside.`;
const CAP_MESSAGE = 'Reference nesting too deep: more than 5 references inside one another.';
/** The probe's own brake: with no guard the recursion is endless, so a red run stops here instead of running out of memory. */
const VIEW_CAP = 30;
let setupSeq = 0;

const tick = async () => {
	for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
};
/** Long enough for a fire-and-forget chain of nested renders to finish. */
const settle = async () => {
	for (let i = 0; i < 40; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
};
const nestingErrors = (roots: HTMLElement[]) =>
	roots.filter((r) => REFUSED.test(r.querySelector('.dse-error-card-message')?.textContent ?? ''));
const rendered = (root: HTMLElement) => root.querySelector('.test-base-view')?.getAttribute('data-test-model');
/** Every card the base view drew, in document order. */
const cards = (top: HTMLElement) => Array.from(top.querySelectorAll('.test-base-view')).map((n) => n.getAttribute('data-test-model'));
/** How many reference roots (`data-dse-element`) enclose `el`: a message inside the refused root, inside the outer root, reads 2. */
const depthOf = (el: Element) => {
	let d = 0;
	for (let p = el.parentElement; p; p = p.parentElement) if (p.hasAttribute('data-dse-element')) d++;
	return d;
};
const messages = (top: HTMLElement, re: RegExp) =>
	Array.from(top.querySelectorAll('.dse-error-card-message'))
		.filter((n) => re.test(n.textContent ?? ''))
		.map((n) => ({ depth: depthOf(n), text: n.textContent }));

/** A host for a nested block: its element is inside the card (what the card handed to renderMarkdown). */
function nestedHost(containerEl: HTMLElement): BlockHost & { containerEl: HTMLElement } {
	const key = `Note.md::ds-test-base::nested-${++setupSeq}`;
	return { ...makeHost(), containerEl, blockKey: () => key };
}

/** A reference-capable base whose view renders `text`, then (like a card whose body holds whole-block refs) gives each
 *  `next` its own slot inside the card and runs a nested pipeline there. `views` collects every RefUnwrapView created. */
function nestDef(deps: ElementPipelineDeps, opts: { fireAndForget?: boolean }, views: ElementView<any>[]) {
	const pipeline = new ElementPipeline(deps);
	let def: ElementDefinition<any>;
	class NestView extends ElementView<NestModel> {
		protected async onMount(root: HTMLElement, model: NestModel): Promise<void> {
			root.createDiv({ cls: 'test-base-view', attr: { 'data-test-model': model.text } });
			if (!model.next || views.length >= VIEW_CAP) return;
			const runs = [model.next].flat().map((next) => {
				const slot = root.createDiv({ cls: 'nested-slot' });
				return pipeline.run(def, next, nestedHost(slot));
			});
			if (!opts.fireAndForget) await Promise.all(runs);
		}
	}
	const nestBase: ElementDefinition<NestModel> = {
		id: 'test-base',
		name: 'Test Base',
		aliases: ['ds-test-base'],
		shape: 'static',
		parse: (data) => data as NestModel,
		createView: (cx) => new NestView(cx),
	};
	const wrapped = withReference(nestBase, { sccType: /statblock$/ });
	def = {
		...wrapped,
		createView: (cx: any) => {
			const view = wrapped.createView(cx) as ElementView<any>;
			views.push(view);
			return view;
		},
	};
	return { pipeline, def };
}

/** `@ref` lookups (`table`), optionally backed by a vault file (`files`), each held on request. */
function setup(opts: { fireAndForget?: boolean } = {}) {
	const table: Record<string, NestModel> = {};
	const files: Record<string, string> = {};
	const holds: Array<() => void> = [];
	const readHolds: Array<() => void> = [];
	const resolved: string[] = [];
	let holding = false;
	let readHolding = false;
	const views: ElementView<any>[] = [];
	const deps = makeDeps();
	const { pipeline, def } = nestDef(deps, opts, views);
	const host = makeHost();
	const blockKey = `Note.md::ds-test-base::sc536-${++setupSeq}`; // a key of its own per setup, so no test depends on another's state
	host.blockKey = () => blockKey;
	deps.refs.register({
		kind: 'at-path',
		canResolve: (raw) => raw in table,
		resolve: ({ raw }) => {
			resolved.push(raw);
			const result = { data: table[raw], ...(files[raw] ? { file: fakeTFile(files[raw]) } : {}) } as any;
			return holding ? new Promise((resolve) => holds.push(() => resolve(result))) : Promise.resolve(result);
		},
	});
	(deps.app as any).vault.read = () =>
		readHolding ? new Promise((resolve) => readHolds.push(() => resolve(''))) : Promise.resolve('');
	return {
		table,
		files,
		holds,
		readHolds,
		resolved,
		views,
		host,
		top: host.containerEl,
		run: (ref: string) => pipeline.run(def, ref, host),
		hold: (on: boolean) => {
			holding = on;
		},
		holdReads: (on: boolean) => {
			readHolding = on;
		},
		roots: () => Array.from(host.containerEl.children) as HTMLElement[],
	};
}

/** The same nesting over the SCC ladder (`entities`, by code) and the legacy ladder (`atPath`, by `@path`). */
function sccSetup(opts: { fireAndForget?: boolean } = {}) {
	interface Target {
		text: string;
		next?: string;
		path: string;
	}
	const entities: Record<string, Target> = {};
	const atPath: Record<string, Target> = {};
	const views: ElementView<any>[] = [];
	const anyFile = fakeTFile('DS Compendium/any.md');
	const deps = makeDeps({
		sccAnchors: fakeSccAnchors(() => ({ kind: 'vault', file: anyFile, linkpath: anyFile.path })),
		compendium: fakeCompendium({
			getEntity: async (code) => {
				const e = entities[code];
				if (!e) return null;
				return {
					scc: code,
					type: 'monster.goblin.statblock',
					name: e.text,
					source: 'mcdm.monsters.v1',
					file: fakeTFile(e.path),
					frontmatter: {},
					body: async () => '',
					model: async () => ({ text: e.text, next: e.next }),
				};
			},
		}),
	});
	deps.refs.register({
		kind: 'at-path',
		canResolve: (raw) => raw in atPath,
		resolve: async ({ raw }) => ({ data: { text: atPath[raw].text, next: atPath[raw].next }, file: fakeTFile(atPath[raw].path) }) as any,
	});
	(deps.app as any).vault.read = async () => '';
	const { pipeline, def } = nestDef(deps, opts, views);
	const host = makeHost();
	return { entities, atPath, views, top: host.containerEl, run: (ref: string) => pipeline.run(def, ref, host) };
}

// SC-525 -- a reference's resolution can be superseded (`resolveGen`): the block edit form's preview remounts a fresh view
// into the same blockKey on every keystroke, a pinned card's view is updated while its lookup is still running. Only the newest
// resolution of a view may draw, and a superseded one never blocks, refuses or disturbs another (SC-536 replaced the
// block-identity guard, which refused them, with the ancestry guard).
describe('RefUnwrapView — superseded and overlapping resolutions (SC-525)', () => {
	test('a cycle A -> B -> A in one live block is refused at the second A', async () => {
		const s = setup();
		s.table['@A'] = { text: 'A', next: '@B' };
		s.table['@B'] = { text: 'B', next: '@A' };
		await s.run('@A');
		expect(s.roots()).toHaveLength(1);
		expect(cards(s.top)).toEqual(['A', 'B']);
		expect(messages(s.top, LOOP)).toEqual([{ depth: 3, text: loopMessage('@A') }]);
	});

	test('a reference to itself (A -> A) is refused', async () => {
		const s = setup();
		s.table['@A'] = { text: 'A', next: '@A' };
		await s.run('@A');
		expect(cards(s.top)).toEqual(['A']);
		expect(messages(s.top, LOOP)).toEqual([{ depth: 2, text: loopMessage('@A') }]);
	});

	test('once a resolution settles, the same reference resolves again in that block', async () => {
		const s = setup();
		s.table['@A'] = { text: 'A' };
		await s.run('@A');
		await s.run('@A');
		expect(s.roots().map(rendered)).toEqual(['A', 'A']);
		expect(nestingErrors(s.roots())).toEqual([]);
	});

	test('an unloaded view\'s pending lookup does not block a new view of the same reference, and it renders once released', async () => {
		const s = setup();
		s.table['@A'] = { text: 'A' };
		s.hold(true);
		const first = s.run('@A');
		await tick();
		s.views[0].load();
		s.views[0].unload(); // superseded, as the form's preview view is on the next keystroke
		const second = s.run('@A');
		await tick();
		expect(nestingErrors(s.roots())).toEqual([]);
		expect(s.holds).toHaveLength(2);
		s.holds[1]();
		await second;
		expect(rendered(s.roots()[1])).toBe('A');
		s.holds[0]();
		await first;
		expect(nestingErrors(s.roots())).toEqual([]);
		expect(rendered(s.roots()[1])).toBe('A');
	});

	// SC-525 r3 (LOW-1) -- the SAME view re-enters resolveAndMount while its own lookup is still running (the
	// sidebar's `previous.update(model)` on a pinned card whose note changed again). Two resolutions of one view:
	// only the later one may write, and no child view may be left loaded behind it.
	const ownedChildren = (v: ElementView<any>) => (v as any).ownedChildren.length as number;
	const baseViews = (root: HTMLElement) => Array.from(root.querySelectorAll('.test-base-view')).map((n) => n.getAttribute('data-test-model'));
	/** ownedChildren after one uninterrupted resolution and one more update: what "nothing left behind" means. */
	async function settledOwnedChildren(): Promise<number> {
		const c = setup();
		c.table['@A'] = { text: 'A' };
		await c.run('@A');
		await c.views[0].update(c.views[0].currentModel());
		return ownedChildren(c.views[0]);
	}

	describe.each([
		['the earlier lookup finishes first', [0, 1]],
		['the later lookup finishes first', [1, 0]],
	] as Array<[string, number[]]>)('a view updated while its own lookup is running (%s)', (_name, order) => {
		test('same reference: one card, no nesting error, no orphan child', async () => {
			const s = setup();
			s.table['@A'] = { text: 'A' };
			s.hold(true);
			const first = s.run('@A');
			await tick();
			const v = s.views[0];
			const model = v.currentModel();
			const updated = v.update(model);
			await tick();
			expect(nestingErrors(s.roots())).toEqual([]);
			expect(s.holds).toHaveLength(2);
			for (const i of order) {
				s.holds[i]();
				await tick();
			}
			await Promise.all([first, updated]);
			expect(nestingErrors(s.roots())).toEqual([]);
			expect(baseViews(s.roots()[0])).toEqual(['A']);
			s.hold(false);
			await v.update(model);
			expect(baseViews(s.roots()[0])).toEqual(['A']);
			expect(ownedChildren(v)).toBe(await settledOwnedChildren());
		});

		test('a different reference (A then B): only B is drawn, nothing of A is left', async () => {
			const s = setup();
			s.table['@A'] = { text: 'A' };
			s.table['@B'] = { text: 'B' };
			s.hold(true);
			const first = s.run('@A');
			await tick();
			const v = s.views[0];
			const updated = v.update({ kind: 'ref', raw: '@B' });
			await tick();
			expect(s.holds).toHaveLength(2);
			for (const i of order) {
				s.holds[i]();
				await tick();
			}
			await Promise.all([first, updated]);
			expect(nestingErrors(s.roots())).toEqual([]);
			expect(baseViews(s.roots()[0])).toEqual(['B']);
			s.hold(false);
			await v.update({ kind: 'ref', raw: '@B' });
			expect(baseViews(s.roots()[0])).toEqual(['B']);
			expect(ownedChildren(v)).toBe(await settledOwnedChildren());
		});

		test('a superseded resolution leaves no entry behind: a fresh view of the same reference resolves', async () => {
			const s = setup();
			s.table['@A'] = { text: 'A' };
			s.hold(true);
			const first = s.run('@A');
			await tick();
			const updated = s.views[0].update(s.views[0].currentModel());
			await tick();
			for (const i of order) {
				s.holds[i]();
				await tick();
			}
			await Promise.all([first, updated]);
			s.hold(false);
			await s.run('@A');
			expect(rendered(s.roots()[s.roots().length - 1])).toBe('A');
			expect(nestingErrors(s.roots())).toEqual([]);
		});
	});

	test('the earlier resolution of an updated view settling does not make another live view of the reference refused', async () => {
		const s = setup();
		s.table['@A'] = { text: 'A' };
		s.hold(true);
		const first = s.run('@A');
		await tick();
		const updated = s.views[0].update(s.views[0].currentModel());
		await tick();
		s.holds[0](); // the earlier resolution settles (and returns without drawing) while the later one is still running
		await first;
		const other = s.run('@A'); // a different live view of the same block
		await tick();
		expect(nestingErrors(s.roots())).toEqual([]);
		s.holds[2]();
		await other;
		s.holds[1]();
		await updated;
		expect(baseViews(s.roots()[0])).toEqual(['A']);
		expect(rendered(s.roots()[1])).toBe('A');
	});

	test.each([
		['the earlier entity read finishes first', [0, 1]],
		['the later entity read finishes first', [1, 0]],
	] as Array<[string, number[]]>)('an SCC code, view updated while its entity read is running (%s): one card, nothing left behind', async (_name, order) => {
		const views: ElementView<any>[] = [];
		const wrapped = withReference(baseDef(), { sccType: /statblock$/ });
		const def: ElementDefinition<any> = {
			...wrapped,
			createView: (cx: any) => {
				const view = wrapped.createView(cx) as ElementView<any>;
				views.push(view);
				return view;
			},
		};
		const file = fakeTFile('DS Compendium/monster/goblin/statblock/goblin-stinker.md');
		const reads: Array<() => void> = [];
		const entity: CompendiumEntity = {
			scc: CODE,
			type: 'monster.goblin.statblock',
			name: 'Goblin Stinker',
			source: 'mcdm.monsters.v1',
			file,
			frontmatter: { type: 'monster.goblin.statblock' },
			body: async () => 'body text',
			model: async () => ({ text: 'Goblin Stinker Model' }),
		};
		const deps = makeDeps({
			sccAnchors: fakeSccAnchors(() => ({ kind: 'vault', file, linkpath: file.path })),
			compendium: fakeCompendium({ getEntity: () => new Promise((resolve) => reads.push(() => resolve(entity))) }),
		});
		const host = makeHost();
		const blockKey = `Note.md::ds-test-base::sc525-${++setupSeq}`;
		host.blockKey = () => blockKey;
		const first = new ElementPipeline(deps).run(def, CODE, host);
		await tick();
		const updated = views[0].update(views[0].currentModel());
		await tick();
		expect(reads).toHaveLength(2);
		for (const i of order) {
			reads[i]();
			await tick();
		}
		await Promise.all([first, updated]);
		const root = host.containerEl.firstElementChild as HTMLElement;
		expect(baseViews(root)).toEqual(['Goblin Stinker Model']);
		expect(root.querySelectorAll('.dse-error-card')).toHaveLength(0);
	});

	// SC-525 r3b -- every path that replaces the view's content must supersede a resolution still in flight, not only
	// a later reference: a pending `@A` whose view is then updated to an inline (or refused) body must not draw A over it.
	describe.each([
		['inline body', { kind: 'inline', model: { text: 'Inline Card' } }, () => 'Inline Card'],
		['refused body', { kind: 'invalid', message: 'Refused body message' }, () => null],
	] as Array<[string, any, () => string | null]>)('a view updated from a pending reference to: %s', (_name, replacement, expectedCard) => {
		test.each([
			['the stale lookup is released after the update has drawn', 'after'],
			['the stale lookup is released while the update is still settling', 'during'],
		] as Array<[string, 'after' | 'during']>)('%s: only the new content, no card for A', async (_when, when) => {
			const s = setup();
			s.table['@A'] = { text: 'A' };
			s.hold(true);
			const first = s.run('@A');
			await tick();
			const updated = s.views[0].update(replacement);
			if (when === 'during') s.holds[0]();
			await updated;
			if (when === 'after') s.holds[0]();
			await first;
			await tick();
			const root = s.roots()[0];
			expect(baseViews(root)).toEqual(expectedCard() === null ? [] : [expectedCard()]);
			if (expectedCard() === null) expect(root.querySelector('.dse-error-card-message')?.textContent).toBe('Refused body message');
			expect(nestingErrors(s.roots())).toEqual([]);
		});
	});

	// SC-525 r5 (r4 LOW-2) -- one test per await window of resolveAndMount / resolveLegacyRef, so that dropping any ONE
	// `resolveGen` check is caught on its own (the tests above hold only `getEntity` and `refs.resolve`, and a later check
	// still catches those windows). The `entity.model()` window and the `legacyRefRawText`-entry check are not pinned:
	// the first only guards a stale "not renderable" card, the second only saves one file read.
	describe('each await window of a resolution is guarded on its own', () => {
		const windowTick = async () => {
			for (let i = 0; i < 8; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
		};
		function capture(def0: ElementDefinition<any>) {
			const captured: ElementView<any>[] = [];
			const def: ElementDefinition<any> = {
				...def0,
				createView: (cx: any) => {
					const v = def0.createView(cx) as ElementView<any>;
					captured.push(v);
					return v;
				},
			};
			return { views: captured, def };
		}
		function windowHost() {
			const h = makeHost();
			const key = `Note.md::ds-test-base::sc525-window-${++setupSeq}`;
			h.blockKey = () => key;
			return h;
		}
		/** SCC ladder with ONE of getEntity (returning null) / body held on its first call; the view is updated meanwhile. */
		async function sccWindow(which: 'getEntity-null' | 'body') {
			const { views: captured, def } = capture(withReference(baseDef(), { sccType: /statblock$/ }));
			const file = fakeTFile('DS Compendium/monster/goblin/statblock/goblin-stinker.md');
			const held: Array<() => void> = [];
			const calls = { getEntity: 0, body: 0 };
			const entity: CompendiumEntity = {
				scc: CODE,
				type: 'monster.goblin.statblock',
				name: 'Goblin Stinker',
				source: 'mcdm.monsters.v1',
				file,
				frontmatter: { type: 'monster.goblin.statblock' },
				body: () => (which === 'body' && calls.body++ === 0 ? new Promise((r) => held.push(() => r('body text'))) : Promise.resolve('body text')),
				model: () => Promise.resolve({ text: 'Goblin' }),
			};
			const deps = makeDeps({
				sccAnchors: fakeSccAnchors(() => ({ kind: 'vault', file, linkpath: file.path })),
				compendium: fakeCompendium({
					getEntity: () =>
						which === 'getEntity-null' && calls.getEntity++ === 0 ? new Promise((r) => held.push(() => r(null))) : Promise.resolve(entity),
				}),
			});
			const h = windowHost();
			const first = new ElementPipeline(deps).run(def, CODE, h);
			await windowTick();
			expect(held).toHaveLength(1);
			await captured[0].update(captured[0].currentModel());
			held[0]();
			await first;
			await windowTick();
			const root = h.containerEl.firstElementChild as HTMLElement;
			return { cards: baseViews(root), text: root.textContent ?? '' };
		}
		/** Legacy ladder with the first lookup rejecting, or the referenced file's block-text read held. */
		function legacyWindow(opts: { holdRead?: boolean; reject?: boolean }) {
			const { views: captured, def } = capture(withReference(baseDef(), { sccType: /statblock$/ }));
			const deps = makeDeps();
			const file = fakeTFile('A.md');
			const held: Array<{ ok: () => void; fail: () => void }> = [];
			let resolves = 0;
			let reads = 0;
			deps.refs.register({
				kind: 'at-path',
				canResolve: (raw) => raw === '@A',
				resolve: () =>
					opts.reject && resolves++ === 0
						? new Promise((_r, rej) => held.push({ ok: () => undefined, fail: () => rej(new Error('stale lookup rejected')) }))
						: Promise.resolve({ data: { text: 'A' }, file } as any),
			});
			(deps.app as any).vault.read = () =>
				opts.holdRead && reads++ === 0
					? new Promise((r) => held.push({ ok: () => r('```ds-test-base\ntext: A\n```'), fail: () => undefined }))
					: Promise.resolve('```ds-test-base\ntext: A\n```');
			return { views: captured, def, deps, h: windowHost(), held };
		}

		test('SCC: the stale entity read returns null after the view was updated: one card, no stale "not renderable" error', async () => {
			const r = await sccWindow('getEntity-null');
			expect(r.cards).toEqual(['Goblin']);
			expect(r.text).not.toMatch(/not renderable/);
		});

		test('SCC: the view is updated while entity.body() is being read: one card', async () => {
			expect((await sccWindow('body')).cards).toEqual(['Goblin']);
		});

		test('legacy: a stale lookup that REJECTS after the view was updated to an inline body: only the inline card, no error', async () => {
			const w = legacyWindow({ reject: true });
			const first = new ElementPipeline(w.deps).run(w.def, '@A', w.h);
			await windowTick();
			await w.views[0].update({ kind: 'inline', model: { text: 'Inline Card' } });
			w.held[0].fail();
			await first;
			await windowTick();
			const root = w.h.containerEl.firstElementChild as HTMLElement;
			expect(baseViews(root)).toEqual(['Inline Card']);
			expect(root.textContent).not.toMatch(/stale lookup rejected/);
		});

		test('legacy: the view is updated while the referenced file\'s block text is being read: one card', async () => {
			const w = legacyWindow({ holdRead: true });
			const first = new ElementPipeline(w.deps).run(w.def, '@A', w.h);
			await windowTick();
			expect(w.held).toHaveLength(1);
			await w.views[0].update(w.views[0].currentModel());
			w.held[0].ok();
			await first;
			await windowTick();
			expect(baseViews(w.h.containerEl.firstElementChild as HTMLElement)).toEqual(['A']);
		});
	});

	test('a self-reference (A -> A) still stops when its view was updated while its lookup ran', async () => {
		const s = setup();
		s.table['@A'] = { text: 'A', next: '@A' };
		s.hold(true);
		const first = s.run('@A');
		await tick();
		const updated = s.views[0].update(s.views[0].currentModel());
		await tick();
		s.hold(false);
		s.holds.forEach((release) => release());
		await Promise.all([first, updated]);
		expect(s.views.length).toBe(2); // the view and its one refused nested block: bounded, no endless recursion
		expect(cards(s.top)).toEqual(['A']);
		expect(messages(s.top, LOOP)).toEqual([{ depth: 2, text: loopMessage('@A') }]);
	});
});

// SC-536 -- the guard follows DOM ancestry. A reference is refused when a card it is inside already shows the same target
// (a cycle) or when more than MAX_REF_DEPTH (5) references enclose it; nothing else is refused, however many copies of
// a block are live. Every nesting test runs twice: the nested render awaited, and fire-and-forget as renderFeature does it.
describe.each([
	['awaited', false],
	['fire-and-forget', true],
] as Array<[string, boolean]>)('RefUnwrapView — reference ancestry guard (SC-536), nested render %s', (_name, fireAndForget) => {
	const make = () => setup({ fireAndForget });

	test('A -> A: one card, one loop card one level down, bounded views, one extra lookup', async () => {
		const s = make();
		s.table['@A'] = { text: 'A', next: '@A' };
		await s.run('@A');
		await settle();
		expect(s.views.length).toBeLessThan(VIEW_CAP);
		expect(cards(s.top)).toEqual(['A']);
		expect(messages(s.top, LOOP)).toEqual([{ depth: 2, text: loopMessage('@A') }]);
		expect(s.resolved).toEqual(['@A', '@A']);
	});

	test('A -> B -> A: cards A and B, the loop card inside B', async () => {
		const s = make();
		s.table['@A'] = { text: 'A', next: '@B' };
		s.table['@B'] = { text: 'B', next: '@A' };
		await s.run('@A');
		await settle();
		expect(s.views.length).toBeLessThan(VIEW_CAP);
		expect(cards(s.top)).toEqual(['A', 'B']);
		expect(messages(s.top, LOOP)).toEqual([{ depth: 3, text: loopMessage('@A') }]);
	});

	test.each([
		['an alias then the path', '[[A]]'],
		['trailing spaces on the outer reference', '@A.md  '],
	])('the same file under another spelling is the same target (%s)', async (_what, outer) => {
		const s = make();
		s.table['[[A]]'] = { text: 'A', next: '@A.md' };
		s.table['@A.md'] = { text: 'A', next: '@A.md' };
		s.files['[[A]]'] = 'A.md';
		s.files['@A.md'] = 'A.md';
		await s.run(outer);
		await settle();
		expect(s.views.length).toBeLessThan(VIEW_CAP);
		expect(cards(s.top)).toEqual(['A']);
		expect(messages(s.top, LOOP)).toEqual([{ depth: 2, text: loopMessage('@A.md') }]);
	});

	test('SCC: a code whose body nests the same code is refused', async () => {
		const s = sccSetup({ fireAndForget });
		const CODE_A = 'mcdm.heroes.v1/kit/a';
		s.entities[CODE_A] = { text: 'A', next: CODE_A, path: 'DS Compendium/kit/a.md' };
		await s.run(CODE_A);
		await settle();
		expect(s.views.length).toBeLessThan(VIEW_CAP);
		expect(cards(s.top)).toEqual(['A']);
		expect(messages(s.top, LOOP)).toEqual([{ depth: 2, text: loopMessage(CODE_A) }]);
	});

	test('SCC: an entity whose file is the nested @path target is the same target', async () => {
		const s = sccSetup({ fireAndForget });
		const CODE_A = 'mcdm.heroes.v1/kit/a';
		s.entities[CODE_A] = { text: 'A', next: '@a.md', path: 'DS Compendium/kit/a.md' };
		s.atPath['@a.md'] = { text: 'A again', path: 'DS Compendium/kit/a.md' };
		await s.run(CODE_A);
		await settle();
		expect(cards(s.top)).toEqual(['A']);
		expect(messages(s.top, LOOP)).toEqual([{ depth: 2, text: loopMessage('@a.md') }]);
	});

	test('depth cap: 7 distinct references show 5 cards and the cap card, and the refused level makes no lookup', async () => {
		const s = make();
		for (let i = 1; i <= 7; i++) s.table[`@C${i}`] = { text: `C${i}`, next: i < 7 ? `@C${i + 1}` : undefined };
		await s.run('@C1');
		await settle();
		expect(cards(s.top)).toEqual(['C1', 'C2', 'C3', 'C4', 'C5']);
		expect(messages(s.top, CAP)).toEqual([{ depth: 6, text: CAP_MESSAGE }]);
		expect(messages(s.top, LOOP)).toEqual([]);
		expect(s.resolved).toEqual(['@C1', '@C2', '@C3', '@C4', '@C5']);
	});

	test('legitimate nesting renders: A -> B, the same reference twice side by side, and a diamond', async () => {
		const chain = make();
		chain.table['@A'] = { text: 'A', next: '@B' };
		chain.table['@B'] = { text: 'B' };
		await chain.run('@A');
		await settle();
		expect(cards(chain.top)).toEqual(['A', 'B']);
		expect(messages(chain.top, REFUSED)).toEqual([]);

		const twice = make();
		twice.table['@A'] = { text: 'A', next: ['@B', '@B'] };
		twice.table['@B'] = { text: 'B' };
		await twice.run('@A');
		await settle();
		expect(cards(twice.top)).toEqual(['A', 'B', 'B']);
		expect(messages(twice.top, REFUSED)).toEqual([]);

		const diamond = make();
		diamond.table['@A'] = { text: 'A', next: ['@B', '@C'] };
		diamond.table['@B'] = { text: 'B', next: '@D' };
		diamond.table['@C'] = { text: 'C', next: '@D' };
		diamond.table['@D'] = { text: 'D' };
		await diamond.run('@A');
		await settle();
		expect(cards(diamond.top).sort()).toEqual(['A', 'B', 'C', 'D', 'D']);
		expect(messages(diamond.top, REFUSED)).toEqual([]);
	});

	test('a card updated to an inline body starts a new chain: the reference it nests renders', async () => {
		const s = make();
		s.table['@A'] = { text: 'A' };
		await s.run('@A');
		await s.views[0].update({ kind: 'inline', model: { text: 'Inline', next: '@A' } });
		await settle();
		expect(cards(s.top)).toEqual(['Inline', 'A']);
		expect(messages(s.top, REFUSED)).toEqual([]);
	});

	test('a superseded resolution never stamps a chain: the new reference\'s children see the new chain', async () => {
		const s = make();
		s.table['@A'] = { text: 'A' };
		s.table['@B'] = { text: 'B', next: ['@A', '@B'] };
		s.files['@A'] = 'A.md';
		s.files['@B'] = 'B.md';
		s.holdReads(true);
		const first = s.run('@A'); // its lookup is done; it waits on the target file's text
		await tick();
		expect(s.readHolds).toHaveLength(1);
		const updated = s.views[0].update({ kind: 'ref', raw: '@B' });
		await tick();
		expect(s.readHolds).toHaveLength(2);
		s.hold(true); // B's nested lookups wait, so they run after the stale @A is released
		s.holdReads(false);
		s.readHolds[1](); // B draws
		await tick();
		expect(s.holds).toHaveLength(2);
		s.readHolds[0](); // the stale @A resumes: it must neither draw nor stamp A on the card's root
		await tick();
		s.hold(false);
		s.holds.forEach((release) => release());
		await settle();
		await Promise.all([first, updated]);
		expect(cards(s.top)).toEqual(['B', 'A']);
		expect(messages(s.top, LOOP)).toEqual([{ depth: 2, text: loopMessage('@B') }]);
	});
});

describe.each([
	['FIFO', false],
	['LIFO', true],
] as Array<[string, boolean]>)('RefUnwrapView — one block live twice (SC-536), lookups released %s', (_name, lifo) => {
	test('two live copies with the same blockKey, both lookups in flight at once: both draw the card', async () => {
		const s = setup();
		s.table['@R'] = { text: 'R' };
		s.hold(true);
		const a = s.run('@R');
		await tick();
		const b = s.run('@R');
		await tick();
		expect(s.holds).toHaveLength(2);
		expect(nestingErrors(s.roots())).toEqual([]);
		for (const release of lifo ? [...s.holds].reverse() : [...s.holds]) {
			release();
			await tick();
		}
		await Promise.all([a, b]);
		expect(s.roots().map(rendered)).toEqual(['R', 'R']);
		expect(nestingErrors(s.roots())).toEqual([]);
		expect(s.top.querySelectorAll('.dse-error-card')).toHaveLength(0);
	});
});
