import { expect, it, vi } from 'vitest';
import { invokeGated } from './authGate';
import { improvRequest, improvSettings, readPreview } from './rpgImprov';

vi.mock('./authGate', () => ({ invokeGated: vi.fn() }));
const id = 'improv_' + 'a'.repeat(32);
const preview = { id, version: 1, title: 'Snow', summary: 'A missing climber' };

it('validates generation parameters before sending', () => {
  expect(improvSettings(' Snow ', 'normal', 60, ' ghosts， magic ')).toEqual({
    op: 'generate', theme: 'Snow', difficulty: 'normal', minutes: 60, exclude: ['ghosts', 'magic'],
  });
  expect(improvSettings(' ', 'normal', 60, '')).toBeNull();
  expect(improvSettings('Snow', 'normal', 5, '')).toBeNull();
  expect(improvSettings('Snow', 'normal', 30, 'x,'.repeat(21))).toBeNull();
  expect(improvSettings('Snow', 'normal', 30, 'x'.repeat(41))).toBeNull();
});

it('only projects public preview fields from the current version', () => {
  expect(readPreview({ ...preview, culprit: 'private', clues: ['private'] })).toEqual(preview);
  expect(() => readPreview({ ...preview, version: 2 })).toThrow();
  expect(() => readPreview({ ...preview, id: 'existing' })).toThrow();
});

it('requires an explicit module listing and a matching saved ID', async () => {
  vi.mocked(invokeGated).mockResolvedValueOnce({ ok: true, dream_id: 'old' })
    .mockResolvedValueOnce({ ok: true, preview });
  await expect(improvRequest({ op: 'list' })).rejects.toThrow();
  await expect(improvRequest({ op: 'confirm', id: 'improv_' + 'b'.repeat(32) })).rejects.toThrow();
});
