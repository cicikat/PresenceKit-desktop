import { expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { setModelRouting } from './runtimeSettings';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

it('reads back the shared routing state even if another device has switched again', async () => {
  const backend = vi.mocked(invoke);
  const current = { active_routing: 'phone', profiles: [{ name: 'phone' }] };
  backend.mockResolvedValueOnce({ active_routing: 'desktop' }).mockResolvedValueOnce(current);
  await expect(setModelRouting('desktop')).resolves.toEqual(current);
  expect(backend).toHaveBeenNthCalledWith(1, 'set_model_routing', { activeRouting: 'desktop' });
  expect(backend).toHaveBeenNthCalledWith(2, 'get_model_routing');
});

it('surfaces a rejected profile without assuming it was saved', async () => {
  vi.mocked(invoke).mockRejectedValueOnce(new Error('unknown profile'));
  await expect(setModelRouting('deleted')).rejects.toThrow('unknown profile');
});
