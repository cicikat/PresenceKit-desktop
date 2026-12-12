import { afterEach, expect, it, vi } from 'vitest';
import { appStyle } from './appStyle';

afterEach(() => { vi.unstubAllGlobals(); });

it('applies the current Tauri style nonce only to application style elements', () => {
  const createElement = vi.fn(() => ({ nonce: '' }));
  let nonce = 'fixture';
  vi.stubGlobal('document', { createElement, getElementById: (id: string) => id === 'presence-bootstrap' ? { nonce } : null });
  expect(appStyle().nonce).toBe('fixture');
  nonce = 'another-document';
  expect(appStyle().nonce).toBe('another-document');
  nonce = '';
  expect(appStyle().nonce).toBe('');
  expect(createElement.mock.calls).toEqual([['style'], ['style'], ['style']]);
});
