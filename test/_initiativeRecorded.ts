// Looks up what the former parseEncounterData (deleted in #358) produced for a block source.
// The data and its rules: test/fixtures/initiative/recorded/README.md.
import type { EncounterData } from '../src/elements/initiative/model';

interface RecordedFile {
	suite: string;
	cases: Array<{ source: string; model?: unknown; bytes?: string; error?: string }>;
}

export function recordedResults(file: RecordedFile) {
	const find = (source: string) => {
		const found = file.cases.find((c) => c.source === source);
		if (!found) {
			throw new Error(`No recorded result for this source in ${file.suite}; write the expectation by hand:\n${source}`);
		}
		return found;
	};
	return {
		/** A fresh copy of the recorded model; rejects with the recorded message for a refused source. */
		materialize: async (source: string): Promise<EncounterData> => {
			const { model, error } = find(source);
			if (error !== undefined) throw new Error(error);
			return JSON.parse(JSON.stringify(model)) as EncounterData;
		},
		/** The recorded `stringifyYaml(model).trim()`. */
		bytes: (source: string): string => {
			const { bytes } = find(source);
			if (bytes === undefined) throw new Error(`No recorded bytes for this source in ${file.suite}:\n${source}`);
			return bytes;
		},
	};
}
