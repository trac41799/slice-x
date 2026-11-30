# Contributing

## Conventions

- Docs are numbered, lowercase, kebab-case: `NN-topic.md`.
- Decisions are ADRs in `docs/adr/NNNN-title.md`; one decision per ADR; never edit an accepted ADR, supersede it.
- Specs use JSON Schema 2020-12 in `spec/`.
- Harness plugins live in `harness/{core,adapters}/<plane>/`; each has a `README.md` stating contract, inputs, outputs, and anti-patterns.
- Policies are data, not code: `harness/policies/*.yaml`.
- RFC 2119 keywords (`MUST`, `SHOULD`, `MAY`) are normative in docs.

## Change flow

1. Open an issue describing the quality or cost problem.
2. For design changes, add or supersede an ADR.
3. Update the affected doc and schema together.
4. Run `node scripts/check.mjs`.
5. One logical change per commit. Message: `type(scope): imperative summary`.

## Evidence rule

A claim about efficiency MUST cite a measured number and its baseline. "Feels faster" is not a result. Vendor numbers are acceptable as design inputs; they do not replace local measurement.

## Writing style

- Lead with the decision, then the reason.
- One fact per bullet.
- No adjectives that cannot be measured.
- Prefer tables for thresholds and trade-offs.
