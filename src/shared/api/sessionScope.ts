import { classifyHttpError } from './httpError';

// One owner for binding and renewal. Operations are never replayed.
export interface RealityGrant {
  session_id: string;
  char_id: string;
  owner_id: string;
  domain: string;
  expires_at: number;
  connection_key: string;
}

export interface RealitySessionSnapshot {
  readonly grant: RealityGrant;
  readonly generation: number;
}

// Raised before dispatch, or after the server explicitly rejects admission.
export class SessionPreparationError extends Error {}

export const realityCommands = new Set([
  'conversation_request', 'transcribe_audio', 'send_chat', 'get_chat_request', 'confirm_chat_delivery_receipt', 'upload_document', 'desktop_wake',
  'load_today_moments', 'load_private_memories',
  'load_chat_log_dates', 'load_chat_log_day', 'load_turn_reasoning',
  'download_chat_artifact', 'preview_chat_artifact', 'read_chat_artifact_source', 'preview_chat_image', 'preview_chat_media',
  'get_video_call_state', 'observe_video_call_frame', 'poll_video_call_camera',
  'submit_video_call_camera_frame', 'close_video_call_camera',
  'respond_video_call_invite', 'hangup_video_call_invite',
]);

export class RealitySessions {
  private current?: { key: string; grant: Promise<RealityGrant>; value?: RealityGrant };
  private selectedCharacter?: string;
  private revision = 0;
  private identityRevision = 0;
  private owner?: string;
  get identityGeneration(): number { return this.identityRevision; }
  get generation(): number { return this.revision; }
  invalidateConnection(): void { this.current = undefined; this.owner = undefined; this.revision++; this.identityRevision++; }

  owns(grant: RealityGrant): boolean { return this.current?.value === grant; }

  invalidate(scope: RealitySessionSnapshot): boolean {
    if (scope.generation !== this.revision || this.current?.value !== scope.grant) return false;
    this.current = undefined;
    this.revision++;
    return true;
  }

  selectCharacter(charId: string): void {
    if (this.selectedCharacter === charId) return;
    this.selectedCharacter = charId;
    this.owner = undefined;
    this.identityRevision++;
    this.current = undefined;
    this.revision++;
  }

  async acquire(charId: string, connectionKey: string,
    bind: () => Promise<RealityGrant>, now = Date.now() / 1000): Promise<RealityGrant> {
    if (!charId) throw new Error('session_scope_required');
    this.selectCharacter(charId);
    const key = JSON.stringify([connectionKey, charId]);
    if (this.current?.value && this.current.value.expires_at <= now) {
      this.current = undefined;
      this.revision++;
    }
    if (this.current?.key !== key) {
      if (this.current && this.current.key !== key) this.owner = undefined;
      this.current = { key, grant: Promise.resolve().then(bind) };
      this.revision++;
    }
    const binding = this.current;
    let grant: RealityGrant;
    try { grant = await binding.grant; }
    catch (error) {
      const status = classifyHttpError(error).status;
      if (this.current === binding && ((status === null && !String(error).includes('session_scope_')) || status === 408 || status === 429 || (status !== null && status >= 500))) {
        this.current = undefined;
        this.revision++;
      }
      throw error;
    }
    if (this.current !== binding || grant.connection_key !== connectionKey ||
      grant.char_id !== charId || grant.domain !== 'reality' || !grant.owner_id || !grant.session_id || (this.owner && grant.owner_id !== this.owner))
      throw new Error('session_scope_stale');
    if (grant.expires_at <= now) {
      this.current = undefined;
      this.revision++;
      throw new Error('session_not_found');
    }
    this.owner = grant.owner_id;
    binding.value = grant;
    return grant;
  }
}
