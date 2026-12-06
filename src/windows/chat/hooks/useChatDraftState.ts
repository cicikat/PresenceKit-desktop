

import { replyFromBubble, type ReplyQuote } from '../replyFocus';
import { type ChatMsg } from '../chatPanelUtils';

import { useState, useEffect, useRef, useCallback } from 'react';

import { save } from '@tauri-apps/plugin-dialog';

import { downloadChatArtifact, previewChatArtifact } from '../../../shared/api/chatArtifacts';

import { injectPreviewZoom, loadChatAppearance } from '../../../shared/chatAppearance';
import { useI18n } from '../../../shared/i18n';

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
  const [artifactPreview, setArtifactPreview] = useState<{ filename: string; kind: 'html' | 'markdown'; content: string } | null>(null);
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
    setArtifactNotice(null);
    try {
      const content = await previewChatArtifact(item.id);
      const isHtml = item.mime.toLowerCase().includes('html') || /\.(html?|svg)$/i.test(item.filename);
      setArtifactPreview(
        isHtml
          ? { filename: item.filename, kind: 'html', content: injectPreviewZoom(content, loadChatAppearance().themeFontSize) }
          : { filename: item.filename, kind: 'markdown', content },
      );
    } catch {
      setArtifactNotice(t('chat.artifacts.previewFailed'));
    }
  }, [t]);

  return { preparingRef, attachments, replyTarget, setReplyTarget, setDraftError, setAttachments, attachmentsRef, setPreparing, artifactNotice, onBubbleContextMenu, onDownloadArtifact, onPreviewArtifact, preparing, artifactPreview, setArtifactPreview, ctxMenu, onReplyToMsg, setCtxMenu, onCopyMsg, draftError };
}
