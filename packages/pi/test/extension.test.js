import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import slicex, { createToolResultHandler } from "../src/extension.js";

const dir = () => mkdtempSync(join(tmpdir(), "slicex-pi-"));

test("tool_result replaces text content and keeps image parts", async () => {
  const cwd = dir();
  const handler = createToolResultHandler({ maxTokens: 1000 });
  const result = await handler(
    {
      toolName: "read",
      toolCallId: "call_1",
      content: [
        { type: "text", text: "x".repeat(20000) },
        { type: "image", data: "ZmFrZQ==", mimeType: "image/png" },
      ],
    },
    { cwd, sessionId: "s1" },
  );
  assert.equal(result.content.length, 2);
  assert.equal(result.content[1].type, "image");
  assert.ok(result.content[0].text.length < 20000);
  assert.match(result.content[0].text, /result reduced/);

  const metrics = readFileSync(join(cwd, ".slicex", "metrics.jsonl"), "utf8").trim().split("\n");
  const entry = JSON.parse(metrics.at(-1));
  assert.equal(entry.tool, "pi:read");
  assert.ok(entry.saved > 0);
  assert.ok(existsSync(join(cwd, ".slicex", "artifacts")));
});

test("small results pass through untouched", async () => {
  const handler = createToolResultHandler({ maxTokens: 4000 });
  const result = await handler(
    { toolName: "read", toolCallId: "call_2", content: [{ type: "text", text: "ok" }] },
    { cwd: dir() },
  );
  assert.equal(result, undefined);
});

test("the default export registers a tool_result handler", () => {
  const events = [];
  slicex({ on: (name, handler) => events.push([name, handler]) });
  assert.equal(events.length, 1);
  assert.equal(events[0][0], "tool_result");
  assert.equal(typeof events[0][1], "function");
});
