import { emit, emitTo, listen, type UnlistenFn } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { WebviewWindow } from '@tauri-apps/api/webviewWindow';
import { DEFAULT_PET_SNAPSHOT, type PetSnapshot } from './types';
import type { ChatArtifactPayload, NarrativeSegment, StickerPayload } from '../api/types';

export const PET_WINDOW_LABEL = 'pet';
const PET_SNAPSHOT_EVENT = 'pet://snapshot';
const PET_READY_EVENT = 'pet://ready';
const PET_PREFS_EVENT = 'pet://prefs';
const PET_TURN_EVENT = 'pet://turn';

export interface PetPrefsPatch {
  model3dZoom?: number;
  live2dZoom?: number;
  windowScale?: number;
}

export interface PetWindowState {
  exists: boolean;
  visible: boolean;
}

// Raw, un-summarized forward of the main window's WS turn events — see cc-tasks/14 §D.
// The main window is the only WS connection (desktop_ws.py is single-connection); the pet
// window can't connect itself, so ChatWindow forwards these verbatim after receiving them.
export type PetTurnEvent =
  | { kind: 'channel_message'; content: string; msg_id: string; source?: string; domain?: string; char_id?: string; round_id?: string; sticker?: StickerPayload; artifacts?: ChatArtifactPayload[] }
  | { kind: 'message_segments'; content: string; segments: NarrativeSegment[]; msg_id: string; source?: string; domain?: string; char_id?: string; round_id?: string }
  | { kind: 'message_stream_start'; msg_id: string; source?: string; domain?: string; char_id?: string; round_id?: string }
  | { kind: 'message_stream_delta'; msg_id: string; delta: string }
  | { kind: 'message_stream_end'; msg_id: string };

let currentSnapshot: PetSnapshot = DEFAULT_PET_SNAPSHOT;

async function bounded<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Pet window timeout')), 8000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function sendCurrentSnapshot() {
  return emitTo(PET_WINDOW_LABEL, PET_SNAPSHOT_EVENT, currentSnapshot)
    .catch(error => console.warn('[pet] snapshot 广播失败:', error));
}

export function publishPetSnapshot(patch: Partial<PetSnapshot>) {
  currentSnapshot = {
    ...currentSnapshot,
    ...patch,
    updatedAt: Date.now(),
  };
  void sendCurrentSnapshot();
}

export async function startPetSnapshotResponder(): Promise<UnlistenFn> {
  return listen(PET_READY_EVENT, () => {
    void sendCurrentSnapshot();
  });
}

export async function listenPetSnapshots(
  handler: (snapshot: PetSnapshot) => void,
): Promise<UnlistenFn> {
  handler(DEFAULT_PET_SNAPSHOT);
  const unlisten = await listen<PetSnapshot>(PET_SNAPSHOT_EVENT, event => {
    handler({ ...DEFAULT_PET_SNAPSHOT, ...event.payload });
  });
  await emit(PET_READY_EVENT);
  return unlisten;
}

export async function setPetWindowVisible(visible: boolean): Promise<PetWindowState> {
  if (!visible) {
    await bounded(invoke('destroy_pet_window'));
    return { exists: false, visible: false };
  }

  // A pet may have closed itself, or outlived a reloaded main WebView.
  // Only the native window registry knows whether it still exists.
  try {
    await bounded(invoke('ensure_pet_window'));
    const pet = await bounded(WebviewWindow.getByLabel(PET_WINDOW_LABEL));
    if (!pet) throw new Error('Pet window not found');
    await bounded(pet.show());
  } catch (error) {
    void invoke('destroy_pet_window').catch(() => {});
    throw error;
  }
  void sendCurrentSnapshot();
  return { exists: true, visible: true };
}

export async function getPetWindowState(): Promise<PetWindowState> {
  const pet = await bounded(WebviewWindow.getByLabel(PET_WINDOW_LABEL));
  if (!pet) return { exists: false, visible: false };
  return { exists: true, visible: await bounded(pet.isVisible()) };
}

export function emitPetPrefs(patch: PetPrefsPatch) {
  return emitTo(PET_WINDOW_LABEL, PET_PREFS_EVENT, patch)
    .catch(error => console.warn('[pet] prefs 广播失败:', error));
}

export async function listenPetPrefs(
  handler: (patch: PetPrefsPatch) => void,
): Promise<UnlistenFn> {
  return listen<PetPrefsPatch>(PET_PREFS_EVENT, event => handler(event.payload));
}

export function emitPetTurn(turn: PetTurnEvent) {
  return emitTo(PET_WINDOW_LABEL, PET_TURN_EVENT, turn)
    .catch(error => console.warn('[pet] turn 转发失败:', error));
}

export async function listenPetTurn(
  handler: (turn: PetTurnEvent) => void,
): Promise<UnlistenFn> {
  return listen<PetTurnEvent>(PET_TURN_EVENT, event => handler(event.payload));
}
