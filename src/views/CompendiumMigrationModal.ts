// SC-125 — the pre-7.0.0 compendium migration prompt, on the kit managedModal
// (DseModal), same shape as LegacyCompendiumModal and ResetEncounterModal.
//
// Three phases in one dialog, because the user needs to see the same numbers they
// approved while the work runs:
//   1. PREVIEW  — the dry run. Counts, a sample of real old → new pairs, and what
//                 will be left alone. Nothing has happened yet.
//   2. RUNNING  — a progress line and a Stop button. Stop finishes the file in
//                 flight and leaves everything already moved where it is (each
//                 rename is independently complete — there is no half state).
//   3. SUMMARY  — what moved, what was skipped, and WHICH FILES (review H3: the
//                 per-path lists live here, in collapsible sections, not only in a
//                 console.warn the user will never see).
//
// THE THING THIS DIALOG EXISTS TO PROTECT (review H2): a sync makes the migration
// impossible, because it CREATES every destination and each pending move then finds
// its target occupied. So no path out of this dialog may quietly fall through into a
// sync. "Not now" declines and stops; syncing without migrating is its own explicitly
// labelled button; and an aborted run's primary action is to FINISH, never to sync.
// Escape counts as "not now" at the preview (review M2) and as Stop during a run (GH #269), never as consent.
import type { App } from 'obsidian';
import { DseModal, collapsible } from '@/framework/kit';
import type { IconButtonHandle, IconButtonOptions } from '@/framework/kit';
import { landingRelative, linksSentence } from '@/data/CompendiumMigration';
import type { LinksSetting, MigrationPhase, MigrationPlan, MigrationReport } from '@/data/CompendiumMigration';

const SAMPLE_SIZE = 6;
/** Per-path lists are complete in the report NOTE; the dialog shows a readable slice. */
const LIST_LIMIT = 40;

export interface MigrationModalCallbacks {
	/** Run the plan. Resolves with the report; the modal shows the summary. `linksAutomatic` is the links setting
	 *  as read in the Move click, for the report (#339). Null: refused, because another compendium operation is
	 *  running (GH #146); the caller has told the user, and the preview stays open. */
	run: (
		onProgress: (done: number, total: number, phase?: MigrationPhase) => void,
		shouldAbort: () => boolean,
		linksAutomatic: LinksSetting,
	) => Promise<MigrationReport> | null;
	/** "Not now". Records the decline; does NOT sync. Escape, the X, a click outside or an unload at the preview is `dismissed(null)`. */
	decline: () => void;
	/** Explicit, labelled consent to sync without migrating. Links will break. */
	syncAnyway: () => void;
	/** After an aborted run: go round again with a fresh plan for the remainder. */
	finishRemaining: (report: MigrationReport) => void;
	/** After a complete run: the user asked for the sync. */
	syncAfter: (report: MigrationReport) => void;
	/** The dialog closed with no follow-up chosen: Escape, the X, a click outside, the plugin unloading, or Close on the
	 *  summary (of a finished or a stopped run). The report is null when it closed at the preview. If it closed
	 *  during a run, this comes when the run ends, with its report. A run that throws calls `failed` instead, and
	 *  closing the error screen calls nothing. */
	dismissed: (report: MigrationReport | null) => void;
	/** The run itself threw. The dialog shows an error state if it is still open; the caller logs/notices. */
	failed: (error: unknown) => void;
}

export class CompendiumMigrationModal extends DseModal {
	private aborted = false;
	private closed = false;
	/** True from when a run starts (Move was not refused) until it has ended. */
	private running = false;
	/** Set before the outcome goes to a callback (a footer button, a dismissal, a failed run, or the
	 *  report of a run whose window was closed), so that onClose does not report it again. */
	private answered = false;
	private lastReport: MigrationReport | null = null;

	constructor(
		app: App,
		private plan: MigrationPlan,
		private callbacks: MigrationModalCallbacks,
	) {
		super(app);
	}

	onOpen(): void {
		// GH #275: the steps after the preview focus their first button, so an Enter still held since Move would press Stop, then
		// Close. Repeats are ignored in the whole window; a new press works.
		this.lifecycle.registerDomEvent(this.containerEl, 'keydown', (evt) => {
			if (evt.repeat && evt.key === 'Enter') evt.preventDefault();
		});
		this.renderPreview();
	}

