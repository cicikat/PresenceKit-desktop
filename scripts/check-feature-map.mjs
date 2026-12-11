import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const mapPath = resolve(root, "docs/product-feature-map.md");
const failures = [];
if (!existsSync(mapPath)) {
  console.error("Missing docs/product-feature-map.md");
  process.exit(1);
}
const rows = readFileSync(mapPath, "utf8")
  .split(/\r?\n/)
  .filter((line) => /^\|/.test(line) && !/^\|[-| ]+\|$/.test(line));
for (const [index, row] of rows.entries()) {
  if (index === 0) continue;
  const cells = row
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
  if (cells.length < 8) {
    failures.push(`row ${index + 1}: expected at least 8 columns`);
    continue;
  }
  const feature = cells[1];
  const testRefs = [...cells[6].matchAll(/`((?:src|src-tauri)\/[^`]+)`/g)].map((match) => match[1]);
  if (testRefs.length === 0) failures.push(`${feature}: missing automated test reference`);
  for (const testRef of testRefs) {
    if (!existsSync(resolve(root, testRef))) failures.push(`${feature}: referenced test does not exist: ${testRef}`);
  }
}
if (failures.length) {
  console.error(`Feature map check failed:\n${failures.map((item) => `- ${item}`).join("\n")}`);
  process.exit(1);
}
console.log(`Feature map check OK — ${rows.length - 1} feature rows reference existing tests.`);
