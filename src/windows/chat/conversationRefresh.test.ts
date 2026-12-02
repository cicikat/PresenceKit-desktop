import { describe, expect, it } from 'vitest';
import { decideConversationRefresh, isHistoryMutation } from './conversationRefresh';

const none = new Set<string>();

describe('isHistoryMutation', () => {
  it('treats turn delete/restore/commit/stop kinds as history changes', () => {
    for (const kind of ['turn_deleted', 'turn_restored', 'turn_committed', 'turn_stopped']) {
      expect(isHistoryMutation({ revision: 1, kind }, none)).toBe(true);
    }
  });

  it('ignores execution churn states on the legacy kind', () => {
    for (const state of ['queued', 'running', 'committing', 'stop_requested']) {
      expect(isHistoryMutation({ revision: 1, kind: 'execution_state', state, request_id: 'dc-x' }, none)).toBe(false);
    }
  });

  it('counts a stopped turn as history, and a foreign completed turn as history', () => {
    expect(isHistoryMutation({ revision: 1, kind: 'execution_state', state: 'stopped', request_id: 'dc-x' }, none)).toBe(true);
    expect(isHistoryMutation({ revision: 1, kind: 'execution_state', state: 'completed', request_id: 'other-device' }, none)).toBe(true);
  });

  it('ignores our own completed in-flight request (rendered via the send path)', () => {
    const own = new Set(['dc-mine']);
    expect(isHistoryMutation({ revision: 1, kind: 'execution_state', state: 'completed', request_id: 'dc-mine' }, own)).toBe(false);
  });
});

describe('decideConversationRefresh', () => {
  it('prefers history_revision when the backend sends it', () => {
    expect(decideConversationRefresh({
      previousRevision: 3, nextRevision: 9,
      previousHistoryRevision: 2, nextHistoryRevision: 2,
      ownPendingRequestIds: none, busy: false,
    })).toBe('none'); // revision churned, history did not
    expect(decideConversationRefresh({
      previousRevision: 3, nextRevision: 9,
      previousHistoryRevision: 2, nextHistoryRevision: 3,
      ownPendingRequestIds: none, busy: false,
    })).toBe('refresh');
  });

  it('establishes the baseline on the first snapshot without refreshing', () => {
    expect(decideConversationRefresh({
      nextRevision: 5, nextHistoryRevision: 5,
      ownPendingRequestIds: none, busy: false,
    })).toBe('none');
  });

  it('falls back to mutation classification on legacy backends', () => {
    expect(decideConversationRefresh({
      previousRevision: 3, nextRevision: 4,
      mutations: [{ revision: 4, kind: 'execution_state', state: 'running', request_id: 'dc-x' }],
      ownPendingRequestIds: none, busy: false,
    })).toBe('none');
    expect(decideConversationRefresh({
      previousRevision: 3, nextRevision: 4,
      mutations: [{ revision: 4, kind: 'turn_deleted', turn_id: 't-1' }],
      ownPendingRequestIds: none, busy: false,
    })).toBe('refresh');
  });

  it('defers a real history change while this client is sending or streaming', () => {
    expect(decideConversationRefresh({
      previousRevision: 3, nextRevision: 4,
      previousHistoryRevision: 1, nextHistoryRevision: 2,
      ownPendingRequestIds: none, busy: true,
    })).toBe('defer');
  });
});
