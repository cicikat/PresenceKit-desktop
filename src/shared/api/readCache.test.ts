import { expect, it, vi } from 'vitest';
import { ReadCache } from './readCache';
it('deduplicates overlapping readers, reuses fresh data and revalidates after TTL', async () => {
 let now = 0; const cache = new ReadCache<string>(() => now); const load = vi.fn(async () => 'first');
 const a = cache.read(load, 60); const b = cache.read(load, 60); expect(a).toBe(b); await a;
 await cache.read(load, 60); expect(load).toHaveBeenCalledTimes(1); now = 61; await cache.read(load, 60);
 expect(load).toHaveBeenCalledTimes(2); expect(cache.get()).toEqual({ data: 'first', loading: false, error: false });
});
it('drops late results across role/config invalidation without losing a newer request', async () => {
 const cache = new ReadCache<string>(); let resolve!: (value: string) => void;
 const old = cache.read(() => new Promise<string>(done => { resolve = done; }), 60); await Promise.resolve();
 cache.invalidate(); const current = cache.read(async () => 'new identity', 60); resolve('old identity'); await old; await current;
 expect(cache.get().data).toBe('new identity');
});
it('keeps existing data on refresh failure and allows explicit retry', async () => {
 const cache = new ReadCache<string>(); await cache.read(async () => 'cached', 60);
 await cache.read(async () => { throw Error('offline'); }, 60, true);
 expect(cache.get()).toEqual({ data: 'cached', loading: false, error: true });
 await cache.read(async () => 'updated', 60, true); expect(cache.get()).toEqual({ data: 'updated', loading: false, error: false });
});
