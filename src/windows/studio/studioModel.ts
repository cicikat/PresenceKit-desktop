import type { StudioItem } from '../../shared/api/studio';

/** Pure display helpers for Muse Studio items (kept side-effect free so
 * they can be unit tested without Tauri / DOM). */

export function noteText(item: StudioItem): string {
  const text = item.data?.text;
  return typeof text === 'string' ? text : '';
}

export function widgetKind(item: StudioItem): 'html_artifact' | 'structured' | null {
  if (item.type !== 'widget') return null;
  const kind = item.data?.kind;
  return kind === 'html_artifact' || kind === 'structured' ? kind : null;
}

export function widgetArtifactId(item: StudioItem): string | null {
  if (widgetKind(item) !== 'html_artifact') return null;
  const id = item.data?.artifact_id;
  return typeof id === 'string' && id ? id : null;
}

export interface ChecklistEntry {
  text: string;
  done: boolean;
}

/** A structured value counts as a checklist when it is a non-empty array of
 * objects that each carry a text string (done coerced to boolean). */
export function asChecklist(value: unknown): ChecklistEntry[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const entries: ChecklistEntry[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return null;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.text !== 'string') return null;
    entries.push({ text: rec.text, done: rec.done === true });
  }
  return entries;
}

export function toggleChecklistEntry(value: unknown, index: number): unknown {
  const list = asChecklist(value);
  if (!list || index < 0 || index >= list.length) return value;
  return list.map((entry, i) => (i === index ? { ...entry, done: !entry.done } : entry));
}

export interface SimpleTable {
  columns: string[];
  rows: string[][];
}

/** A structured value counts as a table when it is {columns, rows} with
 * string columns, or a non-empty array of flat records. */
export function asTable(value: unknown): SimpleTable | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const rec = value as Record<string, unknown>;
    if (Array.isArray(rec.columns) && Array.isArray(rec.rows) && rec.columns.every(c => typeof c === 'string')) {
      return {
        columns: rec.columns as string[],
        rows: (rec.rows as unknown[]).map(row =>
          Array.isArray(row) ? row.map(cell => (cell == null ? '' : String(cell))) : [String(row ?? '')],
        ),
      };
    }
    return null;
  }
  if (Array.isArray(value) && value.length > 0 && value.every(e => e && typeof e === 'object' && !Array.isArray(e))) {
    const records = value as Array<Record<string, unknown>>;
    const columns: string[] = [];
    for (const rec of records) {
      for (const key of Object.keys(rec)) if (!columns.includes(key)) columns.push(key);
    }
    if (columns.length === 0) return null;
    return {
      columns,
      rows: records.map(rec => columns.map(col => {
        const cell = rec[col];
        return cell == null ? '' : typeof cell === 'object' ? JSON.stringify(cell) : String(cell);
      })),
    };
  }
  return null;
}

export interface FileMetadata {
  sizeBytes: number | null;
  chars: number | null;
}

export function fileExtension(item: StudioItem): string {
  if (item.type !== 'file') return '';
  const name = (item.ref ?? '').trim();
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1).toUpperCase();
}

export function fileMetadata(item: StudioItem): FileMetadata {
  if (item.type !== 'file' || !item.data) return { sizeBytes: null, chars: null };
  const rawSize = item.data.size;
  const rawChars = item.data.chars;
  return {
    sizeBytes: typeof rawSize === 'number' && Number.isFinite(rawSize) && rawSize >= 0 ? rawSize : null,
    chars: typeof rawChars === 'number' && Number.isFinite(rawChars) && rawChars >= 0 ? rawChars : null,
  };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isHtmlFileName(filename: string | null | undefined): boolean {
  const lower = (filename ?? '').trim().toLowerCase();
  return lower.endsWith('.html') || lower.endsWith('.htm');
}

const CODE_FILE_EXTENSIONS = new Set([
  '.json', '.yaml', '.yml', '.toml', '.csv', '.css', '.xml', '.ini', '.cfg', '.conf',
  '.py', '.js', '.ts', '.sh', '.c', '.h', '.cpp', '.hpp', '.rs', '.go', '.java',
  '.rb', '.php', '.sql', '.r', '.lua',
]);

/** Prose/Markdown files render as formatted Markdown by default; code/config files stay verbatim monospace. */
export function isProsePreviewFile(filename: string | null | undefined): boolean {
  const lower = (filename ?? '').trim().toLowerCase();
  if (!lower || isHtmlFileName(lower)) return false;
  const dot = lower.lastIndexOf('.');
  if (dot <= 0) return true;
  return !CODE_FILE_EXTENSIONS.has(lower.slice(dot));
}

export function isTextArtifactMime(mime: string | null | undefined): boolean {
  const lower = (mime ?? '').trim().toLowerCase();
  return (lower.startsWith('text/') && !lower.includes('html')) || lower === 'application/markdown';
}

/** Fallback card title for an item before any localized label is applied. */
export function itemFallbackTitle(item: StudioItem): string {
  if (item.title) return item.title;
  switch (item.type) {
    case 'note': {
      const firstLine = noteText(item).split('\n').map(line => line.trim()).find(Boolean);
      return firstLine ? firstLine.slice(0, 40) : '';
    }
    case 'self_ref':
    case 'artifact_ref': {
      const ref = item.ref ?? '';
      const base = ref.split('/').pop() ?? ref;
      return base || ref;
    }
    case 'file':
    case 'diary_ref':
      return item.ref ?? '';
    case 'widget':
      return widgetKind(item) === 'html_artifact' ? (widgetArtifactId(item) ?? '') : '';
    default:
      return '';
  }
}
