import type { LayoutManifest } from './types';

// Mirrors the ChatWindow layout: v5 64px ribbon, a 340px open sidebar,
// and the remaining space reserved for the primary content.
export const OBSIDIAN_DEFAULT_LAYOUT: LayoutManifest = {
  id: 'obsidian-default',
  name: 'Obsidian 默认布局',
  author: 'Emerald',
  version: '1.0.0',
  direction: 'row',
  slots: {
    ribbon: { order: 0, size: 64 },
    sidebar: { order: 1, size: 340 },
    main: { order: 2 },
  },
};

export const BUILTIN_LAYOUTS: LayoutManifest[] = [OBSIDIAN_DEFAULT_LAYOUT];
