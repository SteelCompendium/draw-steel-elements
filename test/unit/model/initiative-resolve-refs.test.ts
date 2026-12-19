// Plan 06 Task 2: initiative resolveRefs — bare-path `statblock` resolution on Framework v2.
//
// resolveInitiativeRefs(model, refs) reproduces the statblock handling Task 1's sync parse
// split off the former async parseEncounterData (deleted in #358), in three load-bearing phases:
//   1. MERGE: resolve each string
//      `statblock` as a bare path (refs.resolveBarePath) and copy name / max_stamina
//      (legacy `+` coercion) / image ONLY-IF-UNSET; the statblock string stays on the model;
//      resolution errors re-throw the legacy "Failed to resolve … multiple instances …" hint.
//   2. VALIDATE ALL entries (ref-bearing or not) with the exact legacy messages —
//      hero name, hero max_stamina, creature name, creature
//      max_stamina; then, for every squad group, the captain checks
//      (validateSquadCaptains, GH #129 / #297).
//   3. Idempotently RE-APPLY the max_stamina-dependent fills parse skipped when max was
//      statblock-sourced: hero current/temp stamina, per-instance current/temp stamina
//      (regular + captain only), squad minion_stamina_pool (= max × amount).
//
// RECORDED RESULTS: the former parseEncounterData ran against the SAME vault notes, and what it produced is in
// test/fixtures/initiative/recorded/ (that function was deleted in #358). GH #129 / #297 shared its captain checks
// (validateSquadCaptains) with the live path, so those are also pinned by literal messages and bindings. Otherwise
// resolveInitiativeRefs(parse(src)) must deep-equal the recorded materialization for ref-bearing input, and error
// messages must byte-equal the recorded ones wherever the old behavior is preserved. (Deep-equality, not
// byte-equality: the merged name/max_stamina/image keys are APPENDED to ref-bearing entries where the former parser
// inserted them before its own materialized keys — a value-neutral, ref-bearing-only key-order divergence; ref-free
// models must remain BYTE-identical, pinned below.)
//
// A DANGLING ref (file or ds-* block absent) throws from resolveBarePath with the legacy
// resolvePath message, which the merge wraps in the "multiple instances" hint — byte-equal
// to the former parser. The ONE non-throwing miss is a ds-* block that parses to null: it
// truth-tested the parsed data and silently skipped the merge, preserved here.
//
// SC-240 (deliberate contract update, BARE-PATH ONLY): the "multiple instances" hint is a
// legacy-filesystem wart — nonsense for an `scc:`/`scc.vN:`-shaped ref, which names no
// vault file at all. Every bare-path assertion above/below stays byte-identical to the
// recorded results, UNCHANGED by this ticket. New assertions below (see the "SC-240" describe
// block) pin that an SCC-shaped ref's failure message drops that hint while keeping the
// "Failed to resolve … at index N (<ref>):" lead-in and the failing provider's own message.
import { parseYaml, App } from '../../mocks/obsidian';
import type { EncounterData } from '@drawSteelAdmonition/EncounterData';
import { recordedResults } from '../../_initiativeRecorded';
import recordedFile from '../../fixtures/initiative/recorded/resolve-refs.json';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { createReferenceService } from '../../../src/framework/seams/refs';
import type { ReferenceService } from '../../../src/framework/seams/refs';
import { parse, serialize, minionPoolOf, captainOfSquad, minionPoolMaxOf, resetEncounter } from '../../../src/elements/initiative/model';
import { resolveInitiativeRefs } from '../../../src/elements/initiative/resolveRefs';
import { SccResolver } from '../../../src/refs/SccResolver';
import { SccRefProvider } from '../../../src/refs/SccRefProvider';
import quickStart from '../../fixtures/initiative/quick-start.yaml';
import squad from '../../fixtures/initiative/squad.yaml';
import statblockRefs from '../../fixtures/initiative/statblock-refs.yaml';

function makeEnv(): { app: App; refs: ReferenceService } {
	const app = new App();
	const refs = createReferenceService(app as any, DEFAULT_SETTINGS);
	return { app, refs };
}

/** SC-240: same as makeEnv, but with a REAL SccRefProvider registered (matching
 *  production wiring — see test/dom/elements/_refHarness.ts's makeCompendiumDeps),
 *  so an scc:/scc.vN: ref for an unsynced code fails with SccRefProvider's own
 *  message rather than the generic reserved-provider "Unresolvable reference" text. */
function makeSccEnv(): { app: App; refs: ReferenceService } {
	const app = new App();
	const refs = createReferenceService(app as any, DEFAULT_SETTINGS);
	const resolver = new SccResolver(app as any, DEFAULT_SETTINGS);
	refs.register(new SccRefProvider(app as any, resolver));
	return { app, refs };
}

/** Runs the model exactly the way the pipeline will: parse, then the reference stage. */
const parseLikePipeline = (source: string): EncounterData => parse(parseYaml(source), source);
const resolveLikePipeline = (source: string, refs: ReferenceService): Promise<EncounterData> =>
	resolveInitiativeRefs(parseLikePipeline(source), refs);

const recorded = recordedResults(recordedFile);

/** What the former async parser produced for this source on the same vault notes, as recorded; rejects with its
 *  message. (GH #129 / #297 shares validateSquadCaptains with the live path, so for the captain checks the explicit
 *  messages and bindings asserted below are what pin the behaviour.) */
const recordedMaterialize = recorded.materialize;

const errorMessageOf = async (p: Promise<unknown>): Promise<string> => {
	try {
		await p;
	} catch (e) {
		return (e as Error).message;
	}
	throw new Error('expected the promise to reject');
};

const dsNote = (lines: string[]): string => ['```ds-statblock', ...lines, '```'].join('\n');

