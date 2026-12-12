/* ============================================================
 * MuseCanvas — 创作空间画布（工单 Phase 3B）
 * 卡片类型：便签（可编辑，revision 防覆盖）、共写数据（清单可
 * 勾选 / 表格 / 原始结构）、HTML 小组件与产物（展开时走现有
 * preview 通道拿正文，用 sandbox="" 的 iframe 隔离渲染，严禁
 * dangerouslySetInnerHTML）、self 文件与日记引用（真实接口）。
 * ============================================================ */

import { Suspense, useEffect, useState, useRef, type CSSProperties } from 'react';
import { readStudioSpaceFile, saveStudioFileOriginal, type StudioItem, type StudioLibraryArtifact, type StudioSpace } from '../../../shared/api/studio';
import {readChatArtifactSource, previewChatImage, downloadChatArtifact} from '../../../shared/api/chatArtifacts';
import {save} from '@tauri-apps/plugin-dialog';
import {fileKind,textMode,pageCursor,type TextMode} from '../../../shared/filePreview';
import {FileDocument, OfflineProjectPreview} from '../../../shared/chat/FileDocument';
import {PreviewDialog, PreviewDownload} from '../../../shared/chat/PreviewDialog';
import { AssistantMarkdown } from '../../../shared/chat/AssistantMarkdown';
import { useI18n } from '../../../shared/i18n';
import { DesignedStudioView } from './DesignedStudioView';
import { asChecklist, asTable, fileExtension, fileMetadata, formatFileSize, itemFallbackTitle, noteText, widgetArtifactId, widgetKind } from '../studioModel';

export interface MuseCanvasProps {
  space: StudioSpace;
  active?: boolean;
  artifactById: ReadonlyMap<string, StudioLibraryArtifact>;
  noteOpen: boolean;
  onNoteOpenChange: (open: boolean) => void;
  onAddNote: (text: string) => Promise<boolean>;
  onRemoveItem: (item: StudioItem) => Promise<void>;
  onSaveNote: (item: StudioItem, text: string) => Promise<boolean>;
  onSaveFile?: (item: StudioItem, text: string) => Promise<boolean>;
  onToggleChecklist: (item: StudioItem, index: number) => Promise<boolean>;
  onViewSelfItem: (path: string) => void;
  onOpenDiary: (date: string) => void;
}

const cardStyle: CSSProperties = {
  background: 'var(--paper)', border: '1px solid var(--paper-edge)', borderRadius: 14,
  padding: 16, boxShadow: '0 6px 24px rgba(0,0,0,0.04)',
  display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0,
};

function TypeTag({ children, background }: { children: string; background: string }) {
  return (
    <span style={{ padding: '2px 8px', borderRadius: 999, background, color: 'var(--ink-2)', fontSize: 10, flexShrink: 0 }}>{children}</span>
  );
}

type PreviewState =
  | { kind: 'none' }
  | { kind: 'loading' }
  | {kind:'document'; mode:TextMode; content:string}
  | { kind: 'image'; src: string }
  | { kind: 'file'; content: string; truncated: boolean; loadingMore: boolean; next:number; revision?:number; readFailed?:boolean }
  | { kind: 'error' };

