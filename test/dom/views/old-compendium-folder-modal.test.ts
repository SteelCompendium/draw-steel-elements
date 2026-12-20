// GH #277: the "Old compendium folder" window after a Sync into a new Destination folder.
import { App } from '../../mocks/obsidian';
import { OldCompendiumFolderModal } from '@views/OldCompendiumFolderModal';

function open(untouched: number, maybeEdited: number) {
	const onTrash = jest.fn();
	const modal = new OldCompendiumFolderModal(new App() as never, 'DS Compendium', 'Compendium', untouched, maybeEdited, onTrash);
	modal.open();
	const container = (modal as unknown as { containerEl: HTMLElement }).containerEl;
	const text = (container.querySelector('.dse-modal__body') as HTMLElement).textContent ?? '';
	const button = (id: string) => container.querySelector<HTMLButtonElement>(`[data-dse-control="${id}"]`)!;
	return { modal, container, text, button, onTrash };
}

afterEach(() => {
	document.body.innerHTML = '';
});

describe('OldCompendiumFolderModal (GH #277)', () => {
	test('names both folders and the counts, says the files are no longer updated, and that files that may be edited stay', () => {
		const { container, text } = open(3, 1);
		expect((container.querySelector('.dse-modal__title') as HTMLElement).textContent).toBe('Old compendium folder');
		expect(text).toContain('The compendium now syncs into "Compendium". "DS Compendium" still holds 4 compendium files from earlier syncs that "Compendium" now has too.');
		expect(text).toContain('They are no longer updated, and while the Destination stays elsewhere no Sync removes them.');
		expect(text).toContain('"Move them to trash" moves the 3 you have not changed, as Obsidian\'s "Deleted files" setting says.');
		expect(text).toContain('as Obsidian\'s "Deleted files" setting says. If that setting is "Permanently delete", those files are deleted for good. The one that may hold changes of yours stays, and so do your own notes and the folders.');
		expect(text).toContain('If you move them, a link in your notes that names one of them with its folder ("DS Compendium/…") stops working; a link by the file\'s name alone can find the copy in "Compendium".');
	});

	test('one file and none that may be edited: singular wording throughout, buttons included', () => {
		const opened1 = open(1, 0);
		const { text } = opened1;
		expect(text).toContain('still holds one compendium file from earlier syncs that "Compendium" now has too. It is no longer updated, and while the Destination stays elsewhere no Sync removes it.');
		expect(text).toContain('"Move it to trash" does what Obsidian\'s "Deleted files" setting says. If that setting is "Permanently delete", that file is deleted for good. Your own notes and the folders stay.');
		expect(text).toContain('If you move it, a link in your notes that names it with its folder ("DS Compendium/…") stops working;');
		expect(text).not.toMatch(/\bthem\b|\bThey\b|one of it/);
		const { button } = opened1;
		expect(button('sync.old-root.keep').textContent).toBe('Keep it');
		expect(button('sync.old-root.trash').textContent).toBe('Move it to trash');
	});

	test('one unchanged file and some that may be edited: "Keep them", but "Move it to trash"', () => {
		const { button, text } = open(1, 2);
		expect(text).toContain('"Move it to trash" moves the one you have not changed');
		expect(text).toContain('If you move it, a link in your notes that names it with its folder');
		expect(button('sync.old-root.keep').textContent).toBe('Keep them');
		expect(button('sync.old-root.trash').textContent).toBe('Move it to trash');
	});

	test('several files that may be edited: plural', () => {
		const { text } = open(2, 3);
		expect(text).toContain('still holds 5 compendium files');
		expect(text).toContain('moves the 2 you have not changed');
		expect(text).toContain('The 3 that may hold changes of yours stay, and so do your own notes and the folders.');
	});

	test('"Keep them" is the initial focus and does nothing but close', () => {
		const { button, onTrash, container } = open(3, 0);
		expect(document.activeElement).toBe(button('sync.old-root.keep'));
		button('sync.old-root.keep').click();
		expect(onTrash).not.toHaveBeenCalled();
		expect(document.body.contains(container)).toBe(false);
	});

	test('"Move them to trash" closes and calls back once', () => {
		const { button, onTrash, container } = open(3, 0);
		button('sync.old-root.trash').click();
		expect(onTrash).toHaveBeenCalledTimes(1);
		expect(document.body.contains(container)).toBe(false);
	});

	test('a dismissal calls nothing', () => {
		const { modal, onTrash } = open(3, 0);
		modal.close();
		expect(onTrash).not.toHaveBeenCalled();
	});
});
