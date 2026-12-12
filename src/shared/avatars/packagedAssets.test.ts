import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import config from '../../../src-tauri/tauri.conf.json';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

beforeEach(() => {
  vi.resetModules();
  invoke.mockReset();
  vi.stubGlobal('FileReader', class {
    result = 'data:image/png;base64,YQ==';
    onload?: () => void;
    readAsDataURL() { this.onload?.(); }
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('keeps release resource access narrow and local, without enabling untrusted scripts', () => {
  const { app: { security } } = config;
  const entries = security.csp.split(';').map((s: string) => s.trim().split(/\s+/));
  const sources = Object.fromEntries(entries.map(([directive, ...values]: string[]) => [directive, values]));
  expect(sources['default-src']).toEqual(["'self'"]);
  expect(sources['script-src']).toEqual(["'self'"]);
  expect(sources['img-src']).toEqual(expect.arrayContaining(['data:', 'blob:']));
  expect(sources['media-src']).toContain('blob:');
  expect(sources['connect-src']).toEqual(expect.arrayContaining(['blob:', 'asset:', 'http://asset.localhost']));
  const local = new Set(["'self'", 'data:', 'blob:', 'ipc:', 'asset:', 'http://ipc.localhost', 'https://ipc.localhost',
    'http://asset.localhost', 'https://asset.localhost']);
  for (const key of ['connect-src', 'media-src', 'img-src']) {
    for (const source of sources[key]) expect(local.has(source), source).toBe(true);
  }
  expect(security.assetProtocol.scope).toEqual([]);
});

it('waits for cold-start paths, preserves unrelated backgrounds and serializes saves', async () => {
  let release!: (url: string) => void;
  const delayed = new Promise<string>(resolve => { release = resolve; });
  const writes: Array<{ her: { path: string } }> = [];
  invoke.mockImplementation(async (cmd: string, args) => {
    if (cmd === 'read_avatars_json') return JSON.stringify({ chat_background: { path: '旧 目录/背景.png' }, you: { visible: true } });
    if (cmd === 'load_avatar') return delayed;
    if (cmd === 'save_avatar') return '新 目录/' + args.role + '.png';
    if (cmd === 'write_avatars_json') writes.push(JSON.parse(args.json));
  });
  const { avatarStore } = await import('./store');
  const read = avatarStore.init();
  const save = avatarStore.setAvatar('you', new Blob());
  const other = avatarStore.setPrivateCover(new Blob());
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('load_avatar', { path: '旧 目录/背景.png' }));
  expect(writes).toHaveLength(0);
  release('data:image/png;base64,YQ==');
  await Promise.all([read, save, other]);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toMatchObject({ chat_background: { path: '旧 目录/背景.png' },
    you: { path: '新 目录/you.png', visible: true }, private_cover: { path: '新 目录/private_cover.png' } });
});

it('does not emit or carry a failed change into later metadata; retry still works', async () => {
  let failed = true;
  const writes: Array<{ her: { path: string } }> = [];
  invoke.mockImplementation(async (cmd: string, args) => {
    if (cmd === 'read_avatars_json') return '{"her":{"path":"old.png"}}';
    if (cmd === 'load_avatar') return 'old photo';
    if (cmd === 'save_avatar') return 'new.png';
    if (cmd === 'write_avatars_json') {
      if (failed) throw new Error('read-only');
      writes.push(JSON.parse(args.json));
    }
  });
  const { avatarStore } = await import('./store');
  await avatarStore.init();
  const onChange = vi.fn();
  avatarStore.subscribe(onChange);
  await expect(avatarStore.setAvatar('her', new Blob())).rejects.toThrow('read-only');
  expect(avatarStore.get().her.dataUrl).toBe('old photo');
  expect(onChange).not.toHaveBeenCalled();
  failed = false;
  await avatarStore.setYouVisible(true);
  expect(writes[0].her.path).toBe('old.png');
  await avatarStore.setAvatar('her', new Blob());
  expect(writes[1].her.path).toBe('new.png');
});

it('never overwrites unreadable metadata and can recover on the next attempt', async () => {
  invoke.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce('{}').mockResolvedValue(undefined);
  const { avatarStore } = await import('./store');
  await expect(avatarStore.setYouVisible(true)).rejects.toThrow('busy');
  expect(invoke).toHaveBeenCalledTimes(1);
  await avatarStore.setYouVisible(true);
  expect(avatarStore.get().you.visible).toBe(true);
});
