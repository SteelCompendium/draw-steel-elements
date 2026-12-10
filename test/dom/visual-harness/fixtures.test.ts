// test/dom/visual-harness/fixtures.test.ts — F4 (Plan 11): every harness fixture mounts
// through the REAL pipeline with NO error card. This is the fixtures' validity gate (the
// Playwright camera is the visual gate; this one runs in CI with the suite). Importing the
// entry under jest is safe: `obsidian` maps to the test mock, `.md` imports go through
// rawTextTransformer, and the browser boot is guarded on a #mount element jsdom lacks.
import fs from 'fs';
import path from 'path';
import { ElementPipeline } from '../../../src/framework/pipeline';
import { isExperimental } from '../../../src/framework/experimental';
import { createElementRegistry } from '../../../src/framework/registry';
import {
	attachHarnessCompendium,
	FIXTURES,
	FIXTURE_COMPENDIUM,
	HARNESS_COMPENDIUM,
	PROSE_COMPENDIUM,
	harnessCompendiumModeFor,
	makeHarnessDeps,
	makeHarnessHost,
	mountFromParams,
	parseParams,
	registerHarnessElementDefinitions,
} from '../../../visual-harness/entry';

// SC-149: the HARNESS registry, not the public one — `registerHarnessElementDefinitions`
// is what `mountFromParams` itself uses, and it adds the eleven internal display-family
// definitions the public registry no longer carries (see its doc comment in entry.ts).
const registry = createElementRegistry();
registerHarnessElementDefinitions(registry);

// SC-149: registered elements that deliberately have NO browser fixture. `ds-scc` renders
// nothing without a compendium, and the harness mounts with none by default, so every body
// it could be given renders the "Compendium not installed" NOTICE (`.dse-ref-notice`, not an
// error card) — which `mountFromParams` counts as a failed shot since SC-362. SC-469 owns
// its fixtures; its coverage until then lives in test/dom/elements/sccElement.test.ts, which
// has a real CompendiumIndex over the md-dse fixtures.
const NO_FIXTURE_IDS = ['scc'];

describe('F4 visual-harness fixtures', () => {
	test('every FIXTURES key is a registered element id', () => {
		for (const id of Object.keys(FIXTURES)) {
			expect(registry.get(id)).toBeDefined();
		}
	});

	test('FIXTURES covers every registered element (bar the documented exclusions)', () => {
		const registered = registry
			.all()
			.map((d) => d.id)
			.filter((id) => !NO_FIXTURE_IDS.includes(id))
			.sort();
		expect(Object.keys(FIXTURES).sort()).toEqual(registered);
	});

	// SC-149: the eleven display elements are gone from the PUBLIC registry but must
	// stay photographable — every one of them owns frozen shot names (and a line in the
	// frozen gallery), so losing their harness registration would silently drop coverage
	// rather than fail loudly.
	test('the eleven internal display-family elements are still mountable in the harness registry', () => {
		for (const id of ['kit', 'condition', 'treasure', 'ancestry', 'culture', 'career', 'class', 'title', 'perk', 'complication', 'rule']) {
			expect(registry.get(id)).toBeDefined();
		}
	});

	for (const [id, fixtures] of Object.entries(FIXTURES)) {
		for (const [name, source] of Object.entries(fixtures)) {
			test(`${id}/${name} mounts with no error card`, async () => {
				const def = registry.get(id)!;
				const { deps } = makeHarnessDeps();
				// SC-362: the compendium the fixture declares (none, for every pre-existing one).
				attachHarnessCompendium(deps, FIXTURE_COMPENDIUM[`${id}/${name}`] ?? 'none');
				const pipeline = new ElementPipeline(deps);
				const container = document.createElement('div');
				document.body.appendChild(container);
				const host = makeHarnessHost(container, { readonly: false, language: def.aliases[0] });
				await pipeline.run(def, source, host);
				expect(container.querySelector('.dse-error-card')).toBeNull();
				// A reference that did not resolve renders a notice, not an error card.
				expect(container.querySelector('.dse-ref-notice')).toBeNull();
				expect(container.firstElementChild).not.toBeNull();
				container.remove();
			});
		}
	}
});

