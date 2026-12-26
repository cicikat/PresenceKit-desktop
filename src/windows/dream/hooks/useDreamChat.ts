import { useState, useCallback, useRef, useLayoutEffect } from 'react';
import { chooseScene, sceneCard, type SceneCard, type SceneAction } from '../../../shared/api/sceneCard';
import { sceneMessages } from '../../../shared/i18n/sceneMessages';
import { getLanguage } from '../../../shared/i18n';
import { dreamChat } from '../../../shared/api/dream';
import type { DreamMessage } from '../../../shared/api/dream-types';
import type { NarrativeSegment } from '../../../shared/api/types';
import { armHttpPseudoStream } from '../../../shared/api/pseudoStreamText';
import { parseIncremental } from '../../../shared/api/incrementalNarrativeParser';
import { mapCanonicalDreamMessage, normalizeDreamText } from '../../../shared/dream/dreamMessage';

let _id = 0;
function newId() { return `dm-${Date.now()}-${++_id}`; }
const MAX_DREAM_MESSAGES = 120;
const appendCapped = <T,>(items: T[], item: T) => [...items, item].slice(-MAX_DREAM_MESSAGES);

// Dream chat is HTTP-primary: the reply text comes via the dreamChat() HTTP
// response. Brief 84 added a server-side pseudo-stream typewriter replay that
// plays over WS *before* that HTTP response resolves (same message_stream_*
// frames 1v1 owner chat uses); see armHttpPseudoStream for how frames are told
// apart from Stage/1v1 traffic on the same connection. Canonical
// `channel_message`/`message_segments` are still NOT subscribed here — the
// dream pipeline never pushes those over WS (backend invariant unchanged).
export function useDreamChat(onExited: () => void, session = '') {
  const [latestCard, setCard] = useState<SceneCard>();
  const [messages, setMessages] = useState<DreamMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [streamingActive, setStreamingActive] = useState(false);
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  const loadingRef = useRef(false);
  const streamTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingStream = useRef<{ text: string; id: string | null }>({ text: '', id: null });
  function setLoadingState(v: boolean) {
    loadingRef.current = v;
    setLoading(v);
  }

  const generation = useRef(0);
  const disarm = useRef<(() => void) | null>(null);
  const previous = useRef(session);
  useLayoutEffect(() => {
    if (previous.current && session && previous.current !== session) setMessages([]);
    if (session) previous.current = session;
    setCard(undefined);
    setLoadingState(false);
    setStreamingActive(false);
    return () => {
      generation.current++;
      disarm.current?.();
      disarm.current = null;
      if (streamTimer.current) clearTimeout(streamTimer.current);
      streamTimer.current = null;
      pendingStream.current = { text: '', id: null };
    };
  }, [session]);

  const addSystemMsg = useCallback((text: string) => {
    setMessages(prev => appendCapped(prev, { id: newId(), role: 'system', text }));
  }, []);

  const save = useCallback(async (action: SceneAction) => {
    if (!session || action.dream_id !== session || action.choice.id !== 'save' || loadingRef.current) return false;
    const request = generation.current;
    setLoadingState(true);
    try {
      const resp = await chooseScene(action);
      if (request !== generation.current || (resp.dream_id && resp.dream_id !== session)) return false;
      return !resp.error && resp.saved === true;
    } catch {
      return false;
    } finally {
      if (request === generation.current) setLoadingState(false);
    }
  }, [session]);

  const send = useCallback(async (text: string, action?: SceneAction) => {
    const trimmed = normalizeDreamText(text.trim());
    if ((!trimmed && !action) || loadingRef.current || (action && action.dream_id !== session)) return;

    const userId = newId();
    if (trimmed) setMessages(prev => appendCapped(prev, { id: userId, role: 'user', text: trimmed }));
    setLoadingState(true);

    const request = generation.current;
    let streamId: string | null = null;
    let streamText = '';
    const disarmStream = armHttpPseudoStream(delta => {
      if (request !== generation.current) return;
      streamText += delta;
      const normalized = normalizeDreamText(streamText);
      // Recompute segments from the full accumulated buffer each delta (cc-tasks/33 §A):
      // the reply is short enough that a full re-parse is cheapest, and it naturally
      // gives the trailing in-flight segment its optimistic render (see parser doc comment).
      pendingStream.current = { text: normalized, id: streamId };
      if (!streamTimer.current) streamTimer.current = setTimeout(() => {
        streamTimer.current = null;
        const batch = pendingStream.current;
        const segments = parseIncremental(batch.text);
        if (batch.id === null) { const id = newId(); streamId = id; pendingStream.current.id = id; setStreamingActive(true); setMessages(prev => appendCapped(prev, { id, role: 'her', text: batch.text, segments })); }
        else setMessages(prev => prev.map(m => m.id === batch.id ? { ...m, text: batch.text, segments } : m));
      }, 40);
    });

    disarm.current = disarmStream;
    try {
      const resp = action ? await chooseScene(action) : await dreamChat(trimmed);
      if (request !== generation.current) return;
      if (session && resp.dream_id && session !== resp.dream_id) {
        setMessages(prev => prev.filter(m => m.id !== streamId));
        return;
      }
      if (streamTimer.current) { clearTimeout(streamTimer.current); streamTimer.current = null; const batch = pendingStream.current; if (batch.id) setMessages(prev => prev.map(m => m.id === batch.id ? { ...m, text: batch.text, segments: parseIncremental(batch.text) } : m)); streamId = batch.id; }
      disarmStream();
      setCard(sceneCard(resp.scene_card,session));
      if (resp.error) {
        if (streamId) {
          const id: string = streamId;
          setMessages(prev => prev.filter(m => m.id !== id));
        }
        setMessages(prev => [...prev, { id: newId(), role: 'system', text: '这句话没能送达。' }]);
      } else {
        if (resp.reply) {
          const finalMessage = mapCanonicalDreamMessage({
            id: streamId || newId(),
            role: 'her',
            text: resp.reply,
            segments: resp.segments,
            segmentedContent: resp.segmented_content,
          });
          if (streamId) {
            const id: string = streamId;
            setMessages(prev => prev.map(m => (m.id === id ? { ...m, ...finalMessage, id } : m)));
          } else {
            setMessages(prev => appendCapped(prev, finalMessage));
          }
        } else if (streamId) {
          const id: string = streamId;
          setMessages(prev => prev.filter(m => m.id !== id));
        }
        // Finalize the visible Dream reply before asking the window to close.
        // This prevents the HTTP/poll close race from unmounting the panel
        // before the canonical final message replaces the pseudo-stream.
        if (resp.exit_accepted || resp.force_exited) {
          onExitedRef.current();
        }
      }
    } catch (e) {
      if (request !== generation.current) return;
      disarmStream();
      if (streamId) {
        const id: string = streamId;
        setMessages(prev => prev.filter(m => m.id !== id));
      }
      const msg = String(e);
      const m = msg.match(/\bHTTP (\d+)/);
      const status = m ? parseInt(m[1], 10) : null;
      let errText: string;
      if (action) {
        setMessages(prev => prev.filter(m => m.id !== userId));
        setCard(undefined);
      }
      if (action && status === 409) errText = sceneMessages[getLanguage()].stale;
      else if (status === 409) errText = '（状态错误：当前不在梦境中）';
      else if (status === 503) errText = '（服务暂不可用）';
      else errText = '这句话没能送达。';
      setMessages(prev => [...prev, { id: newId(), role: 'system', text: errText }]);
    } finally {
      disarmStream();
      if (request === generation.current) {
        if (streamTimer.current) clearTimeout(streamTimer.current);
        streamTimer.current = null;
        disarm.current = null;
        setLoadingState(false);
        setStreamingActive(false);
      }
    }
  }, [session]);

  return { messages, loading, streamingActive, send, save, addSystemMsg, latestCard };
}
