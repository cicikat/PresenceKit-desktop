import { useEffect, useState } from 'react';
import {
  getVisualPerceptionSettings,
  updateVisualPerceptionSettings,
  type VisualPerceptionSettings,
} from '../../../shared/api/visual-perception';
import { useI18n } from '../../../shared/i18n';

const resultKeys: Record<string, string> = {
  idle: 'settings.visual.result.idle',
  local_disabled: 'settings.visual.result.local_disabled',
  locked: 'settings.visual.result.locked',
  pushed: 'settings.visual.result.pushed',
  failed: 'settings.visual.result.failed',
};

function formatTime(value: number | null, empty: string): string {
  if (value === null) return empty;
  return new Date(value * 1000).toLocaleString();
}

export function VisualPerceptionSettingsPage() {
  const { t } = useI18n();
  const [settings, setSettings] = useState<VisualPerceptionSettings | null>(null);
  const [minutes, setMinutes] = useState(5);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    getVisualPerceptionSettings()
      .then(value => {
        setSettings(value);
        setMinutes(value.sampleIntervalSeconds / 60);
        setError(null);
      })
      .catch(() => setError(t('settings.visual.loadFailed')));
  };

  useEffect(() => { refresh(); }, []);

  const save = async (enabled: boolean, nextMinutes: number, onDemandEnabled = settings?.onDemandEnabled, cameraOnDemandEnabled = settings?.cameraOnDemandEnabled) => {
    const clamped = Math.max(1, Math.min(60, Math.round(nextMinutes)));
    setSaving(true);
    try {
      const value = await updateVisualPerceptionSettings(enabled, clamped * 60, onDemandEnabled, cameraOnDemandEnabled);
      setSettings(value);
      setMinutes(clamped);
      setError(null);
    } catch {
      setError(t('settings.visual.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  if (!settings) {
    return <div className="serif" style={{ color: 'var(--ink-3)', fontSize: 13 }}>{error ?? t('settings.visual.loading')}</div>;
  }

  return (
    <section style={{ display: 'grid', gap: 12 }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink)' }}>{t('settings.visual.title')}</div>
        <div className="mono" style={{ marginTop: 3, fontSize: 9.5, letterSpacing: 0.8, color: 'var(--ink-3)' }}>{t('settings.visual.description')}</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink)' }}>{t('settings.visual.onDemand')}</div>
          <div className="mono" style={{ marginTop: 2, fontSize: 9.5, letterSpacing: 0.7, color: 'var(--ink-3)' }}>{t('settings.visual.onDemandHint')}</div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={!!settings.onDemandEnabled}
          disabled={saving}
          onClick={() => void save(settings.enabled, minutes, !settings.onDemandEnabled)}
          aria-label={t('settings.visual.onDemand')}
          style={{ width: 42, height: 22, flexShrink: 0, borderRadius: 11, border: 'none', cursor: saving ? 'wait' : 'pointer', background: settings.onDemandEnabled ? 'var(--accent)' : 'var(--paper-edge)', padding: 2 }}
        >
          <span style={{ display: 'block', width: 18, height: 18, borderRadius: '50%', background: 'white', transform: `translateX(${settings.onDemandEnabled ? 20 : 0}px)`, transition: 'transform .2s' }} />
        </button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink)' }}>{t('settings.visual.cameraOnDemand')}</div>
          <div className="mono" style={{ marginTop: 2, fontSize: 9.5, letterSpacing: 0.7, color: 'var(--ink-3)' }}>{t('settings.visual.cameraOnDemandHint')}</div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={!!settings.cameraOnDemandEnabled}
          disabled={saving}
          onClick={() => void save(settings.enabled, minutes, settings.onDemandEnabled, !settings.cameraOnDemandEnabled)}
          aria-label={t('settings.visual.cameraOnDemand')}
          style={{ width: 42, height: 22, flexShrink: 0, borderRadius: 11, border: 'none', cursor: saving ? 'wait' : 'pointer', background: settings.cameraOnDemandEnabled ? 'var(--accent)' : 'var(--paper-edge)', padding: 2 }}
        >
          <span style={{ display: 'block', width: 18, height: 18, borderRadius: '50%', background: 'white', transform: `translateX(${settings.cameraOnDemandEnabled ? 20 : 0}px)`, transition: 'transform .2s' }} />
        </button>
      </div>
      <div style={{ padding: '10px 12px', border: '1px solid var(--paper-edge)', borderRadius: 8, background: 'var(--paper-2)', display: 'grid', gap: 4 }}>
        <div className="mono" style={{ fontSize: 9.5, letterSpacing: 0.7, color: 'var(--ink-3)' }}>{t('settings.visual.lastResult')}: {t((resultKeys[settings.status.lastResult] ?? 'settings.visual.result.failed') as never)}</div>
        <div className="mono" style={{ fontSize: 9.5, letterSpacing: 0.7, color: 'var(--ink-3)' }}>{t('settings.visual.lastPush')}: {formatTime(settings.status.lastPushAt, t('settings.visual.never'))}</div>
        <div className="mono" style={{ fontSize: 9.5, letterSpacing: 0.7, color: 'var(--ink-3)' }}>{t('settings.visual.failures')}: {settings.status.failureCount}</div>
      </div>
      {error && <div className="mono" style={{ fontSize: 10, color: 'var(--danger)' }}>{error}</div>}
    </section>
  );
}
