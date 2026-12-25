# Recorded initiative parse results

Recorded from `parseEncounterData` at `bc8497dd`, the old async `ds-initiative` parser. That
function was deleted by #358.

These files are not regenerated. A new case gets a hand-written expectation.

One file per suite that compares with them. Each case has:

- `tests`: the source tests (in the file's `suite`) that compare with the case;
- `source`: the block source that was parsed;
- `model` and `bytes`: the materialized model, and `stringifyYaml(model).trim()` (the key
  order check, since `model` is compared with `toEqual`);
- or `error`: the message the parse threw.

The cases whose sources name a `statblock` were recorded against the vault notes the suite
seeds. `test/_initiativeRecorded.ts` looks a case up by its source.