	/**
	 * Review M2. Escape (and any other close that isn't a button) used to do nothing
	 * at all: at the preview the caller was left waiting for a callback that never
	 * came, and mid-run the migration carried on rendering into a detached DOM. Now a
	 * dismissal is an answer — the conservative one. During a run it acts like Stop (GH #269).
	 */
	onClose(): void {
		this.closed = true;
		if (this.running) { // GH #269: like Stop. `runMigration` reports once the file in flight is done.
			this.aborted = true;
			return;
		}
		if (this.answered) return;
		this.answered = true;
		this.callbacks.dismissed(this.lastReport);
	}

	// -- phase 1 -------------------------------------------------------------
	private renderPreview(): void {
		this.setDseTitle('Move your compendium to the 7.0.0 layout');
		this.body.empty();

		const { renames, blocked, unmapped, alreadyInPlace } = this.plan;
		// read when the preview is drawn; the summary uses the value read when Move is clicked (`runMigration`)
		const automaticWhenDrawn = linksUpdateAutomatically(this.app);
		const updates = automaticWhenDrawn === true
			? `update the links in your own notes automatically`
			: automaticWhenDrawn === false
				? `offer to update the links in your own notes`
				: `update or offer to update the links in your own notes`; // unreadable: claims neither
		this.body.createEl('p', {
			text:
				`Version 7.0.0 reorganises the compendium: "Rules/Careers/Disciple.md" is now ` +
				`"career/disciple.md", and so on for every file. Moving your existing copies ` +
				`instead of replacing them lets Obsidian ${updates} — the plugin never edits a note you wrote.`,
		});
		if (automaticWhenDrawn === false && renames.length > 0) { // with nothing to move, nothing will be asked
			// GH #274: with the setting off, Obsidian asks about each moved file another note links to. The moves
			// rename files too (not only their folders), so no kind of link is promised to survive "Do not update".
			this.body.createEl('p', {
				cls: 'dse-migration__links-off',
				text:
					`Obsidian's "Automatically update internal links" setting (Settings → Files and links) ` +
					`is off. For each moved file that another note links to, Obsidian asks before it updates those ` +
					`links, and the move waits for your answer. Other compendium pages count as such notes, so that ` +
					`can be many questions. Choosing "Always update" turns that setting on: Obsidian does not ask ` +
					`about the files after that one, and your earlier answers still apply. ` +
					`If you choose "Do not update" for a file, links to it may stop working. ` +
					`To have every link updated without being asked, turn that setting on before you move.`,
			});
		} else if (automaticWhenDrawn === null && renames.length > 0) {
			// GH #274: the setting could not be read, so the window says what happens either way and claims neither.
			this.body.createEl('p', {
				cls: 'dse-migration__links-unknown',
				text:
					`Obsidian updates the links in your own notes without asking only when its "Automatically update ` +
					`internal links" setting (Settings → Files and links) is on. If it is off, Obsidian asks about each ` +
					`moved file that another note links to, and the move waits for your answer. Other compendium pages ` +
					`count as such notes, so that can be many questions. Choosing "Always update" turns that setting on: ` +
					`Obsidian does not ask about the files after that one, and your earlier answers still apply. ` +
					`If you choose "Do not update" for a file, links to it may stop working. To have every link updated ` +
					`without being asked, check that setting is on before you move.`,
			});
		}

		const list = this.body.createEl('ul', { cls: 'dse-migration__summary' });
		list.createEl('li', {
			text: `${renames.length} file(s) will be moved inside "${this.plan.root}".`,
		});
		const modified = renames.filter((rename) => rename.modified === true).length;
		if (modified > 0) {
			list.createEl('li', {
				text:
					`${modified} of them do not match the final legacy release — either you edited ` +
					`them, or you were on an older compendium release. They are moved too, and ` +
					`listed at the end so you can check them.`,
			});
		}
		if (blocked.length > 0) {
			list.createEl('li', {
				text: `${blocked.length} cannot move because something already sits at the new path — left in place.`,
			});
		}
		if (unmapped.length > 0) {
			list.createEl('li', {
				text:
					`${unmapped.length} file(s) have no 7.0.0 counterpart (index pages, book-level ` +
					`pages, anything of your own) — left exactly where they are.`,
			});
		}
		if (alreadyInPlace.length > 0) {
			list.createEl('li', {
				text: `${alreadyInPlace.length} file(s) are already at their 7.0.0 path — nothing to do for them.`,
			});
		}
		if (this.plan.backupCount > 0) {
			list.createEl('li', {
				text:
					`Before anything moves, ${this.plan.backupCount} file(s) — every one whose ` +
					`contents do not match the final legacy release — are copied to ` +
					`"${this.plan.backupFolder}", a new folder beside your compendium. Nothing you ` +
					`wrote into a compendium file can be lost, and that folder is yours to delete ` +
					`whenever you are satisfied.`,
			});
		} else {
			list.createEl('li', {
				text:
					'No backup folder is needed: every file being moved is byte-identical to the ' +
					'compendium release it came from, so there is nothing of yours inside them.',
			});
		}
		list.createEl('li', { text: 'Nothing is deleted. Not now, not later.' });

		if (renames.length > 0) {
			this.body.createEl('p', { text: 'For example:' });
			const sample = this.body.createEl('ul', { cls: 'dse-migration__sample' });
			for (const rename of this.plan.renames.slice(0, SAMPLE_SIZE)) {
				sample.createEl('li', { text: `${rename.oldRelative}  →  ${landingRelative(this.plan.root, rename)}` });
			}
			if (renames.length > SAMPLE_SIZE) {
				sample.createEl('li', { text: `…and ${renames.length - SAMPLE_SIZE} more.` });
			}
		}

		this.body.createEl('p', {
			cls: 'dse-migration__warning',
			text:
				'Syncing before you move these is a one-way door: the sync creates all the new ' +
				'files, and the move then has nowhere to go. "Not now" leaves everything alone ' +
				'and asks again next time you sync.',
		});

		this.footer([
			{
				label: 'Not now',
				text: 'Not now',
				control: 'migration.preview.not-now',
				onClick: () => {
					this.answered = true;
					this.close();
					this.callbacks.decline();
				},
			},
			{
				// SC-324: label IS the hover tooltip (one aria-label) — name, then the explanation.
				label:
					'Sync without moving: Downloads the new compendium and leaves your old files where they are. ' +
					'Links to compendium notes will stop working, and the move can no longer be done.',
				text: 'Sync without moving',
				control: 'migration.preview.sync-anyway',
				variant: 'danger',
				onClick: () => {
					this.answered = true;
					this.close();
					this.callbacks.syncAnyway();
				},
			},
			{
				label: `Move ${renames.length} file(s)`,
				text: `Move ${renames.length} file(s)`,
				control: 'migration.preview.move',
				variant: 'accent',
				disabled: renames.length === 0,
				onClick: () => {
					void this.runMigration();
				},
			},
		]);
	}

