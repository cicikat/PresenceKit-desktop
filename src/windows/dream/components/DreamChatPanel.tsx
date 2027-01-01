import { useState, useEffect, useRef, memo, type CSSProperties, type ReactNode } from 'react';
import { DreamOriginal } from './DreamOriginal';
import type { DreamMessage } from '../../../shared/api/dream-types';
import type { NarrativeSegment } from '../../../shared/api/types';
import { sendKey } from '../dreamReader';
import { DreamSceneBlock } from './DreamSceneBlock';
import { DreamGlowBubble } from './DreamGlowBubble';
import { TypingDots } from '../../../shared/ui/TypingDots';
import { normalizeChatActionText } from '../../../shared/chat/chatDisplay';
import { AssistantMarkdown } from '../../../shared/chat/AssistantMarkdown';

interface DreamChatPanelProps {
  messages: DreamMessage[];
  loading: boolean;
  /** True once the pseudo-stream typewriter reply has produced a live bubble in `messages` (Brief 84/29). */
  streamingActive?: boolean;
  inputDisabled: boolean;
  suggestion?:string;
  draft?: string;
  onDraft?: (draft: string) => void;
  position?: { current: number | null };
  herDataUrl: string | null;
  mode?: 'single' | 'group';
  roster?: Record<string, { label: string; avatarDataUrl: string | null }>;
  speakerName?: string;
  onSend: (text: string) => void;
  endedMessage?: string;
  readOnly?: boolean;
  emptyMessage?: ReactNode;
  readOnlyFooter?: ReactNode;
}

type BubbleLine = { kind: 'action' | 'text'; content: string };

function splitIntoBubbles(text: string): string[] {
  const normalized = text
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  return normalized.split(/\n\n+/).map(s => s.trim()).filter(Boolean);
}

function renderBubbleLines(segment: string): BubbleLine[] {
  return segment
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .map(line => ({
      kind: /^[（(].+[）)]$/.test(line) ? 'action' : 'text',
      content: line,
    }));
}

