// SC-191 impl spec §D "the ⋯ overflow (add a round / add a hero / set limits… / Clear
// all / Reset progress)" — the two chrome items that need a Director-typed value before
// they can act ("Add a hero" needs a name; "Set limits…" needs two numbers). "Add a
// round", "Clear all" and "Reset progress" need no input and fire straight from the
// chrome item's own `onClick` (view.ts) — these two small `kit/managedModal`s are the
// odd ones out, on the same DseModal base every other DSE modal uses. SC-690 adds a third,
// "Remove a hero": it needs a choice (which hero), and it deletes from the note, so it
// names what will go before it is pressed.
import type { App, Component } from 'obsidian';
import { setIcon } from 'obsidian';
import { DseModal, setPressedState, stampControl } from '@/framework/kit';
import { FOCUS_AT_ATTR } from '@/framework/kit/controlFocus';
import type { MontageDifficulty, MontageHeroRemoval } from './model';
import { montageLimitsForHeroes, savedLimit } from './model';

/** GH #236: Enter in `input` does what the window's main button does. A repeat does not count: these windows can be opened with
 *  Enter, and the key may still be held down when the field gets the focus. Nor does the Enter that picks an IME suggestion. */
function submitOnEnter(owner: Component, input: HTMLInputElement, submit: () => void): void {
	owner.registerDomEvent(input, 'keydown', (evt) => {
		if (evt.key !== 'Enter' || evt.isComposing) return;
		evt.preventDefault();
		if (!evt.repeat) submit();
	});
}

export class MontageAddHeroModal extends DseModal {
	private readonly onAdd: (name: string) => void;
	private readonly heroNamed: (name: string) => string | undefined;

	/** `heroNamed` answers the board's spelling of the hero a typed name would duplicate (or `undefined`).
	 *  It is asked on every keystroke and again on Add, never cached: a hero an outside edit adds while
	 *  the window is open counts (SC-627). */
	constructor(app: App, onAdd: (name: string) => void, heroNamed: (name: string) => string | undefined = () => undefined) {
		super(app);
		this.onAdd = onAdd;
		this.heroNamed = heroNamed;
	}

	onOpen(): void {
		this.setDseTitle('Add a hero');
		const input = this.body.createEl('input', { cls: 'dse-mt__sheet-input', type: 'text' });
		input.setAttribute('placeholder', "Hero's name");
		input.setAttribute('aria-label', "Hero's name");
		stampControl(input, 'montage.add-hero.name');
		// The same warn element LogActionModal uses for the skill-reuse rule: `hidden` unless it fires.
		const warn = this.body.createDiv({ cls: 'dse-mt__sheet-warn' });
		warn.setAttribute('role', 'alert');
		warn.hidden = true;

		const [, addBtn] = this.footer([
			{ label: 'Cancel', text: 'Cancel', control: 'montage.add-hero.cancel', variant: 'ghost', onClick: () => this.close() },
			{
				label: 'Add',
				text: 'Add',
				control: 'montage.add-hero.submit',
				variant: 'accent',
				disabled: true,
				onClick: () => submit(),
			},
		]);
		const refresh = (): void => {
			const taken = this.heroNamed(input.value);
			warn.setText(taken === undefined ? '' : `${taken} is already on the board`);
			warn.hidden = taken === undefined;
			addBtn.setDisabled(input.value.trim() === '' || taken !== undefined);
		};
		const submit = (): void => {
			const name = input.value.trim();
			if (!name || this.heroNamed(name) !== undefined) {
				refresh();
				return;
			}
			this.onAdd(name);
			this.close();
		};
		this.lifecycle.registerDomEvent(input, 'input', refresh);
		submitOnEnter(this.lifecycle, input, submit);
	}
}

/** SC-690 — the one plain line a picked hero gets: what Remove will take with them. Said before the press, so the press needs no
 *  second question (the window itself is the second step: menu, pick, Remove). */
