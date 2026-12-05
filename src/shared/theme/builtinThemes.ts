import type { ThemeManifest } from './types';
import { REQUIRED_TOKENS } from './contract';

function defineBuiltinTheme(manifest: ThemeManifest): ThemeManifest {
  const missing = REQUIRED_TOKENS.filter(key => !manifest.tokens[key]);
  if (missing.length > 0) console.warn(`[theme] 内置主题 "${manifest.id}" 缺少必需变量:`, missing);
  return manifest;
}

const shapeTokens = {
  '--radius-xs': '3px',
  '--radius-sm': '5px',
  '--radius-md': '8px',
  '--radius-lg': '12px',
  '--radius-pill': '999px',
  '--border-thin': '1px',
  '--border-regular': '2px',
};

const gameTokens = {
  '--board-light': '#f0d9b5',
  '--board-dark': '#b58863',
  '--board-select': '#f6f669',
  '--board-target-light': '#cdd16f',
  '--board-target-dark': '#aaa23a',
  '--board-coord-light': '#b58863',
  '--board-coord-dark': '#f0d9b5',
  '--goban-bg': '#dcb967',
  '--goban-line': '#8b6914',
  '--stone-black-core': '#555',
  '--stone-black-edge': '#111',
  '--stone-white-core': '#fff',
  '--stone-white-edge': '#ccc',
  '--stone-black-border': '#000',
  '--stone-white-border': '#999',
  '--status-connecting': '#f0b429',
  '--status-error': '#e53e3e',
  '--flower-calm': '#d4a958',
  '--flower-bright': '#d97f3a',
  '--flower-low': '#5b9bd5',
  '--flower-yandere': '#c25a5a',
  '--flower-adrift': '#9a7fc4',
  '--flower-default': '#8a8a8a',
};

const paperDreamTokens = {
  '--dt-bg-1': 'oklch(0.972 0.012 80)',
  '--dt-bg-2': 'oklch(0.945 0.022 310)',
  '--dt-bg-3': 'oklch(0.958 0.018 200)',
  '--dt-surface': 'oklch(1 0 0 / 0.50)',
  '--dt-surface-2': 'oklch(1 0 0 / 0.32)',
  '--dt-surface-deep': 'oklch(0.96 0.012 295 / 0.55)',
  '--dt-ink': 'oklch(0.30 0.018 280)',
  '--dt-ink-2': 'oklch(0.46 0.020 280)',
  '--dt-ink-3': 'oklch(0.62 0.022 280)',
  '--dt-ink-4': 'oklch(0.78 0.020 280)',
  '--dt-flower-daisy': 'oklch(0.86 0.10 80)',
  '--dt-flower-rose': 'oklch(0.82 0.11 18)',
  '--dt-flower-dandelion': 'oklch(0.82 0.10 295)',
  '--dt-flower-bluebell': 'oklch(0.84 0.08 230)',
  '--dt-flower-sun': 'oklch(0.88 0.10 55)',
  '--dt-border': 'oklch(1 0 0 / 0.55)',
  '--dt-border-soft': 'oklch(0.78 0.020 280 / 0.35)',
  '--dt-blur-sm': '8px',
  '--dt-blur-md': '18px',
  '--dt-blur-lg': '34px',
  '--dt-shadow-rest': '0 6px 18px oklch(0.45 0.04 280 / 0.08), 0 1px 0 oklch(1 0 0 / 0.6) inset',
  '--dt-shadow-glow': '0 14px 44px oklch(0.78 0.10 295 / 0.18)',
  '--dt-shadow-bloom': '0 0 32px oklch(0.85 0.10 295 / 0.35)',
  '--dt-glow-warm': '0 0 28px oklch(0.86 0.10 80 / 0.35)',
  '--dt-glow-cool': '0 0 28px oklch(0.84 0.08 230 / 0.35)',
  '--dt-glow-soft': '0 0 28px oklch(0.82 0.10 295 / 0.30)',
  '--dt-glow-glass-bg': 'rgb(255 255 255 / 0.44)',
  '--dt-glow-glass-border': 'rgb(190 210 255 / 0.62)',
  '--dt-glow-glass-shadow': '0 0 18px rgb(156 185 255 / 0.22), inset 0 0 18px rgb(190 210 255 / 0.12)',
  '--dt-glow-glass-sheen': 'rgb(210 230 255 / 0.42)',
  '--dt-glow-glass-blur': '14px',
  '--dt-glow-bubble-bg': 'rgb(234 238 250 / 0.34)',
  '--dt-glow-bubble-border': 'rgb(190 210 255 / 0.76)',
  '--dt-glow-bubble-shadow': '0 0 9px rgb(156 185 255 / 0.16), inset 0 0 14px rgb(190 210 255 / 0.11)',
  '--dt-anim-breath': '6.5s ease-in-out infinite',
  '--dt-anim-drift': '22s linear infinite',
  '--dt-anim-bloom': '1.6s cubic-bezier(0.2, 0.7, 0.2, 1)',
  '--dt-anim-slow': '0.9s cubic-bezier(0.4, 0, 0.2, 1)',
  '--dt-accent-rose': '#e96c6c',
  '--dt-accent-violet': '#b97fe8',
  '--dt-accent-azure': '#7fbfe8',
};