function splitSegmentLines(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

function normalizeDreamDialogueDisplayText(text: string): string {
  return normalizeChatActionText(
    text
      .replace(/^“([\s\S]*)”$/, '$1')
      .replace(/^"([\s\S]*)"$/, '$1'),
  );
}

function DreamSegmentedReply({
  segments,
  herDataUrl,
  speaker,
}: {
  segments: NarrativeSegment[];
  herDataUrl: string | null;
  speaker: string;
}) {
  let hasSaySpeaker = false;

  return (
    <div className="dream-msg__segments">
      {segments.map((segment, segmentIndex) => {
        if (segment.type === 'say') {
          const lines = splitSegmentLines(segment.text);
          if (lines.length === 0) return null;

          const showSpeaker = !hasSaySpeaker;
          hasSaySpeaker = true;

          return (
            <div
              key={segmentIndex}
              className={`dream-segment-say${showSpeaker ? ' dream-segment-say--with-speaker' : ''}`}
            >
              <DreamHerAvatar herDataUrl={herDataUrl} />
              <div className="dream-segment-say__bubbles">
                {lines.map((line, lineIndex) => (
                  <DreamGlowBubble
                    key={`${segmentIndex}-${lineIndex}`}
                    side="left"
                    speaker={showSpeaker && lineIndex === 0 ? speaker : undefined}
                    className="dream-glow-bubble--say"
                  >
                    <AssistantMarkdown inline text={normalizeDreamDialogueDisplayText(line)} />
                  </DreamGlowBubble>
                ))}
              </div>
            </div>
          );
        }

        return (
          <div
            key={segmentIndex}
            className={`dream-segment dream-segment--${segment.type}`}
          >
            <AssistantMarkdown normalizeActions text={segment.text} />
          </div>
        );
      })}
    </div>
  );
}

function DreamHerAvatar({ herDataUrl }: { herDataUrl: string | null }) {
  if (herDataUrl) {
    return <img src={herDataUrl} className="dream-msg__avatar" alt="" />;
  }
  return <div className="dream-msg__avatar-dot" />;
}

const DreamMsgRow = memo(function DreamMsgRow({
  msg,
  herDataUrl,
  mode,
  roster,
  speakerName,
}: {
  msg: DreamMessage;
  herDataUrl: string | null;
  mode: 'single' | 'group';
  roster: Record<string, { label: string; avatarDataUrl: string | null }>;
  speakerName?: string;
}) {
  if (msg.role === 'system') {
    return <DreamSceneBlock text={msg.text} />;
  }

  const fromUser = msg.role === 'user';
  const rosterEntry = msg.speakerId ? roster[msg.speakerId] : undefined;
  const speaker = mode === 'group' ? (rosterEntry?.label ?? msg.speakerId ?? 'HIM') : (speakerName || 'HIM');
  const speakerAvatar = mode === 'group' ? (rosterEntry?.avatarDataUrl ?? null) : herDataUrl;
  const speakerHue = msg.speakerId
    ? [...msg.speakerId].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 120 + 190
    : 230;
  const displayText = msg.segmentedContent ?? msg.text;
  const bubbles = fromUser ? null : splitIntoBubbles(displayText);

  return (
    <div
      className={`dream-msg${fromUser ? ' dream-msg--user' : ' dream-msg--her'}${mode === 'group' && !fromUser ? ' dream-msg--group-speaker' : ''}`}
      style={!fromUser && mode === 'group' ? { '--dream-speaker-color': `oklch(0.68 0.12 ${speakerHue})` } as CSSProperties : undefined}
    >
      {!fromUser && !msg.segments?.length && <DreamHerAvatar herDataUrl={speakerAvatar} />}
      <div className={`dream-msg__content${!fromUser && msg.segments?.length ? ' dream-msg__content--segmented' : ''}`}>
        {!fromUser && msg.segments?.length ? (
          <DreamSegmentedReply segments={msg.segments} herDataUrl={speakerAvatar} speaker={speaker} />
        ) : bubbles ? (
          <div className="dream-msg__bubbles">
            {bubbles.map((segment, bi) => (
              <DreamGlowBubble key={bi} side="left" speaker={bi === 0 ? speaker : undefined}>
                {renderBubbleLines(segment).map((line, i) => (
                  <div
                    key={i}
                    className={line.kind === 'action' ? 'dream-bubble__action' : undefined}
                  >
                    <AssistantMarkdown inline normalizeActions text={line.content} />
                  </div>
                ))}
              </DreamGlowBubble>
            ))}
          </div>
        ) : (
          <DreamGlowBubble side="right" speaker="YOU"><AssistantMarkdown allowTags={false} normalizeActions text={displayText} /></DreamGlowBubble>
        )}
        <DreamOriginal message={msg} />
      </div>
    </div>
  );
});

export function DreamChatPanel({
  messages,
  loading,
  streamingActive = false,
  inputDisabled, draft, onDraft, position, suggestion,
  herDataUrl,
  mode = 'single',
  roster = {},
  speakerName,
  onSend,
  endedMessage,
  readOnly = false,
  emptyMessage,
  readOnlyFooter,
}: DreamChatPanelProps) {
  const [local, setLocal] = useState('');
  const input = draft ?? local;
  const setInput = onDraft ?? setLocal;
  const scrollRef = useRef<HTMLDivElement>(null);

  const lastMessageText = messages.length ? messages[messages.length - 1].text : '';
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = position?.current ?? scrollRef.current.scrollHeight;
    }
  }, [messages.length, lastMessageText, loading, position]);

  const handleSend = () => {
    const t = input.trim();
    if (!t || inputDisabled) return;
    setInput('');
    onSend(t);
  };

  return (
    <div className={`dream-chat${messages.length > 80 ? ' dream-chat--dense' : ''}`}>
      <div ref={scrollRef} className="dream-chat__scroll" onScroll={event => {
        const scroller = event.currentTarget;
        if (position) position.current = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 48 ? null : scroller.scrollTop;
      }}>
        {endedMessage && (
          <div className="dream-chat__afterglow">
            <span className="dream-afterglow__dot" />
            <span>{endedMessage}</span>
          </div>
        )}

        {messages.map(m => (
          <DreamMsgRow key={m.id} msg={m} herDataUrl={herDataUrl} mode={mode} roster={roster} speakerName={speakerName} />
        ))}

        {messages.length === 0 && emptyMessage && (
          <div className="serif" style={{ color: 'var(--dt-ink-3)', fontSize: 'calc(13px * var(--dream-theme-font-scale, 1))', fontStyle: 'italic', textAlign: 'center', padding: 24 }}>
            {emptyMessage}
          </div>
        )}

        {loading && !streamingActive && (
          <div className="dream-msg dream-msg--her">
            <div className="dream-msg__content">
              <DreamGlowBubble side="left" speaker={mode === 'group' ? undefined : (speakerName || 'HIM')} className="dream-glow-bubble--typing">
                <TypingDots color="var(--dt-ink-3)" />
              </DreamGlowBubble>
            </div>
          </div>
        )}
        {readOnlyFooter}
      </div>

      {!readOnly && <div className="dream-chat__input-bar">
        <div className="dream-chat__input-row">
          <textarea
            className="dream-chat__textarea"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (sendKey(e.nativeEvent)) {
                e.preventDefault();
                if (!input && suggestion) setInput(suggestion); else handleSend();
              }
            }}
            placeholder={inputDisabled ? '梦在进行' : suggestion || '在这儿写点什么 …'}
            disabled={inputDisabled}
            rows={1}
          />
          <button
            className="dream-chat__send-btn"
            onClick={handleSend}
            disabled={inputDisabled || !input.trim()}
          >
            寄出
          </button>
        </div>

      </div>}
    </div>
  );
}
