// 统一 Error Presenter（E0-05，桌面端实现；语义与手机端 errorPresenter 对齐）。
// 纯逻辑：把结构化错误转成展示决策——展示什么、能否重试、是否带 trace_id、
// 如何按 error_id 去重。系统错误永远不进角色消息流，由调用方渲染到系统区。
import type { ParsedErrorContract } from './errorContract';

export interface PresentedError {
  messageKey: string;
  message: string;
  canRetry: boolean;
  traceId: string | null;
  dedupeKey: string;
  code: string;
}

const CODE_MESSAGES: Record<string, string> = {
  'auth.authentication_failed': '登录已失效，请重新配置连接凭据。',
  'auth.insufficient_scope': '当前凭据权限不足，无法完成这个操作。',
  'auth.rate_limited': '尝试过于频繁，请稍后再试。',
  'resource.node_busy': '节点正忙，请稍后再试。',
  'resource.session_model_budget': '本次会话的模型额度已用完。',
  'sandbox.worker_unavailable': '沙盒暂时无法连接。',
  'llm.provider_unavailable': '模型服务暂时不可用。',
  'llm.authentication_failed': '模型服务鉴权失败，请检查模型配置。',
  'llm.rate_limited': '模型服务限流，请稍后再试。',
  'network.timeout': '网络请求超时。',
  'network.connection_failed': '网络连接失败，请检查后端地址。',
  'network.connection_refused': '连接被拒绝，请确认后端正在运行。',
  'execution.outcome_unknown': '上一次操作结果未知，为避免重复执行，请先核对状态。',
  'internal.unexpected': '发生了未预期的问题。',
};

export function presentError(error: ParsedErrorContract, fallbackMessage = ''): PresentedError {
  const canRetry = error.retryable && error.executionState !== 'outcome_unknown';
  return {
    messageKey: `errors.${error.code}`,
    message: CODE_MESSAGES[error.code] ?? (error.message || fallbackMessage || '操作失败。'),
    canRetry,
    traceId: error.traceId,
    dedupeKey: error.errorId ?? `${error.code}:${error.executionState}`,
    code: error.code,
  };
}

/** 同一 error_id（或同一 code+state）的重复通知只展示一次。 */
export class ErrorDeduper {
  private seen = new Set<string>();

  shouldShow(presented: PresentedError): boolean {
    if (this.seen.has(presented.dedupeKey)) return false;
    this.seen.add(presented.dedupeKey);
    return true;
  }

  reset(): void {
    this.seen.clear();
  }
}
