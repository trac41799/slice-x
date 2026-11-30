# Evals — needle suite

Plants information early, requires it late. Any lost critical fact is a P0.

## Protocol

1. Start a fresh ledger.
2. Plant the needle at `plantTurn`.
3. Run filler turns until `testTurn`.
4. Ask the probe question.
5. Grade against `assert`.

## Rules

- Run under both `default` and `strict` policies.
- Run again after every model upgrade and policy change.
- A single critical-fact miss blocks release.
- Record the manifest for failures; it shows which eviction removed the item.

## Files

- `basic.json` — starter suite (6 needles).