// SC-362 — the harness compendium: by-SCC fixtures resolve to their REAL card, undeclared
// fixtures keep the old no-compendium mount (their frozen DOM must not move), and an
// unresolved by-SCC shot fails the gate instead of photographing a notice.
describe('harness compendium (SC-362)', () => {
	async function render(id: string, name: string, mode: Parameters<typeof attachHarnessCompendium>[1]) {
		const def = registry.get(id)!;
		const { deps } = makeHarnessDeps();
		attachHarnessCompendium(deps, mode);
		const container = document.createElement('div');
		document.body.appendChild(container);
		await new ElementPipeline(deps).run(
			def,
			FIXTURES[id][name],
			makeHarnessHost(container, { readonly: false, language: def.aliases[0] }),
		);
		return { deps, container };
	}

	test('rule/by-scc resolves to the real card: eyebrow "Combat", title "Opportunity Attacks"', async () => {
		const { container } = await render('rule', 'by-scc', FIXTURE_COMPENDIUM['rule/by-scc']);
		expect(container.querySelector('.dse-error-card, .dse-ref-notice')).toBeNull();
		expect(container.querySelector('.dse-head__eyebrow--left')?.textContent?.trim()).toBe('Combat');
		expect(container.querySelector('.dse-head__primary--left')?.textContent?.trim()).toBe('Opportunity Attacks');
		container.remove();
	});

	test('condition/by-scc resolves to the real Bleeding card', async () => {
		const { container } = await render('condition', 'by-scc', FIXTURE_COMPENDIUM['condition/by-scc']);
		expect(container.querySelector('.dse-error-card, .dse-ref-notice')).toBeNull();
		expect(container.querySelector('.dse-head__primary--left')?.textContent?.trim()).toBe('Bleeding');
		container.remove();
	});

	test('only the by-SCC fixtures declare a compendium; every other fixture mounts with neither service', () => {
		expect(Object.keys(FIXTURE_COMPENDIUM).sort()).toEqual([
			'condition/by-scc',
			// SC-393: the initiative tracker's "Stamina not set" / refused-row fixtures resolve bare-path statblock notes.
			...['not-set', 'not-set-live', 'refused-companion', 'refused-minion', 'rival-squad'].map((n) => `initiative/${n}`),
			...['chapter', 'chapter-empty', 'god', 'monster', 'movement', 'negotiation', 'project', 'saint', 'skill', 'skill-group'].map((n) => `prose/${n}`),
			'rule/by-scc',
		]);
		for (const [id, fixtures] of Object.entries(FIXTURES)) {
			for (const name of Object.keys(fixtures)) {
				if (FIXTURE_COMPENDIUM[`${id}/${name}`]) continue;
				const { deps } = makeHarnessDeps();
				attachHarnessCompendium(deps, harnessCompendiumModeFor([{ element: id, fixture: name }]));
				expect(deps.compendium).toBeUndefined();
				expect(deps.sccAnchors).toBeUndefined();
			}
		}
	});

	test('the mode of a stack or gallery is the shared mode, else none (an undeclared fixture is never rewired)', () => {
		const rule = { element: 'rule', fixture: 'by-scc' };
		expect(harnessCompendiumModeFor([rule])).toBe('fixtures');
		expect(harnessCompendiumModeFor([rule, { element: 'condition', fixture: 'by-scc' }])).toBe('fixtures');
		expect(harnessCompendiumModeFor([rule, { element: 'feature', fixture: 'default' }])).toBe('none');
		expect(harnessCompendiumModeFor([])).toBe('none');
		// A fixture name an element lacks falls back to its default (mountOne does the same).
		expect(harnessCompendiumModeFor([{ element: 'feature', fixture: 'by-scc' }])).toBe('none');
	});

	// SC-391 -- the prose family's fixtures: each prose type reached by SCC code renders its
	// real card (title + plain type eyebrow), the frozen `fixtures` mode stays two files, and
	// the prose entries are seeded only in the `prose` mode.
	test.each<[string, string, string]>([
		['skill', 'Alchemy', 'Skill'],
		['skill-group', 'Crafting Skills', 'Skill group'],
		['monster', 'Goblins', 'Monster group'],
		['saint', 'Atossa the Shepherd', 'Saint'],
		['god', 'Adûn', 'God'],
		['chapter', 'Combat', 'Chapter'],
		['chapter-empty', 'The Summoner Class', 'Chapter'],
		['project', 'Build Airship', 'Project'],
		['movement', 'Climb or Swim', 'Movement'],
		['negotiation', 'Discovery', 'Negotiation'],
	])('prose/%s resolves to the real prose card: title %j, eyebrow %j', async (name, title, eyebrow) => {
		const { container } = await render('prose', name, FIXTURE_COMPENDIUM[`prose/${name}`]);
		expect(container.querySelector('.dse-error-card, .dse-ref-notice')).toBeNull();
		expect(container.querySelector('.dse-head__primary--left')?.textContent?.trim()).toBe(title);
		expect(container.querySelector('.dse-head__eyebrow--left')?.textContent?.trim()).toBe(eyebrow);
		container.remove();
	});

	test('the prose entries are seeded only in the prose mode; the frozen fixtures mode seeds none of them', () => {
		const rel = Object.keys(PROSE_COMPENDIUM)[0];
		const dest = (deps: ReturnType<typeof makeHarnessDeps>['deps']) =>
			`${deps.settings.compendiumDestinationDirectory}/${rel}`;
		const fixtures = makeHarnessDeps().deps;
		attachHarnessCompendium(fixtures, 'fixtures');
		expect((fixtures.app as any).vault.getAbstractFileByPath(dest(fixtures))).toBeNull();
		const prose = makeHarnessDeps().deps;
		attachHarnessCompendium(prose, 'prose');
		expect((prose.app as any).vault.getAbstractFileByPath(dest(prose))).not.toBeNull();
	});

	test('anchors-only wires the resolver without the index (the SC-469 not-installed seam)', async () => {
		const { deps, container } = await render('rule', 'by-scc', 'anchors-only');
		expect(deps.sccAnchors).toBeDefined();
		expect(deps.compendium).toBeUndefined();
		expect(container.querySelector('.dse-error-card, .dse-ref-notice')).not.toBeNull();
		container.remove();
	});

	test('the seeded set is exactly the two frozen cards', () => {
		expect(Object.keys(HARNESS_COMPENDIUM).sort()).toEqual([
			'condition/bleeding.md',
			'rule/combat/opportunity-attack.md',
		]);
	});

	describe('mountFromParams reports an unresolved reference', () => {
		let mount: HTMLDivElement;
		beforeEach(() => {
			mount = document.createElement('div');
			mount.id = 'mount';
			document.body.appendChild(mount);
		});
		afterEach(() => {
			mount.remove();
		});
		const params = (element: string, fixture: string) => ({
			element,
			fixture,
			theme: 'steel' as const,
			bg: 'dark' as const,
			print: false,
			readonly: false,
			gallery: false,
		});

		test('a resolved by-SCC mount is clean', async () => {
			expect((await mountFromParams(document, params('rule', 'by-scc'))).errors).toEqual([]);
			expect((await mountFromParams(document, params('condition', 'by-scc'))).errors).toEqual([]);
		});

		test('a by-SCC code that is not seeded (web card) fails the mount', async () => {
			const original = HARNESS_COMPENDIUM['rule/combat/opportunity-attack.md'];
			delete HARNESS_COMPENDIUM['rule/combat/opportunity-attack.md'];
			try {
				const { errors } = await mountFromParams(document, params('rule', 'by-scc'));
				expect(errors.join('\n')).toContain('reference notice');
			} finally {
				HARNESS_COMPENDIUM['rule/combat/opportunity-attack.md'] = original;
			}
		});

		test('a by-SCC fixture mounted with no compendium fails the mount', async () => {
			// A stack mixing a declared and an undeclared fixture gets mode none, so the by-SCC
			// card cannot resolve. A typed family (`ds-rule`) with no compendium renders an ERROR
			// card ("Compendium not installed"), which the pre-existing error-card check reports;
			// this does not exercise the `.dse-ref-notice` guard (the web-card test above does).
			const { errors } = await mountFromParams(document, {
				...params('rule', 'by-scc'),
				stack: [
					{ element: 'rule', fixture: 'by-scc' },
					{ element: 'feature', fixture: 'default' },
				],
			});
			expect(errors.length).toBeGreaterThan(0);
			expect(errors.join('\n')).toContain('error card');
		});
	});
});