/** Target notes for statblock-refs.yaml, spread across all findFile steps. */
function seedStatblockNotes(app: App): void {
	// steps 1-2: root
	app.vault.setFile(
		'Frodo Baggins.md',
		dsNote(['name: Frodo Baggins', 'stamina: "80"', 'image: images/frodo.png']),
	);
	// steps 3-4: compendium dir
	app.vault.setFile(
		'DS Compendium/Samwise Gamgee.md',
		dsNote(['name: Samwise Gamgee', 'stamina: 90', 'image: images/sam.png']),
	);
	// step 5: metadata-cache bare-name lookup — no image on purpose (stays unset)
	app.vault.setFile('Bestiary/Orc Warrior.md', dsNote(['name: Orc Warrior', 'stamina: "40"']));
	app.vault.setFile('Goblin.md', dsNote(['name: Goblin', 'stamina: "4"']));
	app.vault.setFile(
		'Goblin Captain.md',
		dsNote(['name: Goblin Captain', 'stamina: "40"', 'image: images/captain.png']),
	);
}

describe('T-2: statblock merge (only-if-unset, + coercion, statblock preserved)', () => {
	test('ref fixture deep-equals the recorded materialization on the same vault', async () => {
		const { app, refs } = makeEnv();
		seedStatblockNotes(app);
		const model = await resolveLikePipeline(statblockRefs, refs);
		expect(model).toEqual(await recordedMaterialize(statblockRefs));
	});

	test('merge pins: ref-sourced fields fill only-if-unset; explicit local values win', async () => {
		const { app, refs } = makeEnv();
		seedStatblockNotes(app);
		const model = await resolveLikePipeline(statblockRefs, refs);

		const [frodo, sam] = model.heroes;
		// Everything from the ref, with legacy's `+resolved.stamina` string coercion.
		expect(frodo.name).toBe('Frodo Baggins');
		expect(frodo.max_stamina).toBe(80);
		expect(typeof frodo.max_stamina).toBe('number');
		expect(frodo.image).toBe('images/frodo.png');
		// Explicit local name wins; max/image still merged from the ref.
		expect(sam.name).toBe('Sam');
		expect(sam.max_stamina).toBe(90);
		expect(sam.image).toBe('images/sam.png');

		const orc = model.enemy_groups[0].creatures[0];
		expect(orc.name).toBe('Orc Warrior');
		expect(orc.max_stamina).toBe(40);
		expect(orc.image).toBeUndefined(); // ref supplied no image

		const captain = model.enemy_groups[1].creatures[1];
		expect(captain.name).toBe('Goblin Captain');
		expect(captain.max_stamina).toBe(44); // explicit local max wins over ref stamina "40"
		expect(captain.image).toBe('images/captain.png');
	});

	test("a creature's own name and image win over the statblock's", async () => {
		const { app, refs } = makeEnv();
		seedStatblockNotes(app); // Goblin Captain's note carries a name, a Stamina and an image
		const src = [
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    creatures:',
			'      - statblock: "Goblin Captain"',
			'        name: Boss',
			'        image: images/boss.png',
			'        amount: 1',
		].join('\n');
		const creature = (await resolveLikePipeline(src, refs)).enemy_groups[0].creatures[0];
		expect(creature.name).toBe('Boss');
		expect(creature.image).toBe('images/boss.png');
		expect(creature.max_stamina).toBe(40); // the merge did run
	});

	test('statblock strings are preserved on the model (they serialize back into the block)', async () => {
		const { app, refs } = makeEnv();
		seedStatblockNotes(app);
		const model = await resolveLikePipeline(statblockRefs, refs);
		expect(model.heroes.map((h) => h.statblock)).toEqual(['Frodo Baggins', 'Samwise Gamgee']);
		expect(model.enemy_groups[1].creatures.map((c) => c.statblock)).toEqual(['Goblin', 'Goblin Captain']);
		expect(serialize(model)).toContain('statblock: Frodo Baggins');
	});

	test('@ and [[ ]] statblock spellings still resolve (the former dispatch); recorded-equal', async () => {
		const { app, refs } = makeEnv();
		seedStatblockNotes(app);
		const src = [
			'heroes:',
			'  - statblock: "@Frodo Baggins"',
			'  - statblock: "[[Goblin Captain]]"',
			'enemy_groups: []',
		].join('\n');
		const model = await resolveLikePipeline(src, refs);
		expect(model).toEqual(await recordedMaterialize(src));
		expect(model.heroes[0].name).toBe('Frodo Baggins');
		expect(model.heroes[1].max_stamina).toBe(40);
	});
});

