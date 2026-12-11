// F2 Task 10 (OD-6) — LegacyCompendiumModal on the kit managedModal: a DseModal
// confirm (title via aria-labelledby, message body, footer of REAL kit <button>s — CB-8),
// modeled directly on ResetEncounterModal's test shape. SC-653: one class, two windows —
// "Existing compendium folder found" (a folder that looks like a compendium: Keep everything /
// Move old compendium to trash) and "This folder already has files in it" (any other folder
// with files: Cancel / Sync into "<folder>", NO trash button).
import * as fs from 'fs';
import * as path from 'path';
import { LegacyCompendiumModal } from '@views/LegacyCompendiumModal';
import type { ExistingFolderFacts } from '@views/LegacyCompendiumModal';
import { App, Notice } from '../../mocks/obsidian';
import { DESTINATION_REFUSED_NOTICE, folderTrashedNotice } from '@model/CompendiumDestination';
import { styleGuardFindings } from '../kit/styleGuard';

const LOOKS_LIKE: ExistingFolderFacts = { filesInRoot: 3093, compendiumFiles: 3060, looksLikeCompendium: true };
const NOTES: ExistingFolderFacts = { filesInRoot: 12, compendiumFiles: 0, looksLikeCompendium: false };

function makeModal(onChoice = jest.fn(), folder: ExistingFolderFacts = LOOKS_LIKE, root = 'DS Compendium') {
	const modal = new LegacyCompendiumModal(new App() as any, root, folder, onChoice);
	modal.open();
	const container = (modal as any).containerEl as HTMLElement;
	return { modal, onChoice, container };
}
const bodyText = (container: HTMLElement): string => (container.querySelector('.dse-modal__body') as HTMLElement).textContent ?? '';
const footerLabels = (container: HTMLElement): string[] =>
	Array.from(container.querySelectorAll('.dse-modal__footer button')).map((b) => b.getAttribute('aria-label') ?? '');

function footerBtn(container: HTMLElement, label: string): HTMLButtonElement {
	// matched in JS: a label such as `Sync into "Notes"` carries quotes a selector would need escaped
	const el = Array.from(container.querySelectorAll<HTMLButtonElement>('.dse-modal__footer button'))
		.find((b) => b.getAttribute('aria-label') === label);
	if (!el) throw new Error(`no footer button [aria-label="${label}"]`);
	return el;
}

afterEach(() => {
	document.body.innerHTML = '';
});

describe('LegacyCompendiumModal (OD-6): a folder that looks like a compendium', () => {
	test('is a kit DseModal: .dse-modal scaffold, title wired via aria-labelledby, the folder named in the message', () => {
		const { container } = makeModal();
		expect(container.classList.contains('dse-modal')).toBe(true);

		const titleEl = container.querySelector('.dse-modal__title') as HTMLElement;
		expect(titleEl.textContent).toBe('Existing compendium folder found');
		expect(titleEl.id).not.toBe('');
		expect(container.getAttribute('aria-labelledby')).toBe(titleEl.id);
		expect(bodyText(container)).toContain('"DS Compendium"');
	});

	test('SC-653: states the folder\'s file count and how many are not compendium files, and no longer says "downloaded by an older version"', () => {
		const { container } = makeModal();
		const text = bodyText(container);
		expect(text).toContain('already holds 3,093 files');
		expect(text).toContain('3,060 of them look like compendium files and 33 do not');
		expect(text).toContain('those 33 other files');
		expect(text).not.toMatch(/older version|downloaded/i);
	});

	test('SC-653: names where the trash goes (the hidden .trash folder) and says nothing is deleted; "Keep everything" keeps the never-overwritten promise', () => {
		const { container } = makeModal();
		const text = bodyText(container);
		expect(text).toContain('".trash" folder at the top of your vault');
		expect(text).toContain('Nothing is deleted');
		expect(text).toContain('never overwritten or deleted');
	});

	test('a folder that is all compendium files says so and has no "other files" sentence', () => {
		const text = bodyText(makeModal(jest.fn(), { filesInRoot: 30, compendiumFiles: 30, looksLikeCompendium: true }).container);
		expect(text).toContain('already holds 30 files');
		expect(text).toContain('All of them look like compendium files.');
		expect(text).not.toContain('other file');
	});

	test('one file that is not a compendium file reads "1 does not" and "that 1 other file"', () => {
		const text = bodyText(makeModal(jest.fn(), { filesInRoot: 31, compendiumFiles: 30, looksLikeCompendium: true }).container);
		expect(text).toContain('30 of them look like compendium files and 1 does not.');
		expect(text).toContain('that 1 other file');
	});

	test('footer holds REAL <button>s: "Keep everything" and "Move old compendium to trash" (danger variant)', () => {
		const { container } = makeModal();
		const keep = footerBtn(container, 'Keep everything');
		const trash = footerBtn(container, 'Move old compendium to trash');
		expect(keep.tagName).toBe('BUTTON');
		expect(trash.tagName).toBe('BUTTON');
		expect(trash.classList.contains('dse-btn--danger')).toBe(true);
		expect(footerLabels(container)).toEqual(['Keep everything', 'Move old compendium to trash']);
	});

	test('initial focus lands on "Keep everything" — the safe default', () => {
		const { container } = makeModal();
		expect(document.activeElement).toBe(footerBtn(container, 'Keep everything'));
	});

	test('"Keep everything" calls onChoice(false) and closes', () => {
		const { container, onChoice } = makeModal();
		footerBtn(container, 'Keep everything').click();
		expect(onChoice).toHaveBeenCalledWith(false);
		expect(document.body.contains(container)).toBe(false);
	});

	test('"Move old compendium to trash" calls onChoice(true) and closes', () => {
		const { container, onChoice } = makeModal();
		footerBtn(container, 'Move old compendium to trash').click();
		expect(onChoice).toHaveBeenCalledWith(true);
		expect(document.body.contains(container)).toBe(false);
	});

	test('the Notice after the trash says where the folder went', () => {
		expect(folderTrashedNotice('DS Compendium')).toBe('Draw Steel Elements: moved "DS Compendium" to the ".trash" folder at the top of your vault.');
	});
});

