import {invoke} from '@tauri-apps/api/core';
import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {getActiveCharacterInfo, subscribeActiveCharacter} from '../activeCharacter';
import {getAuthInvalid, invokeGated, onAuthInvalidChange} from '../api/authGate';
import {onClientConfigChange} from '../api/config';
import {useI18n} from '../i18n';

interface Props {
  entry: string;
  files: Record<string, string>;
  onFailure: () => void;
}

interface Frame {
  session: string;
  width: number;
  height: number;
  jpeg: string;
}

type Action = {op: 'frame'} | {op: 'key'; key: string} |
  {op: 'click'; x: number; y: number} | {op: 'wheel'; x: number; y: number; dy: number};

const allowedKeys = new Set(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter',
  'PageUp','PageDown','Home','End','Backspace']);

function decodeFrame(jpeg: string) {
  // WebView2 can decode in native code. Older installations still use atob.
  const arrays = Uint8Array as typeof Uint8Array & { fromBase64?: (text: string) => Uint8Array<ArrayBuffer> };
  if (arrays.fromBase64) return arrays.fromBase64(jpeg);
  const binary = atob(jpeg);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; ++i) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Decoding never creates a host document, URL handler or scripting bridge.
async function paint(canvas: HTMLCanvasElement, frame: Frame, current: () => boolean) {
  if (typeof frame.jpeg !== 'string' || frame.jpeg.length > 1_398_104 ||
      frame.width !== canvas.width || frame.height !== canvas.height || !frame.jpeg.startsWith('/9j/')) {
    throw new Error('invalid_preview_frame');
  }
  const bytes = decodeFrame(frame.jpeg);
  const image = await createImageBitmap(new Blob([bytes], {type: 'image/jpeg'}));
  try {
    if (!current()) return;
    const ctx = canvas.getContext('2d', {alpha:false});
    if (!ctx || image.width !== frame.width || image.height !== frame.height) throw new Error('invalid_size');
    ctx.drawImage(image, 0, 0);
  } finally {
    image.close();
  }
}

