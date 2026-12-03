import type { Dispatch, SetStateAction, RefObject } from "react";

import {
  describeDreamBlockedChat,
  newId,
  truncateForReplyTo,
  MAX_WS_MSG_ID_MAPPINGS,
  type ChatMsg,
} from "../chatPanelUtils";

import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { UPLOAD_ALLOWED_EXTS, sendChat, uploadDocument, previewChatAttachment } from "../../../shared/api/backend";

import { SessionPreparationError } from "../../../shared/api/sessionScope";
import { getClientConfig } from "../../../shared/api/config";

import { getActiveCharacterInfo } from "../../../shared/activeCharacter";

import { useI18n } from "../../../shared/i18n";

import { chatSessionMetrics } from "../../../shared/design-mod/metrics";

import type { ChatArtifactPayload } from "../../../shared/api/types";

import { setBoundedMapEntry } from "../correlation";
import { mergeAttachments, fileToDraft, attachmentKind, type DraftAttachment } from "../draftAttachments";
import { createLatestTimer } from "../chatTimer";

import { ChatReplyFallbacks, type ReplySource } from "../chatReplyFallbacks";
import { ChatRequests, type ChatRequestToken } from "../chatRequests";
import {
  canResendChat,
  newChatRequestId,
  rememberChatRequest,
  safeChatPrefix,
  type ChatDelivery,
  type ReplyAvailability,
  type ReplyIdentity,
} from "../chatReconciliation";
import { ChatReceiptPolling } from "../chatReceiptPolling";

interface Context {
  setInput: Dispatch<SetStateAction<string>>;
  engine: any;
  state: any;
  receiptScope: RefObject<{ backend: string; journal: string; charId: string } | undefined>;
  mountedRef: RefObject<boolean>;
  input: string;
  preparingRef: RefObject<boolean>;
  attachments: DraftAttachment[];
  replacedRequests: RefObject<Map<string, string>>;
  replyTarget: { text: string; time: number; messageId?: string } | null;
  chatRequests: ChatRequests;
  receiptPolling: RefObject<ChatReceiptPolling | undefined>;
  replyFallbacks: ChatReplyFallbacks<{
    reply: string;
    msgId?: string;
    canonicalTurnId?: string;
    normalizedHash: string;
    artifacts?: ChatArtifactPayload[];
    token: ChatRequestToken;
  }>;
  setReplyTarget: Dispatch<SetStateAction<{ text: string; time: number; messageId?: string } | null>>;
  setMessages: (update: React.SetStateAction<ChatMsg[]>) => void;
  canonicalRequests: RefObject<Map<string, string>>;
  bindHttpReply: (response: { msg_id?: string; turn_id?: string }) => {
    msgId?: string;
    canonicalTurnId?: string;
    localIds: readonly string[];
    supersededLocalIds: readonly string[];
    fromHistory: boolean;
  };
  recoveryIdentities: RefObject<Map<string, ReplyIdentity>>;
  queueHttpReply: (
    response: {
      state?: string;
      reply: string;
      msg_id?: string;
      turn_id?: string;
      request_id?: string;
      artifacts?: ChatArtifactPayload[];
    },
    source: ReplySource,
    token?: ChatRequestToken,
  ) => void;
  streamByRequest: RefObject<Map<string, string>>;
  updateDelivery: (
    id: string,
    delivery: ChatDelivery,
    availability?: ReplyAvailability,
    identity?: ReplyIdentity,
    quotaExhausted?: boolean,
  ) => void;
  setDraftError: Dispatch<SetStateAction<string | null>>;
  sendRef: RefObject<(retry?: ChatMsg) => Promise<void>>;
  t: ReturnType<typeof useI18n>["t"];
  setAttachments: Dispatch<SetStateAction<DraftAttachment[]>>;
  attachmentsRef: RefObject<DraftAttachment[]>;
  setPreparing: Dispatch<SetStateAction<boolean>>;
  setShowAttachMenu: Dispatch<SetStateAction<boolean>>;
  setIsDraggingOver: Dispatch<SetStateAction<boolean>>;
}

