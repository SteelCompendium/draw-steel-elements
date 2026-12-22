// SC-186 — ConditionsModal (Option D "active list" manager): the single modal that
// replaces the retired two-modal AddConditionsModal/CustomizeConditionModal flow. Pins
// DOM shape, add via the real combobox (known + custom), delete, the inline row editor
// writing duration/color/effect, the duration-round-trip regression (the old
// Customize-clobber bug), the fallback glyph for unregistered keys, badge rendering, and
// the SC-186 fix-round findings (HIGH-1/2, MED-1/2/3/4, LOW-3/4) and the micro-round
// residuals (LOW-A/B/D + the HIGH-1 scrollIntoView nicety) — see ConditionsModal.ts's
// file header for the causal explanation of each.
import * as fs from 'fs';
import * as path from 'path';
import { ConditionsModal } from '@views/ConditionsModal';
import type { Condition, ConditionHolder } from '@drawSteelAdmonition/EncounterData';
import { ConditionManager } from '@utils/Conditions';
import { openManagedModal } from '@/framework/kit';
import { App, Component } from '../../mocks/obsidian';
import { styleGuardFindings } from '../kit/styleGuard';
import { attachObsidianKeymap, pressEscape } from '../_obsidianKeymap';
import { consumeEscapeAt } from '../../../src/framework/kit/escapeConsumer';

function makeModal(conditions: (string | Condition)[] = [], onChange = jest.fn()) {
	const holder: ConditionHolder = { conditions };
	const modal = new ConditionsModal(new App() as any, holder, new ConditionManager(), onChange);
	modal.open();
	const container = (modal as any).containerEl as HTMLElement;
	return { modal, holder, onChange, container };
}

function rows(container: HTMLElement): HTMLElement[] {
	return Array.from(container.querySelectorAll<HTMLElement>('.dse-condal__row'));
}

function rowByName(container: HTMLElement, name: string): HTMLElement {
	const row = rows(container).find((r) => r.querySelector('.dse-condal__name')?.textContent === name);
	if (!row) throw new Error(`no .dse-condal__row for "${name}"`);
	return row;
}

function openEditor(container: HTMLElement, name: string): void {
	(rowByName(container, name).querySelector(`button[aria-label="Customize ${name}"]`) as HTMLElement).click();
}

function editorOf(container: HTMLElement): HTMLElement {
	return container.querySelector('.dse-condal__editor') as HTMLElement;
}

function footerBtn(container: HTMLElement, label: string): HTMLButtonElement {
	const el = container.querySelector<HTMLButtonElement>(`.dse-modal__footer button[aria-label="${label}"]`);
	if (!el) throw new Error(`no footer button [aria-label="${label}"]`);
	return el;
}

function openCombobox(container: HTMLElement): HTMLInputElement {
	(container.querySelector('button[aria-label="Add condition"]') as HTMLElement).click();
	return container.querySelector('.dse-condal__input') as HTMLInputElement;
}

function typeQuery(input: HTMLInputElement, text: string): void {
	input.value = text;
	input.dispatchEvent(new Event('input'));
}

function pressKey(input: HTMLInputElement, key: string): void {
	input.dispatchEvent(new KeyboardEvent('keydown', { key }));
}

/** SC-186 fix-round HIGH-2: picks are bound to `mousedown` (not `click`) so a real
 *  browser's focus-shift-on-mousedown-away-from-input can never race the pick. Tests
 *  must dispatch the same event the production affordance uses. */
function mousedownPick(item: HTMLElement): void {
	item.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
}

afterEach(() => {
	document.body.innerHTML = '';
});

describe('SC-186: ConditionsModal — DOM shape', () => {
	test('is a kit DseModal: .dse-modal, "Conditions" title, the width class, list + addwrap in the body', () => {
		const { container } = makeModal();
		expect(container.classList.contains('dse-modal')).toBe(true);
		expect(container.classList.contains('dse-condal-modal')).toBe(true);
		const titleEl = container.querySelector('.dse-modal__title') as HTMLElement;
		expect(titleEl.textContent).toBe('Conditions');
		expect(container.getAttribute('aria-labelledby')).toBe(titleEl.id);
		expect(container.querySelector('.dse-modal__body .dse-condal__list')).not.toBeNull();
		expect(container.querySelector('.dse-modal__body .dse-condal__addwrap')).not.toBeNull();
	});

	test('#240: an owner name puts who the conditions belong to in the title; a blank one is no name', () => {
		const app = new App() as any;
		const titleFor = (ownerName?: string): string | null => {
			const modal = new ConditionsModal(app, { conditions: [] }, new ConditionManager(), jest.fn(), ownerName);
			modal.open();
			try {
				return ((modal as any).containerEl.querySelector('.dse-modal__title') as HTMLElement).textContent;
			} finally {
				modal.close();
			}
		};
		expect(titleFor('Ogre #2')).toBe('Ogre #2 - Conditions');
		expect(titleFor('  ')).toBe('Conditions');
		expect(titleFor()).toBe('Conditions');
	});

	test('the list is role="list" with an accessible label; each row is role="listitem"', () => {
		const { container } = makeModal(['bleeding', 'slowed']);
		const list = container.querySelector('.dse-condal__list') as HTMLElement;
		expect(list.getAttribute('role')).toBe('list');
		expect(list.getAttribute('aria-label')).toBe('Active conditions');
		expect(rows(container)).toHaveLength(2);
		rows(container).forEach((r) => expect(r.getAttribute('role')).toBe('listitem'));
	});

	test('footer: a single accent "Done" button — no Cancel, no staged-count label', () => {
		const { container } = makeModal(['bleeding']);
		const done = footerBtn(container, 'Done');
		expect(done.classList.contains('dse-btn--accent')).toBe(true);
		expect(container.querySelectorAll('.dse-modal__footer button')).toHaveLength(1);
	});

	test('an empty holder renders zero rows and the bare "+ Add condition" button', () => {
		const { container } = makeModal([]);
		expect(rows(container)).toHaveLength(0);
		expect(container.querySelector('button[aria-label="Add condition"]')).not.toBeNull();
		expect(container.querySelector('.dse-condal__combobox')).toBeNull();
	});

	test('bare-string entries normalize to {key} rows just like object entries', () => {
		const { container } = makeModal(['bleeding']);
		expect(rowByName(container, 'Bleeding')).toBeDefined();
	});
});

