import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { getClientConfig, invalidateClientConfig } from '../../shared/api/config';
import { followBackendWebsocket } from '../../shared/api/connectionUrls';
import { testBackendAuth, saveClientConfig, verifySavedToken } from '../../shared/api/connectionSettings';
import { authHold, retrySeconds, clearAuthHold, rememberAuthFailure } from '../../shared/api/authRecovery';
import { setAuthInvalid } from '../../shared/api/authGate';
import { classifyHttpError } from '../../shared/api/httpError';
import { useI18n } from '../../shared/i18n';

const inputStyle: CSSProperties = {
  width: '100%', padding: '7px 10px', boxSizing: 'border-box',
  border: '1px solid var(--paper-edge)', borderRadius: 'var(--radius-sm)',
  background: 'var(--paper-2)', color: 'var(--ink)', fontFamily: 'inherit', fontSize: 13,
};

const primaryBtn: CSSProperties = {
  padding: '7px 16px', borderRadius: 'var(--radius-sm)', fontSize: 13,
  background: 'var(--accent-3)', color: 'var(--paper)',
  border: '1px solid transparent', cursor: 'pointer', fontFamily: 'inherit',
};

export interface TokenSetupFormProps {
  onSuccess: () => void;
  initialError?: string | null;
}

// 首启引导门禁（cc-tasks/34 §1, 35 §1）的 token 校验/保存表单；梦境等其余入口的 401
// 都并入同一份 authGate 全局门禁,不再各自维护表单（cc-tasks/37）。
export function TokenSetupForm({ onSuccess, initialError = null }: TokenSetupFormProps) {
  const { t } = useI18n();
  const [backendBase, setBackendBase] = useState('');
  const [websocketBase, setWebsocketBase] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [seconds, setSeconds] = useState(retrySeconds);
  const [pending, setPending] = useState(false);
  const [savedBase, setSavedBase] = useState('');
  const busy = useRef(false);
  const edit = useRef(0);
  useEffect(() => {
    if (!seconds) return;
    const id = window.setTimeout(() => setSeconds(retrySeconds()), 1000);
    return () => clearTimeout(id);
  }, [seconds]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  useEffect(() => {
    if (initialError) setError(prev => prev ?? initialError);
  }, [initialError]);

  useEffect(() => {
    let mounted = true;
    getClientConfig().then(cfg => {
      if (!mounted) return;
      setSavedBase(cfg.backendBase);
      setBackendBase(cfg.backendBase);
      setWebsocketBase(cfg.websocketBase);
      setLoaded(true);
    });
    return () => { mounted = false; };
  }, []);

  async function handleSubmit(saved = false) {
    if (busy.current || !loaded) return;
    const token = tokenInput.trim();
    const base = backendBase.trim();
    if (!saved && !token) {
      setError(t('onboarding.errorEmpty'));
      return;
    }
    const localOnly = seconds > 0 || retrySeconds() > 0;
    if (saved && (localOnly || base !== savedBase || token)) return;
    const revision = edit.current;
    busy.current = true;
    setSubmitting(true);
    setError(null);
    try {
      if (saved) await verifySavedToken();
      else if (!localOnly) await testBackendAuth(base, token);
      if (revision !== edit.current) return;
      if (!saved) {
        await saveClientConfig(base, websocketBase.trim(), token);
        setSavedBase(base);
      }
      invalidateClientConfig();
      if (revision !== edit.current) return;
      setTokenInput('');
      if (localOnly) {
        setPending(true);
        return;
      }
      clearAuthHold();
      setAuthInvalid(false);
      onSuccess();
    } catch (err) {
      rememberAuthFailure(err);
      setSeconds(retrySeconds());
      if (revision === edit.current && classifyHttpError(err).kind !== 'rateLimited') {
        setError(t('onboarding.invalid'));
      }
    } finally {
      busy.current = false;
      setSubmitting(false);
    }
  }

  const edited = () => {
    edit.current++;
    setPending(false);
    setError(null);
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {loaded && (
        <div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-2)', marginBottom: 4 }}>
            {t('onboarding.stepOpenPanel')}
          </div>
          <div style={{ display: 'grid', gap: 4 }}>
            <span className="mono" style={{ fontSize: 10, color: 'var(--ink-3)', letterSpacing: 1 }}>
              {t('onboarding.backendAddressLabel')}
            </span>
            <input
              style={inputStyle}
              value={backendBase}
              onChange={e => {
                edited();
                setWebsocketBase(followBackendWebsocket(backendBase, websocketBase, e.target.value));
                setBackendBase(e.target.value);
              }}
              placeholder="http://127.0.0.1:8080"
            />
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gap: 4 }}>
        <span style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>{t('onboarding.tokenInputLabel')}</span>
        <input
          type="password"
          style={{ ...inputStyle, fontFamily: 'var(--font-mono, monospace)' }}
          value={tokenInput}
          onChange={e => { edited(); setTokenInput(e.target.value); }}
          placeholder={t('onboarding.tokenInputPlaceholder')}
          autoComplete="off"
          onKeyDown={e => { if (e.key === 'Enter' && !e.repeat && !e.nativeEvent.isComposing) void handleSubmit(); }}
        />
      </div>

      {error && (
        <div className="mono" style={{ fontSize: 11, letterSpacing: 0.4, color: 'var(--danger)' }}>
          {error}
        </div>
      )}

      {pending && <div role="status">{t('onboarding.pending')}</div>}
      {seconds > 0 && <div role="status">{t('onboarding.limited').replace('{n}', String(seconds))}</div>}
      <button style={primaryBtn} disabled={!loaded || submitting || !tokenInput.trim()} onClick={() => void handleSubmit()}>
        {seconds > 0 ? t('onboarding.localSave') : submitting ? t('onboarding.submitting') : t('onboarding.submit')}
      </button>
      {!seconds && authHold() !== null && !tokenInput.trim() && backendBase.trim() === savedBase &&
        <button disabled={!loaded || submitting} onClick={() => void handleSubmit(true)}>{t('onboarding.verifySaved')}</button>}
    </div>
  );
}