	/**
	 * GH #275: the footer of every step after the preview. Drawing a step removes the buttons of the one before, and a
	 * focused button takes the keyboard focus with it. The focus then goes to the step's first button (Stop, or Close),
	 * never to one that moves files or syncs. It counts as lost when nothing has it, or an element around the content
	 * (normally the page's body); focus still on a control, such as the window's X, is left alone.
	 */
	private footerWithFocus(buttons: IconButtonOptions[]): IconButtonHandle[] {
		const handles = this.footer(buttons);
		const active = this.containerEl.ownerDocument.activeElement;
		if (active === null || active.contains(this.contentEl)) handles[0].buttonEl.focus();
		return handles;
	}

	// -- phase 2 -------------------------------------------------------------
	private async runMigration(): Promise<void> {
		// GH #274: the links setting as it was when the run started. The summary reports on that, not on the setting at
		// the end: answering Obsidian's prompt with "Always update" turns it on mid-run, after some links were declined.
		const linksAutomaticAtRun = linksUpdateAutomatically(this.app);
		let progress: HTMLElement | null = null; // drawn once the run is accepted
		const run = this.callbacks.run(
			(done, total, phase) => {
				if (this.closed) return;
				progress?.setText(phase === 'backup'
					? `${done} / ${total} backed up`
					: `${done} / ${total} moved`);
			},
			() => this.aborted,
			linksAutomaticAtRun,
		);
		if (run === null) return;
		this.running = true;
		this.setDseTitle('Moving your compendium…');
		this.body.empty();
		progress = this.body.createEl('p', {
			text: this.plan.backupCount > 0
				? `0 / ${this.plan.backupCount} backed up`
				: `0 / ${this.plan.renames.length} moved`,
		});
		this.body.createEl('p', {
			text: 'You can stop at any point. Files already moved stay moved — each move is complete on its own.',
		});
		const [stop] = this.footerWithFocus([
			{
				label: 'Stop',
				text: 'Stop',
				control: 'migration.running.stop',
				variant: 'danger',
				onClick: () => {
					this.aborted = true;
					stop.setDisabled(true);
					stop.setLabel('Stopping…');
				},
			},
		]);

		let report: MigrationReport;
		try {
			report = await run;
		} catch (error: unknown) {
			// Review round 2, item 6. The engine swallows its own bookkeeping failures,
			// but something further out (a vault write refused, a storage error) can
			// still throw — and this promise had no catch, so the dialog sat on
			// "Moving your compendium…" forever with no way to learn what happened.
			this.renderFailure(error);
			return;
		} finally {
			this.running = false;
		}
		this.lastReport = report;
		// The dialog may have been dismissed while the run was in flight — rendering
		// into a detached DOM would swallow the result silently (review M2).
		if (this.closed) {
			this.answered = true;
			this.callbacks.dismissed(report);
			return;
		}
		this.renderSummary(report, linksAutomaticAtRun);
	}

