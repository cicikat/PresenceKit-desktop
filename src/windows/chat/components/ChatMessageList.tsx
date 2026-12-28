import { BubbleMood, useMoods } from './BubbleMood';
import { memo } from 'react';
import { useChatTasks } from '../hooks/useChatTasks';
import type { TaskMessage } from '../chatTaskCards';
// Message transcript region (extracted from ChatPanel.tsx, Phase 2).
// Receives the panel scope as props; markup is verbatim.
import { Bubble } from './ChatBubble';
import { BreathingAvatar } from './ChatAvatar';
import { type ChatMsg } from '../chatPanelUtils';
import { ToolActivityChain } from './ToolActivityChain';
import { ReplyRevealProvider } from './ReplyRevealProvider';
import { TurnReasoningPanel } from './TurnReasoningPanel';
import { chatThemeFontSize } from '../../../shared/chatAppearance';
import { TypingDots } from '../../../shared/ui/TypingDots';
import { canResendChat } from '../chatReconciliation';

export const ChatMessageList = memo(function ChatMessageList(props: any) {
  const { artifactNotice, avatars, chatOpacity, chatRequests, currentHue, engine, fontSizes, herDataUrl, hidden, historyRetryCountdown, historyStatus, init, isHud, isLoadingMore, loadMore, loadMoreError, loading, messages, onBubbleContextMenu, onDownloadArtifact, onPreviewArtifact, onScroll, preparing, reasoningCache, reasoningStarts, reasoningVisible, scrollRef, send, checkProgress, showEmotionAccent, showEmotionLabel, t, toolActivityVisible, ttsEnabled, typing, wakeLoading, youDataUrl, youVisible } = props;
  const moods = useMoods(messages);
  const { projected, syncTasks } = useChatTasks(messages, historyStatus.kind !== 'loading');
  return (
<ReplyRevealProvider><div
        ref={scrollRef}
        data-chat-region="transcript"
        className="everyday-transcript"
        onScroll={onScroll}
        style={{ gridArea: 'transcript', minHeight: 0, overflowY: 'auto', padding: '24px clamp(20px, 5vw, 70px)', background: avatars.chatBackground?.dataUrl ? 'transparent' : 'var(--paper)', ...(isHud ? { borderLeft: '1px solid var(--paper-edge)' } : {}) }}
      >
        <div className="everyday-transcript-inner">
        {/* 初始加载中占位 */}
        {historyStatus.kind === 'loading' && messages.length === 0 && (
          <div style={{ textAlign: 'center', padding: '60px 0 20px' }}>
            <span className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-4)', letterSpacing: 0.8 }}>正在加载历史记录…</span>
          </div>
        )}

        {/* 初始加载失败占位：先开前端后开后端时不留纯空白，后端起来后（WS connected / 5s 轮询）自动重拉 */}
        {historyStatus.kind === 'error' && messages.length === 0 && (
          <div style={{ textAlign: 'center', padding: '60px 0 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <span className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-4)', letterSpacing: 0.8 }}>
              {t(historyStatus.category === 'network'
                ? 'chat.history.waiting.network'
                : historyStatus.category === 'unauthorized'
                  ? 'chat.history.waiting.unauthorized'
                  : 'chat.history.waiting.invalid')}
            </span>
            {historyRetryCountdown !== null && (
              <span className="mono" style={{ fontSize: chatThemeFontSize(9.5), color: 'var(--ink-4)', letterSpacing: 0.6 }}>
                {t('connection.error.rateLimitedTemplate').replace('{n}', String(historyRetryCountdown))}
              </span>
            )}
            <button
              onClick={() => void init()}
              style={{
                fontSize: chatThemeFontSize(10), padding: '4px 12px', borderRadius: 'var(--radius-xs)', cursor: 'pointer',
                background: 'transparent', border: '1px solid var(--paper-edge)',
                color: 'var(--ink-3)', fontFamily: 'inherit',
              }}>
              重试
            </button>
          </div>
        )}

        {historyStatus.kind === 'error' && messages.length > 0 && <div role="status" style={{ color: 'var(--ink-3)', fontSize: 11, textAlign: 'center', marginBottom: 16 }}>
          {t(historyStatus.category === 'network' ? 'chat.history.waiting.network' : historyStatus.category === 'unauthorized' ? 'chat.history.waiting.unauthorized' : 'chat.history.waiting.invalid')}
          <button type="button" onClick={() => void init()} style={{ marginLeft: 8, border: 0, background: 'transparent', color: 'var(--ink-2)', cursor: 'pointer' }}>{t('common.retry')}</button>
        </div>}
        {/* 顶部加载中提示 */}
        {isLoadingMore && (
          <div style={{ textAlign: 'center', padding: '10px 0' }}>
            <span className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-4)', letterSpacing: 0.8 }}>正在加载更早的对话…</span>
          </div>
        )}

        {/* loadMore 错误提示 */}
        {loadMoreError && !isLoadingMore && (
          <div style={{ textAlign: 'center', padding: '8px 0' }}>
            <span className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'oklch(0.52 0.14 20)', letterSpacing: 0.8 }}>
              {loadMoreError === 'network' ? '网络错误，历史未能继续加载' : loadMoreError === 'unauthorized' ? '401 · 无权读取历史' : '历史格式异常，已跳过'}
            </span>
          </div>
        )}

        {(() => {
          const visibleItems = projected.filter((m: ChatMsg) => (!m.isStreaming || m.text.trim()) && (toolActivityVisible || (!m.toolActivities && !m.narration)));
          let lastUserIndex = -1;
          for (let i = visibleItems.length - 1; i >= 0; i--) {
            if (visibleItems[i].role === 'user') { lastUserIndex = i; break; }
          }
          return visibleItems.map((m: TaskMessage, index: number) => (
          <div key={m.renderKey ?? m.id} className={(m.role === 'user' || m.role === 'assistant') && !m.historyDate ? 'mood-host msg-enter' : 'mood-host'}>
            {reasoningVisible && reasoningStarts.has(m.id) && <TurnReasoningPanel turnId={m.turnId} pending={Boolean(m.wsMsgId && !m.turnId) || Boolean(m.isStreaming && !m.streamingDone)} cache={reasoningCache} />}
            {m.task ? <div className="tool-timeline" data-task-id={m.task.task_id} role="status">
              <button type="button" className="tool-timeline-toggle" onClick={syncTasks}>
                <span className={'tool-timeline-dot tool-timeline-dot--'+(m.task.status==='succeeded'?'success':m.task.status==='failed'?'error':m.task.status)} />
                <span>{m.task.summary}</span><span>{m.task.status==='failed'?'❗ ':''}{t('chat.task.'+m.task.status)}</span>
              </button>
            </div> : m.toolActivities ? <ToolActivityChain items={m.toolActivities} /> : <Bubble revealOrder={index}
              forceRevealComplete={index < lastUserIndex}
              msg={m}
              chatOpacity={chatOpacity}
              currentHue={currentHue}
              herDataUrl={herDataUrl}
              youDataUrl={youDataUrl}
              youVisible={youVisible}
              assistantFontSize={fontSizes.assistant}
              userFontSize={fontSizes.user}
              showEmotionAccent={showEmotionAccent} showEmotionLabel={showEmotionLabel} ttsEnabled={ttsEnabled}
              onBubbleContextMenu={onBubbleContextMenu}
              onDownloadArtifact={onDownloadArtifact}
              onPreviewArtifact={onPreviewArtifact}
            />}
            {m.turnId && !m.task && !m.toolActivities && <BubbleMood data={moods} msg={m} siblings={visibleItems} />}
            {(m.taskCheckPending || m.delivery === 'unknown' || m.delivery === 'interrupted_unknown') && (
              <div style={{ textAlign:'right', marginBottom:8 }}>
                <button type="button" style={{color:'var(--ink-3)',background:'none',border:0,cursor:'pointer'}}
                  onClick={() => m.taskCheckPending ? syncTasks() : void checkProgress(m.id)}>{t('chat.send.checkProgress')}</button>
              </div>
            )}
            {!m.taskCheckPending && canResendChat(m.delivery) && m.retryDraft && <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: -5, marginBottom: 8 }}>
              <button type="button"
                aria-label={t(m.quotaExhausted ? 'chat.send.quotaRetry' : m.delivery === 'not_executed' ? 'chat.send.notExecuted' : 'chat.send.failedRetry')}
                title={t(m.quotaExhausted ? 'chat.send.quotaRetry' : m.delivery === 'not_executed' ? 'chat.send.notExecuted' : 'chat.send.failedRetry')}
                disabled={preparing || chatRequests.has(m.id)} onClick={() => void send(m)}
                style={{ width: 24, height: 24, padding: 0, border: 'none', borderRadius: '50%', background: 'transparent', color: '#dc4444', fontSize: 18, fontWeight: 700, cursor: 'pointer' }}>
                <span aria-hidden="true">{m.delivery === 'failed' ? '❗' : '↻'}</span>
              </button>
            </div>}
          </div>
          ));
        })()}

        {(typing || loading || wakeLoading) && (
          <div style={{ display: 'flex', gap: 10, padding: '8px 0', alignItems: 'flex-start' }}>
            <div style={{ paddingTop: 6 }}>
              <BreathingAvatar engine={engine} hue={currentHue} size={28} dataUrl={herDataUrl} />
            </div>
            <div style={{
              padding: '12px 16px', borderRadius: '13px 13px 13px 4px',
              background: 'var(--paper-2)',
              borderLeft: showEmotionAccent ? `3px solid oklch(0.55 0.13 ${currentHue})` : '1px solid var(--paper-edge)',
              borderTop: '1px solid var(--paper-edge)',
              borderRight: '1px solid var(--paper-edge)',
              borderBottom: '1px solid var(--paper-edge)',
            }}>
              <TypingDots color="var(--ink-3)" />
            </div>
          </div>
        )}
        {artifactNotice && (
          <div role="alert" className="mono" style={{ textAlign: 'center', padding: '8px 0', fontSize: chatThemeFontSize(10), color: 'oklch(0.52 0.14 20)' }}>
            {artifactNotice}
          </div>
        )}
        </div>
      </div></ReplyRevealProvider>
  );
});
