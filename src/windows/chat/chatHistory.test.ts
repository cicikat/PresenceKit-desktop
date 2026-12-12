import { expect, it } from 'vitest';
import { historyUserPart, historyAssistantParts, historyReplyTo, historyVisibleText } from './chatHistory';

it('restores image-only turns and captions without accepting paths or missing media', () => {
  const image = { kind: 'image', sha256: 'af'.repeat(32), availability: 'available', filename: 'paste.png', url: 'private' };
  const entry = { time: '12:00', user: '', assistant: '', media_refs: [image, { ...image, sha256: '../x' },
    { ...image, availability: 'unavailable' }, { ...image, sha256: 'ef'.repeat(32) }] };
  expect(historyUserPart(entry)).toEqual({ text: '', images: [
    { sha256: image.sha256, filename: 'paste.png' }, { sha256: 'ef'.repeat(32), filename: 'paste.png' },
  ] });
  expect(historyUserPart({ ...entry, user: 'caption' })?.text).toBe('caption');
  expect(historyUserPart({ ...entry, media_refs: [] })).toBeUndefined();
  expect(historyUserPart({ ...entry, media_refs: [{ ...image, kind: 'file', filename: 'a.pdf' }] })?.text).toBe('📎 a.pdf');
});

const artifact = { id: 'aa'.repeat(16), filename: 'report.html', mime: 'text/html', size: 12, previewable: true };

it('restores historical files only on the first displayed segment', () => {
  const parts = historyAssistantParts({ time: '12:00', user: '', assistant: 'raw', assistant_display_text: 'one\ntwo', artifacts: [artifact] });
  expect(parts.map(p => p.text)).toEqual(['one', 'two']);
  expect(parts[0].artifacts?.[0]).toMatchObject(artifact);
  expect(parts[1].artifacts).toBeUndefined();
});

it('restores file-only turns, including after a serialized history round trip', () => {
  const entry = JSON.parse(JSON.stringify({ time: '12:00', user: '', assistant: '', turn_id: 'turn', artifacts: [artifact] }));
  expect(historyAssistantParts(entry)).toHaveLength(1);
  expect(historyAssistantParts(entry)[0]).toMatchObject({ text: '', artifacts: [artifact] });
});

it('keeps legacy text and ignores invalid sidecars without empty bubbles', () => {
  expect(historyAssistantParts({ time: '12:00', user: '', assistant: 'old reply' })).toEqual([{ text: 'old reply', artifacts: undefined }]);
  expect(historyAssistantParts({ time: '12:00', user: '', assistant: '', artifacts: [{ ...artifact, id: 'invalid' }] })).toEqual([]);
});

it('hides only a terminal writer footer and keeps ordinary body quotes', () => {
  expect(historyVisibleText('我觉得你好像有点不一样了\n> speaker:user turn_id:fixture-user-turn')).toBe('我觉得你好像有点不一样了');
  expect(historyVisibleText('body\n> speaker:user turn_id:inside\nmore')).toBe('body\n> speaker:user turn_id:inside\nmore');
  expect(historyVisibleText('explain turn_id:please')).toBe('explain turn_id:please');
  expect(historyVisibleText('voice\n> speaker:user source:mobile modality:voice asr_low:1')).toBe('voice');
  expect(historyVisibleText('text\n> speaker:user')).toBe('text');
});

it('maps a reply_to sidecar to the sent-quote shape and keeps the body clean', () => {
  const entry = {
    time: '12:00', user: '这是我的正文', assistant: '回复',
    reply_to: { text: '被引用的原文', ts: 1_700_000_000, message_id: 'msg-1', author: 'assistant' as const, verification_status: 'verified' as const },
  };
  expect(historyReplyTo(entry)).toEqual({ text: '被引用的原文', time: 1_700_000_000_000, messageId: 'msg-1' });
  // The user body is rendered as-is: no quote prefix is parsed out of it.
  expect(historyVisibleText(entry.user)).toBe('这是我的正文');
});

it('maps unverified sidecars without message_id and ignores missing or empty sidecars', () => {
  expect(historyReplyTo({
    time: '12:00', user: '正文', assistant: '',
    reply_to: { text: '旧引用原文', ts: 1_600_000_000, verification_status: 'unverified' },
  })).toEqual({ text: '旧引用原文', time: 1_600_000_000_000 });
  expect(historyReplyTo({ time: '12:00', user: '正文', assistant: '' })).toBeUndefined();
  expect(historyReplyTo({
    time: '12:00', user: '正文', assistant: '',
    reply_to: { text: '', ts: 1_600_000_000, verification_status: 'unavailable' },
  })).toBeUndefined();
});

it('hides compact and trailing-blank legacy footer variants after failure', () => {
  for (const footer of ['\n> speaker:user turn_id:fixture-turn\n\n', '\r\n>speaker:user turn_id:fixture-turn\r\n']) {
    expect(historyVisibleText('original' + footer)).toBe('original');
  }
  expect(historyVisibleText('>speaker:user turn_id:fixture-turn\n')).toBe('');
  expect(historyVisibleText('ordinary >speaker:user example')).toBe('ordinary >speaker:user example');
});
