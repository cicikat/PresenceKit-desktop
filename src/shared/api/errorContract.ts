// 三仓错误契约解析（EIR-1.0 / E0-01）。Canonical 文档与 fixtures 在后端仓
// docs/contracts/three-repo/error-contract.md 与 tests/fixtures/error_contract_v1.json；
// 本文件是同一语义的桌面实现，fixtures 镜像 hash 必须与 canonical 一致。
// 与 httpError.ts 的区别：httpError 解析 Rust invoke 的字符串错误；本模块解析
// 结构化 payload（新 envelope / 旧 detail 对象 / 旧 detail 字符串）。

export interface ParsedErrorContract {
  code: string;
  category: string;
  retryable: boolean;
  executionState: string;
  retryAfterMs: number | null;
  message: string;
  traceId: string | null;
  errorId: string | null;
}

const LEGACY_CODE_MAP: Record<string, string> = {
  invalid_token: 'auth.authentication_failed',
  insufficient_scope: 'auth.insufficient_scope',
  node_busy: 'resource.node_busy',
  session_model_budget: 'resource.session_model_budget',
  auth_rate_limited: 'auth.rate_limited',
  dependency_unavailable: 'dependency.unavailable',
  upstream_unavailable: 'dependency.unavailable',
  request_conflict: 'request.conflict',
  execution_outcome_unknown: 'execution.outcome_unknown',
  'too many failed auth attempts': 'auth.rate_limited',
};

// 与后端 registry 保持一致的默认（类别 / 可重试）。未知码不猜测业务语义。
const SPEC_DEFAULTS: Record<string, { category: string; retryable: boolean }> = {
  'auth.authentication_failed': { category: 'authentication', retryable: false },
  'auth.insufficient_scope': { category: 'authorization', retryable: false },
  'auth.rate_limited': { category: 'rate_limit', retryable: true },
  'resource.node_busy': { category: 'resource_exhausted', retryable: true },
  'resource.session_model_budget': { category: 'resource_exhausted', retryable: false },
  'dependency.unavailable': { category: 'dependency', retryable: true },
  'request.conflict': { category: 'conflict', retryable: false },
  'protocol.invalid_response': { category: 'protocol', retryable: false },
  'execution.outcome_unknown': { category: 'execution', retryable: false },
  'network.timeout': { category: 'timeout', retryable: true },
  'network.connection_refused': { category: 'network', retryable: true },
  'network.connection_failed': { category: 'network', retryable: true },
  'network.dns_failed': { category: 'network', retryable: true },
  'network.tls_failed': { category: 'network', retryable: false },
  'sandbox.worker_unavailable': { category: 'dependency', retryable: true },
  'internal.unexpected': { category: 'internal', retryable: false },
};

const TRANSPORT: Record<string, { code: string; state: string }> = {
  timeout: { code: 'network.timeout', state: 'not_started' },
  connection_refused: { code: 'network.connection_refused', state: 'not_started' },
  connection_failed: { code: 'network.connection_failed', state: 'not_started' },
  dns_failed: { code: 'network.dns_failed', state: 'not_started' },
  tls_failed: { code: 'network.tls_failed', state: 'not_started' },
  malformed_response: { code: 'protocol.invalid_response', state: 'failed' },
};

function fromStatus(status: number): { code: string } {
  if (status === 401) return { code: 'auth.authentication_failed' };
  if (status === 403) return { code: 'auth.insufficient_scope' };
  if (status === 404) return { code: 'resource.not_found' };
  if (status === 409) return { code: 'request.conflict' };
  if (status === 400 || status === 422) return { code: 'validation.invalid_request' };
  if (status === 429) return { code: 'dependency.rate_limited' };
  if (status >= 500) return { code: 'dependency.unavailable' };
  return { code: 'internal.unexpected' };
}

function build(code: string, opts: Partial<ParsedErrorContract> = {}): ParsedErrorContract {
  const canonical = LEGACY_CODE_MAP[code] ?? code;
  const spec = SPEC_DEFAULTS[canonical] ?? { category: 'internal', retryable: false };
  let executionState = opts.executionState ?? 'failed';
  let retryable = opts.retryable ?? spec.retryable;
  if (canonical === 'execution.outcome_unknown' || canonical.endsWith('outcome_unknown')) {
    executionState = 'outcome_unknown';
    retryable = false;
  }
  return {
    code: canonical,
    category: opts.category ?? spec.category,
    retryable,
    executionState,
    retryAfterMs: opts.retryAfterMs ?? null,
    message: opts.message ?? '',
    traceId: opts.traceId ?? null,
    errorId: opts.errorId ?? null,
  };
}

export function parseErrorContract(
  body: unknown,
  opts: { httpStatus?: number | null; headers?: Record<string, string>; transportError?: string | null } = {},
): ParsedErrorContract {
  let headerRetryMs: number | null = null;
  for (const [key, value] of Object.entries(opts.headers ?? {})) {
    if (key.toLowerCase() === 'retry-after') {
      const seconds = Number(value);
      headerRetryMs = Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : null;
    }
  }
  const withHeader = (parsed: ParsedErrorContract): ParsedErrorContract =>
    headerRetryMs !== null ? { ...parsed, retryAfterMs: headerRetryMs } : parsed;

  if (opts.transportError) {
    const t = TRANSPORT[opts.transportError] ?? TRANSPORT.connection_failed;
    return build(t.code, { executionState: t.state });
  }

  if (body !== null && typeof body === 'object') {
    const record = body as Record<string, unknown>;
    const envelope = record.error;
    if (envelope !== null && typeof envelope === 'object') {
      const env = envelope as Record<string, unknown>;
      const code = typeof env.code === 'string' && env.code ? env.code : 'internal.unexpected';
      return withHeader(build(code, {
        category: typeof env.category === 'string' ? env.category : undefined,
        retryable: typeof env.retryable === 'boolean' ? env.retryable : undefined,
        retryAfterMs: typeof env.retry_after_ms === 'number' ? env.retry_after_ms : null,
        executionState: typeof env.execution_state === 'string' ? env.execution_state : undefined,
        message: typeof env.message === 'string' ? env.message : '',
        traceId: typeof env.trace_id === 'string' ? env.trace_id : null,
        errorId: typeof env.error_id === 'string' ? env.error_id : null,
      }));
    }
    const detail = record.detail;
    if (detail !== null && typeof detail === 'object') {
      const obj = detail as Record<string, unknown>;
      if (typeof obj.code === 'string' && obj.code) {
        return withHeader(build(obj.code, {
          retryable: typeof obj.retryable === 'boolean' ? obj.retryable : undefined,
          retryAfterMs: typeof obj.retry_after_ms === 'number' ? obj.retry_after_ms : null,
          message: typeof obj.message === 'string' ? obj.message : '',
        }));
      }
      const message = typeof obj.message === 'string' ? obj.message : '';
      if (opts.httpStatus != null) {
        return withHeader(build(fromStatus(opts.httpStatus).code, { message }));
      }
      return build('internal.unexpected', { message });
    }
    if (typeof detail === 'string' && detail) {
      if (LEGACY_CODE_MAP[detail]) return withHeader(build(detail));
      if (opts.httpStatus != null) {
        return withHeader(build(fromStatus(opts.httpStatus).code, { message: detail }));
      }
      return build('internal.unexpected', { message: detail });
    }
  }
  if (opts.httpStatus != null) return withHeader(build(fromStatus(opts.httpStatus).code));
  return build('internal.unexpected');
}
