// Narrative Message Protocol — Phase 1 types
// Segments are a read-only view; the raw reply remains the source of truth.
export type NarrativeSegmentType = 'say' | 'do' | 'env' | 'feel' | 'narration';

// Sentence-level performance mapping (cc-tasks/12-perform-intent-mapping-client.md §1).
// All fields optional; a null/absent channel means "don't override the mood baseline layer".
export interface PerformSpec {
  expression?: string | null;
  intensity?: number;
  head?: 'nod' | 'shake' | 'tilt_l' | 'tilt_r' | 'dip' | null;
  posture?: 'lean_in' | 'lean_back' | 'shrink' | 'straighten' | null;
  gaze?: 'user' | 'away' | 'down' | 'wander' | null;
  energy?: number;
}

export interface NarrativeSegment {
  type: NarrativeSegmentType;
  text: string;
  perform?: PerformSpec;
}

export interface StickerPayload {
  kind: 'sticker';
  emotion: string;
  data_url: string;
}

/** Public metadata carried by live replies and persisted chat history. */
export interface ChatArtifactPayload {
  preview_v1?: import('../filePreview').PreviewDescriptor;
  kind?: 'image';
  id: string;
  filename: string;
  mime: string;
  size: number;
  previewable?: boolean;
  download_url?: string;
  preview_url?: string;
}

export type ToolEphemeralKind =
  | 'pending_confirmation'
  | 'queued'
  | 'waiting'
  | 'finished'
  | 'failed'
  | 'outcome_unknown'
  | 'cancelled';

export interface ToolStatusPayload {
  status_id: string;
  kind: ToolEphemeralKind;
  label: string;
  index: number;
  total: number;
  attempt: number;
  ttl_ms: number;
}

export type ServerMessage =
  | import('./toolActivity').ToolActivity
  | { type: 'hello_ack'; server_version: string }
  | { type: 'chat_tasks_changed'; char_id:string; domain:'reality' }
  | { type: 'conversation_changed'; char_id: string; domain: 'reality'; revision: number }
  | { type: 'channel_message'; content: string; msg_id: string; request_id?: string; turn_id?: string; source?: string; domain?: GroupDomain; char_id?: string; round_id?: string; sticker?: StickerPayload; artifacts?: ChatArtifactPayload[] }
  | { type: 'message_segments'; content: string; segments: NarrativeSegment[]; msg_id: string; turn_id?: string; source?: string; domain?: GroupDomain; char_id?: string; round_id?: string }
  | { type: 'action'; action: DesktopActionPayload; msg_id: string }
  | { type: 'ping' }
  | { type: 'message_stream_start'; msg_id: string; request_id?: string; turn_id?: string; source?: string; domain?: GroupDomain; char_id?: string; round_id?: string }
  | { type: 'message_stream_delta'; msg_id: string; delta: string; domain?: GroupDomain; char_id?: string; round_id?: string }
  | { type: 'message_stream_end'; msg_id: string; domain?: GroupDomain; char_id?: string; round_id?: string }
  | { type: 'group_round_start'; round_id: string; group_id: string; domain?: GroupDomain }
  | { type: 'group_round_end'; round_id: string; group_id: string; domain?: GroupDomain }
  | { type: 'video_call_invite'; invite_id: string; char_id: string; expires_in_seconds: number }
  | { type: 'credential_request'; credential_request: CredentialRequestPayload; ts?: number }
  | ({ type: 'tool_status' } & ToolStatusPayload);

// ── Credential Vault (PR-4 §1.2) ────────────────────────────────────────────
// Mirrors the public view in Emerald-presence core/credential_vault.py
// (_request_public / _metadata). Metadata only: a secret never travels in
// these shapes; plaintext leaves the backend solely via the reveal call.
export type VaultCredentialKind = 'password' | 'api_key' | 'token' | 'cookie' | 'ssh_key' | 'other';

export interface CredentialRequestPayload {
  credential_request_id: string;
  label: string;
  kind: VaultCredentialKind | string;
  site_name: string;
  url: string;
  username: string;
  notes: string;
  sandbox_task_id: string;
  status: string;
  created_at?: number | null;
  expires_at?: number | null;
}

export interface VaultCredential {
  credential_id: string;
  label: string;
  kind: VaultCredentialKind | string;
  site_name: string;
  url: string;
  username: string;
  notes: string;
  enabled: boolean;
  /** Masked placeholder from the list endpoint (never plaintext). */
  secret_value?: string;
  /** Masked preview with a bounded tail, from the list endpoint. */
  secret_preview?: string;
}

export type ClientMessage =
  | { type: 'hello'; client: string; version: string }
  | { type: 'ack'; msg_id: string; ok: boolean; error?: string }
  | { type: 'pong' };

export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'auth-failed';

export type DesktopActionType =
  | 'minimize_window'
  | 'open_url'
  | 'show_notify'
  | 'media_play_pause'
  | 'play_netease'
  | 'dream_invite'
  | 'toy_invite'
  | 'presence_nag'
  | 'avatar_directive';

