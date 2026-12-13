// GH #78 — the initiative tracker's statblock link: a hero or creature whose `statblock:` string resolved to a note gets an "Open
// statblock" button beside its name, and its Stamina window (the double-click "quick reference") offers the same. Through the REAL
// ElementPipeline, with the e2e fixture (e2e/vaults/shipped/Initiative/statblock-links.md and its three statblock notes) loaded into the
// mock vault, and a REAL compendium index for the `scc.v1:` cases. Every write is read off `replaceSource`.
//   - the link shows for a bare vault path and for an SCC code, and not for an entry with no `statblock:`, an inline statblock, or a ref
//     whose block is empty (the one ref that resolves to no data without an error);
//   - a click opens the note in a NEW tab through `workspace.getLeaf(...).openFile`, so the tracker stays open (Ctrl/Cmd-click or a
//     middle click: a new tab too; Ctrl/Cmd+Alt-click: a split; Ctrl/Cmd+Alt+Shift-click: a window) and writes nothing; a note deleted
//     since the tracker loaded gets a Notice instead; the block is serialized byte for byte as before (nothing about the link is note
//     content);
//   - a read-only host (canvas) has the link, because opening a note is not a write;
//   - a refused creature (SC-393) keeps its link and still has no other control;
//   - both Stamina windows offer "Open statblock", which opens the note and closes the window (nothing applied) without handing focus
//     back to the tracker row; when the note was deleted, the window stays open with what was typed.
import * as fs from 'fs';
import * as path from 'path';
import { ElementPipeline } from '../../../src/framework/pipeline';
import type { BlockHost, RenderMode } from '../../../src/framework/host/BlockHost';
import { PERSIST_DEBOUNCE_MS } from '../../../src/framework/view';
import { initiativeElement } from '../../../src/elements/initiative/definition';
import { makeCompendiumDeps, loadMdDseFixture } from './_refHarness';
import { App, Notice } from '../../mocks/obsidian';
import { StaminaEditModal } from '../../../src/views/StaminaEditModal';
import { StaminaBar } from '../../../src/model/StaminaBar';

const VAULT = path.join(__dirname, '../../../e2e/vaults/shipped');
const NOTES = ['Initiative/statblocks/Wolf.md', 'Initiative/statblocks/Bandit.md', 'Initiative/statblocks/Rat.md'];
/** The tracker block of the e2e fixture: Alice Alpha (no statblock), Wolf (a hero by bare path), two Bandits, a squad of three Rats. */
const LINKS = /```ds-initiative\n([\s\S]*?)\n```/.exec(fs.readFileSync(path.join(VAULT, 'Initiative/statblock-links.md'), 'utf8'))![1];

const GOBLIN_REL = 'monster/goblin/statblock/goblin-stinker.md';
const GOBLIN = 'scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker';
const PANTHER_REL = 'monster/companion/beastheart/statblock/panther.md';
const PANTHER = 'scc.v1:mcdm.beastheart.v1/monster.companion.beastheart.statblock/panther';

function makeHost(canPersist: boolean) {
	const replaceSource = jest.fn(async (_s: string) => true);
	return {
		mode: 'reading' as RenderMode,
		sourcePath: 'Encounter.md',
		containerEl: document.createElement('div'),
		canPersist,
		addChild: (c: unknown) => c,
		getBlockInfo: () => ({ language: 'ds-initiative', lineStart: 0, lineEnd: 30 }),
		replaceSource,
		blockKey: () => 'Encounter.md::ds-initiative::0',
	} as unknown as BlockHost & { containerEl: HTMLElement; replaceSource: typeof replaceSource };
}

// The persist debounce runs on a FAKE clock, as in initiative-stamina-state.test.ts.
const settle = async () => {
	for (let i = 0; i < 6; i++) await Promise.resolve();
	await jest.advanceTimersByTimeAsync(PERSIST_DEBOUNCE_MS + 60);
};
async function pump<T>(p: Promise<T>): Promise<T> {
	let done = false;
	const finished = p.finally(() => {
		done = true;
	});
	while (!done) await jest.advanceTimersByTimeAsync(1);
	return finished;
}

const q = (root: ParentNode, sel: string, n = 0): HTMLElement => {
	const el = root.querySelectorAll<HTMLElement>(sel)[n];
	if (!el) throw new Error(`no ${sel}[${n}]`);
	return el;
};
const all = (root: ParentNode, sel: string): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>(sel));
const LINK = '[data-dse-control="init.statblock"]';