describe('SC-186: each row — glyph, name, badges, cog + delete', () => {
	test('a known condition: registry icon/name, no CUSTOM tag', () => {
		const { container } = makeModal(['bleeding']);
		const row = rowByName(container, 'Bleeding');
		expect(row.querySelector('.dse-condal__glyph')?.getAttribute('data-icon')).toBe('droplet');
		expect(row.querySelector('.dse-condal__tag')).toBeNull();
		expect(row.querySelector('button[aria-label="Customize Bleeding"]')).not.toBeNull();
		expect(row.querySelector('button[aria-label="Remove Bleeding"]')).not.toBeNull();
	});

	test('SC-186: an unregistered (custom) key falls back to the generic glyph + title case + a dashed CUSTOM tag', () => {
		const { container } = makeModal([{ key: 'hexed' }]);
		const row = rowByName(container, 'Hexed');
		expect(row.querySelector('.dse-condal__glyph')?.getAttribute('data-icon')).toBe('circle-dashed');
		expect(row.querySelector('.dse-condal__tag')?.textContent).toBe('custom');
	});

	test('duration badge renders from the first-class `duration` field', () => {
		const { container } = makeModal([{ key: 'bleeding', duration: 'save-ends' }]);
		const row = rowByName(container, 'Bleeding');
		expect(row.querySelector('.dse-condal__dur')?.textContent).toBe('Save Ends');
	});

	test('duration badge falls back to the legacy effect-string parse when `duration` is absent', () => {
		const { container } = makeModal([{ key: 'slowed', effect: 'EoT' }]);
		const row = rowByName(container, 'Slowed');
		expect(row.querySelector('.dse-condal__dur')?.textContent).toBe('EoT');
	});

	test('no duration -> no duration badge', () => {
		const { container } = makeModal(['restrained']);
		expect(rowByName(container, 'Restrained').querySelector('.dse-condal__dur')).toBeNull();
	});

	test('the color rides the VALIDATED --dse-condition-color property, never el.style.color', () => {
		const { container } = makeModal([{ key: 'bleeding', color: '#ff0000' }]);
		const glyph = rowByName(container, 'Bleeding').querySelector('.dse-condal__glyph') as HTMLElement;
		expect(glyph.style.getPropertyValue('--dse-condition-color')).toBe('#ff0000');
		expect(glyph.style.color).toBe('');
	});

	test('delete removes the row and applies live (onChange fires with the remaining list)', () => {
		const onChange = jest.fn();
		const { container, holder } = makeModal(['bleeding', 'slowed'], onChange);

		(rowByName(container, 'Slowed').querySelector('button[aria-label="Remove Slowed"]') as HTMLElement).click();

		expect(rows(container)).toHaveLength(1);
		expect(rowByName(container, 'Bleeding')).toBeDefined();
		expect(onChange).toHaveBeenCalledTimes(1);
		expect(onChange).toHaveBeenCalledWith([{ key: 'bleeding' }]);
		expect(holder.conditions).toEqual([{ key: 'bleeding' }]);
	});

	test('SC-186 fix-round MED-3: deleting a row focuses the row that shifted into its slot, not <body>', () => {
		const { container } = makeModal(['bleeding', 'slowed', 'restrained']);
		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Remove Bleeding"]') as HTMLElement).click();
		// "Slowed" shifted from index 1 to index 0 — its cog should be focused.
		const cog = rowByName(container, 'Slowed').querySelector('button[aria-label="Customize Slowed"]');
		expect(document.activeElement).toBe(cog);
	});

	test('SC-186 fix-round MED-3: deleting the LAST row focuses the shifted-into-place row, not the deleted one', () => {
		const { container } = makeModal(['bleeding', 'slowed']);
		(rowByName(container, 'Slowed').querySelector('button[aria-label="Remove Slowed"]') as HTMLElement).click();
		const cog = rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]');
		expect(document.activeElement).toBe(cog);
	});

	test('SC-186 fix-round MED-3: deleting the ONLY row focuses the "+ Add condition" button, not <body>', () => {
		const { container } = makeModal(['bleeding']);
		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Remove Bleeding"]') as HTMLElement).click();
		expect(document.activeElement).toBe(container.querySelector('button[aria-label="Add condition"]'));
	});
});

