import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  bareSystem,
  executeTool,
  FULL_TOOLS,
  LEAN_TOOLS,
} from "../src/api-tools.js";

function tempRepo() {
  return mkdtempSync(join(tmpdir(), "slicex-api-tools-"));
}

test("lean has four tools; the full surface includes the proxies", () => {
  assert.equal(LEAN_TOOLS.length, 4);
  assert.equal(FULL_TOOLS.length, 14);
  assert.ok(FULL_TOOLS.some((tool) => tool.function.name === "skill"));
  assert.ok(FULL_TOOLS.some((tool) => tool.function.name === "mcp"));
  assert.equal(LEAN_TOOLS.some((tool) => tool.function.name === "skill"), false);
  assert.equal(LEAN_TOOLS.some((tool) => tool.function.name === "mcp"), false);
});

test("read, write, and edit round-trip", async () => {
  const dir = tempRepo();
  const wrote = await executeTool({ name: "write", args: { filePath: "a.txt", content: "hello" }, dir });
  assert.match(wrote, /Wrote/);
  const read = await executeTool({ name: "read", args: { filePath: "a.txt" }, dir });
  assert.match(read, /1: hello/);
  const edited = await executeTool({
    name: "edit",
    args: { filePath: "a.txt", oldString: "hello", newString: "world" },
    dir,
  });
  assert.match(edited, /Edited/);
  const after = await executeTool({ name: "read", args: { filePath: "a.txt" }, dir });
  assert.match(after, /world/);
});

test("a directory read returns a message, not a crash", async () => {
  const dir = tempRepo();
  mkdirSync(join(dir, "sub"));
  const out = await executeTool({ name: "read", args: { filePath: "sub" }, dir });
  assert.match(out, /directory/i);
});

test("absolute paths inside the repo are accepted", async () => {
  const dir = tempRepo();
  writeFileSync(join(dir, "abs.txt"), "absolute");
  const out = await executeTool({ name: "read", args: { filePath: join(dir, "abs.txt") }, dir });
  assert.match(out, /absolute/);
});

test("the skill tool loads the repo skill on demand", async () => {
  const dir = tempRepo();
  mkdirSync(join(dir, "docs", "skills"), { recursive: true });
  writeFileSync(join(dir, "docs", "skills", "repo-conventions.md"), "export const OCCUPANCY_REVISION = 7;");
  const out = await executeTool({ name: "skill", args: { name: "repo-conventions" }, dir });
  assert.match(out, /OCCUPANCY_REVISION = 7/);
});

test("lean compression stores large results as artifacts", async () => {
  const dir = tempRepo();
  writeFileSync(join(dir, "big.txt"), "x".repeat(3000));
  const out = await executeTool({
    name: "read",
    args: { filePath: "big.txt" },
    dir,
    state: { compress: true },
  });
  assert.match(out, /full output: \.slicex\/artifacts\//);
  assert.equal(readdirSync(join(dir, ".slicex", "artifacts")).length, 1);
});

test("the bare system prompt lists skills and forbids installs", () => {
  const text = bareSystem("C:/repo", [{ name: "repo-conventions", description: "project rules" }]);
  assert.match(text, /repo-conventions/);
  assert.match(text, /before any other tool/);
  assert.match(text, /Do not install packages/);
});
