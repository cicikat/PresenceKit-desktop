import {fileKind,textMode} from '../../../shared/filePreview';
// Single-message bubble (extracted from ChatPanel.tsx, Phase 2).
import { GeneratedImage } from './GeneratedImage';
import { memo, useEffect, useRef } from 'react';
import { Tag, Icon } from '../../../shared/ui/UIKit';
import { VoiceMessageBar } from '../../../shared/voice/VoiceMessageBar';
import { chatThemeFontSize } from '../../../shared/chatAppearance';
import { useI18n } from '../../../shared/i18n';
import { ChatArtifactPayload } from '../../../shared/api/types';
import { normalizeChatDisplayText, stripMarkdownSyntax } from '../../../shared/chat/chatDisplay';
import { AssistantMarkdown } from '../../../shared/chat/AssistantMarkdown';
import { BreathingAvatar, ChatAvatar } from './ChatAvatar';
import { renderStreamingContent } from './renderStreamingContent';
import { useSmoothReply } from '../hooks/useSmoothReply';
import type { HistoryImage } from '../chatHistory';
import { iconForFilename, truncateForPreview } from '../chatPanelUtils';

function useBubbleLongPress(msg: any, onOpen: any) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const cancel = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => cancel, []);
  return {
    onPointerDown: (event: any) => {
      if (!['touch', 'pen'].includes(event.pointerType)) return;
      cancel();
      start.current = { x: event.clientX, y: event.clientY };
      timer.current = setTimeout(() => onOpen?.(msg, event.clientX, event.clientY), 500);
    },
    onPointerMove: (event: any) => {
      if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 8) cancel();
    },
    onPointerUp: cancel, onPointerCancel: cancel, onPointerLeave: cancel,
  };
}

