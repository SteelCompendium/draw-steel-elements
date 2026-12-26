// SC-191 impl spec §I slice 2 — Montage Test tracker through the REAL ElementPipeline, on
// the settled `roster`/`merged` design (spec §A). HeadView (cardHead + crest/deck/round-chip
// + the UNCHANGED canPersist-gated Reset menu), the BoardView grid (Heroes × rounds × Tally,
// read from `model.entries`), and the OutcomeBandView (verdict/tracks/rule/notes/brink,
// including the `pending` band model.ts's montageOutcome now returns at 0/0). Replaces the
// pre-SC-191 steppers-and-record-form suite (RoundTrackView/ParticipantsView, both deleted
// this slice).
//
// SLICE 2 SCOPE: every board write affordance the settled design puts on a cell (the
// open-socket quick-record trio, the per-row "Log an action" button, the correction/
// note-edit chip) is rendered real-disabled — the sheet that wires them is slice 4's job
// (brief §2). Tests below assert the STUB shape (a real, aria-labelled, disabled control)
// rather than a working record path; `montage-strip*`/`montage-sheet-log`-shaped behavior
// (the cheat-sheet strip, the guide panel, the chrome menu's five items, cx.roll) is NOT
// covered here — those land with the slices that build them (spec §I).
import * as fs from 'fs';
import * as path from 'path';
import { ElementPipeline } from '../../../src/framework/pipeline';
import type { ElementPipelineDeps } from '../../../src/framework/pipeline';
import type { BlockHost, RenderMode } from '../../../src/framework/host/BlockHost';
import { ReadingModeBlockHost } from '../../../src/framework/host/ReadingModeBlockHost';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import { createThemeService } from '../../../src/framework/seams/theme';
import { createPreferenceStore } from '../../../src/framework/seams/prefs';
import type { PrefsStorage } from '../../../src/framework/seams/prefs';
import { createReferenceService } from '../../../src/framework/seams/refs';
import { createValidationService } from '../../../src/framework/validation';
import { createSessionStore } from '../../../src/framework/session';
import { createElementRegistry } from '../../../src/framework/registry';
import type { RollService } from '../../../src/framework/roll/service';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { App, Plugin, Notice, Scope, makeFakeContext, parseYaml } from '../../mocks/obsidian';
import { montageElement } from '../../../src/elements/montage/definition';
import { MontageView } from '../../../src/elements/montage/view';
import { parse, nextHeroToAct } from '../../../src/elements/montage/model';
import { LogActionModal } from '../../../src/elements/montage/LogActionModal';
import { MontageAddHeroModal } from '../../../src/elements/montage/ConfigModals';
import DrawSteelAdmonitionPlugin, { registerFrameworkElementDefinitions } from 'main';
import { styleGuardFindings } from '../kit/styleGuard';
import montageYaml from '../../../src/elements/montage/example.yaml';
import montageMidYaml from '../../../src/elements/montage/fixture-mid.yaml';
import montageDoneYaml from '../../../src/elements/montage/fixture-done.yaml';
import montageFailedYaml from '../../../src/elements/montage/fixture-failed.yaml';
import montageOldShapeYaml from '../../../src/elements/montage/fixture-old-shape.yaml';
import { MOVING_ATTR } from '../../../src/framework/host/adoptView';

const MT_ALIASES = ['ds-montage'] as const;

function makeHost(overrides: Partial<BlockHost> = {}) {
	const replaceSource = jest.fn(async (_newSource: string) => true);
	const containerEl = document.createElement('div');
	const host = {
		mode: 'reading' as RenderMode,
		sourcePath: 'Note.md',
		containerEl,
		canPersist: true,
		addChild: (child: unknown) => child,
		getBlockInfo: () => ({ language: 'ds-montage', lineStart: 0, lineEnd: 12 }),
		replaceSource,
		blockKey: () => 'Note.md::ds-montage::0',
		...overrides,
	};
	return host as BlockHost & { containerEl: HTMLElement; replaceSource: typeof replaceSource };
}

/** Real service instances, same convention as counter.test.ts — montage declares no schema
 *  and has no compendium dep. `roll` is REQUIRED by ElementPipelineDeps but unused this
 *  slice (the roll-driven row lives in the slice-4 sheet, not the board). */
function makeDeps(): ElementPipelineDeps {
	const app = new App();
	const plugin = new Plugin(app);
	const storage: PrefsStorage = { get: async () => undefined, set: async () => {} };
	const prefs = createPreferenceStore(storage);
	const theme = createThemeService(prefs, plugin as any);
	const refs = createReferenceService(app as any, DEFAULT_SETTINGS);
	const validation = createValidationService();
	const session = createSessionStore();
	const roll: RollService = { resolve: () => ({ total: 0, tier: 1 }) } as unknown as RollService;
	return {
		app: app as any,
		plugin: plugin as any,
		settings: DEFAULT_SETTINGS,
		theme,
		prefs,
		refs,
		validation,
		session,
		roll,
	};
}

async function renderMontage(
	source: string = montageYaml,
	hostOverrides: Partial<BlockHost> = {},
	depsOverrides: Partial<ElementPipelineDeps> = {},
) {
	const pipeline = new ElementPipeline({ ...makeDeps(), ...depsOverrides });
	const host = makeHost(hostOverrides);
	await pipeline.run(montageElement, source, host);
	const root = host.containerEl.firstElementChild as HTMLElement;
	return { host, root };
}

// -- kit-DOM accessors --
const heroRows = (root: HTMLElement) => Array.from(root.querySelectorAll('.dse-mt__board-name'));
const heroRow = (root: HTMLElement, name: string) =>
	heroRows(root).find((el) => el.querySelector('.dse-mt__board-who')?.textContent === name) as HTMLElement;
const cellFor = (root: HTMLElement, hero: string, round: number) =>
	root.querySelector(`.dse-mt__cell[data-hero="${hero}"][data-round="${round}"]`) as HTMLElement;
const tallyFor = (root: HTMLElement, hero: string) =>
	root.querySelector(`.dse-mt__board-total[data-hero="${hero}"]`) as HTMLElement;
const tallyN = (tally: HTMLElement, kind: 'success' | 'failure') =>
	tally.querySelector(`.dse-mt__tally[data-kind="${kind}"] .dse-mt__tally-n`)?.textContent;
const outcomeBand = (root: HTMLElement) => root.querySelector('.dse-mt__outcome') as HTMLElement;
const verdictWord = (root: HTMLElement) => outcomeBand(root).querySelector('.dse-mt__verdict-word') as HTMLElement;
const verdictEyebrow = (root: HTMLElement) =>
	outcomeBand(root).querySelector('.dse-mt__verdict-eyebrow') as HTMLElement;
const trackSlots = (root: HTMLElement, kind: 'success' | 'failure') =>
	Array.from(outcomeBand(root).querySelectorAll(`.dse-mt__track[data-kind="${kind}"] .dse-mt__track-slot`));
/** SC-334: the Log an action… sheet's field labels, in DOM order. */
const sheetFieldLabels = (modalEl: HTMLElement) =>
	Array.from(modalEl.querySelectorAll('.dse-mt__sheet-field .dse-mt__sheet-label')).map((l) => l.textContent);
const progTail = (root: HTMLElement, kind: 'success' | 'failure') =>
	outcomeBand(root).querySelector(`.dse-mt__prog[data-kind="${kind}"] .dse-mt__prog-tail`)?.textContent;

describe('T-6: montage ElementDefinition (spec §4)', () => {
	test('id/name/aliases/shape match the brief; persisted with serialize, NO schema, no auto ref-resolution', () => {
		expect(montageElement.id).toBe('montage');
		expect(montageElement.name).toBe('Montage Test tracker');
		expect(montageElement.aliases).toEqual([...MT_ALIASES]);
		expect(montageElement.shape).toBe('persisted');
		expect(montageElement.schema).toBeUndefined();
		expect(montageElement.autoResolveRefs).toBe(false);
		expect(montageElement.serialize).toBeDefined();
	});

	test('createView returns a MontageView', () => {
		const deps = makeDeps();
		const host = makeHost();
		const cx = {
			app: deps.app,
			plugin: deps.plugin,
			settings: deps.settings,
			host,
			mode: host.mode,
			theme: deps.theme,
			prefs: deps.prefs,
			refs: deps.refs,
			session: deps.session,
		};
		expect(montageElement.createView(cx as any)).toBeInstanceOf(MontageView);
	});
});

describe('SC-191 slice 2: HeadView (cardHead + crest/deck/round-chip)', () => {
	test('root carries data-dse-element="montage" + theme; ONE .dse-mt', async () => {
		const { root } = await renderMontage();
		expect(root.getAttribute('data-dse-element')).toBe('montage');
		expect(root.getAttribute('data-dse-theme')).toBe('steel');
		expect(root.querySelectorAll('.dse-mt')).toHaveLength(1);
	});

	test('title, deck (party size + "one action each per round"), and the round chip render from the fixture', async () => {
		const { root } = await renderMontage();
		const name = root.querySelector('.dse-head__primary--left') as HTMLElement;
		expect(name.textContent).toBe('Cross the Ashfall Wastes');
		expect(root.querySelector('.dse-head__eyebrow--left')?.textContent).toBe('Montage Test');
		expect(root.querySelector('.dse-head__deck--left')?.textContent).toBe('1 hero · one action each per round');
		expect(root.querySelector('.dse-head__eyebrow--right')?.textContent).toBe('Round 1 / 2');
		expect(root.querySelector('.dse-crest__glyph')?.getAttribute('data-icon')).toBe('hourglass');
	});

	test('the round chip reads "Complete" once the montage is total-success, and the head crest switches to trophy', async () => {
		const { root } = await renderMontage(montageDoneYaml);
		expect(root.querySelector('.dse-head__eyebrow--right')?.textContent).toBe('Complete');
		expect(root.querySelector('.dse-crest__glyph')?.getAttribute('data-icon')).toBe('trophy');
	});

	test('an unnamed montage heads as plain "Montage Test" — no dangling colon, no duplicated eyebrow', async () => {
		const { root } = await renderMontage('success_limit: 5\nfailure_limit: 3');
		const name = root.querySelector('.dse-head__primary--left') as HTMLElement;
		expect(name.textContent).toBe('Montage Test');
		expect(root.querySelector('.dse-head__eyebrow--left')).toBeNull();
	});

	test('the description brief renders through ElementView.renderMarkdown into .dse-mt__brief; absent when unauthored', async () => {
		const { root } = await renderMontage(montageMidYaml);
		const brief = root.querySelector('.dse-mt__brief-text') as HTMLElement;
		expect(brief.textContent).toContain('Forty miles of volcanic waste');

		const { root: bare } = await renderMontage(montageYaml);
		expect(bare.querySelector('.dse-mt__brief')).toBeNull();
	});
});

