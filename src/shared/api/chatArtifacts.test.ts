import { expect, it, vi } from 'vitest';
vi.mock('./authGate', () => ({
  invokeGated: vi.fn().mockResolvedValue(undefined),
  captureRealitySession: async () => ({ generation: 4 }),
  isRealitySessionCurrent: vi.fn().mockResolvedValue(true),
}));
import { invokeGated, isRealitySessionCurrent } from './authGate';
import { downloadChatArtifact, normalizeChatArtifacts, previewChatArtifact, previewChatImage, previewChatMedia } from './chatArtifacts';
import { realityCommands } from './sessionScope';

it('requests validated media with a frozen session and discards late results after switching', async () => {
  const sha256 = 'ab'.repeat(32);
  expect(realityCommands.has('preview_chat_media')).toBe(true);
  await expect(previewChatMedia('../path')).rejects.toThrow('invalid_media_reference');
  expect(invokeGated).not.toHaveBeenCalled();
  vi.mocked(invokeGated).mockResolvedValueOnce('image');
  expect(await previewChatMedia(sha256)).toBe('image');
  expect(invokeGated).toHaveBeenCalledWith('preview_chat_media', { sha256 }, { generation: 4 });
  vi.mocked(isRealitySessionCurrent).mockResolvedValueOnce(false);
  await expect(previewChatMedia(sha256)).rejects.toThrow('session_scope_stale');
});

it('keeps bounded public fields and drops invalid ids', () => {
  expect(normalizeChatArtifacts([
    { id: 'aa'.repeat(16), filename: 'note.md', mime: 'text/markdown', size: 12, previewable: true, download_url: '/chat/artifacts/x', content: 'secret', path: 'C:\\\\abs' },
    { id: 'not-hex', filename: 'bad.txt', mime: 'text/plain', size: 1 },
    { filename: 'missing-id.md' },
  ])).toEqual([{
    id: 'aa'.repeat(16),
    filename: 'note.md',
    mime: 'text/markdown',
    size: 12,
    previewable: true,
    download_url: '/chat/artifacts/x',
    preview_url: undefined,
  }]);
  expect(normalizeChatArtifacts([])).toBeUndefined();
  expect(normalizeChatArtifacts('nope')).toBeUndefined();
});

it('uses gated Tauri commands for download and preview', async () => {
  await downloadChatArtifact('aa'.repeat(16), 'C:\\tmp\\note.md');
  expect(invokeGated).toHaveBeenCalledWith('download_chat_artifact', { artifactId: 'aa'.repeat(16), destPath: 'C:\\tmp\\note.md' });
  vi.mocked(invokeGated).mockResolvedValueOnce('<p>hi</p>');
  expect(await previewChatArtifact('bb'.repeat(16))).toBe('<p>hi</p>');
  expect(invokeGated).toHaveBeenLastCalledWith('preview_chat_artifact', { artifactId: 'bb'.repeat(16) });
});

it('keeps generated image metadata through live and history normalization and uses authenticated image IPC', async () => {
  const image = normalizeChatArtifacts([{id: 'ab'.repeat(16), filename: 'generated.png', mime: 'image/png', size: 4000000, kind: 'image', previewable: true}])![0];
  expect(image.kind).toBe('image');
  vi.mocked(invokeGated).mockResolvedValueOnce('data:image/png;base64,AA==');
  expect(await previewChatImage(image.id)).toBe('data:image/png;base64,AA==');
  expect(invokeGated).toHaveBeenLastCalledWith('preview_chat_image', { artifactId: image.id });
});
