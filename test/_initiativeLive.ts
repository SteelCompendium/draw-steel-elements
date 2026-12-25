// A ds-initiative model for tests, built the way the pipeline builds one: the sync parse, then the reference stage.
import { parseYaml, App } from './mocks/obsidian';
import { DEFAULT_SETTINGS } from '@model/Settings';
import { createReferenceService } from '../src/framework/seams/refs';
import { parse } from '../src/elements/initiative/model';
import type { EncounterData } from '../src/elements/initiative/model';
import { resolveInitiativeRefs } from '../src/elements/initiative/resolveRefs';

export async function parseLiveEncounter(source: string, app: App = new App()): Promise<EncounterData> {
	const refs = createReferenceService(app as any, DEFAULT_SETTINGS);
	return resolveInitiativeRefs(parse(parseYaml(source), source), refs);
}
