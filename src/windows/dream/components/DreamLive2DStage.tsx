import { useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { dreamHomeMessages } from '../../../shared/i18n/dreamHomeMessages';
import { DreamOriginal } from './DreamOriginal';
import type { DreamMessage, DreamState } from '../../../shared/api/dream-types';
import { useLive2DStage } from '../../../shared/live2d/useLive2DStage';
import { backendMoodToFrontend } from '../../../shared/state/mood-mapping';
import { sceneMessages } from '../../../shared/i18n/sceneMessages';
import { useI18n } from '../../../shared/i18n';
import { locate, passages, sendKey, type Bookmark } from '../dreamReader';
import './dreamReader.css';

export function DreamLive2DStage({
  suggestion, dreamState, backgroundUrl, messages, streamingActive, speakerName, inputDisabled, onSend,
  input, setInput, bookmark, paused, roster, children, appearance,
}: {
  suggestion?:string;
  dreamState: DreamState | null;
  backgroundUrl: string | null;
  messages: DreamMessage[];
  streamingActive: boolean;
  speakerName: string;
  inputDisabled: boolean;
  onSend: (text: string) => void;
  input: string;
  setInput: (text: string) => void;
  bookmark: MutableRefObject<Bookmark | null>;
  paused: boolean;
  roster: Record<string, { label: string }>;
  children?: ReactNode;
  appearance?: {outfit?: string; mood?: string};
}) {
  const { t, language } = useI18n();
  const mount = useRef<HTMLDivElement>(null);
  const session = dreamState?.dream_id || '';
  const pages = useMemo(() => passages(session, messages), [session, messages]);
  const [cursor, setCursor] = useState<Bookmark | null>(() => bookmark.current);
  const [auto, setAuto] = useState(false);
  const [focused, setFocused] = useState(false);
  const index = locate(pages, cursor);
  const page = pages[index];
  const latest = pages[pages.length - 1];
  const streaming = streamingActive && latest?.message === page?.message;
  const key = JSON.stringify([session, page?.message, page?.part]);
  const text = page?.text ?? '';
  const chars = useMemo(() => Array.from(text), [text]);
  const [progress, setProgress] = useState({ key: '', count: 0 });
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const count = reduced || streaming || page?.role === 'system' || page?.role === 'user'
    ? chars.length : progress.key === key ? progress.count : 0;
  const complete = count >= chars.length;
  const canNext = index >= 0 && index < pages.length - 1;
  const reading = useRef<HTMLButtonElement>(null);

  const [broken, setBroken] = useState<string>();
  const outfit = appearance?.outfit !== broken ? appearance?.outfit : undefined;
  const mood = useRef(backendMoodToFrontend(''));
  mood.current = backendMoodToFrontend(appearance?.mood || dreamState?.emotion_label || '');
  const talking = useRef(false);
  talking.current = !paused && page?.role === 'her' && (!complete || streaming);
  const { error } = useLive2DStage(mount, {
    getMood: () => mood.current,
    getTalking: () => talking.current,
    transparent: true,
  });

  // A null cursor follows the first segment of a new reply. Only explicit reading
  // actions pin a position, so replies never pull the reader out of a look back.
  useEffect(() => { bookmark.current = cursor; }, [bookmark, cursor]);
  useEffect(() => { if (reading.current) reading.current.scrollTop = 0; }, [key]);
  useEffect(() => {
    if (paused || complete) return;
    const timer = window.setTimeout(() => {
      setProgress({ key, count: count + Math.max(1, Math.ceil(chars.length / 180)) });
    }, 32);
    return () => window.clearTimeout(timer);
  }, [key, count, chars.length, paused, complete]);
  useEffect(() => {
    if (!auto || paused || focused || streaming || !complete || !canNext) return;
    const timer = window.setTimeout(() => setCursor(pages[index + 1]), Math.max(1800, chars.length * 130));
    return () => window.clearTimeout(timer);
  }, [auto, paused, focused, streaming, complete, canNext, pages, index, chars.length]);

  const advance = () => {
    if (paused) return;
    if (!complete) setProgress({ key, count: chars.length });
    else if (canNext) setCursor(pages[index + 1]);
  };
  const handleSend = () => {
    const value = input.trim();
    if (!value || inputDisabled || paused) return;
    setCursor(null);
    setInput('');
    onSend(value);
  };
  const name = page?.role === 'her' ? (roster[page.speaker ?? '']?.label || speakerName)
    : page?.role === 'user' ? t('v5.dream.stage.me') : t('v5.dream.stage.narrator');

  return (
    <div className="dream-reader">
      {backgroundUrl && <div className="dream-reader__backdrop" aria-hidden style={{ backgroundImage: 'url("' + backgroundUrl + '")' }} />}
      {!error && <div ref={mount} className="dream-reader__model" style={{visibility:outfit?'hidden':'visible'}}/>}
      {outfit && <img alt="" className="dream-reader__model" src={outfit} onError={()=>setBroken(outfit)}
        style={{width:'100%',height:'100%',objectFit:'contain',objectPosition:'center bottom'}}/>}
      <div className="dream-reader__bottom">
        {error && !outfit && <small role="status">{dreamHomeMessages[language].portraitMissing}</small>}
        {page && <div className="dream-reader__sheet">
          <div className="dream-reader__bar">
            <strong>{page.role === 'system' ? t('v5.dream.title') : name}</strong>
            <span>{index + 1} / {pages.length}</span>
            <button type="button" disabled={index <= 0} onClick={() => { setAuto(false); setCursor(pages[index - 1]); }}>
              {t('v5.dream.stage.back')}
            </button>
            {dreamState?.scenario?.graph?.read && latest?.role === 'her' && page.message === latest.message &&
              <button type="button" disabled={paused || streaming} onClick={() => {
                setAuto(false);
                setCursor(latest);
                setProgress({ key: JSON.stringify([session, latest.message, latest.part]), count: Array.from(latest.text).length });
              }}>{sceneMessages[language].skipRead}</button>}
            <button type="button" aria-pressed={auto} onClick={() => setAuto(!auto)}>
              {auto ? t('v5.dream.stage.pause') : t('v5.dream.stage.auto')}
            </button>
            <button type="button" disabled={!canNext && !cursor} onClick={() => {
              setAuto(false);
              setCursor(latest.part ? latest : null);
            }}>{t('v5.dream.stage.latest')}</button>
          </div>
          <button key={key} ref={reading} type="button" className="dream-reader__page"
            data-role={page.role} onClick={advance} onKeyDown={e => { if (e.repeat) e.preventDefault(); }}>
            {chars.slice(0, count).join('')}
            <span aria-hidden>{complete ? canNext ? '  ▸' : '' : '  ▍'}</span>
          </button>
          <DreamOriginal key={page.message} message={messages.find(m => (m.wsMsgId || m.id) === page.message)}
            onRead={() => setAuto(false)} />
          <button type="button" className="dream-reader__next" disabled={complete && !canNext} onClick={advance}>
            {!complete ? t('v5.dream.stage.finish') : canNext ? t('v5.dream.stage.next') : streaming ? '…' : t('v5.dream.stage.caughtUp')}
          </button>
        </div>}
        {children}
        <div className="dream-portrait-input">
          <input value={input} disabled={inputDisabled} onChange={e => setInput(e.target.value)}
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            onKeyDown={e => { if (sendKey(e.nativeEvent)) { e.preventDefault(); if(!input && suggestion) setInput(suggestion); else handleSend(); } }}
            placeholder={suggestion || t('v5.dream.stage.inputPlaceholder')} />
          <button type="button" disabled={inputDisabled || !input.trim()} onClick={handleSend}>
            {t('v5.dream.stage.send')}
          </button>
        </div>
      </div>
    </div>
  );
}