describe('T-2: post-merge materialization (the fills parse deferred)', () => {
	test('hero + instance stamina and the minion pool materialize from the MERGED max', async () => {
		const { app, refs } = makeEnv();
		seedStatblockNotes(app);
		const model = await resolveLikePipeline(statblockRefs, refs);

		// Heroes: current ?? max, temp ?? 0 — from the ref-sourced max.
		expect(model.heroes[0]).toMatchObject({ current_stamina: 80, temp_stamina: 0 });
		expect(model.heroes[1]).toMatchObject({ current_stamina: 90, temp_stamina: 0 });

		// Regular creature instances: ids from parse, stamina filled post-merge.
		const orc = model.enemy_groups[0].creatures[0];
		expect(orc.instances!.map((i) => i.id)).toEqual([1, 2, 3, 4]);
		for (const instance of orc.instances!) {
			expect(instance.current_stamina).toBe(40);
			expect(instance.temp_stamina).toBe(0);
		}

		// Squad: pool = merged max × amount (parse's NaN-guard left it unset); minion
		// instances still carry NO per-instance stamina; captain instance uses its
		// explicit max.
		const squadGroup = model.enemy_groups[1];
		expect(squadGroup.minion_stamina_pool).toBe(4 * 5);
		const minion = squadGroup.creatures[0];
		expect(minion.instances).toHaveLength(5);
		expect(minion.instances![0].current_stamina).toBeUndefined();
		expect(minion.instances![0].temp_stamina).toBeUndefined();
		const captain = squadGroup.creatures[1];
		expect(captain.instances![0]).toMatchObject({ id: 1, current_stamina: 44, temp_stamina: 0 });
	});

	test('pre-existing instances of a ref creature: explicit stamina kept, unset filled from merged max (recorded-equal)', async () => {
		const { app, refs } = makeEnv();
		seedStatblockNotes(app);
		const src = [
			'heroes: []',
			'enemy_groups:',
			'  - name: Pack',
			'    creatures:',
			'      - statblock: "Orc Warrior"',
			'        amount: 2',
			'        instances:',
			'          - id: 1',
			'            current_stamina: 7',
			'          - id: 2',
			'malice:',
			'  value: 1',
		].join('\n');
		const model = await resolveLikePipeline(src, refs);
		expect(model).toEqual(await recordedMaterialize(src));
		const orc = model.enemy_groups[0].creatures[0];
		expect(orc.instances![0]).toMatchObject({ id: 1, current_stamina: 7, temp_stamina: 0 });
		expect(orc.instances![1]).toMatchObject({ id: 2, current_stamina: 40, temp_stamina: 0 });
	});

	test('ref model round-trips stably: serialize -> parse -> resolve -> serialize is byte-identical', async () => {
		const { app, refs } = makeEnv();
		seedStatblockNotes(app);
		const model = await resolveLikePipeline(statblockRefs, refs);
		const s1 = serialize(model);
		const m2 = await resolveLikePipeline(s1, refs);
		expect(m2).toEqual(model);
		expect(serialize(m2)).toBe(s1);
	});
});

describe('T-2: deferred validations fire with the EXACT legacy messages (ALL entries)', () => {
	test("hero name/max still unset after a merge that couldn't supply them (byte-equal to legacy)", async () => {
		const { app, refs } = makeEnv();
		// Block resolves but supplies no name -> the missing-name message, byte-equal to legacy's.
		app.vault.setFile('Nameless.md', dsNote(['stamina: "10"']));
		const noName = 'heroes:\n  - statblock: "Nameless"\nenemy_groups: []';
		expect(await errorMessageOf(resolveLikePipeline(noName, refs))).toBe(
			await errorMessageOf(recordedMaterialize(noName)),
		);
		await expect(resolveLikePipeline(noName, refs)).rejects.toThrow(
			"Hero at index 0 is missing the 'name' field.",
		);

		// Block resolves but supplies no stamina -> the max_stamina message.
		app.vault.setFile('Stub Hero.md', dsNote(['name: Stub Hero']));
		const noMax = 'heroes:\n  - statblock: "Stub Hero"\nenemy_groups: []';
		expect(await errorMessageOf(resolveLikePipeline(noMax, refs))).toBe(
			await errorMessageOf(recordedMaterialize(noMax)),
		);
		await expect(resolveLikePipeline(noMax, refs)).rejects.toThrow(
			"Hero 'Stub Hero' is missing or has an invalid 'max_stamina' field.",
		);
	});

	test('creature name/max still unset after the merge (byte-equal to legacy)', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('Nameless.md', dsNote(['stamina: "10"']));
		app.vault.setFile('Stub Orc.md', dsNote(['name: Stub Orc']));
		const creatureSrc = (statblock: string) =>
			['heroes: []', 'enemy_groups:', '  - name: G', '    creatures:', `      - statblock: "${statblock}"`, '        amount: 1'].join('\n');

		const noName = creatureSrc('Nameless');
		expect(await errorMessageOf(resolveLikePipeline(noName, refs))).toBe(
			await errorMessageOf(recordedMaterialize(noName)),
		);
		await expect(resolveLikePipeline(noName, refs)).rejects.toThrow(
			"Creature at index 0 in group 'G' is missing the 'name' field.",
		);

		const noMax = creatureSrc('Stub Orc');
		expect(await errorMessageOf(resolveLikePipeline(noMax, refs))).toBe(
			await errorMessageOf(recordedMaterialize(noMax)),
		);
		await expect(resolveLikePipeline(noMax, refs)).rejects.toThrow(
			"Creature 'Stub Orc' in group 'G' is missing or has an invalid 'max_stamina' field.",
		);
	});

	test('ref-FREE entries are validated too (the deferred checks moved here, byte-equal to legacy)', async () => {
		const { app, refs } = makeEnv();
		const cases = [
			'heroes:\n  - max_stamina: 10\nenemy_groups: []',
			'heroes:\n  - name: Frodo\nenemy_groups: []',
			'heroes: []\nenemy_groups:\n  - name: G\n    creatures:\n      - {max_stamina: 10, amount: 1}',
			'heroes: []\nenemy_groups:\n  - name: G\n    creatures:\n      - {name: Orc, amount: 1}',
		];
		for (const src of cases) {
			expect(await errorMessageOf(resolveLikePipeline(src, refs))).toBe(
				await errorMessageOf(recordedMaterialize(src)),
			);
		}
	});

	test('per-entry order matches legacy: name is reported before max_stamina', async () => {
		const { refs } = makeEnv();
		await expect(resolveLikePipeline('heroes:\n  - image: x.png\nenemy_groups: []', refs)).rejects.toThrow(
			"Hero at index 0 is missing the 'name' field.",
		);
	});
});

