import { memo } from 'react';
import { ReadCache } from '../../shared/api/readCache';
import { useViewActive } from '../../shared/ui/RetainedView';
import { wsClient } from '../../shared/api/ws';
/* ============================================================
 * StudioWindow — v5「创作空间 Muse Studio」（工单 Phase 3B）
 * 左侧可收起空间栏 + 顶部操作 + 主画布；全部数据走后端契约
 * /spaces、/studio/library、/studio/self-item（Tauri command
 * 桥）。后端未部署/连不上时呈现诚实未接入态，不放假空间。
 * 界面不出现 task_id / 审批流 / 权限矩阵等 B 端残留。
 * ============================================================ */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addStudioItem, deleteStudioItem, deleteStudioSpace, getStudioSpace,
  isStudioRevisionConflict, listStudioSpaces, loadStudioLibrary, loadStudioSelfItem, updateStudioItem,
  type NewStudioItem, type StudioItem, type StudioLibrary, type StudioSpace, type StudioSelfItemContent,
} from '../../shared/api/studio';
import { getActiveCharacterInfo } from '../../shared/activeCharacter';
import { getUIPref, setUIPref } from '../../shared/uiPreferences';
import { useI18n } from '../../shared/i18n';
import { MuseCanvas } from './components/MuseCanvas';
import { PickExistingModal } from './components/PickExistingModal';
import { ArtifactLibraryView } from './components/ArtifactLibraryView';
import { isProsePreviewFile, toggleChecklistEntry } from './studioModel';
import { AssistantMarkdown } from '../../shared/chat/AssistantMarkdown';

type ViewState = 'loading' | 'ready' | 'error';
type StudioView = 'space' | 'library';

async function refreshStudioDetail(spaceId: string, previous: StudioSpace | null) {
  const next = await getStudioSpace(spaceId);
  const candidate = next?.view_project_v1, prior = previous?.view_project_v1;
  if (!next || !candidate || !prior || candidate.revision !== prior.revision || candidate.entry !== prior.entry) return next;
  const names = Object.keys(candidate.files);
  // Do not restart an open project just because the detail poll produced fresh JSON.
  return names.length === Object.keys(prior.files).length && names.every(name => candidate.files[name] === prior.files[name])
    ? { ...next, view_project_v1: prior } : next;
}

async function openDiaryDetail(date: string): Promise<void> {
  const charId = getActiveCharacterInfo().id || '';
  const safeCharId = charId.replace(/[^a-zA-Z0-9_-]/g, c => `u${c.codePointAt(0)!.toString(16)}`);
  const label = `diary-detail-${safeCharId}-${date}`;
  const params = new URLSearchParams({ window: 'diary-detail', date, char: charId });
  try {
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const existing = await WebviewWindow.getByLabel(label);
    if (existing) { await existing.setFocus(); return; }
    const win = new WebviewWindow(label, {
      url: `index.html?${params.toString()}`, title: date,
      width: 520, height: 600, decorations: false, resizable: true, focus: true, visible: false,
    });
    win.once('tauri://error', event => console.error('[studio] diary window failed', event));
  } catch (error) {
    console.error('[studio] diary window failed', error);
  }
}

