import React, { lazy, Suspense } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { wsClient } from "../../shared/api/ws";
import { getActiveCharacterInfo } from "../../shared/activeCharacter";
import { showIncomingVideoCall } from "../../shared/room/incomingCall";
import { hangupVideoCallInvite } from "../../shared/api/backend";
import type { CredentialRequestPayload } from "../../shared/api/types";
import { isCredentialRequestExpired, isCredentialRequestPending } from "../../shared/api/vaultModel";
import { CredentialRequestDialog } from "../../windows/chat/components/CredentialRequestDialog";
import { ChatWindow } from "./ChatWindow";
import { LoadingSurface } from "../../shared/window/LoadingSurface";
import { useCameraToolPoller } from "../../windows/room/useCameraToolPoller";
import { t } from "../../shared/i18n";

const RoomWindow = lazy(() => import("../../windows/room").then(module => ({ default: module.RoomWindow })));

export function AppRoot() {
  const [activeWindow, setActiveWindow] = React.useState<"chat" | "room">("chat");
  // 通话房间打开时由房间自己的 poller 领请求，常驻 poller 让行，避免抢同一台摄像头。
  const { capturing: cameraCapturing } = useCameraToolPoller(activeWindow === "room");
  const [acceptedInviteId, setAcceptedInviteId] = React.useState<string | null>(null);
  const [credentialRequest, setCredentialRequest] = React.useState<CredentialRequestPayload | null>(null);
  const closeRoom = () => {
    const inviteId = acceptedInviteId;
    setAcceptedInviteId(null);
    setActiveWindow('chat');
    if (inviteId) void hangupVideoCallInvite(inviteId).catch(error => console.warn('[video-call] hangup report failed', error));
  };
  React.useEffect(() => {
    const stopInvite = wsClient.on('video_call_invite', call => {
      if (call.char_id !== getActiveCharacterInfo().id) return;
      void showIncomingVideoCall(call);
    });
    let stopAccepted: (() => void) | undefined;
    void listen<{ invite_id: string; char_id: string }>('video-call-invite-accepted', event => {
      if (event.payload.char_id !== getActiveCharacterInfo().id) return;
      setAcceptedInviteId(event.payload.invite_id);
      setActiveWindow('room');
      void getCurrentWindow().setFocus();
    }).then(stop => { stopAccepted = stop; });
    return () => { stopInvite(); stopAccepted?.(); };
  }, []);
  React.useEffect(() => {
    // Same seat as video_call_invite above: WS delivers the event, AppRoot
    // owns the high-priority surface. Expired or already-resolved requests
    // never pop up.
    const stopCredential = wsClient.on('credential_request', request => {
      if (!isCredentialRequestPending(request)) return;
      if (isCredentialRequestExpired(request)) return;
      setCredentialRequest(request);
      void getCurrentWindow().setFocus().catch(() => {});
    });
    return () => { stopCredential(); };
  }, []);
  return (
    <>
      {credentialRequest && (
        <CredentialRequestDialog
          key={credentialRequest.credential_request_id}
          request={credentialRequest}
          onClose={() => setCredentialRequest(null)}
        />
      )}
      {cameraCapturing && (
        <div style={{ position: 'fixed', right: 16, bottom: 16, zIndex: 120, padding: '6px 12px', borderRadius: 999, background: 'var(--accent)', color: '#fff', fontSize: 12 }}>
          {t('room.call.camera.toolCapturing')}
        </div>
      )}
      <ChatWindow
        onRoomOpen={() => { setAcceptedInviteId(null); setActiveWindow("room"); }}
        isCovered={activeWindow !== "chat"}
      />
      {/* Keep first-load suspension inside the overlay. The auth gate and main
          window must stay mounted while a new role's chunk is loading. */}
      <Suspense fallback={<div style={{ position: 'fixed', inset: 0, zIndex: 110, background: 'var(--paper)' }}><LoadingSurface /></div>}>

        {activeWindow === "room" && <RoomWindow key={acceptedInviteId ?? 'manual'} onClose={closeRoom} />}
      </Suspense>
    </>
  );
}