// shoot.mjs trusts window.__dseHarnessDone.errors (populated by mountFromParams) as its
// pass/fail signal for the whole sweep — nothing else exercised that aggregation. This
// pins the error seam: an unknown element surfaces in `errors`, a happy-path mount stays
// clean and actually renders, and the bg param stamps the right theme-* class on <body>.
describe('mountFromParams error seam', () => {
	let mount: HTMLDivElement;

	beforeEach(() => {
		mount = document.createElement('div');
		mount.id = 'mount';
		document.body.appendChild(mount);
	});

	afterEach(() => {
		mount.remove();
	});

	test('unknown element resolves with a non-empty errors array naming it', async () => {
		const { errors } = await mountFromParams(document, {
			element: 'nope',
			fixture: 'default',
			theme: 'steel',
			bg: 'dark',
			print: false,
			readonly: false,
			gallery: false,
		});
		expect(errors.length).toBeGreaterThan(0);
		expect(errors.join('\n')).toContain('nope');
	});

	test('happy-path element resolves with no errors and renders into #mount', async () => {
		const { errors } = await mountFromParams(document, {
			element: 'feature',
			fixture: 'default',
			theme: 'steel',
			bg: 'dark',
			print: false,
			readonly: false,
			gallery: false,
		});
		expect(errors).toEqual([]);
		expect(mount.firstElementChild).not.toBeNull();
	});

	test('bg param stamps the matching theme-dark/theme-light class on <body>', async () => {
		await mountFromParams(document, {
			element: 'feature',
			fixture: 'default',
			theme: 'steel',
			bg: 'dark',
			print: false,
			readonly: false,
			gallery: false,
		});
		expect(document.body.classList.contains('theme-dark')).toBe(true);
		expect(document.body.classList.contains('theme-light')).toBe(false);

		await mountFromParams(document, {
			element: 'feature',
			fixture: 'default',
			theme: 'steel',
			bg: 'light',
			print: false,
			readonly: false,
			gallery: false,
		});
		expect(document.body.classList.contains('theme-light')).toBe(true);
		expect(document.body.classList.contains('theme-dark')).toBe(false);
	});
});

// SC-202 r6c (option C) — `applyRealPrintCascade`'s own DOM chain, and its selection
// (`matchMedia('print')`, not a query flag — see `mountFromParams`'s own comment for why).
// Same convention `test/dom/framework/print-media.test.ts` already uses for the PLUGIN
// side of this: jsdom's own `matchMedia` never matches anything unless a test installs a
// controllable driver, so a direct `mountFromParams` caller gets the screen-cascade branch
// by default (proven below) and the realprint branch only when this test drives it.
function installMatchMedia(initial = false) {
	const state = { matches: initial };
	const original = (window as unknown as { matchMedia?: unknown }).matchMedia;
	(window as unknown as { matchMedia: unknown }).matchMedia = (media: string) => ({
		media,
		get matches() {
			return media === 'print' ? state.matches : false;
		},
		addEventListener: () => {},
		removeEventListener: () => {},
	});
	return {
		setMatches: (m: boolean) => {
			state.matches = m;
		},
		restore: () => {
			(window as unknown as { matchMedia?: unknown }).matchMedia = original;
		},
	};
}

describe('mountFromParams realprint cascade (SC-202 r6c, option C)', () => {
	let mount: HTMLDivElement;
	let driver: ReturnType<typeof installMatchMedia>;

	beforeEach(() => {
		mount = document.createElement('div');
		mount.id = 'mount';
		document.body.appendChild(mount);
		driver = installMatchMedia(false);
	});

	afterEach(() => {
		// Remove #mount's OWN wrap shell(s) too, not just #mount itself — otherwise an
		// orphaned, now-empty `.print`/`.markdown-preview-view` div is left attached to
		// `document.body` for the NEXT test in this file to trip over.
		document.getElementById('mount')?.closest('[data-dse-harness-wrap]')?.remove();
		mount.remove();
		driver.restore();
	});

	const params = (extra: Partial<Parameters<typeof mountFromParams>[1]> = {}) => ({
		element: 'feature',
		fixture: 'default',
		theme: 'steel' as const,
		bg: 'dark' as const,
		print: false,
		readonly: false,
		gallery: false,
		...extra,
	});

	test('screen media (matchMedia print not matching): the SCREEN single-div wrap, marked "screen"', async () => {
		await mountFromParams(document, params({ sheet: true }));
		const wrap = document.getElementById('mount')!.parentElement!;
		expect(wrap.getAttribute('data-dse-harness-wrap')).toBe('screen');
		expect(wrap.classList.contains('markdown-preview-view')).toBe(true);
		expect(wrap.classList.contains('markdown-rendered')).toBe(true);
		// The screen wrap carries the reading-pane classes real print/export never builds.
		expect(wrap.classList.contains('node-insert-event')).toBe(true);
	});

	test('print media (matchMedia print matching): the .print > .markdown-preview-view nested wrap, marked "realprint"', async () => {
		driver.setMatches(true);
		await mountFromParams(document, params({ bg: 'dark' }));
		const inner = document.getElementById('mount')!.parentElement!;
		const outer = inner.parentElement!;
		expect(outer.className).toBe('print');
		expect(outer.getAttribute('data-dse-harness-wrap')).toBe('realprint');
		expect(inner.classList.contains('markdown-preview-view')).toBe(true);
		expect(inner.classList.contains('markdown-rendered')).toBe(true);
		// Real export's own wrapper carries NONE of the reading-pane-only classes.
		expect(inner.classList.contains('node-insert-event')).toBe(false);
		expect(inner.classList.contains('show-indentation-guide')).toBe(false);
	});

	test('real print forces theme-light UNCONDITIONALLY, even from a dark combo', async () => {
		driver.setMatches(true);
		await mountFromParams(document, params({ bg: 'dark' }));
		expect(document.body.classList.contains('theme-light')).toBe(true);
		expect(document.body.classList.contains('theme-dark')).toBe(false);
	});

	test('switching media between navigations on the same doc never leaves both shapes applied (idempotent unwrap)', async () => {
		await mountFromParams(document, params({ sheet: true })); // screen shape
		driver.setMatches(true);
		await mountFromParams(document, params({ bg: 'dark' })); // realprint shape
		const inner = document.getElementById('mount')!.parentElement!;
		const outer = inner.parentElement!;
		expect(outer.getAttribute('data-dse-harness-wrap')).toBe('realprint');
		// No leftover screen-shape marker anywhere in #mount's OWN ancestor chain (a
		// document-wide query would also catch other tests' own, separately-cleaned-up,
		// orphaned wrap shells — this scopes to the one #mount this test actually drives).
		expect(mount.closest('[data-dse-harness-wrap="screen"]')).toBeNull();
		// …and the reverse direction: back to screen media unwraps the realprint shape.
		driver.setMatches(false);
		await mountFromParams(document, params({ sheet: true }));
		expect(mount.closest('[data-dse-harness-wrap="realprint"]')).toBeNull();
		expect(mount.closest('.print')).toBeNull();
	});
});

