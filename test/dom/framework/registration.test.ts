// D8 Task 2 review fix round 1 (finding #3, LOW — contingent on #4) — registration.ts's
// "Send block to sidebar" command: now that anchor.ts's scanner is shared/uniform (finding
// #4), sendToSidebar binds the block AT the cursor rather than always the first occurrence
// of an alias in the note, falling back to the first with a Notice when the cursor's own
// block can't be pinpointed.
import { App, Editor, Notice, Plugin, flushAsync } from '../../mocks/obsidian';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { initializeElementFrameworkV2, registerFrameworkElementDefinitions } from 'main';
import {
	registerDseSidebar,
	requestPinToSidebar,
	sendToSidebar,
	unregisterDseSidebar,
} from '@/framework/sidebar/registration';
import { DseSidebarView, VIEW_TYPE_DSE_SIDEBAR } from '@/framework/sidebar/DseSidebarView';
import type { DseSidebarServices } from '@/framework/sidebar/DseSidebarView';

function twoCounterBlocks(): string {
	return [
		'```ds-counter', // 0
		'current_value: 1', // 1
		'```', // 2
		'', // 3
		'```ds-counter', // 4
		'current_value: 2', // 5
		'```', // 6
	].join('\n');
}

function setup() {
	const app = new App();
	const plugin = new Plugin(app);
	// Same real-ambient-vs-mock cast as dseSidebarView.test.ts.
	const frameworkV2 = initializeElementFrameworkV2(app as any, plugin as any, DEFAULT_SETTINGS);
	registerFrameworkElementDefinitions(frameworkV2.registry);
	const services = {
		app,
		plugin,
		pipeline: frameworkV2.pipeline,
		registry: frameworkV2.registry,
	} as unknown as DseSidebarServices;
	plugin.registerView(VIEW_TYPE_DSE_SIDEBAR, ((leaf: any) => new DseSidebarView(leaf, services)) as any);
	return { app, plugin, services };
}

