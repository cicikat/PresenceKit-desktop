import { expect, it, vi } from 'vitest';
import { invokeGated } from './authGate';
import { previewRecall, decideRecall } from './dreamRecall';

vi.mock('./authGate', () => ({ invokeGated: vi.fn() }));

it('requires a preview for the selected character and sends only the matching decision', async () => {
  const item = { dream_id: 'station', char_id: 'artist' };
  vi.mocked(invokeGated).mockResolvedValueOnce({
    char_id: 'artist', status: 'pending', reviewable: true, preview: 'bound',
  });
  const access = await previewRecall(item);
  await expect(decideRecall({ ...item, char_id: 'visitor' }, access)).rejects.toThrow();
  expect(invokeGated).toHaveBeenCalledTimes(1);
  await decideRecall(item, access);
  expect(invokeGated).toHaveBeenLastCalledWith('dream_recall_access', {
    charId: 'artist', dreamId: 'station', enabled: true, preview: 'bound',
  });
  await decideRecall(item, { ...access, status: 'available' });
  expect(invokeGated).toHaveBeenLastCalledWith('dream_recall_access', expect.objectContaining({ enabled: false }));
});
