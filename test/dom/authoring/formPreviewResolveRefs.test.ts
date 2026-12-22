// GH #296 (SC-729): the Edit form's preview runs the element's own reference lookup (`def.resolveRefs`) between parse and mount,
// as the live card does, so a creature whose name and Stamina come from its `statblock:` previews with them.
import { openFormEditor } from '../../../src/authoring/FormModal';
import { createValidationService } from '../../../src/framework/validation';
import type { ElementDefinition } from '../../../src/framework/registry';
import { ElementStageError } from '../../../src/framework/errorCard';
import { App, Component } from '../../mocks/obsidian';

/** Lets every pending promise chain run (a macrotask turn, not a count of microtask hops). */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const REFS = { marker: 'the render context refs' };

function makeCx() {
	return {
		app: new App(),
		host: {
			mode: 'reading', sourcePath: 'N.md', containerEl: document.createElement('div'), canPersist: true,
			addChild: <T,>(c: T) => c, getBlockInfo: () => null, blockKey: () => 'k', replaceSource: async () => true,
		},
		prefs: { descriptors: () => [] },
		refs: REFS,
	} as never;
}

function owner(): any {
	const o = new Component();
	o.load();
	return o;
}

/** An element whose resolveRefs fills `name` from a "statblock", recording what the preview mounted. */
function refDef(resolveRefs: (model: Record<string, unknown>, refs: unknown) => Promise<Record<string, unknown>>) {
	const mounted: Record<string, unknown>[] = [];
	const def = {
		id: 'r', name: 'R', aliases: ['ds-r'], shape: 'static',
		parse: (d: Record<string, unknown>) => ({ ...d }),
		resolveRefs,
		createView: () => ({ mount: async (_el: HTMLElement, model: Record<string, unknown>) => { mounted.push(model); }, load: () => {}, unload: () => {} } as never),
	} as unknown as ElementDefinition;
	return { def, mounted };
}

afterEach(() => {
	document.body.innerHTML = '';
});

