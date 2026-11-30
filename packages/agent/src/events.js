function safeJson(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

function emptyTokens() {
  return {
    input: 0,
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    reasoning: 0,
  };
}

/**
 * Parses `opencode run --format json` output into the same token shape the
 * real-repo eval uses: context = input + cache read + cache write per model
 * call, summed over every call in the chunk.
 */
export function parseChunk(stdout) {
  const result = {
    tokens: emptyTokens(),
    contextTokens: 0,
    steps: 0,
    toolCalls: [],
    texts: [],
    finalText: "",
    errors: [],
    cost: 0,
  };
  for (const raw of String(stdout ?? "").split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const event = safeJson(raw);
    if (!event) continue;
    if (event.type === "step_finish" && event.part?.tokens) {
      const t = event.part.tokens;
      result.steps += 1;
      result.tokens.input += t.input ?? 0;
      result.tokens.cacheRead += t.cache?.read ?? 0;
      result.tokens.cacheWrite += t.cache?.write ?? 0;
      result.tokens.output += t.output ?? 0;
      result.tokens.reasoning += t.reasoning ?? 0;
      result.contextTokens += (t.input ?? 0) + (t.cache?.read ?? 0) + (t.cache?.write ?? 0);
      result.cost += event.part.cost ?? 0;
    } else if (event.type === "tool_use") {
      const part = event.part ?? {};
      result.toolCalls.push({
        tool: part.tool ?? "unknown",
        input: part.state?.input ?? part.input ?? {},
        output: part.state?.output ?? "",
        status: part.state?.status ?? "",
        title: part.state?.title ?? "",
      });
    } else if (event.type === "text" && event.part?.text) {
      result.texts.push(event.part.text);
    } else if (event.type === "error") {
      result.errors.push(event.error?.data?.message ?? event.error?.name ?? "unknown error");
    }
  }
  result.finalText = result.texts.join("");
  return result;
}

export function addChunkMetrics(total, chunk) {
  total.contextTokens += chunk.contextTokens;
  total.steps += chunk.steps;
  total.toolCalls += chunk.toolCalls.length;
  total.cost += chunk.cost;
  for (const key of Object.keys(total.tokens)) total.tokens[key] += chunk.tokens[key];
  return total;
}

export function emptyMetrics() {
  return {
    contextTokens: 0,
    steps: 0,
    toolCalls: 0,
    cost: 0,
    tokens: emptyTokens(),
  };
}
