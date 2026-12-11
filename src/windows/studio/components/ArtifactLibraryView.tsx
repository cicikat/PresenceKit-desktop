/* ============================================================
 * ArtifactLibraryView —「全部作品与产物」平铺浏览（Phase 3B）
 * 数据来自 GET /studio/library：一键放入当前空间（真实调
 * POST /spaces/{id}/items）、self 文件可查看正文（安全读取）。
 * ============================================================ */

import { useState } from 'react';
import type { NewStudioItem, StudioLibrary, StudioLibraryArtifact } from '../../../shared/api/studio';
import {fileKind,textMode,type TextPreview} from '../../../shared/filePreview';
import {FileDocument} from '../../../shared/chat/FileDocument';
import {save} from '@tauri-apps/plugin-dialog';
import { previewChatImage, readChatArtifactSource, downloadChatArtifact } from '../../../shared/api/chatArtifacts';
import { useI18n } from '../../../shared/i18n';

function LibraryFileActions({artifact}:{artifact:StudioLibraryArtifact}) {
  const {t}=useI18n();
  const [doc,setDoc]=useState<TextPreview|null>(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState<''|'save'|'read'>('');
  const mode=fileKind(artifact);
  const open=async()=>{
    if(doc){setDoc(null);return;} if(!textMode(mode) || busy)return;
    setBusy(true);setError('');
    try{const content=await readChatArtifactSource(artifact.id);setDoc({filename:artifact.filename,kind:mode,content});}
    catch{setError('read');}finally{setBusy(false);}
  };
  const download=async()=>{
    setError('');
    try{const path=await save({defaultPath:artifact.filename});if(path) await downloadChatArtifact(artifact.id,path);}
    catch{setError('save');}
  };
  return <div>
    {textMode(mode) ? <button type="button" disabled={busy} onClick={()=>void open()}>{t(doc?'v5.studio.widget.closePreview':'v5.studio.widget.openPreview')}</button> :
      mode!=='image' && <span>{t('filePreview.download')}</span>}
    <button type="button" onClick={()=>void download()}>{t('chat.artifacts.download')}</button>
    {error && <span role="alert">{t(error==='save'?'chat.artifacts.downloadFailed':'chat.artifacts.previewFailed')}</span>}
    {doc && <FileDocument {...doc} showSource/>}
  </div>;
}

export function ArtifactLibraryView({ library, loading, failed, currentSpaceName, onPutIn, onViewSelfItem, onRetry }: {
  library: StudioLibrary | null;
  loading: boolean;
  failed: boolean;
  currentSpaceName: string | null;
  onPutIn: (item: NewStudioItem) => Promise<boolean>;
  onViewSelfItem: (path: string) => void;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const [addedKeys, setAddedKeys] = useState<ReadonlySet<string>>(new Set());
  const [thumbs, setThumbs] = useState<ReadonlyMap<string, string>>(new Map());
  const [thumbFailed, setThumbFailed] = useState<ReadonlySet<string>>(new Set());

  const putIn = async (key: string, item: NewStudioItem) => {
    if (await onPutIn(item)) setAddedKeys(prev => new Set(prev).add(key));
  };

  const loadThumb = async (id: string) => {
    try {
      const src = await previewChatImage(id);
      setThumbs(prev => new Map(prev).set(id, src));
    } catch {
      setThumbFailed(prev => new Set(prev).add(id));
    }
  };

  const putInButton = (key: string, item: NewStudioItem) => {
    const added = addedKeys.has(key);
    return (
      <button type="button" disabled={!currentSpaceName || added} onClick={() => void putIn(key, item)} style={{
        padding: '5px 11px', borderRadius: 7, border: '1px solid var(--paper-edge)', fontSize: 12, fontFamily: 'inherit',
        background: added ? 'var(--green-soft)' : 'var(--paper-2)', color: 'var(--ink)',
        cursor: !currentSpaceName || added ? 'default' : 'pointer', opacity: !currentSpaceName ? 0.55 : 1,
      }}>{added ? t('v5.studio.pick.added') : t('v5.studio.library.putIn')}</button>
    );
  };

  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '22px 26px 32px', background: 'var(--paper-2)' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>
        <h2 className="serif" style={{ fontSize: 19, fontWeight: 600, margin: '0 0 4px', color: 'var(--ink)' }}>{t('v5.studio.library.title')}</h2>
        <p style={{ fontSize: 12, color: 'var(--ink-2)', margin: '0 0 6px' }}>{t('v5.studio.library.subtitle')}</p>
        {!currentSpaceName && <p style={{ fontSize: 12, color: 'var(--ink-3)', margin: '0 0 6px' }}>{t('v5.studio.library.noSpace')}</p>}

        {loading && <div style={{ fontSize: 12.5, color: 'var(--ink-3)', padding: '18px 0' }}>{t('v5.studio.pick.loading')}</div>}
        {failed && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '18px 0' }}>
            <span style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>{t('v5.studio.unavailable')}</span>
            <button type="button" onClick={onRetry} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid var(--paper-edge)', background: 'var(--paper)', color: 'var(--ink)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>{t('v5.studio.retry')}</button>
          </div>
        )}

        {library && (
          <>
            <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.2, margin: '16px 0 10px' }}>{t('v5.studio.library.artifacts')}</div>
            {library.artifacts.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{t('v5.studio.library.empty')}</div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 14 }}>
                {library.artifacts.map(artifact => {
                  const thumb = thumbs.get(artifact.id);
                  const isImage = fileKind(artifact)==='image';
                  return (
                    <div key={artifact.id} style={{ background: 'var(--paper)', border: '1px solid var(--paper-edge)', borderRadius: 13, padding: 15, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ height: 110, borderRadius: 9, background: 'var(--paper-2)', border: '1px solid var(--paper-edge)', display: 'grid', placeItems: 'center', color: 'var(--ink-2)', fontSize: 12, overflow: 'hidden' }}>
                        {thumb ? <img src={thumb} alt={artifact.filename} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          : isImage && !thumbFailed.has(artifact.id)
                            ? <button type="button" onClick={() => void loadThumb(artifact.id)} style={{ background: 'transparent', border: 'none', color: 'var(--ink-2)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>{t('v5.studio.widget.openPreview')}</button>
                            : <span>{artifact.mime}</span>}
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{artifact.filename}</div>
                      <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>{artifact.mime}</div>
                      <LibraryFileActions artifact={artifact}/>
                      <div>{putInButton(artifact.id, { type: 'artifact_ref', ref: artifact.id, title: artifact.filename })}</div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.2, margin: '22px 0 10px' }}>{t('v5.studio.library.selfItems')}</div>
            {library.self_items.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>{t('v5.studio.pick.empty')}</div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {library.self_items.map(entry => (
                  <div key={entry.path} style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'var(--paper)', border: '1px solid var(--paper-edge)', borderRadius: 10, padding: '10px 14px' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.path}</div>
                      <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>{entry.kind}</div>
                    </div>
                    <button type="button" onClick={() => onViewSelfItem(entry.path)} style={{ padding: '5px 11px', borderRadius: 7, border: '1px solid var(--paper-edge)', background: 'var(--paper-2)', color: 'var(--ink)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>{t('v5.studio.selfItem.open')}</button>
                    {putInButton(`self:${entry.path}`, { type: 'self_ref', ref: entry.path })}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
