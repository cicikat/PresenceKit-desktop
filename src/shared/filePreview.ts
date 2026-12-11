export const kinds = ['image', 'html', 'markdown', 'text', 'pdf', 'model', 'download'] as const;
export type PreviewKind = typeof kinds[number];
export type PreviewDescriptor = {version: 1; kind: PreviewKind};
export type FileHint = {preview_v1?: unknown; mime?: string; filename?: string | null};
export function readDescriptor(raw: unknown): PreviewDescriptor | undefined {
  if (raw == null) return;
  if (typeof raw !== 'object') return {version:1,kind:'download'};
  const d = raw as Record<string, unknown>;
  if (d.version !== 1 || !kinds.includes(d.kind as PreviewKind)) return {version: 1, kind: 'download'};
  return {version: 1, kind: d.kind as PreviewKind};
}
export function fileKind(f: FileHint): PreviewKind {
  const descriptor = readDescriptor(f.preview_v1);
  if (descriptor) return descriptor.kind;
  const mime=(f.mime ?? '').split(';')[0].trim().toLowerCase(), ext=(f.filename ?? '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '';
  if (['image/png','image/jpeg','image/webp'].includes(mime)) return 'image';
  if (mime==='text/html') return 'html';
  if (mime==='application/pdf') return 'pdf';
  if (['model/gltf-binary','model/gltf+json'].includes(mime)) return 'model';
  if (['text/markdown','application/markdown','text/x-markdown'].includes(mime)) return 'markdown';
  if (mime==='text/plain' && ['md','markdown'].includes(ext)) return 'markdown';
  if (mime.startsWith('text/') || ['application/json','application/xml','application/yaml','application/javascript'].includes(mime)) return 'text';
  if (mime && mime!=='application/octet-stream') return 'download';
  if (['html','htm'].includes(ext)) return 'html';
  if (['md','markdown'].includes(ext)) return 'markdown';
  if (['png','jpeg','jpg','webp'].includes(ext)) return 'image';
  if (ext==='pdf') return 'pdf';
  if (['glb','gltf'].includes(ext)) return 'model';
  if (/^(txt|csv|tsv|log|py|js|mjs|ts|tsx|jsx|json|jsonl|yaml|yml|toml|ini|css|xml|sql|sh|ps1|rst|cfg|conf|c|h|cpp|hpp|rs|go|java|rb|php|r|lua)$/.test(ext)) return 'text';
  return 'download';
}
export type TextMode='html'|'markdown'|'text';
export const textMode=(k: PreviewKind): k is TextMode => k==='html'||k==='markdown'||k==='text';
export type TextPreview = {filename:string; kind:TextMode; content:string; themeFontSize?:number};
export function pageCursor(offset:number, text:string, next?:number | null): number {
  const expected = offset + Array.from(text).length;
  if (!text || !Number.isSafeInteger(expected) || (next != null && next!==expected)) throw new Error('invalid_preview_cursor');
  return next ?? expected;
}