describe('GH #296: the form preview runs resolveRefs', () => {
	test('the preview mounts the RESOLVED model, and resolveRefs gets the render context\'s refs', async () => {
		const seen: unknown[] = [];
		const { def, mounted } = refDef(async (model, refs) => {
			seen.push(refs);
			return { ...model, name: 'Hobgoblin Recruit' };
		});
		const modal = openFormEditor(owner(), makeCx(), def, 'statblock: "[[Hobgoblin Recruit]]"', createValidationService());
		await flush();
		expect(mounted[mounted.length - 1]).toEqual({ statblock: '[[Hobgoblin Recruit]]', name: 'Hobgoblin Recruit' });
		expect(seen[seen.length - 1]).toBe(REFS);
		modal.close();
	});

	test('a lookup that fails shows the error card in the preview, staged as a reference error, and mounts nothing', async () => {
		const { def, mounted } = refDef(async () => {
			throw new Error('Could not find statblock "[[Nobody]]"');
		});
		const modal = openFormEditor(owner(), makeCx(), def, 'statblock: "[[Nobody]]"', createValidationService());
		await flush();
		const preview = modal.body.querySelector('.dse-form__preview') as HTMLElement;
		expect(mounted).toEqual([]);
		expect(preview.textContent).toContain('Could not find statblock "[[Nobody]]"');
		expect(preview.querySelector('.dse-form__preview-slot')!.getAttribute('data-dse-error-stage')).toBe('reference');
		expect(preview.hasAttribute('data-dse-readonly')).toBe(false);
		modal.close();
	});

	test('a lookup that finishes after a newer render was started mounts nothing into the old slot', async () => {
		let release!: () => void;
		const gate = new Promise<void>((r) => { release = r; });
		let calls = 0;
		const { def, mounted } = refDef(async (model) => {
			const call = ++calls;
			if (call === 1) await gate; // the first render's lookup is slow
			return { ...model, call };
		});
		const modal = openFormEditor(owner(), makeCx(), def, 'statblock: a', createValidationService());
		await flush();
		expect(calls).toBe(1); // the first lookup is running, held at the gate
		(modal as unknown as { renderPreview(): void }).renderPreview(); // a newer render (a keystroke) meanwhile
		await flush();
		release();
		await flush();
		expect(mounted).toEqual([{ statblock: 'a', call: 2 }]); // only the newer render's lookup mounted
		modal.close();
	});

	test('a lookup that FAILS after a newer render mounted leaves the newer preview alone (no error card, badge kept)', async () => {
		let reject!: (e: Error) => void;
		const gate = new Promise<void>((_r, j) => { reject = j; });
		let calls = 0;
		const { def, mounted } = refDef(async (model) => {
			if (++calls === 1) await gate; // the first render's lookup is slow, then fails
			return model;
		});
		const modal = openFormEditor(owner(), makeCx(), def, 'statblock: a', createValidationService());
		await flush();
		(modal as unknown as { renderPreview(): void }).renderPreview(); // a newer render, whose lookup succeeds
		await flush();
		expect(mounted).toHaveLength(1);
		const preview = modal.body.querySelector('.dse-form__preview') as HTMLElement;
		expect(preview.getAttribute('data-dse-readonly')).toBe('true');
		reject(new Error('the old lookup failed'));
		await flush();
		expect(preview.querySelector('[data-dse-error-stage]')).toBeNull();
		expect(preview.getAttribute('data-dse-readonly')).toBe('true');
		modal.close();
	});

	test('a lookup still running when the form closes mounts nothing and draws nothing', async () => {
		let release!: () => void;
		const gate = new Promise<void>((r) => { release = r; });
		const { def, mounted } = refDef(async (model) => {
			await gate;
			return model;
		});
		const modal = openFormEditor(owner(), makeCx(), def, 'statblock: a', createValidationService());
		await flush();
		modal.close();
		release();
		await flush();
		expect(mounted).toEqual([]);
	});

	test('a lookup that THROWS (not an async rejection) shows the same reference error card', async () => {
		const { def, mounted } = refDef((() => {
			throw new Error('bad statblock reference');
		}) as never);
		const modal = openFormEditor(owner(), makeCx(), def, 'statblock: a', createValidationService());
		await flush();
		const slot = modal.body.querySelector('.dse-form__preview-slot')!;
		expect(mounted).toEqual([]);
		expect(slot.textContent).toContain('bad statblock reference');
		expect(slot.getAttribute('data-dse-error-stage')).toBe('reference');
		modal.close();
	});

	test('resolveRefs is called on its definition (a method that uses `this` works)', async () => {
		const mounted: unknown[] = [];
		const def = {
			id: 'm', name: 'M', aliases: ['ds-m'], shape: 'static', parse: (d: Record<string, unknown>) => ({ ...d }),
			suffix: ' (resolved)',
			async resolveRefs(this: { suffix: string }, model: Record<string, unknown>) {
				return { ...model, name: `${String(model.name)}${this.suffix}` };
			},
			createView: () => ({ mount: async (_el: HTMLElement, m: unknown) => { mounted.push(m); }, load: () => {}, unload: () => {} } as never),
		} as unknown as ElementDefinition;
		const modal = openFormEditor(owner(), makeCx(), def, 'name: Goblin', createValidationService());
		await flush();
		expect(mounted).toEqual([{ name: 'Goblin (resolved)' }]);
		modal.close();
	});

	test('while a lookup runs the preview has no "Read-only" badge; it is set as the mount starts', async () => {
		let release!: () => void;
		const gate = new Promise<void>((r) => { release = r; });
		const { def, mounted } = refDef(async (model) => {
			await gate;
			return model;
		});
		const modal = openFormEditor(owner(), makeCx(), def, 'statblock: a', createValidationService());
		await flush();
		const preview = modal.body.querySelector('.dse-form__preview') as HTMLElement;
		expect(preview.hasAttribute('data-dse-readonly')).toBe(false);
		release();
		await flush();
		expect(mounted).toHaveLength(1);
		expect(preview.getAttribute('data-dse-readonly')).toBe('true');
		modal.close();
	});

	test('a lookup does not change the form\'s checked data (it fills a copy)', async () => {
		const seen: unknown[] = [];
		const { def, mounted } = refDef(async (model) => {
			seen.push(model);
			model.name = 'filled by the lookup';
			// a nested container too, as the initiative tracker fills each creature: a shallow copy would let this through
			(model.creature as Record<string, unknown>).name = 'Hobgoblin Recruit';
			return model;
		});
		// parse hands back its input, as the initiative tracker's does, so the lookup would write into what it was given
		(def as unknown as { parse: (d: unknown) => unknown }).parse = (d) => d;
		// a schema, so the form is the field form and the preview parses `checked`
		(def as unknown as { schema: string }).schema =
			'type: object\nproperties:\n  statblock: { type: string }\n  name: { type: string }\n  creature: { type: object }\n';
		const modal = openFormEditor(owner(), makeCx(), def, 'statblock: a\ncreature: { statblock: b }', createValidationService());
		await flush();
		expect((modal as unknown as { rawMode: boolean }).rawMode).toBe(false);
		const checked = (modal as unknown as { checked: Record<string, unknown> }).checked;
		expect(seen.length).toBeGreaterThan(0); // the lookup ran, so an unchanged `checked` means it filled a copy
		expect(seen[0]).not.toBe(checked);
		expect(checked).toEqual({ statblock: 'a', creature: { statblock: 'b' } });
		// and the lookup finished on its copy: the mounted model has both fills (a copy that lost `creature` would throw)
		expect(mounted[mounted.length - 1]).toEqual({ statblock: 'a', name: 'filled by the lookup', creature: { statblock: 'b', name: 'Hobgoblin Recruit' } });
		modal.close();
	});

	test('a mount that rejects after a good lookup keeps its own (render) stage', async () => {
		const def = {
			id: 'q', name: 'Q', aliases: ['ds-q'], shape: 'static', parse: (d: Record<string, unknown>) => ({ ...d }),
			resolveRefs: async (m: unknown) => m,
			createView: () => ({ mount: async () => { throw new Error('cannot draw'); }, load: () => {}, unload: () => {} } as never),
		} as unknown as ElementDefinition;
		const modal = openFormEditor(owner(), makeCx(), def, 'a: 1', createValidationService());
		await flush();
		const slot = modal.body.querySelector('.dse-form__preview-slot')!;
		expect(slot.textContent).toContain('cannot draw');
		expect(slot.getAttribute('data-dse-error-stage')).toBe('render');
		modal.close();
	});

	test('a lookup that rejects with a staged error keeps that stage', async () => {
		const { def } = refDef(async () => {
			throw new ElementStageError('parse', new Error('bad body'));
		});
		const modal = openFormEditor(owner(), makeCx(), def, 'a: 1', createValidationService());
		await flush();
		expect(modal.body.querySelector('.dse-form__preview-slot')!.getAttribute('data-dse-error-stage')).toBe('parse');
		modal.close();
	});

	test('no resolveRefs: a mount that throws before returning its promise still draws the error card', async () => {
		const def = {
			id: 's', name: 'S', aliases: ['ds-s'], shape: 'static', parse: (d: Record<string, unknown>) => ({ ...d }),
			createView: () => ({ mount: () => { throw new Error('threw at once'); }, load: () => {}, unload: () => {} } as never),
		} as unknown as ElementDefinition;
		const modal = openFormEditor(owner(), makeCx(), def, 'a: 1', createValidationService());
		await flush();
		expect(modal.body.querySelector('.dse-form__preview-slot')!.textContent).toContain('threw at once');
		modal.close();
	});

	test('the raw YAML box (no schema): the lookup gets the model parsed from the box, and the resolved model is mounted', async () => {
		const seen: unknown[] = [];
		const { def, mounted } = refDef(async (model) => {
			seen.push({ ...model });
			return { ...model, name: 'Hobgoblin Recruit' };
		});
		const modal = openFormEditor(owner(), makeCx(), def, 'statblock: a', createValidationService());
		await flush();
		const internals = modal as unknown as { rawMode: boolean; rawText: string; revalidate(): void };
		expect(internals.rawMode).toBe(true);
		internals.rawText = 'statblock: b';
		internals.revalidate();
		await flush();
		expect(seen[seen.length - 1]).toEqual({ statblock: 'b' });
		expect(mounted[mounted.length - 1]).toEqual({ statblock: 'b', name: 'Hobgoblin Recruit' });
		modal.close();
	});

	test('no resolveRefs: a view whose mount returns no promise draws no error card', async () => {
		const def = {
			id: 'p', name: 'P', aliases: ['ds-p'], shape: 'static', parse: (d: Record<string, unknown>) => ({ ...d }),
			createView: () => ({ mount: (el: HTMLElement) => { el.createDiv({ text: 'drawn' }); }, load: () => {}, unload: () => {} } as never),
		} as unknown as ElementDefinition;
		const modal = openFormEditor(owner(), makeCx(), def, 'name: Goblin', createValidationService());
		await flush();
		const preview = modal.body.querySelector('.dse-form__preview') as HTMLElement;
		expect(preview.textContent).toContain('drawn');
		expect(preview.querySelector('[data-dse-error-stage]')).toBeNull();
		modal.close();
	});

	test('an element with no resolveRefs mounts the parsed model as before', async () => {
		const mounted: unknown[] = [];
		const def = {
			id: 'p', name: 'P', aliases: ['ds-p'], shape: 'static', parse: (d: Record<string, unknown>) => ({ ...d }),
			createView: () => ({ mount: async (_el: HTMLElement, m: unknown) => { mounted.push(m); }, load: () => {}, unload: () => {} } as never),
		} as unknown as ElementDefinition;
		const modal = openFormEditor(owner(), makeCx(), def, 'name: Goblin', createValidationService());
		expect(mounted[mounted.length - 1]).toEqual({ name: 'Goblin' }); // at once: with no lookup the mount starts in the same call
		await flush();
		expect(mounted[mounted.length - 1]).toEqual({ name: 'Goblin' });
		modal.close();
	});
});