describe('D8 Task 2 review fix — registration.ts (finding #3)', () => {
	beforeEach(() => {
		Notice.notices.length = 0;
	});

	test('"Send block to sidebar" command gating: enabled with the cursor inside a ds-* fence, disabled outside one', () => {
		const { plugin, services } = setup();
		registerDseSidebar(plugin as any, services);
		const command = plugin.commands.find((c) => c.id === 'send-block-to-sidebar');
		expect(command).toBeDefined();

		const editor = new Editor(twoCounterBlocks());
		const ctx = { file: { path: 'Note.md' } } as any;

		editor.cursor = { line: 1, ch: 0 }; // inside the first block
		expect(command.editorCheckCallback(true, editor, ctx)).toBe(true);

		editor.cursor = { line: 3, ch: 0 }; // the blank line between blocks
		expect(command.editorCheckCallback(true, editor, ctx)).toBe(false);
	});

	test('sendToSidebar binds the occurrence AT the cursor, not always the first, when a note has multiple same-alias blocks', async () => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', twoCounterBlocks());

		await sendToSidebar(services, 'Note.md', 'ds-counter', 5); // cursor inside the SECOND block
		await flushAsync();

		const content = app.vault.getContent('Note.md')!;
		const lines = content.split('\n');
		// The FIRST block must be untouched (no anchor stamped into it)...
		expect(lines.slice(0, 3).join('\n')).toBe('```ds-counter\ncurrent_value: 1\n```');
		// ...and the SECOND block (containing the cursor) got the anchor appended after its
		// body (current_value: 2 at line 5, anchor inserted right after it at line 6).
		expect(lines[5]).toBe('current_value: 2');
		expect(lines[6]).toMatch(/^_dse_anchor: [A-Za-z0-9_-]+$/);
		expect(Notice.notices).toHaveLength(0); // unambiguous — cursor pinpointed it, no Notice needed

		const view = app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0]?.view as unknown as DseSidebarView;
		expect(view).toBeInstanceOf(DseSidebarView);
		expect(view.getState()).toEqual({
			panels: [{ filePath: 'Note.md', alias: 'ds-counter', anchorId: lines[6].replace('_dse_anchor: ', '') }],
		});
	});

	test('sendToSidebar without a usable cursor position falls back to the FIRST block and surfaces a Notice naming it', async () => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', twoCounterBlocks());

		await sendToSidebar(services, 'Note.md', 'ds-counter'); // no cursorLine — ambiguous fallback
		await flushAsync();

		const content = app.vault.getContent('Note.md')!;
		const lines = content.split('\n');
		expect(lines[1]).toMatch(/current_value: 1/);
		expect(lines[2]).toMatch(/^_dse_anchor: [A-Za-z0-9_-]+$/); // the FIRST block got the anchor
		// The whole note shifted down one line from the inserted anchor; the second block
		// (now at lines 5-7) is otherwise untouched.
		expect(lines[6]).toBe('current_value: 2');

		expect(Notice.notices).toHaveLength(1);
		expect(Notice.notices[0]).toContain('ds-counter');
		expect(Notice.notices[0]).toContain('line 1'); // 1-based line of the block that was chosen
	});

	test('sendToSidebar with only ONE block of the alias never fires a Notice, cursor or not', async () => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', '```ds-counter\ncurrent_value: 1\n```');

		await sendToSidebar(services, 'Note.md', 'ds-counter');
		await flushAsync();

		expect(Notice.notices).toHaveLength(0);
	});

	// SC-184 fix round (MEDIUM-2) — sendToSidebar reports whether it actually bound
	// anything, so requestPinToSidebar (the chrome "Pin to sidebar" item's caller) can turn
	// a "found nothing" outcome into a Notice instead of the pre-fix-round silent no-op.
	describe('SC-184 fix round (MEDIUM-2): sendToSidebar return value + requestPinToSidebar audibility', () => {
		afterEach(() => unregisterDseSidebar());

		test('sendToSidebar resolves true when it binds a block, false when the note has no matching fence', async () => {
			const { app, services } = setup();
			app.vault.setFile('Note.md', '```ds-counter\ncurrent_value: 1\n```');
			app.vault.setFile('Empty.md', 'just some prose, no fence at all');

			await expect(sendToSidebar(services, 'Note.md', 'ds-counter')).resolves.toBe(true);
			await expect(sendToSidebar(services, 'Empty.md', 'ds-counter')).resolves.toBe(false);
			await expect(sendToSidebar(services, 'Nonexistent.md', 'ds-counter')).resolves.toBe(false);
		});

		test('requestPinToSidebar posts an audible Notice (and mounts nothing) when the block cannot be found', async () => {
			const { app, plugin, services } = setup();
			registerDseSidebar(plugin as any, services);
			app.vault.setFile('Empty.md', 'just some prose, no fence at all');

			await requestPinToSidebar('Empty.md', 'ds-counter');
			await flushAsync();

			expect(Notice.notices).toHaveLength(1);
			expect(Notice.notices[0]).toContain("couldn't find that block");
			expect(Notice.notices[0]).toContain('Empty.md');
			expect(app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0]?.view).toBeUndefined();
		});

		// SC-360 (r4 re-review LOW-B) - the pin item's own refusal wording: a hand-edited `_dse_anchor` line the
		// sidebar cannot read must NOT be answered with "couldn't find that block" (it exists), and must not
		// write a second key.
		test('requestPinToSidebar says WHY when the block\'s `_dse_anchor` line is unreadable - one Notice, note untouched, nothing mounted', async () => {
			const { app, plugin, services } = setup();
			registerDseSidebar(plugin as any, services);
			const note = '```ds-counter\ncurrent_value: 1\n_dse_anchor: abc123 # mine\n```';
			app.vault.setFile('Note.md', note);

			await requestPinToSidebar('Note.md', 'ds-counter');
			await flushAsync();

			expect(Notice.notices).toHaveLength(1);
			expect(Notice.notices[0]).toContain('_dse_anchor');
			expect(Notice.notices[0]).not.toContain("couldn't find that block");
			expect(app.vault.getContent('Note.md')).toBe(note);
			expect(app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0]?.view).toBeUndefined();
		});

		// The review's exact reproduction (probe B5): the chrome pin item hands
		// requestPinToSidebar the bare LANGUAGE token (`getBlockInfo().language`, first
		// fence-info-string token only — see ReadingModeBlockHost's OPEN_FENCE), but the
		// actual fence in the note carries extra info-string content past it. Before the
		// MEDIUM-2b alias reconciliation, anchor.ts's iterateFences compared against the
		// FULL trimmed rest of the fence-open line ("ds-counter extra"), which the bare
		// "ds-counter" alias could never match — silent no-op, no Notice, no panel.
		test('an info-string fence (```ds-counter extra```) pins correctly — no Notice, one mounted panel', async () => {
			const { app, plugin, services } = setup();
			registerDseSidebar(plugin as any, services);
			app.vault.setFile('Note.md', '```ds-counter extra\ncurrent_value: 5\n```');

			// "ds-counter" — exactly what ReadingModeBlockHost.getBlockInfo().language derives
			// for this fence (first token only), i.e. what pipeline.ts's "pin" item passes.
			await requestPinToSidebar('Note.md', 'ds-counter');
			await flushAsync();

			expect(Notice.notices).toHaveLength(0);
			const view = app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0]?.view as unknown as DseSidebarView;
			expect(view).toBeInstanceOf(DseSidebarView);
			expect(view.getState()).toMatchObject({
				panels: [expect.objectContaining({ filePath: 'Note.md', alias: 'ds-counter' })],
			});
			// The note carries the stamped anchor and is otherwise unmodified — same
			// byte-integrity guarantee every other pin path gets.
			expect(app.vault.getContent('Note.md')).toContain('```ds-counter extra');
		});

		// The two entry points must now agree — see aliasAtLine's own doc (registration.ts)
		// for why it derives its alias the same way (`fenceAlias`) as iterateFences.
		test('the older "Send block to sidebar" command pins the SAME info-string fence, identically', async () => {
			const { app, plugin, services } = setup();
			registerDseSidebar(plugin as any, services);
			app.vault.setFile('Note.md', '```ds-counter extra\ncurrent_value: 5\n```');
			const command = plugin.commands.find((c) => c.id === 'send-block-to-sidebar');
			const editor = new Editor('```ds-counter extra\ncurrent_value: 5\n```');
			const ctx = { file: { path: 'Note.md' } } as any;
			editor.cursor = { line: 1, ch: 0 }; // inside the block

			expect(command.editorCheckCallback(true, editor, ctx)).toBe(true);
			command.editorCheckCallback(false, editor, ctx);
			await flushAsync();

			expect(Notice.notices).toHaveLength(0);
			const view = app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0]?.view as unknown as DseSidebarView;
			expect(view).toBeInstanceOf(DseSidebarView);
			expect(view.getState()).toMatchObject({
				panels: [expect.objectContaining({ filePath: 'Note.md', alias: 'ds-counter' })],
			});
		});
	});

	// SC-453 — stamping a `_dse_anchor` into a CRLF note: the pin used to find NO fence at all
	// (FENCE_LINE never matches `\r`), so nothing bound; once found, the stamped line must carry
	// the note's own ending so the note does not turn mixed-ending on first pin.
	describe('SC-453: sendToSidebar on a CRLF note', () => {
		const crlf = (lines: string[]): string => lines.join('\r\n');

		test('binds the block and stamps the anchor with CRLF: the note stays all-CRLF, content outside the block byte-identical', async () => {
			const { app, services } = setup();
			app.vault.setFile('Note.md', crlf(['# Notes', '', '```ds-counter', 'current_value: 1', '```', '', 'tail']));

			await expect(sendToSidebar(services, 'Note.md', 'ds-counter')).resolves.toBe(true);

			const out = app.vault.getContent('Note.md')!;
			expect(out).toMatch(/^# Notes\r\n\r\n```ds-counter\r\ncurrent_value: 1\r\n_dse_anchor: [A-Za-z0-9_-]+\r\n```\r\n\r\ntail$/);
			expect(out.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
		});

		test('binds the occurrence AT the cursor among two same-kind blocks and leaves the other untouched', async () => {
			const { app, services } = setup();
			const note = crlf(['```ds-counter', 'current_value: 1', '```', '', '```ds-counter', 'current_value: 2', '```']);
			app.vault.setFile('Note.md', note);

			await sendToSidebar(services, 'Note.md', 'ds-counter', 5);

			const out = app.vault.getContent('Note.md')!;
			expect(out.startsWith(crlf(['```ds-counter', 'current_value: 1', '```', '', '```ds-counter', 'current_value: 2', '_dse_anchor: ']))).toBe(true);
			expect(out.match(/_dse_anchor/g)).toHaveLength(1);
			expect(out.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
		});

		test('a block that is already anchored is bound without a write (note byte-identical)', async () => {
			const { app, services } = setup();
			const note = crlf(['```ds-counter', 'current_value: 1', '_dse_anchor: abc123', '```']);
			app.vault.setFile('Note.md', note);

			await expect(sendToSidebar(services, 'Note.md', 'ds-counter')).resolves.toBe(true);

			expect(app.vault.getContent('Note.md')).toBe(note);
		});

		test('a strict-body block (ds-scc) in a CRLF note is bound by its LF body and the note is left byte-identical', async () => {
			const { app, services } = setup();
			const note = crlf(['# Notes', '', '```ds-scc', 'mcdm.heroes.v1/feature.ability.fury.level-1/gouge', '```']);
			app.vault.setFile('Note.md', note);

			await expect(sendToSidebar(services, 'Note.md', 'ds-scc')).resolves.toBe(true);

			expect(app.vault.getContent('Note.md')).toBe(note);
			const view = app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0]?.view as unknown as DseSidebarView;
			expect(view.getState()).toMatchObject({
				panels: [expect.objectContaining({ alias: 'ds-scc', body: 'mcdm.heroes.v1/feature.ability.fury.level-1/gouge' })],
			});
		});

		test('an all-LF note is stamped exactly as before (LF joiner, byte-identical regression guard)', async () => {
			const { app, services } = setup();
			app.vault.setFile('Note.md', ['# Notes', '', '```ds-counter', 'current_value: 1', '```', 'tail'].join('\n'));

			await sendToSidebar(services, 'Note.md', 'ds-counter');

			expect(app.vault.getContent('Note.md')).toMatch(/^# Notes\n\n```ds-counter\ncurrent_value: 1\n_dse_anchor: [A-Za-z0-9_-]+\n```\ntail$/);
		});

		test('a CRLF block with an empty body is stamped with CRLF too', async () => {
			const { app, services } = setup();
			app.vault.setFile('Note.md', crlf(['```ds-counter', '```', 'tail']));

			await sendToSidebar(services, 'Note.md', 'ds-counter');

			expect(app.vault.getContent('Note.md')).toMatch(/^```ds-counter\r\n_dse_anchor: [A-Za-z0-9_-]+\r\n```\r\ntail$/);
		});
	});
});

// SC-455 — pinning a block that sits inside a blockquote / callout: the command sees the fence under
// the cursor, the anchor is stamped INSIDE the quote with the block's own prefix, and nothing else in
// the note moves.
describe('SC-455: sendToSidebar on a block inside a blockquote / callout', () => {
	beforeEach(() => {
		Notice.notices.length = 0;
	});
	const calloutNote = (): string =>
		['# Notes', '', '> [!note] Title', '> text above', '> ```ds-counter', '> current_value: 1', '> ```', '> text below', '', 'tail'].join('\n');

	test('"Send block to sidebar" is enabled with the cursor inside a fence in a callout, disabled on the callout text', () => {
		const { plugin, services } = setup();
		registerDseSidebar(plugin as any, services);
		const command = plugin.commands.find((c) => c.id === 'send-block-to-sidebar');
		const editor = new Editor(calloutNote());
		const ctx = { file: { path: 'Note.md' } } as any;

		editor.cursor = { line: 5, ch: 0 }; // `> current_value: 1`
		expect(command.editorCheckCallback(true, editor, ctx)).toBe(true);
		editor.cursor = { line: 3, ch: 0 }; // `> text above`
		expect(command.editorCheckCallback(true, editor, ctx)).toBe(false);
		editor.cursor = { line: 7, ch: 0 }; // `> text below`, after the quoted fence closed
		expect(command.editorCheckCallback(true, editor, ctx)).toBe(false);
	});

	test('the anchor is stamped inside the callout with the `> ` prefix; everything else is byte-identical', async () => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', calloutNote());

		await expect(sendToSidebar(services, 'Note.md', 'ds-counter', 5)).resolves.toBe(true);

		expect(app.vault.getContent('Note.md')).toMatch(
			/^# Notes\n\n> \[!note\] Title\n> text above\n> ```ds-counter\n> current_value: 1\n> _dse_anchor: [A-Za-z0-9_-]+\n> ```\n> text below\n\ntail$/,
		);
	});

	test('a nested `> > ` block, a `>` with no space and a CRLF callout are stamped with their own prefix and ending', async () => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', ['> [!a]', '> > [!b]', '> > ```ds-counter', '> > current_value: 1', '> > ```'].join('\n'));
		await sendToSidebar(services, 'Note.md', 'ds-counter');
		expect(app.vault.getContent('Note.md')).toMatch(/^> \[!a\]\n> > \[!b\]\n> > ```ds-counter\n> > current_value: 1\n> > _dse_anchor: [A-Za-z0-9_-]+\n> > ```$/);

		app.vault.setFile('Note.md', ['>```ds-counter', '>current_value: 1', '>```'].join('\n'));
		await sendToSidebar(services, 'Note.md', 'ds-counter');
		expect(app.vault.getContent('Note.md')).toMatch(/^>```ds-counter\n>current_value: 1\n>_dse_anchor: [A-Za-z0-9_-]+\n>```$/);

		app.vault.setFile('Note.md', ['> [!a]', '> ```ds-counter', '> current_value: 1', '> ```'].join('\r\n'));
		await sendToSidebar(services, 'Note.md', 'ds-counter');
		const out = app.vault.getContent('Note.md')!;
		expect(out).toMatch(/^> \[!a\]\r\n> ```ds-counter\r\n> current_value: 1\r\n> _dse_anchor: [A-Za-z0-9_-]+\r\n> ```$/);
		expect(out.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
	});

	test('with two blocks in the callout, the cursor picks the right one and the other is untouched', async () => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', ['> [!note]', '> ```ds-counter', '> current_value: 1', '> ```', '> mid', '> ```ds-counter', '> current_value: 2', '> ```'].join('\n'));

		await sendToSidebar(services, 'Note.md', 'ds-counter', 6);

		const out = app.vault.getContent('Note.md')!;
		expect(out.startsWith(['> [!note]', '> ```ds-counter', '> current_value: 1', '> ```', '> mid', '> ```ds-counter', '> current_value: 2', '> _dse_anchor: '].join('\n'))).toBe(true);
		expect(out.match(/_dse_anchor/g)).toHaveLength(1);
	});

	test('a strict-body block (ds-scc) in a callout is bound by its prefix-free body and the note is left byte-identical', async () => {
		const { app, services } = setup();
		const note = ['> [!note]', '> ```ds-scc', '> mcdm.heroes.v1/feature.ability.fury.level-1/gouge', '> ```'].join('\n');
		app.vault.setFile('Note.md', note);

		await expect(sendToSidebar(services, 'Note.md', 'ds-scc')).resolves.toBe(true);

		expect(app.vault.getContent('Note.md')).toBe(note);
		const view = app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0]?.view as unknown as DseSidebarView;
		expect(view.getState()).toMatchObject({
			panels: [expect.objectContaining({ alias: 'ds-scc', body: 'mcdm.heroes.v1/feature.ability.fury.level-1/gouge' })],
		});
	});

	test('a block already anchored inside a callout is bound without a write', async () => {
		const { app, services } = setup();
		const note = ['> [!note]', '> ```ds-counter', '> current_value: 1', '> _dse_anchor: abc123', '> ```'].join('\n');
		app.vault.setFile('Note.md', note);

		await expect(sendToSidebar(services, 'Note.md', 'ds-counter')).resolves.toBe(true);

		expect(app.vault.getContent('Note.md')).toBe(note);
	});
});

