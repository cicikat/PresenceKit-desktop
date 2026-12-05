import { describe, expect, it } from 'vitest';
import fixtures from './errorContract.fixtures.json';
import { parseErrorContract } from './errorContract';

// E0-01: 与后端 canonical fixtures 同一文件（镜像 hash 见后端
// docs/contracts/three-repo/error-contract.md），三仓解析结果必须一致。
interface FixtureCase {
  name: string;
  http_status: number | null;
  headers: Record<string, string>;
  body: unknown;
  transport_error?: string;
  expected: {
    code: string;
    category: string;
    retryable: boolean;
    execution_state: string;
    retry_after_ms: number | null;
  };
}

describe('parseErrorContract (shared fixtures)', () => {
  const cases = (fixtures as { cases: FixtureCase[] }).cases;
  for (const c of cases) {
    it(c.name, () => {
      const parsed = parseErrorContract(c.body, {
        httpStatus: c.http_status,
        headers: c.headers,
        transportError: c.transport_error ?? null,
      });
      expect(parsed.code).toBe(c.expected.code);
      expect(parsed.category).toBe(c.expected.category);
      expect(parsed.retryable).toBe(c.expected.retryable);
      expect(parsed.executionState).toBe(c.expected.execution_state);
      expect(parsed.retryAfterMs).toBe(c.expected.retry_after_ms);
    });
  }

  it('tolerates partial object detail without code', () => {
    const parsed = parseErrorContract({ detail: { message: 'only a message' } }, { httpStatus: 500 });
    expect(parsed.code).toBe('dependency.unavailable');
    expect(parsed.message).toBe('only a message');
  });
});