describe('SC-653: a folder that does NOT look like a compendium gets no trash button', () => {
	test('title, the folder and its file count, and what Sync does to the files that are there', () => {
		const { container } = makeModal(jest.fn(), NOTES, 'Notes');
		const titleEl = container.querySelector('.dse-modal__title') as HTMLElement;
		expect(titleEl.textContent).toBe('This folder already has files in it');
		expect(container.getAttribute('aria-labelledby')).toBe(titleEl.id);
		const text = bodyText(container);
		expect(text).toContain('"Notes" already holds 12 files');
		expect(text).toContain('Sync adds the compendium beside them');
		expect(text).toContain('never changes or removes a file that is already there');
		expect(text).toContain('Destination folder');
	});

	test('one file reads "1 file ... beside it"', () => {
		const text = bodyText(makeModal(jest.fn(), { filesInRoot: 1, compendiumFiles: 0, looksLikeCompendium: false }, 'Notes').container);
		expect(text).toContain('"Notes" already holds 1 file. Sync adds the compendium beside it.');
	});

	test('the footer is exactly Cancel (ghost) and Sync into "<folder>" (accent): no trash button anywhere in the window', () => {
		const { container } = makeModal(jest.fn(), NOTES, 'Notes');
		expect(footerLabels(container)).toEqual(['Cancel', 'Sync into "Notes"']);
		expect(footerBtn(container, 'Sync into "Notes"').classList.contains('dse-btn--accent')).toBe(true);
		expect(container.querySelector('[data-dse-control="sync.legacy.trash"]')).toBeNull();
		expect(container.textContent).not.toMatch(/trash/i);
		expect(Array.from(container.querySelectorAll('[data-dse-control]')).map((n) => n.getAttribute('data-dse-control')))
			.toEqual(['sync.legacy.cancel', 'sync.legacy.sync-into']);
	});

	test('initial focus lands on "Cancel" — the safe default', () => {
		const { container } = makeModal(jest.fn(), NOTES, 'Notes');
		expect(document.activeElement).toBe(footerBtn(container, 'Cancel'));
	});

	test('"Cancel" closes and calls nothing: no sync, no trash', () => {
		const { container, onChoice } = makeModal(jest.fn(), NOTES, 'Notes');
		footerBtn(container, 'Cancel').click();
		expect(onChoice).not.toHaveBeenCalled();
		expect(document.body.contains(container)).toBe(false);
	});

	test('"Sync into" calls onChoice(false) — the same call "Keep everything" makes — and closes', () => {
		const { container, onChoice } = makeModal(jest.fn(), NOTES, 'Notes');
		footerBtn(container, 'Sync into "Notes"').click();
		expect(onChoice).toHaveBeenCalledTimes(1);
		expect(onChoice).toHaveBeenCalledWith(false);
		expect(document.body.contains(container)).toBe(false);
	});
});

describe('LegacyCompendiumModal: the vault root', () => {
	test.each(['', '/', '.', './', ' / '])('SC-643: never offered for the vault root (%j): no window content, no choice, a Notice instead', (root) => {
		Notice.notices.length = 0;
		const onChoice = jest.fn();
		const modal = new LegacyCompendiumModal(new App() as any, root, LOOKS_LIKE, onChoice);
		modal.open();
		const container = (modal as any).containerEl as HTMLElement;
		expect(container.querySelector('button')).toBeNull();
		expect(document.body.contains(container)).toBe(false);
		expect(onChoice).not.toHaveBeenCalled();
		expect(Notice.notices).toContain(DESTINATION_REFUSED_NOTICE);
	});
});

describe('LegacyCompendiumModal: source', () => {
	test('source hygiene: imports the kit and passes the style guard (zero literals, zero el.style.color)', () => {
		const src = fs.readFileSync(
			path.join(__dirname, '../../../src/views/LegacyCompendiumModal.ts'),
			'utf8',
		);
		expect(src).toMatch(/from '@\/framework\/kit'/);
		expect(styleGuardFindings(src)).toEqual([]);
	});
});
