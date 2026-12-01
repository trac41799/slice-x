/**
 * The RPC between the Desktop server plugin and its GUI panel. Plain Standard
 * Schema objects: the host validates both sides, and neither side needs an
 * OpenCode package at build time.
 */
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

export const SliceXRpc = {
  id: "slice-x.desktop",
  events: {},
  methods: {
    summary: {
      input: schema((value) => {
        const input = value === undefined ? {} : value;
        return isRecord(input) ? null : "input must be an object";
      }),
      output: schema((value) =>
        isRecord(value) && isRecord(value.summary) ? null : "output must carry a summary",
      ),
    },
  },
};
