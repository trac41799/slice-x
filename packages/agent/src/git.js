import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

function git(dir, args, timeout = 60_000) {
  return spawnSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    timeout,
    maxBuffer: 32 * 1024 * 1024,
  });
}

/**
 * The eval copy has no .git. A baseline commit makes `git diff` the exact
 * record of what the worker changed, without touching the source snapshot.
 */
export function ensureGitBaseline(dir) {
  if (!existsSync(join(dir, ".git"))) {
    git(dir, ["init", "-q"]);
    git(dir, ["config", "user.name", "slice-x"]);
    git(dir, ["config", "user.email", "slice-x@local"]);
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-qm", "slice-x baseline"]);
  }
  try {
    mkdirSync(join(dir, ".git", "info"), { recursive: true });
    appendFileSync(join(dir, ".git", "info", "exclude"), "\n.slicex/\n");
  } catch {
    // The diff still works if the exclude file cannot be written.
  }
}

export function gitDiff(dir, { limit = 4000 } = {}) {
  const status = git(dir, ["status", "--porcelain"]);
  const stat = git(dir, ["diff", "--stat"]);
  const diff = git(dir, ["diff", "--no-color"]);
  const parts = [];
  if (status.stdout?.trim()) parts.push(`STATUS:\n${status.stdout.trim()}`);
  if (stat.stdout?.trim()) parts.push(`STAT:\n${stat.stdout.trim()}`);
  if (diff.stdout?.trim()) parts.push(`DIFF:\n${diff.stdout.trim()}`);
  const text = parts.join("\n\n");
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n... [${text.length - limit} chars omitted]`;
}
