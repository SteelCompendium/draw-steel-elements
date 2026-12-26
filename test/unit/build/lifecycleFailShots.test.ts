import { spawnSync } from 'child_process';
import path from 'path';

// GitHub #324 — visual-harness/lifecycle-fail-shots.mjs: the lifecycle FAIL pictures are taken the moment a check
// fails, before the scenario's cleanup can reach the page. The module is ESM and jest here has no ESM support, so (as
// lifecycleParts.test.ts does) each case runs a module script in a real `node` subprocess and reads one JSON line.
// `setup` gives a gate, a recorder whose n-th picture is the text "png<n>" and resolves only on `release()`, and
// `drive(name)`, a CDP command through the gate that records when it is really sent.

const repoRoot = path.resolve(__dirname, '../../..');
const moduleUrl = path.join(repoRoot, 'visual-harness/lifecycle-fail-shots.mjs');

function run(body: string): unknown {
	const code = `
		import fs from 'fs';
		import os from 'os';
		import path from 'path';
		import * as m from ${JSON.stringify(moduleUrl)};
		const setup = (options = {}) => {
			const gate = m.createCommandGate();
			const log = [];
			const pending = [];
			let n = 0;
			const capture = () => {
				const name = 'png' + ++n;
				log.push('capture ' + name);
				return new Promise((resolve) => pending.push(() => resolve(Buffer.from(name))));
			};
			const rec = m.createFailShots({ capture, gate, ...options });
			const release = async () => { while (pending.length) pending.shift()(); await new Promise((r) => setImmediate(r)); };
			const drive = (name) => gate.pass(() => { log.push('send ' + name); return Promise.resolve(name); });
			const names = async (shots) => Promise.all(shots.map(async (s) => String(await s.png)));
			return { gate, log, rec, release, drive, names, captures: () => n };
		};
		const out = await (async () => { ${body} })();
		console.log(JSON.stringify(out));
	`;
	const r = spawnSync('node', ['--input-type=module', '-e', code], { cwd: repoRoot, encoding: 'utf8' });
	if (r.status !== 0) throw new Error(`node exited ${r.status}: ${r.stderr}`);
	return JSON.parse(r.stdout.trim().split('\n').pop() as string);
}

describe('GitHub #324: the command gate', () => {
	it('sends in the same tick while no check has failed', () => {
		expect(
			run(`const s = setup(); s.log.push('before'); s.drive('a'); s.log.push('after'); return s.log;`),
		).toEqual(['before', 'send a', 'after']);
	});

	it('starts the picture before the failed check returns, and holds later commands until it is done, in order', () => {
		expect(
			run(`
				const s = setup();
				s.rec.failed('boom');
				s.log.push('thrown');
				const a = s.drive('cleanup 1');
				const b = s.drive('cleanup 2');
				s.log.push('waiting');
				await s.release();
				return { log: s.log, results: await Promise.all([a, b]) };
			`),
		).toEqual({ log: ['capture png1', 'thrown', 'waiting', 'send cleanup 1', 'send cleanup 2'], results: ['cleanup 1', 'cleanup 2'] });
	});

	it('lets go when the picture fails or hangs, and picks no picture for it', () => {
		expect(
			run(`
				const out = [];
				for (const capture of [() => Promise.reject(new Error('no')), () => { throw new Error('no'); }, () => new Promise(() => {})]) {
					const gate = m.createCommandGate();
					const rec = m.createFailShots({ capture, gate, timeoutMs: 20 });
					rec.failed('boom');
					const sent = await gate.pass(() => Promise.resolve('sent'));
					out.push([sent, await rec.pick('boom')[0].png]);
				}
				return out;
			`),
		).toEqual([['sent', null], ['sent', null], ['sent', null]]);
	});

	it('holds until the LAST of two pictures is done', () => {
		expect(
			run(`
				const gate = m.createCommandGate();
				const log = [];
				const done = [];
				gate.hold(new Promise((r) => done.push(r)));
				gate.hold(new Promise((r) => done.push(r)));
				const sent = gate.pass(() => { log.push('send'); return Promise.resolve(); });
				const tick = () => new Promise((r) => setImmediate(r));
				done[0](); await tick(); log.push('first done');
				done[1](); await tick(); log.push('second done');
				await sent;
				return log;
			`),
		).toEqual(['first done', 'send', 'second done']);
	});

	it('rejects the waiting commands when the connection goes, without sending them', () => {
		expect(
			run(`
				const s = setup({ timeoutMs: 100 });
				s.rec.failed('boom');
				const a = s.drive('cleanup').then(() => 'sent', (e) => e.message);
				s.gate.abort(new Error('CDP socket closed'));
				const got = await a;
				await s.release();
				return { got, log: s.log };
			`),
		).toEqual({ got: 'CDP socket closed', log: ['capture png1'] });
	});
});

