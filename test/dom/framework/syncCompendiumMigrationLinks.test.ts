// GH #339: the end-of-run Notice and the report note claim "links updated" only when Obsidian's "Automatically update
// internal links" setting was on at the Move click. The REAL plugin: the reading travels window -> main.ts -> execute -> note.
import { Notice } from '../../mocks/obsidian';
import { captureWindows, control, makeSyncHarness, seedLegacyTree, until } from '../../fakes/syncHarness';
import type { SyncHarness } from '../../fakes/syncHarness';

let windows: ReturnType<typeof captureWindows>;
beforeEach(() => {
	Notice.notices.length = 0;
	document.body.innerHTML = '';
	windows = captureWindows();
	jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
	windows.restore();
	jest.restoreAllMocks();
});

const LEAD = 'Draw Steel Elements: 3 compendium file(s) moved to the 7.0.0 layout.';
const notePath = (h: SyncHarness): string | undefined =>
	[...h.vault.files.keys()].find((p) => p.startsWith('Draw Steel Elements migration report '));

/** Three legacy files moved through the real window, then Close. `setting` is what getConfig returns; `undefined`
 *  leaves the vault without getConfig. `arrange` runs before the preview opens. */
async function move(setting: boolean | undefined, arrange: (h: SyncHarness) => void = () => {}) {
	const h = await makeSyncHarness();
	seedLegacyTree(h.vault, 3);
	if (setting !== undefined) (h.vault as unknown as { getConfig: () => boolean }).getConfig = () => setting;
	arrange(h);
	await h.plugin.migrateCompendium();
	control('migration.preview.move').click();
	await until(() => document.querySelector('[data-dse-control="migration.summary.close"]') !== null, 'the summary');
	control('migration.summary.close').click();
	const path = notePath(h);
	const notice = Notice.notices[Notice.notices.length - 1]; // the end-of-run one (the planning Notice came first)
	return { path, note: path === undefined ? '' : h.vault.text(path)!, notice };
}

test('on: the Notice and the note say Obsidian updated the links', async () => {
	const { path, note, notice } = await move(true);
	expect(notice).toBe(`${LEAD} Links in your notes were updated by Obsidian. Full details: "${path}".`);
	expect(note).toContain('Obsidian updated the links in your notes.');
	expect(note).not.toContain('Where each file went');
});

test.each<[string, boolean | undefined, string]>([
	['off', false, '"Automatically update internal links" was off when the move started'],
	['unknown', undefined, 'was on, or if it was off and you told it to'],
])('%s: the Notice and the note claim nothing, and the note has the fix and the list', async (_name, setting, sentence) => {
	const { path, note, notice } = await move(setting);
	expect(notice).toBe(`${LEAD} Some links in your notes may need fixing: see the report note. Full details: "${path}".`);
	expect(note).not.toContain('Obsidian updated the links in your notes');
	expect(note).toContain(sentence);
	expect(note).toContain('## Where each file went — 3');
});

test('off and no report note could be written: the Notice does not point at one', async () => {
	const { path, notice } = await move(false, (h) => {
		jest.spyOn(h.vault, 'create').mockRejectedValue(new Error('EIO note'));
	});
	expect(path).toBeUndefined();
	expect(notice).toBe(`${LEAD} Some links in your notes may need fixing.`);
});

test.each([[true], [false]])('nothing moved (the setting is %p): the Notice and the note say nothing about links', async (setting) => {
	const { path, note, notice } = await move(setting, (h) => {
		h.fileManager.beforeRename = () => { throw new Error('refused'); };
	});
	expect(notice).toBe(`Draw Steel Elements: 0 compendium file(s) moved to the 7.0.0 layout. Full details: "${path}".`);
	expect(note).not.toMatch(/links in your notes|Where each file went/);
});
