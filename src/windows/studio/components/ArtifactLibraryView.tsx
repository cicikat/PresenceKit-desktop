/* ============================================================
 * ArtifactLibraryView —「全部作品与产物」平铺浏览（Phase 3B）
 * 数据来自 GET /studio/library：一键放入当前空间（真实调
 * POST /spaces/{id}/items）、self 文件可查看正文（安全读取）。
 * ============================================================ */

import { useEffect, useRef, useState } from 'react';
import type { NewStudioItem, StudioLibrary, StudioLibraryArtifact } from '../../../shared/api/studio';
import {fileKind,textMode,type TextPreview} from '../../../shared/filePreview';
import {FileDocument, staticDocument} from '../../../shared/chat/FileDocument';
import {PreviewDialog, PreviewDownload} from '../../../shared/chat/PreviewDialog';
import {save} from '@tauri-apps/plugin-dialog';
import { previewChatImage, readChatArtifactSource, downloadChatArtifact } from '../../../shared/api/chatArtifacts';
import { useI18n } from '../../../shared/i18n';

// Keep full interactive sessions exclusive to the expanded preview.
function HtmlThumbnail({ artifact }: { artifact: StudioLibraryArtifact }) {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void readChatArtifactSource(artifact.id).then(source => {
      if (!cancelled) setHtml(staticDocument(source, true).html);
    }).catch(() => {
      if (!cancelled) setHtml('');
    });
    return () => { cancelled = true; setHtml(null); };
  }, [visible, artifact.id]);

  return <div ref={host} style={{ position: 'relative', width: '100%', height: '100%', display: 'grid', placeItems: 'center' }}>
    {visible && (html ? (
      <iframe title={artifact.filename} sandbox="" referrerPolicy="no-referrer" tabIndex={-1}
        srcDoc={html} style={{ position: 'absolute', inset: 0, width: '400%', height: '400%',
          transform: 'scale(0.25)', transformOrigin: 'top left', border: 0, background: 'white', pointerEvents: 'none' }} />
    ) : <span>{t(html === null ? 'common.loading' : 'chat.artifacts.previewFailed')}</span>)}
  </div>;
}

function LibraryFileActions({artifact,active}:{artifact:StudioLibraryArtifact;active:boolean}) {
  const {t}=useI18n();
  const [doc,setDoc]=useState<TextPreview|null>(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState<''|'save'|'read'>('');
  const mode=fileKind(artifact);
  const sequence = useRef(0);
  useEffect(() => {
    if (!active) { setDoc(null); setBusy(false); }
    return () => { ++sequence.current; };
  }, [active]);
  const open=async()=>{
    if(doc){setDoc(null);return;} if(!textMode(mode) || busy)return;
    const seq = ++sequence.current;
    setBusy(true);setError('');
    try { const content=await readChatArtifactSource(artifact.id); if(seq===sequence.current) setDoc({filename:artifact.filename,kind:mode,content}); }
    catch { if(seq===sequence.current) setError('read'); } finally { if(seq===sequence.current) setBusy(false); }
  };
  const download=async()=>{
    setError('');
    try{const path=await save({defaultPath:artifact.filename});if(path) await downloadChatArtifact(artifact.id,path);}
    catch{setError('save');}
  };
  return <div style={{display:'flex',gap:8,alignItems:'center'}}>
    {textMode(mode) ? <button type="button" aria-busy={busy} onClick={()=>void open()}>{t(doc?'v5.studio.widget.closePreview':'v5.studio.widget.openPreview')}</button> :
      mode!=='image' && <span>{t('filePreview.download')}</span>}
    <span style={{marginInlineStart:'auto'}}><PreviewDownload onClick={()=>void download()} /></span>
    {error && <span role="alert">{t(error==='save'?'chat.artifacts.downloadFailed':'chat.artifacts.previewFailed')}</span>}
    {active && doc && <PreviewDialog filename={doc.filename} onClose={()=>setDoc(null)} onDownload={()=>void download()}>
      <FileDocument {...doc} />
      {error==='save' && <div className="file-preview-status" role="status">{t('chat.artifacts.downloadFailed')}</div>}
    </PreviewDialog>}
  </div>;
}

export function ArtifactLibraryView({ library, active, loading, failed, currentSpaceName, onPutIn, onViewSelfItem, onRetry }: {
  library: StudioLibrary | null;
  active: boolean;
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
                  const kind = fileKind(artifact);
                  return (
                    <div key={artifact.id} style={{ background: 'var(--paper)', border: '1px solid var(--paper-edge)', borderRadius: 13, padding: 15, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ height: 110, borderRadius: 9, background: 'var(--paper-2)', border: '1px solid var(--paper-edge)', display: 'grid', placeItems: 'center', color: 'var(--ink-2)', fontSize: 12, overflow: 'hidden' }}>
                        {kind === 'html' ? active && <HtmlThumbnail key={artifact.revision} artifact={artifact} />
                          : thumb ? <img src={thumb} alt={artifact.filename} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          : kind === 'image' && !thumbFailed.has(artifact.id)
                            ? <button type="button" onClick={() => void loadThumb(artifact.id)} style={{ background: 'transparent', border: 'none', color: 'var(--ink-2)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>{t('v5.studio.widget.openPreview')}</button>
                            : <span>{artifact.mime}</span>}
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{artifact.filename}</div>
                      <div style={{ fontSize: 11, color: 'var(--ink-3)' }}>{artifact.mime}</div>
                      <LibraryFileActions active={active} artifact={artifact}/>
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
