import {getActiveCharacterInfo} from '../../../shared/activeCharacter';


import { replyFromBubble, type ReplyQuote } from '../replyFocus';
import { type ChatMsg } from '../chatPanelUtils';

import { useState, useEffect, useRef, useCallback } from 'react';

import { save } from '@tauri-apps/plugin-dialog';

import { downloadChatArtifact, readChatArtifactSource } from '../../../shared/api/chatArtifacts';

import { loadChatAppearance } from '../../../shared/chatAppearance';
import { useI18n } from '../../../shared/i18n';

import {fileKind,textMode,type TextPreview} from '../../../shared/filePreview';
import type { ChatArtifactPayload } from '../../../shared/api/types';
import { normalizeChatDisplayText } from '../../../shared/chat/chatDisplay';

import { type DraftAttachment } from '../draftAttachments';

interface Context {
  t: ReturnType<typeof useI18n>['t'];
  messages: ChatMsg[];
}

export function useChatDraftState({ t, messages }: Context) {
  const [ctxMenu, setCtxMenu] = useState<{ msg: ChatMsg; x: number; y: number; quote?: ReplyQuote } | null>(null);
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const [draftError, setDraftError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const preparingRef = useRef(false);
  const [replyTarget, setReplyTarget] = useState<ReplyQuote | null>(null);
  const [artifactPreview, setArtifactPreview] = useState<TextPreview | null>(null);
  const seq=useRef(0), role=getActiveCharacterInfo().id;
  useEffect(()=>{++seq.current;setArtifactPreview(null);return ()=>{++seq.current;};},[role]);
  const [artifactNotice, setArtifactNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCtxMenu(null); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [ctxMenu]);

  useEffect(() => {
    if (!artifactPreview) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setArtifactPreview(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [artifactPreview]);

  const onBubbleContextMenu = useCallback((msg: ChatMsg, x: number, y: number) => {
    setCtxMenu({ msg, x, y, quote: replyFromBubble(msg, messages) });
  }, [messages]);

  const onReplyToMsg = useCallback((msg: ChatMsg) => {
    setReplyTarget(ctxMenu?.msg.id === msg.id && ctxMenu.quote ? ctxMenu.quote : replyFromBubble(msg, messages));
    setCtxMenu(null);
  }, [ctxMenu, messages]);

  const onCopyMsg = useCallback((msg: ChatMsg) => {
    const raw = msg.segmentedContent ?? msg.text;
    const text = msg.role === 'assistant' ? raw : normalizeChatDisplayText(raw);
    navigator.clipboard?.writeText(text).catch(() => {});
    setCtxMenu(null);
  }, []);

  const onDownloadArtifact = useCallback(async (item: ChatArtifactPayload) => {
    setArtifactNotice(null);
    try {
      const destPath = await save({ defaultPath: item.filename });
      if (!destPath) return;
      await downloadChatArtifact(item.id, destPath);
    } catch {
      setArtifactNotice(t('chat.artifacts.downloadFailed'));
    }
  }, [t]);

  const onPreviewArtifact = useCallback(async (item: ChatArtifactPayload) => {
    const n=++seq.current, owner=getActiveCharacterInfo().id;
    setArtifactNotice(null); setArtifactPreview(null);
    try {
      const kind=fileKind(item);
      if (!textMode(kind)) return;
      const content = await readChatArtifactSource(item.id);
      if (n!==seq.current || owner!==getActiveCharacterInfo().id) return;
      setArtifactPreview({filename:item.filename,kind,content,themeFontSize:loadChatAppearance().themeFontSize});
    } catch {
      if (n===seq.current && owner===getActiveCharacterInfo().id) setArtifactNotice(t('chat.artifacts.previewFailed'));
    }
  }, [t]);

  return { preparingRef, attachments, replyTarget, setReplyTarget, setDraftError, setAttachments, attachmentsRef, setPreparing, artifactNotice, onBubbleContextMenu, onDownloadArtifact, onPreviewArtifact, preparing, artifactPreview, setArtifactPreview, ctxMenu, onReplyToMsg, setCtxMenu, onCopyMsg, draftError };
}