export type DesktopActionPayload = {
  type?: string;
  action_type?: string;
  params?: Record<string, unknown>;
  [key: string]: unknown;
};

export interface ChatResponse {
  char_id?: string;
  domain?: string;
  critical_written?: boolean;
  state?: string;
  incomplete?: boolean;
  request_id?: string;
  reply: string;
  emotion: string;
  audio_perception_applied?: boolean;
  turn_id?: string;
  msg_id?: string;
  // Phase 1 reserved field — not yet populated by the HTTP API
  segments?: NarrativeSegment[];
  artifacts?: ChatArtifactPayload[];
}

// 引用回复：见 Emerald-presence docs/backend-integration.md「reply_to」；
// text 为客户端截断至 200 字的原文，ts 为被引用消息的 epoch 秒时间戳。
export interface ReplyToPayload {
  text: string;
  ts: number;
  message_id?: string;
  focus_text?: string;
  segment_index?: number;
}

// /chat-log entry 的结构化引用 sidecar（引用回复彻底解法第一步）：后端在
// entry.user 给纯净正文的同时下发这份元信息，前端据此渲染引用卡片，不再
// 从正文里解析任何引用前缀文本。author/verification_status 由服务端核验
// 得出；旧 entry 无此字段时不渲染引用卡片。
export interface ChatLogReplyTo {
  text: string;
  ts: number;
  message_id?: string;
  focus_text?: string;
  segment_index?: number;
  author?: 'user' | 'assistant';
  verification_status: 'verified' | 'unverified' | 'unavailable';
}

export interface DesktopWakeResponse {
  reply: string | null;
  source: string;
  turn_id?: string;
  msg_id?: string;
}

export interface GardenSlot {
  slot_key: string;
  flower_id: string;
  name: string;
  en_name: string;
  stage: string;
  growth: number;
  stage_min: number;
  stage_max: number;
  stage_progress: number;
  mood_keys: string[];
  last_watered: number | null;
}

export interface GardenState {
  slots: GardenSlot[];
  harvest_count: number;
  vase_count: number;
}

export type CoplayStatus = 'off' | 'armed' | 'active' | 'closing';

export interface CoplayLastProbe {
  running_app_id: string | null;
  matched_process: string | null;
  ts: string | number | null;
}

export interface CoplayState {
  status: CoplayStatus;
  game_id: string | null;
  game_name: string | null;
  /** 部署级开关（coplay.enabled），后端配置禁用时为 false；旧后端未下发时按 true 兜底 */
  enabled?: boolean;
  /** 54-A 新增调试字段：watcher 最近一次探测结果，fail-open 不影响主流程 */
  last_probe?: CoplayLastProbe | null;
  collection?: {
    source: 'desktop' | 'backend_local';
    fresh: boolean;
    online: boolean;
    age_seconds: number | null;
    metadata_authorized: boolean;
    frame_authorized: boolean;
    blocked_reason: string | null;
  };
}

export interface DiaryListItem {
  date: string;
  title: string;
  emotion: string | null;
  feeling: string;
}

export interface DiaryListResponse {
  entries: DiaryListItem[];
  count: number;
}

export interface DiaryEntry {
  date: string;
  title: string;
  emotion: string | null;
  feeling: string;
  body: string;
}

export interface ChatLogEntry {
  user_ts?: number;
  media_refs?: unknown;
  request_id?: string;
  artifacts?: ChatArtifactPayload[];
  entry_kind?: 'narration';
  tool_activity?: import('./toolActivity').ToolActivity;
  time: string;
  user: string;
  assistant: string;
  assistant_display_text?: string;
  ts?: number;
  turn_id?: string;
  // User footer's id, extracted separately by the backend. Read-only
  // grouping key for unanswered turns (GPT review option 1); it must never
  // be treated as the canonical turn_id.
  user_turn_id?: string;
  // Structured quote sidecar for this turn's user message; `user` itself is
  // always the clean body text.
  reply_to?: ChatLogReplyTo;
}

export interface ChatLogDay {
  date: string;
  entries: ChatLogEntry[];
  raw_fallback: boolean;
}

export interface ChatLogDatesResponse {
  dates: string[];
  count: number;
}

export interface MoodState {
  current: string;
  intensity: number;
  previous: string;
  updated_at: number;
  pending: string | null;
  has_signal?: boolean;
  source_turn_id?: string;
  source_at?: number;
  expires_at?: number;
  version?: number;
}

export interface ActivityState {
  id: string | null;
  text: string;
  arc: string;
  started_at: number | null;
  next_switch_at: number | null;
  thinking_about_eligible: boolean;
}

export interface UploadIngestResponse {
  request_id?: string;
  reply: string;
  emotion: string;
  turn_id: string;
  msg_id?: string;
  critical_written: boolean;
  stored_path: string;
  artifacts?: ChatArtifactPayload[];
}