/** Mount `src` as the pipeline would: the e2e statblock notes and the md-dse Goblin / Panther fixtures are in the vault. */
async function mount(src: string, opts: { canPersist?: boolean; notes?: Record<string, string> } = {}) {
	const { deps, vault, app } = makeCompendiumDeps();
	for (const rel of NOTES) (vault as any).setFile(rel, fs.readFileSync(path.join(VAULT, rel), 'utf8'));
	for (const [rel, text] of Object.entries(opts.notes ?? {})) (vault as any).setFile(rel, text);
	loadMdDseFixture(vault, GOBLIN_REL);
	loadMdDseFixture(vault, PANTHER_REL);
	const host = makeHost(opts.canPersist ?? true);
	await pump(new ElementPipeline(deps).run(initiativeElement, src, host));
	await settle();
	const root = host.containerEl.firstElementChild as HTMLElement;
	const err = root.querySelector('.dse-error-card');
	if (err) throw new Error('error card: ' + err.textContent);
	const opened = (app.workspace as any).openFileCalls as Array<{ path: string; newLeaf?: unknown }>;
	const pathOf = (rel: string): string => (vault as any).allFiles().find((f: { path: string }) => f.path.endsWith(rel)).path;
	return { root, app, vault, opened, pathOf, writes: () => host.replaceSource.mock.calls.map((c) => c[0] as string) };
}

beforeEach(() => {
	jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
});
afterEach(() => {
	document.body.innerHTML = '';
	jest.useRealTimers();
});

