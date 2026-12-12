export interface StudioProjectV1 {
  version: 1;
  revision: number;
  entry: string;
  files: Record<string, string>;
}

const MAX_BYTES = 1024 * 1024;
function isFilename(value: string): boolean {
  if (value.length > 192 || Array.from(value).length > 96 || value.normalize('NFC') !== value) return false;
  const match = /^([\p{L}\p{N}_. -]+)\.(?:html?|css|m?js|json)$/iu.exec(value);
  const stem = match?.[1] ?? '';
  return Boolean(match?.[0] === value && stem && !/^[ .]|[ .]$/u.test(stem) && !/^(?:CON|PRN|AUX|NUL|COM\d|LPT\d)$/iu.test(stem.split('.')[0].trimEnd()));
}

export function readStudioProject(raw: unknown, spaceRevision: number): StudioProjectV1 | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const { version, revision, entry, files } = value;
  if (Object.keys(value).length !== 4 || version !== 1 || typeof revision !== 'number' ||
    !Number.isSafeInteger(revision) || revision < 1 || !Number.isSafeInteger(spaceRevision) || revision > spaceRevision ||
    typeof entry !== 'string' || !isFilename(entry) || !/\.html?$/iu.test(entry) ||
    !files || typeof files !== 'object' || Array.isArray(files)) return null;

  const entries = Object.entries(files);
  if (!entries.length || entries.length > 32 || !Object.prototype.hasOwnProperty.call(files, entry)) return null;
  const encoder = new TextEncoder();
  let bytes = 0;
  const normalized: Record<string, string> = Object.create(null);
  const names = new Set<string>();
  for (const [name, body] of entries) {
    const folded = name.toLowerCase();
    if (!isFilename(name) || names.has(folded) || typeof body !== 'string' || body.length > MAX_BYTES - bytes ||
      (name === entry && !body.trim())) return null;
    names.add(folded);
    bytes += encoder.encode(name).byteLength + encoder.encode(body).byteLength;
    if (bytes > MAX_BYTES) return null;
    normalized[name] = body;
  }
  return { version: 1, revision, entry, files: normalized };
}
