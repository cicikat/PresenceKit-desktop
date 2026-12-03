import type { Dispatch, SetStateAction } from 'react';

import { useState, useEffect, useRef } from 'react';

import { useVoiceInput } from '../../../shared/voice/useVoiceInput';
import { getDesktopTtsEnabled, getTtsAutoPlay, type TtsAutoPlaySettings } from '../../../shared/api/runtimeSettings';

interface Context {
  setInput: Dispatch<SetStateAction<string>>;
}

export function useChatVoice({ setInput }: Context) {
  const voice = useVoiceInput();
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [ttsAutoPlay, setTtsAutoPlay] = useState<TtsAutoPlaySettings>({ chat: false, dream: false, video_call: false, desktop_pet: false, mobile: false });
  const ttsEnabledRef = useRef(ttsEnabled);
  const ttsAutoPlayRef = useRef(ttsAutoPlay);
  useEffect(() => {
    let mounted = true;
    getDesktopTtsEnabled().then(value => {
      if (!mounted) return;
      ttsEnabledRef.current = value;
      setTtsEnabled(value);
    }).catch(() => {});
    getTtsAutoPlay().then(value => {
      if (!mounted) return;
      ttsAutoPlayRef.current = value;
      setTtsAutoPlay(value);
    }).catch(() => {});
    const sync = (event: Event) => {
      const value = Boolean((event as CustomEvent<{ enabled: boolean }>).detail?.enabled);
      ttsEnabledRef.current = value;
      setTtsEnabled(value);
    };
    const syncAutoPlay = (event: Event) => {
      const value = (event as CustomEvent<TtsAutoPlaySettings>).detail;
      ttsAutoPlayRef.current = value;
      setTtsAutoPlay(value);
    };
    window.addEventListener('desktop-tts-settings', sync);
    window.addEventListener('tts-auto-play-settings', syncAutoPlay);
    return () => {
      mounted = false;
      window.removeEventListener('desktop-tts-settings', sync);
      window.removeEventListener('tts-auto-play-settings', syncAutoPlay);
    };
  }, []);
  const handleMicClick = async () => {
    if (voice.isRecording) {
      const text = await voice.stop();
      if (text) setInput(prev => prev ? `${prev} ${text}` : text);
    } else {
      await voice.start();
    }
  };

  return { ttsAutoPlayRef, ttsEnabledRef, ttsEnabled, handleMicClick, voice };
}