describe('SC-191 slice 2: BoardView (Heroes × rounds × Tally, read from model.entries)', () => {
	test('one row per participant, one column per round — Kira × 2 rounds from the default fixture', async () => {
		const { root } = await renderMontage();
		expect(heroRows(root)).toHaveLength(1);
		expect(heroRow(root, 'Kira')).toBeDefined();
		expect(cellFor(root, 'Kira', 1)).toBeDefined();
		expect(cellFor(root, 'Kira', 2)).toBeDefined();
	});

	// review-1 round 3 HIGH-1 part 2: the geometry seam's own round-track literal now
	// nests `var(--dse-mt-colmin, 5.2em)` (the fallback keeps every non-coarse pointer's
	// layout byte-identical) rather than a bare `5.2em`, so the coarse-pointer block can
	// widen the column for the 44px quick trio without a second seam. jsdom has no layout
	// engine — this pins the STRING the seam hands to the sheet, not the resulting pixel
	// width (that is `assertMontageCoarseContainment` in shoot.mjs, a real-Chromium gate).
	test('the geometry seam (`--dse-mt-cols`) nests `--dse-mt-colmin` in each round track (review-1 round-3 HIGH-1)', async () => {
		const { root } = await renderMontage(montageMidYaml); // rounds: 3
		const board = root.querySelector('.dse-mt__board') as HTMLElement;
		const cols = board.style.getPropertyValue('--dse-mt-cols');
		expect(cols.match(/minmax\(var\(--dse-mt-colmin, 5\.2em\), 1fr\)/g)).toHaveLength(3);
	});

	// SC-326 r3 (review MED-1): the Tally track's floor is its content. A fixed 4.4em floor left the
	// chips overflowing their cell, flush against the frame at full scroll, once the round columns'
	// floors outgrew the frame (no free space for `auto` to grow into). The string is what jsdom can
	// pin; the geometry is `assertMontageBoardScroll`'s content-inside-cell check.
	test('the Tally track is `minmax(max-content, auto)`, never a fixed floor (SC-326 r3 MED-1)', async () => {
		const { root } = await renderMontage(montageMidYaml);
		const cols = (root.querySelector('.dse-mt__board') as HTMLElement).style.getPropertyValue('--dse-mt-cols');
		expect(cols.endsWith(' minmax(max-content, auto)')).toBe(true);
		expect(cols).not.toContain('4.4em');
	});

	test('a past round WITH an entry renders the seal glyph + skill, no note mark', async () => {
		const { root } = await renderMontage(montageMidYaml);
		const cell = cellFor(root, 'Kira', 1);
		expect(cell.getAttribute('data-kind')).toBe('success');
		expect(cell.querySelector('.dse-mt__cell-glyph')?.getAttribute('data-icon')).toBe('check');
		expect(cell.querySelector('.dse-mt__cell-skill')?.textContent).toBe('Nature');
		expect(cell.querySelector('.dse-mt__cell-notemark')).toBeNull();
	});

	test('a NOTED entry carries the permanent dog-eared-page mark, titled with the note text', async () => {
		const { root } = await renderMontage(montageMidYaml);
		const cell = cellFor(root, 'Osric', 1);
		expect(cell.getAttribute('data-kind')).toBe('failure');
		expect(cell.getAttribute('data-noted')).toBe('on');
		const mark = cell.querySelector('.dse-mt__cell-notemark') as HTMLElement;
		expect(mark.getAttribute('data-icon')).toBe('sticky-note');
		expect(mark.getAttribute('title')).toContain('Turned an ankle');
	});

	test('an assist entry renders the ringed-plus glyph', async () => {
		const { root } = await renderMontage(montageMidYaml);
		const cell = cellFor(root, 'Osric', 2);
		expect(cell.getAttribute('data-kind')).toBe('assist');
		expect(cell.querySelector('.dse-mt__cell-glyph')?.getAttribute('data-icon')).toBe('circle-plus');
	});

	// review-1 MED-2: the empty CURRENT-round cell renders the quick trio (three real
	// `<button>`s) as children — `role="button"` here is one of the ARIA roles with
	// Children Presentational: True (ARIA 1.2 §5.2.7), which would prune the trio's own
	// `role="group"` and all three buttons' labels from the accessibility tree. This cell
	// shape therefore carries NO role/tabindex at all, on either host — on a READ-ONLY
	// host it is a fully inert plain `div`; the trio's own three real, aria-labelled,
	// disabled buttons are what announces the read-only state, not this wrapper.
	// review-1 (round 3) LOW-1: nor does it carry an `aria-label` — ARIA 1.2 prohibits an
	// accessible name on a role-less (`generic`) node, and the trio's own buttons already
	// name every action.
	test('read-only host: the open socket carries no role/tabindex/aria-label — never a dead-end live control, never a real <button>', async () => {
		const { root } = await renderMontage(montageMidYaml, { canPersist: false });
		const cell = cellFor(root, 'Kira', 3);
		expect(cell.tagName).toBe('DIV');
		expect(cell.classList.contains('dse-btn')).toBe(false);
		expect(cell.hasAttribute('role')).toBe(false);
		expect(cell.hasAttribute('tabindex')).toBe(false);
		expect(cell.hasAttribute('aria-disabled')).toBe(false);
		expect(cell.hasAttribute('aria-label')).toBe(false);
		expect(cell.querySelector('.dse-mt__cell-hint')?.textContent).toBe('to act');
	});

	// Fix-round-1 M-1: a RECORDED cell is the same `div[role=button]` shape — never `.dse-btn`
	// chrome or `opacity:.5` dimming the seal/skill/note-mark it is displaying. SLICE 4:
	// read-only stays `aria-disabled`.
	test('read-only host: a recorded cell is also `div[role=button][tabindex=0][aria-disabled=true]`, never a real <button>', async () => {
		const { root } = await renderMontage(montageMidYaml, { canPersist: false });
		const cell = cellFor(root, 'Kira', 1);
		expect(cell.tagName).toBe('DIV');
		expect(cell.classList.contains('dse-btn')).toBe(false);
		expect(cell.getAttribute('role')).toBe('button');
		expect(cell.getAttribute('tabindex')).toBe('0');
		expect(cell.getAttribute('aria-disabled')).toBe('true');
	});

	// SLICE 4: on a writable host the open socket is a LIVE control — a click opens the
	// sheet pre-filled hero=Kira round=3 (spec §D "the cell itself… log an action"), and
	// `aria-disabled` is gone entirely (never present-but-false — absent, matching the
	// board's own read-only convention elsewhere).
	test('writable host: clicking the open socket opens the Log an action… sheet pre-filled for this hero/round, no aria-disabled', async () => {
		const { root } = await renderMontage(montageMidYaml);
		const cell = cellFor(root, 'Kira', 3);
		expect(cell.hasAttribute('aria-disabled')).toBe(false);
		cell.click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		expect(modalEl.classList.contains('dse-mt__sheet')).toBe(true);
		// SC-334: the hero and round are fixed at open and stated in the title — the sheet
		// carries no Hero/Round chips to pre-select any more.
		expect(modalEl.querySelector('.dse-modal__title')?.textContent).toBe('Kira · round 3');
		expect(sheetFieldLabels(modalEl)).toEqual(['Result', 'Skill', 'Note']);
	});

	// SLICE 4: clicking a RECORDED cell opens the sheet in EDIT mode, pre-filled from the
	// existing entry — Scott's original ticket case ("that 13 was really a 17").
	test('writable host: clicking a recorded cell opens the sheet in edit mode, pre-filled from the entry, with Remove offered', async () => {
		const { root } = await renderMontage(montageMidYaml);
		const cell = cellFor(root, 'Kira', 1); // success · Nature (fixture-mid.yaml)
		cell.click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		// FIX ROUND 3 (M-4): the TITLE names the row being written ("Kira · round 1"),
		// not a repeat of the eyebrow — the eyebrow carries "Correct" instead.
		expect(modalEl.querySelector('.dse-modal__title')?.textContent).toBe('Kira · round 1');
		expect(modalEl.querySelector('.dse-mt__sheet-eyebrow')?.textContent).toBe('Correct');
		expect(modalEl.querySelector('.dse-mt__sheet-sub')?.textContent).toBe('recorded as a success with Nature');
		const skillInput = modalEl.querySelector('input[aria-label="Skill used"]') as HTMLInputElement;
		expect(skillInput.value).toBe('Nature');
		expect(modalEl.querySelector('button[aria-label="Remove this action"]')).not.toBeNull();
	});

	test('a FUTURE round with no entry renders a plain dash, never a button', async () => {
		const { root } = await renderMontage();
		const cell = cellFor(root, 'Kira', 2);
		expect(cell.tagName).toBe('DIV');
		expect(cell.querySelector('.dse-mt__cell-glyph--none')).not.toBeNull();
	});

	test('the tally column sums this hero\'s own entries — Kira 2✓/0✕, Osric 0✓/1✕ on the mid fixture', async () => {
		const { root } = await renderMontage(montageMidYaml);
		const kira = tallyFor(root, 'Kira');
		expect(tallyN(kira, 'success')).toBe('2');
		expect(tallyN(kira, 'failure')).toBe('0');
		const osric = tallyFor(root, 'Osric');
		expect(tallyN(osric, 'success')).toBe('0');
		expect(tallyN(osric, 'failure')).toBe('1');
	});

	test('a complete montage (done fixture) shows every past-round cell as "past" even in the last round, and stands the row-log control down', async () => {
		const { root } = await renderMontage(montageDoneYaml);
		expect(cellFor(root, 'Kira', 3).getAttribute('data-state')).toBe('past');
		// Yenna took no action in round 3 (montage ended at round 3's total success) — a
		// plain dash, never an open socket, once the montage is complete.
		const yennaR3 = cellFor(root, 'Yenna', 3);
		expect(yennaR3.tagName).toBe('DIV');
		expect(yennaR3.querySelector('.dse-mt__cell-skill--none')?.textContent).toBe('no action');
	});

	test('read-only host: "add a hero" and every per-row "Log an action" control are real, aria-labelled, and real-disabled', async () => {
		const { root } = await renderMontage(montageYaml, { canPersist: false });
		const addHero = root.querySelector('.dse-mt__board-addhero') as HTMLButtonElement;
		expect(addHero.tagName).toBe('BUTTON');
		expect(addHero.disabled).toBe(true);
		expect(addHero.getAttribute('aria-label')).toBe('Add a hero');

		const rowAct = heroRow(root, 'Kira').querySelector('.dse-mt__board-rowact') as HTMLButtonElement;
		expect(rowAct.disabled).toBe(true);
		expect(rowAct.getAttribute('aria-label')).toBe('Log an action for Kira');
	});

	// SLICE 4: on a writable host, "add a hero" opens the small add-hero modal — the SAME
	// action the ⋯ chrome item's "Add a hero" fires (spec §D: the board-corner "+" IS one
	// of the SC-169 chrome items).
	test('writable host: "add a hero" opens the add-hero modal; typing a name and confirming appends a roster entry and persists', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage();
		const addHero = root.querySelector('.dse-mt__board-addhero') as HTMLButtonElement;
		expect(addHero.disabled).toBe(false);
		addHero.click();

		const modalEl = document.body.lastElementChild as HTMLElement;
		const input = modalEl.querySelector('input[aria-label="Hero\'s name"]') as HTMLInputElement;
		input.value = 'Osric';
		input.dispatchEvent(new Event('input'));
		(modalEl.querySelector('button[aria-label="Add"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect(heroRows(rebuilt).map((el) => el.querySelector('.dse-mt__board-who')?.textContent)).toContain('Osric');
		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		jest.useRealTimers();
	});

	// SLICE 4: the per-row control opens the sheet for THIS hero. With no entry yet for the
	// current round it is a NEW record (pre-filled hero+round); with one already logged it
	// is an EDIT of that entry — never a duplicate (spec §D: "the touch/narrow path to the
	// same sheet a cell socket opens").
	test('writable host: the per-row "Log an action" control opens the sheet for that hero — new mode when nothing is logged yet this round', async () => {
		const { root } = await renderMontage(montageMidYaml);
		const rowAct = heroRow(root, 'Bram').querySelector('.dse-mt__board-rowact') as HTMLButtonElement;
		expect(rowAct.disabled).toBe(false);
		rowAct.click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		// FIX ROUND 3 (M-4): the TITLE names the row it will write ("Bram · round 3" —
		// the fixture's current round); the eyebrow carries "Log an action" instead.
		expect(modalEl.querySelector('.dse-modal__title')?.textContent).toBe('Bram · round 3');
		expect(modalEl.querySelector('.dse-mt__sheet-eyebrow')?.textContent).toBe('Log an action');
		// SC-334: Bram is not the next hero to act (Kira is, on mid), so the sub-line must not
		// claim he is — it names the round kind, which is true for every opener.
		expect(modalEl.querySelector('.dse-mt__sheet-sub')?.textContent).toBe('the round in play');
	});

	test('with no participants authored, the board renders an explanatory empty row instead of throwing', async () => {
		const { root } = await renderMontage('title: Empty Run\nsuccess_limit: 5\nfailure_limit: 3');
		expect(heroRows(root)).toHaveLength(0);
		expect(root.querySelector('.dse-mt__board-empty')?.textContent).toContain('No heroes yet');
	});

	// Fix-round-1 M-4: `role="table"` had no owned `role="row"`/`role="cell"` children — an
	// invalid ARIA mapping, worse than no role at all. Dropped entirely; the per-cell
	// aria-labels already carry hero/round/result. The tally's two bare numeral spans are
	// aria-hidden now — `.dse-mt__board-total`'s own aria-label is the one readable name.
	test('a11y (M-4): the board carries no role="table"; the per-hero tally has one readable aria-label and its numeral spans are aria-hidden', async () => {
		const { root } = await renderMontage(montageMidYaml);
		expect(root.querySelector('.dse-mt__board')?.getAttribute('role')).toBeNull();
		const kira = tallyFor(root, 'Kira');
		expect(kira.getAttribute('aria-label')).toBe('Kira: 2 successes, 0 failures');
		expect(kira.querySelectorAll('.dse-mt__tally[aria-hidden="true"]')).toHaveLength(2);

		const osric = tallyFor(root, 'Osric');
		expect(osric.getAttribute('aria-label')).toBe('Osric: 0 successes, 1 failure');
	});

	// Fix-round-1 L-6: a duplicate hero+round entry used to render ONE cell (`.find`, first
	// match) but tally BOTH (`.filter`, every match) — the two layers disagreed about how
	// many tests happened. `entriesForHero` now dedupes once, shared by both.
	test('L-6: a duplicate hero+round entry renders exactly one cell (first wins) AND is counted only once in the tally — board and tally agree', async () => {
		const { root } = await renderMontage(
			[
				'rounds: 1',
				'success_limit: 5',
				'failure_limit: 3',
				'participants:',
				'  - name: Kira',
				'    skills_used: []',
				'entries:',
				'  - hero: Kira',
				'    round: 1',
				'    result: success',
				'    skill: Nature',
				'  - hero: Kira', // duplicate hero+round — first (success) wins
				'    round: 1',
				'    result: failure',
				'current_round: 1',
			].join('\n'),
		);
		const cell = cellFor(root, 'Kira', 1);
		expect(cell.getAttribute('data-kind')).toBe('success');
		expect(cell.querySelector('.dse-mt__cell-skill')?.textContent).toBe('Nature');
		const kira = tallyFor(root, 'Kira');
		expect(tallyN(kira, 'success')).toBe('1');
		expect(tallyN(kira, 'failure')).toBe('0');
	});

	// Fix-round-1 L-2: an entry whose `result` is a Director typo — preserved through
	// parse→serialize (model.ts), never dropped — renders on the board exactly like
	// "nothing recorded" (`data-kind="none"`, the dash face), but its note is NOT lost: the
	// note mark still shows on the cell itself.
	test('L-2: an entry with an unrecognised result renders as `data-kind="none"` (the dash face), and its note mark still shows', async () => {
		const { root } = await renderMontage(
			[
				'rounds: 1',
				'success_limit: 5',
				'failure_limit: 3',
				'participants:',
				'  - name: Osric',
				'    skills_used: []',
				'entries:',
				'  - hero: Osric',
				'    round: 1',
				'    result: sucess', // typo — preserved, rendered as none
				'    note: Turned an ankle.',
				'current_round: 1',
			].join('\n'),
		);
		const cell = cellFor(root, 'Osric', 1);
		expect(cell.getAttribute('data-kind')).toBe('none');
		expect(cell.getAttribute('data-noted')).toBe('on');
		expect(cell.querySelector('.dse-mt__cell-notemark')?.getAttribute('title')).toBe('Turned an ankle.');
		expect(cell.querySelector('.dse-mt__cell-glyph--none')).not.toBeNull();
	});
});

// SC-299 R-1/R-2 — bullet 1 ("quick-entry buttons in cells are missing") and bullet 2
// ("unable to edit previous rounds"), the mock's own open-socket quick trio
// (mock6.js:1841-1856, round2.css:307-333) restored, plus a new writable-host edit target
// on an empty PAST-round cell. `rounds: 4, current_round: 2` gives every state this slice
// touches in one small fixture: Bram round 1 is an empty PAST cell (edit target, R-2);
// Bram round 2 is the empty CURRENT cell (the quick trio, R-1) — Kira already has a round
// 2 entry, so `nextHeroToAct` reads Bram deterministically before AND after a round-1
// write lands, the R-2 "does not disturb nextHeroToAct" proof; round 3/4 stay empty FUTURE
// cells (unaffected — the ticket says "previous rounds").
const QUICK_TRIO_FIXTURE = [
	'rounds: 4',
	'success_limit: 6',
	'failure_limit: 3',
	'participants:',
	'  - name: Kira',
	'    skills_used: []',
	'  - name: Bram',
	'    skills_used: []',
	'entries:',
	'  - hero: Kira',
	'    round: 1',
	'    result: success',
	'  - hero: Kira',
	'    round: 2',
	'    result: success',
	'current_round: 2',
].join('\n');

describe('SC-299 R-1: the open-socket quick trio (mock6.js:1841-1856, round2.css:307-333)', () => {
	test('an empty current-round cell renders three .dse-mt__quick buttons with the exact aria-labels and glyph shapes; clicking success writes one entry and does not open the sheet', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(QUICK_TRIO_FIXTURE);
		const cell = cellFor(root, 'Bram', 2); // current round, empty — the open socket
		const buttons = Array.from(cell.querySelectorAll('.dse-mt__quick')) as HTMLButtonElement[];
		expect(buttons).toHaveLength(3);
		expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
			'Log a success for Bram in round 2',
			'Log a failure for Bram in round 2',
			'Log an assist for Bram in round 2',
		]);
		expect(buttons.map((b) => b.getAttribute('data-kind'))).toEqual(['success', 'failure', 'assist']);
		// Colourblind rule (Scott is colourblind, file header): glyph SHAPE is the primary
		// channel — each button carries the SAME check/x/ringed-plus vocabulary a recorded
		// cell's own seal uses (RESULT_ICON), not just its colour.
		expect(buttons.map((b) => b.querySelector('.dse-btn__icon')?.getAttribute('data-icon'))).toEqual([
			'check',
			'x',
			'circle-plus',
		]);

		// A modal from an earlier test in this suite can still be sitting in
		// `document.body` (nothing here closes it) — snapshot the LAST child by
		// reference rather than asserting global absence of `.dse-mt__sheet`.
		const bodyLastBefore = document.body.lastElementChild;
		const successBtn = cell.querySelector('.dse-mt__quick[data-kind="success"]') as HTMLButtonElement;
		successBtn.click();
		// One tap logs exactly once — never both the quick write AND the sheet (the
		// stopPropagation half of the nesting fix, BoardView.ts).
		expect(document.body.lastElementChild).toBe(bodyLastBefore);
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		const rebuiltCell = cellFor(rebuilt, 'Bram', 2);
		expect(rebuiltCell.getAttribute('data-kind')).toBe('success');
		expect(rebuiltCell.querySelector('.dse-mt__cell-skill')?.textContent ?? '').toBe(''); // no skill
		const bram = tallyFor(rebuilt, 'Bram');
		expect(tallyN(bram, 'success')).toBe('1');
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).not.toContain('skill:'); // no skill/note key on a quick-logged entry
		expect(written).not.toContain('note:');
		jest.useRealTimers();
	});

	test('clicking the cell surface outside the trio still opens the sheet in new mode', async () => {
		const { root } = await renderMontage(QUICK_TRIO_FIXTURE);
		const cell = cellFor(root, 'Bram', 2);
		cell.click(); // the cell's own click target, not a child button
		const modalEl = document.body.lastElementChild as HTMLElement;
		expect(modalEl.classList.contains('dse-mt__sheet')).toBe(true);
		expect(modalEl.querySelector('.dse-modal__title')?.textContent).toBe('Bram · round 2');
	});

	// review-1 MED-2: `role="button"` on the cell is one of the ARIA roles with Children
	// Presentational: True (ARIA 1.2 §5.2.7) — it would prune the trio's own `role="group"`
	// and all three buttons' labels from the accessibility tree, so a screen-reader user
	// would never learn the quick trio exists. The empty current-round cell therefore
	// carries no role/tabindex at all; the trio's own controls are the genuine, announced,
	// first-class ones.
	test('the empty current-round cell itself carries no role — the trio is the announced control, not this wrapper', async () => {
		const { root } = await renderMontage(QUICK_TRIO_FIXTURE);
		const cell = cellFor(root, 'Bram', 2);
		expect(cell.hasAttribute('role')).toBe(false);
		expect(cell.hasAttribute('tabindex')).toBe(false);
		expect(cell.querySelector('.dse-mt__cell-quick')?.getAttribute('role')).toBe('group');
		expect(cell.querySelectorAll('.dse-mt__quick')).toHaveLength(3);
	});

	test('read-only host: the three quick buttons exist, real-disabled, never hidden (owner ruling I-6)', async () => {
		const { root } = await renderMontage(QUICK_TRIO_FIXTURE, { canPersist: false });
		const cell = cellFor(root, 'Bram', 2);
		const buttons = Array.from(cell.querySelectorAll('.dse-mt__quick')) as HTMLButtonElement[];
		expect(buttons).toHaveLength(3);
		for (const b of buttons) expect(b.disabled).toBe(true);
	});

	test('keyboard: Enter on a focused quick button logs (never opens the sheet); Enter on the cell opens the sheet only', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(QUICK_TRIO_FIXTURE);
		const cell = cellFor(root, 'Bram', 2);
		const successBtn = cell.querySelector('.dse-mt__quick[data-kind="success"]') as HTMLButtonElement;
		// A modal from an earlier test can still be sitting in `document.body` — snapshot
		// the last child by reference rather than asserting global absence.
		const bodyLastBefore = document.body.lastElementChild;

		// A real browser fires `keydown` (bubbles to the cell) BEFORE synthesizing the
		// button's own `click` — the cell's keydown handler has to recognise the target is
		// inside `.dse-mt__cell-quick` and step aside (BoardView.ts's own doc).
		successBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
		expect(document.body.lastElementChild).toBe(bodyLastBefore);
		// …then the button's native activation fires its `click` — jsdom does not
		// synthesize this itself (unlike a real browser), so it is dispatched directly,
		// matching the kit's own iconButton.test.ts convention for "keyboard activates".
		successBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(document.body.lastElementChild).toBe(bodyLastBefore);
		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect(tallyN(tallyFor(rebuilt, 'Bram'), 'success')).toBe('1');

		// Enter on the CELL itself (not a quick button) still opens the sheet — the
		// pre-existing control, unaffected by the trio's nesting fix.
		cellFor(rebuilt, 'Bram', 2).dispatchEvent(
			new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
		);
		const opened = document.body.lastElementChild;
		expect(opened).not.toBe(bodyLastBefore);
		expect(opened?.classList.contains('dse-mt__sheet')).toBe(true);
		jest.useRealTimers();
	});
});