// SC-144 — the theme axis was retired. `shoot.mjs` sweeps 3 combos (steel-dark,
// steel-light, steel-print) and no longer sends anything but `theme=steel`, so the
// harness's own default must be Steel: before SC-144 an omitted `theme=` param resolved
// to 'legacy', which would now silently shoot the wrong look.
//
// Review F1: the interesting cases are the ones where a naive default would DISAGREE with
// the clamp — a retired id and an outright bogus one. The first cut passed any non-empty
// value straight through, so `?theme=legacy` still stamped a legacy root; these pin that
// it cannot come back, at the parse level AND at the rendered root.
describe('parseParams theme (SC-144)', () => {
	test('an omitted or empty theme param defaults to steel', () => {
		expect(parseParams('?element=feature&bg=dark').theme).toBe('steel');
		expect(parseParams('').theme).toBe('steel');
		expect(parseParams('?theme=').theme).toBe('steel');
	});

	test('an explicit theme=steel is honoured', () => {
		expect(parseParams('?theme=steel').theme).toBe('steel');
	});

	test('the RETIRED id is clamped, not honoured: ?theme=legacy resolves to steel', () => {
		expect(parseParams('?theme=legacy').theme).toBe('steel');
		expect(parseParams('?element=feature&theme=legacy&bg=light').theme).toBe('steel');
	});

	test('any unrecognised id is clamped to steel (nothing else has a stylesheet here)', () => {
		expect(parseParams('?theme=garbage').theme).toBe('steel');
		expect(parseParams('?theme=parchment').theme).toBe('steel');
		expect(parseParams('?theme=STEEL').theme).toBe('steel'); // case-sensitive by design
	});
});

describe('mountFromParams stamps Steel regardless of the requested theme (SC-144 F1)', () => {
	let mount: HTMLDivElement;

	beforeEach(() => {
		mount = document.createElement('div');
		mount.id = 'mount';
		document.body.appendChild(mount);
	});

	afterEach(() => {
		mount.remove();
	});

	test.each(['legacy', 'garbage'])(
		'?theme=%s renders a root stamped data-dse-theme="steel"',
		async (requested) => {
			const { errors } = await mountFromParams(document, {
				...parseParams(`?element=feature&theme=${requested}&bg=dark`),
				fixture: 'default',
				print: false,
				readonly: false,
				gallery: false,
			});
			expect(errors).toEqual([]);
			// The element root is nested under the harness section wrapper (mountOne).
			const root = mount.querySelector('[data-dse-element]') as HTMLElement;
			expect(root).not.toBeNull();
			expect(root.getAttribute('data-dse-theme')).toBe('steel');
		},
	);
});

// SC-411: the docs GIF runner's two harness hooks. Defaults must stay as they were, or an
// `npm run shots` capture would move: the harness renders with the release gate ON unless
// `experimental=0` asks otherwise, and the host's replaceSource still resolves true.
describe('SC-411 docs GIF harness hooks', () => {
	const base = { element: 'feature', fixture: 'default', theme: 'steel', bg: 'dark', print: false, readonly: false, gallery: false } as const;
	let mount: HTMLDivElement;

	beforeEach(() => {
		mount = document.createElement('div');
		mount.id = 'mount';
		document.body.appendChild(mount);
	});

	afterEach(() => {
		mount.remove();
	});

	test('experimental=0 switches the gate OFF for that mount; absent (the default) leaves it ON', async () => {
		expect(parseParams('?element=feature').experimental).toBeUndefined();
		expect(parseParams('?element=feature&experimental=0').experimental).toBe(false);
		await mountFromParams(document, { ...base, experimental: false });
		expect(isExperimental()).toBe(false);
		await mountFromParams(document, { ...base });
		expect(isExperimental()).toBe(true);
	});

	test('the host counts replaceSource calls on window.__dseHarnessWrites and still resolves true', async () => {
		const host = makeHarnessHost(document.createElement('div'), { readonly: false, language: 'ds-counter' });
		delete window.__dseHarnessWrites;
		await expect(host.replaceSource('a')).resolves.toBe(true);
		await host.replaceSource('b');
		expect(window.__dseHarnessWrites).toBe(2);
	});
});

