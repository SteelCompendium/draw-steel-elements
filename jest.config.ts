import type { Config } from 'jest';

// Path aliases mirror tsconfig.json `paths` (+ baseUrl-resolved bare `main`).
// Longest-prefix entries must come before the catch-all `@/`.
//
// T-10 fix: moduleNameMapper is matched in object-key insertion order, first match
// wins (Jest docs: "the order in which the mocks are defined matters"). `.css$` MUST
// come before the catch-all `@/(.*)$` prefix alias, or a CSS import under that prefix
// would resolve via the prefix alias (matched first) instead of the identity-obj-proxy
// stub.
//
// D1 Task 4 (Plan 03): Vue is gone — the `.vue$` -> vueStub.ts entry that lived here
// (F3 §4.5) is removed along with the stub file. D1 Task 5: the `@drawSteelComponents/`
// alias (dead — `src/drawSteelComponents/` no longer exists) is removed too, mirroring
// tsconfig.json.
const aliases: Record<string, string> = {
	// The obsidian npm package is types-only; all runtime goes to the mock.
	'^obsidian$': '<rootDir>/test/mocks/obsidian.ts',
	// main.ts imports ./styles-source.css; identity-obj-proxy is already installed.
	'\\.css$': 'identity-obj-proxy',
	'^@model/(.*)$': '<rootDir>/src/model/$1',
	'^@utils/(.*)$': '<rootDir>/src/utils/$1',
	'^@views/(.*)$': '<rootDir>/src/views/$1',
	'^@drawSteelAdmonition/(.*)$': '<rootDir>/src/drawSteelAdmonition/$1',
	'^@/(.*)$': '<rootDir>/src/$1',
	'^main$': '<rootDir>/main.ts',
};

const transform: NonNullable<Config['transform']> = {
	// diagnostics stay off here: ts-jest diagnostics vs. the project's real tsc gate
	// (`npx tsc --noEmit`, now 0 errors as of D1 Task 5) are separate concerns — CI runs
	// tsc on its own, so jest doesn't need to duplicate it.
	'^.+\\.ts$': [
		'ts-jest',
		{
			diagnostics: false,
			tsconfig: {
				module: 'commonjs',
				target: 'ES2018',
				lib: ['ES2018', 'DOM'],
				esModuleInterop: true,
			},
		},
	],
	// .yaml imports are raw text, matching esbuild's yamlLoaderPlugin.
	'^.+\\.ya?ml$': '<rootDir>/test/mocks/rawTextTransformer.js',
	// F4 (Plan 11): harness fixtures are .md-as-raw-text, same treatment as .yaml.
	'^.+\\.md$': '<rootDir>/test/mocks/rawTextTransformer.js',
};

const config: Config = {
	// SC-568: jest's default per-test timeout is 5 s, which on a loaded build host (several agents running
	// batteries at 1-min load 17-57) failed ordinary async tests that finish in 1-3 s alone (twin-reuse,
	// initiative-default-keys, settings-tab, ...). Raised to 30 s as a HANG detector, not a perf gate: ~6x
	// headroom over the time a test takes alone, about 2x over the slowest async test under the 1-core repro
	// (`taskset -c 0 npx jest -w 11`: twin-reuse ~16 s). Hand-written `waitUntil` caps in tests stay below it (25 s).
	// `testTimeout` is a GLOBAL jest option (jest-circus reads it from globalConfig; inside a
	// `projects` entry it is ignored), so this one top-level value covers BOTH the `unit` and the `dom` project.
	testTimeout: 30000,
	projects: [
		{
			displayName: 'unit',
			testEnvironment: 'node',
			testMatch: ['<rootDir>/test/unit/**/*.test.ts'],
			moduleNameMapper: aliases,
			transform,
			// The Node project has no `window`; node-window.ts gives it the timer slice plugin code calls.
			setupFiles: ['<rootDir>/test/setup/polyfills.ts', '<rootDir>/test/setup/node-window.ts'],
			// SC-406: the experimental release gate is ON for every suite; see the file.
			setupFilesAfterEnv: ['<rootDir>/test/setup/experimental-on.ts'],
		},
		{
			displayName: 'dom',
			testEnvironment: 'jsdom',
			testMatch: ['<rootDir>/test/dom/**/*.test.ts'],
			moduleNameMapper: aliases,
			transform,
			setupFiles: [
				'<rootDir>/test/setup/polyfills.ts',
				'<rootDir>/test/setup/text-encoding-polyfill.ts',
				'<rootDir>/test/setup/dom-setup.ts',
			],
			setupFilesAfterEnv: ['<rootDir>/test/setup/experimental-on.ts'],
		},
	],
};

export default config;
