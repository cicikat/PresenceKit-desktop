import { describe, expect, it } from 'vitest';
import { parseErrorContract } from './errorContract';
import { ErrorDeduper, presentError } from './errorPresenter';

describe('presentError', () => {
  it('outcome_unknown never offers retry even if retryable was set', () => {
    const parsed = parseErrorContract({ detail: 'execution_outcome_unknown' }, { httpStatus: 503 });
    const presented = presentError(parsed);
    expect(presented.canRetry).toBe(false);
    expect(presented.messageKey).toBe('errors.execution.outcome_unknown');
  });

  it('retryable not_started error offers retry and carries trace id', () => {
    const parsed = parseErrorContract({
      error: {
        code: 'sandbox.worker_unavailable', category: 'dependency', severity: 'error',
        message: 'x', retryable: true, retry_after_ms: 3000,
        execution_state: 'not_started', trace_id: 'trace_1', error_id: 'err_1',
      },
    }, { httpStatus: 503 });
    const presented = presentError(parsed);
    expect(presented.canRetry).toBe(true);
    expect(presented.traceId).toBe('trace_1');
    expect(presented.dedupeKey).toBe('err_1');
  });

  it('dedupes repeated notifications for the same error', () => {
    const deduper = new ErrorDeduper();
    const presented = presentError(parseErrorContract({ detail: 'execution_outcome_unknown' }, { httpStatus: 503 }));
    expect(deduper.shouldShow(presented)).toBe(true);
    expect(deduper.shouldShow(presented)).toBe(false);
  });
});