	/** The run threw. Say so, say what is safe, and get out of the user's way. */
	private renderFailure(error: unknown): void {
		// `failed` IS the answer — so Escape from this screen closes quietly instead of
		// also firing the dismissal path and stacking a second, contradictory Notice on
		// top of the error one.
		this.answered = true;
		this.callbacks.failed(error);
		if (this.closed) return;
		this.setDseTitle('Migration could not finish');
		this.body.empty();
		this.body.createEl('p', {
			text:
				'Something went wrong part-way through. Files that had already been moved ' +
				'stayed moved and were recorded, and nothing was deleted — running ' +
				'"Migrate compendium from the pre-7.0.0 layout" again picks up where this ' +
				'left off. Do not sync the compendium first: syncing creates the new files, ' +
				'and the remaining moves would then have nowhere to go.',
		});
		this.body.createEl('p', {
			cls: 'dse-migration__error',
			text: error instanceof Error ? error.message : String(error),
		});
		this.footerWithFocus([
			{
				label: 'Close',
				text: 'Close',
				control: 'migration.error.close',
				onClick: () => {
					this.answered = true;
					this.close();
				},
			},
		]);
	}

	// -- phase 3 -------------------------------------------------------------
	private renderSummary(report: MigrationReport, linksAutomaticAtRun: LinksSetting): void {
		this.setDseTitle(report.aborted ? 'Migration stopped' : 'Compendium moved');
		this.body.empty();
		const list = this.body.createEl('ul', { cls: 'dse-migration__summary' });
		list.createEl('li', {
			text: movedLine(report.migrated.length, linksAutomaticAtRun),
		});
		if (report.alreadyInPlace.length > 0) {
			list.createEl('li', {
				text: `${report.alreadyInPlace.length} file(s) were already at their 7.0.0 path before this run.`,
			});
		}
		if (report.aborted) {
			list.createEl('li', {
				text:
					`${report.remaining} file(s) not moved. Finish them before syncing — a sync ` +
					`creates the new files, and the remaining moves then have nowhere to go.`,
			});
		}
		if (report.backedUp.length > 0) {
			list.createEl('li', {
				text:
					`${report.backedUp.length} file(s) were copied to "${report.backupFolder}" before ` +
					`anything moved. Delete that folder yourself once you are satisfied — nothing ` +
					`here ever touches it again.`,
			});
		} else if (!report.aborted) {
			list.createEl('li', {
				text: 'No backup was needed — none of the moved files differed from the release they came from.',
			});
		}
		list.createEl('li', {
			text: 'The old, now-empty folders are left behind on purpose — deleting folders is not something this does. Remove them yourself whenever you like.',
		});
		if (report.reportNotePath !== null) {
			list.createEl('li', {
				text: `The full per-file list is saved in your vault as "${report.reportNotePath}".`,
			});
		}

		// Review H3 — the lists themselves, not just their counts.
		this.pathSection(
			'migration.list.backed-up',
			`Backed up before the move — ${report.backedUp.length}`,
			'Your recovery path if the sync replaces something you had written.',
			report.backedUp.map((entry) => entry.backupPath));
		this.pathSection(
			'migration.list.moved-modified',
			`Moved, but different from the last legacy release — ${report.migratedModified.length}`,
			'Edited by you, or from an older release. The next sync replaces them with the current official text.',
			report.migratedModified.map((rename) => rename.toPath));
		this.pathSection(
			'migration.list.blocked',
			`Not moved — the new path was already occupied — ${report.blocked.length}`,
			'Left exactly as they were. Nothing was overwritten.',
			report.blocked.map((rename) => `${rename.fromPath}  →  ${rename.toPath}`));
		this.pathSection(
			'migration.list.failed',
			`Failed to move — ${report.failed.length}`,
			'Obsidian refused the move; these are still at their old paths.',
			report.failed.map((entry) => `${entry.fromPath} — ${entry.error}`));
		this.pathSection(
			'migration.list.unmapped',
			`Left in place — no 7.0.0 counterpart — ${report.unmapped.length}`,
			'Index pages, book-level pages, and anything of your own in that folder.',
			report.unmapped);

		this.footerWithFocus(report.aborted
			? [
				{
					label: 'Close',
					text: 'Close',
					control: 'migration.stopped.close',
					onClick: () => {
						this.answered = true;
						this.close();
						this.callbacks.dismissed(report);
					},
				},
				{
					label: `Finish moving the remaining ${report.remaining}`,
					text: `Finish moving the remaining ${report.remaining}`,
					control: 'migration.stopped.finish',
					variant: 'accent',
					onClick: () => {
						this.answered = true;
						this.close();
						this.callbacks.finishRemaining(report);
					},
				},
			]
			: [
				{
					label: 'Close',
					text: 'Close',
					control: 'migration.summary.close',
					onClick: () => {
						this.answered = true;
						this.close();
						this.callbacks.dismissed(report);
					},
				},
				{
					label: 'Sync the compendium now',
					text: 'Sync the compendium now',
					control: 'migration.summary.sync-now',
					variant: 'accent',
					onClick: () => {
						this.answered = true;
						this.close();
						this.callbacks.syncAfter(report);
					},
				},
			]);
	}

