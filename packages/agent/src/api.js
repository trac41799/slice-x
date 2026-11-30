import { readFileSync } from "node:fs";
import { join } from "node:path";

let cachedKey = null;

export function openRouterKey() {
  if (cachedKey) return cachedKey;
  if (process.env.OPENROUTER_API_KEY) {
    cachedKey = process.env.OPENROUTER_API_KEY;
    return cachedKey;
  }
  const home = process.env.USERPROFILE ?? process.env.HOME;
  const authPath = join(home, ".local/share/opencode/auth.json");
  const auth = JSON.parse(readFileSync(authPath, "utf8"));
  const key = auth.openrouter?.key;
  if (!key) throw new Error("no OpenRouter key in auth.json");
  cachedKey = key;
  return cachedKey;
}

/**
 * One OpenRouter chat completion. The key is read from the user's OpenCode
 * auth store and never printed. `usage` is returned verbatim so the caller can
 * sum prompt+completion tokens the same way both arms are measured.
 */
export async function chat({
  messages,
  tools,
  model = "openai/gpt-4o-mini",
  maxTokens = 2000,
  timeoutMs = 120_000,
}) {
  const body = {
    model,
    messages,
    max_tokens: maxTokens,
  };
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${openRouterKey()}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${text.slice(0, 400)}`);
  const data = JSON.parse(text);
  return {
    message: data.choices?.[0]?.message ?? {},
    usage: data.usage ?? {},
    cost: data.usage?.cost ?? 0,
  };
}