describe('SC-186: the inline row editor (cog) — Duration / Color / Effect', () => {
	test('the cog opens an inline editor UNDER the row (no child modal); a second click closes it', () => {
		const { container } = makeModal(['bleeding']);
		const row = rowByName(container, 'Bleeding');
		(row.querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();

		expect(document.querySelectorAll('.dse-modal')).toHaveLength(1); // no child modal
		const editor = container.querySelector('.dse-condal__editor') as HTMLElement;
		expect(editor).not.toBeNull();
		expect(rowByName(container, 'Bleeding').classList.contains('dse-condal__row--open')).toBe(true);
		expect(editor.querySelector('[aria-label="Duration"]')).not.toBeNull();
		expect(editor.querySelector('[aria-label="Color"]')).not.toBeNull();
		expect(editor.querySelector('[aria-label="Effect"]')).not.toBeNull();

		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();
		expect(container.querySelector('.dse-condal__editor')).toBeNull();
	});

	test('SC-186 fix-round MED-3: toggling the editor keeps focus on the same row\'s cog', () => {
		const { container } = makeModal(['bleeding']);
		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();
		expect(document.activeElement).toBe(
			rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]'),
		);
	});

	test('only one editor is open at a time', () => {
		const { container } = makeModal(['bleeding', 'slowed']);
		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();
		(rowByName(container, 'Slowed').querySelector('button[aria-label="Customize Slowed"]') as HTMLElement).click();
		expect(container.querySelectorAll('.dse-condal__editor')).toHaveLength(1);
		expect(rowByName(container, 'Bleeding').classList.contains('dse-condal__row--open')).toBe(false);
		expect(rowByName(container, 'Slowed').classList.contains('dse-condal__row--open')).toBe(true);
	});

	test('SC-450: every pressed picker control (icon / duration / colour / effect) carries [data-pressed] with aria-pressed, before and after a pick', () => {
		const { container } = makeModal([{ key: 'bleeding', duration: 'eot', color: '#d94a4a', effect: 'pulse', icon: 'skull' } as Condition]);
		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();
		const lockstep = () => {
			const toggles = Array.from(container.querySelectorAll<HTMLElement>('.dse-condal__editor [aria-pressed]'));
			expect(toggles.length).toBeGreaterThan(10);
			expect(toggles.some((t) => t.getAttribute('aria-pressed') === 'true')).toBe(true);
			for (const t of toggles) expect(t.hasAttribute('data-pressed')).toBe(t.getAttribute('aria-pressed') === 'true');
		};
		lockstep();
		(container.querySelector('.dse-condal__editor button[aria-label="Save Ends"]') as HTMLElement).click();
		lockstep();
		(container.querySelector('.dse-condal__editor button[aria-label="Icon: sparkles"]') as HTMLElement).click();
		lockstep();
	});

	test('picking a duration chip writes `duration` live and applies immediately', () => {
		const onChange = jest.fn();
		const { container } = makeModal(['bleeding'], onChange);
		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();

		const editor = container.querySelector('.dse-condal__editor') as HTMLElement;
		(editor.querySelector('button[aria-label="Save Ends"]') as HTMLElement).click();

		expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding', duration: 'save-ends' }]);
		expect(rowByName(container, 'Bleeding').querySelector('.dse-condal__dur')?.textContent).toBe('Save Ends');
	});

	test('"Until removed" clears an existing first-class duration', () => {
		const onChange = jest.fn();
		const { container } = makeModal([{ key: 'bleeding', duration: 'eot' }], onChange);
		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();
		const editor = container.querySelector('.dse-condal__editor') as HTMLElement;
		(editor.querySelector('button[aria-label="Until removed"]') as HTMLElement).click();

		expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding' }]);
	});

	test('SC-186 fix-round MED-1 REGRESSION: "Until removed" against a LEGACY effect-string duration actually clears it (was a silent no-op)', () => {
		// The bug: setDuration only ever wrote `duration`, so on a condition whose ONLY
		// duration signal was the legacy `effect: "save ends"` text, clicking "Until
		// removed" wrote `duration: undefined` — a value resolveDuration() already
		// treats as "fall through to the legacy effect string" — so the badge never
		// changed and the click was invisible (while still firing a spurious write).
		const onChange = jest.fn();
		const { container } = makeModal([{ key: 'bleeding', effect: 'save ends' }], onChange);
		expect(rowByName(container, 'Bleeding').querySelector('.dse-condal__dur')?.textContent).toBe('Save Ends');

		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();
		const editor = container.querySelector('.dse-condal__editor') as HTMLElement;
		(editor.querySelector('button[aria-label="Until removed"]') as HTMLElement).click();

		expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding' }]); // effect cleared too
		expect(rowByName(container, 'Bleeding').querySelector('.dse-condal__dur')).toBeNull();
	});

	test('SC-186 micro-round LOW-A: a condition that ALREADY has a first-class duration still carries a DEAD legacy effect string, which any explicit duration write must also clear', () => {
		// The bug: setDuration's cleanup only ran when `entry.duration` STARTED
		// undefined. `{effect: 'eot', duration: 'save-ends'}` (hand-authored, or written
		// by a pre-fix build) already has a first-class `duration`, so the guard skipped
		// the legacy `effect` text entirely — picking a DIFFERENT preset (here, "End of
		// Turn") emitted `{key, effect: 'eot'}` with `duration` cleared but the dead
		// `effect: 'eot'` left behind, and resolveDuration() immediately fell back to
		// THAT the moment `duration` was gone, flipping the badge to "EoT" regardless of
		// which preset was actually clicked.
		const onChange = jest.fn();
		const { container } = makeModal([{ key: 'bleeding', effect: 'eot', duration: 'save-ends' }], onChange);
		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();
		const editor = container.querySelector('.dse-condal__editor') as HTMLElement;
		(editor.querySelector('button[aria-label="End of Turn"]') as HTMLElement).click();

		expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding', duration: 'eot' }]); // no dangling effect
		expect(rowByName(container, 'Bleeding').querySelector('.dse-condal__dur')?.textContent).toBe('EoT');
	});

	test('picking a swatch writes `color` live via the VALIDATED property', () => {
		const onChange = jest.fn();
		const { container } = makeModal(['bleeding'], onChange);
		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();
		const editor = container.querySelector('.dse-condal__editor') as HTMLElement;
		(editor.querySelector('button[aria-label="Red"]') as HTMLElement).click();

		expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding', color: '#c0392b' }]);
		const glyph = rowByName(container, 'Bleeding').querySelector('.dse-condal__glyph') as HTMLElement;
		expect(glyph.style.getPropertyValue('--dse-condition-color')).toBe('#c0392b');
	});

	test('the custom color <input type=color> change event writes `color`', () => {
		const onChange = jest.fn();
		const { container } = makeModal(['bleeding'], onChange);
		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();
		const editor = container.querySelector('.dse-condal__editor') as HTMLElement;
		const colorInput = editor.querySelector('input[type="color"]') as HTMLInputElement;
		colorInput.value = '#00ff00';
		colorInput.dispatchEvent(new Event('change'));

		expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding', color: '#00ff00' }]);
	});

	test('picking an effect chip writes `effect` live; "static" clears it', () => {
		const onChange = jest.fn();
		const { container } = makeModal(['bleeding'], onChange);
		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();
		let editor = container.querySelector('.dse-condal__editor') as HTMLElement;
		(editor.querySelector('button[aria-label="glow"]') as HTMLElement).click();
		expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding', effect: 'glow' }]);

		editor = container.querySelector('.dse-condal__editor') as HTMLElement;
		(editor.querySelector('button[aria-label="static"]') as HTMLElement).click();
		expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding' }]);
	});

	test('SC-186 REGRESSION: picking an effect on a YAML-authored duration condition MIGRATES (never clobbers) the duration', () => {
		// The bug: the old CustomizeConditionModal wrote color+effect back
		// unconditionally on Save, and its effect <select> had no duration options, so
		// opening Customize on a hand-authored `effect: "save ends"` condition and
		// hitting Save silently stripped the duration. Here, picking an EFFECT must
		// migrate the legacy duration into the first-class field, not destroy it.
		const onChange = jest.fn();
		const { container } = makeModal([{ key: 'bleeding', effect: 'save ends' }], onChange);
		expect(rowByName(container, 'Bleeding').querySelector('.dse-condal__dur')?.textContent).toBe('Save Ends');

		(rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement).click();
		const editor = container.querySelector('.dse-condal__editor') as HTMLElement;
		(editor.querySelector('button[aria-label="glow"]') as HTMLElement).click();

		expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding', duration: 'save-ends', effect: 'glow' }]);
		expect(rowByName(container, 'Bleeding').querySelector('.dse-condal__dur')?.textContent).toBe('Save Ends');
	});

	test('SC-468: picking a duration chip leaves focus on the chosen chip, rebuilt and now pressed', () => {
		const { container } = makeModal(['bleeding']);
		openEditor(container, 'Bleeding');
		const before = editorOf(container).querySelector('button[aria-label="Save Ends"]') as HTMLElement;
		before.click();
		const chip = editorOf(container).querySelector('button[aria-label="Save Ends"]') as HTMLElement;
		expect(chip).not.toBe(before); // the list was rebuilt: focus was re-placed, not retained
		expect(document.activeElement).toBe(chip);
		expect(chip.getAttribute('aria-pressed')).toBe('true');
	});

	test('SC-468: picking "Until removed" (the preset that CLEARS the duration) also focuses its own chip', () => {
		const { container } = makeModal([{ key: 'bleeding', duration: 'eot' }]);
		openEditor(container, 'Bleeding');
		(editorOf(container).querySelector('button[aria-label="Until removed"]') as HTMLElement).click();
		const chip = editorOf(container).querySelector('button[aria-label="Until removed"]') as HTMLElement;
		expect(document.activeElement).toBe(chip);
		expect(chip.getAttribute('aria-pressed')).toBe('true');
	});

	test('SC-468: picking a swatch leaves focus on the chosen swatch, rebuilt and now pressed', () => {
		const { container } = makeModal(['bleeding']);
		openEditor(container, 'Bleeding');
		const before = editorOf(container).querySelector('button[aria-label="Green"]') as HTMLElement;
		before.click();
		const swatch = editorOf(container).querySelector('button[aria-label="Green"]') as HTMLElement;
		expect(swatch).not.toBe(before);
		expect(document.activeElement).toBe(swatch);
		expect(swatch.getAttribute('aria-pressed')).toBe('true');
	});

	test('SC-582: each preset swatch is announced by its colour name alone; its tooltip keeps the name and the hex', () => {
		const { container } = makeModal(['bleeding']);
		openEditor(container, 'Bleeding');
		const swatches = Array.from(editorOf(container).querySelectorAll<HTMLElement>('[role="group"][aria-label="Color"] [data-dse-control="cond.swatch"]'));
		expect(swatches.map((s) => s.getAttribute('aria-label'))).toEqual(['Red', 'Amber', 'Green', 'Blue', 'Purple']);
		expect(swatches.map((s) => s.getAttribute('title'))).toEqual([
			'Red (#c0392b)', 'Amber (#b9770e)', 'Green (#1e8449)', 'Blue (#2874a6)', 'Purple (#7d3c98)',
		]);
	});

	test('SC-582: after a swatch click the focus is on the rebuilt swatch, found and announced by its colour name', () => {
		const { container } = makeModal(['bleeding']);
		openEditor(container, 'Bleeding');
		(editorOf(container).querySelector('[role="group"][aria-label="Color"] button[aria-label="Amber"]') as HTMLElement).click();
		const focused = document.activeElement as HTMLElement;
		expect(focused.getAttribute('aria-label')).toBe('Amber');
		expect(focused.getAttribute('title')).toBe('Amber (#b9770e)');
		expect(focused.getAttribute('aria-pressed')).toBe('true');
	});

	test('SC-468: a custom (non-preset) color keeps focus on the custom color input, not the cog', () => {
		const { container } = makeModal(['bleeding']);
		openEditor(container, 'Bleeding');
		const input = editorOf(container).querySelector('input[type="color"]') as HTMLInputElement;
		input.value = '#00ff00';
		input.dispatchEvent(new Event('change'));
		const rebuilt = editorOf(container).querySelector('input[type="color"]') as HTMLInputElement;
		expect(rebuilt).not.toBe(input);
		expect(rebuilt.value).toBe('#00ff00');
		expect(document.activeElement).toBe(rebuilt);
	});

	test('SC-468: picking an effect chip leaves focus on the chosen chip, rebuilt and now pressed', () => {
		const { container } = makeModal(['bleeding']);
		openEditor(container, 'Bleeding');
		const before = editorOf(container).querySelector('button[aria-label="glow"]') as HTMLElement;
		before.click();
		const chip = editorOf(container).querySelector('button[aria-label="glow"]') as HTMLElement;
		expect(chip).not.toBe(before);
		expect(document.activeElement).toBe(chip);
		expect(chip.getAttribute('aria-pressed')).toBe('true');
	});

	test('SC-468: picking the "static" effect chip (the preset that CLEARS the effect) focuses its own chip in the Effect group', () => {
		const { container } = makeModal(['bleeding']);
		openEditor(container, 'Bleeding');
		(editorOf(container).querySelector('button[aria-label="static"]') as HTMLElement).click();
		const active = document.activeElement as HTMLElement;
		expect(active.closest('[role="group"]')?.getAttribute('aria-label')).toBe('Effect');
	});

	test('SC-468 fallback: when the picked option is not in the re-rendered row (editor closed), focus falls back to the row\'s cog', () => {
		const { modal, container } = makeModal(['bleeding']);
		// No editor open: nothing to find, so the setters must land on the cog, never <body>.
		(modal as any).setColor(0, '#1e8449');
		expect(document.activeElement).toBe(
			rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]'),
		);
		(modal as any).setDuration(0, 'eot');
		expect(document.activeElement).toBe(
			rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]'),
		);
		(modal as any).setEffect(0, 'glow');
		expect(document.activeElement).toBe(
			rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]'),
		);
		// A custom (non-preset) colour has no custom input to find either: same fallback.
		(modal as any).setColor(0, '#00ff00');
		expect(document.activeElement).toBe(
			rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]'),
		);
	});

	test('SC-468: the option is looked up in row `index`\'s OWN editor, never another row\'s open editor', () => {
		const { modal, container } = makeModal(['bleeding', 'slowed']);
		openEditor(container, 'Bleeding'); // the only open editor belongs to row 0
		// A pick for row 1 must not grab row 0's identically-labelled swatch/chip/colour input.
		(modal as any).setColor(1, '#1e8449');
		expect(document.activeElement).toBe(
			rowByName(container, 'Slowed').querySelector('button[aria-label="Customize Slowed"]'),
		);
		(modal as any).setDuration(1, 'eot');
		expect(document.activeElement).toBe(
			rowByName(container, 'Slowed').querySelector('button[aria-label="Customize Slowed"]'),
		);
		(modal as any).setEffect(1, 'glow');
		expect(document.activeElement).toBe(
			rowByName(container, 'Slowed').querySelector('button[aria-label="Customize Slowed"]'),
		);
		(modal as any).setColor(1, '#00ff00');
		expect(document.activeElement).toBe(
			rowByName(container, 'Slowed').querySelector('button[aria-label="Customize Slowed"]'),
		);
	});
});

