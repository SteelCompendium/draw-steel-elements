// T-9 (Plan 02): ElementPipeline + renderErrorCard — F1 §2.4 (render pipeline &
// lifecycle), §3.8 (renderErrorCard), §2.2 (ASCII diagram), §4.2 (persisted write path).
//
// This is the integration keystone: it wires Tasks 1-8 (validation, session, refs,
// theme+prefs, BlockHost, RenderContext, ElementView, registry) together behind ONE error
// boundary. Fake ElementDefinitions below stand in for real elements (feature/counter/…)
// — the pipeline itself never imports src/elements/*.
//
// Ordering note (read F1 §2.4's PROSE, not the simplified §2.2 diagram — the task brief
// calls this out explicitly): `def.resolveRefs?(model, refs)` takes the MODEL, so a
// declared `resolveRefs` runs AFTER `def.parse`; an opt-in `autoResolveRefs: true`
// instead resolves the RAW parsed-YAML data BEFORE `def.parse` runs. Hardening pass
// after F1's final review: autoResolveRefs is opt-in (default OFF) — omitting both
// resolveRefs and autoResolveRefs skips reference resolution entirely. All three
// branches (resolveRefs, autoResolveRefs:true, the default skip) are exercised below,
// plus the explicit autoResolveRefs:false skip.
import { ElementPipeline, renderErrorCard, ElementStageError, isEditableControlTarget } from '../../../src/framework/pipeline';
import type { ElementPipelineDeps } from '../../../src/framework/pipeline';
import type { ElementDefinition } from '../../../src/framework/registry';
import { ElementView, PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import type { BlockHost, RenderMode } from '../../../src/framework/host/BlockHost';
import { createThemeService } from '../../../src/framework/seams/theme';
import { createPreferenceStore } from '../../../src/framework/seams/prefs';
import { createRollService } from '../../../src/framework/roll/service';
import type { PrefsStorage } from '../../../src/framework/seams/prefs';
import { createReferenceService } from '../../../src/framework/seams/refs';
import type { ReferenceService, RefProvider } from '../../../src/framework/seams/refs';
import { createValidationService } from '../../../src/framework/validation';
import type { ValidationService } from '../../../src/framework/validation';
import { createSessionStore } from '../../../src/framework/session';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { App, Plugin, stringifyYaml } from '../../mocks/obsidian';

// ---------------------------------------------------------------- shared test fixtures

interface LabelModel {
	label: string;
}

/** Minimal static view: one labeled div, class "label-content". */
class LabelView extends ElementView<LabelModel> {
	protected onMount(root: HTMLElement, model: LabelModel): void {
		root.createEl('div', { cls: 'label-content', text: model.label });
	}
}

const LABEL_SCHEMA = ['type: object', 'properties:', '  label:', '    type: string', 'required:', '  - label'].join(
	'\n',
);

function labelDef(overrides: Partial<ElementDefinition<LabelModel>> = {}): ElementDefinition<LabelModel> {
	return {
		id: 'test-label',
		name: 'Test Label',
		aliases: ['ds-test-label'],
		shape: 'static',
		schema: LABEL_SCHEMA,
		parse: (data) => ({ label: String((data as { label: unknown }).label) }),
		createView: (cx) => new LabelView(cx),
		...overrides,
	};
}

interface CounterModel {
	count: number;
}

/** Persisted view: a button that increments the model and calls persist(). */
class CounterView extends ElementView<CounterModel> {
	protected onMount(root: HTMLElement, model: CounterModel): void {
		const span = root.createEl('span', { cls: 'count', text: String(model.count) });
		const button = root.createEl('button', { cls: 'increment', text: '+1' });
		this.registerDomEvent(button, 'click', () => {
			this.model.count += 1;
			span.textContent = String(this.model.count);
			void this.persist();
		});
	}
}

function counterDef(overrides: Partial<ElementDefinition<CounterModel>> = {}): ElementDefinition<CounterModel> {
	return {
		id: 'test-counter',
		name: 'Test Counter',
		aliases: ['ds-test-counter'],
		shape: 'persisted',
		parse: (data) => ({ count: Number((data as { count: unknown }).count ?? 0) }),
		serialize: (model) => stringifyYaml({ count: model.count }),
		createView: (cx) => new CounterView(cx),
		...overrides,
	};
}

// ---------------------------------------------------------------- test harness helpers

/** Hand-rolled BlockHost fake — same convention as element-view.test.ts's makeHost. */
function makeHost(overrides: Partial<BlockHost> = {}) {
	const replaceSource = jest.fn(async (_newSource: string) => true);
	const addChild = jest.fn((child: unknown) => child);
	const containerEl = document.createElement('div');
	const host = {
		mode: 'reading' as RenderMode,
		sourcePath: 'Note.md',
		containerEl,
		canPersist: true,
		addChild,
		getBlockInfo: jest.fn(() => ({ language: 'ds-test', lineStart: 0, lineEnd: 2 })),
		replaceSource,
		blockKey: jest.fn(() => 'Note.md::ds-test::0'),
		...overrides,
	};
	return host as BlockHost & {
		containerEl: HTMLElement;
		replaceSource: typeof replaceSource;
		addChild: typeof addChild;
	};
}

/** Real service instances (per the task brief: use the real framework modules, not mocks). */
function makeDeps(): { deps: ElementPipelineDeps; refs: ReferenceService } {
	const app = new App();
	const plugin = new Plugin(app);
	const storage: PrefsStorage = { get: async () => undefined, set: async () => {} };
	const prefs = createPreferenceStore(storage);
	const theme = createThemeService(prefs, plugin as any);
	const refs = createReferenceService(app as any, DEFAULT_SETTINGS);
	const validation = createValidationService();
	const session = createSessionStore();
	const deps: ElementPipelineDeps = {
		app: app as any,
		plugin: plugin as any,
		settings: DEFAULT_SETTINGS,
		theme,
		prefs,
		refs,
		validation,
		session,
		roll: createRollService(prefs),
	};
	return { deps, refs };
}

describe('T-9 (Plan 02): ElementPipeline.run (F1 §2.4)', () => {
	describe('static element: parse -> validate -> createView -> mount', () => {
		test('renders the expected DOM; root carries data-dse-element/data-dse-theme', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			await pipeline.run(labelDef(), 'label: Hello World', host);

			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root).not.toBeNull();
			expect(root.getAttribute('data-dse-element')).toBe('test-label');
			expect(root.getAttribute('data-dse-theme')).toBe('steel');
			expect(root.querySelector('.label-content')?.textContent).toBe('Hello World');
			expect(root.querySelector('.dse-error-card')).toBeNull();
		});

		test('ties the view to host.addChild (block lifecycle)', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			await pipeline.run(labelDef(), 'label: x', host);

			expect(host.addChild).toHaveBeenCalledTimes(1);
			expect(host.addChild.mock.calls[0][0]).toBeInstanceOf(LabelView);
		});

		test('theme/prefs attrs are present on root BEFORE onMount runs (first paint, F1 §2.4 step 4)', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();
			let themeAttrDuringMount: string | null | undefined;

			class CheckingView extends ElementView<LabelModel> {
				protected onMount(root: HTMLElement): void {
					themeAttrDuringMount = root.getAttribute('data-dse-theme');
				}
			}

			await pipeline.run(labelDef({ createView: (cx) => new CheckingView(cx) }), 'label: x', host);

			expect(themeAttrDuringMount).toBe('steel');
		});

		test('cx.theme.apply AND cx.prefs.reflect are both invoked BEFORE view.mount (F1 §2.4 step 4/5 ordering)', async () => {
			const { deps } = makeDeps();
			const applySpy = jest.spyOn(deps.theme, 'apply');
			const reflectSpy = jest.spyOn(deps.prefs, 'reflect');
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();
			let mountSpy: jest.SpyInstance | undefined;

			const def = labelDef({
				createView: (cx) => {
					const view = new LabelView(cx);
					mountSpy = jest.spyOn(view, 'mount');
					return view;
				},
			});

			await pipeline.run(def, 'label: x', host);

			expect(applySpy).toHaveBeenCalledTimes(1);
			expect(reflectSpy).toHaveBeenCalledTimes(1);
			expect(mountSpy).toHaveBeenCalledTimes(1);
			const applyOrder = applySpy.mock.invocationCallOrder[0];
			const reflectOrder = reflectSpy.mock.invocationCallOrder[0];
			const mountOrder = mountSpy!.mock.invocationCallOrder[0];
			expect(applyOrder).toBeLessThan(mountOrder);
			expect(reflectOrder).toBeLessThan(mountOrder);
		});
	});

	describe('persisted element: interaction -> persist() -> exactly one host.replaceSource (F1 §4.2)', () => {
		afterEach(() => {
			jest.useRealTimers();
		});

		test('clicking increment serializes the model and writes via host.replaceSource exactly once', async () => {
			jest.useFakeTimers();
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			await pipeline.run(counterDef(), 'count: 1', host);

			const root = host.containerEl.firstElementChild as HTMLElement;
			const button = root.querySelector('.increment') as HTMLButtonElement;
			button.click();
			button.click(); // second click within the debounce window — must coalesce

			jest.advanceTimersByTime(PERSIST_DEBOUNCE_MS);

			expect(host.replaceSource).toHaveBeenCalledTimes(1);
			expect(host.replaceSource).toHaveBeenCalledWith(stringifyYaml({ count: 3 }), { fromView: true });
			expect(root.querySelector('.count')?.textContent).toBe('3');
		});
	});

	describe('read-only stamp (data-dse-readonly) — host.canPersist', () => {
		test('canPersist === false: root is stamped data-dse-readonly; element/theme stamps unchanged', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost({ canPersist: false });

			await pipeline.run(counterDef(), 'count: 1', host);

			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.hasAttribute('data-dse-readonly')).toBe(true);
			// Additive: the existing element/theme stamping is untouched.
			expect(root.getAttribute('data-dse-element')).toBe('test-counter');
			expect(root.getAttribute('data-dse-theme')).toBe('steel');
		});

		test('canPersist === true: the data-dse-readonly attribute is ABSENT', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost(); // canPersist: true (the fake's default)

			await pipeline.run(counterDef(), 'count: 1', host);

			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.hasAttribute('data-dse-readonly')).toBe(false);
		});
	});

	describe('reference resolution ordering (F1 §2.4 step 3 prose)', () => {
		test('autoResolveRefs: true (opt-in): raw data is resolved BEFORE def.parse runs', async () => {
			const { deps, refs } = makeDeps();
			const parseCalls: unknown[] = [];
			const provider: RefProvider = {
				kind: 'test-ref',
				canResolve: (raw) => raw === 'REF:thing',
				resolve: async () => ({ data: { resolved: true } }),
			};
			refs.register(provider);
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			const def: ElementDefinition<LabelModel> = {
				id: 'test-autoref',
				name: 'Test Autoref',
				aliases: ['ds-test-autoref'],
				shape: 'static',
				autoResolveRefs: true, // opt-in (default is now OFF — F1 hardening pass)
				parse: (data) => {
					parseCalls.push(data);
					return { label: JSON.stringify(data) };
				},
				createView: (cx) => new LabelView(cx),
			};

			await pipeline.run(def, 'REF:thing', host);

			expect(parseCalls).toEqual([{ resolved: true }]); // NOT the raw string "REF:thing"
		});

		test('declared def.resolveRefs: def.parse runs FIRST, then resolveRefs receives the MODEL', async () => {
			const { deps } = makeDeps();
			const calls: string[] = [];
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			const def: ElementDefinition<LabelModel> = {
				id: 'test-customref',
				name: 'Test Customref',
				aliases: ['ds-test-customref'],
				shape: 'static',
				parse: (data) => {
					calls.push('parse');
					return { label: String((data as { label: unknown }).label) };
				},
				resolveRefs: async (model) => {
					calls.push('resolveRefs');
					return { label: `${model.label}-resolved` };
				},
				createView: (cx) => new LabelView(cx),
			};

			await pipeline.run(def, 'label: raw', host);

			expect(calls).toEqual(['parse', 'resolveRefs']);
			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.querySelector('.label-content')?.textContent).toBe('raw-resolved');
		});

		test('autoResolveRefs: false with no resolveRefs: refs.resolveDeep is never called; parse gets raw data', async () => {
			const { deps, refs } = makeDeps();
			const resolveDeepSpy = jest.spyOn(refs, 'resolveDeep');
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			const def = labelDef({ autoResolveRefs: false, schema: undefined });

			await pipeline.run(def, 'label: "REF:thing"', host);

			expect(resolveDeepSpy).not.toHaveBeenCalled();
			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.querySelector('.label-content')?.textContent).toBe('REF:thing');
		});

		test('neither resolveRefs nor autoResolveRefs declared (the new default, opt-in): refs.resolveDeep is never called; parse gets the raw string unchanged', async () => {
			const { deps, refs } = makeDeps();
			const resolveDeepSpy = jest.spyOn(refs, 'resolveDeep');
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			const def = labelDef(); // no resolveRefs, no autoResolveRefs

			await pipeline.run(def, 'label: "REF:thing"', host);

			expect(resolveDeepSpy).not.toHaveBeenCalled();
			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.querySelector('.label-content')?.textContent).toBe('REF:thing');
		});
	});

	describe('click shield (F1 §2.4 step 4 / §1.2)', () => {
		function dispatchMousedownOnContent(root: HTMLElement): void {
			const content = root.querySelector('.label-content') as HTMLElement;
			content.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
		}

		test('capture-phase mousedown never bubbles past the root by default', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();
			document.body.appendChild(host.containerEl);
			try {
				await pipeline.run(labelDef(), 'label: x', host);
				const root = host.containerEl.firstElementChild as HTMLElement;
				let bubbledToDocument = 0;
				const onDocMousedown = () => bubbledToDocument++;
				document.addEventListener('mousedown', onDocMousedown);
				try {
					dispatchMousedownOnContent(root);
					expect(bubbledToDocument).toBe(0);
				} finally {
					document.removeEventListener('mousedown', onDocMousedown);
				}
			} finally {
				document.body.removeChild(host.containerEl);
			}
		});

		// SC-377: the shield keeps stopPropagation (Obsidian must not open the block) but must
		// leave preventDefault alone on an editable control, or the browser never focuses it.
		describe('SC-377 editable controls keep their focus-on-click default', () => {
			async function mountWithControls(): Promise<{ root: HTMLElement; cleanup: () => void }> {
				const { deps } = makeDeps();
				const pipeline = new ElementPipeline(deps);
				const host = makeHost();
				document.body.appendChild(host.containerEl);
				await pipeline.run(labelDef(), 'label: x', host);
				const root = host.containerEl.firstElementChild as HTMLElement;
				const content = root.querySelector('.label-content') as HTMLElement;
				content.createEl('input', { cls: 'probe-input', attr: { type: 'number' } });
				content.createEl('textarea', { cls: 'probe-textarea' });
				content.createEl('select', { cls: 'probe-select' });
				content.createEl('div', { cls: 'probe-editable', attr: { contenteditable: 'true' } }).createEl('span', { cls: 'probe-inner' });
				content.createEl('div', { cls: 'probe-not-editable', attr: { contenteditable: 'false' } });
				content.createEl('button', { cls: 'probe-button' });
				return { root, cleanup: () => document.body.removeChild(host.containerEl) };
			}

			function down(root: HTMLElement, selector: string, type: 'mousedown' | 'pointerdown'): { prevented: boolean; bubbled: number } {
				let bubbled = 0;
				const onDoc = () => bubbled++;
				document.addEventListener(type, onDoc);
				try {
					const ev = new MouseEvent(type, { bubbles: true, cancelable: true });
					(root.querySelector(selector) as HTMLElement).dispatchEvent(ev);
					return { prevented: ev.defaultPrevented, bubbled };
				} finally {
					document.removeEventListener(type, onDoc);
				}
			}

			test.each(['mousedown', 'pointerdown'] as const)('%s on input/textarea/select/contenteditable: default kept, still never bubbles', async (type) => {
				const { root, cleanup } = await mountWithControls();
				try {
					for (const sel of ['.probe-input', '.probe-textarea', '.probe-select', '.probe-editable', '.probe-inner']) {
						expect(down(root, sel, type)).toEqual({ prevented: false, bubbled: 0 });
					}
				} finally {
					cleanup();
				}
			});

			test.each(['mousedown', 'pointerdown'] as const)('%s on a button, contenteditable="false" and plain content: default still prevented, never bubbles', async (type) => {
				const { root, cleanup } = await mountWithControls();
				try {
					for (const sel of ['.probe-button', '.probe-not-editable', '.label-content']) {
						expect(down(root, sel, type)).toEqual({ prevented: true, bubbled: 0 });
					}
				} finally {
					cleanup();
				}
			});

			test('isEditableControlTarget: null and non-element targets are not editable', () => {
				const root = document.createElement('div');
				expect(isEditableControlTarget(null, root)).toBe(false);
				expect(isEditableControlTarget(document, root)).toBe(false);
				expect(isEditableControlTarget(document.createTextNode('x'), root)).toBe(false);
			});

			// Review MEDIUM-1: in Live Preview every element root sits inside CodeMirror's
			// contenteditable="true" content div (with the widget wrapper contenteditable="false"
			// in between). An unbounded closest() climbed past the root and matched, so nothing
			// was ever prevented. The match must lie INSIDE the root.
			describe('a contenteditable ANCESTOR outside the root (the Live Preview shape)', () => {
				async function mountUnderEditor(): Promise<{ root: HTMLElement; cleanup: () => void }> {
					const { deps } = makeDeps();
					const pipeline = new ElementPipeline(deps);
					const host = makeHost();
					const cm = document.body.createDiv({ attr: { contenteditable: 'true' } });
					const widget = cm.createDiv({ attr: { contenteditable: 'false' } });
					widget.appendChild(host.containerEl);
					await pipeline.run(labelDef(), 'label: x', host);
					const root = host.containerEl.firstElementChild as HTMLElement;
					const content = root.querySelector('.label-content') as HTMLElement;
					content.createEl('input', { cls: 'probe-input', attr: { type: 'number' } });
					content.createEl('button', { cls: 'probe-button' });
					return { root, cleanup: () => cm.remove() };
				}

				test.each(['mousedown', 'pointerdown'] as const)('%s on a button / plain content is still prevented; an in-root input still keeps its default', async (type) => {
					const { root, cleanup } = await mountUnderEditor();
					try {
						expect(down(root, '.probe-button', type)).toEqual({ prevented: true, bubbled: 0 });
						expect(down(root, '.label-content', type)).toEqual({ prevented: true, bubbled: 0 });
						expect(down(root, '.probe-input', type)).toEqual({ prevented: false, bubbled: 0 });
					} finally {
						cleanup();
					}
				});

				test('isEditableControlTarget bounds the match to the root', () => {
					const outer = document.createElement('div');
					outer.setAttribute('contenteditable', 'true');
					const root = document.createElement('div');
					const plain = document.createElement('span');
					const input = document.createElement('input');
					root.append(plain, input);
					outer.appendChild(root);
					expect(isEditableControlTarget(plain, root)).toBe(false);
					expect(isEditableControlTarget(input, root)).toBe(true);
					// the same span with the editable ancestor INSIDE the root does count
					root.setAttribute('contenteditable', 'true');
					expect(isEditableControlTarget(plain, outer)).toBe(true);
				});
			});

			// Review LOW-1: a prevented press cannot move focus, so a focused in-card input would
			// stay focused (and never blur-commit) when the user clicks elsewhere in the same card.
			describe('click-away blurs a focused in-root editable control', () => {
				test.each(['mousedown', 'pointerdown'] as const)('%s on non-editable content blurs the focused in-root input; a press ON an input, or with focus outside the root, blurs nothing', async (type) => {
					const { root, cleanup } = await mountWithControls();
					const outside = document.body.createEl('input');
					try {
						const input = root.querySelector('.probe-input') as HTMLInputElement;
						const other = root.querySelector('.probe-textarea') as HTMLTextAreaElement;
						const blurs: string[] = [];
						input.addEventListener('blur', () => blurs.push('input'));

						input.focus();
						expect(document.activeElement).toBe(input);
						down(root, '.label-content', type);
						expect(document.activeElement).not.toBe(input);
						expect(blurs).toEqual(['input']);

						// a press that lands on an editable control is the browser's to handle
						input.focus();
						down(root, '.probe-textarea', type);
						expect(document.activeElement).toBe(input);

						// focus outside the root: untouched
						outside.focus();
						down(root, '.label-content', type);
						expect(document.activeElement).toBe(outside);
						void other;
					} finally {
						outside.remove();
						cleanup();
					}
				});
			});

			// R1F2 NEW-LOW-B: "click away saves" must hold across element boundaries too - another
			// element's card in the same note, or the same block open in a second pane. Each root has its
			// own shield, and a press on root B used to look only at focus inside root B.
			describe('click-away across DSE roots', () => {
				async function mountTwo(): Promise<{ a: HTMLElement; b: HTMLElement; cleanup: () => void }> {
					const roots: HTMLElement[] = [];
					const cleanups: (() => void)[] = [];
					for (let i = 0; i < 2; i++) {
						const { deps } = makeDeps();
						const pipeline = new ElementPipeline(deps);
						const host = makeHost();
						document.body.appendChild(host.containerEl);
						await pipeline.run(labelDef(), 'label: x', host);
						const root = host.containerEl.firstElementChild as HTMLElement;
						(root.querySelector('.label-content') as HTMLElement).createEl('input', { cls: 'probe-input' });
						roots.push(root);
						cleanups.push(() => host.containerEl.remove());
					}
					return { a: roots[0], b: roots[1], cleanup: () => cleanups.forEach((c) => c()) };
				}

				test.each(['mousedown', 'pointerdown'] as const)('%s on non-editable content in root B blurs a focused input in root A', async (type) => {
					const { a, b, cleanup } = await mountTwo();
					try {
						const input = a.querySelector('.probe-input') as HTMLInputElement;
						input.focus();
						expect(document.activeElement).toBe(input);
						down(b, '.label-content', type);
						expect(document.activeElement).not.toBe(input);
					} finally {
						cleanup();
					}
				});

				test('a focused control that is NOT inside a DSE root (CodeMirror-like contenteditable, a plain input) is never blurred', async () => {
					const { b, cleanup } = await mountTwo();
					const cm = document.body.createDiv({ attr: { contenteditable: 'true', tabindex: '0' } });
					try {
						cm.focus();
						expect(document.activeElement).toBe(cm);
						down(b, '.label-content', 'pointerdown');
						expect(document.activeElement).toBe(cm);
					} finally {
						cm.remove();
						cleanup();
					}
				});
			});
		});

		// SC-522: inside a Live Preview embed (the `.internal-embed` is a CodeMirror widget under `.cm-content`) Obsidian's
		// widget click handler moves the host's selection onto the embed and scrolls to it, unless the click target sits in an
		// `.interactive-child`. The root takes the class there, on the press or the click, and nowhere else.
		describe('SC-522 Live Preview embed: the root is an Obsidian interactive child', () => {
			async function mountIn(wrap: (containerEl: HTMLElement) => HTMLElement): Promise<{ root: HTMLElement; cleanup: () => void }> {
				const { deps } = makeDeps();
				const pipeline = new ElementPipeline(deps);
				const host = makeHost();
				const outer = wrap(host.containerEl);
				document.body.appendChild(outer);
				await pipeline.run(labelDef(), 'label: x', host);
				return { root: host.containerEl.firstElementChild as HTMLElement, cleanup: () => document.body.removeChild(outer) };
			}
			const lpEmbed = (el: HTMLElement): HTMLElement => {
				const content = document.createElement('div');
				content.className = 'cm-content';
				const embed = content.createDiv({ cls: 'internal-embed markdown-embed' });
				embed.appendChild(el);
				return content;
			};
			test.each(['click', 'pointerdown', 'mousedown'] as const)('a %s inside a Live Preview embed marks the root', async (type) => {
				const { root, cleanup } = await mountIn(lpEmbed);
				try {
					expect(root.classList.contains('interactive-child')).toBe(false);
					(root.querySelector('.label-content') as HTMLElement).dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
					expect(root.classList.contains('interactive-child')).toBe(true);
				} finally {
					cleanup();
				}
			});
			test('a click elsewhere (a Reading view embed, or a block that is not embedded) leaves the root alone', async () => {
				const reading = (el: HTMLElement): HTMLElement => {
					const view = document.createElement('div');
					view.className = 'markdown-preview-view';
					view.createDiv({ cls: 'internal-embed markdown-embed' }).appendChild(el);
					return view;
				};
				const editorBlock = (el: HTMLElement): HTMLElement => {
					const content = document.createElement('div');
					content.className = 'cm-content';
					content.createDiv({ cls: 'cm-embed-block' }).appendChild(el);
					return content;
				};
				for (const wrap of [reading, editorBlock]) {
					const { root, cleanup } = await mountIn(wrap);
					try {
						(root.querySelector('.label-content') as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
						expect(root.classList.contains('interactive-child')).toBe(false);
					} finally {
						cleanup();
					}
				}
			});
		});

		// SC-540: the same lever for a DSE block inside a Live Preview CALLOUT. Obsidian draws the callout as one CodeMirror widget
		// (`.cm-embed-block.cm-callout`) whose click handler selects the whole callout - the card turns into its markdown source and
		// the editor scrolls to it - for a click anywhere in the widget except a target under `.cm-editor, .interactive-child`.
		describe('SC-540 Live Preview callout: the root is an Obsidian interactive child', () => {
			async function mountIn(wrap: (containerEl: HTMLElement) => HTMLElement): Promise<{ root: HTMLElement; outer: HTMLElement; cleanup: () => void }> {
				const { deps } = makeDeps();
				const pipeline = new ElementPipeline(deps);
				const host = makeHost();
				const outer = wrap(host.containerEl);
				document.body.appendChild(outer);
				await pipeline.run(labelDef(), 'label: x', host);
				return { root: host.containerEl.firstElementChild as HTMLElement, outer, cleanup: () => document.body.removeChild(outer) };
			}
			/** `.cm-content > .cm-embed-block.cm-callout > .markdown-rendered > .callout > .callout-content > <the block's container>`, with a title row beside it. */
			const lpCallout = (el: HTMLElement): HTMLElement => {
				const content = document.createElement('div');
				content.className = 'cm-content';
				const widget = content.createDiv({ cls: 'cm-embed-block cm-callout' });
				const callout = widget.createDiv({ cls: 'markdown-rendered' }).createDiv({ cls: 'callout' });
				callout.createDiv({ cls: 'callout-title', text: 'Camp' });
				callout.createDiv({ cls: 'callout-content' }).appendChild(el);
				return content;
			};
			const press = (target: HTMLElement, type: string): void => {
				target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
			};
			/** What Obsidian's callout widget does (app.js 1.15.0, `hookClickHandler`): select the callout unless a node from the target up to the editor's content is `.cm-editor, .interactive-child`. */
			const widgetWouldSelect = (target: HTMLElement, contentDOM: HTMLElement): boolean => {
				for (let n: Node | null = target; n && n !== contentDOM; n = n.parentNode) {
					if (n instanceof HTMLElement && n.matches('.cm-editor, .interactive-child')) return false;
				}
				return true;
			};
			test.each(['click', 'pointerdown', 'mousedown'] as const)('a %s inside a Live Preview callout marks the root', async (type) => {
				const { root, cleanup } = await mountIn(lpCallout);
				try {
					expect(root.classList.contains('interactive-child')).toBe(false);
					press(root.querySelector('.label-content') as HTMLElement, type);
					expect(root.classList.contains('interactive-child')).toBe(true);
				} finally {
					cleanup();
				}
			});
			test('a callout inside a callout (the inner one is drawn inside the outer widget) marks the root', async () => {
				const nested = (el: HTMLElement): HTMLElement => {
					const outer = lpCallout(document.createElement('div'));
					const inner = outer.querySelector('.callout-content') as HTMLElement;
					const innerCallout = inner.createDiv({ cls: 'callout' });
					innerCallout.createDiv({ cls: 'callout-content' }).appendChild(el);
					return outer;
				};
				const { root, cleanup } = await mountIn(nested);
				try {
					press(root.querySelector('.label-content') as HTMLElement, 'click');
					expect(root.classList.contains('interactive-child')).toBe(true);
				} finally {
					cleanup();
				}
			});
			test('after the click, Obsidian\'s callout handler skips a click in the card but still selects the callout for its title', async () => {
				const { root, outer, cleanup } = await mountIn(lpCallout);
				try {
					const label = root.querySelector('.label-content') as HTMLElement;
					const title = outer.querySelector('.callout-title') as HTMLElement;
					expect(widgetWouldSelect(label, outer)).toBe(true); // before the press: the whole callout would be selected
					press(label, 'click');
					expect(widgetWouldSelect(label, outer)).toBe(false);
					expect(widgetWouldSelect(title, outer)).toBe(true); // the title, and any callout text outside the card, keep entering the source
				} finally {
					cleanup();
				}
			});
			test('the mark does not stop the click: it still bubbles to the widget and to the document (links and checkboxes keep their handlers)', async () => {
				const { root, outer, cleanup } = await mountIn(lpCallout);
				try {
					const seen: Array<{ where: string; prevented: boolean }> = [];
					const widget = outer.querySelector('.cm-callout') as HTMLElement;
					widget.addEventListener('click', (e) => seen.push({ where: 'widget', prevented: e.defaultPrevented }));
					document.addEventListener('click', (e) => seen.push({ where: 'document', prevented: e.defaultPrevented }), { once: true });
					press(root.querySelector('.label-content') as HTMLElement, 'click');
					expect(seen).toEqual([{ where: 'widget', prevented: false }, { where: 'document', prevented: false }]);
				} finally {
					cleanup();
				}
			});
			// A control whose click handler rebuilds the card (ds-initiative's Advance round, ds-project's Add project roll) detaches
			// its own button during the click. Obsidian's selection runs 10-150 ms later and walks up from that detached target, never
			// meeting the root, so the root's mark alone is not enough: the top of the detached subtree takes it too.
			const lpEmbedWrap = (el: HTMLElement): HTMLElement => {
				const content = document.createElement('div');
				content.className = 'cm-content';
				content.createDiv({ cls: 'internal-embed markdown-embed' }).appendChild(el);
				return content;
			};
			const rebuildOnClick = (root: HTMLElement): HTMLElement => {
				const button = root.querySelector('.label-content') as HTMLElement;
				button.addEventListener('click', () => root.replaceChildren(root.ownerDocument.createElement('div')));
				return button;
			};
			test.each([['callout widget', lpCallout], ['embed', lpEmbedWrap]] as const)('a click that rebuilds the card in a Live Preview %s still ends Obsidian\'s walk on an interactive child', async (_name, wrap) => {
				const { root, outer, cleanup } = await mountIn(wrap);
				try {
					const button = rebuildOnClick(root);
					press(button, 'click');
					expect(root.contains(button)).toBe(false);
					expect(widgetWouldSelect(button, outer)).toBe(false);
				} finally {
					cleanup();
				}
			});
			// SC-667: the rebuild can also come AFTER the click (a window's Submit rewrites the card while Obsidian's 10 / 150 ms timer is
			// pending). The walk then starts at a target that was attached for the whole click, so only a mark on the pressed node itself
			// survives the rebuild. Cells: the pressed node's shape in a montage's Log, an initiative's icon button, a counter's button.
			const SVG_NS = 'http://www.w3.org/2000/svg';
			const pressedShapes: Array<[string, (root: HTMLElement) => { target: Element; marked: Element }]> = [
				['montage Log: a label span inside a button', (root) => {
					const button = root.createDiv().createEl('button', { cls: 'dse-btn' });
					const text = button.createSpan({ cls: 'dse-btn__text', text: 'Log' });
					return { target: text, marked: text };
				}],
				['initiative: an svg icon inside a button (the walk tests HTMLElement, so the button takes the mark)', (root) => {
					const button = root.createDiv().createEl('button', { cls: 'dse-btn' });
					const svg = button.appendChild(document.createElementNS(SVG_NS, 'svg'));
					return { target: svg.appendChild(document.createElementNS(SVG_NS, 'path')), marked: button };
				}],
				['counter: the button itself', (root) => {
					const button = root.createEl('button', { cls: 'increment', text: '+1' });
					return { target: button, marked: button };
				}],
			];
			const lateRebuildCases = pressedShapes.flatMap(([shape, build]) => [['callout widget', lpCallout] as const, ['embed', lpEmbedWrap] as const].map(([name, wrap]) => [`${shape}, in a ${name}`, build, wrap] as const));
			test.each(lateRebuildCases)('a card rebuilt AFTER the click still ends Obsidian\'s walk on an interactive child: %s', async (_name, build, wrap) => {
				const { root, outer, cleanup } = await mountIn(wrap);
				try {
					const { target } = build(root);
					press(target as HTMLElement, 'click');
					root.replaceChildren(root.ownerDocument.createElement('div')); // the window's Submit, after the click returned
					expect(root.contains(target)).toBe(false);
					expect(widgetWouldSelect(target as HTMLElement, outer)).toBe(false);
				} finally {
					cleanup();
				}
			});
			describe('the mark on the pressed node is transient', () => {
				const markedLater = async (): Promise<{ root: HTMLElement; marked: Element; press: () => void; cleanup: () => void }> => {
					const { root, cleanup } = await mountIn(lpCallout);
					const { marked, target } = pressedShapes[0][1](root);
					return { root, marked, press: () => press(target as HTMLElement, 'click'), cleanup };
				};
				beforeEach(() => jest.useFakeTimers());
				afterEach(() => jest.useRealTimers());
				test('it is on the pressed node from the click until 500 ms later (Obsidian\'s timer is 10 / 150 ms), then gone from a node that stayed attached', async () => {
					const { marked, press: clickIt, cleanup } = await markedLater();
					try {
						expect(marked.classList.contains('interactive-child')).toBe(false);
						clickIt();
						expect(marked.classList.contains('interactive-child')).toBe(true);
						jest.advanceTimersByTime(499);
						expect(marked.classList.contains('interactive-child')).toBe(true);
						jest.advanceTimersByTime(1);
						expect(marked.classList.contains('interactive-child')).toBe(false);
					} finally {
						cleanup();
					}
				});
				test('a second click on the same node re-arms the removal: the mark lasts 500 ms after the LAST click', async () => {
					const { marked, press: clickIt, cleanup } = await markedLater();
					try {
						clickIt();
						jest.advanceTimersByTime(400);
						clickIt();
						jest.advanceTimersByTime(400);
						expect(marked.classList.contains('interactive-child')).toBe(true);
						jest.advanceTimersByTime(100);
						expect(marked.classList.contains('interactive-child')).toBe(false);
					} finally {
						cleanup();
					}
				});
				test('a node that already carried the class before the click keeps it', async () => {
					const { marked, press: clickIt, cleanup } = await markedLater();
					try {
						marked.classList.add('interactive-child');
						clickIt();
						jest.advanceTimersByTime(5000);
						expect(marked.classList.contains('interactive-child')).toBe(true);
					} finally {
						cleanup();
					}
				});
				test('the root keeps its own mark (it is the card\'s interactive child, not a transient one)', async () => {
					const { root, cleanup, press: clickIt, marked } = await markedLater();
					try {
						clickIt();
						jest.advanceTimersByTime(5000);
						expect(marked.classList.contains('interactive-child')).toBe(false);
						expect(root.classList.contains('interactive-child')).toBe(true);
					} finally {
						cleanup();
					}
				});
			});
			test('a rebuilt card outside a Live Preview widget (Reading view) marks nothing, not even the detached target', async () => {
				const reading = (el: HTMLElement): HTMLElement => {
					const view = document.createElement('div');
					view.className = 'markdown-preview-view';
					view.createDiv({ cls: 'callout' }).createDiv({ cls: 'callout-content' }).appendChild(el);
					return view;
				};
				const { root, cleanup } = await mountIn(reading);
				try {
					const button = rebuildOnClick(root);
					press(button, 'click');
					expect(button.classList.contains('interactive-child')).toBe(false);
					expect(root.classList.contains('interactive-child')).toBe(false);
				} finally {
					cleanup();
				}
			});
			test('Reading view callouts, and Live Preview blocks that are not in a callout widget, are left alone', async () => {
				const reading = (el: HTMLElement): HTMLElement => {
					const view = document.createElement('div');
					view.className = 'markdown-preview-view';
					view.createDiv({ cls: 'callout' }).createDiv({ cls: 'callout-content' }).appendChild(el);
					return view;
				};
				const readingCmClass = (el: HTMLElement): HTMLElement => {
					// a `.cm-callout` that is not under the editor's content (no editor around it)
					const view = document.createElement('div');
					view.className = 'cm-embed-block cm-callout';
					view.appendChild(el);
					return view;
				};
				const plainWidget = (el: HTMLElement): HTMLElement => {
					const content = document.createElement('div');
					content.className = 'cm-content';
					content.createDiv({ cls: 'cm-embed-block' }).appendChild(el);
					return content;
				};
				const lpLine = (el: HTMLElement): HTMLElement => {
					const content = document.createElement('div');
					content.className = 'cm-content';
					content.createDiv({ cls: 'cm-line' }).appendChild(el);
					return content;
				};
				for (const wrap of [reading, readingCmClass, plainWidget, lpLine]) {
					const { root, cleanup } = await mountIn(wrap);
					try {
						press(root.querySelector('.label-content') as HTMLElement, 'click');
						press(root.querySelector('.label-content') as HTMLElement, 'mousedown');
						expect(root.classList.contains('interactive-child')).toBe(false);
					} finally {
						cleanup();
					}
				}
			});
		});

		test('def.noClickShield === true: mousedown bubbles normally (shield not armed)', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();
			document.body.appendChild(host.containerEl);
			try {
				await pipeline.run(labelDef({ noClickShield: true }), 'label: x', host);
				const root = host.containerEl.firstElementChild as HTMLElement;
				let bubbledToDocument = 0;
				const onDocMousedown = () => bubbledToDocument++;
				document.addEventListener('mousedown', onDocMousedown);
				try {
					dispatchMousedownOnContent(root);
					expect(bubbledToDocument).toBe(1);
				} finally {
					document.removeEventListener('mousedown', onDocMousedown);
				}
			} finally {
				document.body.removeChild(host.containerEl);
			}
		});
	});

	describe('error boundary — ONE error card, correct stage, never half-mounted (F1 §2.4 / §3.8)', () => {
		test('bad YAML syntax -> ONE error card, stage "parse"', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			await pipeline.run(labelDef(), 'label: [unterminated', host);

			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.querySelectorAll('.dse-error-card')).toHaveLength(1);
			expect(root.getAttribute('data-dse-error-stage')).toBe('parse');
			expect(root.textContent).toContain('Test Label');
			expect(root.querySelector('.label-content')).toBeNull(); // not half-mounted
		});

		test('an unresolvable reference -> ONE error card, stage "reference" (4th stage, bonus coverage)', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			// "@NoSuchNote" satisfies the schema (a string) but the built-in at-path
			// provider's findFile fails (nothing registered in the fake vault) — with
			// autoResolveRefs opted in, the deep-walk (F1 §2.4 step 3) rejects before
			// def.parse ever runs.
			await pipeline.run(labelDef({ autoResolveRefs: true }), 'label: "@NoSuchNote"', host);

			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.querySelectorAll('.dse-error-card')).toHaveLength(1);
			expect(root.getAttribute('data-dse-error-stage')).toBe('reference');
			expect(root.querySelector('.label-content')).toBeNull(); // not half-mounted
		});

		test('a rejecting custom def.resolveRefs -> ONE error card, stage "reference" (no half-mount)', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			const def: ElementDefinition<LabelModel> = {
				id: 'test-rejecting-resolveRefs',
				name: 'Test Rejecting ResolveRefs',
				aliases: ['ds-test-rejecting-resolveRefs'],
				shape: 'static',
				parse: (data) => ({ label: String((data as { label: unknown }).label) }),
				resolveRefs: async () => {
					throw new Error('resolveRefs boom');
				},
				createView: (cx) => new LabelView(cx),
			};

			await pipeline.run(def, 'label: raw', host);

			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.querySelectorAll('.dse-error-card')).toHaveLength(1);
			expect(root.getAttribute('data-dse-error-stage')).toBe('reference');
			expect(root.textContent).toContain('resolveRefs boom');
			expect(root.querySelector('.label-content')).toBeNull(); // not half-mounted
		});

		test('ValidationService.validate throwing (distinct from a returned {valid:false}) -> ONE error card, stage "schema"', async () => {
			const { deps } = makeDeps();
			const throwingValidation: ValidationService = {
				addDependencySchema: () => {},
				validate: () => {
					throw new Error('validate boom');
				},
			};
			const pipeline = new ElementPipeline({ ...deps, validation: throwingValidation });
			const host = makeHost();

			await pipeline.run(labelDef(), 'label: x', host);

			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.querySelectorAll('.dse-error-card')).toHaveLength(1);
			expect(root.getAttribute('data-dse-error-stage')).toBe('schema');
			expect(root.textContent).toContain('validate boom');
			expect(root.querySelector('.label-content')).toBeNull(); // not half-mounted
		});

		test('schema-invalid input -> ONE error card, stage "schema", path: message list', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			await pipeline.run(labelDef(), 'nope: 1', host); // missing required "label"

			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.querySelectorAll('.dse-error-card')).toHaveLength(1);
			expect(root.getAttribute('data-dse-error-stage')).toBe('schema');
			const items = Array.from(root.querySelectorAll('li')).map((li) => li.textContent);
			expect(items.length).toBeGreaterThan(0);
			expect(items[0]).toMatch(/:/); // "path: message" shape
			expect(root.querySelector('.label-content')).toBeNull(); // not half-mounted
		});

		test('createView throws -> ONE error card, stage "render"', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			const def = labelDef({
				createView: () => {
					throw new Error('createView boom');
				},
			});

			await pipeline.run(def, 'label: x', host);

			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.querySelectorAll('.dse-error-card')).toHaveLength(1);
			expect(root.getAttribute('data-dse-error-stage')).toBe('render');
			expect(root.textContent).toContain('createView boom');
			expect(host.addChild).not.toHaveBeenCalled();
		});

		test('onMount throws after building partial DOM -> ONE error card, root is NOT half-mounted', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			class PartialThenThrowView extends ElementView<LabelModel> {
				protected onMount(root: HTMLElement): void {
					root.createEl('div', { cls: 'partial-content', text: 'half built' });
					throw new Error('onMount boom');
				}
			}
			const def = labelDef({ createView: (cx) => new PartialThenThrowView(cx) });

			await pipeline.run(def, 'label: x', host);

			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.querySelectorAll('.dse-error-card')).toHaveLength(1);
			expect(root.querySelector('.partial-content')).toBeNull(); // partial DOM was cleared
			expect(root.getAttribute('data-dse-error-stage')).toBe('render');
			expect(root.textContent).toContain('onMount boom');
		});

		test('a rejected onMount (async) is caught by the same single boundary -> stage "render"', async () => {
			const { deps } = makeDeps();
			const pipeline = new ElementPipeline(deps);
			const host = makeHost();

			class AsyncThrowingView extends ElementView<LabelModel> {
				protected async onMount(): Promise<void> {
					await Promise.resolve();
					throw new Error('async onMount boom');
				}
			}
			const def = labelDef({ createView: (cx) => new AsyncThrowingView(cx) });

			await pipeline.run(def, 'label: x', host);

			const root = host.containerEl.firstElementChild as HTMLElement;
			expect(root.querySelectorAll('.dse-error-card')).toHaveLength(1);
			expect(root.getAttribute('data-dse-error-stage')).toBe('render');
			expect(root.textContent).toContain('async onMount boom');
		});
	});
});