describe('GH #78: the statblock link beside a name', () => {
	test('a hero and a creature whose statblock is a vault path get a labelled link; a hero with no statblock does not', async () => {
		const { root } = await mount(LINKS);
		const [alice, wolf] = all(root, '.dse-init__group--heroes .dse-init__row');
		expect(alice.querySelector(LINK)).toBeNull();
		const wolfLink = q(wolf, `.dse-init__name > ${LINK}`);
		expect(wolfLink.tagName).toBe('BUTTON');
		expect(wolfLink.getAttribute('aria-label')).toBe('Open statblock: Wolf');
		expect(wolfLink.classList.contains('dse-init__statblock')).toBe(true);
		// The name keeps its text (the button is an icon), and the merged name came from the statblock.
		expect(q(wolf, '.dse-init__name').textContent).toBe('Wolf');
		// The open creature's detail row: the link names the creature, not the instance.
		const bandits = all(root, '.dse-init__group--enemies .dse-init__groupbody')[0];
		expect(q(bandits, '.dse-init__detail .dse-init__name').textContent).toBe('Bandit #1');
		expect(q(bandits, `.dse-init__detail .dse-init__name > ${LINK}`).getAttribute('aria-label')).toBe('Open statblock: Bandit');
	});

	test('a click opens the note in a new tab (the tracker stays open), as do Ctrl/Cmd-click and a middle click; Ctrl/Cmd+Alt-click a split, Ctrl/Cmd+Alt+Shift-click a window; nothing is written', async () => {
		const { root, opened, writes } = await mount(LINKS);
		const wolfLink = q(root, `.dse-init__group--heroes ${LINK}`);
		wolfLink.click();
		wolfLink.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
		wolfLink.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true, altKey: true }));
		wolfLink.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true, altKey: true, shiftKey: true }));
		const middle = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 });
		wolfLink.dispatchEvent(middle);
		wolfLink.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 2 })); // a right click is not a link click
		q(root, `.dse-init__group--enemies ${LINK}`).click();
		await settle();
		expect(opened).toEqual([
			{ path: 'Initiative/statblocks/Wolf.md', newLeaf: 'tab' },
			{ path: 'Initiative/statblocks/Wolf.md', newLeaf: 'tab' },
			{ path: 'Initiative/statblocks/Wolf.md', newLeaf: 'split' },
			{ path: 'Initiative/statblocks/Wolf.md', newLeaf: 'window' },
			{ path: 'Initiative/statblocks/Wolf.md', newLeaf: 'tab' },
			{ path: 'Initiative/statblocks/Bandit.md', newLeaf: 'tab' },
		]);
		expect(middle.defaultPrevented).toBe(true);
		expect(writes()).toEqual([]);
	});

	test('a note deleted after the tracker loaded is not opened (nor created): a Notice says so; a renamed note still opens', async () => {
		const { root, vault, opened, writes } = await mount(LINKS);
		await (vault as any).delete((vault as any).getAbstractFileByPath('Initiative/statblocks/Wolf.md'));
		(vault as any).rename('Initiative/statblocks/Bandit.md', 'Bestiary/Bandit.md');
		const before = Notice.notices.length;
		q(root, `.dse-init__group--heroes ${LINK}`).click();
		expect(Notice.notices.slice(before)).toEqual([
			'Draw Steel Elements: the statblock of Wolf (Initiative/statblocks/Wolf.md) is no longer in your vault.',
		]);
		q(root, `.dse-init__group--enemies ${LINK}`).click();
		await settle();
		expect(opened).toEqual([{ path: 'Bestiary/Bandit.md', newLeaf: 'tab' }]);
		expect((vault as any).getAbstractFileByPath('Initiative/statblocks/Wolf.md')).toBeNull();
		expect(writes()).toEqual([]);
	});

	test('an open that fails shows a Notice instead of an unhandled rejection', async () => {
		const { root, app } = await mount(LINKS);
		(app as any).workspace.getLeaf = () => ({ openFile: () => Promise.reject(new Error('boom')) });
		const error = jest.spyOn(console, 'error').mockImplementation(() => {});
		const before = Notice.notices.length;
		q(root, `.dse-init__group--heroes ${LINK}`).click();
		await settle();
		expect(Notice.notices.slice(before)).toEqual(["Draw Steel Elements: couldn't open Initiative/statblocks/Wolf.md."]);
		expect(error).toHaveBeenCalled();
		error.mockRestore();
	});

	test('an SCC code that resolves to a synced note gets the link too, and it opens that note', async () => {
		const src = `heroes:
  - name: Kaela
    max_stamina: 40
enemy_groups:
  - name: Goblins
    creatures:
      - statblock: ${GOBLIN}
        amount: 2`;
		const { root, opened, pathOf } = await mount(src);
		const link = q(root, `.dse-init__detail ${LINK}`);
		expect(link.getAttribute('aria-label')).toBe('Open statblock: Goblin Stinker');
		link.click();
		expect(opened).toEqual([{ path: pathOf(GOBLIN_REL), newLeaf: 'tab' }]);
	});

	test('no link for an entry without a statblock, an inline statblock map, or a ref whose block is empty', async () => {
		const src = `heroes:
  - name: Kaela
    max_stamina: 40
  - name: Bram
    max_stamina: 30
    statblock: Empty
enemy_groups:
  - name: Ogres
    creatures:
      - name: Ogre
        max_stamina: 60
        amount: 1
  - name: Trolls
    creatures:
      - name: Troll
        max_stamina: 80
        statblock:
          name: Troll
        amount: 1`;
		const { root } = await mount(src, { notes: { 'Empty.md': '```ds-statblock\nnull\n```\n' } });
		expect(all(root, '.dse-init__row').length).toBe(4); // Kaela, Bram, the Ogre's and the Troll's detail rows all drew
		expect(root.querySelector(LINK)).toBeNull();
	});

	test('the block is written byte for byte as before: a turn click adds only has_taken_turn, and the statblock strings stay', async () => {
		const { root, writes } = await mount(LINKS);
		q(root, '.dse-init__group--heroes .dse-init__entry:nth-child(3) .dse-init__turn').click(); // Wolf's turn box
		await settle();
		expect(writes()).toEqual([
			LINKS.replace('  - statblock: Initiative/statblocks/Wolf\n', '  - statblock: Initiative/statblocks/Wolf\n    has_taken_turn: true\n'),
		]);
	});

	test('a read-only host (canvas) has the link and it opens the note: navigation is not a write', async () => {
		const { root, opened, writes } = await mount(LINKS, { canPersist: false });
		expect(all(root, LINK)).toHaveLength(3); // Wolf, the open Bandit, the open Rat
		q(root, LINK).click();
		expect(opened).toEqual([{ path: 'Initiative/statblocks/Wolf.md', newLeaf: 'tab' }]);
		expect(writes()).toEqual([]);
	});

	test('SC-393: a refused creature keeps its statblock link, and it is the row\'s only control', async () => {
		const src = `heroes:
  - name: Kaela
    max_stamina: 40
enemy_groups:
  - name: Pack
    creatures:
      - statblock: ${PANTHER}
        amount: 1`;
		const { root, opened, pathOf } = await mount(src);
		const refused = q(root, '.dse-init__refused');
		expect(all(refused, 'button, input, [data-dse-control]')).toEqual([q(refused, `.dse-init__name > ${LINK}`)]);
		expect(q(refused, LINK).getAttribute('aria-label')).toBe('Open statblock: Panther');
		q(refused, LINK).click();
		expect(opened).toEqual([{ path: pathOf(PANTHER_REL), newLeaf: 'tab' }]);
	});
});

