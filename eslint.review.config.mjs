// `npm run lint:review` (SC-736): a local mirror of Obsidian's automated community-plugin review,
// which rejected 7.0.0. A Plugin CI gate since SC-744 (errors only, no `--max-warnings` cap) and a
// pre-submission check to run before tagging a release.
//
// It is deliberately separate from eslint.config.mjs and ignores that file's per-directory rule
// offs (e2e/ switches the obsidianmd rules off, and visual-harness/ and test/ get only the
// disable-comment guard there): the review lints everything it is given with the stock plugin
// rules, so this does too.
//
//   rules    obsidianmd `recommended` (eslint-plugin-obsidianmd 0.6.0) + typescript-eslint
//            `recommendedTypeChecked` + the two eslint-comments rules the review enforces. 0.6.0's
//            `recommended` skips e2e/ and test paths for its Obsidian-runtime rules (node imports,
//            config path, console, window timers, ...), but the review still reports them in e2e/
//            (it skips test/, mocks/ and scripts/, not e2e/), so `scannerOnE2e` below puts them back.
//   types    ./tsconfig.review.json = tsconfig.json + strictBindCallApply. The review's TypeScript treats
//            `fn.bind(x)` as typed (a `.bind(x) as () => void` is then an "unnecessary assertion");
//            this repo's TS 5.9.2 + tsconfig types it `any`. The extra flag makes the mirror see it.
//            The review also reports `focus({ focusVisible } as FocusOptions)` as unnecessary, because
//            its lib.dom knows `focusVisible`; TS 5.9.2's does not, so the mirror cannot reproduce
//            those (they were removed by hand: no assertion at all).
//   scope    src, main.ts, e2e, visual-harness, jest.config.ts, package.json.
//   severity The review blocks on exactly two things (SC-736, from the 7.0.0 rejection): disabling
//            a restricted rule ("Disabling 'X' is not allowed") and unsafe DOM writes ("Unsafe
//            assignment to innerHTML", eslint-plugin-no-unsanitized). Everything else it reports
//            is a warning even where the rule's own default is "error" (it showed `no-explicit-any`
//            and `await-thenable` as warnings). So every rule is downgraded to "warn" below except
//            the blocking set. `npm run lint:review` therefore exits 1 only on a blocking finding.
//
// Reading the output: errors must be 0 before a submission. Warnings in src/ and main.ts should be
// 0 too except the documented `prefer-file-manager-trash-file` (SC-653 D2: the folder trash must
// never delete permanently). In e2e/ the Node-side findings are kept to two files: the built-in imports in
// e2e/driver/node.ts and the config folder's name in e2e/driver/env.ts (`CONFIG_DIR`). Import the built-ins and
// the name from there, log with `console.debug`, wait with `browser.pause`, and await `el.getElement()`.
import tsparser from "@typescript-eslint/parser";
import { defineConfig } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";
import tseslint from "typescript-eslint";
import eslintComments from "@eslint-community/eslint-plugin-eslint-comments";
// The only rules that stay "error": what made the review reject 7.0.0. Both spellings of
// no-restricted-disable: this repo's (`@eslint-community/...`, below) and eslint-plugin-obsidianmd
// 0.6.0's own (`eslint-comments/...`, in its `recommended`, which reports "Disabling 'X' is not allowed").
const BLOCKING = new Set([
  "no-unsanitized/property",
  "no-unsanitized/method",
  "@eslint-community/eslint-comments/no-restricted-disable",
  "eslint-comments/no-restricted-disable",
]);

// 0.6.0's restricted list, as in eslint.config.mjs (keep identical; plain JSON, a test compares them).
const RESTRICTED_DISABLES = [
  "obsidianmd/*",
  "!obsidianmd/no-misused-promises",
  "no-console",
  "no-restricted-globals",
  "@typescript-eslint/no-restricted-imports",
  "no-alert",
  "@typescript-eslint/no-deprecated",
  "@typescript-eslint/no-explicit-any",
  "@microsoft/sdl/no-document-write",
  "no-eval",
  "@microsoft/sdl/no-inner-html",
  "obsidianmd/no-nodejs-modules",
];

const downgrade = (config) => {
  if (!config.rules) return config;
  const rules = {};
  for (const [name, setting] of Object.entries(config.rules)) {
    const level = Array.isArray(setting) ? setting[0] : setting;
    const isError = level === "error" || level === 2;
    if (!isError || BLOCKING.has(name)) {
      rules[name] = setting;
    } else {
      rules[name] = Array.isArray(setting) ? ["warn", ...setting.slice(1)] : "warn";
    }
  }
  return { ...config, rules };
};

const tsFiles = ["src/**/*.ts", "main.ts", "visual-harness/**/*.ts", "jest.config.ts"];
const e2eFiles = ["e2e/**/*.ts", "e2e/**/*.mts"];

// package.json is linted only for `depend/ban-dependencies` (the "should be replaced with an
// alternative package" warnings). The plugin's other rules need type information, which a JSON file
// has no project for (the reason `npm run lint` never lints it either).
const noObsidianRules = Object.fromEntries(
  Object.keys(obsidianmd.rules ?? {}).map((name) => [`obsidianmd/${name}`, "off"]),
);

// The rule blocks 0.6.0's `recommended` withholds from test paths (they carry its TEST_FILES ignores),
// re-applied to e2e/ with no ignores: what the review really runs there.
const TEST_DIRS = "**/{test,tests,__tests__,mocks,__mocks__,e2e,e2e-tests}/**";
const scannerOnE2e = obsidianmd.configs.recommended
  .filter((c) => c.rules && c.ignores?.includes(TEST_DIRS) && c.files?.some((f) => String(f).includes("ts")))
  .map((c) => downgrade({ files: e2eFiles, rules: c.rules }));

export default defineConfig([
  {
    ignores: [
      "main.js",
      // Plain JS (e2e/run.mjs, visual-harness/*.mjs, visual-harness/sc191/mock.js) has no type
      // information, so the plugin's typed rules cannot run on it; the review's findings are all .ts.
      "**/*.js",
      "**/*.mjs",
      "**/*.cjs",
      "node_modules/**",
      "e2e/.out/**",
      "visual-harness/dist/**",
      "visual-harness/shots/**",
    ],
  },
  // typescript-eslint first, so the plugin's own explicit choices below it (require-await off,
  // prefer-const off, ...) win, as they do in the plugin's own `recommended`.
  ...tseslint.configs.recommendedTypeChecked.map((c) => downgrade({ ...c, files: [...tsFiles, ...e2eFiles] })),
  ...obsidianmd.configs.recommended.map(downgrade),
  ...scannerOnE2e,
  {
    files: tsFiles,
    languageOptions: { parser: tsparser, parserOptions: { project: "./tsconfig.review.json" } },
  },
  {
    files: e2eFiles,
    languageOptions: { parser: tsparser, parserOptions: { project: "./e2e/tsconfig.json" } },
  },
  {
    files: [...tsFiles, ...e2eFiles],
    plugins: {
      "@eslint-community/eslint-comments": eslintComments,
    },
    rules: {
      // TypeScript already reports undeclared names (and typescript-eslint's own `eslint-recommended`
      // turns this off for .ts); the plugin's last block turns it back on, which floods e2e/ with
      // wdio globals. The review printed no `no-undef` finding.
      "no-undef": "off",
      "@eslint-community/eslint-comments/no-restricted-disable": ["error", ...RESTRICTED_DISABLES],
      "@eslint-community/eslint-comments/require-description": "warn",
    },
    linterOptions: { reportUnusedDisableDirectives: "off" },
  },
  { files: ["package.json"], rules: noObsidianRules },
]);
