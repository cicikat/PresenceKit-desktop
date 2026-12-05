import { describe, expect, it } from 'vitest';
import { nextStreamParts, speakerLabelIds, type SpeakerLabelMessage } from './groupChat';

describe('nextStreamParts', () => {
  it('accumulates deltas and splits plain prose like the shared rule', () => {
    const first = nextStreamParts('', 'hello');
    expect(first).toEqual({ text: 'hello', parts: ['hello'] });
    const second = nextStreamParts(first.text, '\nworld');
    expect(second).toEqual({ text: 'hello\nworld', parts: ['hello', 'world'] });
  });

  it('keeps a single empty part while the stream is blank', () => {
    expect(nextStreamParts('', '')).toEqual({ text: '', parts: [''] });
  });

  it('does not split a Markdown block across bubbles mid-stream', () => {
    const out = nextStreamParts('', '# Title\n- a\n- b');
    expect(out.parts).toEqual(['# Title\n- a\n- b']);
  });
});

describe('speakerLabelIds', () => {
  const msg = (id: string, role: SpeakerLabelMessage['role'], speakerId?: string): SpeakerLabelMessage =>
    ({ id, role, speakerId });

  it('labels the first bubble of each speaker run only', () => {
    const ids = speakerLabelIds([
      msg('1', 'assistant', 'a'),
      msg('2', 'assistant', 'a'),
      msg('3', 'assistant', 'b'),
      msg('4', 'assistant', 'b'),
      msg('5', 'assistant', 'a'),
    ]);
    expect([...ids]).toEqual(['1', '3', '5']);
  });

  it('a user message ends the run so the same speaker is labelled again', () => {
    const ids = speakerLabelIds([
      msg('1', 'assistant', 'a'),
      msg('2', 'user'),
      msg('3', 'assistant', 'a'),
    ]);
    expect([...ids]).toEqual(['1', '3']);
  });

  it('system messages get no label and do not break a run', () => {
    const ids = speakerLabelIds([
      msg('1', 'assistant', 'a'),
      msg('2', 'system'),
      msg('3', 'assistant', 'a'),
    ]);
    expect([...ids]).toEqual(['1']);
  });

  it('owner (speaker-less) assistant bubbles form their own run', () => {
    const ids = speakerLabelIds([
      msg('1', 'assistant'),
      msg('2', 'assistant'),
      msg('3', 'assistant', 'a'),
    ]);
    expect([...ids]).toEqual(['1', '3']);
  });
});