describe('GH #78: the statblock link on a squad captain and without a name', () => {
	test('on a captain\'s name line the link comes after the Captain badge', async () => {
		const src = `heroes:
  - name: Alice Alpha
    max_stamina: 30
enemy_groups:
  - name: Rat Squad
    is_squad: true
    creatures:
      - statblock: Initiative/statblocks/Rat
        amount: 3
        squad_role: minion
      - statblock: Initiative/statblocks/Bandit
        amount: 1
        squad_role: captain
    selectedInstanceKey: 1-1`;
		const { root } = await mount(src);
		const name = q(root, '.dse-init__detail .dse-init__name');
		expect(name.firstChild!.textContent).toBe('Bandit #1');
		expect(Array.from(name.children).map((el) => (el.classList.contains('dse-init__statblock') ? 'link' : el.className))).toEqual([
			expect.stringContaining('dse-init__captain'),
			'link',
		]);
	});

	test('a window given a link with no name labels its button plain "Open statblock"', () => {
		const modal = new StaminaEditModal(new App() as any, new StaminaBar(false, false, 20, 15, 0, 1), false, '', () => undefined, {
			statblock: { name: undefined, open: () => true },
		});
		modal.open();
		expect(q(document, '[data-dse-control="sedit.statblock"]').getAttribute('aria-label')).toBe('Open statblock');
		modal.close();
	});
});

