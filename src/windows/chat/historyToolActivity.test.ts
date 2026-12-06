import { describe, expect, it } from 'vitest';
import { historyToolActivity } from './historyToolActivity';
import { toolGroupStatus } from './toolGroupStatus';
import type { ChatLogEntry } from '../../shared/api/types';

const echo: ChatLogEntry = { time: '01:19', user: '', entry_kind: 'narration', assistant: '做了一件事：self_read — {"ok": false, "path": "private' };
describe('legacy tool history projection', () => {
  it('extracts only the name and never retains a truncated result', () => {
    const item = historyToolActivity(echo, 'day:1', 123000)!;
    expect(item.tool_name).toBe('self_read');
    expect(item.status).toBe('unknown');
    expect(JSON.stringify(item)).not.toMatch(/private|"ok"|path/);
  });
  it('leaves ordinary dialogue and unrelated narration intact', () => {
    expect(historyToolActivity({ ...echo, entry_kind: undefined }, 'id', 1000)).toBeUndefined();
    expect(historyToolActivity({ ...echo, assistant: '她看了看窗外' }, 'id', 1000)).toBeUndefined();
    expect(historyToolActivity({ ...echo, user: 'quoted example' }, 'id', 1000)).toBeUndefined();
  });
  it('uses the canonical event and does not reparse its text', () => {
    const item = historyToolActivity(echo, 'id', 1000)!;
    const canonical = { ...item, status: 'error' as const };
    expect(historyToolActivity({ ...echo, tool_activity: canonical }, 'id', 1000)).toBe(canonical);
  });
  it('supports a name-only legacy echo without inventing an outcome', () => {
    expect(historyToolActivity({ ...echo, assistant: '做了一件事：get_time' }, 'id', 1000)).toMatchObject({ tool_name: 'get_time', status: 'unknown' });
  });
});
describe('collapsed tool group status', () => {
  const item = historyToolActivity(echo, 'id', 1000)!;
  it('prioritizes running and confirmation, then errors over success', () => {
    const events = ['success', 'error', 'pending_confirmation', 'running'].map(status => ({ ...item, status: status as typeof item.status }));
    expect(toolGroupStatus(events)).toBe('running');
    expect(toolGroupStatus(events.slice(0, 3))).toBe('pending_confirmation');
    expect(toolGroupStatus(events.slice(0, 2))).toBe('error');
    expect(toolGroupStatus([item, events[0]])).toBe('unknown');
    expect(toolGroupStatus([events[0]])).toBe('success');
  });
});