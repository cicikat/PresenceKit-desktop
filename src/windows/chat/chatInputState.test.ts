import { expect, it, vi } from 'vitest';
import { ChatInputState } from './chatInputState';
it('shares the latest draft with send and voice without notifying on unchanged text', () => {
 const draft = new ChatInputState(); const changed = vi.fn(); const off = draft.subscribe(changed);
 draft.set('你好'); draft.set(previous => previous + ' 语音');
 expect(draft.get()).toBe('你好 语音'); draft.set('你好 语音'); expect(changed).toHaveBeenCalledTimes(2);
 draft.set(''); expect(draft.get()).toBe(''); off(); draft.set('下一句'); expect(changed).toHaveBeenCalledTimes(3);
});