	/** `control` is the header button's stable e2e id (SC-441); the lists are collapsed by default and only draw when non-empty. */
	private pathSection(control: string, title: string, blurb: string, items: string[]): void {
		if (items.length === 0) return;
		const panel = collapsible(this.body, { title, open: false, control }, this.lifecycle);
		panel.contentEl.createEl('p', { text: blurb });
		const list = panel.contentEl.createEl('ul', { cls: 'dse-migration__paths' });
		for (const item of items.slice(0, LIST_LIMIT)) list.createEl('li', { text: item });
		if (items.length > LIST_LIMIT) {
			list.createEl('li', { text: `…and ${items.length - LIST_LIMIT} more — see the report note.` });
		}
	}
}

/** The summary's first line. GH #274: with the links setting off when the run started, Obsidian updated a link only
 *  when the user said to; with the setting unreadable, the line covers both values without claiming either (and
 *  there is nothing to say about links when nothing moved). */
function movedLine(moved: number, linksAutomatic: LinksSetting): string {
	if (moved === 0) return '0 file(s) moved.'; // no file moved, so no link to update, whatever the setting
	if (linksAutomatic === true) return `${moved} file(s) moved; links updated by Obsidian.`;
	return `${moved} file(s) moved. ${linksSentence(linksAutomatic)}`;
}

/** GH #274: Obsidian's "Automatically update internal links" setting (Files and links), which decides
 *  whether moving a file rewrites the links to it without asking. A boolean from `getConfig` is the setting
 *  (false: Obsidian asks). Not in Obsidian's public API, so anything else (no getConfig, one that throws, a
 *  value that is not a boolean) is null, and the window then states neither value. */
function linksUpdateAutomatically(app: App): LinksSetting {
	const vault = app.vault as unknown as { getConfig?: (key: string) => unknown };
	if (typeof vault.getConfig !== 'function') return null;
	try {
		const value = vault.getConfig('alwaysUpdateLinks');
		return typeof value === 'boolean' ? value : null;
	} catch {
		return null;
	}
}
