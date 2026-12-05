/* ============================================================
 * PickExistingModal — 从已有内容放入当前空间（工单 Phase 3B）
 * 三个来源全部走真实接口：作品库 /studio/library（产物 + self
 * 文件）与日记 /diary/list。放入即调 POST /spaces/{id}/items，
 * 引用校验由后端负责（不存在的引用会被拒绝并提示）。
 * ============================================================ */

import { useEffect, useState } from 'react';
import { loadStudioLibrary, type NewStudioItem, type StudioLibrary } from '../../../shared/api/studio';
import { loadDiaryList } from '../../../shared/api/backend';
import type { DiaryListItem } from '../../../shared/api/types';
import { useI18n } from '../../../shared/i18n';

type PickTab = 'artifacts' | 'self' | 'diary';

const TABS: Array<{ key: PickTab; labelKey: string }> = [
  { key: 'artifacts', labelKey: 'v5.studio.pick.artifacts' },
  { key: 'self', labelKey: 'v5.studio.pick.selfItems' },
  { key: 'diary', labelKey: 'v5.studio.pick.diary' },
];

export function PickExistingModal({ onAdd, onClose }: {
  onAdd: (item: NewStudioItem) => Promise<boolean>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<PickTab>('artifacts');
  const [library, setLibrary] = useState<StudioLibrary | null>(null);
  const [diary, setDiary] = useState<DiaryListItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [addedKeys, setAddedKeys] = useState<ReadonlySet<string>>(new Set());
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    loadStudioLibrary()
      .then(next => { if (!disposed) setLibrary(next); })
      .catch(() => { if (!disposed) setFailed(true); });
    loadDiaryList()
      .then(resp => { if (!disposed) setDiary(resp.entries ?? []); })
      .catch(() => { if (!disposed) setDiary([]); });
    return () => { disposed = true; };
  }, []);

  const add = async (key: string, item: NewStudioItem) => {
    setBusyKey(key);
    const ok = await onAdd(item);
    setBusyKey(null);
    if (ok) setAddedKeys(prev => new Set(prev).add(key));
  };

  const rowButton = (key: string) => {
    const added = addedKeys.has(key);
    return (
      <button type="button" disabled={added || busyKey === key} style={{
        padding: '5px 11px', borderRadius: 7, flexShrink: 0,
        border: '1px solid var(--paper-edge)', cursor: added ? 'default' : 'pointer',
        background: added ? 'var(--green-soft)' : 'var(--paper-2)',
        color: 'var(--ink)', fontFamily: 'inherit', fontSize: 12, opacity: busyKey === key ? 0.6 : 1,
      }}>{added ? t('v5.studio.pick.added') : t('v5.studio.pick.add')}</button>
    );
  };

  const rowStyle = {
    display: 'flex', alignItems: 'center', gap: 10, width: '100%',
    padding: '10px 12px', borderBottom: '1px solid var(--paper-edge)',
  } as const;

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 180, background: 'rgba(23,29,26,0.45)', display: 'flex' }}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label={t('v5.studio.pick.title')} style={{
        margin: 'auto', width: 'min(560px, 94vw)', maxHeight: '82vh', display: 'flex', flexDirection: 'column',
        background: 'var(--paper)', color: 'var(--ink)', border: '1px solid var(--paper-edge)',
        borderRadius: 14, boxShadow: '0 24px 60px rgba(0,0,0,0.25)', overflow: 'hidden',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', padding: '16px 20px 0' }}>
          <div className="serif" style={{ fontSize: 16.5, fontWeight: 600, flex: 1 }}>{t('v5.studio.pick.title')}</div>
          <button type="button" onClick={onClose} aria-label={t('v5.studio.selfItem.close')} style={{ background: 'transparent', border: 'none', color: 'var(--ink-3)', cursor: 'pointer', fontSize: 17, lineHeight: 1 }}>×</button>
        </div>
        <div style={{ display: 'flex', gap: 6, padding: '12px 20px 0' }}>
          {TABS.map(({ key, labelKey }) => (
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)} style={{
              padding: '6px 12px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5,
              border: '1px solid var(--paper-edge)',
              background: tab === key ? 'var(--forest)' : 'var(--paper-2)',
              color: tab === key ? 'var(--on-forest)' : 'var(--ink-2)',
            }}>{t(labelKey as any)}</button>
          ))}
        </div>
        <div style={{ overflowY: 'auto', padding: '8px 12px 14px', minHeight: 180 }}>
          {failed && <div style={{ fontSize: 12.5, color: 'var(--ink-2)', padding: '16px 8px' }}>{t('v5.studio.unavailable')}</div>}
          {!failed && tab === 'artifacts' && (
            library === null ? <div style={{ fontSize: 12.5, color: 'var(--ink-3)', padding: '16px 8px' }}>{t('v5.studio.pick.loading')}</div>
            : library.artifacts.length === 0 ? <div style={{ fontSize: 12.5, color: 'var(--ink-3)', padding: '16px 8px' }}>{t('v5.studio.pick.empty')}</div>
            : library.artifacts.map(artifact => (
              <div key={artifact.id} style={rowStyle}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{artifact.filename}</div>
                  <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>{artifact.mime}</div>
                </div>
                <span onClick={() => { if (!addedKeys.has(artifact.id) && busyKey !== artifact.id) void add(artifact.id, { type: 'artifact_ref', ref: artifact.id, title: artifact.filename }); }}>{rowButton(artifact.id)}</span>
              </div>
            ))
          )}
          {!failed && tab === 'self' && (
            library === null ? <div style={{ fontSize: 12.5, color: 'var(--ink-3)', padding: '16px 8px' }}>{t('v5.studio.pick.loading')}</div>
            : library.self_items.length === 0 ? <div style={{ fontSize: 12.5, color: 'var(--ink-3)', padding: '16px 8px' }}>{t('v5.studio.pick.empty')}</div>
            : library.self_items.map(entry => (
              <div key={entry.path} style={rowStyle}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.path}</div>
                  <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>{entry.kind}</div>
                </div>
                <span onClick={() => { if (!addedKeys.has(entry.path) && busyKey !== entry.path) void add(entry.path, { type: 'self_ref', ref: entry.path }); }}>{rowButton(entry.path)}</span>
              </div>
            ))
          )}
          {!failed && tab === 'diary' && (
            diary === null ? <div style={{ fontSize: 12.5, color: 'var(--ink-3)', padding: '16px 8px' }}>{t('v5.studio.pick.loading')}</div>
            : diary.length === 0 ? <div style={{ fontSize: 12.5, color: 'var(--ink-3)', padding: '16px 8px' }}>{t('v5.studio.pick.empty')}</div>
            : diary.map(entry => (
              <div key={entry.date} style={rowStyle}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>{entry.date}</div>
                </div>
                <span onClick={() => { if (!addedKeys.has(entry.date) && busyKey !== entry.date) void add(entry.date, { type: 'diary_ref', ref: entry.date, title: entry.title }); }}>{rowButton(entry.date)}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