// SC-460 — a lone CR above the block. The editor cursor line (CodeMirror) and Obsidian's section line
// numbers both count a lone CR as a break, so the block "at the cursor" must be found in that numbering
// or a pin from the close fence of a block picks the wrong one.
describe('SC-460: sendToSidebar on a note with lone CRs', () => {
	beforeEach(() => {
		Notice.notices.length = 0;
	});
	const twoBlocks = (): string =>
		[
			'# Notes', // 0
			'a\rb', // 1, 2
			'```ds-counter', // 3
			'current_value: 1', // 4
			'```', // 5
			'mid\rdle', // 6, 7
			'```ds-counter', // 8
			'current_value: 2', // 9
			'```', // 10
			'tail', // 11
		].join('\n');

	test('the cursor on the CLOSE fence of the second block pins the second block, with no "multiple blocks" Notice', async () => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', twoBlocks());

		await expect(sendToSidebar(services, 'Note.md', 'ds-counter', 10)).resolves.toBe(true);

		const out = app.vault.getContent('Note.md')!;
		expect(out).toMatch(/^# Notes\na\rb\n```ds-counter\ncurrent_value: 1\n```\nmid\rdle\n```ds-counter\ncurrent_value: 2\n_dse_anchor: [A-Za-z0-9_-]+\n```\ntail$/);
		expect(Notice.notices).toHaveLength(0);
	});

	test('a pin from the chrome menu (the cursor line is the block\'s own Obsidian line) picks the right block', async () => {
		const { app, services, plugin } = setup();
		registerDseSidebar(plugin as any, services);
		app.vault.setFile('Note.md', twoBlocks());

		await requestPinToSidebar('Note.md', 'ds-counter', 8);

		const out = app.vault.getContent('Note.md')!;
		expect(out.match(/_dse_anchor/g)).toHaveLength(1);
		expect(out).toMatch(/current_value: 2\n_dse_anchor: [A-Za-z0-9_-]+\n```\ntail$/);
		expect(Notice.notices).toHaveLength(0);
		unregisterDseSidebar();
	});

	test('a CRLF note with a lone CR above is stamped with CRLF and the lone CR is kept', async () => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', ['# Notes', 'a\rb', '```ds-counter', 'current_value: 1', '```', 'tail'].join('\r\n'));

		await expect(sendToSidebar(services, 'Note.md', 'ds-counter')).resolves.toBe(true);

		expect(app.vault.getContent('Note.md')).toMatch(/^# Notes\r\na\rb\r\n```ds-counter\r\ncurrent_value: 1\r\n_dse_anchor: [A-Za-z0-9_-]+\r\n```\r\ntail$/);
	});

	test('a CR-only note is stamped with CR terminators: the note stays CR-only', async () => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', ['# Notes', '', '```ds-counter', 'current_value: 1', '```', 'tail', ''].join('\r'));

		await expect(sendToSidebar(services, 'Note.md', 'ds-counter')).resolves.toBe(true);

		const out = app.vault.getContent('Note.md')!;
		expect(out).toMatch(/^# Notes\r\r```ds-counter\rcurrent_value: 1\r_dse_anchor: [A-Za-z0-9_-]+\r```\rtail\r$/);
		expect(out).not.toContain('\n');
	});

	test('a note with no lone CR is stamped exactly as before (regression guard)', async () => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', twoBlocks().replace(/\r/g, '\n'));

		await sendToSidebar(services, 'Note.md', 'ds-counter', 10);

		expect(app.vault.getContent('Note.md')).toMatch(/current_value: 2\n_dse_anchor: [A-Za-z0-9_-]+\n```\ntail$/);
	});
});

