/**
 * slice-x's native OpenCode Desktop contribution. OpenCode 2.2.0+ loads this
 * file as the package's `./gui-experimental`; older hosts ignore the export.
 *
 * It is deliberately plain CommonJS and plain DOM: the GUI API supplies a
 * browser window, and the panel only needs numbers, rows and one refresh
 * button. The server half (`src/server.js`) registers the `summary` RPC.
 */
const { Command, Panel } = require("@opencode/plugin/gui");

// Keep this in sync with src/rpc.js. The CJS bundle cannot import the ESM
// definition, and the host provides no second chunk to resolve it.
function schema(check) {
  return {
    "~standard": {
      version: 1,
      vendor: "slice-x",
      validate(value) {
        const issue = check(value);
        return issue ? { issues: [{ message: issue }] } : { value };
      },
    },
  };
}
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
const SliceXRpc = {
  id: "slice-x.desktop",
  events: {},
  methods: {
    summary: {
      input: schema((value) => (isRecord(value === undefined ? {} : value) ? null : "input must be an object")),
      output: schema((value) => (isRecord(value) && isRecord(value.summary) ? null : "output must carry a summary")),
    },
  },
};

const PANEL_ID = "slicex";

function fmt(value) {
  return new Intl.NumberFormat().format(Math.round(Number(value) || 0));
}

function element(tag, style, text) {
  const node = document.createElement(tag);
  if (style) node.style.cssText = style;
  if (text !== undefined) node.textContent = text;
  return node;
}

function card(label, value, note) {
  const box = element(
    "div",
    "border:1px solid color-mix(in srgb, currentColor 18%, transparent);border-radius:8px;padding:8px 9px;min-width:0;",
  );
  box.append(element("div", "opacity:.65;font-size:10px;text-transform:uppercase;letter-spacing:.04em;", label));
  box.append(element("div", "font-size:18px;font-weight:650;margin-top:2px;", value));
  if (note) box.append(element("div", "opacity:.6;font-size:10px;margin-top:2px;", note));
  return box;
}

function table(headers, rows) {
  const node = element("table", "width:100%;border-collapse:collapse;table-layout:fixed;font-size:11px;margin-top:5px;");
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const [index, label] of headers.entries()) {
    headRow.append(
      element(
        "th",
        `text-align:${index ? "right" : "left"};opacity:.55;font-weight:500;padding:3px 4px;border-bottom:1px solid color-mix(in srgb,currentColor 15%,transparent);overflow-wrap:anywhere;`,
        label,
      ),
    );
  }
  head.append(headRow);
  node.append(head);
  const body = document.createElement("tbody");
  for (const row of rows) {
    const tr = document.createElement("tr");
    for (const [index, value] of row.entries()) {
      tr.append(
        element(
          "td",
          `text-align:${index ? "right" : "left"};padding:3px 4px;border-bottom:1px solid color-mix(in srgb,currentColor 8%,transparent);overflow-wrap:anywhere;`,
          value,
        ),
      );
    }
    body.append(tr);
  }
  node.append(body);
  return node;
}

function render(ctx, props) {
  const root = element(
    "div",
    "padding:10px;font:12px/1.4 ui-sans-serif,system-ui,sans-serif;color:inherit;min-height:100%;box-sizing:border-box;width:100%;max-width:100%;min-width:0;overflow-x:hidden;",
  );
  const header = element("div", "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;min-width:0;");
  header.append(element("strong", "font-size:13px;white-space:nowrap;", "slice-x savings"));
  const refresh = element(
    "button",
    "font:inherit;font-size:11px;padding:2px 7px;border:1px solid color-mix(in srgb,currentColor 25%,transparent);border-radius:6px;background:transparent;color:inherit;cursor:pointer;",
    "Refresh",
  );
  header.append(refresh);
  root.append(header);
  const body = element("div");
  root.append(body);
  const status = element("div", "opacity:.6;font-size:10px;margin-top:8px;overflow-wrap:anywhere;", "");
  root.append(status);

  async function load() {
    refresh.disabled = true;
    status.textContent = "Reading .slicex/metrics.jsonl…";
    try {
      const options = { signal: AbortSignal.timeout(8000) };
      if (props?.session?.directory) options.location = { directory: props.session.directory };
      const output = await ctx.client.rpc(SliceXRpc).summary({}, options);
      const s = output.summary;
      const cards = element("div", "display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;min-width:0;");
      cards.append(
        card("Saved", fmt(s.tool.saved), `${(s.tool.savedPercent || 0).toFixed(1)}% of tool output`),
        card("Turns", fmt(s.budget.turns), `${fmt(s.budget.overBudget)} over · ${fmt(s.budget.boundaries)} boundaries`),
        card("Max context", fmt(s.budget.maxAfterTotal), s.budget.turns ? `${fmt(s.budget.headroom)} headroom` : "budget off"),
        card("Tool calls", fmt(s.tool.calls), `${fmt(s.tool.reduced)} reduced`),
      );
      const toolRows = Object.entries(s.tool.byTool || {}).map(([name, row]) => [
        name,
        fmt(row.calls),
        fmt(row.saved),
      ]);
      const turnRows = (s.recentTurns || []).map((row) => [
        fmt(row.turn),
        fmt(row.beforeTokens),
        fmt(row.afterTotalTokens),
        row.boundary ? "yes" : "-",
        row.overBudget ? "over" : "ok",
      ]);
      body.replaceChildren(
        cards,
        element("div", "opacity:.7;font-size:10px;margin-top:10px;text-transform:uppercase;letter-spacing:.04em;", "By tool"),
        table(["tool", "calls", "saved"], toolRows),
        element("div", "opacity:.7;font-size:10px;margin-top:10px;text-transform:uppercase;letter-spacing:.04em;", "Recent turns"),
        table(["turn", "before", "after", "bnd", "cap"], turnRows),
      );
      status.textContent = `updated ${new Date(s.generatedAt).toLocaleTimeString()} · ${fmt(s.budget.tokens)} budget`;
    } catch (error) {
      body.replaceChildren(
        element(
          "div",
          "opacity:.8;padding:8px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:8px;",
          "The slice-x desktop RPC is unavailable. Restart OpenCode after installing @trace-dev-417/opencode-desktop.",
        ),
      );
      status.textContent = String(error?.message ?? error);
    } finally {
      refresh.disabled = false;
    }
  }

  refresh.onclick = load;
  load();
  return root;
}

function setup(ctx) {
  // A window provides these registries; the main process may provide fewer. Never
  // throw here: one missing registry must not discard the whole bundle.
  if (Panel) {
    ctx.add(Panel, {
      id: PANEL_ID,
      region: "side",
      list: () => [{ id: PANEL_ID, title: "slice-x", pinned: true }],
      render: (props) => render(ctx, props),
    });
  }
  if (Command) {
    ctx.add(Command, () => ({
      id: "open",
      title: "slice-x savings",
      description: "Open the slice-x savings panel",
      keywords: "tokens budget savings context",
      run: () => {
        const session = ctx.sessions.current();
        if (session) ctx.layout.open(`${ctx.id}:${PANEL_ID}`, session);
      },
    }));
  }
}

// The host reads `module.exports.default`; do not also replace `module.exports`
// with a self-reference, which breaks the host's definition unwrapping.
exports.default = { setup };
