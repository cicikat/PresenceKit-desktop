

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
}

export function useChatDraftState({ t }: Context) {
  const [ctxMenu, setCtxMenu] = useState<{ msg: ChatMsg; x: number; y: number } | null>(null);
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const [draftError, setDraftError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const preparingRef = useRef(false);
  const [replyTarget, setReplyTarget] = useState<{ text: string; time: number; messageId?: string } | null>(null);
  const [artifactPreview, setArtifactPreview] = useState<{ filename: string; html: string } | null>(null);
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
    setCtxMenu({ msg, x, y });
  }, []);

  const onReplyToMsg = useCallback((msg: ChatMsg) => {
    const text = msg.segmentedContent ?? msg.text;
    setReplyTarget({ text: msg.role === 'assistant' ? text : normalizeChatDisplayText(text), time: msg.time, messageId: msg.turnId && (msg.role === 'user' || msg.role === 'assistant') ? `${msg.turnId}:${msg.role}` : undefined });
    setCtxMenu(null);
  }, []);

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
      const html = await previewChatArtifact(item.id);
      setArtifactPreview({ filename: item.filename, html: injectPreviewZoom(html, loadChatAppearance().themeFontSize) });
    } catch {
      setArtifactNotice(t('chat.artifacts.previewFailed'));
    }
  }, [t]);

  return { preparingRef, attachments, replyTarget, setReplyTarget, setDraftError, setAttachments, attachmentsRef, setPreparing, artifactNotice, onBubbleContextMenu, onDownloadArtifact, onPreviewArtifact, preparing, artifactPreview, setArtifactPreview, ctxMenu, onReplyToMsg, setCtxMenu, onCopyMsg, draftError };
}