describe('T-2: resolution errors re-throw the legacy multi-line hint', () => {
	test('hero: malformed block YAML -> wrapped hint byte-equal to legacy', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('Bad Note.md', dsNote(['foo: [1,']));
		const src = 'heroes:\n  - statblock: "Bad Note"\nenemy_groups: []';
		const message = await errorMessageOf(resolveLikePipeline(src, refs));
		expect(message).toBe(await errorMessageOf(recordedMaterialize(src)));
		expect(message).toContain('Failed to resolve hero statblock reference at index 0 (Bad Note):');
		expect(message).toContain('Failed to parse YAML in Bad Note.md:');
		expect(message).toContain(
			"Are there multiple instances of the 'Bad Note' file in your vault? If so, please specify the full path.",
		);
	});

	test('creature: malformed block YAML -> wrapped hint byte-equal to legacy', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('Bad Note.md', dsNote(['foo: [1,']));
		const src = [
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    creatures:',
			'      - statblock: "Bad Note"',
			'        amount: 1',
		].join('\n');
		const message = await errorMessageOf(resolveLikePipeline(src, refs));
		expect(message).toBe(await errorMessageOf(recordedMaterialize(src)));
		expect(message).toContain('Failed to resolve creature statblock reference at index 0 (Bad Note):');
	});

	test('DANGLING ref (file not found) -> not-found error wrapped in the hint, byte-equal to legacy', async () => {
		const { app, refs } = makeEnv();
		const src = 'heroes:\n  - statblock: "Nope"\nenemy_groups: []';
		const message = await errorMessageOf(resolveLikePipeline(src, refs));
		expect(message).toBe(await errorMessageOf(recordedMaterialize(src)));
		expect(message).toContain('Failed to resolve hero statblock reference at index 0 (Nope):');
		expect(message).toContain('Reference file (Nope) not found in root, DS Compendium, or when searching the cache');
		expect(message).toContain(
			"Are there multiple instances of the 'Nope' file in your vault? If so, please specify the full path.",
		);
	});

	test('DANGLING ref (file exists, no ds-* block) -> no-block error wrapped in the hint, byte-equal to legacy', async () => {
		// Byte-equal as of Task 7 (F2 §4.4): refs.ts's resolveBarePath shares
		// extractFirstDsBlock (via resolveByPath) instead of carrying its own inlined
		// ds-block error, so it gives the frontmatter-type-aware re-sync hint.
		const { app, refs } = makeEnv();
		app.vault.setFile('Plain Note.md', '# no ds block here');
		const src = 'heroes:\n  - statblock: "Plain Note"\nenemy_groups: []';
		const message = await errorMessageOf(resolveLikePipeline(src, refs));
		expect(message).toBe(await errorMessageOf(recordedMaterialize(src)));
		expect(message).toContain('Failed to resolve hero statblock reference at index 0 (Plain Note):');
		expect(message).toContain(
			'No Draw Steel Elements code block (ds-*) found in Plain Note.md. If this is a compendium file, re-sync the compendium to get the latest format.',
		);
	});

	test('block that parses to NULL: merge skipped WITHOUT the hint; validation reports the field (byte-equal to legacy)', async () => {
		const { app, refs } = makeEnv();
		// The former parser truth-tested the parsed data (`if (resolved)`): a
		// null-parsing block skips the merge silently, then the normal name validation fires.
		app.vault.setFile('Hollow.md', dsNote(['# comments only, parses to null']));
		const src = 'heroes:\n  - statblock: "Hollow"\nenemy_groups: []';
		const message = await errorMessageOf(resolveLikePipeline(src, refs));
		expect(message).toBe(await errorMessageOf(recordedMaterialize(src)));
		expect(message).toBe("Hero at index 0 is missing the 'name' field.");
		expect(message).not.toContain('Failed to resolve');
	});
});

// SC-240: an scc:/scc.vN:-shaped ref that fails to resolve must NOT carry the legacy
// "multiple instances … full path" hint — nonsense for an SCC code, there is no "file"
// to have duplicates of. The lead-in and the failing provider's own message are kept.
// Uses makeSccEnv (a REAL SccRefProvider registered, matching production wiring) so the
// message is SccRefProvider's own "…is not available in this vault. Sync the
// compendium…" text, not the generic reserved-provider fallback. The end-to-end proof
// (builder -> tracker round trip) lives in test/dom/elements/encounter.test.ts's SC-134
// negative-control test, extended by this same ticket to assert the hint is gone.
describe('T-2 / SC-240: SCC-shaped ref failures drop the "multiple instances" hint', () => {
	test('hero: unsynced scc.v1: code -> SccRefProvider message, lead-in kept, hint dropped', async () => {
		const { refs } = makeSccEnv(); // code deliberately not synced into the vault
		const src = [
			'heroes:',
			'  - statblock: "scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker"',
			'enemy_groups: []',
		].join('\n');
		const message = await errorMessageOf(resolveLikePipeline(src, refs));
		expect(message).toContain(
			'Failed to resolve hero statblock reference at index 0 (scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker):',
		);
		expect(message).toContain('is not available in this vault. Sync the compendium');
		expect(message).not.toContain('multiple instances');
		expect(message).not.toContain('full path');
	});

	test('creature: unsynced scc: code -> SccRefProvider message, lead-in kept, hint dropped', async () => {
		const { refs } = makeSccEnv();
		const src = [
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    creatures:',
			'      - statblock: "scc:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker"',
			'        amount: 1',
		].join('\n');
		const message = await errorMessageOf(resolveLikePipeline(src, refs));
		expect(message).toContain(
			'Failed to resolve creature statblock reference at index 0 (scc:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker):',
		);
		expect(message).toContain('is not available in this vault. Sync the compendium');
		expect(message).not.toContain('multiple instances');
		expect(message).not.toContain('full path');
	});

	test('bare-path failures are UNCHANGED: the hint is still present (contract boundary check)', async () => {
		const { refs } = makeSccEnv();
		const src = 'heroes:\n  - statblock: "Nope"\nenemy_groups: []';
		const message = await errorMessageOf(resolveLikePipeline(src, refs));
		expect(message).toContain(
			"Are there multiple instances of the 'Nope' file in your vault? If so, please specify the full path.",
		);
	});

	// Review round 1, LOW-2: isSccShapedRef's `.trim()` is now shared by BOTH the routing
	// dispatch (resolveStatblockRef) and this hint-suppression decision, but nothing
	// pinned the trim itself — a padded ref is exactly the case SC-134 M1 already had to
	// handle for routing (see resolveStatblockRef's own doc comment), and it must land
	// here too: a leading/trailing-whitespace scc.v1: ref still reaches SccRefProvider
	// (not resolveBarePath) and still drops the hint.
	test('hero: PADDED unsynced scc.v1: code still routes through SccRefProvider and drops the hint', async () => {
		const { refs } = makeSccEnv();
		const src = [
			'heroes:',
			'  - statblock: "  scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker  "',
			'enemy_groups: []',
		].join('\n');
		const message = await errorMessageOf(resolveLikePipeline(src, refs));
		expect(message).toContain('is not available in this vault. Sync the compendium');
		expect(message).not.toContain('multiple instances');
		expect(message).not.toContain('full path');
		// Not the bare-path "Reference file (...) not found" message a `.trim()` regression
		// would fall back to.
		expect(message).not.toContain('not found in root, DS Compendium');
	});
});

