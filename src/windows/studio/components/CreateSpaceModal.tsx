import { useState } from 'react';
import type { StudioLayout } from '../../../shared/api/studio';
import { useI18n } from '../../../shared/i18n';

const LAYOUTS: Array<{ key: StudioLayout; labelKey: string }> = [
  { key: 'canvas', labelKey: 'v5.studio.layout.canvas' },
  { key: 'grid', labelKey: 'v5.studio.layout.grid' },
  { key: 'list', labelKey: 'v5.studio.layout.list' },
];

export function CreateSpaceModal({ busy, onCreate, onClose }: {
  busy: boolean;
  onCreate: (name: string, layout: StudioLayout) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [layout, setLayout] = useState<StudioLayout>('canvas');
  const canSubmit = name.trim().length > 0 && !busy;

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 180, background: 'rgba(23,29,26,0.45)', display: 'flex' }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label={t('v5.studio.create.title')} style={{
        margin: 'auto', width: 'min(400px, 92vw)', background: 'var(--paper)', color: 'var(--ink)',
        border: '1px solid var(--paper-edge)', borderRadius: 14, padding: 22,
        boxShadow: '0 24px 60px rgba(0,0,0,0.25)',
      }}>
        <div className="serif" style={{ fontSize: 17, fontWeight: 600 }}>{t('v5.studio.create.title')}</div>
        <label style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-2)', marginTop: 16 }}>{t('v5.studio.create.nameLabel')}</label>
        <input
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder={t('v5.studio.create.namePlaceholder')}
          autoFocus
          onKeyDown={e => { if (e.key === 'Enter' && canSubmit) onCreate(name.trim(), layout); }}
          style={{ width: '100%', marginTop: 5, padding: '8px 10px', border: '1px solid var(--paper-edge)', borderRadius: 8, background: 'var(--paper-2)', color: 'var(--ink)', fontFamily: 'inherit', fontSize: 13.5 }}
        />
        <label style={{ display: 'block', fontSize: 11.5, color: 'var(--ink-2)', marginTop: 14 }}>{t('v5.studio.create.layoutLabel')}</label>
        <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
          {LAYOUTS.map(option => (
            <button key={option.key} type="button" aria-pressed={layout === option.key} onClick={() => setLayout(option.key)} style={{
              flex: 1, padding: '7px 0', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5,
              border: '1px solid var(--paper-edge)',
              background: layout === option.key ? 'var(--forest)' : 'var(--paper-2)',
              color: layout === option.key ? 'var(--on-forest)' : 'var(--ink-2)',
            }}>{t(option.labelKey as any)}</button>
          ))}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
          <button type="button" onClick={onClose} style={{ padding: '7px 13px', borderRadius: 8, border: '1px solid var(--paper-edge)', background: 'transparent', color: 'var(--ink-2)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5 }}>{t('v5.studio.cancel')}</button>
          <button type="button" disabled={!canSubmit} onClick={() => onCreate(name.trim(), layout)} style={{
            padding: '7px 13px', borderRadius: 8, border: 'none', cursor: canSubmit ? 'pointer' : 'default',
            background: 'var(--forest)', color: 'var(--on-forest)', fontFamily: 'inherit', fontSize: 12.5, opacity: canSubmit ? 1 : 0.5,
          }}>{t('v5.studio.create.submit')}</button>
        </div>
      </div>
    </div>
  );
}