const darkDreamTokens = {
  ...paperDreamTokens,
  '--dt-bg-1': '#171922', '--dt-bg-2': '#222632', '--dt-bg-3': '#292e3b',
  '--dt-surface': 'rgb(34 38 50 / 0.92)', '--dt-surface-2': 'rgb(41 46 59 / 0.90)',
  '--dt-surface-deep': 'rgb(23 25 34 / 0.94)',
  '--dt-ink': '#e3e7ee', '--dt-ink-2': '#bac2d0', '--dt-ink-3': '#a2acbf', '--dt-ink-4': '#8590a4',
  '--dt-border': '#414958', '--dt-border-soft': '#353c49',
  '--dt-shadow-rest': '0 4px 12px rgb(8 10 15 / 0.16)',
  '--dt-shadow-glow': '0 6px 18px rgb(8 10 15 / 0.18)',
  '--dt-shadow-bloom': 'none', '--dt-glow-warm': 'none', '--dt-glow-cool': 'none', '--dt-glow-soft': 'none',
  '--dt-glow-glass-bg': 'rgb(34 38 50 / 0.94)', '--dt-glow-glass-border': '#414958',
  '--dt-glow-glass-shadow': 'none', '--dt-glow-glass-sheen': 'transparent',
  '--dt-glow-bubble-bg': 'rgb(41 46 59 / 0.96)', '--dt-glow-bubble-border': '#414958',
  '--dt-glow-bubble-shadow': 'none',
  '--dt-accent-rose': '#ca9fa8', '--dt-accent-violet': '#a6b3d6', '--dt-accent-azure': '#99b7c9',
};

export const PAPER_THEME: ThemeManifest = defineBuiltinTheme({
  id: 'paper',
  name: '复古信纸',
  author: 'Emerald',
  version: '1.0.0',
  base: 'light',
  tokens: {
    '--paper': '#faf9f6', '--paper-2': '#f5f3ee', '--paper-3': '#eceae2', '--paper-edge': '#dce0d5',
    '--ink': '#353a36', '--ink-2': '#5e6c61', '--ink-3': '#879388', '--ink-4': '#aeb8ad',
    '--forest': '#343e39', '--forest-1': '#2b342f', '--forest-2': '#435147', '--forest-3': '#6f8672', '--forest-line': '#445249',
    '--on-forest': '#f3f5ed', '--on-forest-2': '#a9b8aa',
    '--accent': '#b17c58', '--accent-2': '#97aa90', '--accent-3': '#758e90', '--danger': 'oklch(0.58 0.180 25)',
    '--green-soft': '#e3eadf', '--copper-soft': '#f2e7dc', '--blue-soft': '#e4eceb',
    '--paper-grain-1': 'oklch(0.95 0.02 60 / 0.6)', '--paper-grain-2': 'oklch(0.90 0.03 50 / 0.5)', '--shadow-rgb-mix': 'oklch(0.30 0.04 60 / 0.18)',
    ...shapeTokens,
    ...gameTokens,
    ...paperDreamTokens,
  },
});

export const DARK_THEME: ThemeManifest = defineBuiltinTheme({
  id: 'dark',
  name: '深色护眼',
  author: 'Emerald',
  version: '1.2.0',
  base: 'dark',
  tokens: {
    '--paper': '#171922', '--paper-2': '#222632', '--paper-3': '#292e3b', '--paper-edge': '#383e4d',
    '--ink': '#e3e7ee', '--ink-2': '#bac2d0', '--ink-3': '#a2acbf', '--ink-4': '#8590a4',
    '--forest': '#14171f', '--forest-1': '#292e3b', '--forest-2': '#303747', '--forest-3': '#a6b3d6', '--forest-line': '#353c49',
    '--on-forest': '#e3e7ee', '--on-forest-2': '#bac2d0',
    '--accent': '#a6b3d6', '--accent-2': '#91b5ab', '--accent-3': '#99b7c9', '--danger': 'oklch(0.70 0.180 25)',
    '--green-soft': '#303747', '--copper-soft': '#322f38', '--blue-soft': '#293544',
    '--paper-grain-1': 'transparent', '--paper-grain-2': 'transparent', '--shadow-rgb-mix': 'rgb(8 10 15 / 0.24)',
    ...shapeTokens,
    ...gameTokens,
    '--board-light': '#b7a37f', '--board-dark': '#76583f', '--board-select': '#9b9842',
    '--board-target-light': '#858b50', '--board-target-dark': '#6d692d',
    '--goban-bg': '#8f713e', '--goban-line': '#44320d',
    ...darkDreamTokens,
  },
});

export const BUILTIN_THEMES: ThemeManifest[] = [PAPER_THEME, DARK_THEME];
