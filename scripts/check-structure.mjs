#!/usr/bin/env node
/**
 * Phase 0 structure gate (architecture-hygiene ticket, 2026-12-03):
 * fail if a source file grows past its recorded ceiling, if a new/ordinary
 * .ts/.tsx/.rs file exceeds 600 lines, a window directly imports another
 * window's internals, or shared code imports window implementations.
 *
 * Baseline measured on main HEAD 6e3a9eb (2026-12-03) with wc -l semantics.
 * The ticket's printed numbers were lower for every giant file; the measured
 * values below are authoritative for this gate ("only shrink, never grow").
 * After each split phase lands, tighten the corresponding ceiling here.
 *
 * Cross-window reuse must go through src/shared/ or src/features/.
 * Composition belongs in src/features/. Shared implementations stay below windows.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, relative, resolve } from 'node:path';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCAN_ROOTS = [join(REPO_ROOT, 'src'), join(REPO_ROOT, 'src-tauri', 'src')];
const SCAN_EXTS = new Set(['.ts', '.tsx', '.rs']);
const SKIP_DIRS = new Set(['node_modules', 'target', 'gen', 'dist']);
const DEFAULT_LIMIT = 600;

// Per-file ceilings: the five giant files named in the ticket, plus every
// other pre-existing file that already exceeded the default limit when its
// ceiling was recorded. Ceiling == measured line count at recording time;
// these files may only shrink.
const FILE_CEILINGS = new Map([
  // Ticket giant files (measured 2026-12-03, HEAD 6e3a9eb)
  ['src-tauri/src/lib.rs', 617],
  ['src-tauri/src/computer_use/mod.rs', 400],
  ['src-tauri/src/computer_use/executor_impl.rs', 539],
  ['src/windows/chat/components/ChatPanel.tsx', 450],
  ['src/windows/room/useRoomScene.ts', 352],
  ['src/windows/dream/components/DreamPrefsPane.tsx', 399],
  // Other pre-existing files over the 700-line default at baseline
  ['src-tauri/src/design_satellite.rs', 895],
  ['src/windows/chat/components/GroupChatPanel.tsx', 839],
  ['src-tauri/src/device_file_agent/mod.rs', 823],
  ['src/shared/live2d/useLive2DStage.ts', 800],
  ['src/windows/dream/DreamWindow.tsx', 793],
  ['src-tauri/src/computer_use/native/windows.rs', 772],
  ['src-tauri/src/device_file_agent/files.rs', 737],
  ['src-tauri/src/client_config.rs', 716],
  ['src/windows/chat/components/DesignModHost.tsx', 715],
  // Pre-existing files in the 600-700 band when the default limit was
  // tightened to 600 in Phase 4 (measured 2026-12-03); frozen at actuals.
  ['src/shared/i18n/locales/en-US.ts', 699],
  ['src/shared/i18n/locales/zh-CN.ts', 698],
  ['src/windows/activity/components/ChessPage.tsx', 681],
  ['src-tauri/src/sensor/visual.rs', 632],
  ['src-tauri/src/diary_sync.rs', 620],
  ['src/shared/pet/ParticleCanvas.tsx', 614],
]);

// Pre-existing cross-window imports at baseline (Phase 0 does not change
// business code). Each entry exempts exactly one import specifier in one
// file. New cross-window imports fail; delete entries as imports migrate
// to src/shared/ or src/features/.

function toPosix(p) {
  return p.replace(/\\/g, '/');
}

function walk(dir, out) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (SCAN_EXTS.has(extname(name))) out.push(full);
  }
  return out;
}

function lineCount(text) {
  if (text.length === 0) return 0;
  const parts = text.split('\n');
  return text.endsWith('\n') ? parts.length - 1 : parts.length;
}

const failures = [];
const files = SCAN_ROOTS.flatMap((root) => walk(root, []));

// 1+2. Line-count ceilings (giants + pre-existing over-limit files + default).
for (const file of files) {
  const rel = toPosix(relative(REPO_ROOT, file));
  const count = lineCount(readFileSync(file, 'utf8'));
  let ceiling = FILE_CEILINGS.has(rel) ? FILE_CEILINGS.get(rel) : DEFAULT_LIMIT;
  // Phase 4 final rule: Tauri command modules stay under 500 lines.
  if (/^src-tauri\/src\/commands\/.*\.rs$/.test(rel)) ceiling = Math.min(ceiling, 500);
  if (count > ceiling) {
    failures.push(
      `${rel}: ${count} lines exceeds ceiling ${ceiling}` +
        (FILE_CEILINGS.has(rel)
          ? ' (baseline file may only shrink; tighten the ceiling after a split)'
          : ` (default limit ${DEFAULT_LIMIT}; split the file instead of raising the limit)`),
    );
  }
}
// A ceiling entry whose file vanished is stale bookkeeping, not a failure of
// the tree; but a renamed giant must not silently escape its ceiling.
for (const rel of FILE_CEILINGS.keys()) {
  if (!existsSync(join(REPO_ROOT, rel))) {
    failures.push(`${rel}: ceiling entry exists but file is missing (renamed or deleted? update FILE_CEILINGS deliberately)`);
  }
}

// 3. Window boundary: src/windows/<A>/ must not import src/windows/<B>/.
const WINDOWS_ROOT = join(REPO_ROOT, 'src', 'windows');
const windowNames = new Set(
  readdirSync(WINDOWS_ROOT).filter((name) => statSync(join(WINDOWS_ROOT, name)).isDirectory()),
);
const IMPORT_RE = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;

for (const file of files) {
  const rel = toPosix(relative(REPO_ROOT, file));
  if (!rel.startsWith('src/windows/') && !rel.startsWith('src/shared/')) continue;
  if (!['.ts', '.tsx'].includes(extname(file))) continue;
  const sourceWindow = rel.split('/')[2];
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const match of line.matchAll(IMPORT_RE)) {
      const spec = match[1];
      const resolvedTarget = spec.startsWith('.')
        ? toPosix(relative(REPO_ROOT, resolve(dirname(file), spec)))
        : spec;
      if (resolvedTarget.startsWith('src/features/') || /(?:^|\/)features\//.test(resolvedTarget)) {
        failures.push(`${rel}:${i + 1}: lower layer imports feature composition '${spec}'; move reusable code to src/shared/`);
      }
      let targetWindow = null;
      if (spec.startsWith('.')) {
        const resolved = resolve(dirname(file), spec);
        const relToWindows = toPosix(relative(WINDOWS_ROOT, resolved));
        if (!relToWindows.startsWith('..')) targetWindow = relToWindows.split('/')[0];
      } else if (spec.includes('windows/')) {
        targetWindow = spec.split('windows/').pop().split('/')[0];
      }
      if (
        targetWindow &&
        (rel.startsWith('src/shared/') || targetWindow !== sourceWindow) &&
        windowNames.has(targetWindow)
      ) {
        failures.push(
          `${rel}:${i + 1}: cross-window import '${spec}' (${sourceWindow} -> ${targetWindow}); move shared code to src/shared/ or src/features/`,
        );
      }
    }
  });
}

if (failures.length > 0) {
  console.error('check:structure failed:\n');
  for (const f of failures) console.error('  ' + f);
  console.error(`\n${failures.length} violation(s).`);
  process.exit(1);
} else {
  console.log(
    `check:structure OK — ${files.length} source files within ceilings (default ${DEFAULT_LIMIT} lines), zero cross-window, shared-to-window, or lower-layer-to-feature imports.`,
  );
}
