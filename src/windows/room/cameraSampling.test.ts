import { afterEach, expect, it, vi } from 'vitest';
import { startSerialSamples, withCameraPoll } from './cameraSampling';

afterEach(() => vi.useRealTimers());
it('waits for slow inference and a full cooldown before taking the next live sample', async () => {
  vi.useFakeTimers();
  let settle!: (value: {status: string}) => void;
  const sample = vi.fn(() => new Promise<{status: string}>(resolve => { settle = resolve; }));
  const stop = startSerialSamples(sample);
  await vi.advanceTimersByTimeAsync(21_000);
  expect(sample).toHaveBeenCalledTimes(1);
  settle({status: 'ready'});
  await vi.advanceTimersByTimeAsync(3_999);
  expect(sample).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(sample).toHaveBeenCalledTimes(2);
  stop(); settle({status: 'ready'});
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sample).toHaveBeenCalledTimes(2);
});
it('backs off busy, timeout, model and transport failures, caps hints and recovers', async () => {
  vi.useFakeTimers();
  const sample = vi.fn().mockResolvedValueOnce({status:'busy'}).mockResolvedValueOnce({status:'timeout'})
    .mockRejectedValueOnce(new Error('transport')).mockResolvedValueOnce({status:'failed',retry_after_seconds:9999})
    .mockResolvedValue({status:'ready'});
  const stop = startSerialSamples(sample);
  for (const [i, delay] of [8000,16000,32000,60000,4000].entries()) {
    await vi.advanceTimersByTimeAsync(delay - 1); expect(sample).toHaveBeenCalledTimes(i+1);
    await vi.advanceTimersByTimeAsync(1); expect(sample).toHaveBeenCalledTimes(i+2);
  }
  stop();
});
it('does not let the chat and room camera claim at the same time', async () => {
  let release!: () => void;
  const first = withCameraPoll(() => new Promise<void>(r => { release = r; }));
  const other = vi.fn(async () => {});
  await withCameraPoll(other); expect(other).not.toHaveBeenCalled();
  release(); await first;
  await withCameraPoll(other); expect(other).toHaveBeenCalledOnce();
});
