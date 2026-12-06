import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('./authGate', () => ({ invokeGated: vi.fn() }));
vi.mock('../activeCharacter', () => ({ getActiveCharacterInfo: () => ({ id: 'role-1' }) }));
import { invokeGated } from './authGate';
import { addStudioItem, getStudioSpace, readStudioSpaceFile, updateStudioItem } from './studio';
beforeEach(() => vi.resetAllMocks());
it('reads an existing character space without creating one', async () => {
  vi.mocked(invokeGated).mockResolvedValue({ id: 'existing', name: '角色的空间', layout: 'list', revision: 2, items: [] });
  expect(await getStudioSpace('existing')).toMatchObject({ id: 'existing', name: '角色的空间', revision: 2 });
  expect(invokeGated).toHaveBeenCalledExactlyOnceWith('get_studio_space', { spaceId: 'existing', charId: 'role-1' });
});
it('keeps the existing self-reference modification path scoped to the character', async () => {
  vi.mocked(invokeGated).mockResolvedValue({ id: 'item', type: 'self_ref', ref: 'notes/plan.md' });
  await addStudioItem('existing', { type: 'self_ref', ref: 'notes/plan.md', title: '计划' });
  expect(invokeGated).toHaveBeenCalledExactlyOnceWith('add_studio_item', { spaceId: 'existing', charId: 'role-1', payload: { type: 'self_ref', ref: 'notes/plan.md', title: '计划' } });
});
it('preserves revision checks when editing an existing note', async () => {
  vi.mocked(invokeGated).mockResolvedValue({ id: 'note', type: 'note', revision: 4 });
  await updateStudioItem('existing', 'note', { data: { text: '改过的便签' }, expected_revision: 3 });
  expect(invokeGated).toHaveBeenCalledExactlyOnceWith('update_studio_item', { spaceId: 'existing', itemId: 'note', charId: 'role-1', payload: { data: { text: '改过的便签' }, expected_revision: 3 } });
});
it('preserves file items and reads space-owned file content', async () => {
  vi.mocked(invokeGated).mockResolvedValueOnce({
    id: 'existing', name: '文件画布', layout: 'canvas', revision: 3, updated_at: 1765000000,
    items: [{ id: 'f1', type: 'file', ref: '清单.md', title: '', data: { size: 14, chars: 6 }, revision: 1 }],
  });
  const space = await getStudioSpace('existing');
  expect(space?.items).toHaveLength(1);
  expect(space?.items?.[0]).toMatchObject({ id: 'f1', type: 'file', ref: '清单.md', data: { size: 14, chars: 6 } });
  expect(space?.updated_at).toMatch(/^2025-12-/);

  vi.mocked(invokeGated).mockResolvedValueOnce({
    item: { id: 'f1', type: 'file', ref: '清单.md', title: '', data: { size: 14, chars: 6 }, revision: 1 },
    content: '牛奶\n鸡蛋\n', truncated: false, size: 14, chars: 6,
  });
  const file = await readStudioSpaceFile('existing', 'f1');
  expect(file.content).toBe('牛奶\n鸡蛋\n');
  expect(invokeGated).toHaveBeenLastCalledWith('read_studio_space_file', { spaceId: 'existing', itemId: 'f1', charId: 'role-1' });
});
