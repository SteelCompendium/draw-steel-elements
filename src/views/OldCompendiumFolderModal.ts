// GH #277: the question after a Sync into a NEW Destination folder. Once the manifest names the new folder, the compendium
// files the plugin installed in the previous one are no longer tracked, so no later Sync updates or removes them. This
// window says so and offers to move the ones the user has not changed to the trash (they hold exactly the bytes the plugin
// installed; Obsidian's "Deleted files" option decides where they go). It opens after the Sync has written the new copy,
// never before: a Sync that fails must not have cost the old one (#268).
//
// Built on the framework kit's DseModal, like LegacyCompendiumModal: title via aria-labelledby, message in .dse-modal__body,
// a footer of real kit <button>s. The body has no controls, so DseModal's initial focus (the window's first focusable
// control) is "Keep them". "Keep them" and any dismissal do nothing. Only "Move them to trash" calls back, and the caller
// does the trashing (main.ts `offerTrashOldRoot`).
import type { App } from 'obsidian';
import { DseModal } from '@/framework/kit';

/** "one", or the number: every count in the window is written this way. */
const count = (n: number): string => (n === 1 ? 'one' : n.toLocaleString('en-US'));

export class OldCompendiumFolderModal extends DseModal {
	constructor(
		app: App,
		private oldRoot: string,
		private newRoot: string,
		/** Files the user has not changed: what "Move them to trash" moves. */
		private untouched: number,
		/** Files the user changed, or may have changed before the 7.0 migration: always kept. */
		private maybeEdited: number,
		/** Called only by "Move them to trash". */
		private onTrash: () => void,
	) {
		super(app);
	}

	onOpen(): void {
		const total = this.untouched + this.maybeEdited;
		this.setDseTitle('Old compendium folder');
		this.body.createEl('p', {
			text:
				`The compendium now syncs into "${this.newRoot}". "${this.oldRoot}" still holds ${count(total)} compendium file${total === 1 ? '' : 's'} from earlier syncs that "${this.newRoot}" now has too. ` +
				(total === 1
					? 'It is no longer updated, and while the Destination stays elsewhere no Sync removes it.'
					: 'They are no longer updated, and while the Destination stays elsewhere no Sync removes them.'),
		});
		this.body.createEl('p', {
			text:
				(total === 1
					? '"Move it to trash" does what Obsidian\'s "Deleted files" setting says. '
					: `"Move ${this.untouched === 1 ? 'it' : 'them'} to trash" moves the ${count(this.untouched)} you have not changed, as Obsidian's "Deleted files" setting says. `) +
				// fileManager.trashFile follows that setting, and one of its choices is "Permanently delete"
				`If that setting is "Permanently delete", ${this.untouched === 1 ? 'that file is' : 'those files are'} deleted for good. ` +
				(this.maybeEdited > 0
					? `The ${count(this.maybeEdited)} that may hold changes of yours ${this.maybeEdited === 1 ? 'stays' : 'stay'}, and so do your own notes and the folders.`
					: 'Your own notes and the folders stay.'),
		});
		// The trash rewrites no links: a link that names a trashed file with its folder stops resolving. Only the
		// files the button moves (the unchanged ones) are meant.
		this.body.createEl('p', {
			text:
				(this.untouched === 1
					? `If you move it, a link in your notes that names it with its folder ("${this.oldRoot}/…") stops working; `
					: `If you move them, a link in your notes that names one of them with its folder ("${this.oldRoot}/…") stops working; `) +
				`a link by the file's name alone can find the copy in "${this.newRoot}".`,
		});
		// "Keep" covers every file the window names; "Move … to trash" only the ones the user has not changed
		const kept = total === 1 ? 'it' : 'them';
		const moved = this.untouched === 1 ? 'it' : 'them';
		this.footer([
			{
				label: `Keep ${kept}`,
				text: `Keep ${kept}`,
				control: 'sync.old-root.keep',
				variant: 'accent',
				onClick: () => this.close(),
			},
			{
				label: `Move ${moved} to trash`,
				text: `Move ${moved} to trash`,
				control: 'sync.old-root.trash',
				variant: 'danger',
				onClick: () => {
					this.close();
					this.onTrash();
				},
			},
		]);
	}
}
