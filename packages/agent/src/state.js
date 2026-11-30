const ACTION_LIMIT = 12;
const OBSERVATION_LIMIT = 2500;
const DIFF_LIMIT = 4000;

function clip(text, limit) {
  const value = String(text ?? "");
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n... [${value.length - limit} chars omitted]`;
}

function tail(text, limit) {
  const value = String(text ?? "");
  if (value.length <= limit) return value;
  return `[${value.length - limit} chars omitted] ...\n${value.slice(-limit)}`;
}

function observation(text, limit) {
  const value = String(text ?? "");
  if (value.length <= limit) return value;
  const head = value.slice(0, Math.floor(limit / 3));
  const rest = limit - head.length - 40;
  return `${head}\n... [${value.length - limit} chars omitted] ...\n${value.slice(-rest)}`;
}

export function createState({ task, dir }) {
  return {
    task,
    dir,
    chunk: 0,
    actions: [],
    files: new Set(),
    lastObservation: "",
    lastText: "",
    diff: "",
    status: "running",
    stalls: 0,
  };
}

export function describeAction(call) {
  const input = call.input ?? {};
  const file = input.filePath ?? input.path ?? "";
  const command = input.command ?? "";
  const pattern = input.pattern ?? "";
  const head = command || file || pattern || call.title || "";
  const detail = clip(String(head).replace(/\s+/g, " "), 160);
  let outcome = call.status || "done";
  if (call.output) {
    const first = String(call.output).split(/\r?\n/).find((line) => line.trim()) ?? "";
    outcome = clip(first.replace(/\s+/g, " "), 120);
  }
  return `${call.tool} ${detail}${outcome ? ` -> ${outcome}` : ""}`;
}

export function recordChunk(state, chunk) {
  state.chunk += 1;
  state.lastText = chunk.finalText ?? "";
  for (const call of chunk.toolCalls ?? []) {
    state.actions.push(describeAction(call));
    const input = call.input ?? {};
    const file = input.filePath ?? input.path;
    if (file) state.files.add(file);
  }
  if (state.actions.length > ACTION_LIMIT) {
    state.actions = state.actions.slice(-ACTION_LIMIT);
  }
  const last = chunk.toolCalls?.[chunk.toolCalls.length - 1];
  if (last) {
    state.lastObservation = observation(last.output || "(no output)", OBSERVATION_LIMIT);
  }
  state.diff = clip(chunk.diff ?? "", DIFF_LIMIT);
  if (chunk.toolCalls?.length) state.stalls = 0;
  else state.stalls += 1;
  return state;
}

export function renderPrompt(state, { maxChars = 12000, rules = true, includeDiff = true } = {}) {
  const files = state.files.size ? [...state.files].slice(-8).join(", ") : "(none)";
  const actions = state.actions.length
    ? state.actions.map((action, index) => `${index + 1}. ${action}`).join("\n")
    : "(none yet)";
  const diff = includeDiff && state.diff ? `\nCURRENT DIFF:\n${state.diff}\n` : "";
  const observation = state.lastObservation
    ? `\nLAST OBSERVATION:\n${state.lastObservation}\n`
    : "";
  const next = state.lastText ? `\nYOUR LAST NOTE:\n${clip(state.lastText, 800)}\n` : "";
  const rulesBlock = rules
    ? `
RULES:
- Continue from STATE. Do not repeat an action listed above.
- Prefer read/edit/write for files; use bash for tests and listings.
- The shell is PowerShell on Windows; use PowerShell syntax.
- Run the relevant tests after an edit.
- When the task is complete and the tests pass, reply exactly TASK_DONE.
- Otherwise reply with one line: NEXT: <the next action>.`
    : "";
  const prompt = `You are slice-x L2, a coding agent working in ${state.dir}.

TASK:
${state.task}

STATE (chunk ${state.chunk}):
Files touched: ${files}
Actions so far:
${actions}
${diff}${observation}${next}${rulesBlock}`;

  return clip(prompt, maxChars);
}

export function shouldStop(state, { maxChunks = 8 } = {}) {
  if (state.status === "done") return true;
  if (state.chunk >= maxChunks) return true;
  if (state.stalls >= 2) return true;
  return false;
}

/**
 * A task is done only when the worker ends its turn with the marker, not when
 * it merely mentions the marker in a plan ("reply TASK_DONE once green").
 * Models sometimes concatenate the marker onto the last sentence, so an
 * end-anchored marker is accepted unless the line is clearly a plan.
 */
export function isTaskDone(text) {
  const value = String(text ?? "").trim();
  if (!value) return false;
  const lines = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const last = lines[lines.length - 1] ?? "";
  if (!/(TASK_DONE|DONE)[.!*_`\s]*$/i.test(value)) return false;
  if (/^[\s*_`#>-]*(TASK_DONE|DONE)[.!]*[\s*_`]*$/i.test(last)) return true;
  if (/\b(reply|then|when|once|will|should|next)\b/i.test(last)) return false;
  return true;
}

export { clip, tail, OBSERVATION_LIMIT, DIFF_LIMIT };
