import { expect, it } from 'vitest';
import { locate, passages, sendKey } from './dreamReader';
import type { DreamMessage } from '../../shared/api/dream-types';

const owner: DreamMessage = { id: '1', role: 'user', text: 'Where?' };
const streaming: DreamMessage = { id: '2', role: 'her', text: 'Rain. Here.' };
const final: DreamMessage = { ...streaming, segments: [
  { type: 'env', text: 'Rain.' }, { type: 'say', text: 'Here.' },
] };

it('keeps canonical speech separate from narration without guessing punctuation', () => {
  const older = passages('one', [owner, streaming]);
  expect(older[1].text).toBe('Rain. Here.');
  const current = passages('one', [owner, streaming, final, final]);
  expect(current.map(p => p.role)).toEqual(['user', 'narrator', 'her']);
  expect(current[locate(current, older[1])].text).toBe('Rain.');
  expect(current[locate(current, null)].text).toBe('Rain.');
});

it('holds a past passage across new messages but drops a previous session bookmark', () => {
  const pages = passages('two', [owner, final, { ...owner, id: '3' }]);
  expect(locate(pages, pages[1])).toBe(1);
  expect(locate(pages, { ...pages[1], session: 'one' })).toBe(3);
  expect(locate(passages('two', [owner, streaming]), pages[2])).toBe(1);
  expect(locate([], pages[2])).toBe(-1);
});

it('keeps IME, line break and repeat events out of the send path', () => {
  const enter = {key: 'Enter', isComposing: false, keyCode: 13, repeat: false, shiftKey: false};
  expect(sendKey(enter)).toBe(true);
  for (const extra of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }, { shiftKey: true }]) {
    expect(sendKey({...enter, ...extra})).toBe(false);
  }
});
