# 06 — Interfaces

Six contracts. Implementations may differ; semantics may not.

```ts
type Seq = number;
type Tokens = number;

interface Ledger {
  append(e: Event): Seq;
  slice(q: SliceQuery): Event[];
  query(text: string, k: number): Event[];
}

interface State {
  get(): TaskState;
  patch(p: Partial<TaskState>): void;
  snapshot(): TaskState;
}

interface Layers {
  checkpoint(range: [Seq, Seq]): Checkpoint;
  build(level: "L2" | "L3", from: Seq[]): Representation;
  index(level: "L3"): IndexEntry[];
}

interface Execution {
  search(query: string, detail?: "name" | "summary" | "full"): ToolRef[];
  run(code: string, opts: RunOptions): Promise<RunResult>;
}

interface Budget {
  admit(candidates: Candidate[]): Item[];
  usage(): BucketUsage;
}

interface Assembler {
  render(selected: Item[], cache: CachePolicy): { prompt: Prompt; manifest: Manifest };
}

interface Evidence {
  recall(q: RecallQuery): Evidence[];
  sufficient(prompt: Prompt, task: TaskState): Gap[];
  verify(output: unknown, task: TaskState): Verdict;
}
```

## Event

```ts
type Event =
  | { type: "user_turn";   text: string }
  | { type: "model_turn";  text: string; thinking?: string }
  | { type: "tool_call";   tool: string; args: unknown; seq: Seq }
  | { type: "tool_result"; call: Seq; handle?: string; preview: string; tokens: Tokens }
  | { type: "artifact";    path: string; bytes: number; mediaType: string }
  | { type: "decision";    id: string; text: string; evidence: Seq[] }
  | { type: "error";       text: string; resolved: boolean; resolvesSeq?: Seq }
  | { type: "checkpoint";  id: string; range: [Seq, Seq] };
```

Every event has `seq`, `ts`, `tokens`, `provenance`, `trust`, and optionally
`agentId` and `parentSeq`.

`trust` is `system | user | untrusted_data`. Tool output and fetched documents
are always `untrusted_data`. They may not be promoted into L1 constraints or
L3 rules without explicit confirmation. The full field list is in
[`spec/event.schema.json`](../spec/event.schema.json).

Schema: [`spec/event.schema.json`](../spec/event.schema.json).

## Task state (L1)

Schema: [`spec/task-state.schema.json`](../spec/task-state.schema.json).

Required: `goal`, `constraints[]`, `acceptance[]`, `plan[]`, `nextAction`.
Optional: `decisions[]`, `open[]`, `openErrors[]`, `lastObservation`, `artifacts[]`,
`decisionsHandle`, `artifactsHandle`.

Hard cap 4K tokens. Spill closed decisions and old handles to L2 at 3.5K; never
drop active constraints, acceptance criteria, or unresolved errors.

## Execution result envelope

`RunResult` enforces one budget across `output + logs + search(detail:"full")`:
4K tokens. Excess is written to an artifact and represented by a handle plus a
short preview.

## Manifest

Schema: [`spec/manifest.schema.json`](../spec/manifest.schema.json).

Every turn emits one. Fields:

| Field | Meaning |
|---|---|
| `turn` | monotonic turn id |
| `buckets` | token totals per bucket |
| `included[]` | `{id, tokens, reason}` |
| `excluded[]` | `{id, tokens, reason}` |
| `checkpoint` | active checkpoint id, if any |
| `cachePrefixHash` | hash of the frozen prefix |
## Conformance

A harness conforms if:

1. It implements all six interfaces.
2. It emits a valid manifest every turn.
3. It passes the ten invariants (`docs/01-principles.md`).
4. It passes the needle suite and the non-inferiority gate.

Partial implementations are allowed if the missing plane is declared and the gate is adjusted (e.g. no X plane ⇒ tool-surface budget must be enforced by search/deferral).