describe('SC-186: add — the real combobox (arrow keys + Enter, Escape, known + custom)', () => {
	test('"+ Add condition" swaps in a real combobox and focuses it', () => {
		const { container } = makeModal([]);
		const input = openCombobox(container);
		expect(container.querySelector('.dse-condal__add')).toBeNull();
		expect(document.activeElement).toBe(input);
	});

	test('SC-186 micro-round INFO (finishes HIGH-1): opening the combobox scrolls the dropdown into view', () => {
		// jsdom doesn't implement scrollIntoView, so this spies on the prototype (like
		// the guarded call site itself expects to find nothing in test but SOMETHING in
		// a real browser) to confirm the call happens at all, on the menu specifically.
		const spy = jest.fn();
		(HTMLElement.prototype as any).scrollIntoView = spy;
		try {
			const { container } = makeModal([]);
			openCombobox(container);
			const menu = container.querySelector('.dse-condal__menu');
			expect(spy).toHaveBeenCalledWith({ block: 'nearest' });
			expect(spy.mock.instances[spy.mock.instances.length - 1]).toBe(menu);
		} finally {
			delete (HTMLElement.prototype as any).scrollIntoView;
		}
	});

	test('SC-186 fix-round MED-4: role="combobox" is on the INPUT (not the wrapper), with aria-controls the listbox', () => {
		const { container } = makeModal([]);
		const input = openCombobox(container);
		expect(input.getAttribute('role')).toBe('combobox');
		expect(input.getAttribute('aria-haspopup')).toBe('listbox');
		expect(input.getAttribute('aria-expanded')).toBe('true');
		const menu = container.querySelector('.dse-condal__menu') as HTMLElement;
		expect(menu.id).toBeTruthy();
		expect(input.getAttribute('aria-controls')).toBe(menu.id);
		// The wrapper div carries no combobox role of its own.
		expect(container.querySelector('.dse-condal__combobox')?.getAttribute('role')).toBeNull();
	});

	test('SC-186 fix-round MED-4: aria-activedescendant tracks the highlighted option by id', () => {
		const { container } = makeModal([]);
		const input = openCombobox(container);
		typeQuery(input, 'co');
		const menu = container.querySelector('.dse-condal__menu') as HTMLElement;
		const activeItem = menu.querySelector('.dse-condal__menu-item--active') as HTMLElement;
		expect(activeItem.id).toBeTruthy();
		expect(input.getAttribute('aria-activedescendant')).toBe(activeItem.id);

		pressKey(input, 'ArrowDown');
		const newActive = menu.querySelector('.dse-condal__menu-item--active') as HTMLElement;
		expect(newActive.id).not.toBe(activeItem.id);
		expect(input.getAttribute('aria-activedescendant')).toBe(newActive.id);
	});

	test('SC-186 fix-round MED-4: the dropdown listbox never contains a role="separator" child', () => {
		const { container } = makeModal([]);
		const input = openCombobox(container);
		typeQuery(input, 'co');
		const menu = container.querySelector('.dse-condal__menu') as HTMLElement;
		expect(menu.querySelector('[role="separator"]')).toBeNull();
		Array.from(menu.children).forEach((child) => expect(child.getAttribute('role')).toBe('option'));
	});

	test('typing filters the dropdown; the first match is keyboard-highlighted', () => {
		const { container } = makeModal([]);
		const input = openCombobox(container);
		typeQuery(input, 'co');

		const menu = container.querySelector('.dse-condal__menu') as HTMLElement;
		const items = Array.from(menu.querySelectorAll('.dse-condal__menu-item'));
		const names = items.map((i) => i.querySelector('.dse-condal__menu-name')?.textContent);
		expect(names).toContain('Covered');
		expect(names).toContain('Concealed');
		expect(items[0].classList.contains('dse-condal__menu-item--active')).toBe(true);
		// Always ends with an "Add custom: <text>" row.
		const last = items[items.length - 1];
		expect(last.classList.contains('dse-condal__menu-custom')).toBe(true);
		expect(last.textContent).toContain('Add custom:');
		expect(last.textContent).toContain('co');
	});

	test('empty query shows the full catalog with no "Add custom" row', () => {
		const { container } = makeModal([]);
		const input = openCombobox(container);
		typeQuery(input, '');
		const menu = container.querySelector('.dse-condal__menu') as HTMLElement;
		expect(menu.querySelector('.dse-condal__menu-custom')).toBeNull();
		expect(menu.querySelectorAll('.dse-condal__menu-item').length).toBeGreaterThan(1);
	});

	test('ArrowDown/ArrowUp move the highlighted match; Enter picks it', () => {
		const onChange = jest.fn();
		const { container } = makeModal([], onChange);
		const input = openCombobox(container);
		typeQuery(input, 'co'); // Covered, Concealed, Unconscious(?), + custom
		pressKey(input, 'ArrowDown'); // move off Covered onto the 2nd match
		pressKey(input, 'Enter');

		expect(onChange).toHaveBeenCalledTimes(1);
		const added = onChange.mock.calls[0][0] as Condition[];
		expect(added).toHaveLength(1);
		expect(added[0].key).not.toBe('covered'); // moved past the first match
	});

	test('picking a KNOWN match adds it by registry key and keeps the combobox open, cleared, refocused', () => {
		const onChange = jest.fn();
		const { container } = makeModal([], onChange);
		const input = openCombobox(container);
		typeQuery(input, 'Bleeding');
		pressKey(input, 'Enter');

		expect(onChange).toHaveBeenCalledWith([{ key: 'bleeding' }]);
		expect(rowByName(container, 'Bleeding')).toBeDefined();
		// Still open, for rapid multi-add — the SAME input, cleared and refocused.
		const stillInput = container.querySelector('.dse-condal__input') as HTMLInputElement;
		expect(stillInput).not.toBeNull();
		expect(stillInput.value).toBe('');
		expect(document.activeElement).toBe(stillInput);
	});

	test('SC-186 fix-round HIGH-2 REGRESSION: a MOUSE pick (mousedown, not click) adds the condition', () => {
		// The bug: picks were bound to `click`. A real browser blurs the input on
		// `mousedown` even against this non-focusable `<div role="option">`, which fired
		// the (now-removed) `focusout` auto-close BEFORE the subsequent `click` could
		// ever run — a mouse pick silently did nothing. jsdom's `.click()` never
		// exercised this because it doesn't replicate that focus-shift-on-mousedown
		// behavior, so this regression test dispatches the REAL event sequence a mouse
		// produces (mousedown only — never `.click()`) against the production listener.
		const onChange = jest.fn();
		const { container } = makeModal([], onChange);
		const input = openCombobox(container);
		typeQuery(input, 'Bleeding');
		const menu = container.querySelector('.dse-condal__menu') as HTMLElement;
		const item = menu.querySelector('.dse-condal__menu-item') as HTMLElement;

		mousedownPick(item);

		expect(onChange).toHaveBeenCalledWith([{ key: 'bleeding' }]);
		expect(rowByName(container, 'Bleeding')).toBeDefined();
	});

	test('SC-186 fix-round HIGH-2 REGRESSION #2: a successful mouse pick does NOT spuriously close the combobox', () => {
		// A second, subtler instance of the same class of bug: the pick handler's own
		// re-render (renderList()/comboReset()) DETACHES the clicked item from the DOM
		// mid-bubble, so the document-level outside-close listener (which runs AFTER the
		// item's own mousedown handler, per bubble order) must not mistake "the node I
		// was dispatched from is no longer attached to addWrapEl" for "the click landed
		// outside addWrapEl" — composedPath(), not a post-hoc .contains() check, is what
		// makes that distinction correctly.
		const { container } = makeModal([]);
		const input = openCombobox(container);
		typeQuery(input, 'Bleeding');
		const menu = container.querySelector('.dse-condal__menu') as HTMLElement;
		mousedownPick(menu.querySelector('.dse-condal__menu-item') as HTMLElement);

		expect(container.querySelector('.dse-condal__combobox')).not.toBeNull(); // still open
		expect(document.activeElement).toBe(container.querySelector('.dse-condal__input'));
	});

	test('SC-186 micro-round LOW-B: a right-click (or middle-click) on a match does NOT pick it', () => {
		// The bug: `mousedown` fires for every button, so binding the pick straight to it
		// (HIGH-2's own fix) meant right-click (button 2) and middle-click (button 1)
		// both added the condition — and preventDefault() on a right-click additionally
		// suppressed the browser's own context menu. Left-click (button 0) only.
		const onChange = jest.fn();
		const { container } = makeModal([], onChange);
		const input = openCombobox(container);
		typeQuery(input, 'Bleeding');
		const menu = container.querySelector('.dse-condal__menu') as HTMLElement;
		const item = menu.querySelector('.dse-condal__menu-item') as HTMLElement;

		item.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 }));

		expect(onChange).not.toHaveBeenCalled();
		expect(rows(container)).toHaveLength(0);
	});

	test('picking the "Add custom: <text>" row adds `{ key: slug(text) }` and a CUSTOM-tagged row', () => {
		const onChange = jest.fn();
		const { container } = makeModal([], onChange);
		const input = openCombobox(container);
		typeQuery(input, 'Hexed By The Witch');
		const menu = container.querySelector('.dse-condal__menu') as HTMLElement;
		const customItem = menu.querySelector('.dse-condal__menu-custom') as HTMLElement;
		mousedownPick(customItem);

		expect(onChange).toHaveBeenCalledWith([{ key: 'hexed-by-the-witch' }]);
		const row = rowByName(container, 'Hexed By The Witch');
		expect(row.querySelector('.dse-condal__tag')?.textContent).toBe('custom');
		expect(row.querySelector('.dse-condal__glyph')?.getAttribute('data-icon')).toBe('circle-dashed');
	});

	test('SC-186 fix-round MED-2 (refined LOW-D): picking a match that ALREADY EXISTS never adds a duplicate, and leaves focus + the query in the input', () => {
		// LOW-D: the original MED-2 fix moved focus to the existing row's cog as the
		// "acknowledgment" — which yanked focus OUT of the input while the combobox
		// stayed visibly open, so further keystrokes went nowhere. The row is now
		// scrolled into view instead; focus and the typed query are left untouched.
		const onChange = jest.fn();
		const { container } = makeModal(['bleeding'], onChange);
		const input = openCombobox(container);
		typeQuery(input, 'Bleeding');
		const menu = container.querySelector('.dse-condal__menu') as HTMLElement;
		const item = Array.from(menu.querySelectorAll('.dse-condal__menu-item')).find(
			(i) => i.querySelector('.dse-condal__menu-name')?.textContent === 'Bleeding',
		) as HTMLElement;

		const existingRow = rowByName(container, 'Bleeding');
		const scrollSpy = jest.fn();
		existingRow.scrollIntoView = scrollSpy;

		mousedownPick(item);

		expect(onChange).not.toHaveBeenCalled(); // no add, no write
		expect(rows(container)).toHaveLength(1);
		expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest' });
		// Focus and the query stayed in the input — nothing was yanked away.
		expect(document.activeElement).toBe(container.querySelector('.dse-condal__input'));
		expect((container.querySelector('.dse-condal__input') as HTMLInputElement).value).toBe('Bleeding');
	});

	// SC-583: a condition key matches regardless of case (the note keeps the spelling the user wrote).
	const pickByName = (container: HTMLElement, query: string, name: string): void => {
		// (a pick keeps the dropdown open, so a second pick reuses it)
		const input = container.querySelector<HTMLInputElement>('.dse-condal__input') ?? openCombobox(container);
		typeQuery(input, query);
		const item = Array.from(container.querySelectorAll('.dse-condal__menu-item')).find(
			(i) => i.querySelector('.dse-condal__menu-name')?.textContent === name,
		) as HTMLElement;
		mousedownPick(item);
	};

	test('SC-583: a hand-written `Dazed` is the standard Dazed row (registry glyph, no CUSTOM tag)', () => {
		const { container } = makeModal([{ key: 'Dazed' }]);
		const row = rowByName(container, 'Dazed');
		expect(row.querySelector('.dse-condal__glyph')?.getAttribute('data-icon')).toBe('waves');
		expect(row.querySelector('.dse-condal__tag')).toBeNull();
	});

	test('SC-583: picking Dazed while `Dazed` is present adds nothing, writes nothing, and the entry keeps its spelling', () => {
		const onChange = jest.fn();
		const { container, holder } = makeModal([{ key: 'Dazed' }], onChange);
		pickByName(container, 'daz', 'Dazed');
		expect(onChange).not.toHaveBeenCalled();
		expect(rows(container)).toHaveLength(1);
		expect(holder.conditions).toEqual([{ key: 'Dazed' }]);
		// A later, unrelated pick writes the list with the hand-written spelling untouched.
		pickByName(container, 'Grabbed', 'Grabbed');
		expect(onChange).toHaveBeenLastCalledWith([{ key: 'Dazed' }, { key: 'grabbed' }]);
	});

	test('SC-583: a plain-string `DAZED` counts as present too', () => {
		const onChange = jest.fn();
		const { container } = makeModal(['DAZED'], onChange);
		pickByName(container, 'Dazed', 'Dazed');
		expect(onChange).not.toHaveBeenCalled();
		expect(rows(container)).toHaveLength(1);
	});

	test('SC-583: a hand-written custom `Hexed` and an added custom "hexed" are one condition', () => {
		const onChange = jest.fn();
		const { container } = makeModal([{ key: 'Hexed' }], onChange);
		pickByName(container, 'hexed', 'Add custom: "hexed"');
		expect(onChange).not.toHaveBeenCalled();
		expect(rows(container)).toHaveLength(1);
		expect(rowByName(container, 'Hexed').querySelector('.dse-condal__tag')?.textContent).toBe('custom');
	});

	test('#231: a hand-written `High Ground` is the standard High Ground row; picking High Ground adds nothing and keeps the spelling', () => {
		const onChange = jest.fn();
		const { container, holder } = makeModal([{ key: 'High Ground' }], onChange);
		const row = rowByName(container, 'High Ground');
		expect(row.querySelector('.dse-condal__glyph')?.getAttribute('data-icon')).toBe('layers');
		expect(row.querySelector('.dse-condal__tag')).toBeNull();
		pickByName(container, 'high', 'High Ground');
		expect(onChange).not.toHaveBeenCalled();
		expect(rows(container)).toHaveLength(1);
		expect(holder.conditions).toEqual([{ key: 'High Ground' }]);
	});

	test('#231: a hand-written custom `Hex Mark` and an added custom "hex mark" are one condition', () => {
		const onChange = jest.fn();
		const { container } = makeModal([{ key: 'Hex Mark' }], onChange);
		pickByName(container, 'hex mark', 'Add custom: "hex mark"');
		expect(onChange).not.toHaveBeenCalled();
		expect(rows(container)).toHaveLength(1);
	});

	test('SC-583: duration edit and removal act on the hand-written `Dazed` entry, spelling kept', () => {
		const onChange = jest.fn();
		const { container } = makeModal([{ key: 'Dazed' }, { key: 'grabbed' }], onChange);
		openEditor(container, 'Dazed');
		(editorOf(container).querySelector('button[aria-label="Save Ends"]') as HTMLElement).click();
		expect(onChange).toHaveBeenLastCalledWith([{ key: 'Dazed', duration: 'save-ends' }, { key: 'grabbed' }]);
		(rowByName(container, 'Grabbed').querySelector('button[aria-label="Remove Grabbed"]') as HTMLElement).click();
		(rowByName(container, 'Dazed').querySelector('button[aria-label="Remove Dazed"]') as HTMLElement).click();
		expect(onChange).toHaveBeenLastCalledWith([]);
	});

	test('SC-583 (existing duplicates): a note already holding `Dazed` and `dazed` opens as two standard rows, nothing merged or written; removing one leaves the other', () => {
		const onChange = jest.fn();
		const { container, holder } = makeModal([{ key: 'Dazed' }, { key: 'dazed', duration: 'eot' }], onChange);
		expect(rows(container).map((r) => r.querySelector('.dse-condal__name')?.textContent)).toEqual(['Dazed', 'Dazed']);
		expect(container.querySelector('.dse-condal__tag')).toBeNull();
		expect(onChange).not.toHaveBeenCalled();
		pickByName(container, 'Dazed', 'Dazed'); // already present: still a no-op
		expect(onChange).not.toHaveBeenCalled();
		(rows(container)[0].querySelector('button[aria-label="Remove Dazed"]') as HTMLElement).click();
		expect(onChange).toHaveBeenLastCalledWith([{ key: 'dazed', duration: 'eot' }]);
		expect(holder.conditions).toEqual([{ key: 'dazed', duration: 'eot' }]);
	});

	test('rapid multi-add: two picks in a row without reopening produce two rows', () => {
		const onChange = jest.fn();
		const { container } = makeModal([], onChange);
		const input = openCombobox(container);
		typeQuery(input, 'Bleeding');
		pressKey(input, 'Enter');
		const secondInput = container.querySelector('.dse-condal__input') as HTMLInputElement;
		typeQuery(secondInput, 'Slowed');
		pressKey(secondInput, 'Enter');

		expect(rows(container)).toHaveLength(2);
		expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding' }, { key: 'slowed' }]);
	});

	test('Escape closes the combobox back to the "+ Add condition" button, focused', () => {
		const { container } = makeModal([]);
		const input = openCombobox(container);
		pressKey(input, 'Escape');

		expect(container.querySelector('.dse-condal__combobox')).toBeNull();
		const addBtn = container.querySelector('button[aria-label="Add condition"]') as HTMLElement;
		expect(addBtn).not.toBeNull();
		expect(document.activeElement).toBe(addBtn);
	});

	// SC-431: the original LOW-4 test simulated "Obsidian's Scope" as a BUBBLE-phase listener on an
	// ancestor, which is not how Obsidian orders it: the Keymap runs the modal Scope from a window
	// CAPTURE listener, before the input's own handler, so stopPropagation() never saved the modal
	// (confirmed in real Obsidian). The stand-in keymap reproduces the real ordering.
	describe('SC-431: Escape in the add dropdown closes only the dropdown, through the modal Scope', () => {
		function openWithKeymap() {
			const made = makeModal([]);
			attachObsidianKeymap(made.modal);
			const onClose = jest.spyOn(made.modal, 'onClose');
			const input = openCombobox(made.container);
			input.focus();
			return { ...made, onClose, input };
		}

		test('the first Escape closes just the dropdown (modal open, Add condition refocused, the key swallowed)', () => {
			const { container, onClose, input, onChange } = openWithKeymap();
			const outerHandler = jest.fn();
			container.addEventListener('keydown', outerHandler);

			const notPrevented = pressEscape(input);

			expect(onClose).not.toHaveBeenCalled();
			expect(document.body.contains(container)).toBe(true);
			expect(container.querySelector('.dse-condal__combobox')).toBeNull();
			const addBtn = container.querySelector('button[aria-label="Add condition"]') as HTMLElement;
			expect(document.activeElement).toBe(addBtn);
			expect(notPrevented).toBe(false);
			expect(outerHandler).not.toHaveBeenCalled();
			expect(onChange).not.toHaveBeenCalled();
		});

		test('a second Escape (dropdown now closed) closes the modal', () => {
			const { container, onClose, input } = openWithKeymap();
			pressEscape(input);
			expect(onClose).not.toHaveBeenCalled();

			pressEscape(document.activeElement as HTMLElement);

			expect(onClose).toHaveBeenCalledTimes(1);
			expect(document.body.contains(container)).toBe(false);
		});

		test('Escape with the dropdown closed still closes the modal at once (unchanged)', () => {
			const { modal, container } = makeModal([]);
			attachObsidianKeymap(modal);
			const onClose = jest.spyOn(modal, 'onClose');
			const addBtn = container.querySelector('button[aria-label="Add condition"]') as HTMLElement;
			addBtn.focus();

			pressEscape(addBtn);

			expect(onClose).toHaveBeenCalledTimes(1);
			expect(document.body.contains(container)).toBe(false);
		});

		test('after the modal closes, the stale combobox input is no longer an Escape consumer', () => {
			const { modal, input } = openWithKeymap();
			modal.close();

			expect(consumeEscapeAt(input)).toBe(false);
		});
	});

	test('SC-186 fix-round HIGH-2: outside-close is a DOCUMENT-level mousedown/click pair, not focusout (SC-474: the close waits for the click)', () => {
		const { container } = makeModal([]);
		openCombobox(container);
		const outside = document.createElement('button');
		document.body.appendChild(outside);

		outside.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
		outside.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
		outside.dispatchEvent(new MouseEvent('click', { bubbles: true }));

		expect(container.querySelector('.dse-condal__combobox')).toBeNull();
		outside.remove();
	});

	test('a mousedown INSIDE the add control (e.g. the search icon) does not close the combobox', () => {
		const { container } = makeModal([]);
		openCombobox(container);
		const searchIcon = container.querySelector('.dse-condal__search') as HTMLElement;
		searchIcon.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
		expect(container.querySelector('.dse-condal__combobox')).not.toBeNull();
	});

	describe('SC-474: the outside-close waits for the click, so a click on a control behind the open dropdown still lands', () => {
		const press = (el: HTMLElement, type: string, init: MouseEventInit = {}) =>
			el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));

		test('a mousedown outside does NOT collapse the dropdown; the click that follows does', () => {
			const { container } = makeModal([]);
			openCombobox(container);
			const outside = document.createElement('button');
			document.body.appendChild(outside);

			press(outside, 'mousedown');
			expect(container.querySelector('.dse-condal__combobox')).not.toBeNull();
			press(outside, 'mouseup');
			expect(container.querySelector('.dse-condal__combobox')).not.toBeNull();
			press(outside, 'click');
			expect(container.querySelector('.dse-condal__combobox')).toBeNull();
			expect(container.querySelector('.dse-condal__add')).not.toBeNull();
			outside.remove();
		});

		test('a full mousedown/mouseup/click on a row\'s cog with the dropdown open runs the cog\'s handler, ends with the dropdown closed, and focus on the cog', () => {
			const { container } = makeModal(['bleeding']);
			openCombobox(container);
			const cog = rowByName(container, 'Bleeding').querySelector('button[aria-label="Customize Bleeding"]') as HTMLElement;

			press(cog, 'mousedown');
			// The layout has not moved under the pointer yet: the menu is still there when the button is released.
			expect(container.querySelector('.dse-condal__menu')).not.toBeNull();
			press(cog, 'mouseup');
			press(cog, 'click');

			expect(editorOf(container)).not.toBeNull();
			expect(container.querySelector('.dse-condal__combobox')).toBeNull();
			expect(document.activeElement).toBe(rowByName(container, 'Bleeding').querySelector('.dse-condal__act'));
		});

		test('a click on a swatch with the dropdown open writes the colour, keeps focus on the swatch, and closes the dropdown', () => {
			const { container, onChange } = makeModal(['bleeding']);
			openEditor(container, 'Bleeding');
			openCombobox(container);
			const swatch = editorOf(container).querySelector('.dse-swatch[aria-label="Green"]') as HTMLElement;

			press(swatch, 'mousedown');
			press(swatch, 'mouseup');
			press(swatch, 'click');

			expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding', color: '#1e8449' }]);
			expect(container.querySelector('.dse-condal__combobox')).toBeNull();
			expect(document.activeElement?.getAttribute('aria-label')).toBe('Green');
		});

		// A real browser focuses a focusable pressed element in the mousedown's DEFAULT action, i.e. before the
		// click; jsdom does not, so these tests focus the target between mousedown and click themselves.
		test('SC-474 r1: clicking the icon search with the dropdown open closes the dropdown but leaves focus in the search field', () => {
			const { container } = makeModal(['bleeding']);
			openEditor(container, 'Bleeding');
			openCombobox(container);
			const search = editorOf(container).querySelector('.dse-cond-icons__search') as HTMLInputElement;

			press(search, 'mousedown');
			search.focus();
			press(search, 'mouseup');
			press(search, 'click');

			expect(container.querySelector('.dse-condal__combobox')).toBeNull();
			expect(document.activeElement).toBe(search);
		});

		test('SC-474 r1: clicking the custom colour input with the dropdown open closes the dropdown but leaves focus on it', () => {
			const { container } = makeModal(['bleeding']);
			openEditor(container, 'Bleeding');
			openCombobox(container);
			const colour = editorOf(container).querySelector('.dse-swatch--custom input') as HTMLInputElement;

			press(colour, 'mousedown');
			colour.focus();
			press(colour, 'mouseup');
			press(colour, 'click');

			expect(container.querySelector('.dse-condal__combobox')).toBeNull();
			expect(document.activeElement).toBe(colour);
		});

		test('SC-474 r1: a click-away onto non-focusable space (focus left on <body>) still lands focus on "+ Add condition"', () => {
			const { container } = makeModal([]);
			const input = openCombobox(container);
			const outside = document.createElement('div');
			document.body.appendChild(outside);

			press(outside, 'mousedown');
			input.blur(); // what the browser does to the input when the press lands on non-focusable space
			expect(document.activeElement).toBe(document.body);
			press(outside, 'mouseup');
			press(outside, 'click');

			expect(container.querySelector('.dse-condal__combobox')).toBeNull();
			expect(document.activeElement).toBe(container.querySelector('.dse-condal__add'));
			outside.remove();
		});

		test('a mousedown INSIDE the dropdown never closes it, even after the click', () => {
			const { container } = makeModal([]);
			const input = openCombobox(container);

			press(input, 'mousedown');
			press(input, 'mouseup');
			press(input, 'click');

			expect(container.querySelector('.dse-condal__combobox')).not.toBeNull();
		});

		test('a right-click outside still closes the dropdown at once (no click follows it)', () => {
			const { container } = makeModal([]);
			openCombobox(container);
			const outside = document.createElement('button');
			document.body.appendChild(outside);

			press(outside, 'mousedown', { button: 2 });

			expect(container.querySelector('.dse-condal__combobox')).toBeNull();
			outside.remove();
		});

		test('a drag that starts outside and ends with no click (mouseup elsewhere) still closes the dropdown, once the release settles', () => {
			jest.useFakeTimers();
			try {
				const { container } = makeModal([]);
				openCombobox(container);
				const outside = document.createElement('button');
				document.body.appendChild(outside);

				press(outside, 'mousedown');
				press(document.body, 'mouseup');
				expect(container.querySelector('.dse-condal__combobox')).not.toBeNull();
				jest.runOnlyPendingTimers();

				expect(container.querySelector('.dse-condal__combobox')).toBeNull();
				outside.remove();
			} finally {
				jest.useRealTimers();
			}
		});

		test('a mousedown outside on a later, separate gesture does not carry a stale pending close over an inside click', () => {
			const { container } = makeModal([]);
			const input = openCombobox(container);
			const outside = document.createElement('button');
			document.body.appendChild(outside);

			press(outside, 'mousedown'); // pending, but the gesture is abandoned (no mouseup/click reaches us)
			press(input, 'mousedown'); // a new gesture starts INSIDE the add control: the pending close is dropped
			press(input, 'mouseup');
			press(input, 'click');

			expect(container.querySelector('.dse-condal__combobox')).not.toBeNull();
			outside.remove();
		});
	});

	test('blank/punctuation-only custom text is a no-op (never adds an empty-key condition)', () => {
		const onChange = jest.fn();
		const { container } = makeModal([], onChange);
		const input = openCombobox(container);
		typeQuery(input, '???');
		const menu = container.querySelector('.dse-condal__menu') as HTMLElement;
		mousedownPick(menu.querySelector('.dse-condal__menu-custom') as HTMLElement);

		expect(onChange).not.toHaveBeenCalled();
		expect(rows(container)).toHaveLength(0);
	});
});