export function useChatSending({
  setInput,
  engine,
  state,
  receiptScope,
  mountedRef,
  input,
  preparingRef,
  attachments,
  replacedRequests,
  replyTarget,
  chatRequests,
  receiptPolling,
  replyFallbacks,
  setReplyTarget,
  setMessages,
  canonicalRequests,
  bindHttpReply,
  recoveryIdentities,
  queueHttpReply,
  streamByRequest,
  updateDelivery,
  setDraftError,
  sendRef,
  t,
  setAttachments,
  attachmentsRef,
  setPreparing,
  setShowAttachMenu,
  setIsDraggingOver,
}: Context) {
  const inputTimer = useRef(createLatestTimer());
  const onInputChange = (v: string) => {
    setInput(v);
    engine.markInteraction();
    if (state.focus !== "看你打字") engine.setLocalFocus("看你打字");
    inputTimer.current.schedule(() => engine.setLocalFocus("看你"), 2500);
  };

  useEffect(() => () => inputTimer.current.cancel(), [engine]);

  const rememberPending = async (requestId: string) => {
    await getClientConfig();
    const scope = receiptScope.current;
    if (!scope || scope.charId !== getActiveCharacterInfo().id || !mountedRef.current) return false;
    rememberChatRequest(localStorage, scope.journal, requestId, true);
    return true;
  };

  const doUploadRef = useRef<(retry?: ChatMsg) => Promise<void>>(async () => {});
  const send = async (retry?: ChatMsg) => {
    const t = retry?.retryDraft?.text ?? input.trim();
    if (preparingRef.current) return;
    if (retry?.retryDraft?.attachments.length || (!retry && attachments.length)) {
      await doUploadRef.current(retry);
      return;
    }
    if (!t) return;
    if (retry && (!canResendChat(retry.delivery) || !retry.retryDraft || replacedRequests.current.has(retry.id)))
      return;
    const quote = retry?.retryDraft?.quote ?? (retry ? undefined : replyTarget);
    const userId = newChatRequestId();
    const token = chatRequests.begin(userId);
    if (!token) return;
    if (retry) {
      setBoundedMapEntry(replacedRequests.current, retry.id, userId, MAX_WS_MSG_ID_MAPPINGS);
      receiptPolling.current?.finish(retry.id);
    }
    if (chatRequests.size > 1) replyFallbacks.disableLegacySendMatching();
    const replyTo = quote
      ? {
          text: truncateForReplyTo(quote.text),
          ts: quote.time / 1000,
          message_id: quote.messageId,
        }
      : undefined;
    if (!retry) {
      setInput("");
      setReplyTarget(null);
    }
    setMessages((m) =>
      retry
        ? m.map((item) =>
            item.id === retry.id
              ? {
                  ...item,
                  id: userId,
                  delivery: "sending",
                  replyAvailability: undefined,
                  replyIdentity: undefined,
                }
              : item,
          )
        : [
            ...m,
            {
              id: userId,
              role: "user",
              text: t,
              time: Date.now(),
              requestId: userId,
              delivery: "sending",
              replyTo: quote ?? undefined,
              retryDraft: {
                text: t,
                attachments: [],
                quote: quote ?? undefined,
              },
            },
          ],
    );
    chatSessionMetrics.recordTurn();
    engine.setLocalFocus("想事情");
    try {
      if (!(await rememberPending(userId)) || !chatRequests.isCurrent(token)) return;
      const response = await sendChat(t, replyTo, undefined, undefined, userId);
      if (!mountedRef.current || !receiptScope.current) return;
      if (
        safeChatPrefix(response.reply) !== response.reply ||
        (response.request_id && response.request_id !== userId)
      ) {
        throw new Error("Invalid chat response");
      }
      if (!chatRequests.isCurrent(token)) {
        if (response.msg_id && canonicalRequests.current.get(userId) === response.msg_id) bindHttpReply(response);
        else if (recoveryIdentities.current.has(userId) && !canonicalRequests.current.has(userId)) {
          queueHttpReply({ ...response, request_id: userId }, "send");
        }
        return;
      }
      queueHttpReply(response, "send", token);
    } catch (err) {
      if (!mountedRef.current || replacedRequests.current.has(userId) || canonicalRequests.current.has(userId)) return;
      if (!chatRequests.settle(token) && !streamByRequest.current.has(userId)) return;
      if (err instanceof SessionPreparationError) {
        updateDelivery(userId, "not_executed");
        setDraftError(err.message);
      } else if (err === "CHAT_NOT_EXECUTED") {
        updateDelivery(userId, "not_executed");
        const text = await describeDreamBlockedChat();
        setMessages((prev) => [...prev, { id: newId(), role: "system", text, time: Date.now() }]);
      } else {
        updateDelivery(userId, "unknown");
        receiptPolling.current?.observe(userId);
      }
    }
  };
  const doUpload = async (retry?: ChatMsg) => {
    if (retry && (!canResendChat(retry.delivery) || !retry.retryDraft || replacedRequests.current.has(retry.id)))
      return;
    const submitted = retry?.retryDraft?.attachments ?? attachments;
    const quote = retry?.retryDraft?.quote ?? (retry ? undefined : replyTarget);
    const userId = newChatRequestId();
    const token = chatRequests.begin(userId);
    if (!token) return;
    if (retry) {
      setBoundedMapEntry(replacedRequests.current, retry.id, userId, MAX_WS_MSG_ID_MAPPINGS);
      receiptPolling.current?.finish(retry.id);
    }
    if (chatRequests.size > 1) replyFallbacks.disableLegacySendMatching();
    // Image filenames are opaque hashes; show a neutral label instead.
    const filename = submitted.every((item) => attachmentKind(item.filename) === "image")
      ? t("chat.attachments.images")
      : submitted.map((item) => item.filename).join(", ");
    const userMessage = retry?.retryDraft?.text ?? input.trim();
    const placeholderText = userMessage ? `📎 ${filename}\n${userMessage}` : `📎 ${filename}`;
    setMessages((prev) =>
      retry
        ? prev.map((item) =>
            item.id === retry.id
              ? {
                  ...item,
                  id: userId,
                  delivery: "sending",
                  replyAvailability: undefined,
                  replyIdentity: undefined,
                }
              : item,
          )
        : [
            ...prev,
            {
              retryDraft: {
                text: userMessage,
                attachments: submitted,
                quote: quote ?? undefined,
              },
              delivery: "sending",
              id: userId,
              role: "user",
              text: placeholderText,
              time: Date.now(),
              replyTo: quote ?? undefined,
              attachmentPreview: submitted.length === 1 ? submitted[0].preview : undefined,
            },
          ],
    );
    if (!retry) {
      setInput("");
      setReplyTarget(null);
      setAttachments([]);
      attachmentsRef.current = [];
    }
    setDraftError(null);
    chatSessionMetrics.recordTurn();
    engine.setLocalFocus("想事情");
    try {
      // 引用只走结构化 reply_to（与普通发送同契约），message 保持用户纯净正文。
      const replyTo = quote
        ? {
            text: truncateForReplyTo(quote.text),
            ts: quote.time / 1000,
            message_id: quote.messageId,
          }
        : undefined;
      if (!(await rememberPending(userId)) || !chatRequests.isCurrent(token)) return;
      const resp = await uploadDocument(
        submitted.map(({ filePath, filename, dataB64 }) => ({
          filePath,
          filename,
          dataB64,
        })),
        userMessage,
        userId,
        replyTo,
      );
      if (!mountedRef.current || !receiptScope.current) return;
      if (safeChatPrefix(resp.reply) !== resp.reply || (resp.request_id && resp.request_id !== userId)) {
        throw new Error("Invalid chat response");
      }
      if (!chatRequests.isCurrent(token)) {
        if (resp.msg_id && canonicalRequests.current.get(userId) === resp.msg_id) bindHttpReply(resp);
        else if (recoveryIdentities.current.has(userId) && !canonicalRequests.current.has(userId)) {
          queueHttpReply({ ...resp, request_id: userId }, "upload");
        }
        return;
      }
      queueHttpReply(resp, "upload", token);
    } catch (err: unknown) {
      if (!mountedRef.current || replacedRequests.current.has(userId) || canonicalRequests.current.has(userId)) return;
      if (!chatRequests.settle(token) && !streamByRequest.current.has(userId)) return;
      if (err instanceof SessionPreparationError) {
        updateDelivery(userId, "not_executed");
        setDraftError(err.message);
      } else if (err === "CHAT_NOT_EXECUTED") updateDelivery(userId, "not_executed");
      else {
        updateDelivery(userId, "unknown");
        receiptPolling.current?.observe(userId);
      }
    }
  };

  useLayoutEffect(() => {
    sendRef.current = send;
    doUploadRef.current = doUpload;
  });

  const addDrafts = useCallback(
    (added: DraftAttachment[]) => {
      try {
        const next = mergeAttachments(attachmentsRef.current, added);
        attachmentsRef.current = next;
        setAttachments(next);
      } catch (error) {
        setDraftError(t((error as Error).message as Parameters<typeof t>[0]));
      }
    },
    [attachmentsRef, setAttachments, setDraftError, t],
  );

  const stagePaths = useCallback(
    async (paths: string[]) => {
      if (preparingRef.current) return;
      preparingRef.current = true;
      setPreparing(true);
      setDraftError(null);
      try {
        const drafts = paths.map((filePath) => ({
          id: crypto.randomUUID(),
          filePath,
          filename: filePath.split(/[\\/]/).pop() || filePath,
        }));
        mergeAttachments(attachments, drafts);
        const ready = await Promise.all(
          drafts.map(async (item) => ({
            ...item,
            preview: /\.(png|jpe?g|gif|webp)$/i.test(item.filename)
              ? await previewChatAttachment(item.filePath)
              : undefined,
          })),
        );
        addDrafts(ready);
      } catch (error) {
        const key = (error as Error).message;
        setDraftError(
          key?.startsWith("chat.attachments.") ? t(key as Parameters<typeof t>[0]) : t("chat.attachments.readFailed"),
        );
      } finally {
        preparingRef.current = false;
        setPreparing(false);
      }
    },
    [addDrafts, attachments, preparingRef, setDraftError, setPreparing, t],
  );

  const pickAttachment = async (image: boolean) => {
    setShowAttachMenu(false);
    try {
      const picked = await open({
        multiple: image,
        filters: [
          {
            name: t(image ? "chat.attachments.images" : "chat.attachments.documents"),
            extensions: image ? ["png", "jpg", "jpeg", "gif", "webp"] : UPLOAD_ALLOWED_EXTS.map((ext) => ext.slice(1)),
          },
        ],
      });
      if (picked) await stagePaths(typeof picked === "string" ? [picked] : picked);
    } catch {
      setDraftError(t("chat.attachments.readFailed"));
    }
  };
  const onClickAttach = () => pickAttachment(false);
  const onClickImage = () => pickAttachment(true);
  const handleDropPaths = useCallback(
    (paths: string[]) => {
      void stagePaths(paths);
    },
    [stagePaths],
  );

  const pasteAttachments = async (files: File[]) => {
    if (preparingRef.current) return;
    preparingRef.current = true;
    setPreparing(true);
    setDraftError(null);
    try {
      addDrafts(await Promise.all(files.map(fileToDraft)));
    } catch (error) {
      setDraftError(t((error as Error).message as Parameters<typeof t>[0]) || t("chat.attachments.readFailed"));
    } finally {
      preparingRef.current = false;
      setPreparing(false);
    }
  };

  const handleDropPathsRef = useRef(handleDropPaths);
  useEffect(() => {
    handleDropPathsRef.current = handleDropPaths;
  }, [handleDropPaths]);

  useEffect(() => {
    let cancelled = false;
    let unlistenFn: (() => void) | null = null;
    (async () => {
      const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "enter" || payload.type === "over") {
          setIsDraggingOver(true);
        } else if (payload.type === "leave") {
          setIsDraggingOver(false);
        } else if (payload.type === "drop") {
          setIsDraggingOver(false);
          handleDropPathsRef.current(payload.paths);
        }
      });
      // If cleanup ran before await resolved (StrictMode double-invoke race),
      // unregister the listener immediately instead of storing it.
      if (cancelled) {
        unlisten();
      } else {
        unlistenFn = unlisten;
      }
    })();
    return () => {
      cancelled = true;
      if (unlistenFn) unlistenFn();
    };
  }, [setIsDraggingOver]);

  return { send, onClickAttach, onClickImage, onInputChange, pasteAttachments };
}
