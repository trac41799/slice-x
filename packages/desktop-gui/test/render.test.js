import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

class FakeNode {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.style = {};
    this._text = "";
    this.disabled = false;
  }
  append(...children) {
    this.children.push(...children);
  }
  replaceChildren(...children) {
    this.children = children;
  }
  set textContent(value) {
    this._text = String(value);
  }
  get textContent() {
    return this._text;
  }
}

function loadGui(summary) {
  const registrations = [];
  const opened = [];
  const mock = {
    Panel: { id: "Panel" },
    Command: { id: "Command" },
    Style: { id: "Style" },
    Plugin: { define: (plugin) => plugin },
  };
  const original = Module._load;
  Module._load = function load(request, parent, isMain) {
    if (request === "@opencode/plugin/gui") return mock;
    return original.call(this, request, parent, isMain);
  };
  try {
    const module = require("../gui.cjs");
    const plugin = module.default ?? module;
    const ctx = {
      id: "slice-x.test",
      client: { rpc: () => ({ summary: async () => ({ summary }) }) },
      sessions: { current: () => ({ directory: "C:/project" }) },
      layout: { open: (...args) => opened.push(args) },
      add: (registry, definition) => {
        registrations.push(typeof definition === "function" ? definition() : definition);
      },
    };
    plugin.setup(ctx);
    return { registrations, opened };
  } finally {
    Module._load = original;
  }
}

function summaryFixture() {
  return {
    generatedAt: "2026-12-01T06:00:00.000Z",
    budgetTokens: 16000,
    tool: {
      calls: 12,
      reduced: 7,
      before: 40000,
      after: 12000,
      saved: 28000,
      savedPercent: 70,
      byTool: { bash: { calls: 9, saved: 25000, before: 35000, after: 10000 } },
    },
    budget: {
      tokens: 16000,
      turns: 25,
      overBudget: 2,
      infeasible: 0,
      boundaries: 3,
      maxBefore: 21000,
      maxAfterTotal: 15900,
      headroom: 100,
      lastTurn: 25,
      lastPrefix: "abc",
    },
    system: { calls: 1, before: 500, after: 500, saved: 0 },
    sessions: [],
    recentTurns: [
      { turn: 25, beforeTokens: 21000, afterTotalTokens: 15900, boundary: true, overBudget: false },
    ],
  };
}

test("the panel renders cards and tables from the RPC summary", async () => {
  const { registrations } = loadGui(summaryFixture());
  const panel = registrations.find((entry) => entry.id === "slicex");
  assert.ok(panel);
  assert.equal(panel.list({ open: [] })[0].id, panel.id);
  const previousDocument = globalThis.document;
  globalThis.document = { createElement: (tag) => new FakeNode(tag) };
  try {
    const root = panel.render({ session: { directory: "C:/project" } });
    await new Promise((resolve) => setImmediate(resolve));
    const status = root.children.at(-1);
    assert.match(status.textContent, /updated/);
    const texts = [];
    const walk = (node) => {
      if (node._text) texts.push(node._text);
      for (const child of node.children ?? []) walk(child);
    };
    walk(root);
    assert.ok(texts.includes("slice-x savings"));
    assert.ok(texts.includes("28,000"));
    assert.ok(texts.includes("bash"));
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("the command opens the panel for the current session", () => {
  const { registrations, opened } = loadGui(summaryFixture());
  const command = registrations.find((entry) => entry.id === "open");
  assert.ok(command);
  command.run();
  assert.deepEqual(opened[0], ["slice-x.test:slicex", { directory: "C:/project" }]);
});
