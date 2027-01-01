/* ============================================================
 * DreamTextStage — 梦境「文字」呈现舞台（工单 Phase 4）
 * 静谧长文排版：直接承接既有 DreamChatPanel / RpgDreamPanel，
 * 消息链路与输入行为与改造前完全一致，只是舞台换成全幅。
 * ============================================================ */

import type { DreamMessage } from '../../../shared/api/dream-types';
import { DreamChatPanel } from './DreamChatPanel';
import { RpgDreamPanel } from './RpgDreamPanel';

export function DreamTextStage({ suggestion, suggestionRevision, openingPending, session, isRpg, onRpgRefresh, messages, loading, streamingActive, inputDisabled, herDataUrl, mode, roster, speakerName, onSend, endedMessage, draft, onDraft, position }: {
  suggestion?:string; suggestionRevision?:number; openingPending?:boolean;
  session?: string;
  isRpg: boolean;
  onRpgRefresh?: () => void;
  messages: DreamMessage[];
  loading: boolean;
  streamingActive: boolean;
  inputDisabled: boolean;
  herDataUrl: string | null;
  mode: 'single' | 'group';
  roster: Record<string, { label: string; avatarDataUrl: string | null }>;
  speakerName: string;
  onSend: (text: string) => void;
  endedMessage?: string;
  draft: string;
  onDraft: (draft: string) => void;
  position: { current: number | null };
}) {
  if (isRpg) return <RpgDreamPanel suggestion={suggestion} suggestionRevision={suggestionRevision} openingPending={openingPending} session={session} disabled={inputDisabled} onSettled={onRpgRefresh} />;
  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', width: '100%', maxWidth: 760, margin: '0 auto' }}>
      <DreamChatPanel suggestion={suggestion}
        draft={draft} onDraft={onDraft} position={position}
        messages={messages}
        loading={loading}
        streamingActive={streamingActive}
        inputDisabled={inputDisabled}
        herDataUrl={herDataUrl}
        mode={mode}
        roster={roster}
        speakerName={speakerName}
        onSend={onSend}
        endedMessage={endedMessage}
      />
    </div>
  );
}
