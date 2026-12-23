import { useCallback, useEffect, useRef, useState } from 'react';
import { getModelRouting, setModelRouting, type ModelRoutingSettings as Routing } from '../../../../shared/api/runtimeSettings';
import { useI18n } from '../../../../shared/i18n';
import { prefActionButtonStyle, prefSelectStyle } from './PrefAtoms';

export function ModelRoutingSettings() {
  const { t } = useI18n();
  const [data, setData] = useState<Routing>();
  const [status, setStatus] = useState<'loading' | 'saving' | 'ready' | 'error'>('loading');
  const busy = useRef(false);
  const sync = useCallback(async (name?: string) => {
    if (busy.current) return;
    busy.current = true;
    setStatus(name ? 'saving' : 'loading');
    try {
      const latest = await (name ? setModelRouting(name) : getModelRouting());
      if (!Array.isArray(latest.profiles)) throw new Error('Missing profiles');
      setData(latest);
      setStatus('ready');
    } catch {
      setData(undefined);
      setStatus('error');
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    const refresh = () => void sync();
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [sync]);

  const profiles = data?.profiles ?? [];
  const active = profiles.find(row => row.name === data?.active_routing);
  return (
    <div style={{ display: 'grid', gap: 8, minWidth: 0 }}>
      <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink)' }}>{t('settings.routing.Title')}</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <select aria-label={t('settings.routing.Title')} style={{ ...prefSelectStyle, flex: 1, minWidth: 0 }}
          disabled={!profiles.length || status !== 'ready'} value={active?.name ?? ''}
          onChange={event => void sync(event.target.value)}>
          {!active && <option disabled value="">{t('settings.routing.Select')}</option>}
          {profiles.map(row => <option key={row.name} value={row.name}>
            {[row.name, row.model || row.chat_preset].filter(Boolean).join(' · ')}
          </option>)}
        </select>
        <button style={prefActionButtonStyle} disabled={status === 'saving' || status === 'loading'}
          onClick={() => void sync()}>{t('settings.routing.Refresh')}</button>
      </div>
      <div role="status" style={{ fontSize: 12, color: 'var(--ink-3)' }}>
        {status === 'loading' ? t('settings.routing.Loading') : status === 'saving' ? t('settings.routing.Saving')
          : status === 'error' ? t('settings.routing.Error')
          : profiles.length ? t('settings.routing.Hint') : t('settings.routing.Empty')}
      </div>
    </div>
  );
}
