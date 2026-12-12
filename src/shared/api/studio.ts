import { readStudioView, type StudioViewV1 } from './studioView';
import { readStudioProject, type StudioProjectV1 } from './studioProject';
import {readDescriptor} from '../filePreview';
import { invokeGated } from './authGate';
import { getActiveCharacterInfo } from '../activeCharacter';

/** Muse Studio contracts (backend docs/contracts/three-repo/
 * desktop-v5-studio-and-capabilities.md). All calls go through the Tauri
 * commands in src-tauri/src/commands/studio.rs; char_id always pins the
 * currently active character, matching the diary presenter pattern. */

export type StudioLayout = 'canvas' | 'grid' | 'list';
export type StudioItemType = 'artifact_ref' | 'self_ref' | 'diary_ref' | 'note' | 'widget' | 'file';

export interface StudioSpace {
  id: string;
  name: string;
  layout: StudioLayout;
  revision: number;
  created_at: string;
  updated_at: string;
  item_count: number;
  items?: StudioItem[];
  view_v1?: StudioViewV1;
  view_project_v1?: StudioProjectV1;
}

export interface StudioItem {
  id: string;
  type: StudioItemType;
  ref: string | null;
  title: string | null;
  data: Record<string, unknown> | null;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface StudioLibraryArtifact {
  preview_v1?: import('../filePreview').PreviewDescriptor;
  id: string;
  filename: string;
  mime: string;
  size: number;
  previewable: boolean;
  preview_url?: string;
  download_url?: string;
  created_at: string;
  updated_at: string;
  revision: number;
}

export interface StudioSelfItemEntry {
  path: string;
  kind: string;
  size: number;
  previewable: boolean;
}

export interface StudioLibrary {
  artifacts: StudioLibraryArtifact[];
  self_items: StudioSelfItemEntry[];
}

export interface StudioSelfItemContent {
  next_offset?: number;
  path: string;
  content: string;
  truncated: boolean;
  size: number;
  revision: number;
}

function charArgs(): { charId?: string } {
  const id = getActiveCharacterInfo().id;
  return id ? { charId: id } : {};
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

function normalizeTimestamp(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return new Date(raw * 1000).toISOString();
  }
  return '';
}

function normalizeSpace(raw: unknown, isDetail = false): StudioSpace | null {
  const rec = asRecord(raw);
  const id = typeof rec.id === 'string' ? rec.id : '';
  if (!id) return null;
  const layout = rec.layout === 'grid' || rec.layout === 'list' ? rec.layout : 'canvas';
  const items = Array.isArray(rec.items)
    ? rec.items.map(normalizeItem).filter((item): item is StudioItem => item !== null)
    : undefined;
  const view = isDetail && items && typeof rec.revision === 'number'
    ? readStudioView(rec.view_v1, rec.revision, items.map(item => item.id)) : null;
  const candidate = isDetail && items && typeof rec.revision === 'number'
    ? readStudioProject(rec.view_project_v1, rec.revision) : null;
  const visibleFiles = candidate ? new Set(items?.filter(item => item.type === 'file').map(item => item.ref)) : null;
  const project = candidate && Object.keys(candidate.files).every(filename => visibleFiles?.has(filename)) ? candidate : null;
  return {
    id,
    name: typeof rec.name === 'string' ? rec.name : '',
    layout,
    revision: Number(rec.revision) || 0,
    created_at: normalizeTimestamp(rec.created_at),
    updated_at: normalizeTimestamp(rec.updated_at),
    item_count: Number(rec.item_count) || (items ? items.length : 0),
    ...(items ? { items } : {}),
    ...(view ? { view_v1: view } : {}),
    ...(project ? { view_project_v1: project } : {}),
  };
}

const STUDIO_ITEM_TYPES = new Set<StudioItemType>(['artifact_ref', 'self_ref', 'diary_ref', 'note', 'widget', 'file']);

function normalizeItem(raw: unknown): StudioItem | null {
  const rec = asRecord(raw);
  const id = typeof rec.id === 'string' ? rec.id : '';
  const type = rec.type;
  if (!id || typeof type !== 'string' || !STUDIO_ITEM_TYPES.has(type as StudioItemType)) return null;
  return {
    id,
    type: type as StudioItemType,
    ref: typeof rec.ref === 'string' ? rec.ref : null,
    title: typeof rec.title === 'string' ? rec.title : null,
    data: rec.data && typeof rec.data === 'object' ? (rec.data as Record<string, unknown>) : null,
    revision: Number(rec.revision) || 0,
    created_at: normalizeTimestamp(rec.created_at),
    updated_at: normalizeTimestamp(rec.updated_at),
  };
}

export async function listStudioSpaces(): Promise<StudioSpace[]> {
  const raw = asRecord(await invokeGated<unknown>('list_studio_spaces', charArgs()));
  const list = Array.isArray(raw.spaces) ? raw.spaces : [];
  return list.map(entry => normalizeSpace(entry)).filter((space): space is StudioSpace => space !== null);
}

export async function getStudioSpace(spaceId: string): Promise<StudioSpace | null> {
  const raw = await invokeGated<unknown>('get_studio_space', { spaceId, ...charArgs() });
  const space = normalizeSpace(asRecord(raw).space ?? raw, true);
  return space?.id === spaceId ? space : null;
}

export async function deleteStudioSpace(spaceId: string): Promise<void> {
  await invokeGated<unknown>('delete_studio_space', { spaceId, ...charArgs() });
}

export interface NewStudioItem {
  type: StudioItemType;
  ref?: string;
  title?: string;
  data?: Record<string, unknown>;
}

export async function addStudioItem(spaceId: string, item: NewStudioItem): Promise<StudioItem | null> {
  const raw = await invokeGated<unknown>('add_studio_item', { spaceId, payload: item, ...charArgs() });
  return normalizeItem(asRecord(raw).item ?? raw);
}

export async function updateStudioItem(
  spaceId: string,
  itemId: string,
  patch: { title?: string; data?: Record<string, unknown>; expected_revision?: number },
): Promise<StudioItem | null> {
  const raw = await invokeGated<unknown>('update_studio_item', { spaceId, itemId, payload: patch, ...charArgs() });
  return normalizeItem(asRecord(raw).item ?? raw);
}

export async function deleteStudioItem(spaceId: string, itemId: string): Promise<void> {
  await invokeGated<unknown>('delete_studio_item', { spaceId, itemId, ...charArgs() });
}

export async function loadStudioLibrary(limit = 50): Promise<StudioLibrary> {
  const raw = asRecord(await invokeGated<unknown>('load_studio_library', { limit, ...charArgs() }));
  const artifacts = (Array.isArray(raw.artifacts) ? raw.artifacts : []).map(entry => {
    const rec = asRecord(entry);
    return {
      id: typeof rec.id === 'string' ? rec.id : '',
      filename: typeof rec.filename === 'string' ? rec.filename : '',
      mime: typeof rec.mime === 'string' ? rec.mime : 'application/octet-stream',
      size: Number(rec.size) || 0,
      ...(rec.preview_v1 != null ? {preview_v1: readDescriptor(rec.preview_v1)} : {}),
      previewable: rec.previewable === true,
      preview_url: typeof rec.preview_url === 'string' ? rec.preview_url : undefined,
      download_url: typeof rec.download_url === 'string' ? rec.download_url : undefined,
      created_at: typeof rec.created_at === 'string' ? rec.created_at : '',
      updated_at: typeof rec.updated_at === 'string' ? rec.updated_at : '',
      revision: Number(rec.revision) || 0,
    } as StudioLibraryArtifact;
  }).filter(artifact => artifact.id);
  const selfItems = (Array.isArray(raw.self_items) ? raw.self_items : []).map(entry => {
    const rec = asRecord(entry);
    return {
      path: typeof rec.path === 'string' ? rec.path : '',
      kind: typeof rec.kind === 'string' ? rec.kind : '',
      size: Number(rec.size) || 0,
      previewable: rec.previewable === true,
    } as StudioSelfItemEntry;
  }).filter(entry => entry.path);
  return { artifacts, self_items: selfItems };
}

export async function loadStudioSelfItem(path: string, offset = 0): Promise<StudioSelfItemContent> {
  const raw = asRecord(await invokeGated<unknown>('load_studio_self_item', { path, ...(offset>0?{offset}:{}), ...charArgs() }));
  return {
    path: typeof raw.path === 'string' ? raw.path : path,
    ...(typeof raw.next_offset==='number' && Number.isSafeInteger(raw.next_offset) && raw.next_offset>offset ? {next_offset:raw.next_offset}:{}),
    content: typeof raw.content === 'string' ? raw.content : '',
    truncated: raw.truncated === true,
    size: Number(raw.size) || 0,
    revision: Number(raw.revision) || 0,
  };
}

export interface StudioSpaceFileContent {
  next_offset?: number;
  item: StudioItem | null;
  content: string;
  truncated: boolean;
  size: number;
  chars: number;
}

export function saveStudioFileOriginal(spaceId:string,itemId:string):Promise<boolean> {
  return invokeGated<boolean>('save_studio_file_original',{spaceId,itemId,...charArgs()});
}

export async function readStudioSpaceFile(
  spaceId: string,
  itemId: string,
  offset = 0,
): Promise<StudioSpaceFileContent> {
  const raw = asRecord(await invokeGated<unknown>('read_studio_space_file', {
    spaceId,
    itemId,
    ...(offset > 0 ? { offset } : {}),
    ...charArgs(),
  }));
  return {
    item: normalizeItem(raw.item),
    ...(typeof raw.next_offset === 'number' ? { next_offset: raw.next_offset } : {}),
    content: typeof raw.content === 'string' ? raw.content : '',
    truncated: raw.truncated === true,
    size: Number(raw.size) || 0,
    chars: Number(raw.chars) || 0,
  };
}

/** True when the error string carries the backend's 409 revision_conflict. */
export function isStudioRevisionConflict(error: unknown): boolean {
  return String(error).includes('409');
}