describe('T-9 (Plan 02): renderErrorCard (F1 §3.8)', () => {
	test('renders element name + stage + message for an ElementStageError-tagged Error', () => {
		const root = document.createElement('div');

		renderErrorCard(root, { id: 'thing-x', name: 'Thing X' }, new ElementStageError('render', new Error('kaboom')));

		expect(root.querySelectorAll('.dse-error-card')).toHaveLength(1);
		expect(root.getAttribute('data-dse-error-stage')).toBe('render');
		expect(root.textContent).toContain('Thing X');
		expect(root.textContent).toContain('kaboom');
	});

	test('an untagged plain Error defaults to stage "render"', () => {
		const root = document.createElement('div');

		renderErrorCard(root, { id: 'thing-x', name: 'Thing X' }, new Error('plain failure'));

		expect(root.getAttribute('data-dse-error-stage')).toBe('render');
		expect(root.textContent).toContain('plain failure');
	});

	test('a ValidationResult renders stage "schema" and one path: message <li> per error', () => {
		const root = document.createElement('div');
		const validationResult = {
			valid: false,
			errors: [
				{ message: 'must be string', path: 'label' },
				{ message: 'is required', path: 'name' },
			],
		};

		renderErrorCard(root, { id: 'thing-x', name: 'Thing X' }, validationResult);

		expect(root.getAttribute('data-dse-error-stage')).toBe('schema');
		const items = Array.from(root.querySelectorAll('li')).map((li) => li.textContent);
		expect(items).toEqual(['label: must be string', 'name: is required']);
	});

	test('clears any pre-existing root content before rendering (idempotent, never stacks)', () => {
		const root = document.createElement('div');
		root.createEl('div', { cls: 'stale', text: 'leftover' });

		renderErrorCard(root, { id: 'thing-x', name: 'Thing X' }, new Error('boom'));

		expect(root.querySelector('.stale')).toBeNull();
		expect(root.querySelectorAll('.dse-error-card')).toHaveLength(1);
	});

	test('built with createEl, not innerHTML (a "<script>"-laced message is text, not markup)', () => {
		const root = document.createElement('div');

		renderErrorCard(root, { id: 'thing-x', name: 'Thing X' }, new Error('<script>evil()</script>'));

		expect(root.querySelector('script')).toBeNull();
		expect(root.textContent).toContain('<script>evil()</script>');
	});
});