export function removalSummary(name: string, removal: MontageHeroRemoval): string {
	if (removal.actions > 0) {
		const them = removal.actions === 1 ? 'It is' : 'They are';
		return `${name} has ${removal.actions} logged ${removal.actions === 1 ? 'action' : 'actions'}. ${them} removed too, and the tally follows.`;
	}
	if (removal.shared > 0) return `Another hero is also named ${name}, so the logged actions stay with that row.`;
	return `${name} has no logged actions.`;
}

export class MontageRemoveHeroModal extends DseModal {
	private readonly heroes: () => string[];
	private readonly removalOf: (name: string) => MontageHeroRemoval;
	private readonly onRemove: (name: string, rosterIndex: number) => void;

	/** `heroes` answers the names on the board now, in board order, and `removalOf` what Remove would do to one of them. Both are
	 *  read from the LIVE model when the window opens and again when a hero is picked, never cached; `onRemove` gets the hero's name and
	 *  place in that list (two heroes can share a name) and checks the board once more before it writes (SC-627's rule for Add a hero). */
	constructor(
		app: App,
		heroes: () => string[],
		removalOf: (name: string) => MontageHeroRemoval,
		onRemove: (name: string, rosterIndex: number) => void,
	) {
		super(app);
		this.heroes = heroes;
		this.removalOf = removalOf;
		this.onRemove = onRemove;
	}

	onOpen(): void {
		this.setDseTitle('Remove a hero');
		let picked: { name: string; index: number } | undefined;
		const chips: HTMLButtonElement[] = [];
		// One option per hero, each a pressed-state chip like the Log an action sheet's Result chips: the picked one carries a check
		// as well as the accent border, so the choice never rests on colour alone. The list is the only part that scrolls.
		const list = this.body.createDiv({ cls: 'dse-mt__sheet-herolist' });
		list.setAttribute('role', 'group');
		list.setAttribute('aria-label', 'Hero to remove');
		// What Remove will take, between the scrolling body and the footer so it is on screen with the button in a short window. It is in
		// the accessibility tree from the start, empty until a pick: a live region that arrives already holding its text is not announced.
		const summary = this.contentEl.createDiv({ cls: 'dse-mt__sheet-consequence' });
		summary.setAttribute('role', 'status');
		summary.setAttribute('aria-live', 'polite');
		summary.setAttribute('aria-atomic', 'true');

		const [, removeBtn] = this.footer([
			{ label: 'Cancel', text: 'Cancel', control: 'montage.remove-hero.cancel', variant: 'ghost', onClick: () => this.close() },
			{
				label: 'Remove',
				text: 'Remove',
				control: 'montage.remove-hero.submit',
				variant: 'danger',
				disabled: true,
				onClick: () => {
					if (picked === undefined) return;
					this.onRemove(picked.name, picked.index);
					this.close();
				},
			},
		]);
		removeBtn.buttonEl.addClass('dse-mt__sheet-removebtn');
		const removeText = removeBtn.buttonEl.querySelector('.dse-btn__text');

		this.heroes().forEach((name, index) => {
			const chip = list.createEl('button', { cls: 'dse-optchip dse-mt__sheet-herochip' });
			chip.setAttribute('type', 'button');
			chip.setAttribute('aria-label', name);
			chip.setAttribute(FOCUS_AT_ATTR, name); // named by the hero, the way the board names a hero's controls
			stampControl(chip, 'montage.remove-hero.hero');
			setIcon(chip.createSpan({ cls: 'dse-mt__sheet-chipglyph' }), 'check');
			chip.createSpan({ cls: 'dse-mt__sheet-heroname', text: name });
			setPressedState(chip, false);
			this.lifecycle.registerDomEvent(chip, 'click', () => {
				picked = { name, index };
				chips.forEach((c) => setPressedState(c, c === chip));
				summary.setText(removalSummary(name, this.removalOf(name)));
				// The button names who goes ("Remove Kira"); its accessible name is the same text. A long name is cut with an ellipsis
				// by CSS, the full name stays in the label.
				removeText?.setText(`Remove ${name}`);
				removeBtn.setLabel(`Remove ${name}`);
				removeBtn.setDisabled(false);
			});
			chips.push(chip);
		});
		if (chips.length === 0) this.body.createDiv({ cls: 'dse-mt__sheet-hint', text: 'No heroes on the board.' });
	}
}

