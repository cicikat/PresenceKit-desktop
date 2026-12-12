import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { getTokenStatus, verifySavedToken } from '../../shared/api/connectionSettings';
import { onAuthInvalidChange, setAuthInvalid } from '../../shared/api/authGate';
import { authHold, startupProbe } from '../../shared/api/authRecovery';
import { clearActiveCharacter } from '../../shared/activeCharacter';
import { onClientConfigChange } from '../../shared/api/config';
import { wsClient } from '../../shared/api/ws';
import { useI18n } from '../../shared/i18n';
import { StartupSurface } from '../../shared/window/StartupSurface';
import { TokenSetupForm } from './TokenSetupForm';
import { checkTokenStatus, resolveStartupTokenGate, TokenCheckTimeoutError, type StartupTokenGateResult } from './tokenCheck';

type GateState = 'checking' | 'blocked' | 'error' | 'ok';

let startupCheck: Promise<StartupTokenGateResult> | undefined;
let startupResult: StartupTokenGateResult | undefined;

/** Check local configuration and probe saved token once before mounting chat. */
export function prepareOnboarding(): void {
  if (startupCheck) return;
  // Register once in the main WebView, before any child can subscribe. The
  // onboarding form can replace the connection while chat is unmounted.
  onClientConfigChange(clearActiveCharacter);
  startupCheck = resolveStartupTokenGate(
    () => checkTokenStatus(getTokenStatus),
    () => startupProbe(verifySavedToken),
  ).then(result => {
    startupResult = result;
    return result;
  });
  // The mounted gate presents timeout/failure and its existing retry action.
  void startupCheck.catch(() => {});
}

// 首启 token 引导门禁（cc-tasks/34 §1, 35 §1）：
// - 启动检测：get_token_status 判空/占位符（Rust 侧已修正，见 client_config.rs），
//   已配置时仅发一次 verify_saved_token；若 401/429 则在挂载主界面前直接拦截，
//   防止各面板并发请求在刷新时刷满 10 次触发后端 IP 限速封禁。
// - 行为兜底：任意经共享请求层（authGate.invokeGated）的调用收到 401，都会把全局
//   authInvalid 置位——这里订阅它，无论何时触发都退回本页，直到用户重新填写并验证成功。
// 门禁未通过时整个主窗口（含 Dream/Activity/Room 等子视图）都不挂载，避免任何未鉴权
// 请求在后台继续发起。
export function OnboardingGate({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [state, setState] = useState<GateState>(() => startupResult ? startupResult.kind : 'checking');
  const [error, setError] = useState<string | null>(null);
  const [authReason, setAuthReason] = useState<string | null>(() => startupResult?.kind === 'blocked' ? startupResult.reason : null);

  const recheck = useCallback(async (signal?: AbortSignal, initial = false, skipRemoteVerify = false) => {
    if (!initial) setState('checking');
    setError(null);
    try {
      const result: StartupTokenGateResult = initial && startupCheck
        ? await startupCheck
        : skipRemoteVerify
          ? ((await checkTokenStatus(getTokenStatus, undefined, signal)).configured ? { kind: 'ok', reason: null } : { kind: 'blocked', reason: null })
          : await resolveStartupTokenGate(() => checkTokenStatus(getTokenStatus, undefined, signal), () => startupProbe(verifySavedToken));
      if (signal?.aborted) return;
      if (result.kind === 'ok' && authHold() === null) {
        setAuthInvalid(false);
        setAuthReason(null);
        setState('ok');
      } else {
        setAuthInvalid(true);
        setAuthReason(authHold() !== null ? null : result.reason);
        setState('blocked');
      }
    } catch (nextError) {
      if (signal?.aborted) return;
      setError(nextError instanceof TokenCheckTimeoutError ? t('onboarding.checkFailedTimeout') : t('onboarding.checkFailed'));
      setState('error');
    }
  }, [t]);

  useEffect(() => {
    const controller = new AbortController();
    void recheck(controller.signal, true);
    return () => controller.abort();
  }, [recheck]);

  useEffect(() => onAuthInvalidChange(invalid => {
    if (invalid) {
      wsClient.disconnect();
      setState('blocked');
    }
  }), []);

  if (state === 'checking') return <StartupSurface />;

  if (state === 'error' || (state === 'blocked' && error)) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: 'var(--paper)' }}>
        <div style={{ width: 'min(420px, 92vw)', background: 'var(--paper-2)', border: '1px solid var(--paper-edge)', borderRadius: 'var(--radius-lg)', padding: '24px 26px', display: 'grid', gap: 12 }}>
          <div className="serif" style={{ fontSize: 16, fontWeight: 600, color: 'var(--ink)' }}>{t('onboarding.checkFailedTitle')}</div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.6 }}>{error}</div>
          <button type="button" onClick={() => void recheck()}>{t('common.retry')}</button>
        </div>
      </div>
    );
  }

  if (state === 'blocked') {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: '100vh', background: 'var(--paper)',
      }}>
        <div style={{
          width: 'min(420px, 92vw)', background: 'var(--paper-2)',
          border: '1px solid var(--paper-edge)', borderRadius: 'var(--radius-lg)',
          padding: '24px 26px', display: 'grid', gap: 12,
          boxShadow: '0 24px 60px var(--shadow-rgb-mix)',
        }}>
          <div className="serif" style={{ fontSize: 16, fontWeight: 600, color: 'var(--ink)' }}>
            {t('onboarding.title')}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-2)', lineHeight: 1.6 }}>
            {t('onboarding.description')}
          </div>
          <TokenSetupForm onSuccess={() => void recheck(undefined, false, true)} initialError={authHold() !== null ? null : authReason} />
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
