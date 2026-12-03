#!/usr/bin/env node
/**
 * Phase 0 structure gate (architecture-hygiene ticket, 2026-12-03):
 * fail if a source file grows past its recorded ceiling, if a new/ordinary
 * .ts/.tsx/.rs file exceeds 700 lines, or if a window under src/windows/
 * directly imports another window's internals.
 *
 * Baseline measured on main HEAD 6e3a9eb (2026-12-03) with wc -l semantics.
 * The ticket's printed numbers were lower for every giant file; the measured
 * values below are authoritative for this gate ("only shrink, never grow").
 * After each split phase lands, tighten the corresponding ceiling here.
 *
 * Cross-window reuse must go through src/shared/ or src/features/.
 * Existing cross-window imports are exempted one by one in
 * CROSS_WINDOW_WHITELIST (file + exact import specifier); any new one fails.
 * Remove whitelist entries as the underlying imports are migrated.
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
  ['src/windows/chat/components/ChatPanel.tsx', 1093],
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
  ['src/windows/pet/components/ParticleCanvas.tsx', 614],
]);

// Pre-existing cross-window imports at baseline (Phase 0 does not change
// business code). Each entry exempts exactly one import specifier in one
// file. New cross-window imports fail; delete entries as imports migrate
// to src/shared/ or src/features/.
const CROSS_WINDOW_WHITELIST = [
  { file: 'src/windows/activity/components/ActivityCompanionPanel.tsx', spec: '../../chat/chatDisplay' },
  { file: 'src/windows/activity/components/ActivityCompanionPanel.tsx', spec: '../../chat/inlineStyle' },
  { file: 'src/windows/activity/components/ActivityRibbon.tsx', spec: '../../chat/components/UIKit' },
  { file: 'src/windows/activity/components/DreamSeedPanel.tsx', spec: '../../chat/chatDisplay' },
  { file: 'src/windows/activity/components/DreamSeedPanel.tsx', spec: '../../chat/inlineStyle' },
  { file: 'src/windows/chat/AppRoot.tsx', spec: '../room/incomingCall' },
  { file: 'src/windows/chat/AppRoot.tsx', spec: '../toy' },
  { file: 'src/windows/chat/AppRoot.tsx', spec: '../room' },
  { file: 'src/windows/chat/ChatWindow.tsx', spec: '../dream/components/DreamAfterglowBanner' },
  { file: 'src/windows/chat/ChatWindow.tsx', spec: '../activity/ActivityWindow' },
  { file: 'src/windows/chat/ChatWindow.tsx', spec: '../dream/DreamWindow' },
  { file: 'src/windows/chat/components/CallSettingsPage.tsx', spec: '../../room/EditorControls' },
  { file: 'src/windows/chat/components/GroupChatPanel.tsx', spec: '../../dream/groupRoundRecovery' },
  { file: 'src/windows/chat/components/Live2DSettingsSection.tsx', spec: '../../room/EditorControls' },
  { file: 'src/windows/chat/components/ParticleBackground.tsx', spec: '../../pet/components/ParticleCanvas' },
  { file: 'src/windows/chat/components/preferences/PreferencesPanel.tsx', spec: '../../../dream/components/DreamBackgroundCropper' },
  { file: 'src/windows/diary-detail/DiaryDetailWindow.tsx', spec: '../chat/components/SubDiary' },
  { file: 'src/windows/dream/DreamWindow.tsx', spec: '../chat/components/UIKit' },
  { file: 'src/windows/dream/components/DreamChatPanel.tsx', spec: '../../chat/chatDisplay' },
  { file: 'src/windows/dream/components/DreamChatPanel.tsx', spec: '../../chat/inlineStyle' },
  { file: 'src/windows/dream/components/DreamHelpPanel.tsx', spec: '../../chat/components/UIKit' },
  { file: 'src/windows/dream/components/DreamPrefsPane.tsx', spec: '../../chat/components/UIKit' },
  { file: 'src/windows/dream/components/DreamReplayTranscript.tsx', spec: '../../chat/chatDisplay' },
  { file: 'src/windows/dream/components/DreamReplayTranscript.tsx', spec: '../../chat/inlineStyle' },
  { file: 'src/windows/dream/components/DreamSceneBlock.tsx', spec: '../../chat/chatDisplay' },
  { file: 'src/windows/dream/components/DreamSceneBlock.tsx', spec: '../../chat/inlineStyle' },
  { file: 'src/windows/pet/PetWindow.tsx', spec: '../chat/components/VoiceMessageBar' },
  { file: 'src/windows/pet/PetWindow.tsx', spec: '../chat/chatDisplay' },
  { file: 'src/windows/pet/PetWindow.tsx', spec: '../chat/inlineStyle' },
  { file: 'src/windows/pet/components/Model3DStage.tsx', spec: '../../room/avatarDirective' },
  { file: 'src/windows/pet/petDialogue.ts', spec: '../room/turnIngest' },
  { file: 'src/windows/presence-nag/PresenceNagWindow.tsx', spec: '../chat/chatDisplay' },
  { file: 'src/windows/presence-nag/PresenceNagWindow.tsx', spec: '../chat/inlineStyle' },
  { file: 'src/windows/room/CallSpeechPresenter.tsx', spec: '../chat/components/VoiceMessageBar' },
  { file: 'src/windows/room/RoomWindow.tsx', spec: '../chat/components/UIKit' },
  { file: 'src/windows/room/VnBubble.tsx', spec: '../chat/chatDisplay' },
  { file: 'src/windows/room/VnBubble.tsx', spec: '../chat/inlineStyle' },
  { file: 'src/windows/room/callSpeechPlan.ts', spec: '../chat/chatDisplay' },
  { file: 'src/windows/room/turnIngest.ts', spec: '../chat/chatDisplay' },
  { file: 'src/windows/toy/components/ToyChatPanel.tsx', spec: '../../chat/chatDisplay' },
  { file: 'src/windows/toy/components/ToyChatPanel.tsx', spec: '../../chat/inlineStyle' },
  { file: 'src/windows/toy/components/ToyRibbon.tsx', spec: '../../chat/components/UIKit' },
];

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

function isWhitelisted(rel, spec) {
  return CROSS_WINDOW_WHITELIST.some((w) => w.file === rel && w.spec === spec);
}

for (const file of files) {
  const rel = toPosix(relative(REPO_ROOT, file));
  if (!rel.startsWith('src/windows/')) continue;
  if (!['.ts', '.tsx'].includes(extname(file))) continue;
  const sourceWindow = rel.split('/')[2];
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const match of line.matchAll(IMPORT_RE)) {
      const spec = match[1];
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
        targetWindow !== sourceWindow &&
        windowNames.has(targetWindow) &&
        !isWhitelisted(rel, spec)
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
    `check:structure OK — ${files.length} source files within ceilings (default ${DEFAULT_LIMIT} lines), no new cross-window imports (${CROSS_WINDOW_WHITELIST.length} baseline exemptions).`,
  );
}
