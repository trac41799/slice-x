# Example — minimal loop

Reference flow using the interfaces. Pseudocode; no runtime is shipped.

```ts
async function turn(env: Env, task: TaskState) {
  const ev = await env.observe();
  env.ledger.append(ev);

  env.state.patch(updateState(ev));
  const gaps = env.evidence.sufficient(env.lastPrompt, env.state.get());
  if (gaps.length) await env.evidence.recall({ gaps });

  const candidates = [
    ...env.layers.index("L3"),
    ...env.layers.latestCheckpoint(),
    { id: "L1:state", tokens: tokens(env.state.get()), protected: true },
    ...recent(env.ledger, 4),
    ...env.retrieval.search(task.goal, 8),
  ];
  const selected = env.budget.admit(candidates);
  const { prompt, manifest } = env.assembler.render(selected, env.cache);

  if (env.evidence.sufficient(prompt, env.state.get()).length) {
    return turn(env, task); // retrieve before generating
  }

  const out = await env.model.generate(prompt);
  env.ledger.append(modelEvent(out));

  for (const call of out.toolCalls) {
    const res = await env.execution.run(call.code, env.runOptions);
    env.ledger.append(toolEvent(res));
  }

  if (env.budget.usage().utilization >= env.policy.hardRatio) {
    env.layers.checkpoint(env.ledger.rangeSinceLastCheckpoint());
  }

  const verdict = env.evidence.verify(out, env.state.get());
  if (!verdict.ok) await escalate(env, verdict);
  env.telemetry.record(manifest, out);
}
```

## What this example demonstrates

- The ledger receives everything; the prompt receives a slice.
- Pressure is graduated: soft threshold tightens admission, hard threshold checkpoints.
- State is patched before assembly, never after.
- Sufficiency is checked before generation.
- Tool execution returns reduced output and handles.
- Checkpoints are views over a range, not rewrites.
- Verification runs every turn.

## What it omits

Retries, streaming, multi-agent handoff, artifact garbage collection, and provider-specific caching. Those belong to implementations, not to the contract.