describe('T-2: idempotency — ref-free models are BYTE-unchanged', () => {
	const midEncounter = [
		'heroes:',
		'  - name: Frodo',
		'    max_stamina: 80',
		'    current_stamina: 33',
		'    temp_stamina: 2',
		'    has_taken_turn: true',
		'    conditions:',
		'      - dazed',
		'enemy_groups:',
		'  - name: Pack',
		'    has_taken_turn: true',
		'    creatures:',
		'      - name: Wolf',
		'        max_stamina: 20',
		'        amount: 2',
		'        instances:',
		'          - id: 1',
		'            current_stamina: 7',
		'            conditions:',
		'              - bleeding',
		'          - id: 2',
		'malice:',
		'  value: 3',
	].join('\n');

	test.each([
		['quick-start', quickStart],
		['squad', squad],
		['mid-encounter', midEncounter],
	])('%s: resolveInitiativeRefs returns the same model, serialize-identical', async (_name, source) => {
		const { refs } = makeEnv(); // empty vault — nothing to resolve
		const model = parseLikePipeline(source);
		const before = serialize(model);
		const returned = await resolveInitiativeRefs(model, refs);
		expect(returned).toBe(model); // mutate-in-place contract, same reference back
		expect(serialize(returned)).toBe(before); // every re-applied fill was a no-op
		expect(returned).toEqual(parseLikePipeline(source)); // and deep-unchanged
	});

	test('explicit squad pool and stamina values survive untouched (guards are ??/== null)', async () => {
		const { refs } = makeEnv();
		const model = parseLikePipeline(squad);
		expect(model.enemy_groups[0].minion_stamina_pool).toBe(20);
		await resolveInitiativeRefs(model, refs);
		expect(model.enemy_groups[0].minion_stamina_pool).toBe(20); // NOT re-multiplied
		expect(model.heroes[0].current_stamina).toBe(120);
	});
});

// SC-134 review round 1, M5: pin resolveStatblockRef's routing PREDICATE directly (not
// just its end-to-end behavior), so a future widening of the SCC shape test (e.g. to the
// looser `/^scc/`, dropping the colon requirement) fails loudly here instead of silently
// misrouting a bare filename that happens to start with "scc". Spies on the REAL
// ReferenceService's resolve()/resolveBarePath() (stubbed to a no-op success so nothing
// throws) and asserts which one a given `statblock` string reaches — the dispatch itself,
// not the resolution outcome (that's covered elsewhere: the DOM round-trip tests in
// test/dom/elements/encounter.test.ts, and this file's bare-path/recorded-result tests above).
describe('T-2 / SC-134 M5: resolveStatblockRef routing predicate — scc:/scc.vN: only', () => {
	function spyRefs(): { refs: ReferenceService; resolveSpy: jest.SpyInstance; bareSpy: jest.SpyInstance } {
		const { refs } = makeEnv();
		const resolveSpy = jest.spyOn(refs, 'resolve').mockResolvedValue({ data: {} });
		const bareSpy = jest.spyOn(refs, 'resolveBarePath').mockResolvedValue({ data: {} });
		return { refs, resolveSpy, bareSpy };
	}

	const creatureSrcWith = (statblock: string): string =>
		[
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    creatures:',
			'      - name: Creature',
			'        max_stamina: 10',
			'        amount: 1',
			`        statblock: "${statblock}"`,
		].join('\n');

	test.each([
		['scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker', 'resolve'],
		['scc:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker', 'resolve'],
		['scc-notes.md', 'resolveBarePath'],
		['scc.md', 'resolveBarePath'],
		['sccdragon', 'resolveBarePath'],
	])('creature statblock %s dispatches through %s()', async (statblock, which) => {
		const { refs, resolveSpy, bareSpy } = spyRefs();
		await resolveLikePipeline(creatureSrcWith(statblock), refs);
		if (which === 'resolve') {
			expect(resolveSpy).toHaveBeenCalledTimes(1);
			expect(bareSpy).not.toHaveBeenCalled();
		} else {
			expect(bareSpy).toHaveBeenCalledTimes(1);
			expect(resolveSpy).not.toHaveBeenCalled();
		}
	});

	test('hero statblock scc.v1: also dispatches through resolve() (resolveRefs.ts:89 — same routing, hero loop)', async () => {
		const { refs, resolveSpy, bareSpy } = spyRefs();
		const src = [
			'heroes:',
			'  - name: Hero',
			'    max_stamina: 10',
			'    statblock: "scc.v1:mcdm.monsters.v1/monster.goblin.statblock/goblin-stinker"',
			'enemy_groups: []',
		].join('\n');
		await resolveLikePipeline(src, refs);
		expect(resolveSpy).toHaveBeenCalledTimes(1);
		expect(bareSpy).not.toHaveBeenCalled();
	});
});