// SC-512 — `galleryExtra`: sections appended AFTER the gallery, sent only by the button host-leak
// sweep so it can change a modifier on a SECOND roll strip (its Reset is then enabled) while the
// gallery's own strip keeps a disabled Reset. Every other gallery URL must mount what it always did.
describe('gallery extra sections (SC-512)', () => {
	const gallery: Parameters<typeof mountFromParams>[1] = { fixture: 'default', theme: 'steel', bg: 'dark', print: false, readonly: false, gallery: true, galleryIds: ['roll'] };
	let mount: HTMLDivElement;

	beforeEach(() => {
		mount = document.createElement('div');
		mount.id = 'mount';
		document.body.appendChild(mount);
	});

	afterEach(() => {
		mount.remove();
	});

	const resets = (scope: ParentNode): HTMLButtonElement[] =>
		Array.from(scope.querySelectorAll<HTMLButtonElement>('.dse-rollbar__reset'));

	test('galleryExtra parses like stack; absent stays undefined', () => {
		expect(parseParams('?gallery=1').galleryExtra).toBeUndefined();
		expect(parseParams('?gallery=1&galleryExtra=roll').galleryExtra).toEqual([{ element: 'roll', fixture: 'default' }]);
	});

	test('without it the gallery mounts one roll strip and no extra section', async () => {
		const { errors } = await mountFromParams(document, { ...gallery });
		expect(errors).toEqual([]);
		expect(mount.querySelectorAll('[data-dse-element="roll"]')).toHaveLength(1);
		expect(mount.querySelector('[data-dse-harness-extra]')).toBeNull();
	});

	test('with it a second roll strip follows the gallery, marked, with its own Reset', async () => {
		const { errors } = await mountFromParams(document, { ...gallery, galleryExtra: [{ element: 'roll', fixture: 'default' }] });
		expect(errors).toEqual([]);
		const sections = Array.from(mount.children);
		expect(sections).toHaveLength(2);
		expect(sections[0].hasAttribute('data-dse-harness-extra')).toBe(false);
		expect(sections[1].getAttribute('data-dse-harness-extra')).toBe('roll');
		expect(resets(sections[0])).toHaveLength(1);
		expect(resets(sections[1])).toHaveLength(1);
	});

	test('an Edges "+" click on the extra strip enables only ITS Reset (the first strip keeps the disabled kind)', async () => {
		await mountFromParams(document, { ...gallery, galleryExtra: [{ element: 'roll', fixture: 'default' }] });
		const [first, extra] = Array.from(mount.children);
		expect(resets(first)[0].disabled).toBe(true);
		expect(resets(extra)[0].disabled).toBe(true);
		extra.querySelector<HTMLElement>('[data-dse-control="roll.edges.inc"]')!.click();
		expect(resets(extra)[0].disabled).toBe(false);
		expect(resets(first)[0].disabled).toBe(true);
	});
});

// SC-513 — the host-leak sweeps mount the click-created controls (ability roll strips, hero ability
// bodies) by a real click. Two harness seams make that possible: `galleryExtra` sections for feature /
// featureblock / statblock, and a gate-only hero (`probe-inline-abilities`) whose abilities RESOLVE,
// because the gallery hero's SCC refs do not in the harness and so give it no expand toggle at all.
// Neither may reach a capture: no shot, no manifest entry, no frozen byte.
describe('click-mount seams for the host-leak sweeps (SC-513)', () => {
	const gallery: Parameters<typeof mountFromParams>[1] = { fixture: 'default', theme: 'steel', bg: 'dark', print: false, readonly: false, gallery: true, galleryIds: ['roll'] };
	let mount: HTMLDivElement;

	beforeEach(() => {
		mount = document.createElement('div');
		mount.id = 'mount';
		document.body.appendChild(mount);
	});

	afterEach(() => {
		mount.remove();
	});

	const extraSection = (id: string): HTMLElement | null => mount.querySelector(`[data-dse-harness-extra="${id}"]`);

	test('galleryExtra carries element:fixture pairs, so the probe hero parses as hero + probe-inline-abilities', () => {
		expect(parseParams('?gallery=1&galleryExtra=feature,hero:probe-inline-abilities').galleryExtra).toEqual([
			{ element: 'feature', fixture: 'default' },
			{ element: 'hero', fixture: 'probe-inline-abilities' },
		]);
	});

	test('the probe hero is gate-only: not a FIXTURES entry, so no shot, no manifest row, no freeze line', () => {
		expect(Object.keys(FIXTURES.hero)).not.toContain('probe-inline-abilities');
	});

	test('the probe hero mounts with inline abilities: an expand toggle per ability and no error card', async () => {
		const { errors } = await mountFromParams(document, { ...gallery, galleryExtra: [{ element: 'hero', fixture: 'probe-inline-abilities' }] });
		expect(errors).toEqual([]);
		const hero = extraSection('hero')!;
		expect(hero.querySelector('.dse-error-card, .dse-ref-notice')).toBeNull();
		expect(hero.querySelectorAll('.dse-hero__ability-toggle')).toHaveLength(2);
	});

	test('the gallery hero\'s own SCC refs stay unresolved: no expand toggle (why the probe exists)', async () => {
		await mountFromParams(document, { ...gallery, galleryIds: ['hero'] });
		expect(mount.querySelector('[data-dse-element="hero"]')).not.toBeNull();
		expect(mount.querySelector('.dse-hero__ability-toggle')).toBeNull();
	});

	test('clicking a probe-hero toggle mounts the real Feature card body, with an ability Roll button when rolling is on', async () => {
		const { errors } = await mountFromParams(document, { ...gallery, prefs: { rollingEnabled: 'true' }, galleryExtra: [{ element: 'hero', fixture: 'probe-inline-abilities' }] });
		expect(errors).toEqual([]);
		const hero = extraSection('hero')!;
		hero.querySelector<HTMLElement>('.dse-hero__ability-toggle')!.click();
		await new Promise((r) => setTimeout(r, 0));
		const body = hero.querySelector<HTMLElement>('.dse-hero__ability-body')!;
		expect(body.hidden).toBe(false);
		expect(body.querySelector('.dse-feature')).not.toBeNull();
		expect(body.querySelector('.dse-roll-btn')).not.toBeNull();
	});

	test('feature / featureblock / statblock extras append marked sections after the gallery; none exist without galleryExtra', async () => {
		await mountFromParams(document, { ...gallery });
		expect(mount.querySelector('[data-dse-harness-extra]')).toBeNull();
		mount.replaceChildren();
		const { errors } = await mountFromParams(document, {
			...gallery,
			galleryExtra: ['feature', 'featureblock', 'statblock'].map((element) => ({ element, fixture: 'default' })),
		});
		expect(errors).toEqual([]);
		const sections = Array.from(mount.children);
		expect(sections.map((s) => s.getAttribute('data-dse-harness-extra'))).toEqual([null, 'feature', 'featureblock', 'statblock']);
	});

	test('absent galleryExtra and prefs keys stay undefined', () => {
		const p = parseParams('?element=hero&fixture=default&theme=steel&bg=dark');
		expect(p.galleryExtra).toBeUndefined();
		expect(p.prefs).toBeUndefined();
	});
});

