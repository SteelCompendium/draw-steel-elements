// The first-sync question for a Destination folder that already holds files and has no sync record
// (F2 Task 10 / OD-6; reworked by SC-653), on the kit managedModal (DseModal), matching every other
// DSE confirm dialog (see ResetEncounterModal): title via aria-labelledby, message in .dse-modal__body,
// a footer of REAL kit <button>s (CB-8). One class, two windows, chosen by what the folder looks like:
//
//   - it LOOKS like a compendium (at least LEGACY_DETECTION_THRESHOLD compendium files, see
//     `CompendiumMigrationService.assessFolder`): "Existing compendium folder found", with "Keep
//     everything" (the default) and "Move old compendium to trash". The window states the folder's file
//     count and how many are not compendium files, so a folder of the user's own notes that happens to hold
//     a compendium is not trashed unseen.
//   - it does NOT (the user's own notes, a parent folder such as `Notes` after the Destination was changed
//     from `Notes/DS Compendium`): "This folder already has files in it", with NO trash button. "Cancel"
//     (the default) leaves everything as it is, "Sync into <folder>" adds the compendium beside the files.
//
// The safe default is "do nothing automatically": the first button takes the initial focus (§2.6).
// Nothing this modal does is itself destructive: the trash is a plugin concern the caller performs on
// `true`, and it is never permanent — main.ts hands the folder to `vault.trash(folder, false)`, which moves
// it into the vault's own `.trash` folder whatever Obsidian's "Deleted files" option says.
import { Notice } from 'obsidian';
import type { App } from 'obsidian';
import { DseModal } from '@/framework/kit';
import { DESTINATION_REFUSED_NOTICE, isVaultRootPath } from '@model/CompendiumDestination';
import type { FolderAssessment } from '@/data/CompendiumMigration';

/** What the window says about the folder: the counts `assessFolder` made when it opened. */
export type ExistingFolderFacts = Pick<FolderAssessment, 'filesInRoot' | 'compendiumFiles' | 'looksLikeCompendium'>;

const count = (n: number): string => n.toLocaleString('en-US');
const files = (n: number): string => (n === 1 ? '1 file' : `${count(n)} files`);

export class LegacyCompendiumModal extends DseModal {
	constructor(
		app: App,
		private root: string,
		private folder: ExistingFolderFacts,
		/** `true`: move the folder to the trash, then sync. `false`: sync into the folder as it is. Never called by "Cancel" or a dismissal. */
		private onChoice: (trashOldRoot: boolean) => void,
	) {
		super(app);
	}

	onOpen(): void {
		// SC-643 (D3): this window can offer to trash `root`. It is never shown for the vault
		// root, whatever constructed it (main.ts guards first; this is the backstop).
		if (isVaultRootPath(this.root)) {
			this.close();
			new Notice(DESTINATION_REFUSED_NOTICE, 8000);
			return;
		}
		if (this.folder.looksLikeCompendium) this.openCompendiumWindow();
		else this.openFilesWindow();
	}

	private openCompendiumWindow(): void {
		const total = this.folder.filesInRoot;
		const other = total - this.folder.compendiumFiles;
		this.setDseTitle('Existing compendium folder found');
		this.body.createEl('p', {
			text:
				`"${this.root}" already holds ${files(total)}, and this plugin has no sync record for it. ` +
				(other === 0
					? 'All of them look like compendium files.'
					: `${count(this.folder.compendiumFiles)} of them look like compendium files and ${count(other)} ${other === 1 ? 'does' : 'do'} not.`),
		});
		this.body.createEl('p', {
			text:
				`Moving it to the trash puts the whole folder${other === 0 ? '' : `, ${other === 1 ? 'that 1 other file' : `those ${count(other)} other files`} included,`} ` +
				`in the hidden ".trash" folder at the top of your vault. Nothing is deleted; you can move it back from there.`,
		});
		this.body.createEl('p', {
			text:
				`Keeping everything syncs the compendium into the folder as it is. Files you keep are never overwritten or ` +
				`deleted; any that collide with compendium paths are skipped and reported.`,
		});

		this.footer([
			{
				label: 'Keep everything',
				text: 'Keep everything',
				control: 'sync.legacy.keep',
				variant: 'accent',
				onClick: () => {
					this.close();
					this.onChoice(false);
				},
			},
			{
				label: 'Move old compendium to trash',
				text: 'Move old compendium to trash',
				control: 'sync.legacy.trash',
				variant: 'danger',
				onClick: () => {
					this.close();
					this.onChoice(true);
				},
			},
		]);
	}

	private openFilesWindow(): void {
		this.setDseTitle('This folder already has files in it');
		this.body.createEl('p', {
			text:
				`"${this.root}" already holds ${files(this.folder.filesInRoot)}. Sync adds the compendium beside ` +
				`${this.folder.filesInRoot === 1 ? 'it' : 'them'}. It never changes or removes a file that is already there.`,
		});
		this.body.createEl('p', {
			text:
				`If a compendium file would land on one of yours, yours is kept and the Sync reports it. To keep the ` +
				`compendium apart, cancel and choose another folder under Compendium > Destination folder in the plugin settings.`,
		});

		this.footer([
			{
				label: 'Cancel',
				text: 'Cancel',
				control: 'sync.legacy.cancel',
				variant: 'ghost',
				onClick: () => this.close(),
			},
			{
				label: `Sync into "${this.root}"`,
				text: `Sync into "${this.root}"`,
				control: 'sync.legacy.sync-into',
				variant: 'accent',
				onClick: () => {
					this.close();
					this.onChoice(false);
				},
			},
		]);
	}
}