// SC-195: the statblock merge grows a FOURTH only-if-unset field, `with_captain` — the
// raw "With Captain" grid-cell string, copied at BOTH merge sites (hero + creature) in
// lockstep with name/max_stamina/image. New coverage lives in its own vault (not
// `seedStatblockNotes`) so the existing byte/deep-equal-to-legacy tests above stay
// untouched: the former parser never read this field at all (that gap is the whole
// point of SC-195), so any note this suite's shared fixtures use must NOT grow it.
describe('T-2 / SC-195: with_captain merges only-if-unset, hero and creature alike', () => {
	const dsNote = (lines: string[]): string => ['```ds-statblock', ...lines, '```'].join('\n');

	test('creature: with_captain merges from the resolved statblock when unset locally', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile(
			'Hobgoblin Recruit.md',
			dsNote(['name: Hobgoblin Recruit', 'stamina: "9"', 'with_captain: "+4 bonus to Stamina"']),
		);
		const src = [
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    creatures:',
			'      - statblock: "Hobgoblin Recruit"',
			'        amount: 1',
			'malice:',
			'  value: 0',
		].join('\n');
		const model = await resolveLikePipeline(src, refs);
		expect(model.enemy_groups[0].creatures[0].with_captain).toBe('+4 bonus to Stamina');
	});

	test('creature: an explicit local with_captain wins over the resolved one', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile(
			'Hobgoblin Recruit.md',
			dsNote(['name: Hobgoblin Recruit', 'stamina: "9"', 'with_captain: "+4 bonus to Stamina"']),
		);
		const src = [
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    creatures:',
			'      - statblock: "Hobgoblin Recruit"',
			'        amount: 1',
			'        with_captain: "+2 bonus to Stamina"',
			'malice:',
			'  value: 0',
		].join('\n');
		const model = await resolveLikePipeline(src, refs);
		expect(model.enemy_groups[0].creatures[0].with_captain).toBe('+2 bonus to Stamina');
	});

	test('hero: with_captain merges too (symmetric with the creature loop, even though a hero never reads it back)', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile(
			'Captain Note.md',
			dsNote(['name: Captain Note', 'stamina: "10"', 'with_captain: "+2 bonus to Stamina"']),
		);
		const src = 'heroes:\n  - statblock: "Captain Note"\nenemy_groups: []';
		const model = await resolveLikePipeline(src, refs);
		expect(model.heroes[0].with_captain).toBe('+2 bonus to Stamina');
	});

	test('a resolved with_captain the parser does not recognize merges as a string but resolves to no Stamina bonus (silent)', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile(
			'Skirmisher.md',
			dsNote(['name: Skirmisher', 'stamina: "6"', 'with_captain: "Gain an edge on strikes"']),
		);
		const src = [
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    is_squad: true',
			'    creatures:',
			'      - statblock: "Skirmisher"',
			'        amount: 4',
			'        squad_role: minion',
			'malice:',
			'  value: 0',
		].join('\n');
		const model = await resolveLikePipeline(src, refs);
		const minion = model.enemy_groups[0].creatures[0];
		expect(minion.with_captain).toBe('Gain an edge on strikes');
		const { withCaptainStaminaN } = await import('@drawSteelAdmonition/EncounterData');
		expect(withCaptainStaminaN(minion)).toBeUndefined();
	});

	test('a FRESH ref-bearing captained squad bakes the bonus in at pool init (phase 3, post-merge)', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile(
			'Hobgoblin Recruit.md',
			dsNote(['name: Hobgoblin Recruit', 'stamina: "9"', 'with_captain: "+4 bonus to Stamina"']),
		);
		const src = [
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    is_squad: true',
			'    creatures:',
			'      - statblock: "Hobgoblin Recruit"',
			'        amount: 6',
			'        squad_role: minion',
			'      - name: Captain',
			'        max_stamina: 30',
			'        amount: 1',
			'        squad_role: captain',
			'malice:',
			'  value: 0',
		].join('\n');
		const model = await resolveLikePipeline(src, refs);
		const group = model.enemy_groups[0];
		const minion = group.creatures[0];
		// max_stamina was ONLY known after phase 1's merge, so the pool could only be
		// initialized in phase 3 — and initMinionPool's bonus-aware init still ran.
		expect(minion.max_stamina).toBe(9);
		expect(group.minion_stamina_pool).toBe(78); // (9 + 4) x 6
		expect(minion.minion_stamina_pool_max).toBe(78);
		expect(minion.captain_bonus_active).toBe(true);
	});

	// GH #298: the encounter builder writes max_stamina alongside the statblock.
	const catchpoles = (captain: boolean, inline = false) => [
		'heroes: []',
		'enemy_groups:',
		'  - name: G',
		'    is_squad: true',
		'    creatures:',
		inline ? '      - name: Dwarf Catchpole' : '      - statblock: Dwarf Catchpole',
		...(inline ? ['        with_captain: "+2 bonus to Stamina"'] : []),
		'        max_stamina: 7',
		'        amount: 4',
		'        squad_role: minion',
		...(captain ? ['      - name: Captain', '        max_stamina: 30', '        squad_role: captain'] : []),
		'malice:',
		'  value: 0',
	].join('\n');

	test.each([
		{ kind: 'builder with captain', captain: true, inline: false, bonus: true, total: 36 },
		{ kind: 'builder without captain', captain: false, inline: false, bonus: true, total: 28 },
		{ kind: 'builder without bonus', captain: true, inline: false, bonus: false, total: 28 },
		{ kind: 'inline with captain', captain: true, inline: true, bonus: true, total: 36 },
	])('$kind counts the Stamina bonus once when active', async ({ captain, inline, bonus, total }) => {
		const { app, refs } = makeEnv();
		const fields = ['name: Dwarf Catchpole', 'stamina: "7"'];
		if (bonus) fields.push('with_captain: "+2 bonus to Stamina"');
		app.vault.setFile('Dwarf Catchpole.md', dsNote(fields));
		const model = await resolveLikePipeline(catchpoles(captain, inline), refs);
		const group = model.enemy_groups[0];
		const minion = group.creatures[0];
		expect(minionPoolOf(group, minion)).toBe(total);
		expect(minionPoolMaxOf(minion)).toBe(total);
		expect(minion.captain_bonus_active).toBe(captain && bonus ? true : undefined);
	});

	test('a saved pool keeps its damage until Reset encounter rebuilds it with the captain', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('Dwarf Catchpole.md', dsNote(['name: Dwarf Catchpole', 'with_captain: "+2 bonus to Stamina"']));
		const src = catchpoles(true).replace('    creatures:', '    minion_stamina_pool: 17\n    creatures:');
		const model = await resolveLikePipeline(src, refs);
		expect(model.enemy_groups[0].minion_stamina_pool).toBe(17);
		resetEncounter(model);
		const fresh = await resolveLikePipeline(serialize(model), refs);
		expect(fresh.enemy_groups[0].minion_stamina_pool).toBe(36);
		expect(minionPoolMaxOf(fresh.enemy_groups[0].creatures[0])).toBe(36);
	});

	// SC-195 fix round (MEDIUM-1, owner ruling) — this async parse path (the pipeline's
	// real reference stage) must reconcile an orphaned bonus flag too, not only the sync
	// split in model.ts's own phase-3 pass (T-3 in encounter-data.test.ts covers the pure
	// helper; this confirms it is actually WIRED into resolveInitiativeRefs's phase 3).
	test('M-1: a squad with the persisted flag true but NO bound captain at all un-winds through resolveInitiativeRefs too', async () => {
		const { refs } = makeEnv();
		const src = [
			'heroes: []',
			'enemy_groups:',
			'  - name: G',
			'    is_squad: true',
			'    creatures:',
			'      - name: Goblin',
			'        max_stamina: 9',
			'        amount: 6',
			'        squad_role: minion',
			'        with_captain_stamina: 999', // deliberately WRONG — proves the persisted N wins
			'        captain_bonus_n: 4',
			'        captain_bonus_active: true',
			'        minion_stamina_pool: 78',
			'        minion_stamina_pool_max: 78',
			'malice:',
			'  value: 0',
		].join('\n'); // no captain creature in the group at all
		const model = await resolveLikePipeline(src, refs);
		const group = model.enemy_groups[0];
		const minion = group.creatures[0];
		expect(minionPoolOf(group, minion)).toBe(54); // 78 - (4 x 6 alive), the PERSISTED N
		expect(minion.minion_stamina_pool_max).toBe(54);
		expect(minion.captain_bonus_active).toBe(false);
		expect(minion.captain_bonus_n).toBeUndefined();
	});
});

