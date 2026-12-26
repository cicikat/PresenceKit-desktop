import { useSyncExternalStore } from 'react';
// Composer region (extracted from ChatPanel.tsx, Phase 2).
// Receives the panel scope as props; markup is verbatim.
import type { ChatMsg } from '../chatPanelUtils';
import type { DraftAttachment } from '../draftAttachments';
import { truncateForPreview } from '../chatPanelUtils';
import { ConversationControls } from './ConversationControls';
import { visibleConversationMessages, type ConversationState } from '../../../shared/api/conversation';
import { Icon } from '../../../shared/ui/UIKit';
import { chatThemeFontSize } from '../../../shared/chatAppearance';

export function ChatComposerBar(props: any) {
  const { archiveRequest, attachments, avatars, chatFontSize, compactLayout, controlRereadDates, currentHue, deleteTurn, deletedLocalIds, draftError, handleMicClick, hidden, hiddenTurns, input: draft, isHud, isSideComposer, loading, messages, onClickAttach, onInputChange, onOpenRoom, pasteAttachments, preparing, rawSetMessages, refreshHistory, replyTarget, retireStoppedRequest, send, setAttachments, setDeleteTurn, setDraftError, setReplyTarget, setShowAttachMenu, setStopButtonMount, showAttachMenu, state, stopButtonMount, t, voice } = props;
  const input = useSyncExternalStore<string>(draft.subscribe, draft.get);
  return (
<div data-chat-region="composer" style={{ gridArea: 'composer', position: 'relative', minWidth: 0, padding: '8px 24px 8px', borderTop: isSideComposer ? 'none' : '1px solid var(--paper-edge)', borderLeft: isSideComposer ? '1px solid var(--paper-edge)' : 'none', background: avatars.chatBackground?.dataUrl ? 'oklch(from var(--paper) l c h / 0.85)' : 'var(--paper)', ...(isSideComposer ? { overflowY: 'auto' } : {}), ...(isHud ? { borderRight: '1px solid var(--paper-edge)' } : {}) }}>
        <div className="everyday-composer-inner">
        <ConversationControls stopButtonMount={stopButtonMount} archiveRequest={archiveRequest} pendingRequests={messages.filter((item: ChatMsg)=>item.delivery==='sending' || item.delivery==='processing').map((item: ChatMsg)=>item.id)}
          deleteTurn={deleteTurn} clearDelete={()=>setDeleteTurn(undefined)} onRefresh={()=>{controlRereadDates.current=true;refreshHistory.current();}}
          onStopped={requestId=>{retireStoppedRequest(requestId);refreshHistory.current();}}
          onSnapshot={(snapshot: ConversationState)=>{
            for (const item of snapshot.executions) {
              if (item.background) props.chatRequests.background(item.request_id);
            }
            for (const item of snapshot.recent_results ?? []) {
              const local = messages.find((m: ChatMsg) => m.id === item.request_id && m.role === 'user');
              if (local && ['sending', 'processing', 'unknown'].includes(local.delivery)) {
                props.chatRequests.background(item.request_id);
                void props.checkProgress(item.request_id);
              }
            }
            for(const request of snapshot.withdrawn_requests ?? []) {retireStoppedRequest(request);deletedLocalIds.current.add(request);}
            for(const item of snapshot.recent_terminal ?? []) retireStoppedRequest(item.request_id);
            hiddenTurns.current=new Set(snapshot.visibility.filter(item=>item.hidden).map(item=>item.turn_id));
            rawSetMessages((previous: ChatMsg[])=>{
              const queries = new Map(snapshot.executions.filter(e => e.background).map(e => [e.request_id, e.turn_id]));
              if (queries.size && previous.some(m => m.role === 'user' && !m.turnId && queries.has(m.id))) {
                previous = previous.map(m => m.role === 'user' && !m.turnId && queries.has(m.id)
                  ? { ...m, turnId: queries.get(m.id) } : m);
              }
              for (const item of previous) if (item.turnId && hiddenTurns.current.has(item.turnId)) {deletedLocalIds.current.add(item.id);if(item.wsMsgId)deletedLocalIds.current.add(item.wsMsgId);}
              return visibleConversationMessages(previous,hiddenTurns.current,deletedLocalIds.current);
            });
          }} />
        {(attachments.length > 0 || preparing || draftError) && <div className="chat-attachment-tray" aria-label={t('chat.attachments.pending')}>
          {attachments.map((item: DraftAttachment) => <div key={item.id} className="chat-attachment-card">
            {item.preview ? <img src={item.preview} alt={item.filename} /> : <Icon name="attach" size={24} />}
            {!item.preview && <span title={item.filename}>{item.filename}</span>}
            <button onClick={() => setAttachments((current: DraftAttachment[]) => current.filter((entry: DraftAttachment) => entry.id !== item.id))} aria-label={t('chat.attachments.remove')} title={t('chat.attachments.remove')}>×</button>
          </div>)}
          {preparing && <span role="status">{t('common.loading')}</span>}
          {draftError && <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
            <span style={{ flex: 1, minWidth: 0 }}>{draftError}</span>
            <button type="button" onClick={() => setDraftError(null)} aria-label={t('chat.attachments.dismiss')} title={t('chat.attachments.dismiss')}
              style={{ flexShrink: 0, border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', padding: '4px 8px', fontSize: 20 }}>×</button>
          </div>}
        </div>}
        {replyTarget && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8,
            padding: '8px 12px', marginBottom: 10,
            background: 'var(--paper)', border: '1px solid var(--paper-edge)',
            borderLeft: `3px solid oklch(0.55 0.13 ${currentHue})`,
            borderRadius: 'var(--radius-sm)',
          }}>
            <div style={{
              flex: 1, minWidth: 0,
              fontSize: chatThemeFontSize(11.5), color: 'var(--ink-3)',
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            }}>
              {truncateForPreview((replyTarget.focusText ?? replyTarget.text))}
            </div>
            <button onClick={() => setReplyTarget(null)} title={t('chat.replyPreview.cancel')} aria-label={t('chat.replyPreview.cancel')} style={{
              background: 'transparent', border: 'none', cursor: 'pointer',
              color: 'var(--ink-3)', fontSize: 16, lineHeight: 1, padding: 4, flexShrink: 0,
            }}>
              ×
            </button>
          </div>
        )}
        {showAttachMenu && (
          <div style={{
            position: 'absolute', bottom: '100%', left: 18, marginBottom: 8,
            background: 'var(--paper)', border: '1px solid var(--paper-edge)', borderRadius: 'var(--radius-md)',
            padding: 6, minWidth: 200,
            boxShadow: '0 12px 32px oklch(0.30 0.04 60 / 0.20)', zIndex: 10,
          }}>
            <button type="button" className="everyday-attach-action" onClick={onClickAttach}>
              <Icon name="attach" size={16} /><span>{t('v5.chat.attachFiles')}</span>
            </button>
          </div>
        )}
        <div className="everyday-composer-tools">
          <button type="button" onClick={() => void handleMicClick()} aria-pressed={voice.isRecording} aria-label={t(voice.isRecording ? 'v5.chat.stopRecording' : 'v5.chat.voice')} title={t(voice.isRecording ? 'v5.chat.stopRecording' : 'v5.chat.voice')}><Icon name="mic" size={12} /><span>{t(voice.isRecording ? 'v5.chat.stopRecording' : 'v5.chat.voice')}</span></button>
          <button type="button" onClick={onOpenRoom} aria-label={t('v5.chat.call')} title={t('v5.chat.call')}><Icon name="video" size={12} /><span>{t('v5.chat.call')}</span></button>
          <button type="button" onClick={() => setShowAttachMenu((s: boolean) => !s)} aria-expanded={showAttachMenu} aria-label={t('v5.chat.more')} title={t('v5.chat.more')}><Icon name="plus" size={12} /></button>
        </div>
        <div className={`everyday-composer-row chat-composer-row${compactLayout ? ' chat-composer-row--compact' : ''}`} style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <textarea
            value={input}
            onChange={e => onInputChange(e.target.value)}
            onPaste={e => {
              const files = Array.from(e.clipboardData.files);
              if (files.length) { e.preventDefault(); void pasteAttachments(files); }
            }}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
            placeholder={t('v5.chat.placeholder')}
            rows={1}
            style={{
              flex: 1, resize: 'none', width: '100%', minWidth: 0,
              padding: '10px 13px', borderRadius: 10,
              background: 'var(--paper-2)', border: '1px solid var(--paper-edge)',
              color: 'var(--ink)', fontSize: chatFontSize, fontFamily: 'var(--font-sans)',
              outline: 'none', minHeight: 44, maxHeight: 120, lineHeight: 1.5,
            }}
          />
          <span ref={setStopButtonMount} style={{display:'contents'}} />
          <button aria-label={t('v5.chat.send')} title={t('v5.chat.send')} onClick={() => void send()} disabled={preparing || (!input.trim() && !attachments.length)} style={{
            height: 44, padding: '0 18px', borderRadius: 9,
            background: 'var(--forest)', color: 'var(--on-forest)',
            border: 'none', fontWeight: 600, cursor: 'pointer',
            fontFamily: 'inherit', fontSize: chatThemeFontSize(13),
            display: 'flex', alignItems: 'center', gap: 6, letterSpacing: 0.5,
          }}>
            <Icon name="send" size={15} /><span>{t('v5.chat.send')}</span>
          </button>
        </div>
        {state.wantToSpeak && <div className="everyday-composer-foot">
          {state.wantToSpeak && (
            <span className="mono" style={{ fontSize: chatThemeFontSize(9.5), color: `oklch(0.45 0.12 ${currentHue})`, letterSpacing: 1.2 }}>
              {t('v5.chat.wantToSpeak')}
            </span>
          )}
        </div>}
        </div>
      </div>
  );
}