// SC-527 — the button host-leak sweep clicks six appended default-fixture sections (`SC527_EXTRA`) into
// the states a control kind reaches only after a click. `shoot.mjs` is a Playwright run-script jest cannot
// import, so the sweep's own literals are read out of its source text (the printTwinDeltaAllowedSet
// convention) and checked against the REAL fixtures here: the sweep's click targets must exist, and each
// reach-assertion must be false at load and true after the clicks, or the sweep would fail by name in a
// browser run (or worse, pass because the state was already there).
describe('state-only kind sections for the button host-leak sweep (SC-527)', () => {
	const shootMjs = fs.readFileSync(path.join(__dirname, '../../../visual-harness/shoot.mjs'), 'utf8');
	/** Evaluate a top-level `const NAME = <literal>;` out of shoot.mjs (pure literals only). */
	const literal = (name: string): any => {
		const m = shootMjs.match(new RegExp(`\\nconst ${name} = ([\\s\\S]*?);\\n(?=\\n|/\\*\\*)`));
		expect(m).not.toBeNull();
		return new Function(`return ${m![1]}`)();
	};
	const SC527_EXTRA: string[] = literal('SC527_EXTRA');
	const SC527_STATES: { what: string; clicks: [string, number][]; reached: string[] }[] = literal('SC527_STATES');
	const SC527_EXPECT: string[] = literal('SC527_EXPECT');
	const withSc527States = new Function(
		'SC527_EXTRA',
		`${shootMjs.match(/\nfunction withSc527States\(params\) \{[\s\S]*?\n\}\n/)![0]}; return withSc527States;`,
	)(SC527_EXTRA) as (p: Record<string, string>) => Record<string, string>;

	const gallery: Parameters<typeof mountFromParams>[1] = { fixture: 'default', theme: 'steel', bg: 'dark', print: false, readonly: false, gallery: true, galleryIds: ['roll'] };
	let mount: HTMLDivElement;

	beforeEach(() => {
		mount = document.createElement('div');
		mount.id = 'mount';
		document.body.appendChild(mount);
	});

	afterEach(() => {
		mount.remove();
	});

	/** Mount the way the sweep's URL does: SC-513's extras first, the SC-527 sections last. */
	const mountSc527 = async () => {
		const q = new URLSearchParams(withSc527States({ gallery: '1', galleryExtra: 'roll,feature,hero:probe-inline-abilities' }));
		const { errors } = await mountFromParams(document, { ...gallery, galleryExtra: parseParams(`?${q}`).galleryExtra });
		expect(errors).toEqual([]);
		const tail = Array.from(mount.querySelectorAll<HTMLElement>('[data-dse-harness-extra]')).slice(-SC527_EXTRA.length);
		return tail;
	};

	test('withSc527States appends the six sections LAST, after SC-512 / SC-513 extras, and keeps them out of a capture URL', async () => {
		expect(SC527_EXTRA).toEqual(['initiative', 'negotiation', 'negotiation', 'montage', 'montage', 'hero']);
		expect(withSc527States({ gallery: '1', galleryExtra: 'roll,feature' }).galleryExtra).toBe(`roll,feature,${SC527_EXTRA.join(',')}`);
		expect(withSc527States({ gallery: '1' }).galleryExtra).toBe(SC527_EXTRA.join(','));
		const tail = await mountSc527();
		expect(tail.map((s) => s.getAttribute('data-dse-harness-extra'))).toEqual(SC527_EXTRA);
		// Duplicate ids (two negotiation, two montage) are told apart by their unique index.
		const indexes = tail.map((s) => s.getAttribute('data-dse-harness-index'));
		expect(new Set(indexes).size).toBe(SC527_EXTRA.length);
		// And no section is the gallery's own: a capture (no galleryExtra) mounts none of them.
		mount.replaceChildren();
		await mountFromParams(document, { ...gallery });
		expect(mount.querySelector('[data-dse-harness-extra]')).toBeNull();
	});

	test('only the button sweep sends the SC-527 sections: one call site, before the SC-513 mounts and the tag', () => {
		expect(shootMjs.match(/withSc527States\(/g)).toHaveLength(2); // the declaration + the one button-sweep call site
		const sweep = shootMjs.slice(shootMjs.indexOf('async function assertBtnHostLeak('));
		const order = ['withSc527States(withSc513Mounts(', 'reachStateKindsForSweep(page', 'mountClickRevealedForSweep(page', 'page.evaluate(tagButtons)', 'assertSc513Tagged(', 'assertSc527Tagged('].map((s) => sweep.indexOf(s));
		expect(order.every((i) => i > -1)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
	});

	test('every click target exists in the section it is clicked in, and no reach-assertion is already true at load', async () => {
		const tail = await mountSc527();
		for (const [k, st] of SC527_STATES.entries()) {
			// The sweep clicks in sequence, so a later target may only appear after an earlier click:
			// only the first is checkable at load (the next test follows the whole sequence).
			const [sel, nth] = st.clicks[0];
			expect({ what: st.what, sel, nth, found: tail[k].querySelectorAll(sel).length > nth }).toEqual({ what: st.what, sel, nth, found: true });
			for (const sel of st.reached) {
				expect({ what: st.what, sel, present: tail[k].querySelectorAll(sel).length }).toEqual({ what: st.what, sel, present: 0 });
			}
		}
	});

	test('the sweep\'s click sequence reaches every asserted state in the real fixtures', async () => {
		const tail = await mountSc527();
		for (const [k, st] of SC527_STATES.entries()) {
			for (const [sel, nth] of st.clicks) {
				const target = tail[k].querySelectorAll<HTMLElement>(sel)[nth];
				expect({ what: st.what, sel, nth, found: target !== undefined }).toEqual({ what: st.what, sel, nth, found: true });
				target.click();
				await new Promise((r) => setTimeout(r, 0));
			}
			for (const sel of st.reached) {
				expect({ what: st.what, sel, reached: tail[k].querySelectorAll(sel).length > 0 }).toEqual({ what: st.what, sel, reached: true });
			}
		}
	});

	test('the expected kind keys are the 12 state-only kinds: the hero stepper (compared since SC-513) is not among them', () => {
		expect(SC527_EXPECT).toHaveLength(12);
		expect(new Set(SC527_EXPECT).size).toBe(12);
		expect(SC527_EXPECT).not.toContain('hero|dse-btn.dse-btn--icon.dse-stepper__btn|disabled');
		// Every expected key is the kind of an element the states assert (its element prefix is a SC-527 section).
		for (const key of SC527_EXPECT) expect(SC527_EXTRA).toContain(key.split('|')[0]);
	});

	// SC-530 — `tagButtons` keys a checked radio (`|checked`) and a seal on a vertical kit track
	// (`|in:track--vertical`) apart from their idle / horizontal twins. Its own function text is read out of
	// shoot.mjs and run on the REAL mounted DOM, so a key that stopped being written fails here, not in a
	// 10-minute browser run.
	describe('checked radios and vertical-track seals in the host-leak kind key (SC-530)', () => {
		const SC530_EXPECT: string[] = literal('SC530_EXPECT');
		const tagButtons = new Function(`${shootMjs.match(/\nfunction tagButtons\(opts\) \{[\s\S]*?\n\}\n/)![0]}; return tagButtons;`)() as () => string[];

		/** The sweep's DOM: the gallery's negotiation, then SC-527's sections last (section 38 is the first extra negotiation). */
		const mountNegotiation = async () => {
			const q = new URLSearchParams(withSc527States({ gallery: '1', galleryExtra: 'roll' }));
			const { errors } = await mountFromParams(document, { ...gallery, galleryIds: ['negotiation'], galleryExtra: parseParams(`?${q}`).galleryExtra });
			expect(errors).toEqual([]);
			return Array.from(mount.querySelectorAll<HTMLElement>('[data-dse-harness-extra]')).slice(-SC527_EXTRA.length);
		};

		test('SC530_EXPECT is the tier row, the track seal and the two vertical-track kinds, all negotiation', () => {
			expect(SC530_EXPECT).toEqual([
				'negotiation|dse-pr__row|checked',
				'negotiation|dse-track__slot|checked',
				'negotiation|dse-track__slot|in:track--vertical',
				'negotiation|dse-track__slot|checked|in:track--vertical',
			]);
			for (const key of SC530_EXPECT) expect(key.startsWith('negotiation|')).toBe(true);
		});

		test('at load the seal and both vertical kinds are keyed and the tier row is not checked; a click on tier #0 adds its kind', async () => {
			const tail = await mountNegotiation();
			const atLoad = tagButtons();
			expect(atLoad).toContain('negotiation|dse-track__slot|checked');
			expect(atLoad).toContain('negotiation|dse-track__slot|in:track--vertical');
			expect(atLoad).toContain('negotiation|dse-track__slot|checked|in:track--vertical');
			expect(atLoad).not.toContain('negotiation|dse-pr__row|checked');
			tail[1].querySelectorAll<HTMLElement>('.dse-pr__row')[0].click();
			await new Promise((r) => setTimeout(r, 0));
			expect(tagButtons()).toContain('negotiation|dse-pr__row|checked');
		});

		test('no existing kind is renamed: the idle row and seal keep their keys, no key carries an aria-checked value, the suffix is vertical-only', async () => {
			const tail = await mountNegotiation();
			tail[1].querySelectorAll<HTMLElement>('.dse-pr__row')[0].click();
			await new Promise((r) => setTimeout(r, 0));
			const keys = tagButtons();
			expect(keys).toContain('negotiation|dse-pr__row');
			expect(keys).toContain('negotiation|dse-track__slot');
			expect(keys.filter((k) => k.includes('aria-checked'))).toEqual([]);
			const vertical = keys.filter((k) => k.includes('|in:track'));
			expect(vertical.length).toBeGreaterThan(0);
			for (const k of vertical) expect(k).toMatch(/^negotiation\|dse-track__slot(\|checked)?\|in:track--vertical$/);
		});

		test('every tagged node: |checked iff aria-checked="true", |in:track--vertical iff inside a vertical track; the shared seal kind is a horizontal one', async () => {
			const tail = await mountNegotiation();
			tail[1].querySelectorAll<HTMLElement>('.dse-pr__row')[0].click();
			await new Promise((r) => setTimeout(r, 0));
			tagButtons();
			const nodes = Array.from(mount.querySelectorAll<HTMLElement>('[data-dse-hostleak]'));
			expect(nodes.length).toBeGreaterThan(0);
			for (const node of nodes) {
				const key = node.getAttribute('data-dse-hostleak')!;
				expect({ key, checked: key.includes('|checked') }).toEqual({ key, checked: node.getAttribute('aria-checked') === 'true' });
				expect({ key, vertical: key.endsWith('|in:track--vertical') }).toEqual({ key, vertical: !!node.closest('.dse-track--vertical') });
			}
			// The kind every idle seal shares is sampled from Patience's horizontal rail (first in DOM), never the vertical one.
			const idleSeal = mount.querySelector<HTMLElement>('[data-dse-hostleak="negotiation|dse-track__slot"]');
			expect(idleSeal).not.toBeNull();
			expect(idleSeal!.closest('.dse-track--horizontal')).not.toBeNull();
		});

		test('assertSc530Tagged names every expected kind that is missing and nothing when all are tagged', () => {
			const assertSc530Tagged = new Function('SC530_EXPECT', `${shootMjs.match(/\nfunction assertSc530Tagged\(keys, bg, problems\) \{[\s\S]*?\n\}\n/)![0]}; return assertSc530Tagged;`)(SC530_EXPECT) as (
				keys: string[],
				bg: string,
				problems: string[],
			) => void;
			const none: string[] = [];
			assertSc530Tagged([], 'dark', none);
			expect(none).toHaveLength(4);
			for (const key of SC530_EXPECT) expect(none.some((p) => p.startsWith('dark: ') && p.includes(`\`${key}\``))).toBe(true);
			const all: string[] = [];
			assertSc530Tagged(SC530_EXPECT, 'dark', all);
			expect(all).toEqual([]);
		});

		test('SC-527\'s first negotiation section asserts the picked tier row is checked (the reach that makes the |checked tier kind)', () => {
			expect(SC527_STATES[1].what).toMatch(/^negotiation/);
			expect(SC527_STATES[1].reached).toContain('button.dse-pr__row[role="radio"][aria-checked="true"]');
		});

		test('assertSc530Tagged has one call site, after assertSc527Tagged in assertBtnHostLeak', () => {
			expect(shootMjs.match(/assertSc530Tagged\(/g)).toHaveLength(2); // the declaration + the one call
			const sweep = shootMjs.slice(shootMjs.indexOf('async function assertBtnHostLeak('));
			const at527 = sweep.indexOf('assertSc527Tagged(');
			const at530 = sweep.indexOf('assertSc530Tagged(');
			expect(at527).toBeGreaterThan(-1);
			expect(at530).toBeGreaterThan(at527);
		});
	});
});

// SC-526 — the button host-leak sweep opens the Recoveries popover by a real click on the gallery hero's marker
// row (pref `staminaRecoveryPopover`), LAST, and names its two kinds. `shoot.mjs` cannot be imported under jest,
// so its own text is read (the SC-527 convention) and its click target is checked against the REAL fixtures.
describe('Recoveries popover mount for the button host-leak sweep (SC-526)', () => {
	const shootMjs = fs.readFileSync(path.join(__dirname, '../../../visual-harness/shoot.mjs'), 'utf8');
	const SC526_EXPECT: string[] = new Function(`return ${shootMjs.match(/\nconst SC526_EXPECT = ([\s\S]*?);\n/)![1]}`)();
	const tagButtons = new Function(`${shootMjs.match(/\nfunction tagButtons\(opts\) \{[\s\S]*?\n\}\n/)![0]}; return tagButtons;`)() as () => string[];
	/** The click target `openRecoveriesPopoverForSweep` uses, read out of its source. */
	const PIPS = shootMjs.match(/async function openRecoveriesPopoverForSweep[\s\S]*?const sel = '([^']+)'/)![1];
	const gallery: Parameters<typeof mountFromParams>[1] = { fixture: 'default', theme: 'steel', bg: 'dark', print: false, readonly: false, gallery: true, galleryIds: ['hero'] };
	let mount: HTMLDivElement;

	beforeEach(() => {
		mount = document.createElement('div');
		mount.id = 'mount';
		document.body.appendChild(mount);
	});

	afterEach(() => {
		mount.remove();
	});

	test('only the button sweep turns the pref and the popover mount on, and the mount is the last click of the shared helper', () => {
		expect(shootMjs.match(/staminaRecoveryPopover:true/g)).toHaveLength(1);
		expect(shootMjs.match(/mountClickRevealedForSweep\(page, bg, [\w.]+, \{ recoveriesPopover: true \}\)/g)).toHaveLength(1); // one call site
		const btn = shootMjs.slice(shootMjs.indexOf('async function assertBtnHostLeak('));
		expect(btn.indexOf("prefs: 'authoringControls:true,staminaRecoveryPopover:true'")).toBeGreaterThan(-1);
		expect(btn.indexOf('mountClickRevealedForSweep(page, bg, acc.problems, { recoveriesPopover: true })')).toBeGreaterThan(btn.indexOf('reachStateKindsForSweep(page'));
		expect(btn.indexOf('assertSc526Tagged(keys')).toBeGreaterThan(btn.indexOf('page.evaluate(tagButtons)'));
		const helper = shootMjs.slice(shootMjs.indexOf('async function mountClickRevealedForSweep('), shootMjs.indexOf('const SC526_EXPECT'));
		const popover = helper.indexOf('openRecoveriesPopoverForSweep(page');
		expect(popover).toBeGreaterThan(helper.lastIndexOf('.click()')); // after the last click of A, B, C
		expect(popover).toBeGreaterThan(helper.lastIndexOf('header.first().click()'));
		expect(helper.indexOf('page.mouse.move(0, 0)')).toBeGreaterThan(popover); // a move, not a click
	});

	test('the gallery hero has exactly one marker row at the sweep\'s selector; with the pref a click opens a popover with its three buttons, without it none', async () => {
		await mountFromParams(document, { ...gallery });
		expect(mount.querySelectorAll(PIPS)).toHaveLength(1);
		mount.querySelector<HTMLElement>(PIPS)!.click();
		await new Promise((r) => setTimeout(r, 0));
		expect(mount.querySelectorAll('.dse-stamina-rec__pop')).toHaveLength(0);
		mount.replaceChildren();
		const { errors } = await mountFromParams(document, { ...gallery, prefs: { staminaRecoveryPopover: 'true' } });
		expect(errors).toEqual([]);
		expect(mount.querySelectorAll('.dse-stamina-rec__pop')).toHaveLength(0);
		mount.querySelector<HTMLElement>(PIPS)!.click();
		await new Promise((r) => setTimeout(r, 0));
		const pop = mount.querySelectorAll('.dse-stamina-rec__pop');
		expect(pop).toHaveLength(1);
		expect(pop[0].querySelectorAll('button')).toHaveLength(3);
	});

	test('the open popover adds exactly the two expected kinds to the sweep\'s kind keys', async () => {
		expect(SC526_EXPECT).toEqual(['hero|dse-stamina-rec__pop-btn', 'hero|dse-stamina-rec__pop-cb']);
		await mountFromParams(document, { ...gallery, prefs: { staminaRecoveryPopover: 'true' } });
		const before = tagButtons();
		expect(before.filter((k) => k.includes('dse-stamina-rec__pop'))).toEqual([]);
		mount.querySelector<HTMLElement>(PIPS)!.click();
		await new Promise((r) => setTimeout(r, 0));
		const added = tagButtons().filter((k) => !before.includes(k));
		expect(added.sort()).toEqual([...SC526_EXPECT].sort());
	});

	test('assertSc526Tagged names every popover kind that is missing and nothing when both are tagged', () => {
		const assertSc526Tagged = new Function('SC526_EXPECT', `${shootMjs.match(/\nfunction assertSc526Tagged\(keys, bg, problems\) \{[\s\S]*?\n\}\n/)![0]}; return assertSc526Tagged;`)(SC526_EXPECT) as (
			keys: string[],
			bg: string,
			problems: string[],
		) => void;
		const none: string[] = [];
		assertSc526Tagged([], 'dark', none);
		expect(none).toHaveLength(2);
		for (const key of SC526_EXPECT) expect(none.some((p) => p.startsWith('dark: ') && p.includes(`\`${key}\``))).toBe(true);
		const all: string[] = [];
		assertSc526Tagged(SC526_EXPECT, 'dark', all);
		expect(all).toEqual([]);
	});
});