/** SC-691 — the three difficulty chips of "Set limits…", in the book's order and spelling (Moderate, not Medium). */
const DIFFICULTY_CHIPS: ReadonlyArray<{ value: MontageDifficulty; label: string }> = [
	{ value: 'easy', label: 'Easy' },
	{ value: 'moderate', label: 'Moderate' },
	{ value: 'hard', label: 'Hard' },
];

/** SC-691 — the one line under the difficulty chips: whose numbers they are. */
export function difficultyHint(heroCount: number): string {
	if (heroCount <= 0) return "No heroes on the board yet, so these are the book's numbers for five heroes.";
	return `For the ${heroCount} ${heroCount === 1 ? 'hero' : 'heroes'} on the board.`;
}

/** Gives each Set limits window its own id for the line under the Difficulty buttons (`aria-describedby`). */
let limitsWindowSeq = 0;

export class MontageSetLimitsModal extends DseModal {
	private successInputEl: HTMLInputElement | undefined;
	private readonly successLimit: number;
	private readonly failureLimit: number;
	private readonly heroCount: () => number;
	private readonly onSave: (successLimit: number, failureLimit: number) => void;

	/** `heroCount` answers how many heroes are on the board; it is read from the LIVE model when the window opens, never cached. The
	 *  difficulty chips only fill the two fields (SC-691): nothing is written until Save, and the numbers can still be typed by hand. */
	constructor(
		app: App,
		successLimit: number,
		failureLimit: number,
		heroCount: () => number,
		onSave: (successLimit: number, failureLimit: number) => void,
	) {
		super(app);
		this.successLimit = successLimit;
		this.failureLimit = failureLimit;
		this.heroCount = heroCount;
		this.onSave = onSave;
	}

