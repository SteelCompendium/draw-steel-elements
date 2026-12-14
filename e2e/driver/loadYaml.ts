import { parseDocument } from 'yaml';

/**
 * Parse YAML text the way `js-yaml`'s `load` did (SC-736 swapped it for `yaml`): an empty string is `undefined`
 * (the `yaml` package's `parse` gives `null`, and an e2e test tells "no block body" from an explicit `null`);
 * whitespace-only and comment-only text is `null`, as it was; a syntax error throws.
 * Known gap: `yaml` uses the core schema, js-yaml its default one, so tags (`!!set`, `!!binary`, `!!omap`,
 * `!!timestamp`), merge keys (`<<`) and bare dates parse differently. No e2e block uses them.
 */
export function loadYaml(text: string): unknown {
	if (text === '') return undefined;
	const doc = parseDocument(text);
	if (doc.errors.length > 0) throw doc.errors[0];
	return doc.toJS();
}
