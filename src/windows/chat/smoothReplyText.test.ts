import { describe, expect, it } from 'vitest';
import { SmoothReplyText } from './smoothReplyText';

const drain = (model: SmoothReplyText, start: number) => {
  let now = start;
  while (model.pending && now < start + 20000) model.tick(now += 20);
  return model.text;
};

describe('smooth reply presentation', () => {
  it('reveals buffered chunks gradually before the producer finishes', () => {
    const model = new SmoothReplyText();
    model.update('一二三四五六七八九十', 0);
    const first = model.tick(40);
    expect(first.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThan(10);
    model.update('一二三四五六七八九十，后面还有一句。', 50);
    expect(model.text).toBe(first);
    expect(drain(model, 50)).toBe('一二三四五六七八九十，后面还有一句。');
  });
  it('does not flush the tail when canonical content arrives', () => {
    const model = new SmoothReplyText();
    model.update('abcdef', 0);
    model.tick(40);
    const prefix = model.text;
    model.update('abcdef canonical', 50);
    expect(model.text).toBe(prefix);
    expect(model.pending).toBe(true);
    expect(drain(model, 50)).toBe('abcdef canonical');
  });
  it('keeps a steady cadence at slightly below the measured arrival rate', () => {
    const model = new SmoothReplyText();
    model.update('abcdefghij', 0);
    for (let now = 20; now <= 240; now += 20) model.tick(now);
    model.update('abcdefghijklmnopqrst', 250);
    const before = model.text.length;
    for (let now = 260; now <= 360; now += 20) model.tick(now);
    expect(model.text.length - before).toBeGreaterThanOrEqual(3);
    expect(model.text.length - before).toBeLessThanOrEqual(5);
  });
  it('removes a rewritten or stopped tail and never resurrects it', () => {
    const model = new SmoothReplyText();
    model.update('hello unsafe tail', 0);
    model.finish();
    model.update('hello', 100);
    expect(model.text).toBe('hello');
    expect(drain(model, 100)).toBe('hello');
    model.update('corrected', 200);
    expect(model.text).toBe('');
    expect(drain(model, 200)).toBe('corrected');
  });
  it('keeps emoji code points intact and bounds a delayed frame', () => {
    const model = new SmoothReplyText();
    model.update('😀😁😂😃😄😅😆😉😊😋', 0);
    model.tick(10000);
    expect(Array.from(model.text).length).toBeLessThanOrEqual(3);
    expect(model.text).not.toMatch(/[\uD800-\uDBFF]$/);
    expect(model.finish()).toBe('😀😁😂😃😄😅😆😉😊😋');
  });
});