describe('SC-299 R-2: an empty PAST-round cell becomes an edit target', () => {
	test('opens the sheet pre-filled { kind: new, hero, round } for THIS cell\'s round (not current_round), carries role=button and the plus editmark; logging into it lands the right round without disturbing nextHeroToAct', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(QUICK_TRIO_FIXTURE); // current_round: 2
		const cell = cellFor(root, 'Bram', 1); // past, empty — Bram never acted round 1
		expect(cell.getAttribute('role')).toBe('button');
		expect(cell.getAttribute('tabindex')).toBe('0');
		expect(cell.hasAttribute('aria-disabled')).toBe(false);
		expect(cell.getAttribute('aria-label')).toBe('Bram, round 1: nothing logged — log an action');
		// The round-in-play affordance (the quick trio) never leaks onto a past cell —
		// R-2's own scope line ("no quick trio there").
		expect(cell.querySelector('.dse-mt__cell-quick')).toBeNull();
		const editMark = cell.querySelector('.dse-mt__cell-editmark') as HTMLElement;
		expect(editMark).not.toBeNull();
		expect(editMark.getAttribute('data-icon')).toBe('plus'); // plus, never the pencil a correction uses
		expect(editMark.getAttribute('aria-hidden')).toBe('true');

		cell.click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		expect(modalEl.classList.contains('dse-mt__sheet')).toBe(true);
		// SC-334: the title states the PAST round this cell writes, and the sub-line says so
		// in words rather than claiming "the round in play".
		expect(modalEl.querySelector('.dse-modal__title')?.textContent).toBe('Bram · round 1');
		expect(modalEl.querySelector('.dse-mt__sheet-sub')?.textContent).toBe('a round already played');
		(modalEl.querySelector('.dse-optchip[data-kind="success"]') as HTMLButtonElement).click();
		(modalEl.querySelector('button[aria-label="Log"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		// Lands as ROUND 1, not current_round (2) — the sheet writes whatever round opened it
		// and logMontageEntry does not care which round (R-2's own doc).
		expect(cellFor(rebuilt, 'Bram', 1).getAttribute('data-kind')).toBe('success');
		expect(tallyN(tallyFor(rebuilt, 'Bram'), 'success')).toBe('1');
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('round: 1');
		// nextHeroToAct filters on current_round (2), not round: a round-1 write must not
		// touch it — Bram still has no round-2 entry, so he is still next to act this round.
		expect(written).toContain('current_round: 2');
		expect(nextHeroToAct(parse(parseYaml(written), written))).toBe('Bram');
		jest.useRealTimers();
	});

	test('a FUTURE-round empty cell stays inert (no role) — the ticket says "previous rounds"', async () => {
		const { root } = await renderMontage(QUICK_TRIO_FIXTURE); // rounds: 4, current_round: 2
		const cell = cellFor(root, 'Kira', 4); // future, empty
		expect(cell.hasAttribute('role')).toBe(false);
		expect(cell.hasAttribute('tabindex')).toBe(false);
		expect(cell.querySelector('.dse-mt__cell-editmark')).toBeNull();
		expect(cell.querySelector('.dse-mt__cell-quick')).toBeNull();
	});

	test('an empty cell on a COMPLETE montage stays inert (no role) — the review-2 M-1 write path stays closed once the bar has stood down', async () => {
		const { root } = await renderMontage(montageDoneYaml); // limit-ended mid-round 3
		const cell = cellFor(root, 'Yenna', 3); // Yenna never got a round-3 entry
		expect(cell.getAttribute('data-state')).toBe('past'); // complete forces every cell 'past'
		expect(cell.hasAttribute('role')).toBe(false);
		expect(cell.hasAttribute('tabindex')).toBe(false);
		expect(cell.querySelector('.dse-mt__cell-editmark')).toBeNull();
	});

	test('read-only host: a past-round empty cell stays aria-disabled and carries no editmark (nothing to edit on a read-only host)', async () => {
		const { root } = await renderMontage(QUICK_TRIO_FIXTURE, { canPersist: false });
		const cell = cellFor(root, 'Bram', 1);
		expect(cell.getAttribute('role')).toBe('button');
		expect(cell.getAttribute('aria-disabled')).toBe('true');
		expect(cell.querySelector('.dse-mt__cell-editmark')).toBeNull();
	});
});

describe('SC-191 slice 2: OutcomeBandView (verdict / equal-width tracks / rule / notes / brink)', () => {
	test('the `pending` band (model.ts\'s fourth band, fixed this slice): 0/0 reads "This montage" / "Not started", never Total Failure', async () => {
		const { root } = await renderMontage();
		expect(outcomeBand(root).getAttribute('data-band')).toBe('pending');
		expect(verdictEyebrow(root).textContent).toBe('This montage');
		expect(verdictWord(root).textContent).toBe('Not started');
	});

	// SC-629: Director pressed End round twice on a 2-round montage with nothing logged. The band
	// said "Not started" over "Total Failure — no Victories awarded." (Draw Steel Heroes:21336).
	const OUT_OF_ROUNDS_0_0 = [
		'title: Nobody Moved',
		'rounds: 2',
		'success_limit: 3',
		'failure_limit: 2',
		'successes: 0',
		'failures: 0',
		'participants:',
		'  - name: Kira',
		'    skills_used: []',
		'current_round: 3',
	].join('\n');

	test('SC-629: a montage that ran out of rounds at 0/0 reads "Final result" / "Total Failure" with the skull crest, agreeing with its rule line', async () => {
		const { root } = await renderMontage(OUT_OF_ROUNDS_0_0);
		expect(outcomeBand(root).getAttribute('data-band')).toBe('failure');
		expect(verdictEyebrow(root).textContent).toBe('Final result');
		expect(verdictWord(root).textContent).toBe('Total Failure');
		expect(outcomeBand(root).querySelector('.dse-mt__verdict-crest')?.getAttribute('data-icon')).toBe('skull');
		expect(root.querySelector('.dse-mt__verdict-rule')?.textContent).toBe('Total Failure \u2014 no Victories awarded.');
		expect(outcomeBand(root).querySelector('.dse-mt__stat-label')?.textContent).toBe('rounds used');
	});

	test('SC-629: Reopen on that board (a round added) is live again, so the band goes back to "This montage" / "Not started"', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(OUT_OF_ROUNDS_0_0);
		expect(outcomeBand(root).getAttribute('data-band')).toBe('failure'); // before the click: out of rounds, so over
		(root.querySelector('.dse-mt__actionrow button[aria-label="Reopen"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect(outcomeBand(rebuilt).getAttribute('data-band')).toBe('pending');
		expect(verdictEyebrow(rebuilt).textContent).toBe('This montage');
		expect(verdictWord(rebuilt).textContent).toBe('Not started');
		jest.useRealTimers();
	});

	// Fix-round-1 H-1: `montageOutcome` used to gate `partial` behind `exhausted`, which made
	// it unreachable while the montage is still live — the mid fixture (5/2, margin +3, not
	// yet exhausted) rendered "If it ended now / Total Failure" directly above its own rule
	// line "…lead failures by 2 — currently +3", contradicting itself. The approved mock
	// (`sc191-r5-tracks-mid-dark.png`) renders Partial Success for the same numbers.
	test('the live band on the mid fixture: "If it ended now" / "Partial Success" (margin +3, not yet exhausted) — the band word never contradicts its own rule line', async () => {
		const { root } = await renderMontage(montageMidYaml);
		expect(outcomeBand(root).getAttribute('data-band')).toBe('partial');
		expect(verdictEyebrow(root).textContent).toBe('If it ended now');
		expect(verdictWord(root).textContent).toBe('Partial Success');
		expect(root.querySelector('.dse-mt__verdict-rule')?.textContent).toBe(
			'Partial Success needs successes to lead failures by 2 — currently +3.',
		);
	});

	// Fix-round-1 I-8: a complete `partial` band states ITS OWN Victory rule, not the Total
	// Success sentence a complete band always printed before this fix.
	test('a complete `partial` band (rounds exhausted, margin +2) states the Partial Success Victory rule, not the Total Success one', async () => {
		const { root } = await renderMontage(
			[
				'rounds: 2',
				'success_limit: 6',
				'failure_limit: 9',
				'participants:',
				'  - name: Kira',
				'    skills_used: []',
				'successes: 5',
				'failures: 3',
				'current_round: 3', // past the last round -> exhausted
			].join('\n'),
		);
		expect(outcomeBand(root).getAttribute('data-band')).toBe('partial');
		expect(verdictEyebrow(root).textContent).toBe('Final result');
		const rule = root.querySelector('.dse-mt__verdict-rule')?.textContent;
		expect(rule).toBe('Partial Success awards 1 Victory on a moderate or hard montage.');
		expect(rule).not.toContain('Total Success');
	});

	test('the complete `total` band on the done fixture: "Final result" / "Total Success", tensed tails', async () => {
		const { root } = await renderMontage(montageDoneYaml);
		expect(outcomeBand(root).getAttribute('data-band')).toBe('total');
		expect(verdictEyebrow(root).textContent).toBe('Final result');
		expect(verdictWord(root).textContent).toBe('Total Success');
		// THE TAILS ARE TENSED (mock6.js:944-948, round 3's bug): a finished montage is not
		// "1 more ends it" away from anything.
		expect(progTail(root, 'success')).toBe('the success limit, reached');
		expect(progTail(root, 'failure')).toBe('1 under the failure limit');
		// Fix-round-1 I-8: the complete band's rule line states the outcome that actually
		// happened.
		expect(root.querySelector('.dse-mt__verdict-rule')?.textContent).toBe(
			'Total Success awards 1 Victory on an easy or moderate montage, 2 on a hard one.',
		);
	});

	// Fix-round-1 I-8: a complete `failure` band used to ALSO print the Total Success
	// Victory sentence (faithful to the mock's own bug, mock6.js:1011) — the reader saw a
	// reward rule for an outcome that didn't happen.
	test('the complete `failure` band on the failed fixture: failures at the limit, margin under 2, and its rule line states NO Victories — never the Total Success sentence', async () => {
		const { root } = await renderMontage(montageFailedYaml);
		expect(outcomeBand(root).getAttribute('data-band')).toBe('failure');
		expect(verdictEyebrow(root).textContent).toBe('Final result');
		const rule = root.querySelector('.dse-mt__verdict-rule')?.textContent;
		expect(rule).toBe('Total Failure — no Victories awarded.');
		expect(rule).not.toContain('Total Success');
	});

	// Fix-round-1 M-5: this jest/jsdom test can only assert SLOT COUNTS — jsdom has no
	// layout engine, so `getBoundingClientRect().width` is always 0 here and cannot gate
	// the actual equal-WIDTH ruling. The real width regression gate is
	// `assertMontageTrackWidths` in visual-harness/shoot.mjs (`npm run shots`'s
	// "montage track widths OK" line), a Playwright measurement on the `montage-mid`
	// capture — this test's name says what IT proves, not the ruling as a whole.
	test('track slot counts match `success_limit`/`failure_limit` exactly, and every slot is drawn alike — the DOM-shape precondition the real width gate (shoot.mjs) depends on', async () => {
		const { root } = await renderMontage(montageMidYaml); // success_limit 6, failure_limit 3
		expect(trackSlots(root, 'success')).toHaveLength(6);
		expect(trackSlots(root, 'failure')).toHaveLength(3);
		// SC-334 (Scott: "the last cell of the successes and failures should not have a white
		// border"): the last slot no longer carries the `data-goal` end-cap mark.
		for (const slot of [...trackSlots(root, 'success'), ...trackSlots(root, 'failure')]) {
			expect(slot.hasAttribute('data-goal')).toBe(false);
		}
	});

	test('the at-a-glance tail phrasing matches montageBandCopy exactly on the mid fixture', async () => {
		const { root } = await renderMontage(montageMidYaml);
		expect(progTail(root, 'success')).toBe('1 from Total Success');
		expect(progTail(root, 'failure')).toBe('1 more ends it');
	});

	test('the brink alert fires exactly one success from Total Success while still reachable, and only then', async () => {
		const { root: mid } = await renderMontage(montageMidYaml); // toTotal 1, brink
		expect(outcomeBand(mid).getAttribute('data-brink')).toBe('on');
		expect(mid.querySelector('.dse-mt__verdict-alert-text')?.textContent).toBe('One success from Total Success');

		const { root: done } = await renderMontage(montageDoneYaml); // complete — never a brink
		expect(outcomeBand(done).getAttribute('data-brink')).toBe('off');
		expect(done.querySelector('.dse-mt__verdict-alert')).toBeNull();
	});

	test("the Director's notes list every noted entry, in round/roster order, with the result glyph and the address back to the board", async () => {
		const { root } = await renderMontage(montageMidYaml);
		const items = Array.from(root.querySelectorAll('.dse-mt__note'));
		expect(items).toHaveLength(2);
		expect(items[0].querySelector('.dse-mt__note-hero')?.textContent).toBe('Osric');
		expect(items[0].querySelector('.dse-mt__note-where')?.textContent).toBe('round 1 · climb');
		expect(items[0].querySelector('.dse-mt__note-text')?.textContent).toContain('Turned an ankle');
		expect(items[0].querySelector('.dse-mt__note-glyph')?.getAttribute('data-icon')).toBe('x');
		expect(items[1].querySelector('.dse-mt__note-hero')?.textContent).toBe('Bram');
	});

	// Fix-round-1 L-4 follow-up (folded into slice 3 per the owner ruling, sc191-decisions.md
	// 2026-09-02): the sort-key fix (rosterIndex, not localeCompare — OutcomeBandView.ts's
	// buildNotes) landed in fix round 1, but `montageMidYaml`'s two notes are one-per-round,
	// so the old (alphabetical) and new (roster-order) keys coincidentally agreed there and
	// the test above passes either way. This fixture puts two notes on the SAME round with
	// heroes that sort oppositely by name vs. by roster position (Yenna is listed FIRST in
	// `participants`, but "Bram" < "Yenna" alphabetically) — a real regression gate for the
	// fix, not an implicit one.
	test('L-4: two same-round notes list in ROSTER order, not alphabetical order', async () => {
		const { root } = await renderMontage(
			[
				'rounds: 1',
				'success_limit: 5',
				'failure_limit: 3',
				'participants:',
				'  - name: Yenna',
				'    skills_used: []',
				'  - name: Bram',
				'    skills_used: []',
				'entries:',
				'  - hero: Bram',
				'    round: 1',
				'    result: failure',
				'    note: Bram note.',
				'  - hero: Yenna',
				'    round: 1',
				'    result: success',
				'    note: Yenna note.',
				'current_round: 1',
			].join('\n'),
		);
		const items = Array.from(root.querySelectorAll('.dse-mt__note'));
		expect(items).toHaveLength(2);
		// Roster order (Yenna, then Bram) — NOT alphabetical (Bram, then Yenna), which is
		// what `entries[]`'s own authored order (Bram first) also disagrees with, so this
		// fixture rules out both wrong sort keys at once.
		expect(items[0].querySelector('.dse-mt__note-hero')?.textContent).toBe('Yenna');
		expect(items[1].querySelector('.dse-mt__note-hero')?.textContent).toBe('Bram');
	});

	test('no notes on the default fixture: the notes block does not render at all', async () => {
		const { root } = await renderMontage();
		expect(root.querySelector('.dse-mt__notes')).toBeNull();
	});

	// Fix-round-1 L-2: a note attached to an entry with an unrecognised `result` still lists
	// in the band — OutcomeBandView reads `entries` directly and never filters by result
	// validity — with a neutral `data-kind="none"` glyph rather than the old fallback that
	// matched EVERY non-success/non-failure value (assist included, but also this).
	test('L-2: a note on an entry with an unrecognised result still lists in the band, with a neutral (none) glyph — never lost, never misread as assist', async () => {
		const { root } = await renderMontage(
			[
				'rounds: 1',
				'success_limit: 5',
				'failure_limit: 3',
				'participants:',
				'  - name: Osric',
				'    skills_used: []',
				'entries:',
				'  - hero: Osric',
				'    round: 1',
				'    result: sucess',
				'    note: Turned an ankle.',
				'current_round: 1',
			].join('\n'),
		);
		const items = Array.from(root.querySelectorAll('.dse-mt__note'));
		expect(items).toHaveLength(1);
		expect(items[0].getAttribute('data-kind')).toBe('none');
		expect(items[0].querySelector('.dse-mt__note-glyph')?.getAttribute('data-icon')).toBe('minus');
		expect(items[0].querySelector('.dse-mt__note-text')?.textContent).toBe('Turned an ankle.');
	});

	// Fix-round-1 L-1: a vacuous (0-default) limit renders a "no limit set" caption in the
	// track's own grid column instead of a `.dse-mt__track` with zero slot children (an
	// empty flex row — visually a blank gap beside a tail that already says the same thing).
	test('L-1: a vacuous limit (0, never authored) renders a "no limit set" caption instead of an empty track', async () => {
		const { root } = await renderMontage(
			['rounds: 2', 'success_limit: 0', 'failure_limit: 3', 'successes: 0', 'failures: 1', 'current_round: 1'].join('\n'),
		);
		expect(outcomeBand(root).querySelectorAll('.dse-mt__track-empty')).toHaveLength(1);
		expect(outcomeBand(root).querySelector('.dse-mt__track-empty')?.textContent).toBe('no limit set');
		expect(trackSlots(root, 'success')).toHaveLength(0);
		expect(progTail(root, 'success')).toBe('no success limit set');
		// The OTHER track (a real limit) is unaffected.
		expect(trackSlots(root, 'failure')).toHaveLength(3);
	});

	test("§B.4 migration proof: an old-shape block (successes: 4, no entries) renders an EMPTY board but the outcome band states the stored scalars truthfully — the honest 'provenance unknown' reading (§B.3)", async () => {
		const { root } = await renderMontage(montageOldShapeYaml);
		expect(heroRow(root, 'Kira').parentElement).toBe(root.querySelector('.dse-mt__board'));
		expect(cellFor(root, 'Kira', 1).querySelector('.dse-mt__cell-skill--none')).not.toBeNull();
		expect(trackSlots(root, 'success').filter((s) => s.getAttribute('data-filled') === 'on')).toHaveLength(4);
		expect(trackSlots(root, 'failure').filter((s) => s.getAttribute('data-filled') === 'on')).toHaveLength(2);
	});
});

// SLICE 4: the hand-rolled ⋯ Menu is gone — every ⋯ item now rides the SC-169 chrome
// panel (`ElementView.chromeItems()`). `chromeItem` below queries it the same way the
// framework's own chrome tests do (`[data-dse-chrome-item="<id>"]`) — real DOM in jsdom
// regardless of the panel's hover-reveal CSS.
const chromeItem = (root: HTMLElement, id: string) =>
	root.querySelector(`[data-dse-chrome-item="${id}"]`) as HTMLButtonElement | null;

describe('SC-191 fix round 2: the ⋯ chrome menu carries exactly FIVE items (four, plus SC-690\'s Remove a hero) — no Clear all (ledger 2026-09-03)', () => {
	test('add a round / add a hero / remove a hero / set limits… / Reset progress render as real, aria-labelled chrome items; Clear all is NOT one of them', async () => {
		const { root } = await renderMontage(montageMidYaml);
		const ids = Array.from(root.querySelectorAll('.dse-chrome [data-dse-chrome-item]'))
			.map((el) => el.getAttribute('data-dse-chrome-item'))
			.filter((id): id is string => !!id && id.startsWith('montage-'));
		expect(ids.sort()).toEqual(
			['montage-add-hero', 'montage-add-round', 'montage-remove-hero', 'montage-reset-progress', 'montage-set-limits'].sort(),
		);
		expect(chromeItem(root, 'montage-add-round')?.getAttribute('aria-label')).toBe('Add a round');
		expect(chromeItem(root, 'montage-add-hero')?.getAttribute('aria-label')).toBe('Add a hero');
		expect(chromeItem(root, 'montage-remove-hero')?.getAttribute('aria-label')).toBe('Remove a hero');
		expect(chromeItem(root, 'montage-set-limits')?.getAttribute('aria-label')).toBe('Set limits…');
		expect(chromeItem(root, 'montage-reset-progress')?.getAttribute('aria-label')).toBe('Reset progress');
		expect(chromeItem(root, 'montage-clear-all')).toBeNull();
	});

	test('read-only host: none of the five montage ⋯ items render (F1 §4.4 — no dead-end panel item)', async () => {
		const { root } = await renderMontage(montageMidYaml, { canPersist: false });
		expect(chromeItem(root, 'montage-add-round')).toBeNull();
		expect(chromeItem(root, 'montage-add-hero')).toBeNull();
		expect(chromeItem(root, 'montage-remove-hero')).toBeNull();
		expect(chromeItem(root, 'montage-set-limits')).toBeNull();
		expect(chromeItem(root, 'montage-reset-progress')).toBeNull();
	});

	test('"Add a round" extends `rounds` by one, rebuilds an extra round column, and persists', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageMidYaml); // rounds: 3
		chromeItem(root, 'montage-add-round')!.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect(cellFor(rebuilt, 'Kira', 4)).toBeDefined();
		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		expect((host.replaceSource as jest.Mock).mock.calls[0][0] as string).toContain('rounds: 4');
		jest.useRealTimers();
	});

	test('"Set limits…" opens a modal pre-filled with the current limits; saving new values persists them', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageMidYaml); // success_limit 6, failure_limit 3
		chromeItem(root, 'montage-set-limits')!.click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		const successInput = modalEl.querySelector('input[aria-label="Success limit"]') as HTMLInputElement;
		const failureInput = modalEl.querySelector('input[aria-label="Failure limit"]') as HTMLInputElement;
		expect(successInput.value).toBe('6');
		expect(failureInput.value).toBe('3');
		successInput.value = '8';
		failureInput.value = '4';
		(modalEl.querySelector('button[aria-label="Save"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('success_limit: 8');
		expect(written).toContain('failure_limit: 4');
		jest.useRealTimers();
	});
});

