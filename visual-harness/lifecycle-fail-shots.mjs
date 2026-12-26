// visual-harness/lifecycle-fail-shots.mjs — GitHub #324.
//
// The lifecycle FAIL screenshot used to be taken after the scenario had cleaned up, so it showed the note the
// scenario ended on, not the state that failed. Now: the moment a check fails, a picture is taken, and every later
// CDP command of the harness waits for it, so no cleanup reaches the page first. The pictures stay in memory. They
// are written only if the scenario fails, and only those of a check whose text is in the final error: a wait that
// is swallowed on purpose leaves no file.
//
// test/unit/build/lifecycleFailShots.test.ts runs this module in a node subprocess (the jest config has no ESM support).

import fs from 'fs';
import path from 'path';

/** Pictures held in memory per scenario. The FIRST ones win: once full, later failures take no picture. */
export const KEEP_SHOTS = 40;
/** Pictures of failures written per failed scenario: <id>-FAIL.png, <id>-FAIL-2.png ... */
export const WRITE_SHOTS = 5;
export const CAPTURE_TIMEOUT_MS = 5000;

/** The order gate of the CDP commands. Nothing held: `pass` sends at once, in the same tick. */
export function createCommandGate() {
	let holds = 0;
	let queue = [];
	let sent = 0;
	const flush = () => {
		const waiting = queue;
		queue = [];
		for (const w of waiting) w.go();
	};
	return {
		/** Commands sent so far. Unchanged = the harness has not touched the page. */
		get sent() {
			return sent;
		},
		/** `send()` now, or after the last hold has ended, in call order. */
		pass(send) {
			if (!holds) {
				sent++;
				return send();
			}
			return new Promise((resolve, reject) => {
				const go = () => {
					sent++;
					new Promise((r) => r(send())).then(resolve, reject);
				};
				queue.push({ go, reject });
			});
		},
		/** Hold until `until` settles. */
		hold(until) {
			holds++;
			const done = () => {
				if (--holds === 0) flush();
			};
			until.then(done, done);
		},
		/** The connection is gone: every waiting command rejects now. */
		abort(error) {
			const waiting = queue;
			queue = [];
			for (const w of waiting) w.reject(error);
		},
	};
}

/** The final error may quote a failure's text as it is or inside JSON.stringify. */
const quotes = (text, part) => text.includes(part) || text.includes(JSON.stringify(part).slice(1, -1));

/**
 * One scenario's pictures. `capture()` resolves to a PNG (it must not go through the gate). Nothing here throws, and
 * a picture that fails or takes more than `timeoutMs` is null and releases the gate.
 */
export function createFailShots({ capture, gate, keep = KEEP_SHOTS, timeoutMs = CAPTURE_TIMEOUT_MS, log }) {
	const shots = [];

	function take(message) {
		const t0 = Date.now();
		let timer;
		const taken = new Promise((resolve) => resolve(capture())).catch(() => null);
		const late = new Promise((resolve) => {
			timer = setTimeout(resolve, timeoutMs, null);
		});
		const png = Promise.race([taken, late]).then((value) => {
			clearTimeout(timer);
			log?.(`${value ? 'took' : 'failed after'} ${Date.now() - t0} ms: ${message.slice(0, 200)}`);
			return value;
		});
		gate.hold(png);
		return png;
	}

	/** The newest picture this text reports again: it wraps one of the picture's texts, or repeats one a level up. */
	function reportedAgain(text, level) {
		for (let i = shots.length - 1; i >= 0; i--) {
			for (const [said, at] of shots[i].texts) {
				if (!quotes(text, said)) continue;
				// The very same words NOT one level up are a new failure (the next cell): take its picture now, and let pick() choose.
				if (said !== text || level > at) return shots[i];
			}
		}
		return undefined;
	}
	const say = (shot, text, level) => shot.texts.set(text, Math.max(level, shot.texts.get(text) ?? 0));

	return {
		/**
		 * A check failed with this text. `level`: 0 the check itself, 1 the list of one cell, 2 the scenario's list (a
		 * failure is reported again one level up). Returns its picture record, or null when none is kept.
		 */
		failed(message, { level = 0 } = {}) {
			const text = String(message ?? '');
			if (!text) return null;
			let shot = reportedAgain(text, level);
			// No command sent since the last picture: it already shows this failure.
			const last = shots[shots.length - 1];
			if (!shot && last && last.sentAt === gate.sent) shot = last;
			if (!shot) {
				if (shots.length >= keep) return null;
				shot = { texts: new Map(), sentAt: gate.sent, png: take(text) };
				shots.push(shot);
			}
			say(shot, text, level);
			return shot;
		},
		/** One more text of the one-cell failure `shot` already shows. */
		also(shot, message) {
			say(shot, String(message), 1);
		},
		/** The pictures of the failures the final error quotes, first failure first. */
		pick(finalMessage) {
			// A check no list reported, whose words another picture carries too: the final assertion of a one-entry list (the
			// listed one is the failure), or a swallowed check that failed again later (the last one is the failure).
			const only = (s) => (s.texts.size === 1 && [...s.texts.values()][0] === 0 ? [...s.texts.keys()][0] : null);
			const stale = (s, i) => only(s) !== null && shots.some((o, j) => j !== i && (only(o) === null ? o.texts.has(only(s)) : j > i && only(o) === only(s)));
			return shots.filter((s, i) => !stale(s, i) && [...s.texts.keys()].some((x) => quotes(String(finalMessage), x)));
		},
	};
}

/**
 * A list of failures: the scenario fails when it is not empty. Each push takes a picture at once; with `oneCell` the
 * whole list is one failing cell and only its first push does. `recorder()` is the running scenario's createFailShots.
 * A plain array (spread, join, JSON.stringify and Array.isArray work) with its own non-enumerable `push`.
 */
export function createFailList(recorder, { oneCell = false } = {}) {
	const list = [];
	let cell = null;
	Object.defineProperty(list, 'push', {
		value: (...items) => {
			for (const item of items) {
				const r = recorder();
				if (!r) continue;
				if (oneCell && cell) r.also(cell, item);
				else cell = r.failed(item, { level: oneCell ? 1 : 2 });
			}
			return Array.prototype.push.apply(list, items);
		},
	});
	return list;
}

/**
 * A trial's judging code, run while the state it judges is still on the page (before the trial cleans up), so that a
 * failure's picture shows it. The call site passes the code; nothing it checks changes. A throw of it is held back: call
 * the returned function after the cleanup, and it throws there, as the same code did when it ran after the trial.
 */
export function judgeNow(judge, rec) {
	try {
		judge(rec);
		return () => {};
	} catch (e) {
		return () => {
			throw e;
		};
	}
}

/** Writes a failed scenario's pictures (`shots` = `pick(...)`) into `dir`; returns the FAIL line's ` [shot ...]` part. */
export async function writeFailShots({ id, shots, dir }) {
	const written = [];
	let first = false;
	for (let i = 0; i < Math.min(shots.length, WRITE_SHOTS); i++) {
		const png = await shots[i].png;
		if (!png) continue;
		try {
			fs.mkdirSync(dir, { recursive: true });
			const file = path.join(dir, `${id}-FAIL${i ? `-${i + 1}` : ''}.png`);
			fs.writeFileSync(file, png);
			written.push(` [shot ${file}]`);
			if (i === 0) first = true;
		} catch {
			/* best effort: a picture never changes the outcome */
		}
	}
	if (!written.length) return ' [no shot of the failing state]';
	return (first ? '' : ' [no shot of the first failure]') + written.join('');
}
