// GH #110: a compendium link typed inside inline code or a code block is an example, and
// clicking it in the editor only places the cursor, as for any other code; the same link
// outside code still opens its note. Real clicks in a real editor, because what tells code
// from text is Obsidian's own syntax tree (the names of its nodes), which the jest tests can
// only imitate (test/dom/sccLinkCm6.test.ts).
import { browser, expect } from '@wdio/globals';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { openEditor, type EditMode } from '../../driver/authoring';
import { ev, waitFor } from '../../driver/page';

const LINK = '[open](scc.v1:mcdm.heroes.v1/skill.crafting/alchemy)';
const SKILL = 'skill/crafting/alchemy.md';
const NOTE = 'Links/in-code.md';
const TEXT = ['Start', '', `Plain ${LINK} link.`, '', `Inline \`${LINK}\` code.`, '', '```md', LINK, '```', '', '~~~', LINK, '~~~', '', 'Then', '', `    ${LINK}`, '', 'End', ''].join('\n');
const PLUGIN = `app.plugins.plugins['draw-steel-elements']`;

/** Write the skill the links name into the compendium folder, and wait for the plugin's index to hold it. Returns the note's path. */
async function installSkill(): Promise<string> {
	const text = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'test', 'fixtures', 'md-dse', SKILL), 'utf8');
	const full = await ev<string>(`(async () => {
		const full = ${PLUGIN}.settings.compendiumDestinationDirectory + '/${SKILL}';
		let at = '';
		for (const part of full.split('/').slice(0, -1)) { at = at ? at + '/' + part : part; if (!app.vault.getAbstractFileByPath(at)) await app.vault.createFolder(at); }
		await app.vault.create(full, ${JSON.stringify(text)});
		return full;
	})()`);
	await waitFor(`${PLUGIN}.compendiumIndex.query('').length === 1`, 'the compendium index to hold the skill');
	return full;
}

/** A real click in the middle of the n-th link's text ("open"). Returns the offset clicked. */
async function clickLink(n: number, ctrl = false): Promise<number> {
	let offset = -1;
	for (let i = 0; i <= n; i++) offset = TEXT.indexOf(LINK, offset + 1);
	offset += '[op'.length;
	const { x, y } = await ev<{ x: number; y: number }>(`(() => {
		const r = app.workspace.getMostRecentLeaf().view.editor.cm.coordsAtPos(${offset});
		return { x: r.left, y: (r.top + r.bottom) / 2 };
	})()`);
	const modifiers = ctrl ? 2 : 0;
	const base = { x, y, button: 'left', clickCount: 1, modifiers };
	await browser.sendCommandAndGetResult('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, modifiers });
	await browser.sendCommandAndGetResult('Input.dispatchMouseEvent', { type: 'mousePressed', buttons: 1, ...base });
	await browser.sendCommandAndGetResult('Input.dispatchMouseEvent', { type: 'mouseReleased', buttons: 0, ...base });
	return offset;
}

const openNotes = (): Promise<string[]> =>
	ev<string[]>(`(() => { const out = []; app.workspace.iterateRootLeaves((l) => { const f = l.view?.file?.path; if (f) out.push(f); }); return out; })()`);

async function linksInCode(mode: EditMode): Promise<void> {
	const ctrl = mode === 'source'; // Source mode follows a link on Ctrl-click only
	await openEditor(NOTE, TEXT, mode);
	const skill = await installSkill();
	const before = await openNotes();
	for (const n of [1, 2, 3, 4]) { // inline, two kinds of fence, indented
		await ev(`app.workspace.getMostRecentLeaf().view.editor.setCursor({ line: 0, ch: 0 })`); // off the line, so a link there is folded
		const offset = await clickLink(n, ctrl);
		await waitFor(`(() => { const e = app.workspace.getMostRecentLeaf().view.editor; return Math.abs(e.posToOffset(e.getCursor()) - ${offset}) <= 1; })()`, `the cursor to land in the code (link ${n})`);
		await browser.pause(300); // nothing says that a note did NOT open: give a wrong click the time to show
		expect(await openNotes()).toEqual(before);
	}
	await ev(`app.workspace.getMostRecentLeaf().view.editor.setCursor({ line: 0, ch: 0 })`);
	await clickLink(0, ctrl);
	await waitFor(`app.workspace.getActiveFile()?.path === ${JSON.stringify(skill)}`, `the plain link to open ${skill}`);
}

describe('compendium links inside code (GH #110)', () => {
	it('[LINK-K01] Live Preview: a click on a link inside inline code or a code block only places the cursor; a plain link opens its note', async () => {
		await linksInCode('live-preview');
	});

	it('[LINK-K02] Source mode: the same for a Ctrl-click', async () => {
		await linksInCode('source');
	});
});
