// #266 - a block that reads today but would not once a `_dse_anchor:` line is added (text, a list, `null`, a flow or
// indented map, a reference) is not pinned: the note is left byte-identical, one Notice, no panel. Through the real
// registry, for both entry points (`sendToSidebar`, and the chrome menu's `requestPinToSidebar`).
import { App, Notice, Plugin, flushAsync } from '../../mocks/obsidian';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { initializeElementFrameworkV2, registerFrameworkElementDefinitions } from 'main';
import { registerDseSidebar, requestPinToSidebar, sendToSidebar, unregisterDseSidebar } from '@/framework/sidebar/registration';
import { DseSidebarView, VIEW_TYPE_DSE_SIDEBAR } from '@/framework/sidebar/DseSidebarView';
import type { DseSidebarServices } from '@/framework/sidebar/DseSidebarView';

const NOTICE =
	'Draw Steel Elements: this block was not sent to the sidebar, and the note was not changed. The sidebar only works with a block written as `key: value` lines that start at the left edge.';

function setup() {
	const app = new App();
	const plugin = new Plugin(app);
	const frameworkV2 = initializeElementFrameworkV2(app as any, plugin as any, DEFAULT_SETTINGS);
	registerFrameworkElementDefinitions(frameworkV2.registry);
	const services = { app, plugin, pipeline: frameworkV2.pipeline, registry: frameworkV2.registry } as unknown as DseSidebarServices;
	registerDseSidebar(plugin as any, services);
	return { app, services };
}

const fence = (alias: string, body: string): string => [`\`\`\`${alias}`, ...(body === '' ? [] : body.split('\n')), '```'].join('\n');
const note = (alias: string, body: string): string => `# N\n\n${fence(alias, body)}\n\ntail`;
const sidebarView = (app: App) => app.workspace.getLeavesOfType(VIEW_TYPE_DSE_SIDEBAR)[0]?.view as unknown as DseSidebarView | undefined;

const ENTRY_POINTS: Array<[string, (services: DseSidebarServices, alias: string, line?: number) => Promise<boolean>]> = [
	['sendToSidebar', (services, alias, line) => sendToSidebar(services, 'Note.md', alias, line)],
	['requestPinToSidebar', (_services, alias, line) => requestPinToSidebar('Note.md', alias, line)],
];

describe.each(ENTRY_POINTS)('#266: %s refuses a block the anchor line would break', (_name, pin) => {
	beforeEach(() => {
		Notice.notices.length = 0;
	});
	afterEach(() => unregisterDseSidebar());

	async function expectRefused(alias: string, content: string, line?: number): Promise<void> {
		const { app, services } = setup();
		app.vault.setFile('Note.md', content);

		await expect(pin(services, alias, line)).resolves.toBe(false);
		await flushAsync();

		expect(app.vault.getContent('Note.md')).toBe(content);
		expect(Notice.notices).toEqual([NOTICE]);
		expect(sidebarView(app)).toBeUndefined();
	}

	test.each([
		['text', 'ds-counter', 'hello'],
		['a number', 'ds-counter', '42'],
		['a list', 'ds-counter', '- a\n- b'],
		['null', 'ds-counter', 'null'],
		['a tilde', 'ds-counter', '~'],
		['a flow map', 'ds-counter', '{current_value: 1}'],
		['an indented map', 'ds-counter', '  current_value: 1\n  max_value: 3'],
		['a map ending in ...', 'ds-counter', 'current_value: 1\n...'],
		['text (montage)', 'ds-montage', 'hello'],
		['a block scalar at the left edge', 'ds-counter', '|\nhello'],
		['an scc reference', 'ds-feature', 'scc.v1:mcdm.heroes.v1/feature.ability.fury.level-1/gouge'],
		['a wikilink reference', 'ds-feature', '[[Goblin]]'],
		['an @path reference', 'ds-feature', '@Ref.md'],
		['an @path reference under collapsed: true', 'ds-feature', 'collapsed: true\n@Ref.md'],
	])('%s (%s)', async (_label, alias, body) => {
		await expectRefused(alias, note(alias, body), 2);
	});

	test('a block inside a callout', async () => {
		await expectRefused('ds-counter', '> [!note] Title\n> ```ds-counter\n> hello\n> ```', 2);
	});

	test('a block in a CRLF note', async () => {
		await expectRefused('ds-counter', note('ds-counter', 'hello').replace(/\n/g, '\r\n'), 2);
	});

	test('the bad block under the cursor, with a good one above: no "multiple blocks" Notice, nothing changed', async () => {
		await expectRefused('ds-counter', `${fence('ds-counter', 'current_value: 1')}\n\n${fence('ds-counter', 'hello')}`, 5);
	});

	test('no cursor, two blocks, the first is bad: only the refusal Notice, no "multiple blocks" one', async () => {
		await expectRefused('ds-counter', `${fence('ds-counter', 'hello')}\n\n${fence('ds-counter', 'current_value: 1')}`);
	});
});

describe('#266: blocks that are still pinned', () => {
	beforeEach(() => {
		Notice.notices.length = 0;
	});
	afterEach(() => unregisterDseSidebar());

	test.each([
		['an empty body', ''],
		['a comment-only body', '# a note to self'],
		['a map', 'current_value: 1\nmax_value: 3'],
		['a map whose last value is a block scalar', 'current_value: 1\nnote: |\n  line one\n  line two'],
		['a body YAML cannot read today (SC-360)', 'current_value: [1'],
	])('%s: stamped and shown, no Notice', async (_label, body) => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', note('ds-counter', body));

		await expect(sendToSidebar(services, 'Note.md', 'ds-counter', 2)).resolves.toBe(true);

		expect(app.vault.getContent('Note.md')).toMatch(/\n_dse_anchor: [a-f0-9]{6}\n```/);
		expect(Notice.notices).toEqual([]);
		expect(sidebarView(app)?.getState().panels).toHaveLength(1);
	});

	test.each([
		['an already anchored block (bound without a write)', 'ds-counter', 'current_value: 1\n_dse_anchor: abc123'],
		['a ds-scc block (never stamped)', 'ds-scc', 'mcdm.heroes.v1/feature.ability.fury.level-1/gouge'],
	])('%s', async (_label, alias, body) => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', note(alias, body));

		await expect(sendToSidebar(services, 'Note.md', alias, 2)).resolves.toBe(true);

		expect(app.vault.getContent('Note.md')).toBe(note(alias, body));
		expect(Notice.notices).toEqual([]);
		expect(sidebarView(app)?.getState().panels).toHaveLength(1);
	});

	test('an unreadable `_dse_anchor` line keeps its own Notice', async () => {
		const { app, services } = setup();
		app.vault.setFile('Note.md', note('ds-counter', 'current_value: 1\n_dse_anchor: abc123 # mine'));

		await expect(sendToSidebar(services, 'Note.md', 'ds-counter', 2)).resolves.toBe(false);

		expect(Notice.notices).toEqual([
			'Draw Steel Elements: this block already has an `_dse_anchor` line the sidebar cannot read, so it was not sent to the sidebar. Put it on one line as `_dse_anchor: value` (no comment or tag), or delete it, then send the block again.',
		]);
	});
});
