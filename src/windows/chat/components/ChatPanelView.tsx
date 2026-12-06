import type { ChatInputState } from '../chatInputState';
import { useMemo } from 'react';
import type { ReplyQuote } from '../replyFocus';
import type { Dispatch, SetStateAction, RefObject } from 'react';
import type { AvatarConfig } from '../../../shared/avatars/store';
import type { VoiceInputHandle } from '../../../shared/voice/useVoiceInput';

import { BubbleContextMenu, deletableBubbleTurn } from './BubbleContextMenu';

import { ChatMessageList } from './ChatMessageList';
import { ChatComposerBar } from './ChatComposerBar';

import { mainLayoutGrid, type ChatMsg, type HistoryStatus } from '../chatPanelUtils';

import { type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { ChatHeader } from './ChatHeader';

import { MOOD_HUE } from '../../../shared/ui/UIKit';

import { TurnReasoningCache } from '../../../shared/api/turnReasoningState';

import { chatThemeFontSize } from '../../../shared/chatAppearance';
import { useI18n } from '../../../shared/i18n';
import { useDesignMounts } from '../../../shared/design-mod/mounts';

import type { ChatArtifactPayload } from '../../../shared/api/types';

import type { MainLayoutId } from '../../../shared/layout/contract';

import { type DraftAttachment } from '../draftAttachments';

import { ChatRequests } from '../chatRequests';
import { AssistantMarkdown } from '../../../shared/chat/AssistantMarkdown';

interface Context {
  state: any;
  characterAvatarDataUrl: any;
  avatars: AvatarConfig;
  chatFontSize: any;
  compactLayout: boolean;
  mainLayout: any;
  hidden: any;
  rootRef: RefObject<HTMLDivElement>;
  headerVisible: any;
  engine: any;
  language: "zh-CN" | "en-US";
  onOpenPrefs: any;
  messages: ChatMsg[];
  historyStatus: HistoryStatus;
  artifactNotice: string;
  chatOpacity: any;
  chatRequests: ChatRequests;
  historyRetryCountdown: number;
  init: (refreshOnly?: boolean) => Promise<void>;
  isLoadingMore: boolean;
  loadMore: () => Promise<void>;
  loadMoreError: "network" | "unauthorized" | "malformed";
  loading: boolean;
  onBubbleContextMenu: (msg: ChatMsg, x: number, y: number) => void;
  onDownloadArtifact: (item: ChatArtifactPayload) => Promise<void>;
  onPreviewArtifact: (item: ChatArtifactPayload) => Promise<void>;
  onScroll: () => void;
  preparing: boolean;
  reasoningCache: TurnReasoningCache;
  reasoningStarts: Set<string>;
  reasoningVisible: boolean;
  scrollRef: RefObject<HTMLDivElement>;
  send: (retry?: ChatMsg) => Promise<void>;
  showEmotionAccent: any;
  showEmotionLabel: any;
  t: ReturnType<typeof useI18n>['t'];
  toolActivityVisible: boolean;
  ttsEnabled: boolean;
  typing: boolean;
  wakeLoading: boolean;
  artifactPreview: { filename: string; kind: 'html' | 'markdown'; content: string; } | null;
  setArtifactPreview: Dispatch<SetStateAction<{ filename: string; kind: 'html' | 'markdown'; content: string; } | null>>;
  ctxMenu: { msg: ChatMsg; x: number; y: number; };
  onReplyToMsg: (msg: ChatMsg) => void;
  setDeleteTurn: Dispatch<SetStateAction<string>>;
  setCtxMenu: Dispatch<SetStateAction<{ msg: ChatMsg; x: number; y: number; }>>;
  onCopyMsg: (msg: ChatMsg) => void;
  archiveRequest: any;
  attachments: DraftAttachment[];
  controlRereadDates: RefObject<boolean>;
  deleteTurn: string;
  deletedLocalIds: RefObject<Set<string>>;
  draftError: string;
  handleMicClick: () => Promise<void>;
  hiddenTurns: RefObject<Set<string>>;
  input: ChatInputState;
  onClickAttach: () => Promise<void>;
  onInputChange: (v: string) => void;
  onOpenRoom: any;
  pasteAttachments: (files: File[]) => Promise<void>;
  rawSetMessages: Dispatch<SetStateAction<ChatMsg[]>>;
  refreshHistory: RefObject<() => void>;
  replyTarget: ReplyQuote;
  retireStoppedRequest: (requestId: string) => void;
  setAttachments: Dispatch<SetStateAction<DraftAttachment[]>>;
  setDraftError: Dispatch<SetStateAction<string>>;
  setReplyTarget: Dispatch<SetStateAction<ReplyQuote>>;
  setShowAttachMenu: Dispatch<SetStateAction<boolean>>;
  setStopButtonMount: Dispatch<SetStateAction<HTMLSpanElement>>;
  showAttachMenu: boolean;
  stopButtonMount: HTMLSpanElement;
  voice: VoiceInputHandle;
  isDraggingOver: boolean;
}
export function ChatPanelView({ state, characterAvatarDataUrl, avatars, chatFontSize, compactLayout, mainLayout, hidden, rootRef, headerVisible, engine, language, onOpenPrefs, messages, historyStatus, artifactNotice, chatOpacity, chatRequests, historyRetryCountdown, init, isLoadingMore, loadMore, loadMoreError, loading, onBubbleContextMenu, onDownloadArtifact, onPreviewArtifact, onScroll, preparing, reasoningCache, reasoningStarts, reasoningVisible, scrollRef, send, showEmotionAccent, showEmotionLabel, t, toolActivityVisible, ttsEnabled, typing, wakeLoading, artifactPreview, setArtifactPreview, ctxMenu, onReplyToMsg, setDeleteTurn, setCtxMenu, onCopyMsg, archiveRequest, attachments, controlRereadDates, deleteTurn, deletedLocalIds, draftError, handleMicClick, hiddenTurns, input, onClickAttach, onInputChange, onOpenRoom, pasteAttachments, rawSetMessages, refreshHistory, replyTarget, retireStoppedRequest, setAttachments, setDraftError, setReplyTarget, setShowAttachMenu, setStopButtonMount, showAttachMenu, stopButtonMount, voice, isDraggingOver }: Context) {
  const currentHue = MOOD_HUE[state.mood];
  const herDataUrl = characterAvatarDataUrl ?? avatars.her.dataUrl;
  const youDataUrl = avatars.you.dataUrl;
  const youVisible = avatars.you.visible;
  const fontSizes = useMemo(() => ({ assistant: chatFontSize, user: chatFontSize }), [chatFontSize]);
  const resolvedMainLayout: MainLayoutId = compactLayout ? 'stack' : mainLayout;
  const isSideComposer = resolvedMainLayout === 'workbench';
  const isHud = resolvedMainLayout === 'hud';
  const { mounts: designMounts } = useDesignMounts();
  const designRegion = (id: 'chat.header' | 'chat.transcript' | 'chat.composer', content: ReactNode) => {
    const mount = designMounts[id];
    return mount ? createPortal(hidden ? <div hidden>{content}</div> : content, mount, `design-${id}`) : content;
  };

  return (
    <div ref={rootRef} className="chat-panel" data-main-layout={resolvedMainLayout} style={{
      position: 'relative', height: '100%', minHeight: 0,
      minWidth: 0,
      background: avatars.chatBackground?.dataUrl ? 'transparent' : 'var(--paper)',
      overflow: 'hidden',
      ...mainLayoutGrid(resolvedMainLayout),
      ...(hidden ? { display: 'none' } : {}),
    }}>
      {/* HEADER */}
      {designRegion('chat.header', headerVisible && (
        <div data-chat-region="header" className="everyday-chat-header" style={{
          gridArea: 'header', minWidth: 0,
          padding: '12px 24px', borderBottom: '1px solid var(--paper-edge)',
          ...(isHud ? { borderRight: '1px solid var(--paper-edge)', borderBottom: 'none', overflowY: 'auto' } : {}),
          background: avatars.chatBackground?.dataUrl ? 'oklch(from var(--paper) l c h / 0.75)' : 'var(--paper)',
          display: 'flex', alignItems: 'center', gap: 11, flexWrap: isHud ? 'wrap' : undefined,
        }}>
          <ChatHeader engine={engine} hue={currentHue} dataUrl={herDataUrl} state={state} onOpenRoom={onOpenRoom} onOpenPrefs={onOpenPrefs} />
        </div>
      ))}

      {/* MESSAGES */}
      {designRegion('chat.transcript', <ChatMessageList {...{ artifactNotice, avatars, chatOpacity, chatRequests, currentHue, engine, fontSizes, herDataUrl, historyRetryCountdown, historyStatus, init, isHud, isLoadingMore, loadMore, loadMoreError, loading, messages, onBubbleContextMenu, onDownloadArtifact, onPreviewArtifact, onScroll, preparing, reasoningCache, reasoningStarts, reasoningVisible, scrollRef, send, showEmotionAccent, showEmotionLabel, t, toolActivityVisible, ttsEnabled, typing, wakeLoading, youDataUrl, youVisible }} />)}

      {artifactPreview && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={artifactPreview.filename}
          onClick={() => setArtifactPreview(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 80,
            background: 'oklch(0.20 0.02 60 / 0.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 24,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              width: 'min(92vw, 1100px)', height: 'min(86vh, 900px)',
              background: 'var(--paper)', border: '1px solid var(--paper-edge)',
              borderRadius: 'var(--radius-md)', display: 'flex', flexDirection: 'column',
              boxShadow: '0 18px 48px oklch(0.30 0.04 60 / 0.28)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderBottom: '1px solid var(--paper-edge)' }}>
              <span className="mono" style={{ flex: 1, fontSize: chatThemeFontSize(11), color: 'var(--ink-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{artifactPreview.filename}</span>
              <button type="button" onClick={() => setArtifactPreview(null)} style={{ background: 'transparent', border: '1px solid var(--paper-edge)', borderRadius: 'var(--radius-xs)', cursor: 'pointer', color: 'var(--ink-3)', padding: '2px 8px', fontSize: chatThemeFontSize(11) }}>{t('chat.artifacts.close')}</button>
            </div>
            {artifactPreview.kind === 'html' ? (
              <iframe
                sandbox=""
                referrerPolicy="no-referrer"
                title={artifactPreview.filename}
                srcDoc={artifactPreview.content}
                style={{ width: '100%', flex: 1, minHeight: 0, border: 'none', background: '#fff' }}
              />
            ) : (
              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '18px 22px', fontSize: chatThemeFontSize(13.5), lineHeight: 1.8, color: 'var(--ink)' }}>
                <AssistantMarkdown variant="document" text={artifactPreview.content} />
              </div>
            )}
          </div>
        </div>,
        rootRef.current?.closest('.main-window-frame__content') ?? document.body)}

      {/* 气泡右键菜单：cc-tasks/36，全局单例，onMouseDown stopPropagation 避免点击项时被外部关闭逻辑抢先卸载 */}
      {ctxMenu && (
        <BubbleContextMenu x={ctxMenu.x} y={ctxMenu.y}>
          <button onClick={() => onReplyToMsg(ctxMenu.msg)} style={{
            display: 'block', width: '100%', textAlign: 'left',
            padding: '8px 10px', background: 'transparent', border: 'none', cursor: 'pointer',
            color: 'var(--ink)', borderRadius: 'var(--radius-sm)', fontFamily: 'inherit', fontSize: chatThemeFontSize(12.5),
          }}
            onMouseEnter={e => (e.currentTarget as any).style.background = 'var(--paper-3)'}
            onMouseLeave={e => (e.currentTarget as any).style.background = 'transparent'}>
            {t('chat.contextMenu.reply')}
          </button>
          <button disabled={!deletableBubbleTurn(messages.find(item=>item.id===ctxMenu.msg.id) ?? ctxMenu.msg)} title={deletableBubbleTurn(messages.find(item=>item.id===ctxMenu.msg.id) ?? ctxMenu.msg) ? undefined : t('chat.control.deleteUnavailable')} style={{display:'block',width:'100%',textAlign:'left',padding:'8px 10px',background:'transparent',border:0,color:'var(--ink)',font:'inherit',cursor:'pointer'}} onClick={()=>{setDeleteTurn(deletableBubbleTurn(messages.find(item=>item.id===ctxMenu.msg.id) ?? ctxMenu.msg));setCtxMenu(null);}}>{t('chat.control.delete')}</button>
          <button onClick={() => onCopyMsg(ctxMenu.msg)} style={{
            display: 'block', width: '100%', textAlign: 'left',
            padding: '8px 10px', background: 'transparent', border: 'none', cursor: 'pointer',
            color: 'var(--ink)', borderRadius: 'var(--radius-sm)', fontFamily: 'inherit', fontSize: chatThemeFontSize(12.5),
          }}
            onMouseEnter={e => (e.currentTarget as any).style.background = 'var(--paper-3)'}
            onMouseLeave={e => (e.currentTarget as any).style.background = 'transparent'}>
            {t('chat.contextMenu.copy')}
          </button>
        </BubbleContextMenu>
      )}

      {/* INPUT */}
      {designRegion('chat.composer', <ChatComposerBar {...{ archiveRequest, attachments, avatars, chatFontSize, compactLayout, controlRereadDates, currentHue, deleteTurn, deletedLocalIds, draftError, handleMicClick, hidden, hiddenTurns, input, isHud, isSideComposer, loading, messages, onClickAttach, onInputChange, onOpenRoom, pasteAttachments, preparing, rawSetMessages, refreshHistory, replyTarget, retireStoppedRequest, send, setAttachments, setDeleteTurn, setDraftError, setReplyTarget, setShowAttachMenu, setStopButtonMount, showAttachMenu, state, stopButtonMount, t, voice }} />)}

      {isDraggingOver && (
        <div style={{
          position: 'absolute', inset: 0,
          background: 'oklch(0.95 0.04 60 / 0.85)',
          border: '3px dashed oklch(0.55 0.13 60)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 100, pointerEvents: 'none',
          borderRadius: 'inherit',
        }}>
          <div className="serif" style={{
            fontSize: chatThemeFontSize(18), fontWeight: 600, color: 'var(--ink)',
            letterSpacing: 0.5,
          }}>
            松开发送文件
          </div>
        </div>
      )}
    </div>
  );

}
