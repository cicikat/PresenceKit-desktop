import { describe, expect, it } from 'vitest';
import {
  classifyHistoryError,
  dividerMsg,
  formatDateCN,
  iconForFilename,
  mainLayoutGrid,
  normalizeForDedup,
  pruneStalePendingSegments,
  splitReply,
  todayStr,
  truncateForPreview,
  truncateForReplyTo,
} from './chatPanelUtils';
import type { PendingRealitySegments } from './chatPanelUtils';

describe('truncateForPreview', () => {
  it('trims and keeps short text intact', () => {
    expect(truncateForPreview('  hello  ')).toBe('hello');
  });
  it('truncates with an ellipsis past max', () => {
    expect(truncateForPreview('a'.repeat(61))).toBe(`${'a'.repeat(60)}…`);
    expect(truncateForPreview('abcdef', 3)).toBe('abc…');
  });
});

describe('truncateForReplyTo', () => {
  it('caps at 200 chars by default without ellipsis', () => {
    expect(truncateForReplyTo('x'.repeat(250))).toHaveLength(200);
    expect(truncateForReplyTo(' short ')).toBe('short');
  });
});

describe('normalizeForDedup', () => {
  it('strips leading parenthetical narration and lowercases', () => {
    expect(normalizeForDedup('（微笑）Hello   World')).toBe('hello world');
    expect(normalizeForDedup('*waves* Hi There')).toBe('hi there');
  });
  it('caps at 80 chars', () => {
    expect(normalizeForDedup('a'.repeat(120))).toHaveLength(80);
  });
});

describe('splitReply / todayStr / formatDateCN', () => {
  it('splitReply delegates to paragraph splitting', () => {
    const out = splitReply('one\n\ntwo');
    expect(out.length).toBeGreaterThanOrEqual(1);
    expect(out.join('')).toContain('one');
  });
  it('todayStr is an ISO date', () => {
    expect(todayStr()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
  it('formatDateCN renders a Chinese date', () => {
    expect(formatDateCN('2026-12-03')).toBe('2026年12月3日');
  });
});

describe('mainLayoutGrid', () => {
  it('returns grid layouts per layout id', () => {
    expect(mainLayoutGrid('workbench').gridTemplateColumns).toContain('230px');
    expect(mainLayoutGrid('hud').gridTemplateAreas).toContain('transcript');
    expect(mainLayoutGrid('stack').display).toBe('grid');
  });
});

describe('classifyHistoryError', () => {
  it('classifies 401 as unauthorized with status code', () => {
    const r = classifyHistoryError(new Error('HTTP 401 Unauthorized'));
    expect(r.category).toBe('unauthorized');
    expect(r.statusCode).toBe(401);
  });
  it('classifies other failures as network or malformed', () => {
    const r = classifyHistoryError(new Error('socket hang up'));
    expect(['network', 'malformed']).toContain(r.category);
    expect(r.statusCode).toBeNull();
  });
});

describe('dividerMsg / iconForFilename / pruneStalePendingSegments', () => {
  it('dividerMsg builds a divider for the date', () => {
    const d = dividerMsg('2026-12-03');
    expect(d.role).toBe('divider');
    expect(d.id).toBe('divider:2026-12-03');
    expect(d.text).toContain('2026年12月3日');
  });
  it('iconForFilename returns the attach icon', () => {
    expect(iconForFilename('a.png')).toBe('attach');
    expect(iconForFilename('b.bin')).toBe('attach');
  });
  it('pruneStalePendingSegments delegates without throwing on an empty map', () => {
    const map = new Map<string, PendingRealitySegments>();
    expect(() => pruneStalePendingSegments(map, 0)).not.toThrow();
    expect(map.size).toBe(0);
  });
});
