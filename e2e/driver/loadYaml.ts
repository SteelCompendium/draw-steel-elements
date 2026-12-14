import { parseDocument } from 'yaml';

/**
 * Parse YAML text the way `js-yaml`'s `load` did (SC-736 swapped it for `yaml`): an empty or comment-only
 * document is `undefined` (the `yaml` package's `parse` gives `null`, and an e2e test tells "no block body"
 * from an explicit `null`), and a syntax error throws.
 */
export function loadYaml(text: string): unknown {
	const doc = parseDocument(text);
	if (doc.errors.length > 0) throw doc.errors[0];
	return doc.contents === null ? undefined : doc.toJS();
}