export interface UploadError {
  status: number | null;
  message: string;
  kind: 'size_limit' | 'unsupported_type' | 'parse_failed' | 'network' | 'unknown';
}

export interface SensorRealtimeInput {
  keystrokes: number;
  mouse_clicks: number;
  mouse_distance_px: number;
  idle_seconds: number;
}

export interface SensorRealtimeFocus {
  app: string;
  title_hint: string;
  switch_count: number;
}

export interface SensorRealtimeScreen {
  package_name: string;
  app_label: string;
  window_title: string;
  visible_text: string[];
  clickable_text: string[];
}

export interface SensorRealtimeData {
  ts: number;
  stale_seconds: number;
  presence: 'active' | 'idle' | 'away';
  continuous_at_desk_seconds: number;
  sensor_version: string;
  window_seconds: number;
  input: SensorRealtimeInput;
  focus: SensorRealtimeFocus;
  screen: SensorRealtimeScreen | null;
}

export interface SensorNoData {
  _no_data: true;
}

export type SensorRealtimeResponse = SensorRealtimeData | SensorNoData;

export function isSensorNoData(r: SensorRealtimeResponse): r is SensorNoData {
  return (r as SensorNoData)._no_data === true;
}

// ── Group Chat (spec-10) ──────────────────────────────────────────────────────

export type GroupDomain = 'reality' | 'dream';

export interface GroupSettings {
  min_responders: number;
  max_responders: number;
  max_ai_chain_depth: number;
  addressed_exclusive: boolean;
}

export interface GroupRosterMember {
  char_id: string;
  label: string;
  avatar_url: string | null;
}

export interface GroupSummary {
  group_id: string;
  domain: GroupDomain;
  roster: GroupRosterMember[];
  title: string;
}

export interface GroupMessage {
  msg_id: string;
  speaker_id: 'owner' | string;
  content: string;
  timestamp: number;
  segments?: NarrativeSegment[];
  triggered_by?: 'user' | string;
}

export interface GroupDetail extends GroupSummary {
  settings: GroupSettings;
  recent: GroupMessage[];
}

export interface GroupSendResponse { round_id: string; status: string; }

export interface PromptAssetCharacter {
  id: string;
  label: string;
  kind?: string;
  avatar_url: string | null;
  has_runtime_avatar?: boolean;
  /** 以下三项由后端 resolve_routing_info() 现算，旧后端（无 Brief 87）不带这些字段 */
  model_routing?: string | null;
  effective_profile?: string;
  resolved_chat_preset?: string;
  resolved_chat_model?: string;
  global_profile?: string;
  binding_source?: 'character' | 'global';
  chat_configured?: boolean;
}

export interface PromptAssetOption {
  id: string;
  label: string;
  kind?: string;
}

export interface ActivePromptAssets {
  active_character: string;
  enabled_lorebooks: string[];
  enabled_jailbreaks: string[];
}

export interface PromptAssetsResponse {
  characters: PromptAssetCharacter[];
  lorebooks: PromptAssetOption[];
  jailbreaks: PromptAssetOption[];
  dream_presets: PromptAssetOption[];
  world_cards: PromptAssetOption[];
  active: ActivePromptAssets;
}

export interface PromptAssetsPatch {
  active_character?: string;
  enabled_lorebooks?: string[];
  enabled_jailbreaks?: string[];
}

export interface PromptAssetsPatchResponse {
  message: string;
  active: ActivePromptAssets;
}

// ── Chat Settings (runtime preferences) ──────────────────────────────────────

export interface ChatSettings {
  mode: 'chat' | 'roleplay';
  style: 'chat' | 'roleplay';
  multi_message: boolean;
}

// ── Hidden State Panel (Phase 4.5, read-only UI) ──────────────────────────────

export interface HiddenStateSensitivity {
  baseline: number;
  current: number;
  last_update_source: string;
}

export interface HiddenStateTouchNeed {
  baseline: number;
  deficit: number;
  last_update_source: string;
}

export interface HiddenStateScalar {
  value: number;
  last_update_source: string;
}

export interface HiddenStateBodyMemoryEntry {
  cue: string;
  response_tag: string;
  weight: number;
}

export interface HiddenStateDreamSnapshot {
  sensitivity: 'low' | 'mid' | 'high';
  touch_appetite: 'low' | 'mid' | 'high';
  embodied_ease: 'guarded' | 'neutral' | 'easy';
  memory_cues: string[];
}

export interface HiddenStateDebugResponse {
  schema_version: number;
  last_decay_tick: string | null;
  display?: {
    physiological_arousal?: boolean;
  };
  sensitivity: HiddenStateSensitivity;
  touch_need: HiddenStateTouchNeed;
  embodied_ease: HiddenStateScalar;
  body_memory: HiddenStateBodyMemoryEntry[];
  dream_snapshot: HiddenStateDreamSnapshot;
}
