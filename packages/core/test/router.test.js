import test from "node:test";
import assert from "node:assert/strict";
import { ContextRouter, estimateTokens } from "../src/index.js";

function router() {
  const r = new ContextRouter({ maxTokens: 2000 });
  for (let i = 0; i < 20; i += 1) {
    r.add({
      id: `rule_${i}`,
      trigger: i === 7 ? ["database", "migration", "schema"] : [`topic_${i}`],
      path: `rules/rule_${i}.md`,
      summary: `rule ${i} summary`,
      body: `BODY-${i}-` + "x".repeat(3000),
    });
  }
  return r;
}

test("the router renders pointers only, never the rule bodies", () => {
  const rendered = router().render();
  assert.ok(rendered.tokens <= 2000);
  assert.equal(rendered.text.includes("BODY-"), false);
  assert.match(rendered.text, /rule_7/);
  assert.match(rendered.text, /database/);
  assert.match(rendered.text, /rules\/rule_7\.md/);
});

test("matching selects the relevant rule and not unrelated ones", () => {
  const selected = router().match("the database migration needs a rollback");
  assert.equal(selected.length >= 1, true);
  assert.equal(selected[0].id, "rule_7");
  assert.equal(selected.some((entry) => entry.id === "rule_3"), false);
});

test("load returns the body only for the selected rule", () => {
  const r = router();
  assert.match(r.load("rule_7"), /BODY-7-/);
  assert.equal(r.load("missing"), null);
});

test("the router rejects an over-budget render", () => {
  const r = new ContextRouter({ maxTokens: 5 });
  r.add({ id: "a", trigger: "x", path: "x.md", summary: "x".repeat(200), body: "b" });
  assert.throws(() => r.render(), /router budget/);
});

test("duplicate ids are rejected", () => {
  const r = new ContextRouter();
  r.add({ id: "a", trigger: "x", path: "x.md", body: "b" });
  assert.throws(() => r.add({ id: "a", trigger: "y", path: "y.md", body: "c" }), /duplicate/);
});

test("estimateTokens is used for the budget, not characters", () => {
  const r = new ContextRouter({ maxTokens: 100 });
  r.add({ id: "a", trigger: "x", path: "x.md", summary: "y".repeat(200), body: "b" });
  assert.equal(estimateTokens(r.render().text) <= 100, true);
});
