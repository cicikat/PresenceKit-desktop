import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('./authGate', () => ({ invokeGated: vi.fn() }));
vi.mock('../activeCharacter', () => ({ getActiveCharacterInfo: () => ({ id: 'role-1' }) }));
import { invokeGated } from './authGate';
import { addStudioItem, getStudioSpace, updateStudioItem } from './studio';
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