	onOpen(): void {
		this.setDseTitle('Set limits…');

		// Difficulty chips (SC-691): each shows the two limits it would set for the heroes on the board now. A chip is pressed whenever the
		// two fields equal its numbers, so the check follows what the Director types as well as what they press. The check is the same
		// glyph the hero chips use, shown only while pressed, so the state never rests on colour alone.
		// The count is the LIVE board's (SC-627's rule): asked when the window opens and again on every press, because an outside edit can
		// add or take off a hero while the window is open. A press that finds a new count redraws the chips and the line first, then fills
		// the fields with the numbers the chips now show, so a press never writes numbers other than the ones its chip displays.
		const diffRow = this.body.createDiv({ cls: 'dse-mt__sheet-field dse-mt__sheet-field--limits' });
		diffRow.createSpan({ cls: 'dse-mt__sheet-label', text: 'Difficulty' });
		const diffControl = diffRow.createDiv({ cls: 'dse-mt__sheet-control' });
		const diffGroup = diffControl.createDiv({ cls: 'dse-mt__sheet-difficulty' });
		diffGroup.setAttribute('role', 'group');
		diffGroup.setAttribute('aria-label', 'Difficulty');
		const chips = DIFFICULTY_CHIPS.map(({ value, label }) => {
			const chip = diffGroup.createEl('button', { cls: 'dse-optchip dse-mt__sheet-diffchip' });
			chip.setAttribute('type', 'button');
			stampControl(chip, `montage.limits.difficulty.${value}`);
			const name = chip.createSpan({ cls: 'dse-mt__sheet-diffname' });
			setIcon(name.createSpan({ cls: 'dse-mt__sheet-chipglyph' }), 'check');
			name.createSpan({ text: label });
			const nums = chip.createSpan({ cls: 'dse-mt__sheet-diffnums' });
			return { chip, nums, value, label, pair: { success: 0, failure: 0 } };
		});
		// The line says whose numbers these are: tied to the group so a screen reader gives it with the buttons (a unique id per window).
		const hint = diffControl.createDiv({ cls: 'dse-mt__sheet-hint' });
		hint.id = `dse-mt-limits-hint-${++limitsWindowSeq}`;
		diffGroup.setAttribute('aria-describedby', hint.id);
		const drawChips = (heroes: number): void => {
			const limits = montageLimitsForHeroes(heroes);
			for (const c of chips) {
				c.pair = limits[c.value];
				c.chip.setAttribute('aria-label', `${c.label}: success limit ${c.pair.success}, failure limit ${c.pair.failure}`);
				c.nums.setText(`${c.pair.success} / ${c.pair.failure}`);
			}
			hint.setText(difficultyHint(heroes));
		};
		let drawnFor = this.heroCount();
		drawChips(drawnFor);

		const successRow = this.body.createDiv({ cls: 'dse-mt__sheet-field dse-mt__sheet-field--limits' });
		successRow.createSpan({ cls: 'dse-mt__sheet-label', text: 'Success limit' });
		const successInput = successRow.createEl('input', { cls: 'dse-mt__sheet-input', type: 'number' });
		successInput.value = String(this.successLimit);
		successInput.setAttribute('min', '0');
		successInput.setAttribute('aria-label', 'Success limit');
		stampControl(successInput, 'montage.limits.success');
		this.successInputEl = successInput;

		const failureRow = this.body.createDiv({ cls: 'dse-mt__sheet-field dse-mt__sheet-field--limits' });
		failureRow.createSpan({ cls: 'dse-mt__sheet-label', text: 'Failure limit' });
		const failureInput = failureRow.createEl('input', { cls: 'dse-mt__sheet-input', type: 'number' });
		failureInput.value = String(this.failureLimit);
		failureInput.setAttribute('min', '0');
		failureInput.setAttribute('aria-label', 'Failure limit');
		stampControl(failureInput, 'montage.limits.failure');

		const reflect = (): void => {
			// The check shows what Save would write: the same reading of the field (`Number(...) || 0`, so an empty field is 0 and matches no
			// button) and the same truncate-and-floor (`savedLimit`), so a typed 2.5 over Easy's 2 shows Easy checked, as Save stores 2.
			const now = { success: savedLimit(Number(successInput.value) || 0), failure: savedLimit(Number(failureInput.value) || 0) };
			chips.forEach(({ chip, pair }) => setPressedState(chip, pair.success === now.success && pair.failure === now.failure));
		};
		chips.forEach((c) =>
			this.lifecycle.registerDomEvent(c.chip, 'click', () => {
				const heroes = this.heroCount();
				if (heroes !== drawnFor) {
					drawnFor = heroes;
					drawChips(heroes);
				}
				successInput.value = String(c.pair.success);
				failureInput.value = String(c.pair.failure);
				reflect();
			}),
		);
		this.lifecycle.registerDomEvent(successInput, 'input', reflect);
		this.lifecycle.registerDomEvent(failureInput, 'input', reflect);
		reflect();

		const save = (): void => {
			this.onSave(Number(successInput.value) || 0, Number(failureInput.value) || 0);
			this.close();
		};
		submitOnEnter(this.lifecycle, successInput, save);
		submitOnEnter(this.lifecycle, failureInput, save);
		this.footer([
			{ label: 'Cancel', text: 'Cancel', control: 'montage.limits.cancel', variant: 'ghost', onClick: () => this.close() },
			{
				label: 'Save',
				text: 'Save',
				control: 'montage.limits.save',
				variant: 'accent',
				onClick: save,
			},
		]);
	}

	/** The window opens with focus in the Success limit field, where it was before the Difficulty buttons: a Director who opens it to type a number
	 *  can type at once, and no button carries a focus ring or is pressed by a stray Enter or Space on open (a ring on an unpressed button reads as a choice).
	 *  Enter in the field saves (GH #236). */
	protected initialFocus(): HTMLElement | null {
		return this.successInputEl ?? null;
	}

	/** #295: the number in the Success limit field is selected when the window opens, so typing replaces it (`7` over a 4 reads 7, not 47).
	 *  Tab into Failure limit already selects its number: that is the browser's own behaviour for a field reached by Tab. */
	open(): void {
		super.open();
		const input = this.successInputEl;
		if (input && input.ownerDocument.activeElement === input) input.select();
	}
}
