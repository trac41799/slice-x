# Spec — X plane and router conformance (v0.3)

**Status:** Revised after architectural review · 2026-11-30
**Owner:** repository maintainer
**Supersedes the X-plane claim in:** `docs/spec/runtime.spec.md`
**Measured evidence:** `docs/qa/pilot-2026-11-30.md`, OpenCode probe 2026-11-30
**Primary KPI:** total context tokens. Working-set reduction is diagnostic only
(ADR-0012's occupancy metric is retained for scheduling, not for the headline).

## 1. Problem and measured decomposition

The current OpenCode adapter reduces tool **results** but leaves the tool
**surface** and the instruction prefix untouched. A fresh request in the probe
carried:

| Component | Measured | Approx tokens | Owner |
|---|---:|---:|---|
| 13 tool schemas | 64,065 chars | **16,017** | L2 harness tool surface |
| System prompt | 68,391 chars | **17,098** | L2 harness instruction prefix |
| Residual: harness base, skill catalog, environment | not fully attributed | **~19,885** | L2 harness instruction prefix |
| **Fixed prefix per step** | | **~53,000** | |
| Fixed over 24 steps | | **1,275,492** | both arms |

The plugin saved 91,327 working-set tokens (52.0% of the working set) but only
**6.3% of the total**. The assignment is total context reduction. The residual
is named, not ignored: it is a requirement on the L2 harness instruction prefix,
not an excuse.

## 2. Goal and scope

**L2 harness target:** total assembled prompt per step at most **8,000 tokens**:

```
tool index + execute schema   <= 1,500
instruction prefix            <= 2,000
L1 state + active checkpoint  <= 4,000
inline result preview         <=   500
```

**v0.3 deliverables:** the core primitives (`ToolSurface`, `CodeMode`,
`ContextRouter`, `Capabilities`) with tests, plus an honest L1 declaration for
OpenCode. v0.3 does **not** claim the 8K total until a lean L2 harness is
measured end to end. Quality must not regress: acceptance equal to bare, needle
retained, steps not worse than 1.15x bare.

## 3. Actors

| Actor | Goal |
|---|---|
| Agent | See a pointer index; request detail only when needed |
| L2 harness | Expose one `execute` tool; keep intermediate data out |
| Operator | Read one primary metric: total tokens per accepted task |
| Reviewer | Check the adapter's declared capability level |

## 4. Requirements

**R1 — Pointer index only.** The model-facing tool index MUST contain at most 16
entries, each `name: one-line purpose`, and MUST NOT contain JSON parameter
schemas. The index MUST be at most **1,000 tokens**. The `execute` schema MUST be
at most **500 tokens**. Their combined surface MUST be at most **1,500 tokens**.

**R2 — Full schema on demand.** A tool's full schema MUST be returned only by an
explicit selection. Selection happens **inside `execute`** through the sandbox
global `catalog.select(name)`; it does not invoke the target tool and does not
add a second model-facing tool. An unknown name returns `null`, not the catalog.

**R3 — One execution surface.** An L2 harness MUST expose one `execute` tool.
Code runs in a sandbox. Tool calls inside the code do not cross into the model
context. Only the final reduced result crosses. The sandbox also exposes
`router.match(request)` and `router.load(id)`; loading a body does not invoke a
tool.

**R4 — Result envelope.** The model-facing inline preview of a result MUST be at
most **500 tokens**; anything larger MUST be written to an artifact and replaced
by a handle, the bounded preview, and the artifact path. Intermediate logs,
stdout, and tool payloads MUST NOT be returned. An execution error MUST return a
typed, bounded error envelope with the full error in an artifact. A loaded
schema or skill body MUST be retained only for the active step; it MUST NOT be
folded into L1 or appended as permanent history.

**R5 — Router, not corpus.** The **entire instruction prefix** (harness base
prompt + root `AGENTS.md` + skill catalog) MUST be at most **2,000 tokens** at
L2. `AGENTS.md` is a pointer table: id, when to use it, where the full text
lives. Full rule and skill bodies load only after a match and MUST NOT be
embedded in the prefix.

**R6 — Capability levels are declared, not implied.**

| Level | Requirements |
|---|---|
| L0 | No context management |
| L1 | Result reduction only |
| L2 | R1–R5: pointer surface, on-demand schema, one execute surface, router, bounded prefix |
| L3 | L2 plus replaceable history and cache-prefix control |

Every adapter MUST publish `{ level, missing }`. OpenCode is **L1** and MUST NOT
be described as Code Mode conformant. An L1 report MUST mark Code Mode
conformance as false and MUST NOT emit an L2 total-token pass.

**R7 — Metrics.** Total context tokens are primary. Fixed prefix, working set,
cache reads, output tokens, and cost are reported alongside. Working-set
reduction is labelled **diagnostic**. Baseline-adjusted occupancy remains the
scheduler input (ADR-0012); it is not the evaluation headline.

**R8 — Quality gates.** Exact rules:

| Tier | N | Pass rule |
|---|---|---|
| Unit/BDD | all | 100% pass |
| Pilot | 4 paired | plugin acceptance >= bare, needle 100%, steps <= 1.15x bare, total tokens < bare |
| Smoke | 30 | plugin acceptance >= bare minus 1 task (3.3pp) |
| Release | >=1,000 | non-inferiority margin 2pp |

The current pilot is Pilot tier only (directional, not significant).

## 5. Acceptance scenarios

```gherkin
Scenario: The index carries no parameter schemas
  Given a catalog with 16 tools
  When the pointer index is rendered
  Then it contains each name and one-line purpose
  And it contains no "properties", "required", or schema body
  And it plus the execute schema is at most 1.5K tokens

Scenario: Full schema is available only inside execute
  Given a pointer index for the catalog
  When code calls catalog.select("read")
  Then the full read schema is returned
  And the read tool is not executed

Scenario: Unknown selection is bounded
  Given a pointer index for the catalog
  When code calls catalog.select("missing")
  Then null is returned
  And the full catalog is not leaked

Scenario: Intermediate execution data does not cross
  Given a tool that returns 20K tokens
  When execute calls it twice and returns a 20-token summary
  Then the model-facing result is at most 500 tokens
  And no tool payload appears in it

Scenario: A large final result is an artifact
  Given execute returns 20K tokens
  When the envelope is applied
  Then the preview is at most 500 tokens
  And the full bytes are in an artifact with a handle

Scenario: An execution error is bounded
  Given code that throws after writing 50K chars of logs
  When execute fails
  Then the error envelope is at most 500 tokens
  And the full error and logs are in an artifact

Scenario: The router does not embed bodies
  Given a router with 20 rules and bodies
  When the router renders
  Then only id, trigger, path, and one-line summary appear
  And the rendered prefix is at most 2K tokens

Scenario: The router loads only the matched body
  Given a request about database migrations
  When the router matches
  Then the migration rule is selected
  And unrelated bodies are not returned

Scenario: Capability levels are honest
  Given an adapter with result reduction only
  When capabilities are assessed
  Then the level is L1
  And missing names tool-surface, router, history, cache
  And the report marks Code Mode conformance false

Scenario: Total tokens are the headline
  Given an evaluation with fixed and working tokens
  When the report is rendered
  Then total tokens are reported first
  And working-set reduction is labelled diagnostic
```

## 6. Contracts

Token estimation is deterministic: `Math.ceil(text.length / 4)`. All budgets use
that estimate, not characters.

```ts
interface ToolDefinition {
  name: string;
  summary: string;          // one line, no newline
  schema: object;           // full JSON schema; never in the index
  handler?: (...args: unknown[]) => Promise<unknown> | unknown;
}

interface ToolSurface {
  constructor(opts?: { maxIndexTokens?: 1000; maxEntries?: 16 }): ToolSurface;
  register(tool: ToolDefinition): void;          // throws on duplicate/overflow
  index(): { text: string; tokens: number; entries: Array<{ name; summary }> };
  select(name: string): ToolDefinition | null;   // null, never throws on miss
  names(): string[];
}

interface CodeMode {
  constructor(opts: { surface: ToolSurface; maxResultTokens?: 500; artifactDir: string }): CodeMode;
  execute(code: string): Promise<{
    value: string;
    tokens: number;
    artifact?: string;
    handle?: string;
    toolCalls: number;
  }>;                                            // throws CodeModeError on failure
}

interface ContextRouter {
  constructor(opts?: { maxTokens?: 2000 }): ContextRouter;
  add(entry: { id; trigger: string | string[]; path; summary?; body? }): void;
  render(): { text: string; tokens: number; entries: string[] }; // throws on overflow
  match(request: string): RouterEntry[];         // no match returns []
  load(id: string): string | null;               // null, never throws on miss
}

interface Capabilities {
  level: 0 | 1 | 2 | 3;
  label: string;
  missing: string[];
}
```

Error contracts:

- `ToolSurface.register`: duplicate name and entry overflow throw.
- `ToolSurface.index`: index overflow throws.
- `ContextRouter.add`: duplicate id throws.
- `ContextRouter.render`: prefix overflow throws.
- `CodeMode.execute`: tool/code failures throw `CodeModeError` with a bounded
  message, full artifact path, and handle.

## 7. Non-goals

- Rebuilding OpenCode. Its plugin API cannot hide built-in schemas; the probe
  showed `tools:false` keeps them and schema stripping crashes. That is an L1
  harness limitation, not a reason to claim L2.
- Docker or Terminal-Bench in this increment.
- Model training, UI, hosted service.
- A security-grade sandbox. The reference executor is a capability and
  measurement boundary; production MUST use an isolate or container.

## 8. Success

1. Core modules and all BDD scenarios pass.
2. `scripts/measure-surface.mjs` shows the 16-tool index plus execute schema at
   most 1.5K tokens against the 16K-token measured catalog, and the router at
   most 2K against the 17K-token system prompt.
3. The OpenCode adapter declares L1; the report marks Code Mode conformance
   false and emits no L2 total-token pass.
4. No claim of total-token improvement until a lean L2 harness is measured end
   to end.

## 9. Open questions

| Question | Owner | Resolution |
|---|---|---|
| Which harness hosts the first L2 run? | maintainer | Choose after core pass; OpenCode is L1 |
| Can the router be generated from existing AGENTS.md and skill metadata? | maintainer | Start explicit; generate later |
| What is the quality cost of on-demand schema loading? | maintainer | Measure tool-selection errors in the L2 harness |

## 10. Risks and falsifiers

| Risk | Falsifier |
|---|---|
| Two-phase discovery adds steps and re-pays the fixed prefix | L2 pilot: steps <= 1.15x bare and total tokens < bare |
| Keyword router misses implicit tasks | 20 real prompts: required-skill recall >= 95%, at most 2 bodies loaded |
| Reference executor differs from native tools | All 13 operations run through `execute` with error/retry parity |
| Residual instruction prefix stays above 2K | Assembled L2 prompt measurement <= 8K on the first lean harness run |
| Selection inside execute is not discoverable by the model | L2 pilot tool-selection error rate is not worse than bare |