/** Desktop-only, finite pixel stream. Source never enters the host WebView as code. */
export function OfflineProject({entry, files, onFailure}: Props) {
  const {t} = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState(false);
  const onError = useRef(onFailure);
  useLayoutEffect(() => { onError.current = onFailure; }, [onFailure]);
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    let stopped = false, opening = false, busy = false, session = '';
    let timer = 0, unchanged = 0, lastJpeg = '';
    const role = getActiveCharacterInfo().id;
    const pending: Action[] = [];
    setLoaded(false);
    const active = () => !stopped && !getAuthInvalid() && getActiveCharacterInfo().id === role;
    const release = (id: string) => {
      // Revocation must not block local teardown.
      if (id) void invoke('offline_preview_close', {session: id}).catch(() => {});
    };
    function stop(failed = false) {
      if (stopped) return;
      stopped = true;
      window.clearTimeout(timer);
      pending.length = 0;
      lastJpeg = '';
      release(session);
      if (node) node.width = 1;
      if (failed) onError.current();
    }
    const fail = () => stop(true);
    function schedule() {
      window.clearTimeout(timer);
      if (active() && !document.hidden) {
        // Input bypasses polling. Back off when the page has settled.
        const delay = unchanged >= 4 ? 500 : unchanged ? 150 : 40;
        if (pending.length) void pump();
        else timer = window.setTimeout(pump, delay);
      }
    }
    async function pump() {
      if (!node || !active() || !session || busy || document.hidden) return;
      window.clearTimeout(timer);
      busy = true;
      try {
        const event = pending.shift() ?? {op: 'frame'};
        const frame = await invokeGated<Frame>('offline_preview_event', {session, event});
        if (!active()) return;
        if (frame.session !== session) return fail();
        // A queued gesture supersedes this snapshot, never the input itself.
        if (event.op === 'frame' && pending.length) return;
        if (frame.jpeg === lastJpeg && frame.width === node.width && frame.height === node.height) {
          unchanged = event.op === 'frame' ? unchanged + 1 : 0;
          return;
        }
        unchanged = 0;
        await paint(node, frame, active);
        if (active()) lastJpeg = frame.jpeg;
      } catch { fail(); }
      finally { busy = false; schedule(); }
    }
    function enqueue(action: Action) {
      if (!active() || !session) return;
      const tail = pending[pending.length - 1];
      if (action.op === 'wheel' && tail?.op === 'wheel') {
        tail.dy = Math.max(-2000, Math.min(2000, tail.dy + action.dy));
        tail.x = action.x;
        tail.y = action.y;
      } else if (pending.length < 12) pending.push(action);
      if (!busy) void pump();
    }
    const point = (event: MouseEvent) => {
      const rect = node.getBoundingClientRect();
      const scale = Math.min(rect.width / node.width, rect.height / node.height);
      if (scale <= 0) return;
      const x = Math.floor((event.clientX - rect.left - (rect.width - node.width * scale) / 2) / scale);
      const y = Math.floor((event.clientY - rect.top - (rect.height - node.height * scale) / 2) / scale);
      if (x >= 0 && y >= 0 && x < node.width && y < node.height) return {x, y};
    };
    const click = (event: MouseEvent) => {
      const xy = point(event);
      if (xy) { node.focus({preventScroll: true}); enqueue({op:'click', ...xy}); }
    };
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      const xy = point(event);
      if (!xy) return;
      event.preventDefault();
      const scale = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? node.height : 1;
      enqueue({op:'wheel', ...xy, dy:Math.max(-2000, Math.min(2000, Math.round(event.deltaY * scale)))});
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      const key = event.key === ' ' ? 'Space' : event.key;
      if (!(allowedKeys.has(key) || key === 'Space' || /^[a-zA-Z0-9]$/.test(key))) return;
      event.preventDefault();
      event.stopPropagation();
      enqueue({op:'key', key});
    };
    const open = async () => {
      if (!active() || opening || document.hidden) return;
      const bounds = node.getBoundingClientRect();
      if (!bounds.width || !bounds.height || !node.getClientRects().length) return;
      opening = true;
      node.width = Math.max(320, Math.min(1440, Math.round(bounds.width)));
      node.height = Math.max(240, Math.min(1080, Math.round(bounds.height)));
      try {
        const frame = await invokeGated<Frame>('offline_preview_open',
          {entry, files, width:node.width, height:node.height});
        if (!frame || typeof frame.session !== 'string' || !frame.session) return fail();
        if (!active()) return release(frame.session);
        session = frame.session;
        await paint(node, frame, active);
        if (active()) { lastJpeg = frame.jpeg; setLoaded(true); schedule(); }
      } catch { fail(); }
    };
    const onVisibility = () => { if (!document.hidden) { if (session) schedule(); else void open(); } };
    const removeRole = subscribeActiveCharacter(info => { if (info.id !== role) fail(); });
    const removeAuth = onAuthInvalidChange(invalid => { if (invalid) fail(); });
    const removeConfig = onClientConfigChange(fail);
    node.addEventListener('click', click);
    node.addEventListener('wheel', wheel, {passive:false});
    node.addEventListener('keydown', keyboard);
    document.addEventListener('visibilitychange', onVisibility);
    const observer = new ResizeObserver(() => { void open(); });
    observer.observe(node);
    const first = requestAnimationFrame(() => { void open(); });
    return () => {
      cancelAnimationFrame(first);
      observer.disconnect();
      node.removeEventListener('click', click);
      node.removeEventListener('wheel', wheel);
      node.removeEventListener('keydown', keyboard);
      document.removeEventListener('visibilitychange', onVisibility);
      removeRole(); removeAuth(); removeConfig();
      stop();
    };
  }, [entry, files]);
  return <div style={{position:'relative',width:'100%',height:'100%',minHeight:0}}>
    <canvas tabIndex={0} aria-label={entry} ref={canvas} data-offline-preview={loaded ? 'ready' : 'starting'}
      style={{width:'100%',height:'100%',objectFit:'contain',touchAction:'manipulation',display:'block',opacity: loaded ? 1 : 0}}/>
    {!loaded && <div role="status" style={{position:'absolute',inset:0,display:'grid',placeItems:'center'}}>{t('common.loading')}</div>}
  </div>;
}