describe('GitHub #324: which pictures are kept and picked', () => {
	it('takes no second picture for a cell error put on the scenario list again, or for the final assertion', () => {
		expect(
			run(`
				const s = setup();
				s.rec.failed('the card shows 5');
				await s.release();
				await s.drive('cleanup');
				const problems = m.createFailList(() => s.rec);
				problems.push('cell A: the card shows 5');
				s.rec.failed('cell A: the card shows 5 -- passed: none');
				return { captures: s.captures(), picked: await s.names(s.rec.pick('cell A: the card shows 5 -- passed: none')), list: [problems.length, Array.isArray(problems), problems.join(), JSON.stringify(problems)] };
			`),
		).toEqual({ captures: 1, picked: ['png1'], list: [1, true, 'cell A: the card shows 5', '["cell A: the card shows 5"]'] });
	});

	it('takes one picture per failing cell, first failure first', () => {
		expect(
			run(`
				const s = setup();
				const problems = m.createFailList(() => s.rec);
				problems.push('cell A: wrong');
				await s.release();
				await s.drive('cell B');
				problems.push('cell B: wrong');
				await s.release();
				return await s.names(s.rec.pick(problems.join(' | ')));
			`),
		).toEqual(['png1', 'png2']);
	});

	it('takes one picture for a list that is one cell, and none anew when its later texts are reported one by one', () => {
		expect(
			run(`
				const s = setup();
				const bad = m.createFailList(() => s.rec, { oneCell: true });
				const failures = m.createFailList(() => s.rec);
				bad.push('no Notice');
				await s.release();
				await s.drive('read the note');
				bad.push('the note was written');
				await s.release();
				await s.drive('cleanup');
				for (const b of bad) failures.push('trial: ' + b);
				return { captures: s.captures(), picked: s.rec.pick(failures.join(' | ')).length };
			`),
		).toEqual({ captures: 1, picked: 1 });
	});

	it('gives the next cell its own picture when it fails with the very same words', () => {
		expect(
			run(`
				const s = setup();
				const problems = m.createFailList(() => s.rec);
				const cell = async (label, fail) => {
					await s.drive(label);
					const bad = m.createFailList(() => s.rec, { oneCell: true });
					fail(bad);
					await s.release();
					problems.push(label + ': ' + bad.join('; '));
				};
				const judged = (bad) => bad.push('Grabbed is left');
				const timedOut = (bad) => { s.rec.failed('no preview card'); bad.push('error: no preview card'); };
				await cell('rv', judged);
				await cell('lp', judged);
				await cell('rv hover', timedOut);
				await cell('lp hover', timedOut);
				s.rec.failed(problems.join(' | '));
				return { captures: s.captures(), picked: await s.names(s.rec.pick(problems.join(' | '))) };
			`),
		).toEqual({ captures: 4, picked: ['png1', 'png2', 'png3', 'png4'] });
	});

	it('writes no second picture for a final assertion that is just the one listed text', () => {
		expect(
			run(`
				const s = setup();
				const fails = m.createFailList(() => s.rec);
				s.rec.failed('phase a: moved');
				await s.release();
				await s.drive('cleanup');
				fails.push('phase a: moved');
				await s.drive('more cleanup');
				s.rec.failed(fails.join(' | '));
				return { captures: s.captures(), picked: await s.names(s.rec.pick(fails.join(' | '))) };
			`),
		).toEqual({ captures: 2, picked: ['png1'] });
	});

	it('takes the picture at the check, before the cleanup, when a later phase fails with the very same words', () => {
		expect(
			run(`
				const s = setup();
				const fails = m.createFailList(() => s.rec);
				for (const phase of ['A', 'B']) {
					await s.drive('open ' + phase);
					s.rec.failed('the tracker is not drawn');
					const cleaned = s.drive('cleanup ' + phase);
					await s.release();
					await cleaned;
					fails.push('the tracker is not drawn');
					await s.release();
				}
				return { log: s.log, picked: await s.names(s.rec.pick(fails.join(' | '))) };
			`),
		).toEqual({
			log: ['send open A', 'capture png1', 'send cleanup A', 'send open B', 'capture png2', 'send cleanup B'],
			picked: ['png1', 'png2'],
		});
	});

	it('writes the real failure, not a swallowed one with the same words, listed or not', () => {
		expect(
			run(`
				const out = [];
				for (const listed of [true, false]) {
					const s = setup();
					const fails = m.createFailList(() => s.rec);
					s.rec.failed('timed out waiting for the form');
					await s.release();
					await s.drive('carry on');
					s.rec.failed('timed out waiting for the form');
					await s.release();
					await s.drive('cleanup');
					if (listed) fails.push('timed out waiting for the form');
					out.push(await s.names(s.rec.pick('timed out waiting for the form')));
				}
				return out;
			`),
		).toEqual([['png2'], ['png2']]);
	});

	it('joins a further failure to the last picture when no command was sent since', () => {
		expect(
			run(`
				const s = setup();
				const problems = m.createFailList(() => s.rec);
				problems.push('first');
				problems.push('second');
				await s.release();
				return { captures: s.captures(), picked: await s.names(s.rec.pick('second')) };
			`),
		).toEqual({ captures: 1, picked: ['png1'] });
	});

	it('does not pick a swallowed failure, and retakes the picture when the same words fail a later check', () => {
		expect(
			run(`
				const s = setup();
				s.rec.failed('timed out waiting for the form');
				await s.release();
				await s.drive('carry on');
				const other = s.rec.pick('TypeError: x is undefined').length;
				s.rec.failed('timed out waiting for the form');
				await s.release();
				return { other, picked: await s.names(s.rec.pick('timed out waiting for the form')) };
			`),
		).toEqual({ other: 0, picked: ['png2'] });
	});

	it('finds a failure text that the final error quotes with JSON.stringify', () => {
		expect(
			run(`const s = setup(); s.rec.failed('got "a"\\nnot "b"'); await s.release(); return s.rec.pick('rec ' + JSON.stringify({ error: 'got "a"\\nnot "b"' })).length;`),
		).toBe(1);
	});

	it('keeps the first pictures: once the store is full, later failures take none', () => {
		expect(
			run(`
				const s = setup({ keep: 2 });
				const got = [];
				for (const text of ['one', 'two', 'three']) {
					got.push(s.rec.failed(text) !== null);
					await s.release();
					await s.drive('on');
				}
				return { got, captures: s.captures(), picked: await s.names(s.rec.pick('one two three')), kept: m.KEEP_SHOTS };
			`),
		).toEqual({ got: [true, true, false], captures: 2, picked: ['png1', 'png2'], kept: 40 });
	});
});

