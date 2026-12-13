// SC-393 — the two explicit states the initiative tracker draws instead of a number it does not have.
//
//  - "Stamina not set": a hero or creature whose maximum Stamina the tracker cannot know (the statblock says `= yours` or `SPECIAL`, or the
//    note says `max_stamina: 0`). The row keeps working for turns and conditions; here, in the place of the Stamina readout and bar, is a
//    badge that says so (quoting the statblock's own words) and, on a writable host, a "Set max Stamina" button. Nothing is 0, nothing is NaN.
//  - a refused row: a creature that belongs to a hero (a beastheart companion, a summoner champion, a retainer, a summon, a summoner
//    minion) listed in an Enemy group. The row names it, says why it cannot be an enemy and what to do, and has no Stamina, turn or
//    condition controls at all.
//
// Both are plain DOM builders (no model access, no persistence): `view.ts` decides when to draw them and what the button does.
import type { Component } from 'obsidian';
import { iconButton } from '@/framework/kit';

/** The badge's words: `Stamina not set`, then the statblock's own text when it said any. */
export function notSetBadgeText(text: string | undefined, source: 'statblock' | 'note' = 'statblock'): string {
	if (text === undefined) return 'Stamina not set';
	return source === 'note' ? `Stamina not set: max_stamina says "${text}"` : `Stamina not set: statblock says "${text}"`;
}

export interface NotSetOptions {
	/** The words quoted in the badge: the statblock's, or the note's own `max_stamina:`. */
	text?: string;
	source?: 'statblock' | 'note';
	/** Opens the "Set max Stamina" prompt. Null on a read-only host (canvas): the badge shows, the button does not exist. */
	onSetMax: (() => void) | null;
	owner: Component;
	/** The creature's or hero's name, for the button's accessible name. */
	name: string;
}

/**
 * The "Stamina not set" block: an empty grey track, the badge, and (writable hosts only) the Set max Stamina button.
 * The track is deliberately NOT the kit stamina bar: with no maximum there is no state to draw, so it is a plain empty channel.
 */
export function buildStaminaNotSet(parent: HTMLElement, opts: NotSetOptions): HTMLElement {
	const el = parent.createDiv({ cls: 'dse-init__nostamina' });
	el.setAttribute('data-dse-stamina', 'not-set');
	const track = el.createDiv({ cls: 'dse-init__nostamina-track' });
	track.setAttribute('aria-hidden', 'true');
	el.createSpan({ cls: 'dse-init__nostamina-badge', text: notSetBadgeText(opts.text, opts.source) });
	if (opts.onSetMax) {
		const onSetMax = opts.onSetMax;
		iconButton(
			el,
			{
				icon: 'pencil',
				text: 'Set max Stamina',
				label: `Set max Stamina: ${opts.name}`,
				control: 'init.setmax',
				onClick: () => onSetMax(),
			},
			opts.owner,
		).buttonEl.addClass('dse-init__setmax');
	}
	return el;
}

/** One refused creature: its name and the message, and no control of its own (view.ts adds the statblock link to the name, GH #78). */
export function buildRefusedRow(parent: HTMLElement, name: string, message: string): HTMLElement {
	const el = parent.createDiv({ cls: 'dse-init__refused' });
	el.setAttribute('role', 'note');
	el.setAttribute('data-dse-refused', '');
	el.createDiv({ cls: 'dse-init__name', text: name });
	el.createDiv({ cls: 'dse-init__refused-msg', text: message });
	return el;
}
