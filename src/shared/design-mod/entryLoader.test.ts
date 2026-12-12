import { afterEach, expect, it, vi } from 'vitest';
import { packagedEntryPath } from './entryLoader';

afterEach(() => { vi.unstubAllGlobals(); });

it('requires the installed entry to match the immutable bundled source', async () => {
  const read = vi.fn(async () => new Response('export function activate() {}\n'));
  vi.stubGlobal('fetch', read);
  expect(await packagedEntryPath('koke-niwa', 'surfaces/halo.js', 'export function activate() {}\r\n'))
    .toBe('/design-mods/koke-niwa/surfaces/halo.js');
  await expect(packagedEntryPath('koke-niwa', 'entry.js', 'foreign')).rejects.toThrow(/package/);
});

it('rejects external URLs, traversal, escapes and non-modules before requesting any code', async () => {
  const read = vi.fn();
  vi.stubGlobal('fetch', read);
  for (const file of ['//example.invalid/entry.js', '../entry.js', '%2e%2e/entry.js', 'a\\entry.js', 'entry.js?x', 'entry.html']) {
    await expect(packagedEntryPath('test', file, '')).rejects.toThrow();
  }
  await expect(packagedEntryPath('../test', 'entry.js', '')).rejects.toThrow();
  expect(read).not.toHaveBeenCalled();
});