describe('GitHub #324: createFailList (a failure list is the gate: it loses nothing)', () => {
	it('puts every item on the list, with a recorder or without one', () => {
		expect(
			run(`
				const s = setup();
				return [() => s.rec, () => null].map((recorder) => {
					const list = m.createFailList(recorder);
					const length = list.push('a', 'b');
					return [length, [...list]];
				});
			`),
		).toEqual([[2, ['a', 'b']], [2, ['a', 'b']]]);
	});
});

describe('GitHub #324: judgeNow (a trial is judged before it cleans up)', () => {
	it('runs the judging code at once, and holds its throw until the caller has cleaned up', () => {
		expect(
			run(`
				const log = [];
				const trial = (judge) => {
					const rethrow = m.judgeNow(judge, { value: 5 });
					log.push('cleanup');
					rethrow();
				};
				trial((r) => log.push('judged ' + r.value));
				try {
					trial(() => { log.push('judged'); throw new TypeError('no such field'); });
					log.push('no throw');
				} catch (e) {
					log.push(e.name + ' ' + e.message);
				}
				return log;
			`),
		).toEqual(['judged 5', 'cleanup', 'judged', 'cleanup', 'TypeError no such field']);
	});
});

describe('GitHub #324: writeFailShots', () => {
	const write = (pngs: string) =>
		run(`
			const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dse-failshots-test-')), 'shots');
			const shots = ${pngs}.map((v) => ({ png: Promise.resolve(v === null ? null : Buffer.from(v)) }));
			const line = await m.writeFailShots({ id: 'G-X', shots, dir });
			const made = fs.existsSync(dir);
			const files = made ? fs.readdirSync(dir).sort().map((f) => f + '=' + fs.readFileSync(path.join(dir, f), 'utf8')) : [];
			fs.rmSync(path.dirname(dir), { recursive: true, force: true });
			return { line: line.split(dir + '/').join(''), made, files };
		`);

	it('names them <id>-FAIL.png, -FAIL-2.png ..., at most five', () => {
		expect(write(`['a', 'b', 'c', 'd', 'e', 'f']`)).toEqual({
			line: ' [shot G-X-FAIL.png] [shot G-X-FAIL-2.png] [shot G-X-FAIL-3.png] [shot G-X-FAIL-4.png] [shot G-X-FAIL-5.png]',
			made: true,
			files: ['G-X-FAIL-2.png=b', 'G-X-FAIL-3.png=c', 'G-X-FAIL-4.png=d', 'G-X-FAIL-5.png=e', 'G-X-FAIL.png=a'],
		});
	});

	it('does not let a file that cannot be written escape', () => {
		expect(
			run(`
				const base = fs.mkdtempSync(path.join(os.tmpdir(), 'dse-failshots-test-'));
				fs.writeFileSync(path.join(base, 'a-file'), '');
				const shots = [{ png: Promise.resolve(Buffer.from('a')) }];
				const line = await m.writeFailShots({ id: 'G-X', shots, dir: path.join(base, 'a-file', 'shots') });
				fs.rmSync(base, { recursive: true, force: true });
				return line;
			`),
		).toBe(' [no shot of the failing state]');
	});

	it('says so when there is no picture of the failure, and then creates nothing', () => {
		expect(write(`[]`)).toEqual({ line: ' [no shot of the failing state]', made: false, files: [] });
		expect(write(`[null]`)).toEqual({ line: ' [no shot of the failing state]', made: false, files: [] });
		expect(write(`[null, 'b']`)).toEqual({ line: ' [no shot of the first failure] [shot G-X-FAIL-2.png]', made: true, files: ['G-X-FAIL-2.png=b'] });
	});
});
