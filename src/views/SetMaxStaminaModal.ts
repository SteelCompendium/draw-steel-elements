// SC-393 — "Set max Stamina": the prompt the initiative tracker's "Stamina not set" row opens, only ever by a click on its button
// (never on load). It asks for ONE required whole number above 0 and hands it to the caller, which writes `max_stamina:` onto the
// entry through the tracker's normal persist path. Same shape as ResetEncounterModal (kit DseModal: title, body, a footer of real
// kit buttons), with one input. Enter in the box confirms when the number is valid; Escape and Cancel close without a write.
import type { App } from 'obsidian';
import { DseModal, stampControl } from '@/framework/kit';

/** True for a whole number above 0, as typed: digits only (no sign, decimal point or exponent). */
export function isValidMaxStamina(text: string): boolean {
	return /^\d+$/.test(text.trim()) && Number(text.trim()) > 0;
}

export class SetMaxStaminaModal extends DseModal {
	constructor(
		app: App,
		private readonly name: string,
		/** The statblock's own words (`= yours`), quoted in the prompt; absent when the note simply says `max_stamina: 0`. */
		private readonly statblockText: string | undefined,
		/** Whose words `statblockText` is (default: the statblock's). */
		private readonly source: 'statblock' | 'note' | undefined,
		private readonly onSet: (value: number) => void,
	) {
		super(app);
	}

	onOpen() {
		this.setDseTitle(`Set max Stamina: ${this.name}`);
		this.body.createEl('p', {
			text:
				this.statblockText === undefined
					? `${this.name}'s max Stamina is not set. Enter it as a whole number.`
					: this.source === 'note'
						? `${this.name}'s max_stamina says "${this.statblockText}", which is not a whole number above 0. Enter its max Stamina as a whole number.`
						: `${this.name}'s statblock says "${this.statblockText}", which is not a number. Enter its max Stamina as a whole number.`,
		});
		// The class is the Stamina windows' own number field (`.dse-sedit__apply-input`, already re-grounded against the host: SC-202).
		const input = this.body.createEl('input', { cls: 'dse-sedit__apply-input', attr: { type: 'number', min: '1', step: '1', inputmode: 'numeric' } });
		input.setAttribute('aria-label', `Max Stamina for ${this.name}`);
		input.setAttribute('aria-required', 'true');
		stampControl(input, 'init.setmax.input');

		const [, confirm] = this.footer([
			{ label: 'Cancel', text: 'Cancel', control: 'init.setmax.cancel', onClick: () => this.close() },
			{
				label: 'Set max Stamina',
				text: 'Set',
				control: 'init.setmax.confirm',
				variant: 'accent',
				disabled: true,
				onClick: () => submit(),
			},
		]);
		const submit = (): void => {
			if (!isValidMaxStamina(input.value)) return;
			this.onSet(Number(input.value.trim()));
			this.close();
		};
		this.lifecycle.registerDomEvent(input, 'input', () => confirm.setDisabled(!isValidMaxStamina(input.value)));
		this.lifecycle.registerDomEvent(input, 'keydown', (evt: KeyboardEvent) => {
			if (evt.key !== 'Enter' || evt.isComposing) return;
			evt.preventDefault();
			submit();
		});
	}
}