function ItemCard({ spaceId, item, artifact, onRemoveItem, onSaveNote, onSaveFile, onToggleChecklist, onViewSelfItem, onOpenDiary, designed, active }: {
  spaceId: string;
  designed?: boolean;
  active: boolean;
  item: StudioItem;
  artifact: StudioLibraryArtifact | undefined;
  onRemoveItem: (item: StudioItem) => Promise<void>;
  onSaveNote: (item: StudioItem, text: string) => Promise<boolean>;
  onSaveFile?: (item: StudioItem, text: string) => Promise<boolean>;
  onToggleChecklist: (item: StudioItem, index: number) => Promise<boolean>;
  onViewSelfItem: (path: string) => void;
  onOpenDiary: (date: string) => void;
}) {
  const { t } = useI18n();
  const [preview, setPreview] = useState<PreviewState>({ kind: 'none' });
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const title = itemFallbackTitle(item);
  const kind = widgetKind(item);
  const checklist = item.type === 'widget' && kind === 'structured' ? asChecklist(item.data?.value) : null;
  const table = item.type === 'widget' && kind === 'structured' && !checklist ? asTable(item.data?.value) : null;
  const fileExt = fileExtension(item);
  const fileMeta = fileMetadata(item);
  const request=useRef(0);
  useEffect(() => {
    if (!active) { ++request.current; setPreview({kind:'none'}); }
    return () => { ++request.current; };
  }, [active]);
  const [downloadError,setDownloadError]=useState<''|'old'|'failed'>('');
  const previewArtifactId=item.type==='artifact_ref'?item.ref:widgetArtifactId(item);
  const data=item.data ?? {};
  const artifactName=typeof data.filename==='string'?data.filename:artifact?.filename;
  const mode=fileKind(item.type==='file'?{filename:item.ref,preview_v1:data.preview_v1}:
    item.type==='widget'?{mime:'text/html'}:{
      preview_v1:data.preview_v1 ?? artifact?.preview_v1,
      mime:typeof data.mime==='string'?data.mime:artifact?.mime,filename:artifactName});
  const isHtmlFile=item.type==='file' && mode==='html';
  const canPreview=Boolean(previewArtifactId) && (mode==='image'||textMode(mode));
  const saveOriginal=async()=>{
    setDownloadError('');
    try {
      if(item.type==='file') { await saveStudioFileOriginal(spaceId,item.id); return; }
      if(!previewArtifactId) return;
      const path=await save({defaultPath:artifactName || 'artifact'});
      if(path) await downloadChatArtifact(previewArtifactId,path);
    } catch(error) {setDownloadError(String(error).includes('requires a current server')?'old':'failed');}
  };
  const closePreview = () => { ++request.current; setEditing(false); setPreview({kind:'none'}); };
  const togglePreview = async () => {
    const seq=++request.current;
    if (preview.kind !== 'none') { closePreview(); return; }
    if (item.type === 'file') {
      setPreview({ kind: 'loading' });
      try {
        const first = await readStudioSpaceFile(spaceId, item.id, 0);
        if (seq !== request.current) return;
        const revision = first.item?.revision;
        let content = first.content, truncated = first.truncated;
        let next = truncated ? pageCursor(0, content, first.next_offset) : 0;
        for (let pages = 1; isHtmlFile && truncated; ++pages) {
          if (pages >= 100 || content.length > 2*1024*1024 || revision == null) throw Error('incomplete_file');
          const page = await readStudioSpaceFile(spaceId, item.id, next);
          if (seq !== request.current) return;
          if (page.item?.revision !== revision || !page.content) throw Error('incomplete_file');
          truncated = page.truncated;
          next = truncated ? pageCursor(next, page.content, page.next_offset) : 0;
          content += page.content;
        }
        if (content.length > 2*1024*1024) throw Error('preview_too_large');
        setPreview({ kind: 'file', next, revision, content, truncated, loadingMore: false });
      } catch {
        if (seq===request.current) setPreview({ kind: 'error' });
      }
      return;
    }
    if (!previewArtifactId) return;
    setPreview({ kind: 'loading' });
    try {
      if(mode==='image') {
        const src=await previewChatImage(previewArtifactId);
        if(seq===request.current) setPreview({kind:'image',src});
      } else if(textMode(mode)) {
        const content=await readChatArtifactSource(previewArtifactId);
        if(seq===request.current) setPreview({kind:'document',mode,content});
      }
    } catch {
      if(seq===request.current) setPreview({kind:'error'});
    }
  };

  const loadMoreFile = async () => {
    if (preview.kind !== 'file' || !preview.truncated || preview.loadingMore) return;
    const seq=++request.current, offset=preview.next;
    setPreview({...preview,loadingMore:true,readFailed:false});
    try {
      const res=await readStudioSpaceFile(spaceId,item.id,offset);
      if(seq!==request.current) return;
      if(preview.revision!=null && res.item?.revision!=null && preview.revision!==res.item.revision) {
        setPreview({kind:'error'}); return;
      }
      if(!res.content || preview.content.length+res.content.length>2*1024*1024) throw Error('incomplete_file');
      const next=res.truncated?pageCursor(offset,res.content,res.next_offset):0;
      setPreview(prev=>prev.kind==='file'?{...prev,next,content:prev.content+res.content,truncated:res.truncated,loadingMore:false}:prev);
    } catch {
      if(seq===request.current) setPreview(prev=>prev.kind==='file'?{...prev,loadingMore:false,readFailed:true}:prev);
    }
  };

  const smallBtn: CSSProperties = {
    padding: '4px 9px', borderRadius: 7, border: '1px solid var(--paper-edge)',
    background: 'var(--paper-2)', color: 'var(--ink-2)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5,
  };

  return (
    <article style={item.type === 'note' ? { ...cardStyle, background: 'var(--copper-soft)' } : cardStyle}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="serif" style={{ flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {title || (item.type === 'file' ? t('v5.studio.file.badge') : t('v5.studio.widget.structured'))}
        </span>
        {item.type === 'note' && <TypeTag background="var(--paper)">✎</TypeTag>}
        {item.type === 'widget' && <TypeTag background="var(--green-soft)">{kind === 'structured' ? t('v5.studio.widget.structured') : 'HTML'}</TypeTag>}
        {item.type === 'artifact_ref' && <TypeTag background="var(--blue-soft)">{artifact?.mime ?? ''}</TypeTag>}
        {item.type === 'self_ref' && <TypeTag background="var(--green-soft)">{t('v5.studio.pick.selfItems')}</TypeTag>}
        {item.type === 'diary_ref' && <TypeTag background="var(--copper-soft)">{item.ref ?? ''}</TypeTag>}
        {item.type === 'file' && <TypeTag background="var(--blue-soft)">{fileExt || t('v5.studio.file.badge')}</TypeTag>}
        {(previewArtifactId || item.type==='file') && <PreviewDownload onClick={()=>void saveOriginal()}/>}
        <button type="button" aria-label={t('v5.studio.item.remove')} title={t('v5.studio.item.remove')}
          onClick={() => { if (confirmingRemove) { void onRemoveItem(item); } else { setConfirmingRemove(true); window.setTimeout(() => setConfirmingRemove(false), 2600); } }}
          style={{ ...smallBtn, color: confirmingRemove ? '#b3402e' : 'var(--ink-3)', borderColor: confirmingRemove ? '#b3402e' : 'var(--paper-edge)' }}>
          {confirmingRemove ? t('v5.studio.item.confirmRemove') : '×'}
        </button>
      </div>

      {item.type === 'note' && !editing && (
        <>
          <div style={{ fontSize: 13, lineHeight: 1.85, color: 'var(--ink-2)' }}>
            <AssistantMarkdown variant="document" disableLinks={designed} text={noteText(item)} />
          </div>
          <div>
            <button type="button" style={smallBtn} onClick={() => { setDraft(noteText(item)); setEditing(true); }}>{t('v5.studio.note.edit')}</button>
          </div>
        </>
      )}
      {item.type === 'note' && editing && (
        <>
          <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={4} autoFocus style={{
            width: '100%', padding: '8px 10px', border: '1px solid var(--paper-edge)', borderRadius: 8,
            background: 'var(--paper)', color: 'var(--ink)', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.7, resize: 'vertical',
          }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" style={smallBtn} onClick={async () => { if (await onSaveNote(item, draft)) setEditing(false); }}>{t('v5.studio.note.saveEdit')}</button>
            <button type="button" style={smallBtn} onClick={() => setEditing(false)}>{t('v5.studio.cancel')}</button>
          </div>
        </>
      )}

      {checklist && (
        <div>
          {checklist.map((entry, index) => (
            <label key={index} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--paper-edge)', fontSize: 13, color: 'var(--ink)', cursor: 'pointer' }}>
              <input type="checkbox" checked={entry.done} onChange={() => void onToggleChecklist(item, index)} style={{ accentColor: 'var(--forest)', width: 15, height: 15 }} />
              <span style={entry.done ? { textDecoration: 'line-through', color: 'var(--ink-3)' } : undefined}>
                <AssistantMarkdown inline allowTags={false} disableLinks={designed} text={entry.text} />
              </span>
            </label>
          ))}
        </div>
      )}
      {table && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr>{table.columns.map(col => <th key={col} style={{ textAlign: 'left', padding: '7px 8px', borderBottom: '1px solid var(--paper-edge)', color: 'var(--ink-3)', fontWeight: 500, fontSize: 11 }}>{col}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.map((row, ri) => (
                <tr key={ri}>{row.map((cell, ci) => <td key={ci} style={{ padding: '7px 8px', borderBottom: '1px solid var(--paper-edge)', color: 'var(--ink)' }}><AssistantMarkdown inline allowTags={false} disableLinks={designed} text={cell} /></td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {item.type === 'widget' && kind === 'structured' && !checklist && !table && (
        typeof item.data?.value === 'string' ? (
          <div style={{ fontSize: 12.5, lineHeight: 1.75, color: 'var(--ink-2)', maxHeight: 280, overflow: 'auto' }}>
            <AssistantMarkdown variant="document" disableLinks={designed} text={item.data.value} />
          </div>
        ) : (
          <pre style={{ margin: 0, fontSize: 11.5, lineHeight: 1.7, color: 'var(--ink-2)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 260, overflow: 'auto' }}>
            {JSON.stringify(item.data?.value ?? null, null, 2)}
          </pre>
        )
      )}

      {item.type === 'self_ref' && (
        <div>
          <button type="button" style={smallBtn} onClick={() => item.ref && onViewSelfItem(item.ref)}>{t('v5.studio.selfItem.open')}</button>
        </div>
      )}
      {item.type === 'diary_ref' && (
        <div>
          <button type="button" style={smallBtn} onClick={() => item.ref && onOpenDiary(item.ref)}>{t('v5.studio.diary.open')}</button>
        </div>
      )}

      {item.type === 'file' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--ink-3)' }}>
            {item.title && item.ref && item.title !== item.ref && (
              <span className="mono" style={{ color: 'var(--ink-2)' }}>{item.ref}</span>
            )}
            {fileMeta.sizeBytes !== null && <span>{formatFileSize(fileMeta.sizeBytes)}</span>}
            {fileMeta.chars !== null && <span>{fileMeta.chars} {t('v5.studio.file.charsSuffix')}</span>}
          </div>
        </>
      )}

      {((item.type === 'file' && textMode(mode)) || canPreview) ? (
        <div><button type="button" style={smallBtn} onClick={() => void togglePreview()}>{t('v5.studio.widget.openPreview')}</button></div>
      ) : (item.type === 'file' || previewArtifactId) && (
        <span style={{color:'var(--ink-3)',fontSize:12}}>{t('filePreview.download')}</span>
      )}
      {downloadError && preview.kind==='none' && <span role="alert">{t(downloadError==='old'?'filePreview.serverOld':'chat.artifacts.downloadFailed')}</span>}

      {active && preview.kind !== 'none' && (
        <PreviewDialog filename={artifactName || title} onClose={closePreview} onDownload={()=>void saveOriginal()}>
          {preview.kind === 'loading' && <div className="file-preview-status" role="status">{t('common.loading')}</div>}
          {preview.kind === 'error' && <div className="file-preview-status" role="status">
            {item.type === 'file' ? t('v5.studio.file.previewUnavailable') : t('v5.studio.widget.previewUnavailable')}
          </div>}
          {downloadError && <div className="file-preview-status" role="status">{t(downloadError==='old'?'filePreview.serverOld':'chat.artifacts.downloadFailed')}</div>}
          {preview.kind==='image' && <div className="file-document-reading"><img src={preview.src} alt={title} style={{display:'block',maxWidth:'100%',height:'auto',margin:'0 auto'}}/></div>}
          {preview.kind==='document' && <FileDocument filename={artifactName || title} kind={preview.mode} content={preview.content}/>}
          {preview.kind==='file' && textMode(mode) && (editing ? (
            <>
              <textarea aria-label={title} value={draft} onChange={e => setDraft(e.target.value)} autoFocus className="file-preview-editor" />
              <div className="file-preview-footer">
                <button type="button" style={smallBtn} onClick={async () => {
                  if (onSaveFile && await onSaveFile(item, draft)) {
                    setPreview(prev => prev.kind === 'file' ? { ...prev, content: draft, truncated: false } : prev);
                    setEditing(false);
                  }
                }}>{t('v5.studio.note.saveEdit')}</button>
                <button type="button" style={smallBtn} onClick={() => setEditing(false)}>{t('v5.studio.cancel')}</button>
              </div>
            </>
          ) : (
            <>
              <FileDocument filename={title} kind={mode} content={preview.content}/>
              {preview.truncated ? <div className="file-preview-footer" role="status">
                <span>{t(preview.readFailed?'filePreview.readFailed':'v5.studio.file.truncatedNotice')}</span>
                <button type="button" style={smallBtn} disabled={preview.loadingMore} onClick={()=>void loadMoreFile()}>
                  {t(preview.loadingMore?'common.loading':'v5.studio.file.loadMore')}
                </button>
              </div> : onSaveFile && <div className="file-preview-footer">
                <button type="button" style={smallBtn} onClick={() => { setDraft(preview.content); setEditing(true); }}>{t('v5.studio.note.edit')}</button>
              </div>}
            </>
          ))}
        </PreviewDialog>
      )}
    </article>
  );
}

export function MuseCanvas(props: MuseCanvasProps) {
  const { t } = useI18n();
  const { space } = props;
  const [noteDraft, setNoteDraft] = useState('');
  const [display, setDisplay] = useState<'designed' | 'all' | 'original'>('designed');
  const items = space.items ?? [];
  const view = space.view_v1;
  const project = space.view_project_v1;
  const [failedRevision, setFailedRevision] = useState<number | null>(null);
  const projectFailed = project?.revision === failedRevision;
  const showProject = Boolean(project && !projectFailed && display === 'designed' && props.active !== false);
  const showDesign = Boolean(view && !showProject && display === 'designed');
  const hasDesign = Boolean(view || project);
  const renderItem = (item: StudioItem) => (
    <ItemCard key={item.id} spaceId={space.id} item={item} designed={showDesign} active={props.active !== false}
      artifact={item.ref ? props.artifactById.get(item.ref) : undefined}
      onRemoveItem={props.onRemoveItem} onSaveNote={props.onSaveNote} onSaveFile={props.onSaveFile}
      onToggleChecklist={props.onToggleChecklist} onViewSelfItem={props.onViewSelfItem} onOpenDiary={props.onOpenDiary} />
  );
  const gridStyle: CSSProperties = space.layout === 'list' || (hasDesign && display === 'all')
    ? { display: 'grid', gap: 14, maxWidth: 780, margin: '0 auto' }
    : { display: 'grid', gap: 16, maxWidth: 1180, margin: '0 auto', alignItems: 'start', gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${space.layout === 'grid' ? 250 : 330}px), 1fr))` };

  return (
    <div className="studio-designed-host" data-theme={showDesign ? view?.theme : undefined} style={{
      flex: 1, minHeight: 0, minWidth: 0, overflowY: 'auto', padding: '22px 26px 32px',
      ...(showDesign && view?.background ? { background: view.background } : {}),
    }}>
      {hasDesign && <nav className="studio-view-tools" aria-label={t('v5.studio.view.label')}>
        <button type="button" aria-pressed={display === 'designed'} onClick={() => setDisplay('designed')}>{t('v5.studio.view.designed')}</button>
        <button type="button" aria-pressed={display === 'all'} onClick={() => setDisplay('all')}>{t('v5.studio.view.all')}</button>
        <button type="button" aria-pressed={display === 'original'} onClick={() => setDisplay('original')}>{t('v5.studio.view.original')}</button>
      </nav>}
      {props.noteOpen && (
        <div style={{ maxWidth: 1180, margin: '0 auto 16px', background: 'var(--copper-soft)', border: '1px solid var(--paper-edge)', borderRadius: 12, padding: 14 }}>
          <textarea value={noteDraft} onChange={e => setNoteDraft(e.target.value)} rows={3} autoFocus placeholder={t('v5.studio.note.placeholder')} style={{
            width: '100%', padding: '8px 10px', border: '1px solid var(--paper-edge)', borderRadius: 8,
            background: 'var(--paper)', color: 'var(--ink)', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.7, resize: 'vertical',
          }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button type="button" disabled={!noteDraft.trim()} onClick={async () => { if (await props.onAddNote(noteDraft.trim())) { setNoteDraft(''); props.onNoteOpenChange(false); } }} style={{
              padding: '6px 12px', borderRadius: 8, border: 'none', background: 'var(--forest)', color: 'var(--on-forest)',
              cursor: noteDraft.trim() ? 'pointer' : 'default', fontFamily: 'inherit', fontSize: 12.5, opacity: noteDraft.trim() ? 1 : 0.5,
            }}>{t('v5.studio.note.save')}</button>
            <button type="button" onClick={() => props.onNoteOpenChange(false)} style={{
              padding: '6px 12px', borderRadius: 8, border: '1px solid var(--paper-edge)', background: 'transparent',
              color: 'var(--ink-2)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5,
            }}>{t('v5.studio.cancel')}</button>
          </div>
        </div>
      )}

      {projectFailed && display === 'designed' && <div className="file-preview-status" role="status">{t('filePreview.liveUnavailable')}</div>}
      {project && showProject ? (
        <div className="studio-project-view" key={project.revision}>
          <Suspense fallback={<div className="file-preview-status" role="status">{t('common.loading')}</div>}>
            <OfflineProjectPreview entry={project.entry} files={project.files} onFailure={() => setFailedRevision(project.revision)} />
          </Suspense>
        </div>
      ) : view && showDesign ? (
        <DesignedStudioView view={view} items={items} renderCard={renderItem} />
      ) : items.length === 0 ? (
        <div className="serif" style={{ maxWidth: 1180, margin: '0 auto', fontSize: 14, color: 'var(--ink-3)', fontStyle: 'italic', padding: '26px 4px' }}>
          {t('v5.studio.emptyItems')}
        </div>
      ) : (
        <div style={gridStyle}>
          {items.map(renderItem)}
        </div>
      )}
    </div>
  );
}
