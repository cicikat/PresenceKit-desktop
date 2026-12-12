export type StudioViewSize = 1 | 2 | 3;
export type StudioViewTheme = 'paper' | 'night' | 'forest' | 'rose';
export type StudioViewPreview = 'title' | 'excerpt' | 'full';

interface StudioViewPlacement {
  item_id: string;
  preview: StudioViewPreview;
  span: StudioViewSize;
}
export interface StudioViewV1 {
  version: 1;
  revision: number;
  title: string;
  theme: StudioViewTheme;
  columns: StudioViewSize;
  sections: { title: string; items: StudioViewPlacement[] }[];
  accent?: string;
  background?: string;
  foreground?: string;
}

function record(value: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return Object.keys(value).every(key => keys.includes(key)) ? value as Record<string, unknown> : null;
}
function size(value: unknown): value is StudioViewSize {
  return value === 1 || value === 2 || value === 3;
}
function title(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 160 || /[\u0000-\u001f\u007f]/u.test(value)) return null;
  const trimmed = value.trim();
  return trimmed && Array.from(trimmed).length <= 80 ? trimmed : null;
}
function color(value: unknown): value is string {
  return typeof value === 'string' && value.length === 7 && /^#[0-9a-f]{6}$/i.test(value);
}

// A layout can reference only normalized items from this exact detail response.
export function readStudioView(value: unknown, spaceRevision: number, itemIds: readonly string[]): StudioViewV1 | null {
  const rec = record(value, ['version', 'revision', 'title', 'theme', 'columns', 'sections', 'accent', 'background', 'foreground']);
  if (!rec || rec.version !== 1) return null;
  const { revision, theme, columns, sections, accent, background, foreground } = rec;
  const name = title(rec.title);
  if (!name || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1 ||
      !Number.isSafeInteger(spaceRevision) || revision > spaceRevision || !size(columns) ||
      (theme !== 'paper' && theme !== 'night' && theme !== 'forest' && theme !== 'rose') ||
      !Array.isArray(sections) || !sections.length || sections.length > 12 ||
      (accent !== undefined && !color(accent)) ||
      ((background !== undefined || foreground !== undefined) && (!color(background) || !color(foreground)))) return null;

  const visible = new Set(itemIds);
  if (visible.size !== itemIds.length) return null;
  const used = new Set<string>();
  const checked: StudioViewV1['sections'] = [];
  for (const entry of sections) {
    const section = record(entry, ['title', 'items']);
    const label = title(section?.title);
    if (!label || !Array.isArray(section?.items) || !section.items.length || section.items.length > 60 - used.size) return null;
    const placements: StudioViewPlacement[] = [];
    for (const value of section.items) {
      const placement = record(value, ['item_id', 'preview', 'span']);
      if (!placement) return null;
      const { item_id, preview, span } = placement;
      if (typeof item_id !== 'string' || !visible.has(item_id) || used.has(item_id) || !size(span) || span > columns ||
          (preview !== 'title' && preview !== 'excerpt' && preview !== 'full')) return null;
      used.add(item_id);
      placements.push({ item_id, preview, span });
    }
    checked.push({ title: label, items: placements });
  }

  return {
    version: 1, revision, title: name, theme, columns, sections: checked,
    ...(color(accent) ? { accent: accent.toUpperCase() } : {}),
    ...(color(background) && color(foreground) ? { background: background.toUpperCase(), foreground: foreground.toUpperCase() } : {}),
  };
}
