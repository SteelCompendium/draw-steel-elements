# Recorded initiative parse results

Recorded from `parseEncounterData` at `bc8497dd`, the old async `ds-initiative` parser. That
function was deleted by #358.

These files are not regenerated. A new case gets a hand-written expectation.

One file per suite that compares with them. Each case has:

- `tests`: the source tests (in the file's `suite`) that compare with the case;
- `source`: the block source that was parsed;
- `model` and `bytes`: the materialized model, and `stringifyYaml(model).trim()`. `model` is
  compared with `toEqual`, which ignores key order. The key order check is in
  `initiative-serialize.test.ts`: `expectRecorded` compares `bytes` with the live model's
  (not for the SC-186 case, where SC-592 keeps the author's key order). Elsewhere `bytes` is
  only used as a block source, or not at all;
- or `error`: the message the parse threw.

The cases whose sources name a `statblock` were recorded against the vault notes the suite
seeds. `test/_initiativeRecorded.ts` looks a case up by its source.
