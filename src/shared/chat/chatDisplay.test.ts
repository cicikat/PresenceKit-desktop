import { describe, expect, it } from 'vitest';
import { normalizeChatActionText, normalizeChatDisplayText } from './chatDisplay';

describe('chatDisplay asterisk normalization', () => {
  it('converts single-asterisk actions without corrupting **bold** or arithmetic', () => {
    expect(normalizeChatActionText('*摸头*')).toBe('（摸头）');
    expect(normalizeChatActionText('**重点**')).toBe('**重点**');
    expect(normalizeChatActionText('**a** **b**')).toBe('**a** **b**');
    expect(normalizeChatActionText('***重点***')).toBe('***重点***');
    expect(normalizeChatActionText('**a *b* c**')).toBe('**a （b） c**');
    expect(normalizeChatActionText('2*3=6')).toBe('2*3=6');
    expect(normalizeChatActionText('2 * 3 + 4 * 5')).toBe('2 * 3 + 4 * 5');
  });

  it('normalizes *, **, and *** to plain display text without stray asterisks', () => {
    expect(normalizeChatDisplayText('*摸头*')).toBe('（摸头）');
    expect(normalizeChatDisplayText('**重点**')).toBe('重点');
    expect(normalizeChatDisplayText('**a** **b**')).toBe('a b');
    expect(normalizeChatDisplayText('***动作***')).toBe('（动作）');
    expect(normalizeChatDisplayText('**你好！**啊')).toBe('你好！啊');
    expect(normalizeChatDisplayText('2*3=6')).toBe('2*3=6');
    expect(normalizeChatDisplayText('2 * 3 + 4 * 5')).toBe('2 * 3 + 4 * 5');
  });
});
