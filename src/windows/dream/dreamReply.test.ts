import { expect, it } from 'vitest';
import { normalizeDreamArchiveDetail } from '../../shared/api/dream-replay';
import { dreamReply } from './dreamReply';
import { mapArchiveMessages } from './replaySelection';
import { passages } from './dreamReader';

it('uses the stored projection once and keeps the original even on a segment fallback', () => {
  const detail = normalizeDreamArchiveDetail({
    dream_id: 'cast', char_id: 'c', metadata: { dream_id: 'cast' },
    messages: [
      { role: 'user', content: 'hello', display_content: 'bad' },
      { role: 'assistant', content: '{{char}}!', display_content: 'Luna!!', segment_parse_fallback: true },
    ],
  })!;
  const replay = () => mapArchiveMessages('cast', detail.messages);
  expect(replay()[0].text).toBe('hello');
  expect(replay()[1]).toMatchObject({ originalText: '{{char}}!', text: 'Luna!!', segmentedContent: 'Luna!!' });
  expect(passages('cast', replay())[1].text).toBe('Luna!!');
});

it('preserves access to the original and skipped rule when display removes all text', () => {
  const warning = { index: 2, stage: 'context', reason: 'matches' } as const;
  const msg = dreamReply('turn', { reply: '', original_reply: 'hello', transform_warnings: [warning] });
  expect(msg).toMatchObject({ text: '', originalText: 'hello', transformWarnings: [warning] });
  expect(passages('cast', [msg])).toHaveLength(1);
});