describe('T-6: Reset progress (⋯ item) / Clear all (done-state bar) — clear successes/failures/round/skills_used/entries, keep config', () => {
	afterEach(() => {
		jest.useRealTimers();
		Notice.notices.length = 0;
	});

	function assertProgressCleared(rebuilt: HTMLElement, host: ReturnType<typeof makeHost>): void {
		expect(heroRows(rebuilt)).toHaveLength(5);
		// current_round reset to 1 -> round 1 is CURRENT again (an open socket), not a past
		// dash — entries are gone, so nothing is recorded there any more.
		expect(cellFor(rebuilt, 'Kira', 1).getAttribute('data-state')).toBe('current');
		expect(cellFor(rebuilt, 'Kira', 1).querySelector('.dse-mt__cell-hint')?.textContent).toBe('to act');
		expect(outcomeBand(rebuilt).getAttribute('data-band')).toBe('pending');
		// title/description/rounds/limits/participant roster survive the reset (config, not progress).
		expect((rebuilt.querySelector('.dse-head__primary--left') as HTMLElement).textContent).toBe(
			'Cross the Ashfall Wastes',
		);
		expect(rebuilt.querySelector('.dse-mt__brief-text')).not.toBeNull();
		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).not.toContain('entries:');
	}

	test('"Reset progress" (⋯ item, reachable on a LIVE montage) zeroes progress AND entries, rebuilds to the `pending` band, and persists', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageMidYaml); // not complete

		chromeItem(root, 'montage-reset-progress')!.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		expect(Notice.notices).toContain('Montage progress reset');
		assertProgressCleared(host.containerEl.firstElementChild as HTMLElement, host);
	});

	test('"Clear all" (the done-state bar\'s danger button, fix round 2) zeroes progress AND entries the same way, and persists', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageDoneYaml); // complete
		const clearAllBtn = root.querySelector('.dse-mt__actionrow button[aria-label="Clear all"]') as HTMLButtonElement;
		expect(clearAllBtn).not.toBeNull();
		clearAllBtn.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		expect(Notice.notices).toContain('Montage progress cleared');
		assertProgressCleared(host.containerEl.firstElementChild as HTMLElement, host);
	});
});

