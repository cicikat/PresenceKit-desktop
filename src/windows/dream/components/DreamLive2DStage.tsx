/* ============================================================
 * DreamLive2DStage — 梦境「立绘」呈现舞台（工单 Phase 4）
 * 背景图 + 共享 useLive2DStage 驱动的 Live2D 模型 + 底部 VN
 * 气泡（shared/vn 的 VnBubble）。情绪由 dreamState 的
 * emotion_label 经 backendMoodToFrontend 映射驱动。
 * 没有可用模型资源时 hook 返回 error：舞台优雅降级为纯
 * 背景 + 气泡，不报红错、不挡对话。
 * 注意：梦境消息走 dream 自己的消息链（DreamMessage），与
 * reality 的 turn 呈现器（useVnPresenter）不是同一条管线，
 * 所以气泡文本直接取最新一条她的消息，而不是硬套 presenter。
 * ============================================================ */

import { useMemo, useRef, useEffect } from 'react';
import type { DreamMessage, DreamState } from '../../../shared/api/dream-types';
import { useLive2DStage } from '../../../shared/live2d/useLive2DStage';
import { backendMoodToFrontend } from '../../../shared/state/mood-mapping';
import type { Mood } from '../../../shared/state/store';
import { VnBubble } from '../../../shared/vn/VnBubble';
import { useI18n } from '../../../shared/i18n';

export function DreamLive2DStage({ dreamState, backgroundUrl, messages, streamingActive, speakerName, inputDisabled, onSend, input, setInput, onMissing }: {
  dreamState: DreamState | null;
  backgroundUrl: string | null;
  messages: DreamMessage[];
  streamingActive: boolean;
  speakerName: string;
  inputDisabled: boolean;
  onSend: (text: string) => void;
  input: string;
  setInput: (text: string) => void;
  onMissing: () => void;
}) {
  const { t } = useI18n();
  const mountRef = useRef<HTMLDivElement | null>(null);


  const moodRef = useRef<Mood>(backendMoodToFrontend(''));
  const emotionLabel = dreamState?.emotion_label ?? null;
  moodRef.current = useMemo(() => backendMoodToFrontend(emotionLabel ?? ''), [emotionLabel]);
  const talkingRef = useRef(false);
  talkingRef.current = streamingActive;

  const { error } = useLive2DStage(mountRef, {
    getMood: () => moodRef.current,
    getTalking: () => talkingRef.current,
    transparent: true,
  });

  useEffect(() => { if (error) onMissing(); }, [error, onMissing]);
  const latest = messages[messages.length - 1];
  const latestHer = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'her') return messages[i];
    }
    return null;
  }, [messages]);
  const bubbleText = latestHer ? (latestHer.segmentedContent ?? latestHer.text) : '';

  const handleSend = () => {
    const text = input.trim();
    if (!text || inputDisabled) return;
    setInput('');
    onSend(text);
  };

  return (
    <div style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}>
      {backgroundUrl && (
        <div aria-hidden="true" style={{
          position: 'absolute', inset: 0, backgroundImage: `url("${backgroundUrl}")`,
          backgroundPosition: 'center', backgroundSize: 'cover',
        }} />
      )}
      {!error && <div ref={mountRef} style={{ position: 'absolute', inset: 0 }} />}
      <div style={{
        position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 3,
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10,
        padding: '0 22px 18px', pointerEvents: 'none',
      }}>
        <div style={{ width: '100%', maxWidth: 860, pointerEvents: 'auto' }}>
          {latest?.role === 'system' && <p className="dream-stage-line" role="status">{latest.text}</p>}
          <VnBubble
            nameAlign="left"
            name={speakerName}
            text={bubbleText}
            visible={!!bubbleText && latest?.role !== 'system'}
            streaming={streamingActive}
            canAdvance={false}
          />
        </div>
        <div className="dream-portrait-input" style={{ display: 'flex', gap: 8, width: '100%', maxWidth: 860, pointerEvents: 'auto' }}>
          <input
            value={input}
            disabled={inputDisabled}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleSend(); }}
            placeholder={t('v5.dream.stage.inputPlaceholder')}
            style={{
              flex: 1, padding: '10px 14px', borderRadius: 999, border: '1px solid rgba(255,255,255,0.25)',
              background: 'rgba(16,20,19,0.55)', color: '#fff', fontFamily: 'inherit', fontSize: 13,
              backdropFilter: 'blur(10px)', outline: 'none',
            }}
          />
          <button type="button" disabled={inputDisabled || !input.trim()} onClick={handleSend} style={{
            padding: '10px 18px', borderRadius: 999, border: '1px solid rgba(255,255,255,0.25)',
            background: 'rgba(16,20,19,0.55)', color: '#fff', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13,
            backdropFilter: 'blur(10px)', opacity: inputDisabled || !input.trim() ? 0.55 : 1,
          }}>{t('v5.dream.stage.send')}</button>
        </div>
      </div>
    </div>
  );
}
