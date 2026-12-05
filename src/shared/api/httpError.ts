// 分类 Rust 侧 invoke() 抛回的错误字符串（形如 "HTTP 401: ..." / "HTTP 429: ...|retry_after=30"，
// 见 src-tauri/src/http_client.rs safe_http_error_message）。纯函数，供共享退避调度器和各处人话化展示复用，
// 避免每个调用点各自写一遍状态码正则（cc-tasks/34 §2 / cc-tasks/35 §2）。
// E0-05：结构化后缀 |code= / |retryable= / |message= 可独立出现（后端 detail 只给部分字段时
// Rust 侧只透传已有的），分类扩展到 forbidden/timeout/upstream/validation/unknown；
// 无 HTTP 状态的本地错误不再一律算 network，按文案区分 timeout / network / unknown。
export type HttpErrorKind =
  | 'unauthorized' | 'forbidden' | 'rateLimited' | 'timeout' | 'upstream'
  | 'validation' | 'network' | 'unknown' | 'other';

export interface ClassifiedHttpError {
  kind: HttpErrorKind;
  status: number | null;
  /** 429 响应携带 Retry-After 时的秒数；缺失时为 null，调用方应退回指数退避。 */
  retryAfterSeconds: number | null;
  /** 已剥离结构化元数据后缀、便于直接展示给用户的原始文案。 */
  message: string;
  code: string | null;
  retryable: boolean | null;
}

const STATUS_RE = /\bHTTP (\d+)/;
const RETRY_AFTER_RE = /\|retry_after=(\d+)\s*$/;
const CODE_RE = /\|code=([A-Za-z0-9_.-]+)/;
const RETRYABLE_RE = /\|retryable=(true|false)/;
const MESSAGE_RE = /\|message=(.*)$/;

export function classifyHttpError(err: unknown): ClassifiedHttpError {
  const raw = err instanceof Error ? err.message : String(err);
  const statusMatch = raw.match(STATUS_RE);
  const status = statusMatch ? Number(statusMatch[1]) : null;

  const retryMatch = raw.match(RETRY_AFTER_RE);
  const retryAfterSeconds = retryMatch ? Number(retryMatch[1]) : null;
  let message = retryMatch ? raw.slice(0, retryMatch.index) : raw;

  const codeMatch = raw.match(CODE_RE);
  const code = codeMatch ? codeMatch[1] : null;
  const retryableMatch = raw.match(RETRYABLE_RE);
  const retryable = retryableMatch ? retryableMatch[1] === 'true' : null;
  const messageMatch = raw.match(MESSAGE_RE);
  if (messageMatch) {
    message = messageMatch[1];
  } else if (codeMatch || retryableMatch) {
    // 剥掉结构化后缀，避免把 |code=... 这类内部字段直接展示给用户。
    message = message.replace(/\|code=[^|]*/, '').replace(/\|retryable=(true|false)/, '').trim();
  }

  let kind: HttpErrorKind = 'other';
  if (status === 401) kind = 'unauthorized';
  else if (status === 403) kind = 'forbidden';
  else if (status === 429) kind = 'rateLimited';
  else if (status === 408 || status === 504) kind = 'timeout';
  else if (status !== null && status >= 502 && status <= 503) kind = 'upstream';
  else if (status === 400 || status === 422) kind = 'validation';
  else if (status === null) {
    if (/timeout|timed out|超时/i.test(raw)) kind = 'timeout';
    else if (/network|connect|connection|dns|连接失败|无法连接/i.test(raw)) kind = 'network';
    else kind = 'unknown';
  }

  return { kind, status, retryAfterSeconds, message, code, retryable };
}

/** 轮询是否应因该错误停止自动重试（鉴权/权限/不可重试错误）。 */
export function isTerminalForPolling(classified: ClassifiedHttpError): boolean {
  if (classified.kind === 'unauthorized' || classified.kind === 'forbidden') return true;
  // 后端明确给出的 retryable 是权威信号：true 时不被状态码启发式推翻。
  if (classified.retryable !== null) return !classified.retryable;
  if (classified.kind === 'validation') return true;
  if (classified.status !== null && classified.status >= 400 && classified.status < 500
    && classified.kind !== 'rateLimited') return true;
  return false;
}
