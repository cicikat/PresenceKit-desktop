import type { DreamMessage } from '../../../shared/api/dream-types';
import { useI18n } from '../../../shared/i18n';
import { dreamOriginalMessages } from '../../../shared/i18n/dreamOriginalMessages';

export function DreamOriginal({ message, onRead }: { message?: DreamMessage; onRead?: () => void }) {
  const m = dreamOriginalMessages[useI18n().language];
  if (!message?.originalText && !message?.transformWarnings?.length) return null;
  return <div style={{ maxHeight: '18vh', overflow: 'auto', fontSize: '0.9em', overflowWrap: 'anywhere' }}>
    {message.transformWarnings?.map((w, i) => <div key={i}>
      {m.skipped} · {m[w.stage]} · {w.index ? m.rule + ' ' + w.index : m.macro} · {m[w.reason]}
    </div>)}
    {message.originalText && <details onToggle={event => { if (event.currentTarget.open) onRead?.(); }}>
      <summary style={{ cursor: 'pointer' }}>{m.original}</summary>
      <div style={{ whiteSpace: 'pre-wrap', userSelect: 'text' }}>{message.originalText}</div>
    </details>}
  </div>;
}
