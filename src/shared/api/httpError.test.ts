import { describe, expect, it } from 'vitest';
import { classifyHttpError } from './httpError';

describe('classifyHttpError', () => {
  it('classifies 401 as unauthorized and preserves the backend hint text', () => {
    const result = classifyHttpError(new Error('HTTP 401: token 未配置或已失效，请到后端管理面板右下角『打开密钥本』获取对应 token'));
    expect(result.kind).toBe('unauthorized');
    expect(result.status).toBe(401);
    expect(result.retryAfterSeconds).toBeNull();
    expect(result.message).toContain('打开密钥本');
  });

  it('classifies 429 as rateLimited and extracts retry_after when present', () => {
    const result = classifyHttpError('HTTP 429: 认证失败次数过多，来源 IP 已被临时限制，稍后重试|retry_after=30');
    expect(result.kind).toBe('rateLimited');
    expect(result.status).toBe(429);
    expect(result.retryAfterSeconds).toBe(30);
    expect(result.message).toBe('HTTP 429: 认证失败次数过多，来源 IP 已被临时限制，稍后重试');
  });

  it('classifies 429 without retry_after as rateLimited with null seconds', () => {
    const result = classifyHttpError('HTTP 429: 认证失败次数过多，来源 IP 已被临时限制，稍后重试');
    expect(result.kind).toBe('rateLimited');
    expect(result.retryAfterSeconds).toBeNull();
  });

  it('classifies errors without an HTTP status as network errors', () => {
    const result = classifyHttpError('连接失败，请检查后端地址');
    expect(result.kind).toBe('network');
    expect(result.status).toBeNull();
  });

  it('classifies other HTTP statuses as other', () => {
    const result = classifyHttpError('HTTP 500: internal error');
    expect(result.kind).toBe('other');
    expect(result.status).toBe(500);
  });

  it('preserves structured 409 conflict details', () => {
    const result = classifyHttpError('HTTP 409|code=GROUP_DREAM_ENTERING|retryable=true|message=Entering');
    expect(result.code).toBe('GROUP_DREAM_ENTERING');
    expect(result.retryable).toBe(true);
  });
});

describe('classifyHttpError (E0-05 extensions)', () => {
  it('classifies 403 as forbidden, 422 as validation, 502 as upstream, 504 as timeout', () => {
    expect(classifyHttpError('HTTP 403: scope').kind).toBe('forbidden');
    expect(classifyHttpError('HTTP 422: bad').kind).toBe('validation');
    expect(classifyHttpError('HTTP 502: bad gateway').kind).toBe('upstream');
    expect(classifyHttpError('HTTP 504: gateway timeout').kind).toBe('timeout');
  });

  it('does not call every status-less local error network', () => {
    expect(classifyHttpError('request timed out after 30s').kind).toBe('timeout');
    expect(classifyHttpError('连接失败，请检查后端地址').kind).toBe('network');
    expect(classifyHttpError('本地状态损坏').kind).toBe('unknown');
  });

  it('preserves partial structured fields (code only, retryable only)', () => {
    const onlyCode = classifyHttpError('HTTP 500|code=sandbox.worker_unavailable');
    expect(onlyCode.code).toBe('sandbox.worker_unavailable');
    expect(onlyCode.retryable).toBeNull();
    const onlyRetryable = classifyHttpError('HTTP 500|retryable=false');
    expect(onlyRetryable.code).toBeNull();
    expect(onlyRetryable.retryable).toBe(false);
    expect(onlyRetryable.message).not.toContain('retryable');
  });

  it('keeps a safe message and code on a 500 with structured detail', () => {
    const result = classifyHttpError('HTTP 500|code=llm.provider_unavailable|retryable=true|message=模型服务暂时不可用');
    expect(result.code).toBe('llm.provider_unavailable');
    expect(result.retryable).toBe(true);
    expect(result.message).toBe('模型服务暂时不可用');
  });
});

describe('isTerminalForPolling', () => {
  it('stops on retryable=false, 403 and validation; continues on network/429/5xx', async () => {
    const { isTerminalForPolling } = await import('./httpError');
    expect(isTerminalForPolling(classifyHttpError('HTTP 500|retryable=false'))).toBe(true);
    expect(isTerminalForPolling(classifyHttpError('HTTP 403: scope'))).toBe(true);
    expect(isTerminalForPolling(classifyHttpError('HTTP 422: bad'))).toBe(true);
    expect(isTerminalForPolling(classifyHttpError('HTTP 409|code=X|retryable=true|message=Y'))).toBe(false);
    expect(isTerminalForPolling(classifyHttpError('连接失败'))).toBe(false);
    expect(isTerminalForPolling(classifyHttpError('HTTP 429: 慢一点|retry_after=5'))).toBe(false);
    expect(isTerminalForPolling(classifyHttpError('HTTP 503: down'))).toBe(false);
  });
});
