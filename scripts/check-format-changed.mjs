import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import prettier from "prettier";

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

let base = process.env.FORMAT_BASE_SHA || process.argv[2];
if (!base || /^0+$/.test(base)) {
  try {
    base = git(["rev-parse", "HEAD^"]);
  } catch {
    base = git(["rev-parse", "HEAD"]);
  }
}

try {
  base = git(["rev-parse", "--verify", `${base}^{commit}`]);
} catch {
  console.error(`Format check: base commit not available: ${base}`);
  process.exit(2);
}

const changed = new Set(git(["diff", "--name-only", "--diff-filter=ACMRTD", base, "--"]).split("\n").filter(Boolean));
for (const file of git(["ls-files", "--others", "--exclude-standard"]).split("\n").filter(Boolean)) {
  changed.add(file);
}
const candidates = [...changed].filter((file) => /\.(?:[cm]?[jt]sx?|json|md|ya?ml|css|scss|html)$/.test(file));
const failures = [];
let checked = 0;
for (const file of candidates) {
  if (!existsSync(file)) continue;
  const info = await prettier.getFileInfo(file);
  if (info.ignored || !info.inferredParser) continue;
  checked += 1;
  const config = (await prettier.resolveConfig(file)) ?? {};
  const source = readFileSync(file, "utf8");
  if (!(await prettier.check(source, { ...config, filepath: file }))) failures.push(file);
}

if (failures.length > 0) {
  console.error(`Format check failed for ${failures.length} of ${checked} changed file(s):`);
  for (const file of failures) console.error(`- ${file}`);
  process.exit(1);
}
console.log(`Format check PASS — ${checked} changed file(s) checked.`);