export const StudioWindow = memo(function StudioWindow({ onAskBuild, navOpen, onToggleNav }: { onAskBuild: () => void; navOpen: boolean; onToggleNav: () => void }) {
  const { t } = useI18n();
  const active = useViewActive();
  const charId=getActiveCharacterInfo().id;
  const loadedAt = useRef<number | null>(null);
  const reloadInFlight = useRef<Promise<void> | null>(null);
  const libraryInFlight = useRef<Promise<void> | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [viewState, setViewState] = useState<ViewState>('loading');
  const [view, setView] = useState<StudioView>('space');
  const [spaces, setSpaces] = useState<StudioSpace[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(() => getUIPref<string | null>('studio.selectedSpaceId', null));
  const detailReaders = useRef(new Map<string, ReadCache<StudioSpace | null>>());
  const selectedRef = useRef(selectedId); selectedRef.current = selectedId;
  const [detail, setDetail] = useState<StudioSpace | null>(null);
  const [verifiedSpace, setVerifiedSpace] = useState<string | null>(null);
  const [detailFailed, setDetailFailed] = useState<string | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [library, setLibrary] = useState<StudioLibrary | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryFailed, setLibraryFailed] = useState(false);
  const [selfViewer, setSelfViewer] = useState<StudioSelfItemContent | null>(null);
  const [selfBusy,setSelfBusy]=useState(false);
  const selfSeq=useRef(0);
  useEffect(()=>{ ++selfSeq.current; setSelfBusy(false); setSelfViewer(null); },[charId]);
  const noticeTimer = useRef<number | undefined>(undefined);

  const flashNotice = useCallback((message: string) => {
    setNotice(message);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4200);
  }, []);

  const artifactById = useMemo(() => {
    const map = new Map<string, NonNullable<StudioLibrary['artifacts'][number]>>();
    for (const artifact of library?.artifacts ?? []) map.set(artifact.id, artifact);
    return map;
  }, [library]);

  const detailReader = useCallback((spaceId: string) => {
    let reader = detailReaders.current.get(spaceId);
    if (!reader) {
      reader = new ReadCache<StudioSpace | null>(); detailReaders.current.set(spaceId, reader);
      if (detailReaders.current.size > 32) { const oldest = detailReaders.current.keys().next().value; if (oldest) detailReaders.current.delete(oldest); }
    }
    return reader;
  }, []);
  const loadDetail = useCallback(async (spaceId: string) => {
    const reader = detailReader(spaceId);
    const previous = reader.get().data;
    reader.invalidate(); // Mutation results supersede any older in-flight projection.
    await reader.read(() => refreshStudioDetail(spaceId, previous), 60_000, true);
    const { data, error } = reader.get();
    if (mounted.current && selectedRef.current === spaceId) {
      setDetail(error ? null : data);
      setDetailFailed(error || !data ? spaceId : null);
    }
    if (error || !data) throw new Error('studio detail unavailable');
  }, [detailReader]);

  const loadSpaces = useCallback(async (keepSelection: boolean) => {
    const list = await listStudioSpaces();
    if (!mounted.current) return;
    setSpaces(list);
    setSelectedId(prev => {
      const wanted = keepSelection ? prev : getUIPref<string | null>('studio.selectedSpaceId', null);
      const next = list.some(space => space.id === wanted) ? wanted : (list[0]?.id ?? null);
      if (next) setUIPref('studio.selectedSpaceId', next);
      return next;
    });
  }, []);

  const reloadAll = useCallback((force = true): Promise<void> => {
    if (reloadInFlight.current) return reloadInFlight.current;
    if (!force && loadedAt.current !== null && Date.now() - loadedAt.current < 60_000) return Promise.resolve();
    if (loadedAt.current === null) setViewState('loading');
    const work = loadSpaces(false).then(() => {
      if (!mounted.current) return;
      loadedAt.current = Date.now(); setViewState('ready');
    }).catch(() => {
      if (!mounted.current) return;
      if (loadedAt.current === null) setViewState('error');
      else flashNotice(t('v5.studio.error.generic'));
    }).finally(() => { if (reloadInFlight.current === work) reloadInFlight.current = null; });
    reloadInFlight.current = work;
    return work;
  }, [loadSpaces, flashNotice, t]);

  useEffect(() => {
    if (!active) return;
    void reloadAll(false);
    const timer = window.setInterval(() => void reloadAll(false), 60_000);
    const off = wsClient.on('state', state => { if (state === 'connected') void reloadAll(); });
    return () => { clearInterval(timer); off(); };
  }, [active, reloadAll]);

  // Never borrow a previous visit's in-flight grant when a retained view is restored.
  useEffect(() => {
    if (!active || view !== 'space' || !selectedId) return;
    return () => { detailReaders.current.get(selectedId)?.invalidate(); };
  }, [active, view, selectedId]);

  useEffect(() => {
    if (!active || view !== 'space' || viewState !== 'ready' || !selectedId) {
      setVerifiedSpace(null);
      if (viewState !== 'ready' || !selectedId) setDetail(null);
      return;
    }
    const reader = detailReader(selectedId);
    const cached = reader.get();
    setDetail(previous => cached.error ? null : cached.data ?? (previous?.id === selectedId ? previous : null));
    setDetailFailed(null);
    let disposed = false;
    // An externally removed artifact can invalidate a published design without changing the space revision.
    void reader.read(() => refreshStudioDetail(selectedId, cached.data), 60_000, true).then(() => {
      if (disposed || reader.get().loading) return;
      const { data, error } = reader.get();
      setDetail(error ? null : data);
      setVerifiedSpace(error || !data ? null : selectedId);
      setDetailFailed(error || !data ? selectedId : null);
    });
    return () => { disposed = true; };
  }, [active, view, viewState, selectedId, spaces, detailReader]);

  const ensureLibrary = useCallback((force = false): Promise<void> => {
    if (libraryInFlight.current) return libraryInFlight.current;
    if (!force && (library || libraryFailed)) return Promise.resolve();
    setLibraryLoading(true); setLibraryFailed(false);
    const work = loadStudioLibrary().then(next => { if (mounted.current) setLibrary(next); })
      .catch(() => { if (mounted.current) setLibraryFailed(true); })
      .finally(() => { if (libraryInFlight.current === work) libraryInFlight.current = null; if (mounted.current) setLibraryLoading(false); });
    libraryInFlight.current = work;
    return work;
  }, [library, libraryFailed]);

  useEffect(() => { if (active && view === 'library') void ensureLibrary(); }, [active, view, ensureLibrary]);
  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  const selectSpace = (spaceId: string) => {
    if (spaceId !== selectedId) setVerifiedSpace(null);
    const cached = detailReaders.current.get(spaceId)?.get();
    setDetail(cached?.error ? null : cached?.data ?? null);
    setSelectedId(spaceId);
    setUIPref('studio.selectedSpaceId', spaceId);
    setView('space');
    setConfirmDelete(false);
  };

  const handleDeleteSpace = async () => {
    if (!selectedId) return;
    try {
      await deleteStudioSpace(selectedId);
      setDetail(null);
      setSelectedId(null);
      await loadSpaces(false);
    } catch {
      flashNotice(t('v5.studio.error.generic'));
    } finally {
      setConfirmDelete(false);
    }
  };

  const addItem = useCallback(async (item: NewStudioItem): Promise<boolean> => {
    if (!selectedId) return false;
    try {
      await addStudioItem(selectedId, item);
      await loadDetail(selectedId);
      const list = await listStudioSpaces();
      setSpaces(list);
      return true;
    } catch {
      flashNotice(t('v5.studio.error.generic'));
      return false;
    }
  }, [selectedId, loadDetail, flashNotice, t]);

  const handleAddNote = useCallback(async (text: string): Promise<boolean> => {
    return addItem({ type: 'note', data: { text } });
  }, [addItem]);

  const handleRemoveItem = useCallback(async (item: StudioItem) => {
    if (!selectedId) return;
    try {
      await deleteStudioItem(selectedId, item.id);
      await loadDetail(selectedId);
      setSpaces(await listStudioSpaces());
    } catch {
      flashNotice(t('v5.studio.error.generic'));
    }
  }, [selectedId, loadDetail, flashNotice, t]);

  const handleSaveNote = useCallback(async (item: StudioItem, text: string): Promise<boolean> => {
    if (!selectedId) return false;
    try {
      await updateStudioItem(selectedId, item.id, { data: { text }, expected_revision: item.revision });
      await loadDetail(selectedId);
      return true;
    } catch (error) {
      if (isStudioRevisionConflict(error)) {
        flashNotice(t('v5.studio.error.conflict'));
        await loadDetail(selectedId);
      } else {
        flashNotice(t('v5.studio.error.generic'));
      }
      return false;
    }
  }, [selectedId, loadDetail, flashNotice, t]);

  const handleSaveFile = handleSaveNote;

  const handleToggleChecklist = useCallback(async (item: StudioItem, index: number): Promise<boolean> => {
    if (!selectedId) return false;
    const nextValue = toggleChecklistEntry(item.data?.value, index);
    try {
      await updateStudioItem(selectedId, item.id, {
        data: { ...(item.data ?? {}), value: nextValue },
        expected_revision: item.revision,
      });
      await loadDetail(selectedId);
      return true;
    } catch (error) {
      if (isStudioRevisionConflict(error)) {
        flashNotice(t('v5.studio.error.conflict'));
        await loadDetail(selectedId);
      } else {
        flashNotice(t('v5.studio.error.generic'));
      }
      return false;
    }
  }, [selectedId, loadDetail, flashNotice, t]);

  const viewSelfItem = useCallback(async (path: string) => {
    const seq=++selfSeq.current,scope=getActiveCharacterInfo().id; setSelfBusy(false);
    try {
      const content = await loadStudioSelfItem(path);
      if (seq===selfSeq.current && scope===getActiveCharacterInfo().id) setSelfViewer(content);
    } catch {
      flashNotice(t('v5.studio.error.generic'));
    }
  }, [flashNotice, t]);
  const readMoreSelf=async()=>{
    const prev=selfViewer,offset=prev?.next_offset;
    if(!prev || !offset || !prev.truncated || selfBusy) return;
    const seq=++selfSeq.current,scope=getActiveCharacterInfo().id;setSelfBusy(true);
    try {
      const page=await loadStudioSelfItem(prev.path,offset);
      if(seq!==selfSeq.current || scope!==getActiveCharacterInfo().id) return;
      if(page.path!==prev.path || page.revision!==prev.revision || !page.content || prev.content.length+page.content.length>2*1024*1024) throw Error('self_page_changed');
      setSelfViewer({...page,content:prev.content+page.content});
    }catch {if(seq===selfSeq.current) flashNotice(t('filePreview.readFailed'));}
    finally {if(seq===selfSeq.current) setSelfBusy(false);}
  };


  const currentSpace = spaces.find(space => space.id === selectedId) ?? null;
  const headBtn = {
    padding: '7px 12px', borderRadius: 8, border: '1px solid var(--paper-edge)', background: 'var(--paper-2)',
    color: 'var(--ink)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12.5,
  } as const;

  return (
    <div style={{ display: 'flex', flex: 1, minHeight: 0, height: '100%', background: 'var(--paper)' }}>
      {navOpen && (
        <aside style={{
          width: 232, flexShrink: 0, minHeight: 0, overflowY: 'auto',
          background: 'var(--paper-3)', borderRight: '1px solid var(--paper-edge)',
          display: 'flex', flexDirection: 'column', padding: '20px 14px 16px',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, padding: '0 4px' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-3)', letterSpacing: 1.2 }}>{t('v5.studio.kicker')}</div>
              <div className="serif" style={{ fontSize: 20, fontWeight: 600, margin: '5px 0 4px' }}>{t('v5.studio.title')}</div>
            </div>
            <button type="button" onClick={onToggleNav} title={t('v5.studio.collapse')} aria-label={t('v5.studio.collapse')} style={{
              width: 26, height: 26, borderRadius: 7, flexShrink: 0, background: 'transparent',
              border: '1px solid var(--paper-edge)', color: 'var(--ink-2)', cursor: 'pointer', fontSize: 14, lineHeight: 1, fontFamily: 'inherit',
            }}>«</button>
          </div>

          <div className="mono" style={{ fontSize: 9, color: 'var(--ink-3)', letterSpacing: 1.2, margin: '18px 4px 6px' }}>{t('v5.studio.group.spaces')}</div>
          <nav style={{ display: 'grid', gap: 4 }}>
            {spaces.map(space => {
              const active = view === 'space' && space.id === selectedId;
              return (
                <button key={space.id} type="button" aria-pressed={active} onClick={() => selectSpace(space.id)} style={{
                  display: 'flex', alignItems: 'center', gap: 8, padding: '9px 10px', borderRadius: 9,
                  border: '1px solid transparent', cursor: 'pointer', textAlign: 'left',
                  background: active ? 'var(--paper)' : 'transparent',
                  borderColor: active ? 'var(--paper-edge)' : 'transparent',
                  color: active ? 'var(--ink)' : 'var(--ink-2)', fontFamily: 'inherit', fontSize: 13, fontWeight: active ? 600 : 500,
                }}>
                  <span aria-hidden="true">❖</span>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{space.name}</span>
                  <span style={{ fontSize: 10.5, color: 'var(--ink-3)' }}>{space.item_count}</span>
                </button>
              );
            })}
          </nav>

          <div className="mono" style={{ fontSize: 9, color: 'var(--ink-3)', letterSpacing: 1.2, margin: '16px 4px 6px' }}>{t('v5.studio.group.library')}</div>
          <button type="button" aria-pressed={view === 'library'} onClick={() => setView('library')} style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '9px 10px', borderRadius: 9,
            border: '1px solid transparent', cursor: 'pointer', textAlign: 'left',
            background: view === 'library' ? 'var(--paper)' : 'transparent',
            borderColor: view === 'library' ? 'var(--paper-edge)' : 'transparent',
            color: view === 'library' ? 'var(--ink)' : 'var(--ink-2)', fontFamily: 'inherit', fontSize: 13, fontWeight: view === 'library' ? 600 : 500,
          }}>
            <span aria-hidden="true">◈</span>
            <span style={{ flex: 1 }}>{t('v5.studio.libraryEntry')}</span>
            {library && <span style={{ fontSize: 10.5, color: 'var(--ink-3)' }}>{library.artifacts.length}</span>}
          </button>

          <div style={{ flex: 1 }} />
        </aside>
      )}

      <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', background: 'var(--paper)', position: 'relative' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '18px 26px 14px', borderBottom: '1px solid var(--paper-edge)' }}>
          {!navOpen && (
            <button type="button" onClick={onToggleNav} title={t('v5.studio.expand')} aria-label={t('v5.studio.expand')} style={{
              width: 28, height: 28, borderRadius: 8, background: 'var(--paper-2)', border: '1px solid var(--paper-edge)',
              color: 'var(--ink-2)', cursor: 'pointer', fontSize: 14, lineHeight: 1, fontFamily: 'inherit',
            }}>▸</button>
          )}
          <div style={{ minWidth: 0 }}>
            <h1 className="serif" style={{ fontSize: 22, fontWeight: 600, margin: 0, color: 'var(--ink)' }}>
              {view === 'library' ? t('v5.studio.library.title') : (currentSpace?.name ?? t('v5.studio.title'))}
            </h1>
            {view === 'space' && currentSpace && (
              <p style={{ fontSize: 12, color: 'var(--ink-2)', margin: '4px 0 0' }}>
                {currentSpace.item_count} {t('v5.studio.itemCountSuffix')} · {t('v5.studio.updatedPrefix')} {currentSpace.updated_at.slice(0, 10)}
              </p>
            )}
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {view === 'space' && currentSpace && (
              <>
                <button type="button" style={headBtn} onClick={() => { void ensureLibrary(); setPickOpen(true); }}>＋ {t('v5.studio.pickExisting')}</button>
                <button type="button" style={headBtn} onClick={() => setNoteOpen(open => !open)}>✎ {t('v5.studio.addNote')}</button>
                <button type="button" style={headBtn} onClick={onAskBuild}>✦ {t('v5.studio.askBuild')}</button>
                <button type="button" style={{ ...headBtn, color: confirmDelete ? '#b3402e' : 'var(--ink-3)', borderColor: confirmDelete ? '#b3402e' : 'var(--paper-edge)' }}
                  onClick={() => { if (confirmDelete) { void handleDeleteSpace(); } else { setConfirmDelete(true); window.setTimeout(() => setConfirmDelete(false), 3000); } }}>
                  {confirmDelete ? t('v5.studio.confirmDelete') : t('v5.studio.space.delete')}
                </button>
              </>
            )}
          </div>
        </div>

        {notice && (
          <div role="status" style={{ margin: '12px 26px 0', padding: '9px 13px', borderRadius: 9, background: 'var(--copper-soft)', border: '1px solid var(--paper-edge)', color: 'var(--ink-2)', fontSize: 12.5 }}>
            {notice}
          </div>
        )}

        {viewState === 'loading' && (
          <div style={{ padding: '30px 26px', fontSize: 13, color: 'var(--ink-3)' }}>{t('v5.studio.loading')}</div>
        )}
        {viewState === 'error' && (
          <div style={{ padding: '30px 26px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--ink-2)' }}>{t('v5.studio.unavailable')}</span>
            <button type="button" style={headBtn} onClick={() => void reloadAll()}>{t('v5.studio.retry')}</button>
          </div>
        )}
        {viewState === 'ready' && view === 'library' && (
          <ArtifactLibraryView
            library={library}
            active={active}
            loading={libraryLoading}
            failed={libraryFailed}
            currentSpaceName={currentSpace?.name ?? null}
            onPutIn={addItem}
            onViewSelfItem={path => void viewSelfItem(path)}
            onRetry={() => { void ensureLibrary(true); }}
          />
        )}
        {viewState === 'ready' && view === 'space' && !currentSpace && (
          <div className="serif" style={{ padding: '30px 26px', fontSize: 14, color: 'var(--ink-3)', fontStyle: 'italic' }}>{t('v5.studio.emptySpaces')}</div>
        )}
        {viewState === 'ready' && view === 'space' && currentSpace && detail?.id === selectedId && (
          <MuseCanvas
            key={detail.id}
            space={verifiedSpace === selectedId ? detail : { ...detail, view_project_v1: undefined }}
            active={active}
            artifactById={artifactById}
            noteOpen={noteOpen}
            onNoteOpenChange={setNoteOpen}
            onAddNote={handleAddNote}
            onRemoveItem={handleRemoveItem}
            onSaveNote={handleSaveNote}
            onSaveFile={handleSaveFile}
            onToggleChecklist={handleToggleChecklist}
            onViewSelfItem={path => void viewSelfItem(path)}
            onOpenDiary={date => void openDiaryDetail(date)}
          />
        )}
        {viewState === 'ready' && view === 'space' && currentSpace && selectedId && detailFailed === selectedId && (
          <div style={{ padding: '30px 26px', display: 'flex', gap: 12, alignItems: 'center' }}>
            <span role="status">{t('v5.studio.error.generic')}</span>
            <button type="button" style={headBtn} onClick={() => void loadDetail(selectedId).catch(() => {})}>{t('v5.studio.retry')}</button>
          </div>
        )}
        {viewState === 'ready' && view === 'space' && currentSpace && detail?.id !== selectedId && detailFailed !== selectedId && (
          <div style={{ padding: '30px 26px', fontSize: 13, color: 'var(--ink-3)' }}>{t('common.loading')}…</div>
        )}
      </div>

      {pickOpen && selectedId && (
        <PickExistingModal onAdd={addItem} onClose={() => setPickOpen(false)} />
      )}
      {selfViewer && (
        <div onClick={() => {++selfSeq.current;setSelfViewer(null);}} style={{ position: 'fixed', inset: 0, zIndex: 180, background: 'rgba(23,29,26,0.45)', display: 'flex' }}>
          <div onClick={e => e.stopPropagation()} role="dialog" aria-label={selfViewer.path} style={{
            margin: 'auto', width: 'min(640px, 94vw)', maxHeight: '82vh', display: 'flex', flexDirection: 'column',
            background: 'var(--paper)', color: 'var(--ink)', border: '1px solid var(--paper-edge)', borderRadius: 14,
            boxShadow: '0 24px 60px rgba(0,0,0,0.25)', overflow: 'hidden',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--paper-edge)' }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selfViewer.path}</span>
              <button type="button" onClick={() => {++selfSeq.current;setSelfViewer(null);}} style={{ padding: '5px 11px', borderRadius: 7, border: '1px solid var(--paper-edge)', background: 'var(--paper-2)', color: 'var(--ink)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>{t('v5.studio.selfItem.close')}</button>
            </div>
            {selfViewer.truncated && <div role="status"><span>{t('v5.studio.file.truncatedNotice')}</span>
              {selfViewer.next_offset!=null && <button type="button" disabled={selfBusy} onClick={()=>void readMoreSelf()}>{t('v5.studio.file.loadMore')}</button>}
            </div>}
            {isProsePreviewFile(selfViewer.path) ? (
              <div style={{ padding: '16px 18px', overflowY: 'auto', fontSize: 13, lineHeight: 1.8, color: 'var(--ink)' }}>
                <AssistantMarkdown variant="document" disableLinks text={selfViewer.content} />
              </div>
            ) : (
              <pre style={{ margin: 0, padding: '16px 18px', overflowY: 'auto', fontSize: 12.5, lineHeight: 1.75, whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--ink-2)' }}>{selfViewer.content}</pre>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