// SC-471 — the hotkey runs "Send block to sidebar" whatever the palette's gating says, and on the OPENING
// fence line `aliasAtLine` (which scans only the lines above the cursor) found no block: a silent no-op.
// The opening fence line now counts as inside its block; the closing fence line always did.
describe('SC-471: "Send block to sidebar" on a block\'s fence lines', () => {
	beforeEach(() => {
		Notice.notices.length = 0;
	});
	const ctx = { file: { path: 'Note.md' } } as any;
	const commandFor = () => {
		const { app, plugin, services } = setup();
		registerDseSidebar(plugin as any, services);
		return { app, command: plugin.commands.find((c) => c.id === 'send-block-to-sidebar') };
	};
	const enabledAt = (command: any, text: string, line: number): boolean => {
		const editor = new Editor(text);
		editor.cursor = { line, ch: 0 };
		return command.editorCheckCallback(true, editor, ctx);
	};

	test('enabled on the opening fence line, a body line and the closing fence line; disabled on the line after the close', () => {
		const { command } = commandFor();
		expect(enabledAt(command, twoCounterBlocks(), 0)).toBe(true); // ```ds-counter (opening)
		expect(enabledAt(command, twoCounterBlocks(), 1)).toBe(true); // current_value: 1
		expect(enabledAt(command, twoCounterBlocks(), 2)).toBe(true); // ``` (closing — unchanged)
		expect(enabledAt(command, twoCounterBlocks(), 3)).toBe(false); // the blank line after the close
		expect(enabledAt(command, '```\nbody\n```', 0)).toBe(false); // a bare fence names no block
	});

	test('the hotkey on the opening fence line sends THAT block (not a fallback) and shows no Notice', async () => {
		const { app, command } = commandFor();
		app.vault.setFile('Note.md', twoCounterBlocks());
		const editor = new Editor(twoCounterBlocks());
		editor.cursor = { line: 0, ch: 0 };

		expect(command.editorCheckCallback(false, editor, ctx)).toBe(true);
		await flushAsync();

		const lines = app.vault.getContent('Note.md')!.split('\n');
		expect(lines[2]).toMatch(/^_dse_anchor: [A-Za-z0-9_-]+$/); // the first block, anchored
		expect(lines.slice(5, 8).join('\n')).toBe('```ds-counter\ncurrent_value: 2\n```'); // the second, untouched
		expect(Notice.notices).toHaveLength(0);
		const view = app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0]?.view as unknown as DseSidebarView;
		expect(view.getState().panels).toHaveLength(1);
	});

	test('with two same-alias blocks, the hotkey on the SECOND block\'s opening fence line binds the second', async () => {
		const { app, command } = commandFor();
		app.vault.setFile('Note.md', twoCounterBlocks());
		const editor = new Editor(twoCounterBlocks());
		editor.cursor = { line: 4, ch: 0 }; // the second ```ds-counter

		expect(command.editorCheckCallback(false, editor, ctx)).toBe(true);
		await flushAsync();

		const lines = app.vault.getContent('Note.md')!.split('\n');
		expect(lines.slice(0, 3).join('\n')).toBe('```ds-counter\ncurrent_value: 1\n```'); // the first, untouched
		expect(lines[5]).toBe('current_value: 2');
		expect(lines[6]).toMatch(/^_dse_anchor: [A-Za-z0-9_-]+$/);
		expect(Notice.notices).toHaveLength(0);
	});

	test('the closing fence line still sends its own block (second block, cursor on its closing fence)', async () => {
		const { app, command } = commandFor();
		app.vault.setFile('Note.md', twoCounterBlocks());
		const editor = new Editor(twoCounterBlocks());
		editor.cursor = { line: 6, ch: 0 };

		expect(command.editorCheckCallback(false, editor, ctx)).toBe(true);
		await flushAsync();

		const lines = app.vault.getContent('Note.md')!.split('\n');
		expect(lines.slice(0, 3).join('\n')).toBe('```ds-counter\ncurrent_value: 1\n```');
		expect(lines[6]).toMatch(/^_dse_anchor: [A-Za-z0-9_-]+$/);
		expect(Notice.notices).toHaveLength(0);
	});

	test('the opening fence line of a block inside a `> ` callout counts as inside it, and the hotkey sends it', async () => {
		const { app, command } = commandFor();
		const note = ['# Notes', '', '> [!note] Title', '> text above', '> ```ds-counter', '> current_value: 1', '> ```', '> text below'].join('\n');
		expect(enabledAt(command, note, 3)).toBe(false); // `> text above`
		expect(enabledAt(command, note, 4)).toBe(true); // `> ```ds-counter`
		expect(enabledAt(command, note, 7)).toBe(false); // `> text below`

		app.vault.setFile('Note.md', note);
		const editor = new Editor(note);
		editor.cursor = { line: 4, ch: 0 };
		command.editorCheckCallback(false, editor, ctx);
		await flushAsync();
		expect(app.vault.getContent('Note.md')).toMatch(/\n> current_value: 1\n> _dse_anchor: [A-Za-z0-9_-]+\n> ```\n/);
	});

	test('an unclosed block being typed: the command is enabled on its opening fence line, and the hotkey leaves the note alone', async () => {
		const { app, command } = commandFor();
		const note = ['intro', '', '```ds-counter', 'current_value: 1'].join('\n');
		expect(enabledAt(command, note, 1)).toBe(false);
		expect(enabledAt(command, note, 2)).toBe(true); // the opening line of the block being typed
		expect(enabledAt(command, note, 3)).toBe(true);

		app.vault.setFile('Note.md', note);
		const editor = new Editor(note);
		editor.cursor = { line: 2, ch: 0 };
		expect(command.editorCheckCallback(false, editor, ctx)).toBe(true);
		await flushAsync();
		expect(app.vault.getContent('Note.md')).toBe(note); // no closed block to bind yet — as from its body lines
		expect(Notice.notices).toHaveLength(1); // ...but it says so instead of doing nothing
		expect(Notice.notices[0]).toContain('no closing fence');
		expect(app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)).toHaveLength(0);
	});

	test('an unclosed block never sends a DIFFERENT closed block of the same alias: a Notice, from its opening line and its body', async () => {
		const { app, command } = commandFor();
		const note = ['```ds-counter', 'current_value: 1', '```', '', '```ds-counter', 'current_value: 2'].join('\n');
		app.vault.setFile('Note.md', note);
		for (const line of [4, 5]) {
			Notice.notices.length = 0;
			const editor = new Editor(note);
			editor.cursor = { line, ch: 0 };
			expect(command.editorCheckCallback(false, editor, ctx)).toBe(true);
			await flushAsync();
			expect(Notice.notices).toHaveLength(1);
			expect(Notice.notices[0]).toContain('no closing fence');
		}
		expect(app.vault.getContent('Note.md')).toBe(note); // the closed first block was not stamped
		expect(app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)).toHaveLength(0);
	});

	test('a fence the plugin does not handle (```js, an unregistered ds-* alias) never offers the command, on any of its lines', () => {
		const { command } = commandFor();
		for (const lang of ['js', 'ds-not-an-element']) {
			const note = ['```' + lang, 'body', '```', 'after'].join('\n');
			expect([0, 1, 2, 3].map((line) => enabledAt(command, note, line))).toEqual([false, false, false, false]);
		}
		const registered = ['```ds-counter', 'current_value: 1', '```'].join('\n');
		expect(enabledAt(command, registered, 0)).toBe(true); // control: a registered element still does
	});

	test('a quoted fence left unclosed ends where the quote does: the first line outside the quote is not inside the block', () => {
		const { command } = commandFor();
		const note = ['> ```ds-counter', '> current_value: 1', 'plain text after the quote', '', '```ds-counter', 'current_value: 2', '```'].join('\n');
		expect(enabledAt(command, note, 1)).toBe(true); // still in the quote
		expect(enabledAt(command, note, 2)).toBe(false); // the quote ended here
		expect(enabledAt(command, note, 3)).toBe(false);
		expect(enabledAt(command, note, 4)).toBe(true); // a fence opened after the quote is its own block
	});

	test('an unclosed block under a ~~~ or four-backtick fence gets the same Notice, which names no fence character', async () => {
		const { app, command } = commandFor();
		for (const fence of ['~~~', '````']) {
			Notice.notices.length = 0;
			const note = [fence + 'ds-counter', 'current_value: 1'].join('\n');
			app.vault.setFile('Note.md', note);
			const editor = new Editor(note);
			editor.cursor = { line: 0, ch: 0 };
			expect(command.editorCheckCallback(false, editor, ctx)).toBe(true);
			await flushAsync();
			expect(Notice.notices).toHaveLength(1);
			expect(Notice.notices[0]).toContain('no closing fence');
			expect(Notice.notices[0]).not.toMatch(/[`~]/);
		}
	});

	test('a fence whose language is a registered element ID but not one of its ALIASES (```statblock, ```encounter, ```counter) is another plugin\'s block: no command, note untouched', async () => {
		const { app, command } = commandFor();
		for (const lang of ['statblock', 'encounter', 'counter']) {
			const note = ['```' + lang, 'name: Goblin', '```', 'after'].join('\n');
			app.vault.setFile('Note.md', note);
			for (const line of [0, 1, 2, 3]) {
				const editor = new Editor(note);
				editor.cursor = { line, ch: 0 };
				expect(command.editorCheckCallback(true, editor, ctx)).toBe(false);
				expect(command.editorCheckCallback(false, editor, ctx)).toBe(false);
			}
			await flushAsync();
			expect(app.vault.getContent('Note.md')).toBe(note);
		}
		expect(app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)).toHaveLength(0);
	});

	describe('the editor buffer runs ahead of the note on disk (the autosave window)', () => {
		const onDisk = ['```ds-counter', 'current_value: 1', '```', '', '```ds-counter', 'current_value: 2'].join('\n'); // Two not closed yet
		const inEditor = onDisk + '\n```'; // ...the user just typed Two's closing fence

		test('the view is saved first, so the block under the cursor (Two) is the one bound - never the first block', async () => {
			const { app, command } = commandFor();
			app.vault.setFile('Note.md', onDisk);
			const order: string[] = [];
			const save = jest.fn(async () => {
				order.push('save');
				app.vault.setFile('Note.md', inEditor); // what View.save() does: flush the buffer to disk
			});
			const editor = new Editor(inEditor);
			editor.cursor = { line: 4, ch: 0 }; // Two's opening fence

			expect(command.editorCheckCallback(false, editor, { ...ctx, save } as any)).toBe(true);
			await flushAsync();

			expect(save).toHaveBeenCalledTimes(1);
			const lines = app.vault.getContent('Note.md')!.split('\n');
			expect(lines.slice(0, 3).join('\n')).toBe('```ds-counter\ncurrent_value: 1\n```'); // One untouched
			expect(lines[5]).toBe('current_value: 2');
			expect(lines[6]).toMatch(/^_dse_anchor: [A-Za-z0-9_-]+$/); // Two stamped, inside its (now closed) block
			expect(lines[7]).toBe('```');
			expect(Notice.notices).toHaveLength(0);
		});

		test('a note already in sync is not saved (View.save() rewrites the whole file LF-normalised, which would change a CRLF note)', async () => {
			const { app, command } = commandFor();
			app.vault.setFile('Note.md', inEditor);
			const save = jest.fn(async () => undefined);
			const editor = new Editor(inEditor);
			editor.cursor = { line: 4, ch: 0 };

			command.editorCheckCallback(false, editor, { ...ctx, save } as any);
			await flushAsync();

			expect(save).not.toHaveBeenCalled();
			expect(app.vault.getContent('Note.md')!.split('\n')[6]).toMatch(/^_dse_anchor: /); // still bound
		});

		describe('any other way the buffer is ahead of the disk (R2-M1)', () => {
			const twins = ['# Title', '', '```ds-counter', 'current_value: 1', '```', '', '```ds-counter', 'current_value: 2', '```'].join('\n');
			const run = async (disk: string, buffer: string, cursorLine: number, ctxExtra: object) => {
				const { app, command } = commandFor();
				app.vault.setFile('Note.md', disk);
				const save = jest.fn(async () => {
					app.vault.setFile('Note.md', buffer); // View.save(): the buffer goes to disk
				});
				const editor = new Editor(buffer);
				editor.cursor = { line: cursorLine, ch: 0 };
				expect(command.editorCheckCallback(false, editor, { ...ctx, ...ctxExtra, save } as any)).toBe(true);
				await flushAsync();
				return { save, lines: app.vault.getContent('Note.md')!.split(/\r\n|\r|\n/) };
			};

			test('lines inserted above the block: saved once, and the block under the cursor (One) is the one stamped', async () => {
				const buffer = ['x', 'x', 'x', 'x', 'x', 'x', twins].join('\n'); // One's opener is now line 8
				const { save, lines } = await run(twins, buffer, 8, {});
				expect(save).toHaveBeenCalledTimes(1);
				expect(lines.slice(0, 6)).toEqual(['x', 'x', 'x', 'x', 'x', 'x']); // the insertion reached disk
				expect(lines[10]).toMatch(/^_dse_anchor: [A-Za-z0-9_-]+$/); // One's stamp, after its current_value: 1
				expect(lines[9]).toBe('current_value: 1');
				expect(lines.filter((l) => l.startsWith('_dse_anchor'))).toHaveLength(1); // Two is not stamped
			});

			test('an unrelated edit on the title line is saved, not overwritten by the stamp', async () => {
				const buffer = twins.replace('# Title', '# Title EDIT');
				const { save, lines } = await run(twins, buffer, 2, {});
				expect(save).toHaveBeenCalledTimes(1);
				expect(lines[0]).toBe('# Title EDIT');
				expect(lines[4]).toMatch(/^_dse_anchor: /);
			});

			test('an edit inside the very block being sent is saved', async () => {
				const buffer = twins.replace('current_value: 2', 'current_value: 5');
				const { save, lines } = await run(twins, buffer, 6, {});
				expect(save).toHaveBeenCalledTimes(1);
				expect(lines[7]).toBe('current_value: 5');
				expect(lines[8]).toMatch(/^_dse_anchor: /);
			});

			test('a CRLF and a lone-CR note that are in sync are not saved (the save would LF-normalise them)', async () => {
				for (const eol of ['\r\n', '\r']) {
					const { app, command } = commandFor();
					const disk = twins.split('\n').join(eol);
					app.vault.setFile('Note.md', disk);
					const save = jest.fn(async () => undefined);
					const editor = new Editor(twins); // the editor buffer is always LF
					editor.cursor = { line: 6, ch: 0 };
					command.editorCheckCallback(false, editor, { ...ctx, save } as any);
					await flushAsync();
					expect(save).not.toHaveBeenCalled();
					expect(app.vault.getContent('Note.md')!.split(/\r\n|\r|\n/)[8]).toMatch(/^_dse_anchor: /); // still bound
				}
			});
		});

		test('when the disk still has no closed block under the cursor after the save, a Notice - the first block is NOT stamped instead', async () => {
			const { app, command } = commandFor();
			app.vault.setFile('Note.md', onDisk);
			const save = jest.fn(async () => undefined); // the save did not land
			const editor = new Editor(inEditor);
			editor.cursor = { line: 5, ch: 0 }; // inside Two

			expect(command.editorCheckCallback(false, editor, { ...ctx, save } as any)).toBe(true);
			await flushAsync();

			expect(save).toHaveBeenCalledTimes(1);
			expect(app.vault.getContent('Note.md')).toBe(onDisk);
			expect(Notice.notices).toHaveLength(1);
			expect(Notice.notices[0]).toContain('no closing fence');
			expect(app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)).toHaveLength(0);
		});
	});
});