describe('SC-191 fix round 2: the bottom action bar (mock6.js `actionBar()`)', () => {
	test('LIVE state (not complete): `Log an action…` (accent) · `Undo` · `Back to round N−1` · `End round N`, in that DOM order, no Reopen/Clear all', async () => {
		const { root } = await renderMontage(montageMidYaml); // current_round 3, not complete
		const bar = root.querySelector('.dse-mt__actionrow') as HTMLElement;
		expect(bar.getAttribute('data-complete')).toBe('off');
		const buttons = Array.from(bar.querySelectorAll('button'));
		expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
			'Log an action…',
			'Undo',
			'Back to round 2',
			'End round 3',
		]);
		expect(buttons[0].classList.contains('dse-btn--accent')).toBe(true);
		expect(bar.querySelector('button[aria-label="Reopen"]')).toBeNull();
		expect(bar.querySelector('button[aria-label="Clear all"]')).toBeNull();
	});

	test('"Undo" is disabled with no entries logged yet, and enabled once one exists', async () => {
		const { root: bare } = await renderMontage(); // default fixture, no entries
		expect((bare.querySelector('.dse-mt__actionrow button[aria-label="Undo"]') as HTMLButtonElement).disabled).toBe(
			true,
		);
		const { root: mid } = await renderMontage(montageMidYaml); // has entries
		expect((mid.querySelector('.dse-mt__actionrow button[aria-label="Undo"]') as HTMLButtonElement).disabled).toBe(
			false,
		);
	});

	test('"Undo" removes the MOST RECENTLY LOGGED entry (last in entries[] order) and restores its tally/skill contribution, persists', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageMidYaml);
		// fixture-mid.yaml's LAST entry: Talin, round 2, assist, skill Track — an assist,
		// so undoing it must NOT move successes/failures (only the skill/entry list).
		(root.querySelector('.dse-mt__actionrow button[aria-label="Undo"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('successes: 5'); // unchanged (assist never tallies)
		expect(written).toContain('failures: 2'); // unchanged
		// Talin's round-2 assist is gone; Talin's round-1 success (an earlier log) survives.
		expect(written).not.toMatch(/hero: Talin\n\s*round: 2/);
		expect(written).toMatch(/hero: Talin\n\s*round: 1/);
		jest.useRealTimers();
	});

	test('"End round N" shows the round being ended, advances `current_round` by one, and persists — the sheet keeps logging into the new current round', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageMidYaml); // current_round: 3, rounds: 3
		const endBtn = root.querySelector('.dse-mt__actionrow button[aria-label="End round 3"]') as HTMLButtonElement;
		expect(endBtn).not.toBeNull();
		endBtn.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('current_round: 4');
		// Ending the last round with no limit reached exhausts the montage (model.ts's own
		// isExhausted: current_round > rounds) — the outcome band re-derives `complete`
		// live, no separate "mark complete" write.
		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect(outcomeBand(rebuilt).getAttribute('data-band')).not.toBe('pending');
		expect((rebuilt.querySelector('.dse-mt__actionrow') as HTMLElement).getAttribute('data-complete')).toBe('on');
		jest.useRealTimers();
	});

	// SC-334 (Scott, verbatim): "I cant find a way to go to the previous round. For
	// example, if I remove round results or hit the "undo" button enough, it should be a
	// previous round, but I have no controls to mark that."
	test('SC-334: "Back to round N" moves `current_round` back one round, persists, and touches no entry — End round then returns to it intact', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageMidYaml); // current_round 3, entries in rounds 1-2
		const back = root.querySelector('.dse-mt__actionrow button[aria-label="Back to round 2"]') as HTMLButtonElement;
		expect(back).not.toBeNull();
		expect(back.disabled).toBe(false);
		expect(back.textContent).toContain('Back to round 2');
		back.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('current_round: 2');
		// Pure pointer movement: tallies and entries are byte-for-byte what they were.
		expect(written).toContain('successes: 5');
		expect(written).toContain('failures: 2');
		expect(parse(parseYaml(written), written).entries).toEqual(parse(parseYaml(montageMidYaml), montageMidYaml).entries);

		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect(rebuilt.querySelector('.dse-mt__board-rhead[data-round="2"]')?.getAttribute('data-state')).toBe('current');
		expect(rebuilt.querySelector('.dse-mt__board-rhead[data-round="3"]')?.getAttribute('data-state')).toBe('future');
		// The bar now offers the way back to round 1 and ends round 2 — the round trip.
		const labels = Array.from(rebuilt.querySelectorAll('.dse-mt__actionrow button')).map((b) => b.getAttribute('aria-label'));
		expect(labels).toEqual(['Log an action…', 'Undo', 'Back to round 1', 'End round 2']);
		jest.useRealTimers();
	});

	test('SC-334: no "Back to round" in round 1 — there is no earlier round to go back to', async () => {
		const { root } = await renderMontage(); // default fixture, current_round 1
		expect(root.querySelector('.dse-mt__actionrow button[aria-label^="Back to round"]')).toBeNull();
	});

	test('SC-334: Undo then Back — Scott\'s own sequence lands in the previous round with its entries intact', async () => {
		jest.useFakeTimers();
		const { host } = await renderMontage(QUICK_TRIO_FIXTURE); // current_round 2; last entry: Kira round 2
		let root = host.containerEl.firstElementChild as HTMLElement;
		(root.querySelector('.dse-mt__actionrow button[aria-label="Undo"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		root = host.containerEl.firstElementChild as HTMLElement;
		(root.querySelector('.dse-mt__actionrow button[aria-label="Back to round 1"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		const calls = (host.replaceSource as jest.Mock).mock.calls;
		const written = calls[calls.length - 1][0] as string;
		expect(written).toContain('current_round: 1');
		const model = parse(parseYaml(written), written);
		expect(model.entries).toEqual([{ hero: 'Kira', round: 1, result: 'success' }]);
		root = host.containerEl.firstElementChild as HTMLElement;
		expect(cellFor(root, 'Kira', 1).getAttribute('data-kind')).toBe('success');
		expect(cellFor(root, 'Kira', 1).getAttribute('data-state')).toBe('current');
		jest.useRealTimers();
	});

	test('SC-334: a montage that ran out of ROUNDS offers "Back to round <last>", which makes it live again without adding a round', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(
			[
				'title: Ended Too Soon',
				'rounds: 3',
				'success_limit: 6',
				'failure_limit: 3',
				'successes: 4',
				'failures: 1',
				'participants:',
				'  - name: Kira',
				'    skills_used: []',
				'current_round: 4',
			].join('\n'),
		);
		const bar = root.querySelector('.dse-mt__actionrow') as HTMLElement;
		expect(bar.getAttribute('data-complete')).toBe('on');
		expect(Array.from(bar.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'))).toEqual([
			'Undo',
			'Back to round 3',
			'Reopen',
			'Clear all',
		]);
		(bar.querySelector('button[aria-label="Back to round 3"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('current_round: 3');
		expect(written).toContain('rounds: 3'); // unlike Reopen, no round is added
		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect((rebuilt.querySelector('.dse-mt__actionrow') as HTMLElement).getAttribute('data-complete')).toBe('off');
		jest.useRealTimers();
	});

	// SC-334 review-1 MED-1: the bar's "Log an action…" used to fall back to the FIRST hero
	// once every hero had acted in the round in play, and logging from that sheet wrote a
	// second (hero, round) entry the board never draws but the stored tally counts.
	test('SC-334 MED-1: after Back to a round every hero has acted in, "Log an action…" is real-disabled — never a sheet for a hero who already acted', async () => {
		jest.useFakeTimers();
		const { host } = await renderMontage(montageMidYaml); // rounds 1-2 fully logged
		let root = host.containerEl.firstElementChild as HTMLElement;
		(root.querySelector('.dse-mt__actionrow button[aria-label="Back to round 2"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		root = host.containerEl.firstElementChild as HTMLElement;
		const log = root.querySelector('.dse-mt__actionrow button[aria-label="Log an action…"]') as HTMLButtonElement;
		expect(log.disabled).toBe(true);
		const before = document.body.children.length;
		log.click();
		expect(document.body.children.length).toBe(before); // no sheet opened
		// End round is still there — the next move once everyone has acted.
		expect((root.querySelector('.dse-mt__actionrow button[aria-label="End round 2"]') as HTMLButtonElement).disabled).toBe(false);
		jest.useRealTimers();
	});

	test('SC-334 MED-1: the same holds without Back — once the last hero quick-logs the round in play, "Log an action…" stands down', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(QUICK_TRIO_FIXTURE); // round 2: Kira acted, Bram open
		expect((root.querySelector('.dse-mt__actionrow button[aria-label="Log an action…"]') as HTMLButtonElement).disabled).toBe(false);
		(cellFor(root, 'Bram', 2).querySelector('.dse-mt__quick[data-kind="failure"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect((rebuilt.querySelector('.dse-mt__actionrow button[aria-label="Log an action…"]') as HTMLButtonElement).disabled).toBe(true);
		jest.useRealTimers();
	});

	test('SC-450: the result chips keep [data-pressed] in lockstep with aria-pressed when a click repaints them in place', () => {
		const model = parse(parseYaml(montageMidYaml), montageMidYaml);
		const modal = new LogActionModal(new App() as any, {
			model,
			mode: { kind: 'new', hero: 'Kira', round: 1 },
			onSubmit: () => {},
		});
		modal.open();
		const modalEl = document.body.lastElementChild as HTMLElement;
		const chip = (kind: string) => modalEl.querySelector(`.dse-optchip[data-kind="${kind}"]`) as HTMLElement;
		const lockstep = () => {
			for (const kind of ['success', 'failure']) {
				expect(chip(kind).hasAttribute('data-pressed')).toBe(chip(kind).getAttribute('aria-pressed') === 'true');
			}
		};
		expect(chip('success').getAttribute('aria-pressed')).toBe('true');
		lockstep();
		chip('failure').click();
		expect(chip('failure').getAttribute('aria-pressed')).toBe('true');
		expect(chip('success').getAttribute('aria-pressed')).toBe('false');
		lockstep();
	});

	test('SC-334 MED-1 (defence in depth): the sheet itself refuses a NEW entry for a (hero, round) that already has one', () => {
		const model = parse(parseYaml(montageMidYaml), montageMidYaml); // Kira round 1: success/Nature
		const modal = new LogActionModal(new App() as any, {
			model,
			mode: { kind: 'new', hero: 'Kira', round: 1 },
			onSubmit: () => {},
		});
		modal.open();
		const modalEl = document.body.lastElementChild as HTMLElement;
		// Success is pre-selected (the new-mode default), so the duplicate is the ONLY thing
		// holding Log disabled — and no chip changes that.
		expect(modalEl.querySelector('.dse-optchip[data-kind="success"]')?.getAttribute('aria-pressed')).toBe('true');
		expect((modalEl.querySelector('button[aria-label="Log"]') as HTMLButtonElement).disabled).toBe(true);
		(modalEl.querySelector('.dse-optchip[data-kind="failure"]') as HTMLButtonElement).click();
		expect((modalEl.querySelector('button[aria-label="Log"]') as HTMLButtonElement).disabled).toBe(true);
	});

	// SC-334 review-1 LOW-1: "hero actions left" subtracted only the round in play's
	// entries, so Back (which leaves the round it steps out of holding its entries)
	// overstated it — and the brink alert reads the same figure.
	test('SC-334 LOW-1: "hero actions left" still counts the entries in the round Back stepped out of', async () => {
		jest.useFakeTimers();
		const source = [
			'rounds: 3',
			'success_limit: 9',
			'failure_limit: 5',
			'successes: 5',
			'failures: 0',
			'participants:',
			'  - name: Kira',
			'    skills_used: []',
			'  - name: Bram',
			'    skills_used: []',
			'entries:',
			...[1, 2].flatMap((r) => ['Kira', 'Bram'].flatMap((h) => [`  - hero: ${h}`, `    round: ${r}`, '    result: success'])),
			'  - hero: Kira',
			'    round: 3',
			'    result: success',
			'current_round: 3',
		].join('\n');
		const actionsLeft = (el: HTMLElement) =>
			outcomeBand(el).querySelector('.dse-mt__stat[data-kind="actions"] .dse-mt__stat-value')?.textContent;
		const { root, host } = await renderMontage(source);
		expect(actionsLeft(root)).toBe('1'); // only Bram's round-3 slot is open
		(root.querySelector('.dse-mt__actionrow button[aria-label="Back to round 2"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(actionsLeft(host.containerEl.firstElementChild as HTMLElement)).toBe('1'); // not 2
		jest.useRealTimers();
	});

	// SC-334 review-1 INFO-2: a montage that ran out of rounds has current_round one past the
	// last round, and the raw pointer used to read "4 rounds used" on a 3-round montage.
	test('SC-334 INFO-2: a montage that ran out of rounds reports its own round count as "rounds used", never one more', async () => {
		const { root } = await renderMontage(
			[
				'rounds: 3',
				'success_limit: 6',
				'failure_limit: 3',
				'successes: 4',
				'failures: 1',
				'participants:',
				'  - name: Kira',
				'    skills_used: []',
				'current_round: 4',
			].join('\n'),
		);
		const stat = outcomeBand(root).querySelector('.dse-mt__stat[data-kind="actions"]') as HTMLElement;
		expect(stat.querySelector('.dse-mt__stat-value')?.textContent).toBe('3');
		expect(stat.querySelector('.dse-mt__stat-label')?.textContent).toBe('rounds used');
	});

	test('SC-334: a montage completed by a LIMIT offers no "Back to round" — a limit is a verdict (montage-done)', async () => {
		const { root } = await renderMontage(montageDoneYaml);
		expect(root.querySelector('.dse-mt__actionrow button[aria-label^="Back to round"]')).toBeNull();
	});

	// FIX ROUND 3 (review-2 L-3): the complete-state bar keeps `Undo` — logging the
	// winning success is what flips the montage complete, so the bar standing FULLY
	// down in that same breath removed the one-click undo for the entry the Director
	// just logged, exactly the case they are most likely to want to undo.
	test('COMPLETE state (success-limit reached, montage-done fixture): stands down to `Undo` + `Reopen`(absent, limit hit) + danger `Clear all`, no Log/End round', async () => {
		const { root } = await renderMontage(montageDoneYaml);
		const bar = root.querySelector('.dse-mt__actionrow') as HTMLElement;
		expect(bar.getAttribute('data-complete')).toBe('on');
		expect(bar.querySelector('button[aria-label="Log an action…"]')).toBeNull();
		expect(bar.querySelector(('button[aria-label^="End round"]'))).toBeNull();
		const undo = bar.querySelector('button[aria-label="Undo"]') as HTMLButtonElement;
		expect(undo).not.toBeNull();
		expect(undo.disabled).toBe(false); // montage-done has entries
		const clearAll = bar.querySelector('button[aria-label="Clear all"]') as HTMLButtonElement;
		expect(clearAll).not.toBeNull();
		expect(clearAll.classList.contains('dse-btn--danger')).toBe(true);
	});

	test('Undo works from the complete-state bar too: removes the most recently logged entry and persists', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageDoneYaml); // last entry: Bram round 3 assist Might
		(root.querySelector('.dse-mt__actionrow button[aria-label="Undo"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).not.toMatch(/hero: Bram\n\s*round: 3/);
		jest.useRealTimers();
	});

	test('COMPLETE by a LIMIT (montage-done: success_limit reached): `Reopen` is NOT offered — a limit is final', async () => {
		const { root } = await renderMontage(montageDoneYaml);
		expect(root.querySelector('.dse-mt__actionrow button[aria-label="Reopen"]')).toBeNull();
	});

	test('COMPLETE by ROUNDS ONLY (no limit reached): `Reopen` IS offered, and extends `rounds` to make the montage live again', async () => {
		jest.useFakeTimers();
		// success_limit 6/failures under 3, current_round 4 > rounds 3 — exhausted by
		// rounds alone, matching the "End round N" test above's own end state.
		const { root, host } = await renderMontage(
			[
				'title: Reopen Case',
				'rounds: 3',
				'success_limit: 6',
				'failure_limit: 3',
				'successes: 4',
				'failures: 1',
				'participants:',
				'  - name: Kira',
				'    skills_used: []',
				'current_round: 4',
			].join('\n'),
		);
		const bar = root.querySelector('.dse-mt__actionrow') as HTMLElement;
		expect(bar.getAttribute('data-complete')).toBe('on');
		const reopenBtn = bar.querySelector('button[aria-label="Reopen"]') as HTMLButtonElement;
		expect(reopenBtn).not.toBeNull();
		reopenBtn.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('rounds: 4'); // extended — 4 == current_round again, live
		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect((rebuilt.querySelector('.dse-mt__actionrow') as HTMLElement).getAttribute('data-complete')).toBe('off');
		jest.useRealTimers();
	});

	test('read-only host: every bar button renders real-disabled, never omitted (owner ruling I-6)', async () => {
		const { root } = await renderMontage(montageMidYaml, { canPersist: false });
		const bar = root.querySelector('.dse-mt__actionrow') as HTMLElement;
		const buttons = Array.from(bar.querySelectorAll('button')) as HTMLButtonElement[];
		expect(buttons.length).toBeGreaterThan(0);
		for (const b of buttons) expect(b.disabled).toBe(true);
	});

	test('read-only + complete: the done-state bar buttons also render real-disabled', async () => {
		const { root } = await renderMontage(montageDoneYaml, { canPersist: false });
		const bar = root.querySelector('.dse-mt__actionrow') as HTMLElement;
		expect(bar.getAttribute('data-complete')).toBe('on');
		const clearAll = bar.querySelector('button[aria-label="Clear all"]') as HTMLButtonElement;
		expect(clearAll.disabled).toBe(true);
	});
});

describe('T-6: canPersist=false — read-only renders WITHOUT any live board/menu write affordance, zero writes (F1 §4.4)', () => {
	test('readonly badge attr; no montage ⋯ items; every board control stays real-disabled', async () => {
		const { root, host } = await renderMontage(montageMidYaml, { canPersist: false });

		expect(root.hasAttribute('data-dse-readonly')).toBe(true);
		expect(chromeItem(root, 'montage-reset-progress')).toBeNull();
		// The board renders identically read-only vs. read-write in SHAPE (every control is
		// a real-disabled stub, never omitted) — the assertion is that nothing throws and
		// nothing writes.
		expect(heroRows(root)).toHaveLength(5);
		expect(host.replaceSource).not.toHaveBeenCalled();
	});
});

describe('T-6: persisted write path through a REAL ReadingModeBlockHost + FakeVault (F1 §3.4/§4.2)', () => {
	test('Reset progress inside a ```ds-montage block -> exactly one Vault write; surrounding note bytes intact', async () => {
		jest.useFakeTimers();
		const app = new App();
		const note = ['# Session notes', '', 'Before text.', '', '```ds-montage', montageMidYaml.trimEnd(), '```', '', 'After text.'].join(
			'\n',
		);
		app.vault.setFile('Note.md', note);
		const plugin = new Plugin(app);
		const ctx = makeFakeContext(app, 'Note.md');
		const host = new ReadingModeBlockHost(plugin as any, ctx.el, ctx as any, 'ds-montage');
		const pipeline = new ElementPipeline(makeDeps());

		await pipeline.run(montageElement, montageMidYaml, host);

		const root = host.containerEl.firstElementChild as HTMLElement;
		chromeItem(root, 'montage-reset-progress')!.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		expect(app.vault.modifyCalls).toHaveLength(1);
		const updated = app.vault.getContent('Note.md')!;
		expect(updated.startsWith('# Session notes\n\nBefore text.\n\n```ds-montage\n')).toBe(true);
		expect(updated.endsWith('\n```\n\nAfter text.')).toBe(true);
		const body = updated.match(/```ds-montage\n([\s\S]*?)\n```/)?.[1];
		expect(body).toContain('successes: 0');
		expect(body).toContain('failures: 0');

		jest.useRealTimers();
		Notice.notices.length = 0;
	});

	test('spec §C integrity probe 2: TWO ds-montage blocks in one note do not cross-talk — resetting block A leaves block B\'s YAML byte-for-byte untouched', async () => {
		jest.useFakeTimers();
		const app = new App();
		const note = [
			'# Session notes',
			'',
			'```ds-montage',
			montageMidYaml.trimEnd(),
			'```',
			'',
			'```ds-montage',
			montageDoneYaml.trimEnd(),
			'```',
		].join('\n');
		app.vault.setFile('Note.md', note);
		const plugin = new Plugin(app);
		const ctxA = makeFakeContext(app, 'Note.md', 0);
		const ctxB = makeFakeContext(app, 'Note.md', 1);
		const hostA = new ReadingModeBlockHost(plugin as any, ctxA.el, ctxA as any, 'ds-montage');
		const hostB = new ReadingModeBlockHost(plugin as any, ctxB.el, ctxB as any, 'ds-montage');
		const pipeline = new ElementPipeline(makeDeps());

		await pipeline.run(montageElement, montageMidYaml, hostA);
		await pipeline.run(montageElement, montageDoneYaml, hostB);

		const rootA = hostA.containerEl.firstElementChild as HTMLElement;
		chromeItem(rootA, 'montage-reset-progress')!.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		expect(app.vault.modifyCalls).toHaveLength(1);
		const updated = app.vault.getContent('Note.md')!;
		// Block A (mid, reset) now reads 0/0; block B (done — total success) is untouched.
		const blocks = Array.from(updated.matchAll(/```ds-montage\n([\s\S]*?)\n```/g)).map((m) => m[1]);
		expect(blocks).toHaveLength(2);
		expect(blocks[0]).toContain('successes: 0');
		expect(blocks[0]).toContain('failures: 0');
		expect(blocks[1]).toBe(montageDoneYaml.trimEnd());

		jest.useRealTimers();
		Notice.notices.length = 0;
	});
});

describe('T-6: registered EXACTLY ONCE — framework registry owns ds-montage', () => {
	test('registerFrameworkElementDefinitions registers montage; the alias resolves to it', () => {
		const registry = createElementRegistry();
		registerFrameworkElementDefinitions(registry);

		expect(registry.get('montage')?.id).toBe('montage');
		for (const alias of MT_ALIASES) {
			expect(registry.get(alias)?.id).toBe('montage');
		}
	});

	test("through the REAL onload(): ds-montage gets exactly one registerMarkdownCodeBlockProcessor call", async () => {
		const app = new App();
		const plugin = new (DrawSteelAdmonitionPlugin as any)(app, { id: 'draw-steel-elements', version: 'test' });
		const registerSpy = jest.spyOn(plugin, 'registerMarkdownCodeBlockProcessor');

		await plugin.onload();

		const calls = registerSpy.mock.calls.filter(([language]: [string]) => language === 'ds-montage');
		expect(calls).toHaveLength(1);
		expect(plugin.frameworkV2!.registry.get('ds-montage')?.id).toBe('montage');

		registerSpy.mockRestore();
	});

	test('rendering a ds-montage block through the wired processor produces the kit montage DOM (end-to-end)', async () => {
		const app = new App();
		const plugin = new (DrawSteelAdmonitionPlugin as any)(app, { id: 'draw-steel-elements', version: 'test' });
		await plugin.onload();

		app.vault.setFile('Note.md', '```ds-montage\n' + montageYaml.trimEnd() + '\n```\n');
		const ctx = makeFakeContext(app, 'Note.md');
		const handler = (plugin as any).registeredProcessors.get('ds-montage');

		await handler(montageYaml, ctx.el, ctx);

		const root = ctx.el.firstElementChild as HTMLElement;
		expect(root.getAttribute('data-dse-element')).toBe('montage');
		expect(root.querySelector('.dse-mt')).not.toBeNull();
	});
});

describe('SC-191 slice 4: the Log an action… sheet — full write path (spec §C/§D)', () => {
	test('logging a NEW action: pick Failure, type an unused skill + a note, Log persists a delta write and the board/band reflect it', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageMidYaml); // successes 5, failures 2

		cellFor(root, 'Kira', 3).click(); // the open socket — new mode, hero=Kira round=3
		const modalEl = document.body.lastElementChild as HTMLElement;
		(modalEl.querySelector('.dse-optchip[data-kind="failure"]') as HTMLButtonElement).click();
		const skillInput = modalEl.querySelector('input[aria-label="Skill used"]') as HTMLInputElement;
		skillInput.value = 'Insight';
		skillInput.dispatchEvent(new Event('input'));
		const noteInput = modalEl.querySelector('textarea[aria-label="Note"]') as HTMLTextAreaElement;
		noteInput.value = 'Spotted a trap too late.';
		noteInput.dispatchEvent(new Event('input'));
		(modalEl.querySelector('button[aria-label="Log"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		const cell = cellFor(rebuilt, 'Kira', 3);
		expect(cell.getAttribute('data-kind')).toBe('failure');
		expect(cell.querySelector('.dse-mt__cell-skill')?.textContent).toBe('Insight');
		const kira = tallyFor(rebuilt, 'Kira');
		expect(tallyN(kira, 'failure')).toBe('1'); // was 0
		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('failures: 3'); // 2 -> 3, a delta, not a recount
		expect(written).toContain('note: Spotted a trap too late.');
		jest.useRealTimers();
	});

	test('correcting an entry (success -> failure): Scott\'s ticket case — Save deltas BOTH tallies and persists', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageMidYaml); // Kira round 1: success/Nature

		cellFor(root, 'Kira', 1).click(); // recorded cell — edit mode
		const modalEl = document.body.lastElementChild as HTMLElement;
		(modalEl.querySelector('.dse-optchip[data-kind="failure"]') as HTMLButtonElement).click();
		(modalEl.querySelector('button[aria-label="Save"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect(cellFor(rebuilt, 'Kira', 1).getAttribute('data-kind')).toBe('failure');
		const kira = tallyFor(rebuilt, 'Kira');
		expect(tallyN(kira, 'success')).toBe('1'); // was 2
		expect(tallyN(kira, 'failure')).toBe('1'); // was 0
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('successes: 4'); // 5 -> 4
		expect(written).toContain('failures: 3'); // 2 -> 3
		jest.useRealTimers();
	});

	test('Remove: undoes the tally/skill contribution, splices the entry out, and persists', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageMidYaml); // Osric round 1: failure/Climb, noted

		cellFor(root, 'Osric', 1).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		(modalEl.querySelector('button[aria-label="Remove this action"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect(cellFor(rebuilt, 'Osric', 1).getAttribute('data-kind')).toBe('none');
		const osric = tallyFor(rebuilt, 'Osric');
		expect(tallyN(osric, 'failure')).toBe('0'); // was 1
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('failures: 1'); // 2 -> 1
		jest.useRealTimers();
	});

	test('§C integrity probe 5 through the REAL write path: an old-shape block (successes: 4, no entries) logs one action via the sheet and reads successes: 5 with a one-item entries list — not successes: 1', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageOldShapeYaml); // Kira round 2 open, successes: 4

		cellFor(root, 'Kira', 2).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		(modalEl.querySelector('button[aria-label="Log"]') as HTMLButtonElement).click(); // Success is the sheet's own default
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);

		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('successes: 5');
		expect(written).toMatch(/entries:\n\s*- hero: Kira/);
		jest.useRealTimers();
	});

	test('the skill-reuse warning fires live while typing an already-used skill, and clears once the field no longer matches', async () => {
		const { root } = await renderMontage(montageMidYaml); // Kira has used Nature, Alertness
		cellFor(root, 'Kira', 3).click(); // new mode, hero pre-selected Kira
		const modalEl = document.body.lastElementChild as HTMLElement;
		const skillInput = modalEl.querySelector('input[aria-label="Skill used"]') as HTMLInputElement;
		const warnEl = modalEl.querySelector('.dse-mt__sheet-warn') as HTMLElement;
		expect(warnEl.hidden).toBe(true);

		skillInput.value = 'Nature';
		skillInput.dispatchEvent(new Event('input'));
		expect(warnEl.hidden).toBe(false);
		expect(warnEl.textContent).toContain('Kira already used Nature');

		skillInput.value = 'Insight';
		skillInput.dispatchEvent(new Event('input'));
		expect(warnEl.hidden).toBe(true);
	});

	test('the skill-reuse warning does NOT fire when correcting an entry back onto its own unchanged skill', async () => {
		const { root } = await renderMontage(montageMidYaml); // Kira round 1: success/Nature
		cellFor(root, 'Kira', 1).click(); // edit mode, pre-filled skill=Nature
		const modalEl = document.body.lastElementChild as HTMLElement;
		const warnEl = modalEl.querySelector('.dse-mt__sheet-warn') as HTMLElement;
		expect(warnEl.hidden).toBe(true); // the sheet pre-fills the skill input but never fires input — no warning on open
		const skillInput = modalEl.querySelector('input[aria-label="Skill used"]') as HTMLInputElement;
		expect(skillInput.value).toBe('Nature');
		// Re-typing the SAME text (the entry's own skill) must still not warn.
		skillInput.dispatchEvent(new Event('input'));
		expect(warnEl.hidden).toBe(true);
	});

	// SC-334 (Scott, verbatim): "remove the "success starts at" row and the "roll" row" and
	// "remove the ability to change the hero and round. Those values should be determined
	// when opening the modal and represented in the title of the modal". A roll service IS
	// present here (makeDeps always supplies one), so the roll row's absence is the sheet's
	// own shape, not a missing dependency.
	test('SC-334: the sheet is Result · Skill · Note only — no Hero/Round chips, no tier hint, no roll row — in both modes', async () => {
		const roll = { resolve: () => ({ total: 14, tier: 2 }) } as unknown as RollService;
		const { root } = await renderMontage(montageMidYaml, {}, { roll });
		for (const [hero, round, title] of [
			['Kira', 3, 'Kira · round 3'], // new (the open socket)
			['Kira', 1, 'Kira · round 1'], // edit (a recorded cell)
		] as const) {
			cellFor(root, hero, round).click();
			const modalEl = document.body.lastElementChild as HTMLElement;
			expect(modalEl.querySelector('.dse-modal__title')?.textContent).toBe(title);
			expect(sheetFieldLabels(modalEl)).toEqual(['Result', 'Skill', 'Note']);
			// The only chip group left is Result's three.
			expect(Array.from(modalEl.querySelectorAll('.dse-optchip')).map((c) => c.getAttribute('aria-label'))).toEqual([
				'Success',
				'Failure',
				'Assist',
			]);
			expect(modalEl.querySelector('[class*="dse-mt__sheet-tierhint"]')).toBeNull();
			expect(modalEl.querySelector('.dse-pr__badge')).toBeNull();
			expect(modalEl.querySelector('[class*="dse-mt__sheet-roll"]')).toBeNull();
			expect(modalEl.querySelector('input[type="number"]')).toBeNull();
			(modalEl.querySelector('button[aria-label="Cancel"]') as HTMLButtonElement).click();
		}
	});

	test('SC-334: saving a correction keeps the entry\'s own hero and round — the sheet cannot move an entry', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageMidYaml); // Bram round 2: failure/Lift, noted
		cellFor(root, 'Bram', 2).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		(modalEl.querySelector('.dse-optchip[data-kind="success"]') as HTMLButtonElement).click();
		(modalEl.querySelector('button[aria-label="Save"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		expect(cellFor(rebuilt, 'Bram', 2).getAttribute('data-kind')).toBe('success');
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toMatch(/hero: Bram\n\s*round: 2\n\s*result: success/);
		jest.useRealTimers();
	});

	test('a11y: the dialog is labelled by its own visible title, and Log starts disabled when editing an entry with an unrecognised result', async () => {
		const { root } = await renderMontage(
			[
				'rounds: 1',
				'success_limit: 5',
				'failure_limit: 3',
				'participants:',
				'  - name: Osric',
				'    skills_used: []',
				'entries:',
				'  - hero: Osric',
				'    round: 1',
				'    result: sucess', // Director typo — preserved, unrecognised
				'current_round: 1',
			].join('\n'),
		);
		cellFor(root, 'Osric', 1).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		const titleEl = modalEl.querySelector('.dse-modal__title') as HTMLElement;
		expect(modalEl.getAttribute('aria-labelledby')).toBe(titleEl.id);
		// FIX ROUND 3 (M-4): the title still names the subject row (hero/round are known
		// even though the RESULT is not) — "Correct" moved to the eyebrow.
		expect(titleEl.textContent).toBe('Osric · round 1');
		expect(modalEl.querySelector('.dse-mt__sheet-eyebrow')?.textContent).toBe('Correct');
		// No result chip is pre-selected for an unrecognised value — Log stays disabled
		// until the Director makes an explicit choice.
		expect(modalEl.querySelectorAll('.dse-optchip[data-kind][aria-pressed="true"]')).toHaveLength(0);
		expect((modalEl.querySelector('button[aria-label="Save"]') as HTMLButtonElement).disabled).toBe(true);
		(modalEl.querySelector('.dse-optchip[data-kind="failure"]') as HTMLButtonElement).click();
		expect((modalEl.querySelector('button[aria-label="Save"]') as HTMLButtonElement).disabled).toBe(false);
	});
});

describe('SC-191 fix round 3: review-2 findings (M-1, I-3)', () => {
	// M-1 guard 1: the per-row chip stands down exactly like the bar it mirrors, on a
	// COMPLETE montage — before this fix it stayed live and, targeting
	// `this.model.current_round`, could write an entry at `round = rounds + 1` (invisible
	// and un-editable on the board).
	test('M-1 guard 1: the per-row "Log an action" chip is disabled on a complete montage (montage-done fixture)', async () => {
		const { root } = await renderMontage(montageDoneYaml);
		const rowAct = heroRow(root, 'Kira').querySelector('.dse-mt__board-rowact') as HTMLButtonElement;
		expect(rowAct.disabled).toBe(true);
	});

	// M-1 guard 2 (defense in depth, independent of guard 1): the sheet itself refuses a
	// round outside `1..model.rounds`, whatever opened it — the review's own prescribed
	// test ("opening the sheet with an out-of-range round leaves Log disabled").
	test('M-1 guard 2: opening the sheet directly with an out-of-range round leaves Log/Save disabled', () => {
		const model = parse(parseYaml(montageMidYaml), montageMidYaml); // rounds: 3
		const modal = new LogActionModal(new App() as any, {
			model,
			mode: { kind: 'new', hero: 'Kira', round: model.rounds + 1 }, // one past the last column
			onSubmit: () => {},
		});
		modal.open();
		const modalEl = document.body.lastElementChild as HTMLElement;
		// SC-334: there are no Round chips to fix it with inside the sheet any more, so the
		// out-of-range round simply stays uncommittable — Success is pre-selected (the new-mode
		// default), so the round bound is the ONLY thing holding Log disabled here.
		expect(modalEl.querySelector('.dse-modal__title')?.textContent).toBe(`Kira · round ${model.rounds + 1}`);
		expect(modalEl.querySelector('.dse-optchip[data-kind="success"]')?.getAttribute('aria-pressed')).toBe('true');
		expect((modalEl.querySelector('button[aria-label="Log"]') as HTMLButtonElement).disabled).toBe(true);
	});

	// I-3: `openManagedModal(this, …)` used to register a permanent closer on the
	// long-lived MontageView for every sheet/config-modal open, never freed until the
	// whole element unmounts. Fixed via a throwaway child Component per open, removed
	// from the view once the modal actually closes — proven here by inspecting the
	// VIEW's own `_children` count directly (captured off the real `onMount` call) across
	// several open/close cycles: it must return to its starting size every time, not grow.
	test('I-3: repeated sheet opens/closes do not accumulate permanent closers on the view', async () => {
		const onMountSpy = jest.spyOn(MontageView.prototype as any, 'onMount');
		const { root } = await renderMontage(montageMidYaml);
		// `openManagedModal(owner, …)` registers its view-unload-closes-modal callback via
		// `owner.register(cb)` — the mock Component stores that in `_registeredCallbacks`,
		// NOT `_children` (`addChild` is a separate mechanism `openManagedModal` never
		// calls on its `owner` argument directly). The pre-fix bug called
		// `openManagedModal(this, …)` — `this` being the long-lived MontageView itself —
		// so it was `this._registeredCallbacks` that grew by one per open, forever;
		// `this._children` was never touched by the OLD code either, so asserting on it
		// alone would pass against the bug for the wrong reason. The FIX gives each open
		// its own throwaway child Component (`this.addChild`/`this.removeChild` — which
		// DOES touch `_children`), so both fields now stay flat; both are asserted.
		const view = onMountSpy.mock.instances[0] as unknown as { _children: unknown[]; _registeredCallbacks: unknown[] };
		onMountSpy.mockRestore();
		expect(view._children.length).toBeGreaterThan(0); // sanity: the spy really captured it

		const childrenBefore = view._children.length;
		const registeredBefore = view._registeredCallbacks.length;
		for (let i = 0; i < 4; i++) {
			cellFor(root, 'Kira', 3).click();
			const modalEl = document.body.lastElementChild as HTMLElement;
			(modalEl.querySelector('button[aria-label="Cancel"]') as HTMLButtonElement).click();
		}
		expect(view._children.length).toBe(childrenBefore);
		expect(view._registeredCallbacks.length).toBe(registeredBefore);
	});
});

describe('SC-191 slice 2: source hygiene + CSS contract', () => {
	test('the view + montage sub-views pass the shared kit style guard (no inline color, no color literals)', () => {
		const files = [
			'../../../src/elements/montage/view.ts',
			'../../../src/elements/montage/HeadView.ts',
			'../../../src/elements/montage/BoardView.ts',
			'../../../src/elements/montage/OutcomeBandView.ts',
			'../../../src/elements/montage/LogActionModal.ts',
			'../../../src/elements/montage/ConfigModals.ts',
		];
		for (const file of files) {
			const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
			expect(styleGuardFindings(src)).toEqual([]);
		}
	});

	test('CSS contract: a structural base tier + a Steel-only decoration tier, both scoped to .dse-mt, tokens only (spec §E)', () => {
		const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
		const structural = sheet.match(/\[data-dse-element="montage"\]\s+\.dse-mt\s*\{[\s\S]*?\n\}\n\n\/\* -- Steel decoration tier/);
		expect(structural).not.toBeNull();
		expect(structural![0]).toMatch(/container-name:\s*dse-mt/);

		const steel = sheet.match(
			/\[data-dse-theme='steel'\]\[data-dse-element="montage"\]:not\(\[data-dse-print="on"\]\)\s+\.dse-mt\s*\{[\s\S]*?\n\}\n/,
		);
		expect(steel).not.toBeNull();
		expect(steel![0]).toMatch(/var\(--dse-turn-done\)/);
		expect(steel![0]).toMatch(/var\(--dse-danger\)/);
		expect(steel![0]).toMatch(/var\(--dse-vp\)/);
		// The four losing round-3 axes never ship: no variant attribute for crest, seal,
		// spacing or dedupe (spec §A: "no variant attributes at all").
		expect(sheet).not.toMatch(/\.dse-mt\[data-crest=/);
		expect(sheet).not.toMatch(/\.dse-mt\[data-seal=/);
		expect(sheet).not.toMatch(/\.dse-mt\[data-dedupe=/);
	});

	// review-1 MED-1: the trio's fine-pointer 1.45em square sets min-width/min-height
	// EXPLICITLY at (0,3,0) under the montage's own ancestor, which out-specifies the
	// kit's coarse-pointer touch-target escalation (`:where(.dse-btn)`, (0,2,0)) — so a
	// coarse pointer never got the 44px `--dse-touch-min` floor. The shots harness does
	// not emulate `pointer: coarse` (no camera catches this), so this is the only
	// regression guard for the coarse twin. Structural-tier only (screen-only, cannot
	// reach the frozen print bytes — the trio is `display:none` under print anyway).
	test('CSS contract: `.dse-mt__quick` restores the full touch-target box under `pointer: coarse` (review-1 MED-1)', () => {
		const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
		const structural = sheet.match(/\[data-dse-element="montage"\]\s+\.dse-mt\s*\{[\s\S]*?\n\}\n\n\/\* -- Steel decoration tier/);
		expect(structural).not.toBeNull();
		const coarse = structural![0].match(/@media \(pointer: coarse\)\s*\{[\s\S]*?\n\t\}\n/);
		expect(coarse).not.toBeNull();
		const block = coarse![0];
		expect(block).toMatch(/\.dse-mt__quick\s*\{[\s\S]*?width:\s*var\(--dse-control-min,\s*var\(--dse-touch-min\)\);/);
		expect(block).toMatch(/min-width:\s*var\(--dse-control-min,\s*var\(--dse-touch-min\)\);/);
		expect(block).toMatch(/min-height:\s*var\(--dse-control-min,\s*var\(--dse-touch-min\)\);/);
	});

	// review-1 round 3 HIGH-1 — MED-1's 44px trio outgrows its round column above the
	// 420px `@container` breakpoint (a real-Chromium geometry bug jsdom cannot lay out to
	// measure; the in-run `assertMontageCoarseContainment` gate in shoot.mjs is the actual
	// measurement). This test pins the two DECLARATIONS the fix requires, so a future edit
	// cannot silently drop either half of the ruling without a CSS-contract test noticing —
	// it cannot itself prove the geometry the declarations produce.
	test('CSS contract: `.dse-mt__cell-quick` wraps instead of overflowing, and the round column widens, under `pointer: coarse` (review-1 round-3 HIGH-1)', () => {
		const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
		const structural = sheet.match(/\[data-dse-element="montage"\]\s+\.dse-mt\s*\{[\s\S]*?\n\}\n\n\/\* -- Steel decoration tier/);
		expect(structural).not.toBeNull();
		const coarse = structural![0].match(/@media \(pointer: coarse\)\s*\{[\s\S]*?\n\t\}\n/);
		expect(coarse).not.toBeNull();
		const block = coarse![0];
		// Containment: both declarations are required (max-width alone still overflows —
		// flex items refuse to shrink below their own min-content without flex-wrap).
		const cellQuick = block.match(/\.dse-mt__cell-quick\s*\{([\s\S]*?)\}/);
		expect(cellQuick).not.toBeNull();
		expect(cellQuick![1]).toMatch(/max-width:\s*100%;/);
		expect(cellQuick![1]).toMatch(/flex-wrap:\s*wrap;/);
		// Geometry: the round column's own minimum widens under coarse via the sanctioned
		// `--dse-mt-cols` seam (BoardView.ts), not a second literal column width.
		const board = block.match(/\.dse-mt__board\s*\{([\s\S]*?)\}/);
		expect(board).not.toBeNull();
		expect(board![1]).toMatch(/--dse-mt-colmin:\s*9\.2em;/);
	});

	// SC-326 — the board's frame used to be `overflow: hidden`, which clipped the right-hand
	// round columns and the Tally with no way to reach them once the grid (round-column floor
	// x rounds) outgrew the card. jsdom cannot lay the grid out, so this pins the DECLARATIONS
	// (the in-run `assertMontageBoardScroll` gate in shoot.mjs is the real-Chromium proof that
	// every cell is reachable). Can-fail: restoring `overflow: hidden` here turns it red.
	test('CSS contract: the board frame scrolls sideways instead of clipping — overflow-x auto, overflow-y hidden, border + radius kept (SC-326)', () => {
		const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
		const decoration = sheet.match(
			/\[data-dse-theme='steel'\]\[data-dse-element="montage"\]:not\(\[data-dse-print="on"\]\)\s+\.dse-mt\s*\{[\s\S]*?\n\}\n/,
		);
		expect(decoration).not.toBeNull();
		const frame = decoration![0].match(/\/\* -- board frame \+ banding -- \*\/[\s\S]*?\.dse-mt__board\s*\{([\s\S]*?)\}/);
		expect(frame).not.toBeNull();
		expect(frame![1]).toMatch(/overflow-x:\s*auto;/);
		expect(frame![1]).toMatch(/overflow-y:\s*hidden;/);
		// no `overflow: hidden` shorthand left behind (it would clip x again if it ever won the cascade)
		expect(frame![1]).not.toMatch(/overflow:\s*hidden/);
		// the frame itself is unchanged: border + radius stay on the scroll box
		expect(frame![1]).toMatch(/border:\s*1px solid var\(--dse-metal-line\);/);
		expect(frame![1]).toMatch(/border-radius:\s*var\(--dse-radius\);/);
	});
});

describe('SC-326 r2: the board keeps its horizontal scroll across the rebuild every write triggers', () => {
	// jsdom has no layout: `scrollLeft` is inert there. Give every element a per-element
	// scrollLeft (a rebuilt board is a NEW element and starts at 0, exactly like the browser)
	// and a controllable scrollWidth/clientWidth, and put the real descriptors back after.
	const layout = { scrollWidth: 2000, clientWidth: 700 };
	// the board that is about to be thrown away keeps the width it had; only its replacement
	// can be wider (the rebuilt grid has the extra round column)
	let oldBoard: Element | null = null;
	const lefts = new WeakMap<Element, number>();
	const saved = ['scrollLeft', 'scrollWidth', 'clientWidth'].map((k) => [k, Object.getOwnPropertyDescriptor(Element.prototype, k)] as const);
	beforeEach(() => {
		Object.defineProperty(Element.prototype, 'scrollLeft', {
			configurable: true,
			get(this: Element) {
				return lefts.get(this) ?? 0;
			},
			set(this: Element, v: number) {
				// the browser clamps to [0, scrollWidth - clientWidth]
				lefts.set(this, Math.max(0, Math.min(v, layout.scrollWidth - layout.clientWidth)));
			},
		});
		Object.defineProperty(Element.prototype, 'scrollWidth', {
			configurable: true,
			get(this: Element) {
				return this === oldBoard ? 2000 : layout.scrollWidth;
			},
		});
		Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => layout.clientWidth });
		layout.scrollWidth = 2000;
		oldBoard = null;
	});
	afterEach(() => {
		for (const [k, d] of saved) {
			if (d) Object.defineProperty(Element.prototype, k, d);
			else delete (Element.prototype as unknown as Record<string, unknown>)[k];
		}
		jest.useRealTimers();
	});

	test('a quick-trio tap from a far column leaves the board where it was (fails if the rebuilt board resets to 0)', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(QUICK_TRIO_FIXTURE);
		const board = root.querySelector('.dse-mt__board') as HTMLElement;
		board.scrollLeft = 640; // mid-way: neither the start nor the far end (max 1300)
		(cellFor(root, 'Bram', 2).querySelector('.dse-mt__quick[data-kind="success"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		const next = rebuilt.querySelector('.dse-mt__board') as HTMLElement;
		expect(next).not.toBe(board); // really a new board
		expect(cellFor(rebuilt, 'Bram', 2).getAttribute('data-kind')).toBe('success'); // and the write did land
		expect(next.scrollLeft).toBe(640);
	});

	test('a board scrolled to its far end stays at its far end when "Add a round" makes it wider (the new round is in view)', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(montageMidYaml);
		const board = root.querySelector('.dse-mt__board') as HTMLElement;
		board.scrollLeft = 1300; // = scrollWidth - clientWidth: the far end
		oldBoard = board;
		layout.scrollWidth = 2300; // the added round column widens the REBUILT grid
		chromeItem(root, 'montage-add-round')!.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const next = (host.containerEl.firstElementChild as HTMLElement).querySelector('.dse-mt__board') as HTMLElement;
		expect(next.scrollLeft).toBe(1600); // the NEW far end, not the old 1300
	});

	// The second reset, measured in real Obsidian (lifecycle G-S13): once the write lands the host
	// re-draws the section and `adoptView` moves the live root into the new section (marked
	// `data-dse-moving` for the appendChild, detached until Obsidian inserts it) — a browser throws
	// a scroll container's offset away when it leaves the document. jsdom keeps offsets, so the
	// test plays the browser's part (zeroing the board on the move).
	test('the board survives the host adopting its root into a new section (moved while detached, then inserted)', async () => {
		const { root } = await renderMontage(QUICK_TRIO_FIXTURE);
		document.body.appendChild(root);
		const board = root.querySelector('.dse-mt__board') as HTMLElement;
		board.scrollLeft = 640;
		board.dispatchEvent(new Event('scroll')); // the user's scroll, as the browser would report it
		const section = document.createElement('div'); // the new, still-detached section
		root.setAttribute(MOVING_ATTR, '');
		section.appendChild(root);
		root.removeAttribute(MOVING_ATTR);
		board.scrollLeft = 0; // what leaving the document does to a scroll container
		await Promise.resolve();
		document.body.appendChild(section); // Obsidian inserts the section later
		await new Promise((r) => setTimeout(r, 0));
		expect(board.isConnected).toBe(true);
		expect(board.scrollLeft).toBe(640);
		section.remove();
	});

	// SC-326 r3 (review MED-2): Chromium scrolls a focused element only if it is not visible AT ALL, so
	// Tab could land on a cell with a sliver showing. Focus into a cell that is partly outside the frame
	// brings it fully inside (horizontally); a cell already fully visible leaves the board alone. jsdom
	// has no layout, so the frame and cell rects are stubbed.
	describe('focus keeps the focused cell fully inside the frame (SC-326 r3 MED-2)', () => {
		const rect = (left: number, right: number) => ({ left, right, top: 0, bottom: 10, width: right - left, height: 10, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
		const focusWithCellAt = async (left: number, right: number) => {
			const { root } = await renderMontage(QUICK_TRIO_FIXTURE);
			const board = root.querySelector('.dse-mt__board') as HTMLElement;
			board.scrollLeft = 500;
			board.getBoundingClientRect = () => rect(100, 800); // frame: 700px wide (clientWidth stub 700, clientLeft 0)
			const cell = cellFor(root, 'Kira', 1);
			cell.getBoundingClientRect = () => rect(left, right);
			cell.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
			return board.scrollLeft;
		};
		test('a cell sticking out past the right edge is scrolled in by exactly the hidden part (fails with no focusin handler)', async () => {
			expect(await focusWithCellAt(760, 860)).toBe(560); // 60px of it was past 800 -> +60
		});
		test('a cell sticking out past the left edge is scrolled in by exactly the hidden part', async () => {
			expect(await focusWithCellAt(70, 170)).toBe(470); // 30px of it was before 100 -> -30
		});
		test('a cell already fully inside the frame is not moved', async () => {
			expect(await focusWithCellAt(300, 400)).toBe(500);
		});
	});

	test('a board that was never scrolled is not touched (stays at 0)', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(QUICK_TRIO_FIXTURE);
		(cellFor(root, 'Bram', 2).querySelector('.dse-mt__quick[data-kind="failure"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const next = (host.containerEl.firstElementChild as HTMLElement).querySelector('.dse-mt__board') as HTMLElement;
		expect(next.scrollLeft).toBe(0);
	});
});

describe('SC-490: the hero column is pinned while the board overflows', () => {
	// jsdom has no layout: give every element a controllable scrollWidth / clientWidth and a fake
	// ResizeObserver (jsdom has none), and put the real descriptors back after.
	const layout = { scrollWidth: 2000, clientWidth: 700 };
	const saved = ['scrollWidth', 'clientWidth'].map((k) => [k, Object.getOwnPropertyDescriptor(Element.prototype, k)] as const);
	class FakeResizeObserver {
		static instances: FakeResizeObserver[] = [];
		targets: Element[] = [];
		disconnected = false;
		constructor(public callback: () => void) {
			FakeResizeObserver.instances.push(this);
		}
		observe(target: Element) {
			this.targets.push(target);
		}
		unobserve() {}
		disconnect() {
			this.disconnected = true;
		}
	}
	beforeEach(() => {
		Object.defineProperty(Element.prototype, 'scrollWidth', { configurable: true, get: () => layout.scrollWidth });
		Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => layout.clientWidth });
		layout.scrollWidth = 2000;
		layout.clientWidth = 700;
		FakeResizeObserver.instances = [];
		(window as unknown as { ResizeObserver: unknown }).ResizeObserver = FakeResizeObserver;
	});
	afterEach(() => {
		for (const [k, d] of saved) {
			if (d) Object.defineProperty(Element.prototype, k, d);
			else delete (Element.prototype as unknown as Record<string, unknown>)[k];
		}
		delete (window as unknown as { ResizeObserver?: unknown }).ResizeObserver;
	});
	const boardOf = (root: HTMLElement) => root.querySelector('.dse-mt__board') as HTMLElement;

	test('the board is marked data-overflow="on" while its grid is wider than the frame, "off" when it fits (fails with no marking)', async () => {
		const wide = await renderMontage(QUICK_TRIO_FIXTURE);
		expect(boardOf(wide.root).getAttribute('data-overflow')).toBe('on');
		layout.scrollWidth = 700; // nothing to scroll
		const fits = await renderMontage(QUICK_TRIO_FIXTURE);
		expect(boardOf(fits.root).getAttribute('data-overflow')).toBe('off');
	});

	test('the mark follows the pane: the frame and the header row are watched, a re-measure flips it, and a resize that stays overflowing re-pins it (off, then on)', async () => {
		const { root } = await renderMontage(QUICK_TRIO_FIXTURE);
		const board = boardOf(root);
		const observer = FakeResizeObserver.instances[0];
		// the frame + the track-defining header row (corner, 4 round headers, Tally header)
		expect(observer.targets).toHaveLength(1 + 6);
		expect(observer.targets[0]).toBe(board);
		expect(observer.targets).toContain(board.querySelector('.dse-mt__board-corner'));
		layout.clientWidth = 3000; // the pane grew past the grid
		observer.callback();
		expect(board.getAttribute('data-overflow')).toBe('off');
		layout.clientWidth = 700;
		observer.callback();
		expect(board.getAttribute('data-overflow')).toBe('on');
		const written: string[] = [];
		const setAttribute = board.setAttribute.bind(board);
		board.setAttribute = (name: string, value: string) => {
			if (name === 'data-overflow') written.push(value);
			setAttribute(name, value);
		};
		layout.clientWidth = 650; // resized, still overflowing: dropped and recreated in one pass
		observer.callback();
		expect(written).toEqual(['off', 'on']);
		expect(board.getAttribute('data-overflow')).toBe('on');
	});

	test('the observer is released when the view unloads', async () => {
		const addChild = jest.fn((child: unknown) => {
			(child as { load(): void }).load();
			return child;
		});
		await renderMontage(QUICK_TRIO_FIXTURE, { addChild } as unknown as Partial<BlockHost>);
		const observer = FakeResizeObserver.instances[0];
		expect(observer.disconnected).toBe(false);
		(addChild.mock.calls[0][0] as { unload(): void }).unload();
		expect(observer.disconnected).toBe(true);
	});

	// Tab and the pinned column. The frame is 700px wide at left 100, the pinned column (the corner's
	// width) 160px, the board scrolled to 500; jsdom has no layout, so the rects are stubbed.
	describe('focus keeps the focused cell clear of the pinned column', () => {
		const rect = (left: number, right: number) => ({ left, right, top: 0, bottom: 10, width: right - left, height: 10, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
		const focusCellAt = async (pick: (root: HTMLElement) => HTMLElement, left: number, right: number, mark: 'on' | 'off' = 'on') => {
			const { root } = await renderMontage(QUICK_TRIO_FIXTURE);
			const board = boardOf(root);
			board.setAttribute('data-overflow', mark);
			board.scrollLeft = 500;
			board.getBoundingClientRect = () => rect(100, 800);
			(board.querySelector('.dse-mt__board-corner') as HTMLElement).getBoundingClientRect = () => rect(100, 260);
			const cell = pick(root);
			cell.getBoundingClientRect = () => rect(left, right);
			cell.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
			return board.scrollLeft;
		};
		const kiraRound1 = (root: HTMLElement) => cellFor(root, 'Kira', 1);
		test('a round cell scrolled partly under the column is brought out by exactly the covered part (fails with the old handler)', async () => {
			expect(await focusCellAt(kiraRound1, 200, 300)).toBe(440); // 60px of it was under 100..260
		});
		test('a round cell flush against the column is left alone', async () => {
			expect(await focusCellAt(kiraRound1, 260, 360)).toBe(500);
		});
		test('the right edge still works with the column in place', async () => {
			expect(await focusCellAt(kiraRound1, 760, 860)).toBe(560);
		});
		test('a focused name cell (pinned) never moves the board, wherever it reads', async () => {
			expect(await focusCellAt((root) => heroRow(root, 'Kira'), 70, 170)).toBe(500);
		});
		test('the column only counts while it is pinned (data-overflow off: a cell inside the frame is not moved)', async () => {
			expect(await focusCellAt(kiraRound1, 200, 300, 'off')).toBe(500);
		});
	});

	// LOW-1 (review 1): the pinned fills are solid literals sampled off `--dse-card-bg`, which cannot be
	// referenced (a gradient sized to a cell is not the card's). They are coupled to the token by hand, so
	// pin the coupling: each literal must lie, per channel, between its theme's two gradient stops.
	test('CSS contract: each pinned-column fill literal stays inside its theme\'s --dse-card-bg gradient stops (fails if the token is retuned without them)', () => {
		const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
		const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
		const stops = (theme: 'dark' | 'light') => {
			// the steel token blocks: the only two definitions that are a 160deg gradient of two solid hexes
			const defs = [...sheet.matchAll(/--dse-card-bg:\s*linear-gradient\(160deg,\s*(#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\);/g)];
			expect(defs).toHaveLength(2);
			const m = defs[theme === 'dark' ? 0 : 1];
			return [rgb(m[1]), rgb(m[2])];
		};
		const css = sheet.match(
			/\[data-dse-theme='steel'\]\[data-dse-element="montage"\]:not\(\[data-dse-print="on"\]\)\s+\.dse-mt\s*\{[\s\S]*?\n\}\n/,
		)![0];
		const rule = (cell: 'name' | 'corner') =>
			css.match(new RegExp(`\\}\\n\\t\\.dse-mt__board\\[data-overflow='on'\\] > \\.dse-mt__board-${cell}\\s*\\{([\\s\\S]*?)\\n\\t\\}`))![1];
		const lastHex = (decl: string) => decl.match(/(#[0-9a-f]{6});/)![1];
		const literals = (cell: 'name' | 'corner') => {
			const body = rule(cell);
			const light = body.match(/body\.theme-light &\s*\{[\s\S]*?background:\s*([^;]+);/)![1];
			const dark = body.match(/^\s*background:\s*([^;]+);/m)![1];
			return { dark: lastHex(dark + ';'), light: lastHex(light + ';') };
		};
		for (const cell of ['name', 'corner'] as const) {
			for (const theme of ['dark', 'light'] as const) {
				const [a, b] = stops(theme);
				const lit = rgb(literals(cell)[theme]);
				lit.forEach((v, ch) => {
					expect({ cell, theme, ch, ok: v >= Math.min(a[ch], b[ch]) && v <= Math.max(a[ch], b[ch]) }).toEqual({ cell, theme, ch, ok: true });
				});
			}
		}
	});

	// jsdom cannot lay the grid out, so this pins the DECLARATIONS (the in-run `assertMontageBoardScroll`
	// gate in shoot.mjs is the real-Chromium proof). Can-fail: an unconditional sticky rule, a translucent
	// pinned background, or a pin that reaches the ≤420px stacked layout turns it red.
	test('CSS contract: the pin is sticky only while data-overflow is on, opaque, in the screen-only tier, and reset in the stacked layout', () => {
		const sheet = fs.readFileSync(path.join(__dirname, '../../../styles-source.css'), 'utf8');
		const structural = sheet.match(/\[data-dse-element="montage"\]\s+\.dse-mt\s*\{[\s\S]*?\n\}\n\n\/\* -- Steel decoration tier/);
		const decoration = sheet.match(
			/\[data-dse-theme='steel'\]\[data-dse-element="montage"\]:not\(\[data-dse-print="on"\]\)\s+\.dse-mt\s*\{[\s\S]*?\n\}\n/,
		);
		expect(structural).not.toBeNull();
		expect(decoration).not.toBeNull();
		const css = decoration![0];
		// screen-only tier: print never sees the pin (and the base tier never mentions the mark)
		expect(structural![0]).not.toMatch(/data-overflow/);
		// every sticky rule for the corner / name cells is scoped to the overflow mark
		const sticky = [...css.matchAll(/([^{}]*)\{[^{}]*position:\s*sticky;[^{}]*\}/g)].map((m) => m[1]);
		expect(sticky.length).toBeGreaterThan(0);
		for (const selector of sticky) expect(selector).toContain(`[data-overflow='on']`);
		expect(sticky.join(' ')).toMatch(/dse-mt__board-name/);
		expect(sticky.join(' ')).toMatch(/dse-mt__board-corner/);
		const pin = css.match(/\.dse-mt__board\[data-overflow='on'\] > \.dse-mt__board-corner,\s*\.dse-mt__board\[data-overflow='on'\] > \.dse-mt__board-name\s*\{([^{}]*)\}/);
		expect(pin).not.toBeNull();
		expect(pin![1]).toMatch(/left:\s*0;/);
		expect(pin![1]).toMatch(/z-index:\s*2;/);
		expect(pin![1]).toMatch(/box-shadow:\s*inset -1px 0 0 var\(--dse-metal-line\);/); // the edge rule, an existing line token
		// opaque: each pinned background ends in a solid colour layer (dark, and the light override)
		for (const cell of ['name', 'corner']) {
			const rule = css.match(new RegExp(`\\}\\n\\t\\.dse-mt__board\\[data-overflow='on'\\] > \\.dse-mt__board-${cell}\\s*\\{([\\s\\S]*?)\\n\\t\\}`));
			expect(rule).not.toBeNull();
			const backgrounds = [...rule![1].matchAll(/background:\s*([^;]+);/g)].map((m) => m[1]);
			expect(backgrounds).toHaveLength(2); // dark, body.theme-light
			for (const b of backgrounds) expect(b).toMatch(/(^|,\s*)#[0-9a-f]{6}$/);
		}
		// the ≤420px stacked layout un-pins the name band
		const stacked = css.match(/@container dse-mt \(max-width: 420px\)\s*\{[\s\S]*?\.dse-mt__board\[data-overflow='on'\] > \.dse-mt__board-name\s*\{([\s\S]*?)\n\t\t\}/);
		expect(stacked).not.toBeNull();
		expect(stacked![1]).toMatch(/position:\s*relative;/);
		expect(stacked![1]).toMatch(/z-index:\s*auto;/);
		expect(stacked![1]).toMatch(/box-shadow:\s*none;/);
	});
});

describe('SC-191 fix round 4: re-review-2 finding 2c — round headers agree with a complete montage', () => {
	// montage-done is limit-ended MID-ROUND (successes 6/6 hits success_limit before round 3
	// finished — Yenna/Osric/Talin never got a round-3 entry). Pre-fix, `roundState()` keyed
	// off `current_round` alone, so round 3's HEADER read 'current'/"in play" while every
	// round-3 CELL underneath it (gated on `complete` since fix round 1) already read 'past'.
	test('on a complete montage (montage-done, limit-ended mid-round), every round header reads past/"done" — none reads "in play"', async () => {
		const { root } = await renderMontage(montageDoneYaml);
		const heads = Array.from(root.querySelectorAll('.dse-mt__board-rhead'));
		expect(heads).toHaveLength(3);
		for (const head of heads) {
			expect(head.getAttribute('data-state')).toBe('past');
			expect(head.querySelector('.dse-mt__rhead-sub')?.textContent).toBe('done');
		}
		// Sanity: the cells this round already agreed with are still 'past' too — the fix
		// brings the header in line with them, not the other way around.
		const round3Cells = Array.from(root.querySelectorAll('.dse-mt__cell[data-round="3"]'));
		expect(round3Cells.length).toBeGreaterThan(0);
		for (const cell of round3Cells) {
			expect(cell.getAttribute('data-state')).toBe('past');
		}
	});

	// No regression: fixture-mid is NOT complete (successes 5/6, current_round 3) — its
	// current round must still read 'current'/"in play".
	test('no regression: on an in-progress montage (fixture-mid), the current round header still reads "in play"', async () => {
		const { root } = await renderMontage(montageMidYaml);
		const current = root.querySelector('.dse-mt__board-rhead[data-round="3"]') as HTMLElement;
		expect(current.getAttribute('data-state')).toBe('current');
		expect(current.querySelector('.dse-mt__rhead-sub')?.textContent).toBe('in play');
		const past = root.querySelector('.dse-mt__board-rhead[data-round="1"]') as HTMLElement;
		expect(past.getAttribute('data-state')).toBe('past');
		expect(past.querySelector('.dse-mt__rhead-sub')?.textContent).toBe('done');
	});
});

// SC-595: the Montage sheet opened (`openTrackedModal`) from a board in a hover preview. Obsidian's popover hides itself on a `click`
// that reaches its window (stand-in: a `window` bubble spy), which unloads the board and closes the sheet.
describe('SC-595: the Montage sheet opened from a board in a hover preview', () => {
	let windowClicks: jest.Mock;
	beforeEach(() => {
		windowClicks = jest.fn();
		window.addEventListener('click', windowClicks);
	});
	afterEach(() => {
		window.removeEventListener('click', windowClicks);
		document.body.innerHTML = '';
	});

	async function openFrom(inPreview: boolean) {
		const popover = document.body.appendChild(document.createElement('div'));
		if (inPreview) popover.className = 'popover hover-popover';
		const containerEl = popover.appendChild(document.createElement('div'));
		const { root } = await renderMontage(montageMidYaml, { containerEl });
		cellFor(root, 'Kira', 3).click();
		windowClicks.mockClear(); // the cell's own click is the opening event
		return document.body.lastElementChild as HTMLElement;
	}

	test('a click on the sheet never reaches the window', async () => {
		const modalEl = await openFrom(true);
		expect(modalEl.classList.contains('dse-mt__sheet')).toBe(true);

		(modalEl.querySelector('.dse-modal__title') as HTMLElement).click();

		expect(windowClicks).not.toHaveBeenCalled();
	});

	test('control: opened from a board that is not in a hover preview, a click on the sheet reaches the window', async () => {
		const modalEl = await openFrom(false);

		(modalEl.querySelector('.dse-modal__title') as HTMLElement).click();

		expect(windowClicks).toHaveBeenCalledTimes(1);
	});
});

// SC-597: Enter / Space on a board cell in a hover preview. Obsidian's popover keeps itself (and the sheet it holds) open only when a
// `click` goes through the preview (see stamina-bar.test.ts's SC-597 suite); the key now clicks the cell. The stand-in for the popover
// is its click-to-edit helper on the `.hover-popover`'s container: it records the click and arms its keymap push (10 ms, a literal).
describe('SC-597: the Montage sheet opened by the keyboard from a board cell in a hover preview', () => {
	let clicks: MouseEvent[];
	let windowClicks: jest.Mock;
	const popoverScope = new Scope();
	// Kira's rounds 1-2 are logged (an edit cell); an empty past round is a new-entry cell.
	const PAST_EMPTY_YAML = ['title: Probe', 'rounds: 3', 'participants:', '  - name: Kira', 'current_round: 3'].join('\n');
	beforeEach(() => {
		jest.useFakeTimers();
		clicks = [];
		windowClicks = jest.fn();
		window.addEventListener('click', windowClicks);
	});
	afterEach(() => {
		window.removeEventListener('click', windowClicks);
		jest.useRealTimers();
		document.body.innerHTML = '';
	});

	async function render(inPreview: boolean, yaml: string = montageMidYaml) {
		const app = new App();
		const popover = document.body.appendChild(document.createElement('div'));
		if (inPreview) popover.className = 'popover hover-popover';
		const containerEl = popover.appendChild(document.createElement('div'));
		containerEl.addEventListener('click', (evt) => {
			clicks.push(evt);
			setTimeout(() => app.keymap.pushScope(popoverScope), 10);
		});
		const { root } = await renderMontage(yaml, { containerEl }, { app: app as any });
		return { app, containerEl, root };
	}
	const press = (el: HTMLElement, key: string, init: KeyboardEventInit = {}) => {
		const evt = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
		el.dispatchEvent(evt);
		return evt;
	};
	const sheets = () => document.querySelectorAll('.dse-mt__sheet').length;

	test.each([
		['Enter on a logged cell', 'Enter', montageMidYaml, 'Kira', 2],
		['Space on a logged cell', ' ', montageMidYaml, 'Kira', 2],
		['Enter on an empty past-round cell', 'Enter', PAST_EMPTY_YAML, 'Kira', 1],
		['Space on an empty past-round cell', ' ', PAST_EMPTY_YAML, 'Kira', 1],
	])('%s sends one click through the preview to the cell (and the sheet\'s own synthetic click from the anchor, SC-598), and the sheet is open at once', async (_name, key, yaml, hero, round) => {
		const { containerEl, root } = await render(true, yaml);
		const cell = cellFor(root, hero, round);

		const evt = press(cell, key);

		expect(clicks).toHaveLength(2);
		expect(clicks.filter((c) => c.target === cell)).toHaveLength(1); // the key's click
		expect(clicks.filter((c) => c.target === containerEl)).toHaveLength(1); // SC-598's synthetic click, from the anchor
		expect(clicks[0].target).toBe(cell);
		expect(clicks[0].bubbles).toBe(true);
		expect(sheets()).toBe(1);
		expect(evt.defaultPrevented).toBe(true);
	});

	test('Escape closes the sheet and leaves the preview: the sheet is back on top of the preview\'s own scope push', async () => {
		const { app, root } = await render(true);
		const onKey = (e: KeyboardEvent) => {
			const mods = [e.ctrlKey && 'Ctrl', e.metaKey && 'Meta', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean).join(',');
			if (app.keymap.top?.handleKey(e, { modifiers: mods, key: e.key, vkey: e.code }) === false) e.preventDefault();
		};
		window.addEventListener('keydown', onKey, true);
		try {
			press(cellFor(root, 'Kira', 2), 'Enter');
			jest.advanceTimersByTime(20); // the popover's 10 ms push, then the sheet's 10 ms re-push after it, are done
			expect(app.keymap.scopes[0]).toBe(popoverScope);
			expect(app.keymap.top).not.toBe(popoverScope);
			jest.advanceTimersByTime(200); // the 150 ms re-push too
			expect(app.keymap.top).not.toBe(popoverScope);
			press(document.body, 'Escape');

			expect(sheets()).toBe(0);
			expect(app.keymap.top).toBe(popoverScope);
		} finally {
			window.removeEventListener('keydown', onKey, true);
		}
	});

	test('control: outside a hover preview, Enter opens one sheet from one click', async () => {
		const { root } = await render(false);

		press(cellFor(root, 'Kira', 2), 'Enter');

		expect(clicks).toHaveLength(1);
		expect(windowClicks).toHaveBeenCalledTimes(1);
		expect(sheets()).toBe(1);
	});

	test.each([
		['Ctrl+Enter', 'Enter', { ctrlKey: true }],
		['Meta+Enter', 'Enter', { metaKey: true }],
		['Alt+Enter', 'Enter', { altKey: true }],
		['a held Enter', 'Enter', { repeat: true }],
		['another key', 'a', {}],
	])('%s on a cell sends no click and opens no sheet', async (_name, key, init) => {
		const { root } = await render(true);

		const evt = press(cellFor(root, 'Kira', 2), key, init);

		expect(clicks).toHaveLength(0);
		expect(sheets()).toBe(0);
		expect(evt.defaultPrevented).toBe(false);
	});

	test('an Enter that something else already handled sends no click, and one from a child of the cell is not the cell\'s', async () => {
		const { containerEl, root } = await render(true);
		containerEl.addEventListener('keydown', (e) => e.preventDefault(), true);
		press(cellFor(root, 'Kira', 2), 'Enter');
		expect(clicks).toHaveLength(0);

		const fresh = await render(true);
		press(cellFor(fresh.root, 'Kira', 2).querySelector('.dse-mt__cell-face') as HTMLElement, 'Enter');
		expect(clicks).toHaveLength(0);
		expect(sheets()).toBe(0);
	});
});

// A hand-written roster that only names its heroes: the hero's entry in the block has no
// `skills_used` list. The sheet used to throw part-way through onOpen and stay half-built.
describe('the Montage sheet for a hero whose entry has no skills_used list', () => {
	const KEYLESS = [
		'rounds: 3',
		'success_limit: 6',
		'failure_limit: 3',
		'successes: 1',
		'failures: 0',
		'participants:',
		'  - name: Kira',
		'entries:',
		'  - hero: Kira',
		'    round: 1',
		'    result: success',
		'    skill: Nature',
		'current_round: 2',
	].join('\n');
	let pageErrors: ErrorEvent[];
	const onError = (e: ErrorEvent) => {
		pageErrors.push(e);
		e.preventDefault();
	};
	beforeEach(() => {
		pageErrors = [];
		window.addEventListener('error', onError);
	});
	afterEach(() => {
		window.removeEventListener('error', onError);
		jest.useRealTimers();
		document.body.innerHTML = '';
	});

	test('editing a logged action opens a fully built sheet, with no reuse warning, and throws nothing', async () => {
		const { root } = await renderMontage(KEYLESS);
		cellFor(root, 'Kira', 1).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		expect(modalEl.classList.contains('dse-mt__sheet')).toBe(true);
		expect(sheetFieldLabels(modalEl)).toEqual(['Result', 'Skill', 'Note']);
		expect(modalEl.querySelector('.dse-mt__sheet-sub')?.textContent).toBe('recorded as a success with Nature');
		expect((modalEl.querySelector('input[aria-label="Skill used"]') as HTMLInputElement).value).toBe('Nature');
		expect(modalEl.querySelector('button[aria-label="Save"]')).not.toBeNull();
		expect(modalEl.querySelector('button[aria-label="Remove this action"]')).not.toBeNull();
		const warn = modalEl.querySelector('.dse-mt__sheet-warn') as HTMLElement;
		expect(warn.hidden).toBe(true);
		expect(warn.textContent).toBe('');
		expect(pageErrors).toEqual([]);
	});

	test('typing a skill in the open sheet shows no reuse warning and throws nothing', async () => {
		const { root } = await renderMontage(KEYLESS);
		cellFor(root, 'Kira', 1).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		const skillInput = modalEl.querySelector('input[aria-label="Skill used"]') as HTMLInputElement;
		skillInput.value = 'Insight';
		skillInput.dispatchEvent(new Event('input'));
		expect((modalEl.querySelector('.dse-mt__sheet-warn') as HTMLElement).hidden).toBe(true);
		expect(pageErrors).toEqual([]);
	});

	test('saving a corrected skill writes the key with that skill', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(KEYLESS);
		cellFor(root, 'Kira', 1).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		const skillInput = modalEl.querySelector('input[aria-label="Skill used"]') as HTMLInputElement;
		skillInput.value = 'Insight';
		skillInput.dispatchEvent(new Event('input'));
		(modalEl.querySelector('button[aria-label="Save"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect((host.replaceSource as jest.Mock).mock.calls[0][0]).toContain('  - name: Kira\n    skills_used:\n      - Insight');
		expect(pageErrors).toEqual([]);
	});

	test('saving an edit that changes only the note writes no skills_used key into the hero\'s entry', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(KEYLESS);
		cellFor(root, 'Kira', 1).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		const noteInput = modalEl.querySelector('textarea[aria-label="Note"]') as HTMLTextAreaElement;
		noteInput.value = 'Found a handhold.';
		noteInput.dispatchEvent(new Event('input'));
		(modalEl.querySelector('button[aria-label="Save"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('note: Found a handhold.');
		expect(written).toContain('  - name: Kira\nentries:');
		expect(written).not.toContain('skills_used');
		expect(pageErrors).toEqual([]);
	});

	test('removing the logged action writes no skills_used key into the hero\'s entry', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(KEYLESS);
		cellFor(root, 'Kira', 1).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		(modalEl.querySelector('button[aria-label="Remove this action"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('  - name: Kira\ncurrent_round');
		expect(written).not.toContain('skills_used');
		expect(pageErrors).toEqual([]);
	});
});

// A hand-typed `participants` list with items that are not a hero with a name (an empty item, a
// bare number or word, a misspelt key, an empty or numeric name). The board used to fail to draw;
// now it skips them, and a write leaves whatever they carry as typed.
describe('a Montage block whose participants list holds items that are not a hero with a name', () => {
	const MESSY = [
		'rounds: 3',
		'success_limit: 6',
		'failure_limit: 3',
		'successes: 1',
		'failures: 0',
		'participants:',
		'  - ',
		'  - name: Kira',
		'  - 7',
		'  - Ash',
		'  - nmae: Ash',
		'  - name: Vex',
		'  - skills_used: [Climb]',
		"  - name: ''",
		'  - name: 7',
		'  - {}',
		'entries:',
		'  - hero: Kira',
		'    round: 1',
		'    result: success',
		'    skill: Nature',
		'  - hero: Kira',
		'    round: 2',
		'    result: failure',
		'current_round: 2',
	].join('\n');
	/** What each item with content reads after a write: in the order typed, with the heroes among them. */
	const keptItems = (written: string): unknown[] => parseYaml(written).participants;
	const KEPT = (kira: unknown, vex: unknown, zed?: unknown): unknown[] => [
		kira,
		7,
		'Ash',
		{ nmae: 'Ash' },
		vex,
		{ skills_used: ['Climb'] },
		{ name: '' },
		{ name: 7 },
		...(zed === undefined ? [] : [zed]),
	];
	let pageErrors: ErrorEvent[];
	let warn: jest.SpyInstance;
	const onError = (e: ErrorEvent) => {
		pageErrors.push(e);
		e.preventDefault();
	};
	beforeEach(() => {
		pageErrors = [];
		window.addEventListener('error', onError);
		warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
	});
	afterEach(() => {
		window.removeEventListener('error', onError);
		warn.mockRestore();
		jest.useRealTimers();
		document.body.innerHTML = '';
	});

	test('the board draws a row for each real hero only, counts only them, and throws nothing', async () => {
		const { root } = await renderMontage(MESSY);
		expect(root.querySelector('.dse-mt__board')).not.toBeNull();
		expect(root.textContent).not.toContain('failed to render');
		expect(heroRows(root).map((el) => el.getAttribute('data-hero'))).toEqual(['Kira', 'Vex']);
		expect(root.querySelector('.dse-mt__head')?.textContent).toContain('2 heroes');
		expect(root.querySelector('.dse-mt__board-empty')).toBeNull();
		expect(pageErrors).toEqual([]);
	});

	test('the bottom "Log an action…" opens the sheet for the next real hero, never one of the skipped items', async () => {
		const { root } = await renderMontage(MESSY); // Kira has acted in round 2; Vex has not
		(root.querySelector('.dse-mt__actionrow button[aria-label="Log an action…"]') as HTMLButtonElement).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		expect(modalEl.querySelector('.dse-modal__title')?.textContent).toBe('Vex · round 2');
		expect(pageErrors).toEqual([]);
	});

	test('logging an action for a real hero writes the entry and leaves every skipped item as typed, in place', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(MESSY);
		cellFor(root, 'Vex', 2).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		const skillInput = modalEl.querySelector('input[aria-label="Skill used"]') as HTMLInputElement;
		skillInput.value = 'Insight';
		skillInput.dispatchEvent(new Event('input'));
		(modalEl.querySelector('button[aria-label="Log"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const written = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(written).toContain('successes: 2');
		expect(keptItems(written)).toEqual(KEPT({ name: 'Kira' }, { name: 'Vex', skills_used: ['Insight'] }));
		expect(written).toContain('  - 7\n  - Ash\n  - nmae: Ash\n  - name: Vex\n');
		expect(heroRows(host.containerEl.firstElementChild as HTMLElement).map((el) => el.getAttribute('data-hero'))).toEqual(['Kira', 'Vex']);
		expect(pageErrors).toEqual([]);
	});

	test('editing and removing a real hero\'s logged action leaves every skipped item as typed, in place', async () => {
		jest.useFakeTimers();
		const { root, host } = await renderMontage(MESSY);
		cellFor(root, 'Kira', 1).click();
		const editEl = document.body.lastElementChild as HTMLElement;
		const noteInput = editEl.querySelector('textarea[aria-label="Note"]') as HTMLTextAreaElement;
		noteInput.value = 'Found a handhold.';
		noteInput.dispatchEvent(new Event('input'));
		(editEl.querySelector('button[aria-label="Save"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const afterEdit = (host.replaceSource as jest.Mock).mock.calls[0][0] as string;
		expect(afterEdit).toContain('note: Found a handhold.');
		expect(keptItems(afterEdit)).toEqual(KEPT({ name: 'Kira' }, { name: 'Vex' }));

		const rebuilt = host.containerEl.firstElementChild as HTMLElement;
		cellFor(rebuilt, 'Kira', 2).click();
		const removeEl = document.body.lastElementChild as HTMLElement;
		(removeEl.querySelector('button[aria-label="Remove this action"]') as HTMLButtonElement).click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		const afterRemove = (host.replaceSource as jest.Mock).mock.calls[1][0] as string;
		expect(keptItems(afterRemove)).toEqual(KEPT({ name: 'Kira' }, { name: 'Vex' }));
		expect(afterRemove).toContain('  - 7\n  - Ash\n  - nmae: Ash\n  - name: Vex\n');
		expect(pageErrors).toEqual([]);
	});

	test('a block whose list holds only skipped items draws the "No heroes yet" row', async () => {
		const { root } = await renderMontage('rounds: 2\nparticipants:\n  - \n  - nmae: Ash\n');
		expect(heroRows(root)).toEqual([]);
		expect(root.querySelector('.dse-mt__board-empty')?.textContent).toContain('No heroes yet');
		expect(pageErrors).toEqual([]);
	});
});

describe('SC-627: Add a hero refuses a name already on the board', () => {
	const BOARD = ['rounds: 3', 'success_limit: 6', 'failure_limit: 3', 'participants:', '  - name: Kira', '  - name: Bram'].join('\n');
	let pageErrors: ErrorEvent[];
	const onError = (e: ErrorEvent) => {
		pageErrors.push(e);
		e.preventDefault();
	};
	beforeEach(() => {
		pageErrors = [];
		window.addEventListener('error', onError);
	});
	afterEach(() => {
		window.removeEventListener('error', onError);
		jest.restoreAllMocks();
		jest.useRealTimers();
		document.body.innerHTML = '';
	});

	/** Open Add a hero from the board's "+" and hand back its parts. `view` is the live MontageView and `modal` the window object. */
	async function openAdd(source: string = BOARD) {
		jest.useFakeTimers();
		let view!: MontageView;
		let modal!: MontageAddHeroModal;
		const opened = jest.spyOn(MontageAddHeroModal.prototype, 'onOpen').mockImplementation(function (this: MontageAddHeroModal) {
			modal = this;
			opened.mockRestore();
			this.onOpen();
		});
		const tracked = jest.spyOn(MontageView.prototype as any, 'openTrackedModal').mockImplementation(function (this: MontageView, ...args: unknown[]) {
			view = this;
			tracked.mockRestore();
			return (this as any).openTrackedModal(...args);
		});
		const { root, host } = await renderMontage(source);
		(root.querySelector('.dse-mt__board-addhero') as HTMLButtonElement).click();
		const modalEl = document.body.lastElementChild as HTMLElement;
		const input = modalEl.querySelector('input[aria-label="Hero\'s name"]') as HTMLInputElement;
		const add = modalEl.querySelector('button[aria-label="Add"]') as HTMLButtonElement;
		const warn = modalEl.querySelector('.dse-mt__sheet-warn') as HTMLElement;
		const type = (value: string) => {
			input.value = value;
			input.dispatchEvent(new Event('input'));
		};
		return { root, host, view, modal, modalEl, input, add, warn, type };
	}

	test('an exact duplicate disables Add and says why in the shared warn element', async () => {
		const { add, warn, type } = await openAdd();
		expect(warn.hidden).toBe(true);
		expect(warn.getAttribute('role')).toBe('alert');
		type('Kira');
		expect(add.disabled).toBe(true);
		expect(warn.hidden).toBe(false);
		expect(warn.textContent).toBe('Kira is already on the board');
	});

	test('a casing variant is refused too, and the message gives the board\'s spelling', async () => {
		const { add, warn, type } = await openAdd();
		type('kIRA');
		expect(add.disabled).toBe(true);
		expect(warn.hidden).toBe(false);
		expect(warn.textContent).toBe('Kira is already on the board');
	});

	test('a padded name is refused', async () => {
		const { add, warn, type } = await openAdd();
		type('  Kira  ');
		expect(add.disabled).toBe(true);
		expect(warn.textContent).toBe('Kira is already on the board');
	});

	test('a fresh name enables Add with the message hidden, and backing off a taken name clears the message', async () => {
		const { add, warn, type } = await openAdd();
		type('Osric');
		expect(add.disabled).toBe(false);
		expect(warn.hidden).toBe(true);
		type('Bram');
		expect(add.disabled).toBe(true);
		expect(warn.hidden).toBe(false);
		type('Bra');
		expect(add.disabled).toBe(false);
		expect(warn.hidden).toBe(true);
		expect(warn.textContent).toBe('');
		type('');
		expect(add.disabled).toBe(true);
		expect(warn.hidden).toBe(true);
	});

	test('a hero added from outside while the window is open counts: Add re-checks the live board and writes nothing', async () => {
		const { host, view, add, warn, type, modalEl } = await openAdd();
		type('Osric');
		expect(add.disabled).toBe(false);
		// A real outside edit REPLACES the view's model (`ElementView.update`); it does not mutate the old one.
		const outside = `${BOARD}\n  - name: osric`;
		(view as any).model = parse(parseYaml(outside), outside);
		add.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(host.replaceSource).not.toHaveBeenCalled();
		expect(modalEl.isConnected).toBe(true);
		expect(add.disabled).toBe(true);
		expect(warn.textContent).toBe('osric is already on the board');
	});

	test('the view callback writes nothing for a duplicate even when the window check is bypassed', async () => {
		const { host, root, modal, add, type } = await openAdd();
		(modal as any).heroNamed = () => undefined;
		type('KIRA');
		expect(add.disabled).toBe(false);
		add.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(host.replaceSource).not.toHaveBeenCalled();
		expect(heroRows(root)).toHaveLength(2);
	});

	test('a hero stored with padding on the board still matches the typed name', async () => {
		const { add, warn, type } = await openAdd(['rounds: 3', 'participants:', '  - name: "  Kira "'].join('\n'));
		type('kira');
		expect(add.disabled).toBe(true);
		expect(warn.hidden).toBe(false);
		expect(warn.textContent).toMatch(/Kira.*is already on the board/);
	});

	test('a fresh name still adds exactly one hero', async () => {
		const { host, add, type } = await openAdd();
		type('Osric');
		add.click();
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(host.replaceSource).toHaveBeenCalledTimes(1);
		expect(parseYaml((host.replaceSource as jest.Mock).mock.calls[0][0] as string).participants).toEqual([
			{ name: 'Kira' },
			{ name: 'Bram' },
			{ name: 'Osric', skills_used: [] },
		]);
	});

	test('items in participants that are not heroes are no names and throw nothing', async () => {
		const { add, warn, type } = await openAdd(
			['rounds: 3', 'participants:', '  - Ash', '  - 7', '  - nmae: Ash', '  - name: 7', '  - name: Kira'].join('\n'),
		);
		for (const typed of ['Ash', '7', 'nmae']) {
			type(typed);
			expect(add.disabled).toBe(false);
			expect(warn.hidden).toBe(true);
		}
		type('kira');
		expect(add.disabled).toBe(true);
		expect(pageErrors).toEqual([]);
	});
});

// GH #372: the folded line of a finished montage says "complete", not a round number.
describe('GH #372: the folded line of a finished montage', () => {
	afterEach(() => {
		jest.useRealTimers();
		document.body.innerHTML = '';
	});

	const block = (over: Record<string, string | number> = {}) => {
		const d: Record<string, string | number> = {
			title: 'Cross the Gap',
			rounds: 2,
			success_limit: 6,
			failure_limit: 3,
			successes: 3,
			failures: 1,
			current_round: 3,
			...over,
		};
		return Object.entries(d)
			.filter(([, v]) => v !== '')
			.map(([k, v]) => `${k}: ${v}`)
			.join('\n');
	};
	const press = (root: HTMLElement, selector: string) => (root.querySelector(selector) as HTMLButtonElement).click();
	const fold = (root: HTMLElement): string => {
		press(root, '[data-dse-control="chrome.collapse"]');
		expect(root.getAttribute('data-dse-collapsed')).toBe('on');
		return root.querySelector('.dse-chrome-summary__text')?.textContent ?? '';
	};

	test.each<[string, Record<string, string | number>, string]>([
		['out of rounds', {}, 'Montage: Cross the Gap (complete · 3/6)'],
		['out of rounds, typed past the end', { current_round: 99 }, 'Montage: Cross the Gap (complete · 3/6)'],
		['success limit reached mid-round', { successes: 6, current_round: 1 }, 'Montage: Cross the Gap (complete · 6/6)'],
		['failure limit reached mid-round', { failures: 3, current_round: 1 }, 'Montage: Cross the Gap (complete · 3/6)'],
		['the last round still in play', { current_round: 2 }, 'Montage: Cross the Gap (round 2 · 3/6)'],
		['no title', { title: '' }, 'Montage (complete · 3/6)'],
	])('%s', async (_name, over, line) => {
		const { root } = await renderMontage(block(over));
		expect(fold(root)).toBe(line);
	});

	test('a finished montage that is drawn already folded (`collapsed: true`) says complete', async () => {
		const { root } = await renderMontage(`collapsed: true\n${block()}`);
		expect(root.getAttribute('data-dse-collapsed')).toBe('on');
		expect(root.querySelector('.dse-chrome-summary__text')?.textContent).toBe('Montage: Cross the Gap (complete · 3/6)');
	});

	test('the line follows the model: End round on the last round says complete, Reopen names a round again', async () => {
		jest.useFakeTimers();
		const { host } = await renderMontage(block({ current_round: 2 }));
		const card = () => host.containerEl.firstElementChild as HTMLElement;
		expect(fold(card())).toBe('Montage: Cross the Gap (round 2 · 3/6)');
		press(card(), '[data-dse-control="chrome.expand"]');

		press(card(), '.dse-mt__actionrow button[aria-label="End round 2"]');
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(fold(card())).toBe('Montage: Cross the Gap (complete · 3/6)');
		press(card(), '[data-dse-control="chrome.expand"]');

		press(card(), '.dse-mt__actionrow button[aria-label="Reopen"]');
		await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS);
		expect(fold(card())).toBe('Montage: Cross the Gap (round 3 · 3/6)');
	});
});