// GH #129 / #297: a minion entry with only `statblock:` gets its name from the statblock, so a captain's `captain_of` can only be
// checked (and bound) after the merge. Before the fix, parse checked it against the still-missing name and threw
// "Captain 'Captain' in squad 'G' names a 'captain_of' minion ('Hobgoblin Recruit') that is not in this group."
describe('GH #129 / #297: captain_of may name a minion whose name comes from its statblock', () => {
	const recruitNote = dsNote(['name: Hobgoblin Recruit', 'stamina: "9"', 'with_captain: "+4 bonus to Stamina"']);
	const squadSource = (minions: string[], captains: string[]): string =>
		['heroes: []', 'enemy_groups:', '  - name: G', '    is_squad: true', '    creatures:', ...minions, ...captains, 'malice:', '  value: 0'].join('\n');
	const recruit = ['      - statblock: "Hobgoblin Recruit"', '        amount: 6', '        squad_role: minion'];
	const captainOf = (target: string, name = 'Captain'): string[] => [
		`      - name: ${name}`,
		'        max_stamina: 30',
		'        amount: 1',
		'        squad_role: captain',
		`        captain_of: ${target}`,
	];

	test('one squad: the captain binds and the pool gets its "With Captain" bonus', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('Hobgoblin Recruit.md', recruitNote);
		const src = squadSource(recruit, captainOf('Hobgoblin Recruit'));
		const model = await resolveLikePipeline(src, refs);
		const group = model.enemy_groups[0];
		const [minion, captain] = group.creatures;
		expect(minion.name).toBe('Hobgoblin Recruit');
		expect(captainOfSquad(group, minion)).toBe(captain);
		expect(minionPoolOf(group, minion)).toBe(78); // (9 + 4) x 6
		expect(minion.captain_bonus_active).toBe(true);
		// The former parser never added the bonus to a pool, so it is compared on the binding only: it accepted the block too.
		const old = (await recordedMaterialize(src)).enemy_groups[0];
		expect(captainOfSquad(group, minion)!.name).toBe(captainOfSquad(old, old.creatures[0])!.name);
	});

	test('one squad with its own max_stamina: parse waits for the name before it builds the pool, so the bonus is not lost', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('Hobgoblin Recruit.md', recruitNote);
		const src = squadSource([...recruit, '        max_stamina: 9'], captainOf('Hobgoblin Recruit'));
		// Parse alone (the Edit form's preview) leaves the pool for resolveRefs rather than building it without the bonus.
		const parsed = parseLikePipeline(src).enemy_groups[0];
		expect(minionPoolOf(parsed, parsed.creatures[0])).toBeUndefined();
		const model = await resolveLikePipeline(src, refs);
		const group = model.enemy_groups[0];
		expect(minionPoolOf(group, group.creatures[0])).toBe(78);
		expect(group.creatures[0].captain_bonus_active).toBe(true);
		const old = (await recordedMaterialize(src)).enemy_groups[0];
		expect(captainOfSquad(group, group.creatures[0])!.name).toBe(captainOfSquad(old, old.creatures[0])!.name);
	});

	test('two captains with no captain_of are still refused at parse while a name is pending', () => {
		const unnamed = ['      - name: A', '        max_stamina: 30', '        amount: 1', '        squad_role: captain'];
		const src = squadSource(recruit, [...unnamed, ...unnamed.map((l) => l.replace('name: A', 'name: B'))]);
		expect(() => parseLikePipeline(src)).toThrow("Squad 'G' can have at most one captain creature.");
	});

	test('two squads: the captain leads the squad its statblock name matches, not the first one', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('Hobgoblin Recruit.md', recruitNote);
		const goblins = ['      - name: Goblin', '        max_stamina: 4', '        amount: 4', '        squad_role: minion'];
		const model = await resolveLikePipeline(squadSource([...goblins, ...recruit], captainOf('Hobgoblin Recruit')), refs);
		const group = model.enemy_groups[0];
		const [goblin, hobgoblin, captain] = group.creatures;
		expect(captainOfSquad(group, goblin)).toBeUndefined();
		expect(captainOfSquad(group, hobgoblin)).toBe(captain);
		expect(minionPoolOf(group, hobgoblin)).toBe(78);
	});

	test('GH #238: two squads named by the same statblock: a `captain_of` with the squad_id of the second leads only that one', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('Hobgoblin Recruit.md', recruitNote);
		const src = squadSource([...recruit, ...recruit, '        squad_id: west'], captainOf('west'));
		const model = await resolveLikePipeline(src, refs);
		const group = model.enemy_groups[0];
		const [first, second, captain] = group.creatures;
		expect(captainOfSquad(group, first)).toBeUndefined();
		expect(captainOfSquad(group, second)).toBe(captain);
		expect(minionPoolOf(group, second)).toBe(78);
		expect(first.captain_bonus_active).not.toBe(true);
	});

	test('GH #238: a squad_id that is the name another squad gets from its statblock is refused once the names are known', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('Hobgoblin Recruit.md', recruitNote);
		const wolves = ['      - name: Wolf', '        max_stamina: 5', '        amount: 2', '        squad_role: minion', '        squad_id: Hobgoblin Recruit'];
		const src = squadSource([...recruit, ...wolves], []);
		const message = "has the 'squad_id' 'Hobgoblin Recruit', which is the name of another minion squad in this group.";
		await expect(resolveLikePipeline(src, refs)).rejects.toThrow(message);
	});

	test('a captain_of that matches no minion is still refused once the names are known, with the same message', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('Hobgoblin Recruit.md', recruitNote);
		const src = squadSource(recruit, captainOf('Nobody'));
		const expected = "Captain 'Captain' in squad 'G' names a 'captain_of' minion ('Nobody') that is not in this group.";
		expect(await errorMessageOf(resolveLikePipeline(src, refs))).toBe(expected);
		expect(await errorMessageOf(recordedMaterialize(src))).toBe(expected);
	});

	test('two captains naming the same statblock-named squad are still refused once the names are known', async () => {
		const { app, refs } = makeEnv();
		app.vault.setFile('Hobgoblin Recruit.md', recruitNote);
		const src = squadSource(recruit, [...captainOf('Hobgoblin Recruit'), ...captainOf('Hobgoblin Recruit', 'Second')]);
		const expected = "Squad 'G' can have at most one captain per minion squad ('Hobgoblin Recruit' has 2).";
		expect(await errorMessageOf(resolveLikePipeline(src, refs))).toBe(expected);
		expect(await errorMessageOf(recordedMaterialize(src))).toBe(expected);
	});
});