describe('GH #78: "Open statblock" in the Stamina windows', () => {
	test('the hero\'s Stamina window offers it after its sections; a click closes the window, opens the note, and writes nothing', async () => {
		const { root, opened, writes } = await mount(LINKS);
		q(root, '.dse-init__group--heroes .dse-init__entry:nth-child(3) [data-dse-control="init.hero.stamina"]').click();
		const modal = q(document, '.dse-modal');
		const btn = q(modal, '[data-dse-control="sedit.statblock"]');
		expect(btn.getAttribute('aria-label')).toBe('Open statblock: Wolf');
		expect(btn.textContent).toBe('Open statblock');
		expect(btn.closest('.dse-modal__body')!.lastElementChild).toBe(btn.parentElement); // the last thing in the body
		btn.click();
		await settle();
		expect(document.querySelector('.dse-modal')).toBeNull();
		expect(opened).toEqual([{ path: 'Initiative/statblocks/Wolf.md', newLeaf: 'tab' }]);
		expect(writes()).toEqual([]);
	});

	test('the window\'s "Open statblock" does not hand focus back to the tracker row (it belongs to the note now); a middle click opens a new tab', async () => {
		const { root, app, opened } = await mount(LINKS);
		document.body.appendChild(root); // focus needs a connected tracker
		const opener = q(root, '.dse-init__group--heroes .dse-init__entry:nth-child(3) [data-dse-control="init.hero.stamina"]');
		opener.focus();
		opener.click();
		const btn = q(q(document, '.dse-modal'), '[data-dse-control="sedit.statblock"]');
		btn.focus();
		const middle = new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 });
		btn.dispatchEvent(middle);
		await settle();
		expect(document.querySelector('.dse-modal')).toBeNull();
		expect(middle.defaultPrevented).toBe(true);
		expect(opened).toEqual([{ path: 'Initiative/statblocks/Wolf.md', newLeaf: 'tab' }]);
		expect(root.contains(document.activeElement)).toBe(false);
		// The next window, closed with Escape, hands focus back to the row as before (the skip is one-shot).
		opener.focus();
		opener.click();
		q(q(document, '.dse-modal'), '[data-dse-control="sedit.reset"]').focus();
		const scopes = (app as any).keymap.scopes;
		scopes[scopes.length - 1].handleKey(new KeyboardEvent('keydown', { key: 'Escape' }), { modifiers: '', key: 'Escape', vkey: null });
		await settle();
		expect(document.querySelector('.dse-modal')).toBeNull();
		expect(document.activeElement).toBe(opener);
	});

	test('a hero without a statblock has no "Open statblock" in its window', async () => {
		const { root } = await mount(LINKS);
		q(root, '.dse-init__group--heroes [data-dse-control="init.hero.stamina"]').click(); // Alice
		expect(q(document, '.dse-modal').querySelector('[data-dse-control="sedit.reset"]')).not.toBeNull();
		expect(document.querySelector('[data-dse-control="sedit.statblock"]')).toBeNull();
	});

	test('a creature\'s window (double-click its cell) offers it; Ctrl/Cmd+Alt-click there opens a split', async () => {
		const { root, opened } = await mount(LINKS);
		const bandits = all(root, '.dse-init__group--enemies .dse-init__groupbody')[0];
		q(bandits, '.dse-init__cell', 1).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		const btn = q(q(document, '.dse-modal'), '[data-dse-control="sedit.statblock"]');
		expect(btn.getAttribute('aria-label')).toBe('Open statblock: Bandit');
		btn.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true, altKey: true }));
		expect(opened).toEqual([{ path: 'Initiative/statblocks/Bandit.md', newLeaf: 'split' }]);
	});

	test('a squad minion\'s pool window (double-click its cell) offers it, after the minion list', async () => {
		const { root, opened, writes } = await mount(LINKS);
		const rats = all(root, '.dse-init__group--enemies .dse-init__groupbody')[1];
		q(rats, '.dse-init__cell').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		const modal = q(document, '.dse-modal');
		expect(modal.querySelector('[data-dse-control="pool.stamina.input"]')).not.toBeNull();
		const btn = q(modal, '[data-dse-control="pool.statblock"]');
		expect(btn.getAttribute('aria-label')).toBe('Open statblock: Rat');
		expect(btn.closest('.dse-modal__body')!.lastElementChild).toBe(btn.parentElement);
		btn.click();
		await settle();
		expect(document.querySelector('.dse-modal')).toBeNull();
		expect(opened).toEqual([{ path: 'Initiative/statblocks/Rat.md', newLeaf: 'tab' }]);
		expect(writes()).toEqual([]);
	});

	test('a note deleted since the tracker loaded: the Notice shows, the window stays open with what was typed, and Escape still hands focus back', async () => {
		const { root, app, vault, opened, writes } = await mount(LINKS);
		document.body.appendChild(root); // focus needs a connected tracker
		await (vault as any).delete((vault as any).getAbstractFileByPath('Initiative/statblocks/Wolf.md'));
		const opener = q(root, '.dse-init__group--heroes .dse-init__entry:nth-child(3) [data-dse-control="init.hero.stamina"]');
		opener.focus();
		opener.click();
		const modal = q(document, '.dse-modal');
		const input = q(modal, '[data-dse-control="sedit.stamina.input"]') as HTMLInputElement;
		input.value = '7';
		input.dispatchEvent(new Event('input', { bubbles: true }));
		const before = Notice.notices.length;
		q(modal, '[data-dse-control="sedit.statblock"]').click();
		await settle();
		expect(Notice.notices.slice(before)).toEqual([
			'Draw Steel Elements: the statblock of Wolf (Initiative/statblocks/Wolf.md) is no longer in your vault.',
		]);
		expect(document.querySelector('.dse-modal')).toBe(modal);
		expect(input.value).toBe('7');
		expect(opened).toEqual([]);
		// The failed open left no focus skip behind: Escape closes the window and hands focus back to the row.
		q(modal, '[data-dse-control="sedit.reset"]').focus();
		const scopes = (app as any).keymap.scopes;
		scopes[scopes.length - 1].handleKey(new KeyboardEvent('keydown', { key: 'Escape' }), { modifiers: '', key: 'Escape', vkey: null });
		await settle();
		expect(document.querySelector('.dse-modal')).toBeNull();
		expect(document.activeElement).toBe(opener);
		expect(writes()).toEqual([]);
	});

	test('the pool window stays open too when its minions\' note was deleted', async () => {
		const { root, vault, opened } = await mount(LINKS);
		await (vault as any).delete((vault as any).getAbstractFileByPath('Initiative/statblocks/Rat.md'));
		const rats = all(root, '.dse-init__group--enemies .dse-init__groupbody')[1];
		q(rats, '.dse-init__cell').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
		const modal = q(document, '.dse-modal');
		const before = Notice.notices.length;
		q(modal, '[data-dse-control="pool.statblock"]').click();
		await settle();
		expect(Notice.notices.slice(before)).toEqual([
			'Draw Steel Elements: the statblock of Rat (Initiative/statblocks/Rat.md) is no longer in your vault.',
		]);
		expect(document.querySelector('.dse-modal')).toBe(modal);
		expect(opened).toEqual([]);
	});
});