export const Bubble = memo(function Bubble({ msg, currentHue, herDataUrl, youDataUrl, youVisible, assistantFontSize, userFontSize, ttsEnabled, showEmotionAccent, showEmotionLabel, chatOpacity = 1, revealOrder = 0, forceRevealComplete = false, onBubbleContextMenu, onDownloadArtifact, onPreviewArtifact }: any) {
  const longPress = useBubbleLongPress(msg, onBubbleContextMenu);
  const { t } = useI18n();
  const fromUser = msg.role === 'user';
  const hue = msg.moodHue ?? currentHue;
  const time = msg.time ? new Date(msg.time).toLocaleTimeString('zh', { hour: '2-digit', minute: '2-digit' }) : '';
  const displayText = msg.segmentedContent ?? msg.text;
  const { text: visibleText, waiting } = useSmoothReply(displayText, msg.role === 'assistant' && !msg.historyDate && !ttsEnabled, !msg.isStreaming || Boolean(msg.streamingDone), revealOrder, forceRevealComplete);
  const revealing = visibleText !== displayText;
  const hasText = Boolean(displayText.trim());
  const stickerOnly = Boolean(msg.sticker && !hasText && !msg.artifacts?.length);

  if (waiting) return null;

  if (msg.role === 'divider') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 0 6px' }}>
        <div style={{ flex: 1, height: 1, background: 'var(--paper-edge)' }} />
        <div className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-3)', letterSpacing: 1.5 }}>{msg.text}</div>
        <div style={{ flex: 1, height: 1, background: 'var(--paper-edge)' }} />
      </div>
    );
  }

  if (msg.role === 'raw_fallback' || msg.role === 'system') {
    return (
      <div style={{ textAlign: 'center', padding: '10px 0' }}>
        <span className="mono" style={{ fontSize: chatThemeFontSize(10.5), color: 'var(--ink-4)', letterSpacing: 0.8 }}>{msg.text}</span>
      </div>
    );
  }

  if (msg.role === 'no_more') {
    return (
      <div style={{ textAlign: 'center', padding: '12px 0 4px' }}>
        <span className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-4)', letterSpacing: 0.8 }}>没有更早的对话了。</span>
      </div>
    );
  }

  if (fromUser) {
    const attachmentMatch = msg.text.match(/^📎 (.+?)(?:\n([\s\S]*))?$/);
    const isAttachment = attachmentMatch !== null;
    const attachFilename = isAttachment ? attachmentMatch![1] : null;
    const attachNote = isAttachment ? (attachmentMatch![2] ?? '') : '';

    return (
      <div className="everyday-bubble-row everyday-bubble-user" {...longPress} onContextMenu={e => { e.preventDefault(); onBubbleContextMenu?.(msg, e.clientX, e.clientY); }} style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'flex-end', gap: youVisible ? 10 : 0, padding: 0 }}>
        <div className="everyday-bubble-copy" style={{ maxWidth: '80%' }}>
          {msg.replyTo && <div className="chat-sent-quote">{truncateForPreview(stripMarkdownSyntax(msg.replyTo.focusText ?? msg.replyTo.text), 200)}</div>}
          <div className="bubble-you" style={{
            padding: '10px 14px',
            background: `color-mix(in srgb, var(--green-soft) ${chatOpacity * 100}%, transparent)`, color: 'var(--ink)',
            borderRadius: '13px 13px 4px 13px',
            fontSize: userFontSize, lineHeight: 1.8,
            boxShadow: 'none',
            whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word',
          }}>
            {msg.images?.map((image: HistoryImage, i: number) =>
              <GeneratedImage key={image.sha256 + i} artifact={image} />)}
            {isAttachment ? (
              <div>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '6px 10px',
                  background: 'oklch(0.95 0.02 60 / 0.25)',
                  borderRadius: 'var(--radius-sm)',
                  marginBottom: attachNote ? 6 : 0,
                }}>
                  {msg.attachmentPreviews?.length ? (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', minWidth: 0 }}>
                      {msg.attachmentPreviews.map((src: string, index: number) =>
                        <img key={index} src={src} alt={attachFilename!} style={{ width: 140, maxWidth: '100%', maxHeight: 140, objectFit: 'contain', borderRadius: 4 }} />)}
                    </div>
                  ) : <Icon name={iconForFilename(attachFilename!)} size={16} />}
                  <span style={{ fontSize: userFontSize - 1, fontWeight: 500, opacity: 0.9 }}>{attachFilename}</span>
                </div>
                {attachNote && <div style={{ fontSize: userFontSize }}><AssistantMarkdown text={attachNote} allowTags={false} normalizeActions /></div>}
              </div>
            ) : <AssistantMarkdown text={msg.text} allowTags={false} normalizeActions />}
          </div>
          <div className="everyday-bubble-meta">{time}</div>
        </div>
        {youVisible && (
          <div style={{ width: 28, height: 28, borderRadius: '50%', flexShrink: 0, overflow: 'hidden', border: '1px solid var(--paper-edge)' }}>
            {youDataUrl ? (
              <img src={youDataUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <div style={{ width: '100%', height: '100%', background: 'var(--paper-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: chatThemeFontSize(14), fontWeight: 600, color: 'var(--ink-3)', fontFamily: 'var(--font-serif)' }}>Y</div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="everyday-bubble-row everyday-bubble-assistant" {...longPress} onContextMenu={e => { if (!e.defaultPrevented) { e.preventDefault(); onBubbleContextMenu?.(msg, e.clientX, e.clientY); } }} style={{ display: 'flex', gap: 10, padding: 0, alignItems: 'flex-end' }}>
      <div style={{ paddingBottom: 18, flexShrink: 0 }}>
        {herDataUrl ? (
          <img src={herDataUrl} style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover' }} />
        ) : (
          <ChatAvatar hue={hue} size={28} />
        )}
      </div>
      <div className="everyday-bubble-copy" style={{ maxWidth: '80%' }}>
        {hasText && ttsEnabled && !msg.isStreaming && (
          <div style={{ marginBottom: 8 }}>
            <VoiceMessageBar text={displayText} messageId={msg.wsMsgId} emotion={msg.moodLabel?.toLowerCase() ?? 'neutral'} fontSize={assistantFontSize} autoPlay={Boolean(msg.autoPlayTts)} scene="chat" />
          </div>
        )}
        {msg.sticker && (
          <div
            onContextMenu={e => {
              e.preventDefault();
              onBubbleContextMenu?.(msg, e.clientX, e.clientY);
            }}
            style={{
              display: 'inline-block',
              width: 'fit-content',
              maxWidth: '100%',
              marginBottom: stickerOnly ? 0 : 8,
            }}
          >
            <img
              src={msg.sticker.data_url}
              alt={msg.sticker.emotion}
              title={msg.sticker.emotion}
              style={{
                display: 'block',
                maxWidth: 'min(132px, 100%)',
                maxHeight: 132,
                width: 'auto',
                height: 'auto',
                objectFit: 'contain',
              }}
            />
          </div>
        )}
        {Array.isArray(msg.artifacts) && msg.artifacts.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: hasText || msg.sticker ? 8 : 0, maxWidth: '100%' }}>
            {msg.artifacts.map((item: ChatArtifactPayload) => (
              <div
                key={item.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  padding: '8px 10px',
                  background: 'var(--paper)',
                  border: '1px solid var(--paper-edge)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                {fileKind(item) === 'image' && <GeneratedImage artifact={item} />}
                <Icon name={iconForFilename(item.filename)} size={16} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: assistantFontSize - 1, fontWeight: 500, overflowWrap: 'anywhere' }}>{item.filename}</div>
                  <div className="mono" style={{ fontSize: chatThemeFontSize(9.5), color: 'var(--ink-3)', letterSpacing: 0.6 }}>{item.size} B</div>
                </div>
                {textMode(fileKind(item)) && (
                  <button type="button" className="mono" onClick={() => onPreviewArtifact?.(item)} style={{ fontSize: chatThemeFontSize(10), padding: '3px 8px', borderRadius: 'var(--radius-xs)', cursor: 'pointer', background: 'transparent', border: '1px solid var(--paper-edge)', color: 'var(--ink-3)' }}>{t('chat.artifacts.preview')}</button>
                )}
                {!textMode(fileKind(item)) && fileKind(item)!=='image' && <span>{t('filePreview.download')}</span>}
                <button type="button" className="mono" onClick={() => onDownloadArtifact?.(item)} style={{ fontSize: chatThemeFontSize(10), padding: '3px 8px', borderRadius: 'var(--radius-xs)', cursor: 'pointer', background: 'transparent', border: '1px solid var(--paper-edge)', color: 'var(--ink-3)' }}>{t('chat.artifacts.download')}</button>
              </div>
            ))}
          </div>
        )}
        {hasText && !(ttsEnabled && !msg.isStreaming) && (
          <div
            onContextMenu={e => {
              e.preventDefault();
              onBubbleContextMenu?.(msg, e.clientX, e.clientY);
            }}
            className="bubble-her" style={{
              padding: stickerOnly ? 5 : '11px 15px',
              background: `color-mix(in srgb, var(--paper-3) ${chatOpacity * 100}%, transparent)`,
              borderLeft: showEmotionAccent ? `3px solid oklch(0.55 0.13 ${hue})` : 'none',
              borderTop: 'none', borderRight: 'none', borderBottom: 'none',
              borderRadius: '13px 13px 13px 4px',
              fontSize: assistantFontSize, lineHeight: 1.8, color: 'var(--ink)',
              fontFamily: 'var(--font-sans)',
              whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word',
            }}>
            {msg.deleted && (
              <div style={{ textDecoration: 'line-through', opacity: 0.45, fontSize: assistantFontSize - 1.5, marginBottom: 4 }}>{normalizeChatDisplayText(msg.deleted)}</div>
            )}
            {msg.isStreaming || revealing
              ? renderStreamingContent(visibleText, Boolean(msg.streamingDone) && !revealing)
              : <AssistantMarkdown text={displayText} />
            }
            {msg.meta && (
              <div className="mono" style={{ fontSize: chatThemeFontSize(10), color: 'var(--ink-3)', marginTop: 6, letterSpacing: 0.8 }}>{msg.meta}</div>
            )}
          </div>
        )}
        <div className="everyday-bubble-meta">{time}{showEmotionLabel && msg.moodLabel && <> · <Tag hue={hue}>{msg.moodLabel}</Tag></>}</div>
      </div>
    </div>
  );
});

// ── 主组件 ──────────────────────────────────────────────────────────────────