// SC-393: the former parser and the live path read Stamina through the same helpers, so a statblock whose
// `stamina` is TEXT (a companion's `= yours`, a minion's `17 | 17`), an entry with a hand-typed 0, a quoted "60" and a `.nan` the old bug
// wrote must materialize as recorded. (The "Stamina not set" and "refused" records live in WeakMaps, not on the model, so
// deep-equality compares exactly the numbers the note would carry.)
describe('SC-393: text-stamina ref fixture: live path deep-equals the recorded results', () => {
	const textStaminaRefs = `heroes:
  - statblock: Wolf
  - name: Zero
    max_stamina: 0
  - name: Quoted
    max_stamina: "60"
    current_stamina: .nan
  - statblock: Goblin
    max_stamina: 0
enemy_groups:
  - name: Pack
    is_squad: true
    minion_stamina_pool: .nan
    creatures:
      - statblock: Gorrre
        amount: 2
        squad_role: minion
  - name: Odd
    creatures:
      - statblock: Wolf
        amount: 2
        max_stamina: 9
      - statblock: Goblin
        amount: 1`;

	function seed(app: App): void {
		app.vault.setFile('Wolf.md', dsNote(['name: Wolf', 'stamina: = yours']));
		app.vault.setFile('Gorrre.md', dsNote(['name: Gorrre', 'stamina: 17 | 17']));
		app.vault.setFile('Goblin.md', dsNote(['name: Goblin', 'stamina: "4"']));
	}

	test('the same models, and the same numbers', async () => {
		const { app, refs } = makeEnv();
		seed(app);
		const live = await resolveLikePipeline(textStaminaRefs, refs);
		expect(live).toEqual(await recordedMaterialize(textStaminaRefs));
		// And the numbers are the ruled ones: text is not a number, a pipe is N per minion, an explicit value wins, 0 is unset.
		expect(live.heroes.map((h) => h.max_stamina)).toEqual([undefined, undefined, 60, 4]);
		expect(live.heroes[2].current_stamina).toBe(60);
		const [pack, odd] = live.enemy_groups;
		expect(pack.creatures[0].max_stamina).toBe(17);
		expect(minionPoolOf(pack, pack.creatures[0])).toBe(34);
		expect(odd.creatures.map((c) => c.max_stamina)).toEqual([9, 4]);
	});

	test('a hero that is simply missing a maximum is still rejected, with the recorded message', async () => {
		const { app, refs } = makeEnv();
		seed(app);
		const missing = 'heroes:\n  - name: Nobody\nenemy_groups: []\n';
		expect(await errorMessageOf(resolveLikePipeline(missing, refs))).toBe(await errorMessageOf(recordedMaterialize(missing)));
	});
});
