// GitHub #340 -- two counters in one embed or hover preview of PART of a note: a save by one must not stop the other from saving.
// When Alpha saves, Obsidian keeps Beta's card (its element, so its host) and only gives it the new part text. SC-607's drawn-from check laid
// the part of NOW over the note as it was at MOUNT, so every line compare failed, every + on Beta was refused and Beta was never redrawn. The
// check must lay the part and card line of the MOUNT over the note of the mount; everything after it (the strict line map to the note now, the
// link line, the uniqueness rule) still decides. Here a "kept" card is one whose section object is given the new part while the host stays.
import { ReadingModeBlockHost } from '../../../src/framework/host/ReadingModeBlockHost';
import { noteHoverLink } from '../../../src/framework/host/hoverLinks';
import { splitLines } from '../../../src/framework/host/lineEnding';
import { droppedWriteMessage, resetDroppedWriteNotices } from '../../../src/framework/host/droppedWriteNotice';
import { App, Notice, Plugin } from '../../mocks/obsidian';

type Sec = { text: string; lineStart: number; lineEnd: number };
type Shape = 'hover' | 'embed';
const CTR = (name: string, n: number): string[] => ['```ds-counter', `name: ${name}`, `current_value: ${n}`, '```'];
const bodyOf = (name: string, n: number, extra: string[] = []): string => [`name: ${name}`, `current_value: ${n}`, ...extra].join('\n');
const settle = () => new Promise((r) => setTimeout(r, 25)); // the card's note read (one cachedRead) is done
const pos = (line: number) => ({ line, col: 0, offset: 0 });
/** What Obsidian's metadata cache holds for `lines`: headings, and `^id` blocks (the id on its own line under the block). */
function cacheOf(lines: string[]) {
	const headings: Array<{ heading: string; level: number; position: unknown }> = [];
	const blocks: Record<string, unknown> = {};
	lines.forEach((l, i) => {
		const h = /^(#{1,6})\s+(.*)$/.exec(l);
		if (h) headings.push({ heading: h[2], level: h[1].length, position: { start: pos(i), end: pos(i) } });
		const id = /^\^(\w+)$/.exec(l);
		if (id) {
			let end = i - 1;
			while (end >= 0 && lines[end] === '') end--;
			let start = end;
			while (start > 0 && lines[start - 1] !== '') start--;
			blocks[id[1]] = { id: id[1], position: { start: pos(start), end: pos(end) } };
		}
	});
	return { headings, blocks };
}

/**
 * The part of `note` the link draws. A heading embed is given the heading and its section; a heading hover the text from one character after the
 * heading line (Obsidian 1.15.1); a `^id` link the block above the marker.
 */
function partOf(note: string, shape: Shape, link: string): string {
	const sub = link.slice(link.indexOf('#') + 1);
	if (sub.startsWith('^')) {
		const lines = splitLines(note);
		const block = cacheOf(lines).blocks[sub.slice(1)] as { position: { start: { line: number }; end: { line: number } } };
		return lines.slice(block.position.start.line, block.position.end.line + 1).join('\n');
	}
	const head = new RegExp(`^## ${sub}(?=\\r?$)`, 'm').exec(note)!;
	const end = head.index + head[0].length;
	const rest = note.slice(end);
	const next = /^## /m.exec(rest);
	const stop = next ? end + next.index : note.length;
	return shape === 'embed' ? note.slice(head.index, stop) : note.slice(end + 1, stop);
}
/** The section Obsidian reports for the card of the `nth` counter called `name`: its own fence, or the whole quote/callout it is in. */
function sectionOf(part: string, name: string, nth: number): Sec {
	const lines = splitLines(part);
	const at = lines.flatMap((l, i) => (l.replace(/^> ?/, '') === `name: ${name}` ? [i] : []));
	const fence = at[Math.min(nth, at.length - 1)] - 1;
	let lineStart = fence;
	let lineEnd = fence;
	if (lines[fence].startsWith('>')) {
		while (lineStart > 0 && lines[lineStart - 1].startsWith('>')) lineStart--;
		while (lines[lineEnd + 1]?.startsWith('>')) lineEnd++;
	} else {
		while (lines[lineEnd + 1] !== undefined && lines[lineEnd + 1] !== '```') lineEnd++;
		lineEnd++;
	}
	return { text: part, lineStart, lineEnd };
}

/** One hover preview or embed of `link`: the element the cards are drawn in. A popover holds `data`, the note Obsidian drew it from. */
function preview(app: App, shape: Shape, link: string, data: string): HTMLElement {
	const outer = document.createElement('div');
	if (shape === 'embed') {
		outer.className = 'internal-embed markdown-embed';
		outer.setAttribute('src', link);
		document.body.appendChild(outer);
		return outer;
	}
	outer.className = 'popover hover-popover';
	const embed = outer.appendChild(document.createElement('div'));
	embed.className = 'markdown-embed';
	const sub = link.slice(link.indexOf('#'));
	if (sub.startsWith('#^')) embed.setAttribute('data-type', 'block');
	else {
		embed.setAttribute('data-type', 'heading');
		embed.appendChild(document.createElement('h2')).setAttribute('data-heading', sub.slice(1));
	}
	document.body.appendChild(outer);
	noteHoverLink(app, { linktext: link, sourcePath: 'Host.md', hoverParent: { hoverPopover: { hoverEl: outer, embed: { data } } as never } });
	return embed;
}

type Card = { host: ReadingModeBlockHost; name: string; nth: number; section: { current: Sec } };

/** A note on disk with its cache, and one preview of `link` in it. `data`: what the popover says it was drawn from, when not the note. */
function setup(lines: string[], shape: Shape, link: string, eol = '\n', data?: string) {
	const app = new App();
	const note = lines.join(eol);
	app.vault.setFile('Note.md', note);
	const text = (): string => app.vault.getContent('Note.md')!;
	jest.spyOn(app.metadataCache, 'getFileCache').mockImplementation(() => cacheOf(splitLines(text())) as never);
	const plugin = new Plugin(app) as never;
	const root = preview(app, shape, link, data ?? note);
	const cards: Card[] = [];
	/** Mount the card of the `nth` counter called `name`, as its value `value` is drawn. */
	const card = async (name: string, value = 1, nth = 0): Promise<Card> => {
		const section = { current: sectionOf(partOf(text(), shape, link), name, nth) };
		const ctx = { docId: 'doc-340', sourcePath: 'Note.md', frontmatter: undefined, addChild: () => {}, getSectionInfo: () => section.current };
		const host = new ReadingModeBlockHost(plugin, root.appendChild(document.createElement('div')), ctx as never, 'ds-counter');
		host.setMountedBody(bodyOf(name, value));
		await settle();
		const c = { host, name, nth, section };
		cards.push(c);
		return c;
	};
	/** Obsidian keeps every card and gives it the new part's text. */
	const keep = (): void => {
		for (const c of cards) c.section.current = sectionOf(partOf(text(), shape, link), c.name, c.nth);
	};
	/** An edit from outside the preview (Sync, another pane), the cards kept. */
	const outside = (next: string): void => {
		app.vault.setFile('Note.md', next);
		keep();
	};
	/** A + on the card: the value it then shows is written. */
	const plus = async (c: Card, value: number, extra: string[] = []): Promise<boolean> => {
		c.host.notePersistIntent();
		await settle();
		const ok = await c.host.replaceSource(bodyOf(c.name, value, extra), { fromView: true });
		keep();
		return ok;
	};
	return { app, text, card, outside, plus };
}

/** `lines` with the counters' values set, in document order. */
const valued = (lines: string[], ...values: number[]): string => {
	let i = 0;
	return lines.join('\n').replace(/current_value: \d+/g, () => `current_value: ${values[i++]}`);
};
const TRACKER = ['# N', '', 'TOP', '', '## Tracker', '', ...CTR('Alpha', 1), '', ...CTR('Beta', 1), '', '## After', '', 'END'];
const q = (l: string) => (l === '' ? '>' : `> ${l}`);
const CALLOUT = ['> [!note] Camp', ...[...CTR('Alpha', 1), '', ...CTR('Beta', 1)].map(q)];

const layouts: Array<[string, string[], string]> = [
	['heading link', TRACKER, 'Note#Tracker'],
	['^id link to a callout holding both', ['# N', '', 'TOP', '', ...CALLOUT, '', '^camp', '', 'END'], 'Note#^camp'],
	['heading link, both in a callout', ['# N', '', 'TOP', '', '## Tracker', '', ...CALLOUT, '', '## After', '', 'END'], 'Note#Tracker'],
];
const matrix: Array<[string, Shape, string[], string]> = [];
for (const shape of ['embed', 'hover'] as Shape[]) for (const [name, lines, link] of layouts) matrix.push([name, shape, lines, link]);

describe('GitHub #340: a sibling\'s save does not stop a kept card from saving', () => {
	const dropped = [droppedWriteMessage('Note')];
	let warn: jest.SpyInstance;
	beforeEach(() => {
		resetDroppedWriteNotices();
		Notice.notices.length = 0;
		warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
	});
	afterEach(() => {
		warn.mockRestore();
		jest.restoreAllMocks();
		document.body.innerHTML = '';
	});

	describe.each(matrix)('%s (%s)', (_name, shape, lines, link) => {
		test('+ on Alpha, then + on Beta twice: all saved', async () => {
			const s = setup(lines, shape, link);
			const alpha = await s.card('Alpha');
			const beta = await s.card('Beta');
			await s.plus(alpha, 2);
			await s.plus(beta, 2);
			await s.plus(beta, 3);

			expect(s.text()).toBe(valued(lines, 2, 3));
			expect(Notice.notices).toEqual([]);
		});

		test('+ on Beta, then + on Alpha twice: all saved', async () => {
			const s = setup(lines, shape, link);
			const alpha = await s.card('Alpha');
			const beta = await s.card('Beta');
			await s.plus(beta, 2);
			await s.plus(alpha, 2);
			await s.plus(alpha, 3);

			expect(s.text()).toBe(valued(lines, 3, 2));
			expect(Notice.notices).toEqual([]);
		});
	});

	describe.each(['embed', 'hover'] as Shape[])('%s of a heading', (shape) => {
		const two = async (lines = TRACKER, eol = '\n') => {
			const s = setup(lines, shape, 'Note#Tracker', eol);
			return { s, alpha: await s.card('Alpha'), beta: await s.card('Beta') };
		};

		test('Beta\'s own write, then Alpha\'s, then Beta again: all saved', async () => {
			const { s, alpha, beta } = await two();
			await s.plus(beta, 2);
			await s.plus(alpha, 2);
			await s.plus(beta, 3);

			expect(s.text()).toBe(valued(TRACKER, 2, 3));
			expect(Notice.notices).toEqual([]);
		});

		test('Alpha\'s save adds a line above Beta: Beta\'s + is saved', async () => {
			const { s, alpha, beta } = await two();
			await s.plus(alpha, 2, ['max_value: 10']);
			await s.plus(beta, 2);

			expect(s.text()).toBe(valued(TRACKER, 2, 2).replace('current_value: 2\n```', 'current_value: 2\nmax_value: 10\n```'));
			expect(Notice.notices).toEqual([]);
		});

		test.each([
			['a sibling counter', (t: string) => t.replace('current_value: 1', 'current_value: 7')],
			['prose added inside the section', (t: string) => t.replace('## Tracker\n\n', '## Tracker\n\nadded prose\n\n')],
		])('%s edited from outside while the card is kept: Beta\'s + is saved', async (_name, edit) => {
			const { s, beta } = await two();
			const edited = edit(s.text());
			s.outside(edited);
			await s.plus(beta, 2);

			expect(s.text()).toBe(edited.replace(/(name: Beta\ncurrent_value: )1/, '$12'));
			expect(Notice.notices).toEqual([]);
		});

		test('Alpha saved by another view between Obsidian\'s read of the preview and the card\'s own note read: Beta\'s + is saved', async () => {
			const s = setup(TRACKER, shape, 'Note#Tracker');
			const saved = valued(TRACKER, 7, 1);
			jest.spyOn(s.app.vault, 'cachedRead').mockImplementationOnce(() => Promise.resolve(saved)); // the card's read is newer than the part it was given
			const beta = await s.card('Beta');
			s.outside(saved);
			await s.plus(beta, 2);

			expect(s.text()).toBe(valued(TRACKER, 7, 2));
			expect(Notice.notices).toEqual([]);
		});

		test('a block edit form on Beta after Alpha\'s save: Save is written', async () => {
			const { s, alpha, beta } = await two();
			await s.plus(alpha, 2);
			const pin = beta.host.pinPosition();
			expect(await beta.host.replaceSource(bodyOf('Beta', 9), { pin: pin!, pinOnly: true })).toBe(true);

			expect(s.text()).toBe(valued(TRACKER, 2, 9));
			expect(Notice.notices).toEqual([]);
		});

		// SAFETY: the preview's Tracker is deleted from outside and the identical section below takes its name. Text identical twice over: nothing
		// may be written into the other section's counter.
		test('Alpha saved, then the section deleted from outside while an identical one takes its name: refused', async () => {
			const section = (name: string, a: number) => [`## ${name}`, '', ...CTR('Alpha', a), '', ...CTR('Beta', 1), ''];
			const drawn = ['# N', '', 'TOP', '', ...section('Tracker', 1), ...section('Other', 2), '## After', '', 'END'];
			const now = ['# N', '', 'TOP', '', ...section('Tracker', 2), '## After', '', 'END'].join('\n');
			const { s, alpha, beta } = await two(drawn);
			await s.plus(alpha, 2);
			s.outside(now);
			await s.plus(beta, 2);

			expect(s.text()).toBe(now);
			expect(Notice.notices).toEqual(dropped);
		});

		test.each([
			['upper', 0],
			['lower', 1],
		])('identical twins beside Alpha, Alpha saved, one twin deleted from outside, + on the %s twin\'s card: refused', async (_name, nth) => {
			const drawn = ['# N', '', 'TOP', '', '## Tracker', '', ...CTR('Alpha', 1), '', ...CTR('Twin', 5), '', ...CTR('Twin', 5), '', '## After', '', 'END'];
			const s = setup(drawn, shape, 'Note#Tracker');
			const alpha = await s.card('Alpha');
			const twin = await s.card('Twin', 5, nth);
			await s.plus(alpha, 2);
			const now = s.text().replace(`${CTR('Twin', 5).join('\n')}\n\n`, '');
			s.outside(now);
			await s.plus(twin, 6);

			expect(s.text()).toBe(now);
			expect(Notice.notices).toEqual(dropped);
		});
	});

	// D3: the part was the whole note when the cards were drawn.
	describe('an embed whose part was the whole note when drawn', () => {
		const WHOLE = ['## Tracker', '', ...CTR('Alpha', 1), '', ...CTR('Beta', 1), ''];
		const two = async () => {
			const s = setup(WHOLE, 'embed', 'Note#Tracker');
			return { s, alpha: await s.card('Alpha'), beta: await s.card('Beta') };
		};

		test('Alpha saved, a section added from outside: Beta\'s + is saved', async () => {
			const { s, alpha, beta } = await two();
			await s.plus(alpha, 2);
			const grown = `${s.text()}\n## Other\n\nadded from outside\n`;
			s.outside(grown);
			await s.plus(beta, 2);

			expect(s.text()).toBe(grown.replace(/(name: Beta\ncurrent_value: )1/, '$12'));
			expect(Notice.notices).toEqual([]);
		});

		test.each([
			['upper', 0],
			['lower', 1],
		])('identical twins beside Alpha, Alpha saved, one twin deleted and a section added above from outside, + on the %s twin\'s card: refused', async (_name, nth) => {
			const s = setup(['## Tracker', '', ...CTR('Alpha', 1), '', ...CTR('Twin', 5), '', ...CTR('Twin', 5), ''], 'embed', 'Note#Tracker');
			const alpha = await s.card('Alpha');
			const twin = await s.card('Twin', 5, nth);
			await s.plus(alpha, 2);
			const now = `## Intro\n\nadded from outside\n\n${s.text().replace(`${CTR('Twin', 5).join('\n')}\n\n`, '')}`;
			s.outside(now);
			await s.plus(twin, 6);

			expect(s.text()).toBe(now);
			expect(Notice.notices).toEqual(dropped);
		});
	});

	// D4: with no section to read at mount there is no mounted part: the part of now is used, as before.
	test('no section when the card is mounted: a + with nothing else changed is still saved', async () => {
		const s = setup(TRACKER, 'embed', 'Note#Tracker');
		const beta = await s.card('Beta');
		const late = beta.section.current;
		beta.section.current = null as never;
		beta.host.setMountedBody(bodyOf('Beta', 1)); // mounted again, unreadable this time
		await settle();
		beta.section.current = late;
		await s.plus(beta, 2);

		expect(s.text()).toBe(valued(TRACKER, 1, 2));
		expect(Notice.notices).toEqual([]);
	});

	test('a hover of a CRLF note: + on Alpha, then + on Beta twice: all saved', async () => {
		const s = setup(TRACKER, 'hover', 'Note#Tracker', '\r\n');
		const alpha = await s.card('Alpha');
		const beta = await s.card('Beta');
		await s.plus(alpha, 2);
		await s.plus(beta, 2);
		await s.plus(beta, 3);

		expect(s.text()).toBe(valued(TRACKER, 2, 3).replace(/\n/g, '\r\n'));
		expect(Notice.notices).toEqual([]);
	});

	// D2: the hover popover was drawn from the note before the two heading names were swapped, the card read it after. The guard that sees this
	// compares the popover's note with the part as MOUNTED; the part of now (after a sibling's save) is not in that note and would skip it.
	test('the popover was drawn from another note than the card read, a sibling then saves: Beta\'s + is refused', async () => {
		const section = (name: string) => [`## ${name}`, '', ...CTR('Alpha', 1), '', ...CTR('Beta', 1), ''];
		const before = ['# N', '', 'TOP', '', ...section('Tracker'), ...section('Other'), 'END'];
		const swapped = ['# N', '', 'TOP', '', ...section('Other'), ...section('Tracker'), 'END'];
		const s = setup(swapped, 'hover', 'Note#Tracker', '\n', before.join('\n'));
		const beta = await s.card('Beta');
		const now = valued(swapped, 1, 1, 2, 1); // Alpha under the link saved by another view
		s.outside(now);
		await s.plus(beta, 2);

		expect(s.text()).toBe(now);
		expect(Notice.notices).toEqual(dropped);
	});
});
