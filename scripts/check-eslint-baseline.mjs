import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";

function git(args, options = {}) {
  return execFileSync("git", args, { encoding: "utf8", ...options }).trim();
}

let base = process.env.ESLINT_BASE_SHA || process.argv[2];
if (!base || /^0+$/.test(base)) {
  try {
    base = git(["rev-parse", "HEAD^"]);
  } catch {
    console.error("ESLint regression gate: provide ESLINT_BASE_SHA or a parent commit.");
    process.exit(2);
  }
}

try {
  base = git(["rev-parse", "--verify", `${base}^{commit}`]);
} catch {
  console.error(`ESLint regression gate: base commit not available: ${base}`);
  process.exit(2);
}

const changed = new Set(
  git(["diff", "--name-only", "--diff-filter=ACMRTD", base, "--", "src"]).split("\n").filter(Boolean),
);
for (const file of git(["ls-files", "--others", "--exclude-standard", "--", "src"]).split("\n").filter(Boolean)) {
  changed.add(file);
}
const affectedFiles = [...changed].filter((file) => /\.tsx?$/.test(file));
if (affectedFiles.length === 0) {
  console.log("ESLint regression gate: no changed TypeScript source files.");
  process.exit(0);
}

const eslint = new ESLint();
const formatKey = (message) =>
  JSON.stringify([message.ruleId ?? "<parse>", message.severity, message.message.split("\n", 1)[0]]);
const addMessages = (counts, messages) => {
  for (const message of messages) {
    const key = formatKey(message);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
};

const currentCounts = new Map();
const baselineCounts = new Map();
for (const file of affectedFiles) {
  const absolutePath = path.resolve(file);
  if (existsSync(file)) {
    const currentText = readFileSync(file, "utf8");
    const currentResults = await eslint.lintText(currentText, {
      filePath: absolutePath,
    });
    addMessages(
      currentCounts,
      currentResults.flatMap((result) => result.messages),
    );
  }

  try {
    const baselineText = execFileSync("git", ["show", `${base}:${file}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const baselineResults = await eslint.lintText(baselineText, {
      filePath: absolutePath,
    });
    addMessages(
      baselineCounts,
      baselineResults.flatMap((result) => result.messages),
    );
  } catch {
    // A new file has no baseline; any diagnostic in it is counted as new.
  }
}

const regressions = [];
for (const [key, count] of currentCounts) {
  const added = count - (baselineCounts.get(key) ?? 0);
  if (added > 0) {
    const [ruleId, severity, message] = JSON.parse(key);
    regressions.push({ ruleId, severity, message, added });
  }
}

if (regressions.length > 0) {
  console.error(
    `ESLint regression gate: ${regressions.length} new diagnostic group(s) across ${affectedFiles.length} changed source file(s).`,
  );
  for (const issue of regressions) {
    console.error(`+${issue.added} [${issue.ruleId}, severity ${issue.severity}]: ${issue.message}`);
  }
  process.exit(1);
}

console.log(
  `ESLint regression gate PASS — ${affectedFiles.length} changed TypeScript source file(s), no new diagnostics vs ${base.slice(0, 12)}.`,
);