describe('SC-186: managed lifecycle + hygiene', () => {
	test('openManagedModal: owner unload auto-closes the modal (F1 §4.5)', () => {
		// SC-337: Component.unload is now a guarded no-op on a never-loaded component
		// (matching Obsidian 1.14.2) — a real owner is always loaded by its parent by
		// the time it opens a modal, so a loaded owner is the faithful fixture.
		const owner = new Component();
		owner.load();
		const onChange = jest.fn();
		const modal = openManagedModal(
			owner as any,
			() => new ConditionsModal(new App() as any, { conditions: [] }, new ConditionManager(), onChange),
		);
		const container = (modal as any).containerEl as HTMLElement;
		owner.unload();
		expect(document.body.contains(container)).toBe(false);
		expect(onChange).not.toHaveBeenCalled();
	});

	test('Done just closes — it fires no additional onChange (add/delete already applied live)', () => {
		const onChange = jest.fn();
		const { container } = makeModal(['bleeding'], onChange);
		footerBtn(container, 'Done').click();
		expect(onChange).not.toHaveBeenCalled();
		expect(document.body.contains(container)).toBe(false);
	});

	test('source hygiene: imports the kit + the shared color/duration/display helpers, passes the style guard', () => {
		const src = fs.readFileSync(path.join(__dirname, '../../../src/views/ConditionsModal.ts'), 'utf8');
		expect(src).toMatch(/from '@\/framework\/kit'/);
		expect(src).toMatch(/applyConditionColor/);
		expect(src).toMatch(/resolveDuration/);
		const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
		expect(code).not.toMatch(/\.style\.color/);
		// Two EXEMPT data lines (form-control/preset VALUES, not styling): the color
		// input's initial swatch default, and the preset swatch hex values themselves
		// (same exemption CustomizeConditionModal's own test used to carry).
		const scanned = src
			.replace(/^.*COLOR_INPUT_DEFAULT.*$/gm, '')
			.replace(/^const SWATCHES = \[[\s\S]*?^\];/m, '');
		expect(styleGuardFindings(scanned)).toEqual([]);
	});

	test('SC-186 fix-round HIGH-2 source hygiene: item picks bind mousedown (not click), with preventDefault', () => {
		const src = fs.readFileSync(path.join(__dirname, '../../../src/views/ConditionsModal.ts'), 'utf8');
		const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
		expect(code).toMatch(/registerDomEvent\(item, 'mousedown'/);
		expect(code).not.toMatch(/registerDomEvent\(item, 'click'/);
	});

	test('CSS: the retired picker/customize chrome is evicted; the new modal classes exist', () => {
		const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
		expect(sheet).not.toMatch(/\.dse-cond-list\b/);
		expect(sheet).not.toMatch(/\.dse-cond-item\b/);
		expect(sheet).not.toMatch(/\.dse-cust\b/);
		expect(sheet).not.toMatch(/\.dse-cust__preview\b/);
		expect(sheet).toMatch(/\.dse-condal-modal\s*\{/);
		expect(sheet).toMatch(/\.dse-condal__row\s*\{/);
		expect(sheet).toMatch(/\.dse-condal__editor\s*\{/);
		expect(sheet).toMatch(/\.dse-condal__combobox\s*\{/);
		expect(sheet).toMatch(/\.dse-condal__menu\s*\{/);
		expect(sheet).toMatch(/\.dse-condal__dur\s*\{/);
	});

	test('SC-186 fix-round HIGH-1: the dropdown menu is NOT position:absolute (renders in normal flow, so the modal body can scroll to it)', () => {
		const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
		const block = sheet.match(/\.dse-condal__menu\s*\{[^}]*\}/);
		expect(block).not.toBeNull();
		expect(block![0]).not.toMatch(/position:\s*absolute/);
	});

	test('CSS: every Steel visual treatment for the new classes carries the Steel scoping rule', () => {
		const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
		const steelRules = sheet.match(/\[data-dse-theme='steel'\][^{]*\.dse-(condal|optchip|swatch)[^{]*\{/g) ?? [];
		expect(steelRules.length).toBeGreaterThan(0);
		for (const rule of steelRules) {
			expect(rule).toContain(':not([data-dse-print="on"])');
		}
	});
});


describe('SC-277: per-condition icons', () => {
	test.each(['bleeding', 'hexed'])('selects, retains and resets the icon for %s without changing other fields', (key) => {
		const entry: Condition = { key, color: '#2874a6', duration: 'save-ends', effect: 'glow' };
		const { container, holder, onChange } = makeModal([entry]);
		(container.querySelector('button[aria-label^="Customize"]') as HTMLElement).click();
		const search = container.querySelector<HTMLInputElement>('[aria-label="Search condition icons"]')!;
		typeQuery(search, 'sparkles');
		(container.querySelector('button[aria-label="Icon: sparkles"]') as HTMLElement).click();
		expect(holder.conditions).toEqual([{ ...entry, icon: 'sparkles' }]);
		expect(onChange).toHaveBeenLastCalledWith([{ ...entry, icon: 'sparkles' }]);
		expect(container.querySelector('.dse-condal__glyph')?.getAttribute('data-icon')).toBe('sparkles');
		expect(search.value).toBe('sparkles');
		const reopened = makeModal(holder.conditions);
		expect(reopened.container.querySelector('.dse-condal__glyph')?.getAttribute('data-icon')).toBe('sparkles');
		(container.querySelector('button[aria-label="Use default condition icon"]') as HTMLElement).click();
		expect(holder.conditions).toEqual([entry]);
		expect(container.querySelector('.dse-condal__glyph')?.getAttribute('data-icon'))
			.toBe(key === 'bleeding' ? 'droplet' : 'circle-dashed');
	});
});

// SC-361 — the colour swatches: SELECTED = a check inside the swatch, FOCUSED = the shared kit ring.
describe('SC-361: swatch selection mark and focus ring', () => {
	const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
	const stripped = sheet.replace(/\/\*[\s\S]*?\*\//g, '');
	const ruleBody = (selector: string): string => {
		const i = stripped.indexOf(`${selector} {`);
		if (i < 0) throw new Error(`no rule "${selector}"`);
		return stripped.slice(i, stripped.indexOf('}', i));
	};
	const customOf = (container: HTMLElement) => editorOf(container).querySelector('.dse-swatch--custom') as HTMLElement;
	const customInput = (container: HTMLElement) => customOf(container).querySelector('input') as HTMLInputElement;

	test('CSS: the pressed swatch draws a check pseudo-element and no outline / box-shadow ring', () => {
		const pressed = ruleBody(".dse-swatch[aria-pressed='true']::after,\n.dse-swatch--custom[data-selected]::after");
		expect(pressed).toMatch(/content:\s*''/);
		expect(pressed).toContain('M20 6 9 17l-5-5'); // Lucide `check`
		expect(pressed).toMatch(/stroke='%23fff'/); // white stroke over a dark under-stroke
		expect(pressed).toMatch(/stroke='%23000'/);
		// No bare `.dse-swatch[aria-pressed='true']` rule is left to carry a ring.
		expect(stripped).not.toMatch(/\.dse-swatch\[aria-pressed='true'\]\s*\{/);
		expect(pressed).not.toMatch(/outline|box-shadow/);
	});

	test('CSS: the swatch is pinned against the Obsidian button host (box-shadow, font, colour, white-space)', () => {
		const anchor = ':is([data-dse-element], .dse-modal):not([data-dse-print="on"])';
		// Block B of the SC-203 host re-grounding: Obsidian's plate shadow + grey focus halo are removed.
		const flat = stripped.replace(/\s+/g, ' ');
		expect(flat).toMatch(/\.dse-optchip, \.dse-swatch \) \{ box-shadow: none; \}/);
		const pin = stripped.slice(stripped.indexOf(`${anchor} :where(.dse-swatch) {`));
		const body = pin.slice(0, pin.indexOf('}'));
		for (const decl of ['font-size: var(--dse-fs-control)', 'font-family: inherit', 'white-space: inherit', 'color: inherit']) {
			expect(body).toContain(decl);
		}
	});

	test('preset swatches keep setPressedState: aria-pressed + data-pressed, case-insensitively', () => {
		const { container } = makeModal([{ key: 'bleeding', color: '#1E8449' }]);
		openEditor(container, 'Bleeding');
		const swatches = Array.from(editorOf(container).querySelectorAll<HTMLElement>('button.dse-swatch'));
		expect(swatches.map((s) => s.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false', 'false']);
		expect(swatches[2].hasAttribute('data-pressed')).toBe(true);
		expect(swatches[0].hasAttribute('data-pressed')).toBe(false);
		expect(customOf(container).hasAttribute('data-selected')).toBe(false); // a preset is never a custom selection
	});

	test('the pipette is unmarked with no colour, and with a preset colour', () => {
		for (const color of [undefined, '#c0392b']) {
			const { container } = makeModal([{ key: 'bleeding', color }]);
			openEditor(container, 'Bleeding');
			expect(customOf(container).hasAttribute('data-selected')).toBe(false);
			expect(customOf(container).hasAttribute('aria-pressed')).toBe(false);
			expect(customInput(container).getAttribute('aria-label')).toBe('Custom condition color');
			expect(customOf(container).style.getPropertyValue('--dse-condition-color')).toBe('');
		}
	});

	test('the pipette is marked selected, filled with the colour and named, for a non-preset colour', () => {
		const { container } = makeModal([{ key: 'bleeding', color: '#00ff00' }]);
		openEditor(container, 'Bleeding');
		const custom = customOf(container);
		expect(custom.hasAttribute('data-selected')).toBe(true);
		expect(custom.hasAttribute('aria-pressed')).toBe(false); // invalid ARIA on a <label>
		expect(custom.style.getPropertyValue('--dse-condition-color')).toBe('#00ff00');
		expect(customInput(container).getAttribute('aria-label')).toBe('Custom condition color #00ff00, selected');
		expect(editorOf(container).querySelectorAll('button.dse-swatch[aria-pressed="true"]')).toHaveLength(0);
	});

	test('an unparseable YAML colour marks nothing: pipette unmarked and plainly named, no preset pressed', () => {
		const { container } = makeModal([{ key: 'bleeding', color: 'notacolor' }]);
		openEditor(container, 'Bleeding');
		expect(customOf(container).hasAttribute('data-selected')).toBe(false);
		expect(customOf(container).style.getPropertyValue('--dse-condition-color')).toBe('');
		expect(customInput(container).getAttribute('aria-label')).toBe('Custom condition color');
		expect(editorOf(container).querySelectorAll('button.dse-swatch[aria-pressed="true"]')).toHaveLength(0);
	});

	test('SC-582: a custom pick equal to a preset (any case) marks and focuses the named swatch, not the custom input', () => {
		const onChange = jest.fn();
		const { container } = makeModal(['bleeding'], onChange);
		openEditor(container, 'Bleeding');
		const input = customInput(container);
		// jsdom lower-cases a colour input's value, so setting '#1E8449' would never reach setColor in capitals; pin the
		// getter so the case-insensitive lookup in setColor is what finds the Green swatch (an exact-match lookup would not).
		Object.defineProperty(input, 'value', { configurable: true, get: () => '#1E8449', set: () => undefined });
		input.dispatchEvent(new Event('change'));
		expect(onChange).toHaveBeenLastCalledWith([{ key: 'bleeding', color: '#1E8449' }]); // setup: the capitals reached setColor

		const swatch = editorOf(container).querySelector('[role="group"][aria-label="Color"] button[aria-label="Green"]') as HTMLElement;
		expect(swatch.getAttribute('aria-pressed')).toBe('true');
		expect(document.activeElement).toBe(swatch);
		expect(customOf(container).hasAttribute('data-selected')).toBe(false);
	});

	test('picking a custom colour marks the pipette; picking a preset afterwards clears it', () => {
		const { container } = makeModal(['bleeding']);
		openEditor(container, 'Bleeding');
		const input = customInput(container);
		input.value = '#00ff00';
		input.dispatchEvent(new Event('change'));
		expect(customOf(container).hasAttribute('data-selected')).toBe(true);
		expect(document.activeElement).toBe(customInput(container));

		(editorOf(container).querySelector('button[aria-label="Blue"]') as HTMLElement).click();
		expect(customOf(container).hasAttribute('data-selected')).toBe(false);
		expect(editorOf(container).querySelector('button[aria-label="Blue"]')!.getAttribute('aria-pressed')).toBe('true');
	});
});
