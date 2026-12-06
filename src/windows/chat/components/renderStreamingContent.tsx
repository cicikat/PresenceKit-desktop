// Streaming bubble content rendering (extracted from ChatPanel.tsx, Phase 2).
import { type ReactNode } from 'react';
import { TypingDots } from '../../../shared/ui/TypingDots';
import { renderInlineStyled } from '../../../shared/chat/inlineStyle';
import { AssistantMarkdown } from '../../../shared/chat/AssistantMarkdown';
import { streamDisplayText } from '../streamDisplay';

export function StreamTagBox({ raw, done }: { raw: string; done: boolean }) {
  // 把 <say>, </do> 等标签以小徽章形式展示；half-tag（done=false）显示为待完成状态
  const label = raw.replace(/^<\/?/, '').replace(/>$/, '');
  return (
    <span style={{
      display: 'inline-block',
      fontSize: '0.75em',
      padding: '1px 5px',
      margin: '0 2px',
      borderRadius: 'var(--radius-xs)',
      background: done ? 'var(--paper-3)' : 'oklch(0.88 0.04 60 / 0.6)',
      color: 'var(--ink-3)',
      opacity: done ? 0.7 : 0.5,
      fontFamily: 'var(--font-mono, monospace)',
      letterSpacing: 0,
      verticalAlign: 'middle',
      animation: done ? undefined : 'streaming-pulse 1s ease-in-out infinite',
    }}>{label}</span>
  );
}

export function renderStreamingContent(text: string, isDone: boolean): ReactNode {
  if (!text) return isDone ? null : <TypingDots color="var(--ink-3)" />;

  const nodes: ReactNode[] = [];
  // Preserve narrative badges while rendering whitelisted styles as tokens arrive.
  const parts = text.split(/(<\/?(?:say|do|think|narration)>)/g);
  parts.forEach((part, index) => {
    if (/^<\/?(?:say|do|think|narration)>$/.test(part)) {
      nodes.push(<StreamTagBox key={index} raw={part} done />);
    } else {
      nodes.push(isDone
        ? <AssistantMarkdown key={index} text={part} />
        : <span key={index}>{renderInlineStyled(streamDisplayText(part), { italicSingleAsterisk: true })}</span>);
    }
  });
  if (!isDone) nodes.push(<span key="cur" style={{ opacity: 0.6, animation: 'streaming-cursor-blink 0.8s step-end infinite' }}>▌</span>);

  return nodes;
}

